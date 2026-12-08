// Coaching the sweep (draft triage, Task 9; spec §6.4, §6.10): the mentor's hidden reading and the document's silences, turned into
// one question at a time, as far as the learner's level allows. Guided names the area or silence skipped as the learner goes; supported
// nudges toward a kind of area when they say they are done; independent asks one question about what they left out, once, after. The
// coach never says what the issue is: its words are held to a question, with no finding, no verdict, nothing the document lacks, and (short
// of naming) no section number or words of the passage. Help buttons in the sweep make no call of their own: they raise the strength of
// the coach they ask for. Engine code: it imports no UI.
import { z } from 'zod';
import { assemble } from '@/engine/budget';
import type { Finding } from '@/engine/generate-checks';
import { tidy } from '@/engine/generate-shape';
import type { Vocabulary } from '@/engine/own/identify';
import { BRINGS_IN_CONTACT, BRINGS_IN_FIGURE, BRINGS_IN_NAME, BRINGS_IN_PLACEHOLDER, broughtIn } from '@/engine/own/read';
import { namesRung } from '@/engine/own/rung-words';
import { fit } from '@/engine/prompts';
import { findQuote, words } from '@/engine/quote';
import type { Help } from '@/engine/session';
import { givesVerdict, SAYS_WRONG } from '@/engine/verdict';
import type { CallResult, Provider, ReAskReason } from '@/provider/types';
import { retryWithFindings, triageFinding } from './checks';
import { assertCleared, type Cleared } from './consent';
import { silences } from './issues';
import { topicPhrase, type Topic } from './topics';
import { productLens, type HiddenArea, type Issue, type Triage } from './types';

/** The most coach turns a guided sweep gets unasked. */
export const GUIDED_COACH_MAX = 5;
/** The most characters of a coach question. */
export const COACH_QUESTION_MAX = 300;
/** The size of the coach's reply: one question of up to 300 characters. */
export const COACH_MAX_TOKENS = 200;

/** What the coach is about: an area of the hidden reading the learner has not covered, or a silence they have not heard. */
export type CoachTarget = { area: HiddenArea } | { silence: Topic };
/** When the coach is asked: just after the learner added an issue, or when they say the sweep is done. */
export type CoachMoment = { when: 'added'; issueId: string } | { when: 'done' };
/** How far the coach goes: names the area or silence; points toward its kind; or asks one open question. */
export type CoachStrength = 'name' | 'kind' | 'ask';
/** A sweep's help button: Nudge me, Make it smaller, Show me. */
export type SweepHelp = Help | 'show';
/** A coach that is due. `withoutQuote` (Make it smaller): it names the passage without its words. */
export interface CoachDue { target: CoachTarget; strength: CoachStrength; withoutQuote?: true }

// ---- What is left to coach ----

/** A chunk part's id as its parent's (`s13a` → `s13`); any other id as it is. */
const parentOf = (id: string) => id.replace(/^(s\d+)[a-z]+$/, '$1');

/** Where a section stands in the document, by its id; a typed question's one section is first. Unknown: after every section. */
function sectionIndex(t: Triage, sectionId: string): number {
  if (!('sections' in t.source)) return 0;
  const i = t.source.sections.findIndex((s) => s.id === parentOf(sectionId));
  return i < 0 ? Number.MAX_SAFE_INTEGER : i;
}

/** The section a learner's issue is in: its quote's; a fact's is the typed question; a gap is in none. */
function issueSection(t: Triage, issue: Issue): number | null {
  if (issue.quote !== null) return sectionIndex(t, issue.quote.sectionId);
  if (issue.fact !== null) return 0;
  return null;
}

/**
 * The hidden reading's areas the learner's issues have not covered, in the document's order. A draft: an area with no learner issue
 * in its section. A product document or question (§6.10): an area whose kind no learner issue is filed under, so the nudge is a
 * skipped domain.
 */
export function uncovered(t: Triage): HiddenArea[] {
  const covered = productLens(t)
    ? (a: HiddenArea) => t.issues.some((i) => i.area === a.kind)
    : (a: HiddenArea) => t.issues.some((i) => i.quote !== null && parentOf(i.quote.sectionId) === parentOf(a.section));
  return t.hidden.areas
    .map((a, i) => ({ a, i, at: sectionIndex(t, a.section) }))
    .filter(({ a }) => !covered(a))
    .sort((x, y) => x.at - y.at || x.i - y.i)
    .map(({ a }) => a);
}

