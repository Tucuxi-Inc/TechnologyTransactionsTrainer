// The product-counsel lens (draft triage, Task 11; spec §6.10): an uploaded product document and a typed product-counsel question share
// the product calls (fine as is, change before launch, can follow after launch, hold this part), the presses on them, the specialist flag
// and the overall advice. A press here follows the lead's ruling of §6.5 as Task 10's does: it asks, never says the call is wrong, never
// states a rule, never says what the mentor would do, and (a goal press) never proposes the alternative itself. The completeness check
// (`issueComplete`, both lenses), the context check (`contextNeeded`) and the advice's length (`adviceFindings`) are the device's own,
// on the learner's own fields: no model is ever asked. Engine code: it imports no UI.
import type { Finding } from '@/engine/generate-checks';
import { sentencesOf } from '@/engine/generate-checks';
import type { Catalog } from '@/content/catalog';
import { OWN_TEXT_MAX } from '@/content/schema';
import type { Confirmed } from '@/engine/own/confirmed';
import { readOwn, type OwnRead, type Reading } from '@/engine/own/read';
import type { Vocabulary } from '@/engine/own/identify';
import { assemble } from '@/engine/budget';
import { fit } from '@/engine/prompts';
import type { CallResult, Provider, ReAskReason } from '@/provider/types';
import { retryWithFindings, triageFinding } from './checks';
import { assertCleared, type Cleared } from './consent';
import {
  issueText, PRESS_MAX_TOKENS, PRESS_QUESTION_MAX, PRESS_RULE_PROBLEMS, pressFindings, pressSchema, wordOf as pressWord, type Consideration,
} from './press';
import { GAP_QUESTION_MAX, productLens, type Issue, type Press, type ProductCall, type ProductContext, type Triage } from './types';

/** The product presses (§6.10): a one-way door let follow after launch, a hold with no path to launch, a change with no lighter alternative. */
export type ProductPressKind = 'one_way' | 'no_path' | 'goal';

/**
 * The fixed considerations of the three product presses, in the spec's own words (§6.10), keyed. Ruling R26: the text stays here, since
 * the engine writes it into the press's prompt and may not import ui; copy-batch-13 re-exports it as M239 so the lead finds it there.
 */
export const PRODUCT_CONSIDERATION_LINES: Readonly<Record<ProductPressKind, string>> = {
  one_way: 'Data already collected, a public promise, or something users have come to rely on',
  no_path: 'what would let the team ship',
  goal: "an alternative that still reaches the team's goal without harms that outweigh the value",
};

/** How far along the product is, in the spec's own words (§6.10, "an idea, being built, about to launch"), as a goal press's consideration. Stays here as above (R26); re-exported as M240. */
export const STAGE_LINES: Readonly<Record<NonNullable<ProductContext['stage']>, string>> = {
  idea: 'The product is an idea.',
  building: 'The product is being built.',
  about_to_launch: 'The product is about to launch.',
};

/**
 * Guard 8 (rev. 12-07; R21): words by which a press offers the alternative, or the path to launch, itself rather than asking the learner
 * for one. Applied to goal and no-path presses, the overall advice's among them. "I suggest" and "I recommend" are guard 4's
 * (`MENTOR_STANCE`).
 */
export const PROPOSES = /\b(what if (you|the team)|have you considered|(you|the team|they) could|how about|one option)\b/i;

/** The most sentences of the overall advice: the Advise stage's "five sentences or fewer" (§6.10). */
export const ADVICE_SENTENCES_MAX = 5;
/** The most characters of the learner's question for a specialist. */
export const SPECIALIST_MAX = 300;
/** A press on the overall advice is recorded as a `press` turn with this target, so it is asked once. */
export const ADVICE_TARGET = 'advice';

/** A question's reading, from the own-scenario reading (`readOwn`) of its text: the stated facts, one by one, and the restatement. */
export function readingFromOwn(r: Reading): { facts: string[]; restated: string } {
  return { facts: [...r.stated], restated: r.restated };
}

/**
 * The typed question's limit (R20): a finding when it runs past OWN_TEXT_MAX characters. A device check on the learner's own text,
 * shown as a limit; a question it refuses is never sent (`readQuestion`). `says` is null: no model is told.
 */
