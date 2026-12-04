import { z } from 'zod';
import type { Scenario } from '@/content/schema';
import { MAX_ANSWER_CHARS, MODEL_NOTE_ACCEPT_CHARS, MODEL_NOTE_SHOWN_CHARS, trimModelText } from '@/engine/budget';
import type { Vocabulary } from '@/engine/own/identify';
import { ownShownProblem } from '@/engine/followup';
import {
  audienceOf, OWN_NARRATIVE_HABIT_PROBLEM, OWN_OTHER_HABIT_PROBLEM, ownDraftNotePrompt, ownFeedback, reaskWordOf, shownBeforeReflect,
} from '@/engine/own/stages';
import { withoutPraiseOpener } from '@/engine/opener';
import { draftNotePrompt, isOwn } from '@/engine/prompts';
import { givenFacts, type SessionState } from '@/engine/session';
import { givesVerdict } from '@/engine/verdict';
import { otherScriptProblem, sessionLearnerText } from '@/engine/script-check';
import { structuredWithRetry } from '@/provider/retry';
import type { FailReason, Provider, StructuredRequest } from '@/provider/types';

const NOTE_MAX_TOKENS = 300;
/** A first note, then one revision's note. */
/** Notes on the draft a session may have: the first, and one on a revision. */
export const MAX_NOTES = 2;
const noteSchema = z.object({ note: z.string().trim().min(1).max(MODEL_NOTE_ACCEPT_CHARS) });
/** The note as received, with a praise opener taken off (ruling 14): first, so every check below and what is stored read the trimmed text. */
const opened = (note: string): string => withoutPraiseOpener(note).text;

/**
 * What a re-ask tells the model when a written or bundled session's margin note gave a verdict (ruling P-8). Its own line,
 * not the own session's (`OWN_VERDICT_PROBLEM`): the written voice asks for something specific that was right, so the note
 * is not told to say nothing of what was right, only to start with something specific.
 */
export const DRAFT_VERDICT_PROBLEM = 'gives a verdict on the draft as a whole; start with something specific in it';

/**
 * First call stores the draft and one note; a second call is the revision and adds a second
 * note; a third is ignored. A failed call keeps the draft text but adds no note and does not
 * count as the revision. On the learner's own scenario the note is `ownDraftNotePrompt`'s, for the
 * audience of the session (`audienceOf`, stored with the draft), and it is checked on the device
 * with `vocabulary` (ruling T26-c): one that brings in what neither the text nor the learner's
 * words hold is asked for again, and after the last ask the mentor could not assess it.
 */
export async function submitDraft(
  state: SessionState,
  s: Scenario,
  draft: string,
  p: Provider,
  now: number,
  signal?: AbortSignal,
  vocabulary?: Vocabulary | null,
  /**
   * An own session only: the names of the session's habits, the only habits the note may name (by name; the one rule,
   * `ownHabitProblem`). Absent or empty: the note names none.
   */
  habits: readonly string[] = [],
): Promise<{ state: SessionState; couldNotAssess?: true; failure?: FailReason }> {
  if (state.stage !== 'advise' || state.notes.length >= MAX_NOTES) return { state };
  if (draft.trim() === '' || draft.length > MAX_ANSWER_CHARS) return { state };
  // The one revision is never spent on the text the last note was given on, space at either end aside (finding (g)); here as well as
  // in the view, so no caller can (review 2, M-7). Stored before notedDraft was kept: the draft.
  const noted = state.notedDraft ?? state.draft;
  if (state.notes.length > 0 && noted !== null && draft.trim() === noted.trim()) return { state };
  if (isOwn(s)) return ownDraft(state, s, draft, p, now, signal, vocabulary ?? null, habits);

  const kept: SessionState = { ...state, draft, updatedAt: now };
  // The facts the learner knows: those they found in Frame, and those the colleague gave at a point, told in the same form.
  const known = new Set<string | null>([...state.asked.map((a) => a.fact), ...givenFacts(state, s).map((g) => g.fact.id)]);
  const found = s.facts.filter((f) => known.has(f.id));
  const { system, user } = draftNotePrompt(s, draft, found);
  // The note is checked on the device for a letter from another script the learner did not write, then for a verdict (P-8), the
  // list only: "wrong" is ordinary prose in a note about a contract.
  const learner = sessionLearnerText(state, s, [draft]);
  const problem = (v: { note: string }) => otherScriptProblem(opened(v.note), learner) ?? (givesVerdict(opened(v.note)) ? DRAFT_VERDICT_PROBLEM : null);
  const refused = (v: { note: string }) => problem(v) !== null;
  const revise = (req: StructuredRequest<{ note: string }>, v: { note: string }) => ({ ...req, ...draftNotePrompt(s, draft, found, ownFeedback(problem(v)!)) });
  const r = await structuredWithRetry(
    p, { purpose: 'draft_note', system, user, schema: noteSchema, maxTokens: NOTE_MAX_TOKENS, signal }, refused, revise, undefined,
    (v) => (problem(v) === DRAFT_VERDICT_PROBLEM ? 'verdict' : reaskWordOf(problem(v)!)),
  );
  if (!r.ok) return r.reason === 'unusable' ? { state: kept, couldNotAssess: true } : { state: kept, failure: r.reason };
  if (refused(r.value)) return { state: kept, couldNotAssess: true };

  return { state: { ...kept, notes: [...state.notes, trimModelText(opened(r.value.note), MODEL_NOTE_SHOWN_CHARS)], notedDraft: draft, revised: state.notes.length >= 1 } };
}

