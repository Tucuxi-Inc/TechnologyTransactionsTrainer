import type { HabitCard, Level, Point, Scenario } from '@/content/schema';
import { assemble, trimModelText } from '@/engine/budget';
import type { Gap } from '@/engine/analyse';
import type { Vocabulary } from '@/engine/own/identify';
import { OWN_RULES } from '@/engine/own/read';
import { OWN_OTHER_HABIT_PROBLEM, ownFeedback, ownTextProblem, reaskWordOf } from '@/engine/own/stages';
import { fit, isOwn, ownScenarioSlot, scenarioSlot, VOICE_FOLLOW_UP_RULES, VOICE_OWN_RULES } from '@/engine/prompts';
import { words } from '@/engine/quote';
import { grades } from '@/engine/readback';
import { opensWithPremise, sentencesOf } from '@/engine/generate-checks';
import { givesVerdict, SAYS_WRONG } from '@/engine/verdict';
import { MAX_REASKS, reportReask } from '@/provider/retry';
import type { Provider } from '@/provider/types';
import { otherScriptProblem } from '@/engine/script-check';

export const FOLLOW_UP_MAX_TOKENS = 200;
export const FOLLOW_UP_SHOWN_CHARS = 400;

export const LEVEL_WORDING: Record<Level, string> = {
  guided: "Concrete: use this situation's own people and terms. The question is about this situation and no other.",
  supported: 'Plain.',
  independent: 'Brief: one short sentence.',
};

/** The heart of the rule that turns the learner's doubt on their own thinking. */
export const QUESTION_OWN_ANSWER = 'lead the learner to question their own answer';

/**
 * After a misconception the mentor states no law. The first of its two follow-ups asks the question that brings out
 * the fact the misconception overlooks; the second asks whether that fact matters here.
 */
export const BRINGS_OUT_FACT =
  'The answer may rest on one of the misconceptions listed. State no law and correct nothing. Ask the one question that brings out the fact, in this situation, that the misconception overlooks.';
export const DOES_IT_MATTER = 'The learner has just answered a question of fact. State no law. Ask whether what they said matters in this context: one question.';
/** The first line of the role text of a line of the pair. */
const PAIR_INTRO = "Write the mentor's next line to the learner, as plain text with no markdown and no JSON. The learner's answer has not yet reached what the question is after.";
/** Why a line of the pair is refused, as the re-ask says it. */
export const ONLY_A_QUESTION = 'states something before the question; ask the question alone';

/**
 * What the writer of a follow-up is given. `line` is the card's own line for the rung chosen (`say`):
 * the substance, and all of it. `point` is never sent whole: only its question. `rules` are extra
 * rules for the role text (an own scenario's).
 */
export interface FollowUpAsk {
  s: Scenario;
  card: HabitCard;
  point: Point;
  say: 'nudge' | 'smaller';
  line: string;
  gap: Gap;
  answer: string;
  recent: string[];
  level: Level;
  rules?: string;
  /** On an own session's re-ask, what was refused in the last line (B2): after the recent turns. */
  feedback?: string;
  /** The point's last follow-up was the question that brings out the fact: this one asks whether it matters here. */
  factAsked?: true;
}

/**
 * Which instruction of the pair a worded follow-up is under, if any. Never on the learner's own scenario, which
 * corrects nothing already. A point marked `factAsked` is under the second whatever the reading's gap.
 */
export function pairOf(a: Pick<FollowUpAsk, 's' | 'gap' | 'factAsked'>): 'fact' | 'matters' | null {
  if (isOwn(a.s)) return null;
  if (a.factAsked) return 'matters';
  return a.gap === 'misconception' ? 'fact' : null;
}

/** Whether a line of the pair is one sentence, and a question. */
const isOnlyAQuestion = (text: string): boolean => {
  const line = text.trim();
  // A correction can sit inside one sentence: a premise to open it, or a clause before a semicolon.
  return sentencesOf(line).length === 1 && ENDS_AS_QUESTION.test(line) && !opensWithPremise(line) && !line.includes(';');
};

/** Five words running, shared with a notice not yet found: enough to be its words, not a turn of phrase. */
const NOTICE_RUN_WORDS = 5;

