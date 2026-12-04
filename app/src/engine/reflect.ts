import { z } from 'zod';
import type { Scenario } from '@/content/schema';
import { MAX_ANSWER_CHARS, MODEL_NOTE_ACCEPT_CHARS, MODEL_NOTE_SHOWN_CHARS, trimModelText } from '@/engine/budget';
import { withoutPraiseOpener } from '@/engine/opener';
import type { Vocabulary } from '@/engine/own/identify';
import { ownShownProblem } from '@/engine/followup';
import { OWN_NARRATIVE_HABIT_PROBLEM, OWN_OTHER_HABIT_PROBLEM, ownFeedback, ownVariantPrompt, reaskWordOf, shownOfOwn } from '@/engine/own/stages';
import { sentencesOf } from '@/engine/generate-checks';
import { isOwn, variantPrompt } from '@/engine/prompts';
import type { SessionState } from '@/engine/session';
import { structuredWithRetry } from '@/provider/retry';
import { otherScriptProblem, sessionLearnerText } from '@/engine/script-check';
import type { FailReason, Provider, StructuredRequest } from '@/provider/types';

// The route table, its cells and the lead's notes live in a leaf (engine/route-table.ts) that imports no provider code, so the
// finished view can use them; re-exported here, where the rest of the app has always found them.
export { expertNotes, GIVEN_AT_POINT_CELL, routeCell, routeTable, type RouteRow } from '@/engine/route-table';

const VARIANT_MAX_TOKENS = 300;
const variantSchema = z.object({ note: z.string().trim().min(1).max(MODEL_NOTE_ACCEPT_CHARS) });

/** What a re-ask tells the model when the last note was only a question (never the model's own text). */
export const ASKS_PROBLEM = 'ends with a question, and the learner cannot reply here; ask nothing';

/**
 * A note that speaks of an answer key, a term of the app's inside the learner never sees (hands-on finding (m)): "answer key"
 * anywhere; "the key" read as a source ("per", "according to", "in", "matches", "fits" the key, not followed by a noun); "the key"
 * before "says", "states", "below" and the like; or "the key's". "Key" as an ordinary word ("the key question", "timing is the
 * key", a real key handed over) is not it (review 2, I-1). No shared list of such terms exists yet; this is the variant note's own.
 */