/**
 * The document's silences the learner has not heard, in the list's order: `silences(t)` (none until the reading is complete), less
 * those the learner said the document does address (`hidden.dismissed`) and those in an area a learner's gap is filed under. A passage
 * issue does not cover a silence.
 */
export function unheard(t: Triage): Topic[] {
  const gapAreas = new Set(t.issues.filter((i) => i.gap !== null).map((i) => i.area));
  return silences(t).filter((x) => !t.hidden.dismissed.includes(x.id) && !gapAreas.has(x.area));
}

/** A target's key on a coach turn: `area:<id>` or `silence:<topic id>`. */
export const targetKey = (target: CoachTarget): string => ('area' in target ? `area:${target.area.id}` : `silence:${target.silence.id}`);

const coachTurns = (t: Triage) => t.turns.filter((x) => x.kind === 'coach');
/** Coach turns the level gave unasked: a help-raised turn is the learner's ask and is not counted against the level. */
const unasked = (t: Triage) => coachTurns(t).filter((x) => x.help === undefined).length;

const STEPS: readonly CoachStrength[] = ['ask', 'kind', 'name'];
const stronger = (a: CoachStrength, b: CoachStrength): CoachStrength => (STEPS.indexOf(a) >= STEPS.indexOf(b) ? a : b);
const LEVEL_STRENGTH: Record<Triage['level'], CoachStrength> = { guided: 'name', supported: 'kind', independent: 'ask' };
/** A help button's strength: Nudge me gives a kind; Make it smaller and Show me name it (the first without the quote). */
const HELP_STRENGTH: Record<SweepHelp, CoachStrength> = { nudge: 'kind', smaller: 'name', show: 'name' };

/** At done: for the product lens the first silence comes first (a plan's silences are the larger part of the work); else the first area. */
function atDone(t: Triage, areas: HiddenArea[], quiet: Topic[]): CoachTarget | null {
  const area: CoachTarget | null = areas.length > 0 ? { area: areas[0] } : null;
  const silence: CoachTarget | null = quiet.length > 0 ? { silence: quiet[0] } : null;
  return productLens(t) ? (silence ?? area) : (area ?? silence);
}

/**
 * Whether the coach is due, about what and how strongly (spec §6.4). Never twice on one target, and nothing when nothing is left.
 * - Guided, at most GUIDED_COACH_MAX unasked turns. On 'added': the first uncovered area in a section before the newest issue's
 *   section; failing that, the first unheard silence in the newest issue's area; failing that, nothing. On 'done': as at done below.
 *   Strength 'name'.
 * - Supported: nothing on 'added'; on 'done', strength 'kind'.
 * - Independent: nothing on 'added'; on 'done', strength 'ask', once a sweep.
 * - At 'done' the product lens takes the first unheard silence before any uncovered area; a draft the area first.
 * - `help` (a sweep help button): the learner asks, so the level's timing and caps give way. The target is the last one coached if it
 *   is still open, else the one 'done' would take; the strength is the stronger of the level's and the button's.
 */
export function coachDue(t: Triage, m: CoachMoment, help?: SweepHelp): CoachDue | null {
  const allAreas = uncovered(t);
  const allQuiet = unheard(t);
  const coached = new Set(coachTurns(t).map((x) => x.target).filter((x) => x !== undefined));
  const areas = allAreas.filter((a) => !coached.has(targetKey({ area: a })));
  const quiet = allQuiet.filter((x) => !coached.has(targetKey({ silence: x })));

  if (help !== undefined) {
    const open: CoachTarget[] = [...allAreas.map((area) => ({ area })), ...allQuiet.map((silence) => ({ silence }))];
    const last = coachTurns(t).at(-1)?.target;
    const target = open.find((x) => targetKey(x) === last) ?? atDone(t, areas, quiet) ?? atDone(t, allAreas, allQuiet);
    if (target === null) return null;
    const strength = stronger(LEVEL_STRENGTH[t.level], HELP_STRENGTH[help]);
    return help === 'smaller' ? { target, strength, withoutQuote: true } : { target, strength };
  }

  const strength = LEVEL_STRENGTH[t.level];
  if (t.level === 'guided') {
    if (unasked(t) >= GUIDED_COACH_MAX) return null;
    if (m.when === 'added') {
      const issue = t.issues.find((i) => i.id === m.issueId);
      if (issue === undefined) return null;
      const at = issueSection(t, issue);
      const area = at === null ? undefined : areas.find((a) => sectionIndex(t, a.section) < at);
      if (area !== undefined) return { target: { area }, strength };
      const silence = quiet.find((x) => x.area === issue.area);
      return silence === undefined ? null : { target: { silence }, strength };
    }
  } else {
    if (m.when === 'added') return null;
    if (t.level === 'independent' && unasked(t) >= 1) return null;
  }
  const target = atDone(t, areas, quiet);
  return target === null ? null : { target, strength };
}