export function questionFindings(text: string): Finding[] {
  if (text.length <= OWN_TEXT_MAX) return [];
  return [triageFinding('"question"', `has ${text.length} characters; the most is ${OWN_TEXT_MAX}`, null)];
}

/** A question the device refused before any call, with what it found. */
export type TooLong = { ok: false; reason: 'too_long'; findings: Finding[] };

/**
 * The question's fact-by-fact reading (R20): the clearance first, then a question over OWN_TEXT_MAX is refused on the device with no
 * call made; otherwise one `readOwn` of the confirmed text (the UI makes it with `confirmForTriage`), its reading kept by the caller
 * through `readingFromOwn`. No schema max is added: a record written before this still reads.
 */
export async function readQuestion(
  p: Provider, cleared: Cleared, t: Pick<Triage, 'id'>, catalog: Pick<Catalog, 'index' | 'summary' | 'teachable' | 'topics'>, text: Confirmed,
  v: Vocabulary, signal?: AbortSignal,
): Promise<CallResult<OwnRead> | TooLong> {
  assertCleared(cleared, p, t.id);
  const findings = questionFindings(text);
  if (findings.length > 0) return { ok: false, reason: 'too_long', findings };
  return readOwn(p, catalog, text, v, signal);
}

/**
 * The press due on a product call, or null (rev. 12-07). In order: `one_way` when what cannot be undone may follow after launch;
 * `no_path` when a hold names no change that would let it launch; `goal` when a change or hold names the change but no lighter one or
 * alternative that still meets the team's goal. Each issue is pressed at most once in all.
 */
export function productPressDue(issue: Issue): ProductPressKind | null {
  if (issue.press !== null) return null;
  const asks = issue.ask.trim() !== '';
  if (issue.undoable === false && issue.call === 'after_launch') return 'one_way';
  if (issue.call === 'hold' && !asks) return 'no_path';
  if ((issue.call === 'change' || issue.call === 'hold') && asks && issue.fallback.trim() === '') return 'goal';
  return null;
}

const productContextOf = (t: Pick<Triage, 'context'>): ProductContext | null => (t.context !== null && 'audience' in t.context ? t.context : null);

/**
 * The considerations a product press is offered: the press's fixed line; for a goal press also the learner's own aim, how far along the
 * product is, and the issue's cost, in their words, so the press may name them. Only what the learner gave.
 */
export function productConsiderations(kind: ProductPressKind, t: Pick<Triage, 'context'>, issue: Issue): Consideration[] {
  const out: Consideration[] = [{ id: kind, says: PRODUCT_CONSIDERATION_LINES[kind] }];
  if (kind !== 'goal') return out;
  const c = productContextOf(t);
  if (c !== null && c.aim.trim() !== '') out.push({ id: 'aim', says: c.aim.trim() });
  if (c !== null && c.stage !== null) out.push({ id: 'stage', says: STAGE_LINES[c.stage] });
  if (issue.cost.trim() !== '') out.push({ id: 'cost', says: issue.cost.trim() });
  return out;
}

/**
 * Whether the overall advice is pressed: the learner chose "not yet" on a product document or question and wrote no path, and it has
 * not been pressed (no `press` turn targeted `ADVICE_TARGET`).
 */
export function adviceDue(t: Triage): boolean {
  if (!productLens(t) || t.advice === null || t.advice.overall !== 'not_yet' || t.advice.text.trim() !== '') return false;
  return !t.turns.some((x) => x.kind === 'press' && x.target === ADVICE_TARGET);
}

/** What the learner must still give before an issue is saved, by key (Task 15 gives each its copy; Task 18 `undoable`'s, in batch 14). */
export type Needed = 'undoable' | 'undoReason' | 'reason' | 'ask' | 'call' | 'specialist' | 'question' | 'cost';

/**
 * The one completeness check for both lenses (rev. 12-07): what is still needed, empty when the issue may be saved. On a product
 * document or a question, an issue with a call or a specialist flag needs first whether it can be undone, yes or no, and the learner's
 * reason for it (the design session's ruling and Task 18's: it is asked first). Any call needs a reason; a draft fight or trade needs an ask, and so does a product
 * change (R22); a specialist flag needs a call, and the question for the specialist (at most SPECIALIST_MAX characters); a gap needs its
 * question; a product change or hold needs what it costs the team. An issue with no call and no flag may stand on the list as the
 * sweep noted it. A device check on the learner's own fields: never a model call.
 */