/**
 * The prompt for a worded follow-up. It carries the question, the learner's answer, the recent turns
 * and the card's line, and never the point's notices, their labels, the reveal or the reasoning, so
 * the writer cannot give away what it has not seen.
 */
export function followUpPrompt(a: FollowUpAsk): { system: string; user: string } {
  // An own scenario carries its rules whether or not the caller names them.
  const own = isOwn(a.s);
  const rules = a.rules ?? (own ? OWN_RULES : undefined);
  const pair = pairOf(a);
  const notYetReached = own
    ? "- The answer has not reached what the question is after. Do not say that it shows a habit or a skill, do not name a habit, and do not judge it. You may quote a few of the learner's own words."
    : "- The answer has not reached what the question is after. Do not say that it shows a habit or a skill, do not name a habit, and do not say it was right. You may quote a few of the learner's own words.";
  const role = (pair !== null
    ? [
      VOICE_FOLLOW_UP_RULES,
      '',
      PAIR_INTRO,
      '- Write exactly one sentence: one question, and nothing else. Put nothing before the question.',
      '- Say nothing that answers the question, and add no idea of your own.',
      notYetReached,
      '- No praise.',
      `- Wording at this level: ${LEVEL_WORDING[a.level]}`,
      `- ${pair === 'matters' ? DOES_IT_MATTER : BRINGS_OUT_FACT}`,
      ...(rules ? ['', rules] : []),
    ]
    : [
      own ? VOICE_OWN_RULES : VOICE_FOLLOW_UP_RULES,
      '',
      "Write the mentor's next line to the learner, as plain text with no markdown and no JSON. The learner's answer has not yet reached what the question is after.",
      "- Fit the wording to what the learner wrote. Carry the substance given below, and nothing beyond it.",
      '- Say nothing that answers the question, and add no idea of your own.',
      `- Use the line to ${QUESTION_OWN_ANSWER}: ask what they are assuming, what would change their answer, or what they would want to know before deciding and who would know it.`,
      '- At most two sentences.',
      a.say === 'smaller' ? '- Ask exactly one question.' : '- Ask at most one question.',
      notYetReached,
      '- No praise.',
      `- Wording at this level: ${LEVEL_WORDING[a.level]}`,
      // On the learner's own matter nothing is corrected: the card's question for the gap is asked, in their terms.
      ...(own && a.gap === 'misconception' ? ["- Ask the question the substance below carries, in the learner's terms. Do not correct the answer."] : []),
      ...(rules ? ['', rules] : []),
    ]).join('\n');
  const misconceptions = pair === 'fact' && a.card.misconceptions.length > 0
    ? ['Misconceptions the answer may rest on:', ...a.card.misconceptions.slice(0, 6).map((m) => `- ${fit(m, 400)}`)]
    : [];
  const card = misconceptions.join('\n');
  const point = [
    `Question put to the learner: ${fit(a.point.question, 600)}`,
    `${a.say === 'smaller' ? 'Kind of line: a smaller question, easier to answer than the one above.' : 'Kind of line: a nudge toward what the question is after.'}`,
    pair !== null
      ? `What the point is after, for your orientation and not as wording to carry: ${fit(a.line, 600)}`
      : `The substance to carry, and nothing beyond it: ${fit(a.line, 600)}`,
  ].join('\n');
  const scenario = isOwn(a.s) ? ownScenarioSlot(a.s) : scenarioSlot(a.s, [], false);
  return assemble({ role, card, scenario, point, conversation: [...a.recent, ...(a.feedback ? [a.feedback] : [])].join('\n'), answer: a.answer });
}

/** Whether a line speaks of a habit or a skill as such: the words "habit" or "skill", singular or plural. */
export const speaksOfHabit = (text: string): boolean => /\b(?:habits?|skills?)\b/i.test(text);

/**
 * Whether a line names the habit: the card's name, when it is two words or more, running word for word in the line.
 * A one-word name is too often an ordinary word to be told from one.
 */
export function namesHabit(text: string, cardName: string): boolean {
  const name = words(cardName).map((w) => w.word);
  return name.length >= 2 && runs(words(text).map((w) => w.word), name);
}

/**
 * The one rule on a habit's name in a session on the learner's own scenario (ruling T26-l, held in one place): a text that
 * speaks of a habit or a skill names one of `names` by its name, word for word, or it is refused; a text that speaks of
 * none is fine. `names` is the habits the text is licensed to name: the point's own for its acknowledgement, the
 * session's for a text about the whole session. Null when the text may stand, else the reason, in plain words.
 */
