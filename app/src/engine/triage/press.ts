// Pressing a learner's call (draft triage, Task 10; spec §6.5, the lead's ruling of 2026-12-06): when the lead's own statement for one of
// an issue's habits holds in this deal at a level other than the learner's call takes it to, the mentor asks once what in this deal makes
// the call right, framed by one consideration the habit weighs. The press never presumes the call is wrong, never states the habit as a
// rule, never says what the mentor would do and never gives a verdict; the device holds it to that (`pressFindings`). The learner's reply
// is stored in `Press.reply` and is never read by a model. Engine code: it imports no UI.
import { z } from 'zod';
import type { DepthIndex } from '@/content/depth';
import { depthEntriesOf } from '@/content/depth';
import { CONTEXT_POLES, type Context, type Dimension } from '@/content/context-poles';
import type { Content } from '@/content/load';
import { assemble } from '@/engine/budget';
import { CONTEXT_SAYS } from '@/engine/context';
import { INSTRUCTS, sharedContentWords, type Finding } from '@/engine/generate-checks';
import { tidy } from '@/engine/generate-shape';
import type { Vocabulary } from '@/engine/own/identify';
import { BRINGS_IN_CONTACT, BRINGS_IN_FIGURE, BRINGS_IN_NAME, BRINGS_IN_PLACEHOLDER, broughtIn } from '@/engine/own/read';
import { namesRung } from '@/engine/own/rung-words';
import { fit } from '@/engine/prompts';
import { givesVerdict, SAYS_WRONG } from '@/engine/verdict';
import type { CallResult, Provider, ReAskReason } from '@/provider/types';
import { retryWithFindings, triageFinding } from './checks';
import { assertCleared, type Cleared } from './consent';
import { CALL_LEVEL, holdsIn } from './habits';
import { productLens, type DraftCall, type Issue, type Press, type Triage } from './types';

/** The most characters of a press question. */
export const PRESS_QUESTION_MAX = 300;
/** The size of the press's reply: an id and one question of up to 300 characters. */
export const PRESS_MAX_TOKENS = 220;
/** The most considerations a press is offered. */
export const CONSIDERATIONS_MAX = 8;
/**
 * Guard 6 (ruling R17): words that frame every press and many considerations alike, so sharing one names nothing. "deal", "company",
 * "side" and "matter" run through CONTEXT_SAYS and the side, value and needs lines; "customer" and "vendor" are the side line's; "team"
 * is a product context's framing; "needs" is the needs line's own lead-in ("What the company needs from the deal"). Plurals and a
 * trailing "'s" are the same word. Kept short: a word that could name what the habit weighs (liability, cap, leverage, stakes) is not on it.
 */
export const FRAMING_WORDS: readonly string[] = [
  'deal', 'deals', 'company', 'companies', 'side', 'sides', 'customer', 'customers', 'vendor', 'vendors', 'team', 'teams', 'matter', 'matters', 'needs',
];
const FRAMING = new RegExp(`\\b(?:${FRAMING_WORDS.join('|')})(?:['’]s)?\\b`, 'gi');
/** A text without its framing words. */
const unframed = (text: string) => text.replace(FRAMING, ' ');