export function issueComplete(issue: Issue, t: Pick<Triage, 'kind'>): Needed[] {
  const out: Needed[] = [];
  const blank = (s: string) => s.trim() === '';
  if (productLens(t) && (issue.call !== null || issue.specialist !== null)) {
    if (issue.undoable === null) out.push('undoable');
    // The yes or no goes "with the learner's reason" (§6.10; Task 18's ruling).
    if (blank(issue.undoReason)) out.push('undoReason');
  }
  if (issue.call !== null && blank(issue.reason)) out.push('reason');
  if (!productLens(t) && (issue.call === 'fight' || issue.call === 'trade') && blank(issue.ask)) out.push('ask');
  // R22: a change before launch is "the change they would require" (§6.10); a hold with none is allowed, and draws the no-path press.
  if (productLens(t) && issue.call === 'change' && blank(issue.ask)) out.push('ask');
  if (issue.specialist !== null) {
    if (issue.call === null) out.push('call');
    if (blank(issue.specialist) || issue.specialist.length > SPECIALIST_MAX) out.push('specialist');
  }
  if (issue.gap !== null && (blank(issue.gap.question) || issue.gap.question.length > GAP_QUESTION_MAX)) out.push('question');
  if (productLens(t) && (issue.call === 'change' || issue.call === 'hold') && blank(issue.cost)) out.push('cost');
  return out;
}

/** A product context's fields the context screen still asks for (§6.10 ruling): every free-text product fact, then audience, sector, stage. */
export type ContextNeeded = 'does' | 'dataFlow' | 'users' | 'aim' | 'audience' | 'sector' | 'stage';

/**
 * What the context step still needs before the sweep, by key: each empty free-text field (a field the document answered is prefilled
 * from `fromDoc`, but the learner must still fill or confirm it), and the audience, sector and stage, which must be chosen. Regions may
 * stay blank. A device check: no model call.
 */
export function contextNeeded(c: ProductContext): ContextNeeded[] {
  const out: ContextNeeded[] = (['does', 'dataFlow', 'users', 'aim'] as const).filter((f) => c[f].trim() === '');
  if (c.audience === null) out.push('audience');
  if (c.sector === null) out.push('sector');
  if (c.stage === null) out.push('stage');
  return out;
}

/**
 * The overall advice's limit, shown on screen: a finding when it runs past ADVICE_SENTENCES_MAX sentences (`sentencesOf`). This is the
 * learner's own text, so it is held on the device and never sent to a model; `says` is null.
 */
export function adviceFindings(text: string): Finding[] {
  const n = sentencesOf(text).filter((s) => s.trim() !== '').length;
  if (n <= ADVICE_SENTENCES_MAX) return [];
  return [triageFinding('"advice"', `has ${n} sentences; the most is ${ADVICE_SENTENCES_MAX}`, null)];
}

// ---- The press ----

const WHY = new WeakMap<Finding, ReAskReason>();
/** The re-ask's word: the first finding's (Task 10's word where the finding is one of its guards). */
const wordOf = (fs: Finding[]): ReAskReason => (fs.length > 0 && WHY.has(fs[0]) ? WHY.get(fs[0])! : pressWord(fs));

/** Guard 8's finding. */
function proposesFinding(): Finding {
  const f = triageFinding('"question"', 'proposes the alternative', "offers an alternative itself; ask what would still let the team reach its aim, and leave the alternative to the learner");
  WHY.set(f, 'proposes the alternative');
  return f;
}

/**
 * What a product press may draw a name or figure from, beyond Task 10's source: the learner's product facts, the reading, the question,
 * and the learner's own fields on the issue (and, for the overall advice, on every issue). Never offered as a consideration.
 */
function extraSource(t: Triage, issues: readonly Issue[]): Consideration[] {
  const c = productContextOf(t);
  const out: string[] = [];
  if (c !== null) out.push(c.does, c.dataFlow, c.users, c.aim, c.regions, c.sectorNote);
  if (t.reading !== null) {
    if ('facts' in t.reading) out.push(...t.reading.facts, t.reading.restated);
    if ('product' in t.reading) out.push(t.reading.product);
  }
  if ('question' in t.source) out.push(t.source.question);
  for (const i of issues) out.push(i.title, i.reason, i.ask, i.fallback, i.cost, i.undoReason, i.specialist ?? '', issueText(i, t));
  return out.filter((s) => s.trim() !== '').map((says, n) => ({ id: `src${n}`, says }));
}