export function ownHabitProblem(text: string, names: readonly string[]): string | null {
  return names.some((name) => namesHabit(text, name)) || !speaksOfHabit(text) ? null : OWN_OTHER_HABIT_PROBLEM;
}

/**
 * Why a model text of an own session may not be shown, or null: the device's check on any model text of the session
 * (`ownTextProblem`), then the one rule on a habit's name (`ownHabitProblem`). Every text of the session that can speak of a
 * habit passes through this: the acknowledgement, the margin note and the last note, the note on the changed-fact reply,
 * and the narrative. (A worded follow-up goes through `followUpProblems`, which refuses any speech of a habit outright.)
 * The habits the text is licensed to name are held as given: a habit's own name, which the app shows the learner, is never a name
 * the model brought in, though its first word may read as one ("Navigate …" mid-sentence; 2026-12-03). A habit not licensed is not.
 */
export function ownShownProblem(text: string, s: Pick<Scenario, 'own'>, learner: readonly string[], vocabulary: Vocabulary | null, habits: readonly string[]): string | null {
  return ownTextProblem(text, s, [...learner, ...habits], vocabulary) ?? ownHabitProblem(text, habits);
}

/** True when `needle` runs, word for word, somewhere in `hay`. */
function runs(hay: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > hay.length) return false;
  for (let i = 0; i + needle.length <= hay.length; i++) if (needle.every((w, j) => hay[i + j] === w)) return true;
  return false;
}

/** True when the two share `n` consecutive words that none of `except` holds as a run. */
function sharesRun(a: string[], b: string[], n: number, except: string[][] = []): boolean {
  for (let i = 0; i + n <= b.length; i++) {
    const run = b.slice(i, i + n);
    if (runs(a, run) && !except.some((e) => runs(e, run))) return true;
  }
  return false;
}

/**
 * A sentence ends at . ! or ? (and any closing quote or bracket after it) followed by white space,
 * and at a line break. A colon, a quote or a bracket does not end one: quoted text is part of the
 * sentence it sits in.
 */