async function ownDraft(
  state: SessionState,
  s: Scenario,
  draft: string,
  p: Provider,
  now: number,
  signal: AbortSignal | undefined,
  vocabulary: Vocabulary | null,
  habits: readonly string[],
): Promise<{ state: SessionState; couldNotAssess?: true; failure?: FailReason }> {
  const audience = audienceOf(state, s);
  const kept: SessionState = { ...state, draft, audience, updatedAt: now };
  // The check cannot run without its vocabulary, so nothing is sent. Told as could-not-assess, but no model was asked: the session
  // treats it as neutral to the struggling line (useSession `call`: it counts only a call that made a request).
  if (!vocabulary) return { state: kept, couldNotAssess: true };
  // The learner's own words in this exchange: the draft, and each question sent with what they know of it.
  const learner = [draft, ...state.asked.filter((a) => !a.findOut).flatMap((a) => [a.question, a.reply])];
  // What the learner was shown is given too: the restatement and the stated facts (C2). Not the hypothetical, which
  // the learner sees only in Reflect (R6).
  // The note is about the whole draft and the session's habits: a habit named otherwise is told in the narrative's words, never
  // "this point's habit".
  const problem = (v: { note: string }) => {
    const found = otherScriptProblem(opened(v.note), sessionLearnerText(state, s, [draft])) ?? ownShownProblem(opened(v.note), s, [...learner, ...shownBeforeReflect(s)], vocabulary, habits);
    return found === OWN_OTHER_HABIT_PROBLEM ? OWN_NARRATIVE_HABIT_PROBLEM : found;
  };
  const refused = (v: { note: string }) => problem(v) !== null;
  // The writer is given the session's habit names, the only names it may give a habit.
  const { system, user } = ownDraftNotePrompt(s, draft, state.asked, audience, undefined, habits);
  // A re-ask says what was refused (B2), quoting nothing the model wrote.
  const revise = (req: StructuredRequest<{ note: string }>, v: { note: string }) => ({ ...req, ...ownDraftNotePrompt(s, draft, state.asked, audience, ownFeedback(problem(v)!), habits) });
  const r = await structuredWithRetry(p, { purpose: 'draft_note', system, user, schema: noteSchema, maxTokens: NOTE_MAX_TOKENS, signal }, refused, revise, undefined, (v) => reaskWordOf(problem(v)!));
  if (!r.ok) return r.reason === 'unusable' ? { state: kept, couldNotAssess: true } : { state: kept, failure: r.reason };
  if (refused(r.value)) return { state: kept, couldNotAssess: true };
  return { state: { ...kept, notes: [...state.notes, trimModelText(opened(r.value.note), MODEL_NOTE_SHOWN_CHARS)], notedDraft: draft, revised: state.notes.length >= 1 } };
}

/** A draft kept after a failed call is enough to move on: the learner is never stuck behind the model. */
export function toReflect(state: SessionState, now: number): SessionState {
  if (state.stage !== 'advise' || state.draft === null) return state;
  return { ...state, stage: 'reflect', updatedAt: now };
}