/**
 * What the device finds wrong with a product press: Task 10's seven guards (`pressFindings`), and for a goal or no-path press guard 8,
 * an alternative or a path offered (`PROPOSES`, R21).
 */
export function productPressFindings(
  kind: ProductPressKind, r: { weighs: string; question: string }, issue: Issue, t: Triage, considerations: readonly Consideration[],
  v: Vocabulary, source: readonly Consideration[] = considerations,
): Finding[] {
  const out = pressFindings(r, issue, t, considerations, v, source);
  if (kind !== 'one_way' && PROPOSES.test(r.question)) out.push(proposesFinding());
  return out;
}

const RULING =
  'You mentor a lawyer advising a product team. They are sorting the issues a product plan or a product question raises, and on each they make a call: fine as is, change before launch, can follow after launch, or hold this part. ' +
  'Ask them one question about their call, framed by one consideration below. The product facts may well justify the call, so do not say or presume it is wrong, do not state a rule the product must follow, and do not say what you would do or give a verdict.';

const ASK: Record<ProductPressKind | 'advice', string> = {
  one_way: 'They let something that cannot be undone follow after launch. Ask what makes letting it follow after launch safe here.',
  no_path: 'They hold this part, and name no change that would let it launch. Ask what would let the team ship. ' +
    'Never propose the path or the alternative yourself: finding it is the learner\'s work.',
  goal:
    'They require a change, and name no lighter change or alternative they would accept. Ask what would still let the team reach its aim, framed by what they said the change costs the team or by the team\'s aim. ' +
    'Never propose the alternative yourself: finding it is the learner\'s work.',
  advice: 'Their overall advice to the team is "not yet", and they give no path to launch. Ask what would let the team ship. ' +
    'Never propose the path or the alternative yourself: finding it is the learner\'s work.',
};

const roleOf = (kind: ProductPressKind | 'advice'): string =>
  [
    RULING,
    ASK[kind],
    'Choose one consideration from CONSIDERATIONS and use its words in your question. Never invent a name, number or date the text below does not give.',
    `The device refuses a reply where:\n${[
      ...PRESS_RULE_PROBLEMS,
      ...(kind !== 'one_way' ? ['It proposes the alternative or the path itself: what if you, what if the team, have you considered, you could, the team could, they could, how about, one option.'] : []),
    ].map((x) => `- ${x}`).join('\n')}`,
    `Reply with JSON only, in exactly this shape: { "weighs": "<the id of one consideration>", "question": "<at most ${PRESS_QUESTION_MAX} characters>" }`,
    'Use United States spelling.',
  ].join('\n');

const CALL_WORDS: Record<ProductCall, string> = { fine: 'fine as is', change: 'change before launch', after_launch: 'can follow after launch', hold: 'hold this part' };
const STAGE_WORDS: Record<NonNullable<ProductContext['stage']>, string> = { idea: 'an idea', building: 'being built', about_to_launch: 'about to launch' };

/** The product facts the learner gave, as the scenario's opening lines. */
function productLines(t: Triage): string[] {
  const c = productContextOf(t);
  if (c === null) return [];
  const out: string[] = [];
  const add = (label: string, s: string) => { if (s.trim() !== '') out.push(`${label}: ${fit(s.trim(), 600)}`); };
  add('WHAT IT DOES', c.does);
  add('HOW DATA FLOWS', c.dataFlow);
  add('WHO USES IT', c.users);
  add("THE TEAM'S AIM", c.aim);
  if (c.stage !== null) out.push(`HOW FAR ALONG: ${STAGE_WORDS[c.stage]}`);
  return out;
}