// ---- The reply and the device's checks ----

/** The coach's reply: one question. */
export const coachSchema: z.ZodType<{ question: string }> = z.object({ question: z.string().overwrite(tidy).min(1).max(COACH_QUESTION_MAX) });

const WHY = new WeakMap<Finding, ReAskReason>();
const finding = (why: ReAskReason, problem: string, says: string): Finding => {
  const f = triageFinding('"question"', problem, says);
  WHY.set(f, why);
  return f;
};
/** The re-ask's word: the first finding's. */
const wordOf = (fs: Finding[]): ReAskReason => (fs.length > 0 ? (WHY.get(fs[0]) ?? 'refused reply') : 'refused reply');

const BROUGHT_IN: Record<NonNullable<ReturnType<typeof broughtIn>>, [ReAskReason, string]> = {
  name: ['brings in a name', BRINGS_IN_NAME],
  number: ['brings in a figure', BRINGS_IN_FIGURE],
  date: ['brings in a figure', BRINGS_IN_FIGURE],
  placeholder: ['brings in a placeholder', BRINGS_IN_PLACEHOLDER],
  contact: ['brings in a contact', BRINGS_IN_CONTACT],
};

/** A section, clause, article or paragraph by its number, or a § sign before one. */
const SECTION_NUMBER = /\b(?:sections?|clauses?|articles?|paragraphs?|sec\.)\s*\d|§\s*\d/i;
/** Words that state a finding about a document's silence: the coach asks, it does not find. */
export const STATES_A_FINDING = /\b(fails?|lacks?|violat\w*|non-?complian\w*|illegal|unlawful)\b/i;
/** The fewest words in a row that count as repeating a text. */
const RUN = 3;

/** Whether `a` and `b` share a run of RUN words or more: `findQuote`, and by word for a text too short for its run rule. */
function sharesRun(a: string, b: string): boolean {
  if (b.trim() === '') return false;
  if (findQuote(a, [b]) !== null && words(a).length >= RUN) return true;
  const x = words(a).map((w) => w.word);
  const y = words(b).map((w) => w.word).join(' ');
  for (let i = 0; i + RUN <= x.length; i++) if (` ${y} `.includes(` ${x.slice(i, i + RUN).join(' ')} `)) return true;
  return false;
}

/** The section an area is in, or null (a typed question). */
function sectionOf(t: Triage, area: HiddenArea) {
  return 'sections' in t.source ? (t.source.sections.find((s) => s.id === parentOf(area.section)) ?? null) : null;
}

/** The context's own words: what the learner gave or confirmed at the context step. */
function contextText(t: Triage): string {
  const c = t.context;
  if (c === null) return '';
  return 'audience' in c ? [c.does, c.dataFlow, c.users, c.aim, c.sectorNote, c.regions].join('\n') : [c.sideNote, c.needs, c.value].join('\n');
}

/** What a coach question may draw names and figures from: the area's section (or the question), or the silence's topic and context; and the learner's titles. */
function sourceOf(target: CoachTarget, t: Triage): string {
  const titles = t.issues.map((i) => i.title);
  if ('silence' in target) return [target.silence.label, topicPhrase(target.silence.id) ?? '', contextText(t), ...titles].join('\n');
  const text = 'question' in t.source ? t.source.question : (sectionOf(t, target.area)?.text ?? '');
  return [text, ...titles].join('\n');
}