const SENTENCE_END = /(?<=[.!?？]["'”’)\]]*)\s+|[\r\n]+/;
/** Verbs that say what an answer shows, as whole words. */
const CREDIT_VERBS = new Set([
  'show', 'shows', 'showed', 'showing', 'shown',
  'demonstrate', 'demonstrates', 'demonstrated', 'demonstrating',
  'reveal', 'reveals', 'revealed', 'revealing',
  'prove', 'proves', 'proved', 'proven', 'proving',
  'indicate', 'indicates', 'indicated', 'indicating',
  'reflect', 'reflects', 'reflected', 'reflecting',
  'suggest', 'suggests', 'suggested', 'suggesting',
]);
const QUESTION_WORDS = new Set(['what', 'which', 'who', 'whom', 'whose', 'how', 'when', 'where', 'why', 'would', 'could', 'should', 'can', 'does', 'do', 'did', 'is', 'are', 'was', 'were']);
/** Ends with a question mark, allowing closing quote marks or brackets after it. */
const ENDS_AS_QUESTION = /[?？]["'”’)\]]*$/;
/**
 * (c): a sentence that holds a credit verb is refused unless it is a plain question, one that opens
 * with a question word and ends with a question mark. This also refuses some sound lines ("A demo
 * would show you where it breaks."), which is the intended side: the card's own line is shown instead.
 */
function claimsWhatItShows(sentence: string): boolean {
  const w = words(sentence).map((x) => x.word);
  if (!w.some((x) => CREDIT_VERBS.has(x))) return false;
  return !(QUESTION_WORDS.has(w[0] ?? '') && ENDS_AS_QUESTION.test(sentence.trim()));
}

const QUESTION_MARK = /[?？]/g;

/**
 * Why a worded follow-up may not be shown; empty when it may. Any one sends the card's line instead.
 * `found[i]` is true when notice i is already found: its label and words may then be said. A run of
 * five words that the carried line or the point's question also holds is not a problem: the card has
 * shown, or is about to show, the learner those words itself.
 */
export function followUpProblems(text: string, a: Pick<FollowUpAsk, 'point' | 'say' | 'line' | 'card'>, found: boolean[]): string[] {
  const out: string[] = [];
  if (text.trim() === '') return ['it is empty'];
  const said = words(text).map((w) => w.word);
  const cards = [words(a.line).map((w) => w.word), words(a.point.question).map((w) => w.word)];
  a.point.notices.forEach((n, i) => {
    if (found[i] === true) return;
    if (runs(said, words(n.label).map((w) => w.word))) out.push(`it holds the label of notice ${i + 1}, not yet found`);
    if (sharesRun(said, words(n.text).map((w) => w.word), NOTICE_RUN_WORDS, cards)) out.push(`it shares ${NOTICE_RUN_WORDS} words running with notice ${i + 1}, not yet found`);
  });
  if (speaksOfHabit(text)) out.push('it speaks of a habit or a skill');
  const name = words(a.card.name).map((w) => w.word);
  if (namesHabit(text, a.card.name) && !cards.some((c) => runs(c, name))) out.push('it names the habit');
  if (text.split(SENTENCE_END).some(claimsWhatItShows)) out.push('it says what the answer shows');
  if (SAYS_WRONG.test(text)) out.push('it says "wrong" or "incorrect"');
  if (givesVerdict(text)) out.push('it gives a verdict on the answer');
  if (grades(text)) out.push('it grades or counts');
  const questions = text.match(QUESTION_MARK)?.length ?? 0;
  if (questions > 1) out.push('it asks more than one question');
  if (a.say === 'smaller' && questions === 0) out.push('a smaller step asks no question');
  return out;
}

/**
 * One text call that words the card's line to what the learner wrote. Never rejects: a failed call, a refusal or a line
 * the device check refuses gives the card's own line, and is not asked for again. On the learner's own scenario
 * (ruling T26-c) a line that brings in a name, contact detail, number or date that neither the text as sent nor the
 * learner's words in this exchange hold, or says "wrong" or "incorrect", is asked for again (MAX_REASKS times at most)
 * before the card's line is said; with no `vocabulary` the check cannot run, so no call is made and the card's line is
 * said.
 */
export async function wordFollowUp(
  p: Provider,
  a: FollowUpAsk,
  found: boolean[],
  signal?: AbortSignal,
  vocabulary?: Vocabulary | null,
  /**
   * The learner's own words in the session (`sessionLearnerText`), for the check on another script; this answer and an own
   * scenario's text are always among them.
   */
  learner: readonly string[] = [],
): Promise<{ text: string; worded: boolean }> {
  const own = { text: a.line, worded: false };
  const mine = isOwn(a.s);
  const pair = pairOf(a);
  if (mine && !vocabulary) return own;
  const typed = [...(a.s.own ? [a.s.own.text] : []), a.answer, ...learner];
  try {
    let feedback: string | undefined;
    // A line with a letter from another script is asked for again on every scenario and pair (MAX_REASKS); the other refusals
    // are asked for again only where they were before: an own scenario, and the question-of-fact pair.
    for (let ask = 0; ask <= MAX_REASKS; ask++) {
      if (signal?.aborted) return own;
      const { system, user } = followUpPrompt(feedback ? { ...a, feedback } : a);
      const r = await p.text({ purpose: 'follow_up', system, user, maxTokens: FOLLOW_UP_MAX_TOKENS, signal });
      if (!r.ok) return own;
      const text = trimModelText(r.value, FOLLOW_UP_SHOWN_CHARS);
      const script = otherScriptProblem(text, typed);
      const problem = script ?? (mine ? ownTextProblem(text, a.s, [a.answer, ...a.recent], vocabulary ?? null) : pair !== null && !isOnlyAQuestion(text) ? ONLY_A_QUESTION : null);
      if (problem !== null) {
        // The last refused line is not asked for again: the card's line is said.
        if (ask >= (script !== null || mine || pair !== null ? MAX_REASKS : 0)) return own;
        // The next ask says what was refused (B2), quoting nothing the model wrote.
        feedback = ownFeedback(problem);
        reportReask(p, problem === ONLY_A_QUESTION ? 'not one question' : reaskWordOf(problem));
        continue;
      }
      return followUpProblems(text, a, found).length === 0 ? { text, worded: true } : own;
    }
    return own;
  } catch {
    return own;
  }
}