export const INTERNAL_TERM =
  /\banswer[- ]keys?\b|\b(?:per|according to|in|from|against|matches|match|fits|fit)\s+(?:the|our)\s+key\b(?!\s*[-–]?\s*[a-z])|\b(?:according to|per)\s+(?:the|our)\s+key\b|\bthe\s+key(?:['’]s\b|\s+(?:says|said|lists|listed|notes|noted|states|stated|indicates|indicated|below|above)\b)/i;
/** The model-facing reason a note with an internal term is asked for again. */
export const INTERNAL_TERM_PROBLEM = 'speaks of a key; the learner never sees one, so speak of the changed fact and the reason instead';
/**
 * Marks that may follow a question mark and belong to its sentence: more question or exclamation marks ("Which first?!"),
 * closing quotation marks and brackets, and markdown emphasis around it. One character class.
 */
const AFTER_QUESTION = /\?[?!)\]"'”’*_\s]*$/;
/** An opening single quotation mark: "‘", or "'" with no letter or digit before it (an apostrophe inside a word, "Amara's", has one). */
const OPENS_SINGLE = /‘|(?<![\p{L}\p{N}])'/u;
/**
 * Whether a sentence is a question the learner is asked. One that closes a quotation it opens reports one, and is not
 * (ruling P1-b), in double marks ("…closes: "Can we renew?"") or single ones ("…closes: 'Can we renew?'").
 */
function asksLearner(sentence: string): boolean {
  const at = sentence.search(AFTER_QUESTION);
  if (at < 0) return false;
  const after = sentence.slice(at + 1);
  const before = sentence.slice(0, at);
  const double = /["”]/.test(after) && /["“]/.test(before);
  const single = /['’]/.test(after) && OPENS_SINGLE.test(before);
  return !(double || single);
}
const wordsIn = (sentence: string): string[] => sentence.match(/[\p{L}\p{N}'’-]+/gu) ?? [];
/**
 * A short fragment left before a question ("Quick question.", "One more thing."): four words or fewer, with no verb. "No
 * verb" is judged without a word list: no auxiliary or modal from a short closed set and no word ending in -s, -ed or
 * -ing of six letters or more but "-thing" (a verb or a plural noun, so a short statement such as "The date moves." is kept). Wrong one way, a fragment such
 * as "Two things." stays hanging before the note's end; wrong the other, a very short verbless real statement
 * ("Notice periods vary.") goes with the question and the note is shorter. Neither shows the learner a question.
 */
const AUXILIARY = /^(?:am|are|be|been|can|could|did|do|does|had|has|have|is|may|might|must|shall|should|was|were|will|would)$/i;
function isVerblessFragment(sentence: string): boolean {
  const words = wordsIn(sentence);
  return words.length <= 4 && !words.some((w) => AUXILIARY.test(w) || /(?:[^s]s|ed)$/i.test(w) || (/ing$/i.test(w) && w.length >= 6 && !/thing$/i.test(w)));
}

/**
 * The last note of a session is read where there is no box to answer in, so it asks nothing (ruling P-7). Every
 * closing sentence that is a question is taken off (a question inside the note is left alone), and then one last
 * fragment that is verbless and four words or fewer ("Quick question.", "One more thing."). A lead-in that ends in a
 * colon ("One question:", "A question for you:") is no sentence of its own: `sentencesOf` ends a sentence only at ".",
 * "!" or "?", so it is part of the closing question's sentence and goes with it. What remains is the note, byte for byte
 * up to its last sentence. A note that does not end in a question is returned as it is; one left with no whole sentence
 * gives null, to be refused. What it returns never ends in a question. Sentences are `sentencesOf`'s, the generator's
 * splitter; its stated misses are this function's.
 */
export function endWithoutQuestion(note: string): string | null {
  const t = note.trim();
  const sentences = sentencesOf(t);
  const closing = (): string | undefined => sentences.at(-1);
  if (!asksLearner(closing() ?? '')) return note;
  let fragmentGone = false;
  while (sentences.length > 0) {
    const last = closing()!;
    if (asksLearner(last)) sentences.pop();
    else if (!fragmentGone && isVerblessFragment(last)) {
      sentences.pop();
      fragmentGone = true;
    } else break;
  }
  if (sentences.length === 0) return null;
  // The text up to the end of the last sentence kept, so the rest is the note as written.
  let end = 0;
  for (const sentence of sentences) end = t.indexOf(sentence, end) + sentence.length;
  return t.slice(0, end);
}

/** What the learner is shown of a note from the model, or null: a praise opener off first (ruling 14), then cut to the shown length first, so the cut cannot leave a question last (M1). */
const settled = (note: string): string | null => endWithoutQuestion(trimModelText(withoutPraiseOpener(note).text, MODEL_NOTE_SHOWN_CHARS));

/**
 * The variant reply is read once; a failure keeps nothing so the learner can try again. Never on the
 * learner's own scenario, whose stored variant is no answer key (ruling T26-a): see answerOwnVariant.
 */
export async function answerVariant(
  state: SessionState,
  s: Scenario,
  reply: string,
  p: Provider,
  now: number,
  signal?: AbortSignal,
): Promise<{ state: SessionState; couldNotAssess?: true; failure?: FailReason }> {
  if (isOwn(s) || state.stage !== 'reflect' || state.variantReply !== null) return { state };
  if (reply.trim() === '' || reply.length > MAX_ANSWER_CHARS) return { state };

  const { system, user } = variantPrompt(s, reply);
  // A note that is only a question is asked for again, saying why; a note that ends in one is shortened (P-7). A note with a letter
  // from another script the learner did not write is asked for again too, saying why.
  const learner = sessionLearnerText(state, s, [reply]);
  const problem = (v: { note: string }) => {
    const note = settled(v.note);
    if (note === null) return ASKS_PROBLEM;
    return INTERNAL_TERM.test(note) ? INTERNAL_TERM_PROBLEM : otherScriptProblem(note, learner);
  };
  const refused = (v: { note: string }) => problem(v) !== null;
  const revise = (req: StructuredRequest<{ note: string }>, v: { note: string }) => ({ ...req, ...variantPrompt(s, reply, ownFeedback(problem(v)!)) });
  const r = await structuredWithRetry(
    p, { purpose: 'variant', system, user, schema: variantSchema, maxTokens: VARIANT_MAX_TOKENS, signal }, refused, revise, undefined,
    (v) => (problem(v) === ASKS_PROBLEM ? 'asks a question' : problem(v) === INTERNAL_TERM_PROBLEM ? 'internal term' : reaskWordOf(problem(v)!)),
  );
  if (!r.ok) return r.reason === 'unusable' ? { state, couldNotAssess: true } : { state, failure: r.reason };
  const note = settled(r.value.note);
  if (note === null || refused(r.value)) return { state, couldNotAssess: true };
  return { state: { ...state, variantReply: reply, variantNote: note, updatedAt: now } };
}

/**
 * The learner's reply to the mentor's hypothetical on their own scenario, and the mentor's one note on it
 * (ruling T26-g): `ownVariantPrompt`, checked on the device with `vocabulary` (T26-c) and asked for again while
 * refused. Whatever happens, a cancel included (R8), the reply is kept: with the note, or with `variantNote` null when
 * the note could not be used or was still refused (then `couldNotAssess`, and the stage says so in its own words) or was
 * cancelled, or with the failure when the
 * call failed for a reason that has its own sentence (a refusal, a rejected key, no connection). Called again with a reply kept and no note, it
 * asks once more on the kept reply. `habits` are the names of the session's habits, for the note to point to.
 */
export async function answerOwnVariant(
  state: SessionState,
  s: Scenario,
  reply: string,
  p: Provider,
  now: number,
  signal: AbortSignal | undefined,
  vocabulary: Vocabulary | null,
  habits: string[],
): Promise<{ state: SessionState; couldNotAssess?: true; failure?: FailReason }> {
  if (!isOwn(s) || state.stage !== 'reflect' || state.variantNote !== null) return { state };
  const said = state.variantReply ?? reply;
  if (said.trim() === '' || said.length > MAX_ANSWER_CHARS) return { state };
  const withoutNote: SessionState = { ...state, variantReply: said, variantNote: null, updatedAt: now };
  if (!vocabulary) return { state: withoutNote };
  const questions = state.asked.map((a) => a.question);
  // The learner's own words in this exchange: the reply, and their questions, which are sent with it.
  // What the learner was shown is given too: the restatement, the stated facts and the hypothetical itself (C2).
  // The note asks nothing (P-7): a closing question is taken off before the device check, and a note with nothing else is refused.
  // The note is about the whole session: a habit named otherwise is told in the narrative's words, never "this point's habit".
  const problem = (v: { note: string }) => {
    const note = settled(v.note);
    const found = note === null
      ? ASKS_PROBLEM
      : otherScriptProblem(note, sessionLearnerText(state, s, [said])) ?? ownShownProblem(note, s, [said, ...questions, ...shownOfOwn(s)], vocabulary, habits);
    return found === OWN_OTHER_HABIT_PROBLEM ? OWN_NARRATIVE_HABIT_PROBLEM : found;
  };
  const refused = (v: { note: string }) => problem(v) !== null;
  const { system, user } = ownVariantPrompt(s, said, { questions, habits });
  // A re-ask says what was refused (B2), quoting nothing the model wrote.
  const revise = (req: StructuredRequest<{ note: string }>, v: { note: string }) => ({ ...req, ...ownVariantPrompt(s, said, { questions, habits }, ownFeedback(problem(v)!)) });
  const r = await structuredWithRetry(p, { purpose: 'variant', system, user, schema: variantSchema, maxTokens: VARIANT_MAX_TOKENS, signal }, refused, revise, undefined, (v) => (settled(v.note) === null ? 'asks a question' : reaskWordOf(problem(v)!)));
  if (!r.ok) {
    if (r.reason === 'cancelled') return { state: withoutNote };
    // A note that could not be used is the stage's own line; any other failure has its own sentence (M3). It is a reply the
    // mentor could not use, so it is told as could-not-assess (ruling R-M2-3, I1), and counts toward the struggling line.
    return r.reason === 'unusable' ? { state: withoutNote, couldNotAssess: true } : { state: withoutNote, failure: r.reason };
  }
  // Still refused after the re-asks: no usable note either.
  if (refused(r.value)) return { state: withoutNote, couldNotAssess: true };
  return { state: { ...withoutNote, variantNote: settled(r.value.note)! } };
}

export function finish(state: SessionState, now: number): SessionState {
  if (state.stage !== 'reflect') return state;
  return { ...state, stage: 'done', updatedAt: now };
}