/** Guard 3: words by which a press states the habit as a rule the deal must follow. */
export const RULE_WORDS = /\b(always|never|must|has to|is required|standard practice)\b/i;
/** Guard 4: words by which a press says what the mentor would do. "you would" is the learner's, and is not on it. */
export const MENTOR_STANCE = /\b(I would|I['’]d|I wouldn['’]t|if I were you|in your (place|shoes)|my advice|I recommend|I suggest)\b/i;
/** Guard 5: words by which a press presumes the call is wrong. */
export const PRESUMES = /\b(should(n['’]t| not)? have|instead of|reconsider|rethink|are you sure|why not|mistake|risky choice)\b/i;

/** The press check, one line a guard, in the order `pressFindings` applies them. Shown to the model as what the device refuses. */
export const PRESS_RULE_PROBLEMS: readonly string[] = [
  'It is not exactly one question ending with its only question mark.',
  'It says "wrong" or "incorrect", gives a verdict on the learner\'s work, or places it at a level.',
  'It states a rule: always, never, must, has to, is required, standard practice, or tells the learner what they need to or should do.',
  'It says what you would do: I would, I\'d, if I were you, in your place, my advice, I recommend, I suggest.',
  'It presumes the call is wrong: should have, instead of, reconsider, rethink, are you sure, why not, mistake, risky choice.',
  'It does not use the words of the consideration it names under "weighs".',
  'It brings in a name, number, date or contact that the text below does not give.',
];

/** One consideration a habit weighs: a line of the habit's card, or a fact the learner gave about the deal. */
export interface Consideration { id: string; says: string }

const SIDE_SAYS: Record<'customer' | 'vendor', string> = {
  customer: 'The company is the customer in this deal.',
  vendor: 'The company is the vendor in this deal.',
};

/**
 * Every consideration the habit weighs here (§6.5), in the order a press is offered them (ruling R18): for a deal, the side, value and
 * needs the learner gave; then the dimensions tagged on the statements that make the press due (`pressTriggers`, given `depth`); then the
 * other set poles in their dimension order (`CONTEXT_SAYS`, ids the dimension names); then the issue's habit cards' when_to_use lines
 * (`w1`…) and when_not lines (`n1`…), numbered across the habits in their order. Uncapped: guard 7's source.
 */
export function considerationsAll(issue: Issue, t: Triage, content: Pick<Content, 'habit'>, depth?: DepthIndex): Consideration[] {
  const out: Consideration[] = [];
  const c = t.context;
  if (c !== null) {
    if (!('audience' in c)) {
      const note = c.sideNote.trim();
      const side = c.side === 'other' ? `The company's side in this deal: ${note === '' ? 'neither customer nor vendor' : note}.` : SIDE_SAYS[c.side];
      out.push({ id: 'side', says: c.side !== 'other' && note !== '' ? `${side} ${note}` : side });
      if (c.value.trim() !== '') out.push({ id: 'value', says: `What the deal is worth: ${c.value.trim()}` });
      if (c.needs.trim() !== '') out.push({ id: 'needs', says: `What the company needs from the deal: ${c.needs.trim()}` });
    }
    const poles: Partial<Context> = c.poles;
    const triggers = depth === undefined ? [] : pressTriggers(issue, t, depth);
    const others = (Object.keys(CONTEXT_POLES) as Dimension[]).filter((d) => !triggers.includes(d));
    for (const d of [...triggers, ...others]) {
      const pole = poles[d];
      if (pole !== undefined) out.push({ id: d, says: (CONTEXT_SAYS[d] as Record<string, string>)[pole] });
    }
  }
  let w = 0;
  let n = 0;
  for (const id of issue.habits) {
    const card = content.habit(id);
    for (const says of card.when_to_use ?? []) out.push({ id: `w${++w}`, says });
    for (const says of card.when_not ?? []) out.push({ id: `n${++n}`, says });
  }
  return out;
}

/** The considerations a press is offered: the first CONSIDERATIONS_MAX of `considerationsAll`. */
export function considerationsFor(issue: Issue, t: Triage, content: Pick<Content, 'habit'>, depth?: DepthIndex): Consideration[] {
  return considerationsAll(issue, t, content, depth).slice(0, CONSIDERATIONS_MAX);
}

/** A chunk part's id as its parent's (`s13a` → `s13`); any other id as it is. */
const parentOf = (id: string) => id.replace(/^(s\d+)[a-z]+$/, '$1');

/** The text an issue stands on: its quote's section, its fact, or for a gap its topic and question. */
function standsOn(issue: Issue, t: Triage): string {
  if (issue.gap !== null) return `${issue.gap.topic}\n${issue.gap.question}`;
  if (issue.fact !== null) {
    const facts = t.reading !== null && 'facts' in t.reading ? t.reading.facts : [];
    return [facts[issue.fact] ?? '', 'question' in t.source ? t.source.question : ''].join('\n');
  }
  if (issue.quote === null) return '';
  const q = issue.quote;
  const section = 'sections' in t.source ? t.source.sections.find((s) => s.id === q.sectionId || s.id === parentOf(q.sectionId)) : undefined;
  return section?.text ?? q.text;
}

/**
 * An issue's text, for `habitsForIssue` when its call is first made (Task 8's ruling): the learner's title, and the quote, the fact, or
 * for a gap its question (a gap's title is its topic).
 */
export function issueText(issue: Issue, t: Triage): string {
  if (issue.gap !== null) return `${issue.gap.topic}\n${issue.gap.question}`;
  if (issue.fact !== null) {
    const facts = t.reading !== null && 'facts' in t.reading ? t.reading.facts : [];
    return `${issue.title}\n${facts[issue.fact] ?? ''}`;
  }
  return `${issue.title}\n${issue.quote?.text ?? ''}`;
}

/**
 * Whether the call on `issue` is pressed (the lead's ruling): a statement of his (not a model's) for one of the issue's habits holds in
 * the deal's context at a level other than the call takes it to (`CALL_LEVEL`), so the habit's own words pull the other way here. Never
 * twice on one issue, never on a call with no reason yet, never on an issue with no call. A product document or question is not pressed
 * by this rule: its calls are §6.10's (Task 11).
 */
export function pressDue(issue: Issue, t: Triage, depth: DepthIndex): boolean {
  if (productLens(t)) return false;
  if (issue.press !== null || issue.call === null || issue.reason.trim() === '') return false;
  return pressTriggers(issue, t, depth).length > 0;
}

/**
 * The dimensions tagged on the statements that pull against the call: his (not a model's) for one of the issue's habits, holding in the
 * context, at a level other than `CALL_LEVEL[call]`. Each dimension once, in the order found. Empty when there is no such statement or
 * the call is not a deal call.
 */
export function pressTriggers(issue: Issue, t: Triage, depth: DepthIndex): Dimension[] {
  const level = issue.call === null ? undefined : CALL_LEVEL[issue.call as DraftCall];
  if (level === undefined) return [];
  const poles: Partial<Context> = t.context?.poles ?? {};
  const out: Dimension[] = [];
  for (const h of issue.habits) {
    for (const e of depthEntriesOf(depth, h)) {
      if (e.call !== 'model' && holdsIn(e.tags, poles) && e.level !== level) {
        for (const tag of e.tags) if (!out.includes(tag.dimension)) out.push(tag.dimension);
      }
    }
  }
  return out;
}

/** The press's reply: the id of the consideration it weighs, and one question. */
export function pressSchema(ids: readonly string[]): z.ZodType<{ weighs: string; question: string }> {
  return z.object({
    weighs: z.enum(ids as [string, ...string[]]),
    question: z.string().overwrite(tidy).min(1).max(PRESS_QUESTION_MAX),
  });
}

const WHY = new WeakMap<Finding, ReAskReason>();
const finding = (why: ReAskReason, path: string, problem: string, says: string): Finding => {
  const f = triageFinding(path, problem, says);
  WHY.set(f, why);
  return f;
};
/** The re-ask's word: the first finding's. Exported for the product presses (Task 11), whose findings start with these. */
export const wordOf = (fs: Finding[]): ReAskReason => (fs.length > 0 ? (WHY.get(fs[0]) ?? 'refused reply') : 'refused reply');

const BROUGHT_IN: Record<NonNullable<ReturnType<typeof broughtIn>>, [ReAskReason, string]> = {
  name: ['brings in a name', BRINGS_IN_NAME],
  number: ['brings in a figure', BRINGS_IN_FIGURE],
  date: ['brings in a figure', BRINGS_IN_FIGURE],
  placeholder: ['brings in a placeholder', BRINGS_IN_PLACEHOLDER],
  contact: ['brings in a contact', BRINGS_IN_CONTACT],
};

/** What a press may draw names and figures from: the issue's section (or fact, or gap), the learner's own words, and the considerations. */
function sourceOf(issue: Issue, t: Triage, considerations: readonly Consideration[]): string {
  return [standsOn(issue, t), issue.title, issue.reason, issue.ask, issue.fallback, ...considerations.map((x) => x.says)].join('\n');
}

/**
 * What the device finds wrong with a press; empty when it may be shown. The seven guards, in PRESS_RULE_PROBLEMS's order:
 * 1. exactly one question, ending in its question mark; 2. no "wrong", no verdict, no rung; 3. no rule (`INSTRUCTS`, `RULE_WORDS`);
 * 4. nothing of what the mentor would do (`MENTOR_STANCE`); 5. no presuming the call is wrong (`PRESUMES`); 6. at least one content word
 * shared with the consideration it weighs, framing words (`FRAMING_WORDS`) not counted; 7. no name, figure, date or contact the source
 * lacks (`sourceOf`, over `source`: every consideration, `considerationsAll`, not only the ones offered).
 */
export function pressFindings(
  r: { weighs: string; question: string }, issue: Issue, t: Triage, considerations: readonly Consideration[], v: Vocabulary,
  source: readonly Consideration[] = considerations,
): Finding[] {
  const q = r.question;
  const out: Finding[] = [];
  const at = '"question"';
  const marks = (q.match(/\?/g) ?? []).length;
  if (marks !== 1 || !q.trimEnd().endsWith('?')) {
    out.push(finding('not one question', at, 'is not one question ending in a question mark', 'must be exactly one question, ending with its only question mark'));
  }
  if (SAYS_WRONG.test(q)) out.push(finding('wrong word', at, 'says "wrong" or "incorrect"', 'says "wrong" or "incorrect"; ask, never judge'));
  if (givesVerdict(q)) out.push(finding('verdict', at, 'gives a verdict', "judges the learner's call; ask a question and judge nothing"));
  if (namesRung(q)) out.push(finding('names a rung', at, 'names a rung of the ladder', "places the learner's work at a level; ask a question and place nothing"));
  if (INSTRUCTS.test(q) || RULE_WORDS.test(q)) {
    out.push(finding('states a rule', at, 'states a rule', 'states the habit as a rule the deal must follow; ask what in this deal makes the call right, and state no rule'));
  }
  if (MENTOR_STANCE.test(q)) {
    out.push(finding('says what it would do', at, 'says what the mentor would do', 'says what you would do; ask about the learner\'s call, and say nothing of your own'));
  }
  if (PRESUMES.test(q)) {
    out.push(finding('presumes the call', at, 'presumes the call is wrong', 'presumes the call is wrong; the deal may well justify it, so ask what in this deal makes it right'));
  }
  const weighed = considerations.find((x) => x.id === r.weighs);
  if (weighed === undefined || sharedContentWords(unframed(q), unframed(weighed.says)) < 1) {
    out.push(finding('names a habit otherwise', '"weighs"', 'does not use the words of the consideration it names',
      'does not name the consideration given under "weighs"; frame the question with that consideration\'s own words'));
  }
  const kind = broughtIn(q, sourceOf(issue, t, source), v);
  if (kind !== null) {
    const [why, says] = BROUGHT_IN[kind];
    out.push(finding(why, at, `brings in a ${kind} the source does not give`, says));
  }
  return out;
}

// ---- The prompt ----

/** The lead's ruling (§6.5), in one paragraph. New prompt text: unmeasured until Task 23. */
const RULING =
  'You mentor a lawyer who is sorting the issues in a draft agreement. On one issue they have made a call (fight, trade, accept or let go) and given their reason. ' +
  'Ask them what in this deal makes their call right, framed by one consideration that the habit below weighs. The context may well justify the call, so do not presume it is wrong, do not state the habit as a rule the deal must follow, and do not say what you would do or give a verdict. ' +
  'For example, a licensor on a $0 or low-dollar evaluation deal may rightly hold out for a cap on liability and for the software as-is with no warranties: the context justifies that call. ' +
  'A press of the kind wanted: "What about this deal makes the liability cap the place where you would spend your negotiation capital?"';

const ROLE = [
  RULING,
  'Choose one consideration from CONSIDERATIONS and use its words in your question. Never invent a name, number or date the text below does not give.',
  `The device refuses a reply where:\n${PRESS_RULE_PROBLEMS.map((x) => `- ${x}`).join('\n')}`,
  `Reply with JSON only, in exactly this shape: { "weighs": "<the id of one consideration>", "question": "<at most ${PRESS_QUESTION_MAX} characters>" }`,
  'Use United States spelling.',
].join('\n');

const CALL_WORDS: Record<DraftCall, string> = { fight: 'fight', trade: 'trade', accept: 'accept', let_go: 'let go' };

/** The issue, the learner's call and reason (and ask and fallback), and the considerations by id. Never a press's reply. */
function scenarioOf(issue: Issue, t: Triage, considerations: readonly Consideration[]): string {
  const out = [`ISSUE: ${fit(issue.title, 200)}`, `TEXT:\n${fit(standsOn(issue, t), 3000)}`];
  out.push(`THEIR CALL: ${CALL_WORDS[issue.call as DraftCall] ?? issue.call}`, `THEIR REASON: ${fit(issue.reason, 600)}`);
  if (issue.ask.trim() !== '') out.push(`THEIR ASK: ${fit(issue.ask, 600)}`);
  if (issue.fallback.trim() !== '') out.push(`THEIR FALLBACK: ${fit(issue.fallback, 600)}`);
  out.push(`CONSIDERATIONS:\n${considerations.map((x) => `${x.id}: ${x.says}`).join('\n')}`);
  return out.join('\n');
}

// ---- The call ----

/**
 * One press on the learner's call on issue `issueId`, when one is due (`pressDue`; null, and no call, when none is). One structured
 * `press_call` call, asked again (twice at most) while the device finds a problem (`pressFindings`), each time told what it was; a reply
 * still found wanting is `unusable`. The clearance is checked first, before anything else. Nothing is stored: the caller sets
 * `issue.press` (the reply null until the learner gives one) and records the turn.
 */
export async function pressCall(
  p: Provider, cleared: Cleared, t: Triage, issueId: string, content: Pick<Content, 'habit' | 'depth'>, v: Vocabulary, signal?: AbortSignal,
): Promise<CallResult<Press> | null> {
  assertCleared(cleared, p, t.id);
  const issue = t.issues.find((i) => i.id === issueId);
  const depth = content.depth();
  if (issue === undefined || !pressDue(issue, t, depth)) return null;
  const all = considerationsAll(issue, t, content, depth);
  const considerations = all.slice(0, CONSIDERATIONS_MAX);
  if (considerations.length === 0) return null;
  const parts = { role: ROLE, scenario: scenarioOf(issue, t, considerations) };
  const r = await retryWithFindings(
    p,
    { purpose: 'press_call', ...assemble(parts), schema: pressSchema(considerations.map((x) => x.id)), maxTokens: PRESS_MAX_TOKENS, signal },
    parts,
    (reply) => pressFindings(reply, issue, t, considerations, v, all),
    wordOf,
  );
  return r.ok ? { ok: true, value: { question: r.value.question, weighs: r.value.weighs, reply: null, at: Date.now(), ...(issue.call !== null ? { callAtPress: issue.call } : {}) } } : r;
}
