import type { Scenario } from '@/content/schema';
import type { ReAskReason } from '@/provider/types';
import { adviseCoaching } from '@/engine/advise-length';
import { assemble, BudgetError, CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import type { Vocabulary } from '@/engine/own/identify';
import { FEEDBACK_HEAD } from '@/engine/generate';
import {
  broughtIn, BRINGS_IN_CONTACT, BRINGS_IN_FIGURE, BRINGS_IN_NAME, BRINGS_IN_PLACEHOLDER, OWN_AUDIENCES, OWN_RULES, type BroughtIn, type OwnAudience,
} from '@/engine/own/read';
import { fit, NARRATIVE_NAMES_HEAD, NARRATIVE_NAMES_LINE, NO_OPENING_VERDICT, NO_QUESTION_HERE, ownScenarioSlot, VOICE_OWN_RULES } from '@/engine/prompts';
import { givesVerdict, SAYS_WRONG } from '@/engine/verdict';
import type { Asked, SessionState } from '@/engine/session';
import { namesRung } from '@/engine/own/rung-words';
import { OTHER_SCRIPT_PROBLEM } from '@/engine/script-check';

/**
 * The stages after Frame in a session on the learner's own scenario: what their prompts carry in place of a seed's
 * ask, facts, good points and answer key, and the device's check on the model text they show. Nothing here reads
 * `advise.good_points`, `variant.still_holds`, `variant.why` or a fact marked as mattering (ruling T26-a): on an own
 * scenario those hold nothing anyone wrote about the matter.
 */

export { OWN_LINE } from '@/engine/own/plan';
export { OWN_READER_LINE, ownScenarioSlot } from '@/engine/prompts';

/** Who the learner may be writing to, as the choice is shown (Global Constraints). */
export const OWN_AUDIENCE_LABEL: Record<OwnAudience, string> = {
  'business colleague': 'A business colleague',
  'supervising lawyer': 'A supervising lawyer',
  client: 'A client',
};

/** The reading's guess at the audience, as the scenario keeps it; a business colleague when it is not one of the three. */
export const guessedAudience = (s: Pick<Scenario, 'advise'>): OwnAudience =>
  (OWN_AUDIENCES as readonly string[]).includes(s.advise.audience) ? (s.advise.audience as OwnAudience) : 'business colleague';

/** The audience a draft note is written for: the learner's choice once made, the reading's guess until then (T26-b). */
export const audienceOf = (state: Pick<SessionState, 'audience'>, s: Pick<Scenario, 'advise'>): OwnAudience => state.audience ?? guessedAudience(s);

/** The questions the learner marked to find out, in the order asked. */
export function findOutList(state: Pick<SessionState, 'asked'>): string[] {
  return state.asked.filter((a) => a.findOut).map((a) => a.question);
}


/** What a re-ask tells the model was refused (B2): the kind of problem in plain words, never the model's own text. */
export const OWN_WRONG_PROBLEM = 'uses a word the mentor never says: wrong or incorrect';
export const OWN_VERDICT_PROBLEM = 'says the answer is right or good; say what it shows without judging it';
export const OWN_NO_CHECK_PROBLEM = 'the check on this device could not run';
export const OWN_OTHER_HABIT_PROBLEM = "speaks of a habit without naming this one; name only this point's habit, by its name, or none";
/** What the one re-ask of an own session's narrative says when a sentence of it, or all of it, was refused for naming a habit otherwise (a session-level text). */
export const OWN_NARRATIVE_HABIT_PROBLEM = "names a habit by a name that is not one of this session's; name a habit only by its name here, or name none";
export const OWN_RUNG_PROBLEM = 'names a level for the answer; say what it shows without naming a level';

/** Whether a sentence names a rung of the ladder (R3): the patterns are in the leaf `rung-words`, which the finished view shares. */
export { namesRung };

/** The reason for what was brought in. Built when asked, so nothing from own/read is read while this module loads (R1). */
function broughtInProblem(kind: Exclude<BroughtIn, null>): string {
  switch (kind) {
    case 'placeholder': return BRINGS_IN_PLACEHOLDER;
    case 'name': return BRINGS_IN_NAME;
    case 'contact': return BRINGS_IN_CONTACT;
    case 'number':
    case 'date': return BRINGS_IN_FIGURE;
  }
}

/**
 * Why model text may not be shown in an own session (ruling T26-c), in plain words, or null when it may: it brings in a
 * placeholder, a name, a contact detail, a number or a date that neither the text as sent nor `learner` (the words the
 * learner gave or was shown in that exchange) holds, or it says "wrong" or "incorrect", or it gives a verdict
 * (VERDICT_PHRASES, ruling T26-m), or it names a rung of the ladder (`namesRung`, R3). The check is the reading's own (`broughtIn`). With no vocabulary the check cannot
 * run, so nothing is accepted. Nothing the text says is quoted, so the reason may be sent back with a re-ask.
 */
export function ownTextProblem(text: string, s: Pick<Scenario, 'own'>, learner: readonly string[], vocabulary: Vocabulary | null): string | null {
  if (!vocabulary) return OWN_NO_CHECK_PROBLEM;
  if (SAYS_WRONG.test(text)) return OWN_WRONG_PROBLEM;
  if (givesVerdict(text)) return OWN_VERDICT_PROBLEM;
  if (namesRung(text)) return OWN_RUNG_PROBLEM;
  const kind = broughtIn(text, [s.own?.text ?? '', ...learner].join('\n'), vocabulary);
  return kind === null ? null : broughtInProblem(kind);
}

/** Whether model text may not be shown in an own session: `ownTextProblem` has a reason. */
export function ownTextRefused(text: string, s: Pick<Scenario, 'own'>, learner: readonly string[], vocabulary: Vocabulary | null): boolean {
  return ownTextProblem(text, s, learner, vocabulary) !== null;
}

/** The block a re-ask carries after a refused text: the generator's own head line and the one reason. */
export const ownFeedback = (problem: string): string => `${FEEDBACK_HEAD}\n- ${problem}`;

/**
 * The problem of a refused text (`ownTextProblem`, `ownShownProblem`) as one fixed word of the closed list, for the development
 * record of why a call was asked again. A function, so that nothing of own/read is read while this module loads (R1). A problem
 * this does not know is `refused reply`: a word, never the problem's text.
 */
export function reaskWordOf(problem: string): ReAskReason {
  if (problem === OWN_WRONG_PROBLEM) return 'wrong word';
  if (problem === OWN_VERDICT_PROBLEM) return 'verdict';
  if (problem === OWN_RUNG_PROBLEM) return 'names a rung';
  if (problem === OWN_NO_CHECK_PROBLEM) return 'check could not run';
  if (problem === OWN_OTHER_HABIT_PROBLEM || problem === OWN_NARRATIVE_HABIT_PROBLEM) return 'names a habit otherwise';
  if (problem === BRINGS_IN_NAME) return 'brings in a name';
  if (problem === BRINGS_IN_FIGURE) return 'brings in a figure';
  if (problem === BRINGS_IN_PLACEHOLDER) return 'brings in a placeholder';
  if (problem === BRINGS_IN_CONTACT) return 'brings in a contact';
  if (problem === OTHER_SCRIPT_PROBLEM) return 'another script';
  return 'refused reply';
}

/**
 * What the learner was shown of their matter besides the text as sent, before Reflect (C2, R6): the mentor's
 * restatement and the stated facts. The margin note at Advise is given these and not the hypothetical, which the
 * learner has not seen yet. A note may repeat a name, figure or date from these; it is not one the model brought in.
 */
export function shownBeforeReflect(s: Pick<Scenario, 'own'>): string[] {
  return s.own ? [s.own.restated, ...s.own.stated] : [];
}

/** What the learner was shown of their matter by Reflect (C2): `shownBeforeReflect` and the hypothetical. */
export function shownOfOwn(s: Pick<Scenario, 'own'>): string[] {
  return s.own ? [...shownBeforeReflect(s), s.own.hypothetical] : [];
}

function checkLength(text: string, what: string): void {
  if (text.length > MAX_ANSWER_CHARS) {
    throw new BudgetError(`The ${what} is ${text.length} characters; the most allowed is ${MAX_ANSWER_CHARS}. The interface should have capped it.`);
  }
}

/** Lines cut to an equal share of `room`, each led by its marker. */
function shareLines(lines: string[], room: number): string {
  if (lines.length === 0) return '';
  const each = Math.max(20, Math.floor(room / lines.length) - 1);
  return lines.map((l) => fit(l, each)).join('\n');
}

/** The most the learner's own lines may take of the scenario slot; the restated situation keeps the rest. */
const OWN_LINES_ROOM = 2000;

/** After the coaching lines in an own session's note: they are about the writing, never the advice's rightness. */
export const OWN_COACH_NOTE = 'These are about how the reply is written, never about the advice itself.';

/** The audience as the prompt names it. */
const named = (a: OwnAudience) => OWN_AUDIENCE_LABEL[a].toLowerCase();

/**
 * The margin note on the learner's draft in an own session. It asks about the draft's structure, its clarity, its fit
 * to the audience the learner chose, and whether it uses what the learner said they know, and never about the legal
 * position. Carries OWN_RULES, the restated situation, and each Frame question with what the learner said they know of
 * it; a question marked to find out is not sent. The draft is the answer.
 */
export function ownDraftNotePrompt(
  s: Scenario, draft: string, asked: Asked[], audience: OwnAudience, feedback?: string, habits: readonly string[] = [],
): { system: string; user: string } {
  checkLength(draft, 'draft');
  const to = named(audience);
  const role = [
    VOICE_OWN_RULES,
    '',
    `The learner is a lawyer working through a situation of their own, restated under SCENARIO. They wrote a short piece of advice to ${to}. Write one margin note on it, as a senior colleague commenting on a draft.`,
    `The note is about the form of the draft only: how the draft is structured, how clear it is, whether it fits ${to}, whether it uses what the learner said they know (listed under SCENARIO), and the three things listed below.`,
    'Do not judge the legal position: say nothing about the law, what it requires, or how the matter will turn out.',
    NO_OPENING_VERDICT,
    ...adviseCoaching(draft),
    OWN_COACH_NOTE,
    OWN_RULES,
    'Reply with JSON only, in exactly this shape: { "note": "<one margin note, at most 600 characters>" }',
  ].join('\n');
  const known = asked.filter((a) => !a.findOut && a.reply.trim() !== '');
  const lines = shareLines(known.map((a) => `- ${a.question} What they know: ${a.reply}`), OWN_LINES_ROOM);
  const said = known.length === 0 ? 'What the learner said they know: nothing was noted.' : `What the learner said they know, by question:\n${lines}`;
  // The session's habits, the only names the note may give a habit, word for word (the narrative's line, the same rule). None: as before.
  const names = habits.length === 0 ? [] : [NARRATIVE_NAMES_HEAD, shareLines(habits.map((h) => `- ${h}`), 400), NARRATIVE_NAMES_LINE];
  const extra = [said, ...names].join('\n');
  const scenario = `${ownScenarioSlot(s, extra.length + 1)}\n${extra}`;
  return assemble({ role, scenario, conversation: feedback, answer: draft });
}

/** What the hypothetical's note may point to: the learner's Frame questions and the names of the session's habits. */
export interface OwnVariantAbout {
  questions: string[];
  habits: string[];
}

/**
 * The note on the learner's reply to the mentor's hypothetical in an own session: which of the learner's questions and
 * which of the session's habits the change bears on, with no conclusion about the matter, no verdict on the reply and
 * no question. Carries OWN_RULES, the restated situation, the changed fact (the reading's, never `variant`), the
 * learner's Frame questions (never what they said they know) and the habits' names. The reply is the answer.
 */
export function ownVariantPrompt(s: Scenario, reply: string, about: OwnVariantAbout = { questions: [], habits: [] }, feedback?: string): { system: string; user: string } {
  checkLength(reply, 'reply');
  const role = [
    VOICE_OWN_RULES,
    '',
    "The mentor proposed a hypothetical about the learner's own situation: one fact changed. It is under SCENARIO, with the learner's questions from earlier in the session and the habits the session practiced. The learner replied to it.",
    "Write one note, in plain words, that says which of the learner's questions and which of the habits the change bears on, and why.",
    'Give no conclusion about the matter: do not say whether the learner\'s earlier advice still stands, what the law requires, or how the matter would turn out. Do not judge the reply.',
    NO_QUESTION_HERE,
    OWN_RULES,
    'Reply with JSON only, in exactly this shape: { "note": "<at most 600 characters>" }',
  ].join('\n');
  const hypothetical = s.own?.hypothetical ?? '';
  const questions = about.questions.length === 0 ? '- (none)' : shareLines(about.questions.map((q) => `- ${q}`), OWN_LINES_ROOM - 600);
  const habits = about.habits.length === 0 ? '- (none)' : shareLines(about.habits.map((h) => `- ${h}`), 400);
  const extra = [
    `The hypothetical, one fact changed: ${fit(hypothetical, 300)}`,
    "The learner's questions:",
    questions,
    'The habits this session practiced:',
    habits,
    // The device accepts a habit only by one of these names, word for word (the narrative's line, the same rule).
    ...(about.habits.length === 0 ? [] : [NARRATIVE_NAMES_LINE]),
  ].join('\n');
  const scenario = `${ownScenarioSlot(s, extra.length + 1)}\n${extra}`;
  if (scenario.length > SLOTS.scenario * CHARS_PER_TOKEN) throw new BudgetError('The hypothetical prompt does not fit its scenario slot.');
  return assemble({ role, scenario, conversation: feedback, answer: reply });
}
