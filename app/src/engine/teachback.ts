/**
 * Teach-back (M3 Task 6): a learner who has Repeated a habit explains it to a simulated first-year. Two calls follow, each with its
 * re-asks (engine/calls.ts `TEACH_BACK_CALLS`), and neither is part of a session:
 *
 * - the first-year's question (`askFirstYear`): one short invented look-alike case where the usual move may not hold, and one
 *   question about it, built on what the explanation said;
 * - the mentor's reading (`readTeachBack`): whether the explanation says when the habit applies and when it does not, whether the
 *   answer takes up the case, each with the learner's words, and one note.
 *
 * Credit is decided on the device (`creditOf`), and only for a quote found in the learner's own words, in the right text, that does
 * not repeat TEACH_BACK.cardRun or more consecutive words of the card. "I'm not sure" as the answer makes no reading. Nothing here
 * stores anything: a failed, refused, cancelled or unusable call returns its failure and no value, and the caller records nothing.
 * Both prompts are built from `assemble`'s fixed slots and take no records, so neither grows with the learner's history.
 */
import { z } from 'zod';
import type { HabitCard } from '@/content/schema';
import { TEACH_BACK } from '@/config/thresholds';
import { assemble, BudgetError, CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import { sentencesOf } from '@/engine/generate-checks';
import { FEEDBACK_HEAD } from '@/engine/generate';
import { realNameIn } from '@/engine/names';
import { ADVERB_FIRST, LIKED_HOW, PRAISE_ONLY } from '@/engine/opener';
import { namesRung } from '@/engine/own/rung-words';
import type { Shown, TeachRead } from '@/engine/progress';
import { OTHER_SCRIPT_PROBLEM, otherScriptProblems } from '@/engine/script-check';
import { fit } from '@/engine/prompts';
import { findQuote, isUnsure, words } from '@/engine/quote';
import { givesVerdict, SAYS_WRONG } from '@/engine/verdict';
import { structuredWithRetry } from '@/provider/retry';
import type { CallResult, Provider, ReAskReason, StructuredRequest } from '@/provider/types';

type Prompt = { system: string; user: string };

/** The longest case and question the first-year may write, in characters. */
export const FIRST_YEAR_MAX = { case: 400, question: 240 } as const;
/** The longest note the mentor's reading may carry, in characters. */
export const TEACH_NOTE_MAX = 600;
/** The size of each reply the engine wants, in tokens. */
export const TEACH_BACK_TOKENS = { question: 500, read: 700 } as const;

/** Words as the learner counts them on the screen ("{n} of 150 words"): runs of characters between white space. */
export const wordCount = (text: string): number => (text.trim() === '' ? 0 : text.trim().split(/\s+/).length);

/** A learner's text over its word or character limit is refused, never cut: the screen should have stopped it. */
function checkLearner(text: string, maxWords: number, what: string): void {
  if (text.length > MAX_ANSWER_CHARS) {
    throw new BudgetError(`The ${what} is ${text.length} characters; the most allowed is ${MAX_ANSWER_CHARS}. The interface should have capped it.`);
  }
  const n = wordCount(text);
  if (n > maxWords) throw new BudgetError(`The ${what} is ${n} words; the most allowed is ${maxWords}. The interface should have capped it.`);
}

/** The first-year's texts, as the reading is given them: within the schema's caps, or refused. */
function checkFirstYear(t: { caseText: string; question: string }): void {
  if (t.caseText.length > FIRST_YEAR_MAX.case) throw new BudgetError(`The case is ${t.caseText.length} characters; its cap is ${FIRST_YEAR_MAX.case}.`);
  if (t.question.length > FIRST_YEAR_MAX.question) throw new BudgetError(`The question is ${t.question.length} characters; its cap is ${FIRST_YEAR_MAX.question}.`);
}

/** At most this many entries of each of the card's lists go in the card slot, so each keeps a fair share of it. */
const CARD_LIST_MOST = 8;

/**
 * The card slot: the habit's name, then each list under its heading, one entry a line. Whole when it fits; otherwise every entry is
 * cut to an equal share, so the slot never exceeds its cap whatever the card holds.
 */
function cardSlot(card: HabitCard, lists: readonly (readonly [string, readonly string[]])[]): string {
  const room = SLOTS.card * CHARS_PER_TOKEN;
  const head = `Habit: ${fit(card.name, 120)}`;
  const kept = lists.map(([h, items]) => [h, items.slice(0, CARD_LIST_MOST)] as const);
  const render = (each?: number) =>
    [head, ...kept.flatMap(([h, items]) => [h, ...items.map((i) => `- ${each === undefined ? i : fit(i, each)}`)])].join('\n');
  const whole = render();
  if (whole.length <= room) return whole;
  const n = kept.reduce((s, [, items]) => s + items.length, 0);
  // Each heading costs its length and a line break; each entry "\n- " and its text.
  const fixed = head.length + kept.reduce((s, [h]) => s + h.length + 1, 0) + n * 3;
  return render(Math.max(1, Math.floor((room - fixed) / Math.max(1, n))));
}

const WHEN_HEAD = 'When to use it:';
const WHEN_NOT_HEAD = 'When not to use it:';
const KEY_IDEAS_HEAD = 'Key ideas:';

/** What the user text's slots are headed in these prompts. */
const EXPLANATION_HEADING = "THE LEARNER'S EXPLANATION";
const CASE_HEADING = "THE FIRST-YEAR'S CASE";
const ANSWER_HEADING = "THE LEARNER'S ANSWER";
const FEEDBACK_HEADING = 'YOUR LAST REPLY';

/** The block a re-ask carries: the generator's own head line and each reason, quoting nothing the model wrote. */
const feedbackOf = (problems: readonly string[]): string => [FEEDBACK_HEAD, ...problems.map((p) => `- ${p}`)].join('\n');

// ---------------------------------------------------------------------------------------------------------------------------
// The first-year's question

export const FirstYearSchema: z.ZodType<{ case: string; question: string }> = z.object({
  case: z.string().trim().min(1).max(FIRST_YEAR_MAX.case),
  question: z.string().trim().min(1).max(FIRST_YEAR_MAX.question),
});

export const FIRST_YEAR_ROLE = [
  'You play a first-year lawyer who has just joined the team. A colleague has explained one reasoning habit to you in their own words; the explanation is below. You are given the habit card only so that your case tests the habit fairly: speak as someone who knows the habit only from the explanation.',
  "Write one short invented case that looks like the habit's usual situation but where its usual move may not hold: one circumstance differs, so a careful counsel would have to decide whether the habit still applies, or how far.",
  'Then ask one question about your case, built on what the explanation said, that the colleague can answer in a few sentences.',
  `- The case is at most ${FIRST_YEAR_MAX.case} characters, in plain words, and asks nothing: no question mark in it. Every company and person in it is invented: never name a real company.`,
  `- The question is at most ${FIRST_YEAR_MAX.question} characters and is exactly one question, with one question mark.`,
  '- Do not answer your own question, and do not say whether the explanation is right.',
  '- The case and the question agree: the case never contradicts itself and gives one date for each deadline, the question asks only about what the case says and contradicts none of it, and neither names the habit.',
  '- Never use the words "wrong" or "incorrect".',
  'Reply with JSON only, in exactly this shape: { "case": "<the case>", "question": "<the question>" }',
].join('\n');

/** `feedback`: on a re-ask, what was refused (`feedbackOf`). */
export function firstYearPrompt(card: HabitCard, explanation: string, feedback?: string): Prompt {
  checkLearner(explanation, TEACH_BACK.wordsMax, 'explanation');
  const card_ = cardSlot(card, [[WHEN_HEAD, card.when_to_use], [WHEN_NOT_HEAD, card.when_not], [KEY_IDEAS_HEAD, card.key_ideas]]);
  return assemble(
    { role: FIRST_YEAR_ROLE, card: card_, conversation: feedback, answer: explanation },
    { headings: { conversation: FEEDBACK_HEADING, answer: EXPLANATION_HEADING } },
  );
}

/** What a re-ask of the first-year says was refused. */
export const NOT_ONE_QUESTION_PROBLEM = 'the question must be exactly one question, with one question mark';
export const CASE_ASKS_PROBLEM = 'the case must hold no question mark; ask only in the question';
export const WRONG_WORD_PROBLEM = 'uses a word the mentor never says: wrong or incorrect';
export const REAL_NAME_PROBLEM = 'names a real company; every company in the case must be invented';

const QUESTION_MARKS = /[?？]/g;

/** Why the first-year's reply may not be used, each in plain words; empty when it may. */
export function firstYearProblems(r: { case: string; question: string }): string[] {
  const out: string[] = [];
  if ((r.question.match(QUESTION_MARKS) ?? []).length !== 1) out.push(NOT_ONE_QUESTION_PROBLEM);
  if (/[?？]/.test(r.case)) out.push(CASE_ASKS_PROBLEM);
  if (SAYS_WRONG.test(r.case) || SAYS_WRONG.test(r.question)) out.push(WRONG_WORD_PROBLEM);
  if (realNameIn(r.case) !== null || realNameIn(r.question) !== null) out.push(REAL_NAME_PROBLEM);
  return out;
}

const firstYearReason = (problem: string | undefined): ReAskReason =>
  problem === NOT_ONE_QUESTION_PROBLEM ? 'not one question' : problem === CASE_ASKS_PROBLEM ? 'asks a question' : problem === WRONG_WORD_PROBLEM ? 'wrong word' : problem === REAL_NAME_PROBLEM ? 'brings in a name' : problem === OTHER_SCRIPT_PROBLEM ? 'another script' : 'refused reply';

/** A reply refused after the last re-ask: the call could not be used, and nothing is taken from it. */
const refusedAfterReasks = (what: string) => ({ ok: false as const, reason: 'unusable' as const, message: `${what} was refused after every re-ask` });

/**
 * The first-year's case and question. A reply `firstYearProblems` refuses is asked for again, saying why, at most MAX_REASKS times;
 * one still refused then is `unusable`.
 */
export async function askFirstYear(
  p: Provider, card: HabitCard, explanation: string, signal?: AbortSignal,
): Promise<CallResult<{ caseText: string; question: string }>> {
  type Reply = { case: string; question: string };
  // Its own rules, then a letter from another script: the learner's only words here are the explanation.
  const problems = (v: Reply) => [...firstYearProblems(v), ...otherScriptProblems([v.case, v.question], explanation)];
  const refused = (v: Reply) => problems(v).length > 0;
  const revise = (req: StructuredRequest<Reply>, v: Reply) => ({ ...req, ...firstYearPrompt(card, explanation, feedbackOf(problems(v))) });
  const r = await structuredWithRetry(
    p,
    { purpose: 'teachback_question', ...firstYearPrompt(card, explanation), schema: FirstYearSchema, maxTokens: TEACH_BACK_TOKENS.question, signal },
    refused, revise, undefined, (v) => firstYearReason(problems(v)[0]),
  );
  if (!r.ok) return r;
  if (refused(r.value)) return refusedAfterReasks("the first-year's question");
  return { ok: true, value: { caseText: r.value.case, question: r.value.question } };
}

// ---------------------------------------------------------------------------------------------------------------------------
// The mentor's reading

const ShownSchema = z.object({ shown: z.boolean(), quote: z.string().max(TEACH_NOTE_MAX) });
export const TeachReadSchema: z.ZodType<{ when: Shown; when_not: Shown; answered: Shown; note: string }> = z.object({
  when: ShownSchema,
  when_not: ShownSchema,
  answered: ShownSchema,
  note: z.string().trim().min(1).max(TEACH_NOTE_MAX),
});

export const TEACH_READ_ROLE = [
  "You read how a learner explained one reasoning habit to a first-year lawyer, and the learner's answer to the first-year's question about a short case. You judge three things, each with the learner's words that show it, and write one note to the learner.",
  'Reply with JSON only, in exactly this shape:',
  `{ "when": { "shown": boolean, "quote": "<the learner's words, or empty>" }, "when_not": { "shown": boolean, "quote": "<the learner's words, or empty>" }, "answered": { "shown": boolean, "quote": "<the learner's words, or empty>" }, "note": "<one note, at most ${TEACH_NOTE_MAX} characters>" }`,
  '- "when": true only if the explanation states a situation in which the habit applies, in any wording. Saying what the habit is, naming it, or describing its move does not show it, and neither does a situation implied only as the opposite of when it does not apply.',
  '- "when_not": true only if the explanation says when the habit does not apply, or when less of it is enough, in any wording. Saying what the habit is, or naming it, does not show it.',
  '- "answered": true only if the answer takes up the first-year\'s case and question and says whether, or how far, the habit applies there. An answer that only restates when the habit matters in general, avoids the question, or says the learner does not know does not show it.',
  '- Each "quote" is copied word for word: for "when" and "when_not" from the explanation, for "answered" from the answer. At least three words, or the whole text if it is shorter than six words. Use an empty quote when "shown" is false.',
  "- Judge the learner's own words. The habit card is given so that you know the habit; wording copied from it does not show that the learner understands it.",
  '- The note is one or two sentences of plain text: what the explanation and the answer show, and what they leave out of when the habit applies or does not. Say nothing about the merits of the case itself. Open with that observation itself. No praise and no judgement of the whole. Never use the words "wrong" or "incorrect". Do not place the explanation at a level.',
].join('\n');

/** `feedback`: on a re-ask, what was refused (`feedbackOf`). */
export function teachReadPrompt(
  card: HabitCard, t: { explanation: string; caseText: string; question: string; answer: string }, feedback?: string,
): Prompt {
  checkLearner(t.explanation, TEACH_BACK.wordsMax, 'explanation');
  checkLearner(t.answer, TEACH_BACK.answerWordsMax, 'answer');
  checkFirstYear(t);
  const card_ = cardSlot(card, [[WHEN_HEAD, card.when_to_use], [WHEN_NOT_HEAD, card.when_not]]);
  return assemble(
    { role: TEACH_READ_ROLE, card: card_, scenario: t.explanation, point: `Case: ${t.caseText}\nQuestion: ${t.question}`, conversation: feedback, answer: t.answer },
    { headings: { scenario: EXPLANATION_HEADING, point: CASE_HEADING, conversation: FEEDBACK_HEADING, answer: ANSWER_HEADING } },
  );
}

/** What a re-ask of the reading says was refused about its note. */
export const PRAISE_PROBLEM = 'the note opens with praise; open with the observation itself';
export const VERDICT_PROBLEM = 'the note says the explanation is right or good; say what it shows without judging it';
export const RUNG_PROBLEM = 'the note names a level; say what it shows without naming a level';
export const NOTE_WRONG_PROBLEM = 'the note uses a word the mentor never says: wrong or incorrect';

/**
 * Teach-back's own praise openers, on top of the shared forms (engine/opener.ts is not widened: it shapes the live answer-read). A
 * note whose first word is one of these, in any case, or that opens "You did a great job" or "You did a good job".
 */
export const TEACH_PRAISE_FIRST_WORDS: readonly string[] = [
  'great', 'good', 'nice', 'nicely', 'excellent', 'strong', 'solid', 'clear', 'clearly', 'thoughtful', 'thoughtfully', 'well', 'expertly',
  'impressive',
];
const DID_A_GOOD_JOB = /^you\s+did\s+an?\s+(?:great|good)\s+job\b/i;
/** "You" and then one of the same words: "You clearly explained …", "You well described …". Built from the list, so the two cannot drift. */
const YOU_THEN_PRAISE = new RegExp(`^you\\s+(?:${TEACH_PRAISE_FIRST_WORDS.join('|')})\\b`, 'i');

/** Whether a note opens with praise: the shared forms (engine/opener.ts), whatever would be left after them, or teach-back's own. */
function opensWithPraise(note: string): boolean {
  const t = note.trimStart();
  if (LIKED_HOW.test(t) || ADVERB_FIRST.test(t)) return true;
  const first = words(t)[0];
  if (first !== undefined && first.start === 0 && TEACH_PRAISE_FIRST_WORDS.includes(first.word)) return true;
  if (DID_A_GOOD_JOB.test(t)) return true;
  if (YOU_THEN_PRAISE.test(t)) return true;
  const sentence = sentencesOf(t)[0];
  return sentence !== undefined && t.startsWith(sentence) && PRAISE_ONLY.test(sentence);
}

/** Why the reading's note may not be shown, each in plain words; empty when it may. The note opens with the observation itself. */
export function noteProblems(note: string): string[] {
  const out: string[] = [];
  if (opensWithPraise(note)) out.push(PRAISE_PROBLEM);
  if (givesVerdict(note)) out.push(VERDICT_PROBLEM);
  if (namesRung(note)) out.push(RUNG_PROBLEM);
  if (SAYS_WRONG.test(note)) out.push(NOTE_WRONG_PROBLEM);
  return out;
}

const noteReason = (problem: string | undefined): ReAskReason =>
  problem === PRAISE_PROBLEM ? 'opens with praise' : problem === VERDICT_PROBLEM ? 'verdict' : problem === RUNG_PROBLEM ? 'names a rung' : problem === NOTE_WRONG_PROBLEM ? 'wrong word' : problem === OTHER_SCRIPT_PROBLEM ? 'another script' : 'refused reply';

const NOT_SHOWN: Shown = { shown: false, quote: '' };

/**
 * Which words of the learner's text (by index into `words(text)`) lie in a run of TEACH_BACK.cardRun or more consecutive words
 * the text shares with one of the card's texts, compared as `findQuote` normalises them. A run is found in the learner's text, not
 * in a quote: a short quote taken from inside pasted card text is still inside it.
 */
function copiedWords(text: readonly string[], cardTexts: readonly (readonly string[])[]): boolean[] {
  const copied = new Array<boolean>(text.length).fill(false);
  for (const c of cardTexts) {
    let prev = new Array<number>(c.length + 1).fill(0);
    for (let i = 1; i <= text.length; i++) {
      const row = new Array<number>(c.length + 1).fill(0);
      for (let j = 1; j <= c.length; j++) {
        if (text[i - 1] !== c[j - 1]) continue;
        row[j] = prev[j - 1] + 1;
        if (row[j] >= TEACH_BACK.cardRun) for (let k = i - row[j]; k < i; k++) copied[k] = true;
      }
      prev = row;
    }
  }
  return copied;
}

/**
 * Every text of a habit's card the learner can read in the panel: its one line, and each section "Read the whole card" shows
 * (ui/map/WholeCard.tsx): when to use, when not, key ideas, wrong turns, what to look for, examples, pitfalls (sign and remedy as one
 * line, as drawn) and the three levels. Pasted from any of them, words are the card's, not the learner's.
 */
export function readableTexts(card: HabitCard): string[] {
  return [
    card.one_line,
    ...card.when_to_use,
    ...card.when_not,
    ...card.key_ideas,
    ...card.misconceptions,
    ...card.criteria.map((c) => c.statement),
    ...card.examples,
    ...card.pitfalls.map((p) => `${p.sign}: ${p.remedy}`),
    card.levels.novice,
    card.levels.competent,
    card.levels.expert,
  ];
}

/** The learner's words for a part the model marks shown: the span `findQuote` finds in the right text, or null. */
const spanOf = (s: Shown, text: string) => (s.shown ? findQuote(s.quote, [text]) : null);

/** The parts the model marks shown whose quote is not found in the right text (the explanation for when and when-not, the answer for answered). */
export function unfoundParts(r: { when: Shown; when_not: Shown; answered: Shown }, t: { explanation: string; answer: string }): ('when' | 'when_not' | 'answered')[] {
  const parts = [['when', r.when, t.explanation], ['when_not', r.when_not, t.explanation], ['answered', r.answered, t.answer]] as const;
  return parts.filter(([, s, text]) => s.shown && spanOf(s, text) === null).map(([k]) => k);
}

/**
 * The device's credit. A part is shown only when the model says so, its quote is found (`findQuote`) in the right text (the
 * explanation for `when` and `when_not`, the answer for `answered`), and the words found do not overlap a run of the learner's text
 * of TEACH_BACK.cardRun or more consecutive words shared with any text of the card the learner can read (`readableTexts`), compared as
 * `findQuote` normalises them; such a part sets `cardWords`. A shown part keeps the learner's words as written. An answer that is
 * "I'm not sure" is never answered.
 */
export function creditOf(
  r: { when: Shown; when_not: Shown; answered: Shown }, card: HabitCard, t: { explanation: string; answer: string },
): { read: TeachRead; cardWords: boolean } {
  const cardTexts = readableTexts(card).map((x) => words(x).map((w) => w.word));
  let cardWords = false;
  const one = (s: Shown, text: string): Shown => {
    const span = spanOf(s, text);
    if (span === null) return NOT_SHOWN;
    const all = words(text);
    const copied = copiedWords(all.map((w) => w.word), cardTexts);
    if (all.some((w, i) => copied[i] && w.start < span.end && w.end > span.start)) {
      cardWords = true;
      return NOT_SHOWN;
    }
    return { shown: true, quote: span.text };
  };
  const read: TeachRead = {
    when: one(r.when, t.explanation),
    whenNot: one(r.when_not, t.explanation),
    answered: isUnsure(t.answer) ? NOT_SHOWN : one(r.answered, t.answer),
  };
  return { read, cardWords };
}

/** What a re-ask of the reading says when a part marked shown has a quote not found in its text (design §5.1: no quote, no tick). */
export const QUOTE_NOT_FOUND_PROBLEM =
  'a part marked shown has a quote that is not copied word for word from its text (the explanation for when and when_not, the answer for answered); copy the learner\'s words exactly, or mark it not shown';

/**
 * The outcome of a teach-back's reading. `read`: the device's credit (`creditOf`), the note and whether it was taught. `unsure`: the
 * answer was "I'm not sure", so nothing was read and nothing is judged; the caller records no teach-back for it.
 */
export type TeachBackOutcome =
  | { kind: 'read'; read: TeachRead; note: string; taught: boolean; cardWords: boolean }
  | { kind: 'unsure' };

/**
 * Why the reading's reply may not be used: its note's problems, a letter from another script in the note that the learner did not write
 * (their words here: the explanation and the answer), then a quote marked shown and not found. Card words are never one.
 */
function readProblems(v: { when: Shown; when_not: Shown; answered: Shown; note: string }, t: { explanation: string; answer: string }): string[] {
  return [...noteProblems(v.note), ...otherScriptProblems(v.note, [t.explanation, t.answer]), ...(unfoundParts(v, t).length > 0 ? [QUOTE_NOT_FOUND_PROBLEM] : [])];
}

/**
 * The mentor's reading of a teach-back. An answer that is "I'm not sure" makes no call and is `{ kind: 'unsure' }`: no read, no
 * judgement of the explanation. Otherwise one reading, asked for again, saying why, while its note has a problem (`noteProblems`) or
 * a part it marks shown has no quote found in its text (at most MAX_REASKS times). A reply still refused then is `unusable` (could
 * not assess): the record never says the explanation did not show what the model said it did. A quote refused for the card's words
 * is not asked for again: the copying is the learner's. `taught` is every part shown by `creditOf`.
 */
export async function readTeachBack(
  p: Provider, card: HabitCard, t: { explanation: string; caseText: string; question: string; answer: string }, signal?: AbortSignal,
): Promise<CallResult<TeachBackOutcome>> {
  if (isUnsure(t.answer)) return { ok: true, value: { kind: 'unsure' } };
  type Reply = { when: Shown; when_not: Shown; answered: Shown; note: string };
  const refused = (v: Reply) => readProblems(v, t).length > 0;
  const revise = (req: StructuredRequest<Reply>, v: Reply) => ({ ...req, ...teachReadPrompt(card, t, feedbackOf(readProblems(v, t))) });
  const why = (v: Reply): ReAskReason => {
    const first = readProblems(v, t)[0];
    return first === QUOTE_NOT_FOUND_PROBLEM ? 'quote not found' : noteReason(first);
  };
  const r = await structuredWithRetry(
    p,
    { purpose: 'teachback_read', ...teachReadPrompt(card, t), schema: TeachReadSchema, maxTokens: TEACH_BACK_TOKENS.read, signal },
    refused, revise, undefined, why,
  );
  if (!r.ok) return r;
  if (refused(r.value)) return refusedAfterReasks("the mentor's reading");
  const { read, cardWords } = creditOf(r.value, card, t);
  return { ok: true, value: { kind: 'read', read, note: r.value.note, taught: read.when.shown && read.whenNot.shown && read.answered.shown, cardWords } };
}