/** The issue, the learner's product call and its fields, and the considerations by id. Never a press's reply. */
function scenarioOf(issue: Issue, t: Triage, considerations: readonly Consideration[]): string {
  const out = [...productLines(t), `ISSUE: ${fit(issue.title, 200)}`, `TEXT:\n${fit(issueText(issue, t), 3000)}`];
  if (issue.undoable !== null) out.push(`CAN IT BE UNDONE: ${issue.undoable ? 'yes' : 'no'}${issue.undoReason.trim() === '' ? '' : `. ${fit(issue.undoReason, 600)}`}`);
  out.push(`THEIR CALL: ${CALL_WORDS[issue.call as ProductCall] ?? issue.call}`, `THEIR REASON: ${fit(issue.reason, 600)}`);
  if (issue.ask.trim() !== '') out.push(`THE CHANGE THEY REQUIRE: ${fit(issue.ask, 600)}`);
  if (issue.fallback.trim() !== '') out.push(`THE LIGHTER CHANGE THEY WOULD ACCEPT: ${fit(issue.fallback, 600)}`);
  if (issue.cost.trim() !== '') out.push(`WHAT IT COSTS THE TEAM: ${fit(issue.cost, 600)}`);
  out.push(`CONSIDERATIONS:\n${considerations.map((x) => `${x.id}: ${x.says}`).join('\n')}`);
  return out.join('\n');
}

/** The overall advice and the calls behind it, for the advice's press. */
function adviceScenarioOf(t: Triage, considerations: readonly Consideration[]): string {
  const calls = t.issues.filter((i) => i.call !== null).map((i) => `- ${fit(i.title, 200)}: ${CALL_WORDS[i.call as ProductCall] ?? i.call}`);
  return [
    ...productLines(t),
    'THEIR OVERALL ADVICE: not yet',
    ...(calls.length > 0 ? [`THEIR CALLS:\n${calls.join('\n')}`] : []),
    `CONSIDERATIONS:\n${considerations.map((x) => `${x.id}: ${x.says}`).join('\n')}`,
  ].join('\n');
}

/** The overall advice as the issue a press stands on: the triage's title, and the learner's advice as its reason. Never stored. */
const adviceIssue = (t: Triage): Issue => ({
  id: ADVICE_TARGET, title: t.title, area: 'other', quote: null, fact: null, gap: null, call: 'hold', reason: t.advice?.text ?? '', ask: '', fallback: '',
  undoable: null, undoReason: '', specialist: null, cost: '', habits: [], help: [], press: null, depth: null, revisedAfterDepth: false,
});

/**
 * One product press (rev. 12-07): on issue `issueId` when `productPressDue` names one, or with `issueId` null on the overall advice when
 * `adviceDue` (kind `no_path`); null, and no call, when none is due or the triage is a draft. The clearance is checked first, before
 * anything else. One structured `press_call` call, asked again (twice at most) while the device finds a problem
 * (`productPressFindings`), each time told what it was; a reply still found wanting is `unusable`. Nothing is stored: the caller sets
 * `issue.press`, or for the advice records a `press` turn targeted `ADVICE_TARGET`.
 */
export async function productPress(
  p: Provider, cleared: Cleared, t: Triage, issueId: string | null, v: Vocabulary, signal?: AbortSignal,
): Promise<CallResult<Press> | null> {
  assertCleared(cleared, p, t.id);
  if (!productLens(t)) return null;
  const found = issueId === null ? undefined : t.issues.find((i) => i.id === issueId);
  const kind: ProductPressKind | null = issueId === null ? (adviceDue(t) ? 'no_path' : null) : found === undefined ? null : productPressDue(found);
  if (kind === null) return null;
  const issue = found ?? adviceIssue(t);
  const considerations = productConsiderations(kind, t, issue);
  const source = [...considerations, ...extraSource(t, found === undefined ? t.issues : [found])];
  const parts = found === undefined
    ? { role: roleOf('advice'), scenario: adviceScenarioOf(t, considerations) }
    : { role: roleOf(kind), scenario: scenarioOf(issue, t, considerations) };
  const check = (reply: { weighs: string; question: string }) => productPressFindings(kind, reply, issue, t, considerations, v, source);
  const r = await retryWithFindings(
    p,
    { purpose: 'press_call', ...assemble(parts), schema: pressSchema(considerations.map((x) => x.id)), maxTokens: PRESS_MAX_TOKENS, signal },
    parts,
    check,
    wordOf,
  );
  return r.ok ? { ok: true, value: { question: r.value.question, weighs: r.value.weighs, reply: null, at: Date.now(), ...(found?.call != null ? { callAtPress: found.call } : {}) } } : r;
}