/** Whether the question names the area's section by its own number (`9.2`, `12`), not part of a longer number. */
function namesNumber(question: string, number: string | null): boolean {
  if (number === null || number === '') return false;
  const n = number.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\d.])${n}(?![\\d]|\\.\\d)`).test(question);
}

const NAMES_SECTION = 'names the section or repeats its words; point toward the kind of thing to look at without naming the section, its number or its words';
const NAMES_QUESTION = 'repeats the topic it should only point toward; name the area if you like, but not the topic itself';
const QUOTES_PASSAGE = "repeats the passage's words; name the section without quoting it";

/**
 * What the device finds wrong with a coach question; empty when it may be shown.
 * - Exactly one question mark, at the end.
 * - No "wrong" (`SAYS_WRONG`), no verdict (`givesVerdict`), no rung (`namesRung`).
 * - No name, figure or date the source lacks (`broughtIn`): the area's section text (or the typed question), or for a silence the
 *   topic's label and phrase (`topicPhrase`) and the context; and the learner's issue titles.
 * - At 'kind' and 'ask': an area's question names no section number and shares no run of three words with the area's quote; a
 *   silence's shares none with the topic's label or phrase. At 'name' with `withoutQuote` (Make it smaller), none with the quote.
 * - A silence's question states no finding about the document (`STATES_A_FINDING`).
 */
export function coachFindings(
  question: string, target: CoachTarget, strength: CoachStrength, t: Triage, v: Vocabulary, opts: { withoutQuote?: boolean } = {},
): Finding[] {
  const out: Finding[] = [];
  const marks = (question.match(/\?/g) ?? []).length;
  if (marks !== 1 || !question.trimEnd().endsWith('?')) {
    out.push(finding('not one question', 'is not one question ending in a question mark', 'must be exactly one question, ending with its only question mark'));
  }
  if (SAYS_WRONG.test(question)) out.push(finding('wrong word', 'says "wrong" or "incorrect"', 'says "wrong" or "incorrect"; ask, never judge'));
  if (givesVerdict(question)) out.push(finding('verdict', 'gives a verdict', "judges the learner's work; ask a question and judge nothing"));
  if (namesRung(question)) out.push(finding('names a rung', 'names a rung of the ladder', "places the learner's work at a level; ask a question and place nothing"));
  if ('silence' in target && STATES_A_FINDING.test(question)) {
    out.push(finding('states a finding', 'states a finding about the document',
      'says the document fails, lacks or breaks something; ask what the learner would want to know or ask, and state no finding'));
  }
  const kind = broughtIn(question, sourceOf(target, t), v);
  if (kind !== null) {
    const [why, says] = BROUGHT_IN[kind];
    out.push(finding(why, `brings in a ${kind} the source does not give`, says));
  }
  const nudge = strength === 'kind' || strength === 'ask';
  if ('area' in target) {
    const number = sectionOf(t, target.area)?.number ?? null;
    if (nudge && (SECTION_NUMBER.test(question) || namesNumber(question, number) || sharesRun(question, target.area.quote))) {
      out.push(finding('names a section', 'names the section or repeats its words', NAMES_SECTION));
    } else if (strength === 'name' && opts.withoutQuote === true && sharesRun(question, target.area.quote)) {
      out.push(finding('names a section', "repeats the passage's words", QUOTES_PASSAGE));
    }
  } else if (nudge) {
    const named = sharesRun(question, target.silence.label) || sharesRun(question, topicPhrase(target.silence.id) ?? '');
    if (named || SECTION_NUMBER.test(question)) out.push(finding('names a section', 'names the topic it should only point toward', NAMES_QUESTION));
  }
  return out;
}

// ---- The prompt ----

const ROLE_HEAD = [
  'You coach a lawyer who is going through a document (or a question they typed) and listing the issues they see. They do the finding; you help them look further.',
  'Ask exactly one short question, ending with its only question mark. Never say what the issue is, never judge their list, never say anything is wrong, and never say what you would do.',
  'Never invent a name, number or date the text below does not give.',
  `Reply with JSON only, in exactly this shape: { "question": "<at most ${COACH_QUESTION_MAX} characters>" }`,
].join('\n');

/** What to do, by target and strength. */
function taskOf(due: CoachDue, t: Triage): string {
  const whom = productLens(t) ? 'the team' : 'the other side';
  if ('silence' in due.target) {
    const head = `The document does not address something under AREA. Ask what the lawyer would want to know, or would ask ${whom}, about it. Never say the document fails, lacks or breaks anything.`;
    if (due.strength === 'name') return `${head} Name the topic under TOPIC.`;
    if (due.strength === 'kind') return `${head} You may name the area, but not the topic itself.`;
    return 'Ask one open question about what the document may leave out that they have not yet asked about. You may name the area under AREA, but not the topic itself. Never say the document fails, lacks or breaks anything.';
  }
  if (due.strength === 'name') {
    return due.withoutQuote === true
      ? 'They have not yet looked at the passage under PASSAGE. Point them to it by its section, and ask what they make of it, without quoting its words.'
      : 'They have not yet looked at the passage under PASSAGE. Point them to it by its section, and ask what they make of it.';
  }
  if (due.strength === 'kind') return 'Point them toward the kind of thing under AREA without naming the section, its number or any of its words.';
  return 'Ask one open question about what their list may have left out, without naming any section, number or words of the document.';
}

/** The scenario: the area's kind, and at 'name' its section; or the silence's area, and at 'name' its topic; the context; and their list. */
function scenarioOf(due: CoachDue, t: Triage): string {
  const out: string[] = [];
  if ('silence' in due.target) {
    const x = due.target.silence;
    out.push(`AREA: ${x.area}`);
    if (due.strength === 'name') out.push(`TOPIC: ${topicPhrase(x.id) ?? x.label}`);
    const c = contextText(t).trim();
    if (c !== '') out.push(`CONTEXT:\n${fit(c, 1200)}`);
  } else {
    const a = due.target.area;
    out.push(`AREA: ${a.kind}`);
    if (due.strength === 'name') {
      const s = sectionOf(t, a);
      const label = s === null ? 'the question' : s.number !== null ? `Section ${s.number}` : s.heading || 'the passage';
      const text = 'question' in t.source ? t.source.question : (s?.text ?? '');
      out.push(`PASSAGE (${label}):\n${fit(text, 3000)}`);
    }
  }
  const titles = t.issues.map((i) => `- ${fit(i.title, 120)}`);
  out.push(titles.length > 0 ? `THEIR LIST SO FAR:\n${fit(titles.join('\n'), 1500)}` : 'THEIR LIST SO FAR: nothing yet.');
  return out.join('\n');
}

// ---- The call ----

/**
 * One coach question for the sweep, when one is due (`coachDue`; null, and no call, when none is). One structured call, asked again
 * (twice at most) while the device finds a problem (`coachFindings`), each time told what it was; a question still found wanting is
 * `unusable`. The clearance is checked first, before anything else. Nothing is stored: the caller records the turn (`coachTurn`).
 */
export async function coachSweep(
  p: Provider, cleared: Cleared, t: Triage, m: CoachMoment, v: Vocabulary, signal?: AbortSignal, help?: SweepHelp,
): Promise<CallResult<string> | null> {
  assertCleared(cleared, p, t.id);
  const due = coachDue(t, m, help);
  if (due === null) return null;
  const parts = { role: `${ROLE_HEAD}\n${taskOf(due, t)}\nUse United States spelling.`, scenario: scenarioOf(due, t) };
  const opts = { withoutQuote: due.withoutQuote === true };
  const r = await retryWithFindings(
    p,
    { purpose: 'coach_sweep', ...assemble(parts), schema: coachSchema, maxTokens: COACH_MAX_TOKENS, signal },
    parts,
    (reply) => coachFindings(reply.question, due.target, due.strength, t, v, opts),
    wordOf,
  );
  return r.ok ? { ok: true, value: r.value.question } : r;
}

// ---- What is recorded ----

/** The coach turn to append to `Triage.turns`: the question, its target's key, and the help button that asked for it, if any. */
export function coachTurn(question: string, due: CoachDue, at: number, help?: SweepHelp): Triage['turns'][number] {
  return { at, text: question, kind: 'coach', target: targetKey(due.target), ...(help === undefined ? {} : { help }) };
}

/** The triage with a sweep help button recorded on its sweep-level list. No call; nothing on the habit map. */
export function recordSweepHelp(t: Triage, help: SweepHelp): Triage {
  return { ...t, sweepHelp: [...(t.sweepHelp ?? []), help] };
}
