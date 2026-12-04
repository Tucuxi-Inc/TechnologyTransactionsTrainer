import type { Rung } from '@/content/schema';
import type { PointState } from '@/engine/session';
import type { PointKind } from '@/content/depth';
import { LESS_EXPERT_REASONS } from '@/engine/less-point';

/** How a point ended. */
export type Ending = 'unaided' | 'unaided_pressed' | 'with_help' | 'with_help_pressed' | 'shown' | 'moved_on';
export type Closing = Pick<PointState, 'done' | 'outcome' | 'followUps' | 'pressed' | 'wholeOnly' | 'asked' | 'wholeAsked' | 'handedHelp'>;

export const OPEN_TO_PRACTICE = 'Open to practice again';

export const ENDING_TEXT: Record<Ending, string> = {
  unaided: 'Found unaided',
  unaided_pressed: 'Found, one further question',
  with_help: 'Found with help',
  with_help_pressed: 'Found with help, one further question',
  shown: 'Shown',
  moved_on: 'Moved on, not assessed',
};

/**
 * How a point closed on the whole habit where the call was to do less ended, in the panel's and the read back's short copy
 * (draft copy for the lead's review). It is also the label of the checklist's row for the whole habit.
 */
export const WHOLE_ONLY_TEXT = 'Did the full habit';

/** The short copy for how a point ended: ENDING_TEXT, or WHOLE_ONLY_TEXT for a point closed on the whole habit. Null while open. */
export function endingText(p: Closing): string | null {
  const e = ending(p);
  if (e === null) return null;
  return p.wholeOnly === true && e !== 'shown' && e !== 'moved_on' ? WHOLE_ONLY_TEXT : ENDING_TEXT[e];
}

/**
 * How the point went, for the model: sent in the ladder note with the crediting acknowledgement.
 * ENDING_TEXT is the panel's short copy and reads, to a model, as if the key idea came after the
 * press; these say what happened in order.
 */
export const ENDING_FOR_MODEL: Record<Ending, string> = {
  unaided: 'The answer reached the key idea at the first ask, with no help.',
  unaided_pressed:
    'The answer reached the key idea at the first ask, with no help. It left out one specific, so the mentor is asking one more question about that specific.',
  with_help: "The answer reached the key idea after the mentor's follow-up.",
  with_help_pressed:
    "The answer reached the key idea after the mentor's follow-up. It left out one specific, so the mentor is asking one more question about that specific.",
  shown: 'The learner was shown the answer.',
  moved_on: 'The point was not assessed.',
};

export const RUNG_NAME: Record<Rung, string> = { novice: 'Novice', competent: 'Competent', expert: 'Expert' };

/**
 * The one rule for a credited point: it closed with its key idea found (unaided or with help), or
 * it holds that credit while the mentor's extra question is open (the press, or the neutral question
 * on either kind of point). A reveal or a move-on is not.
 */
export function isCredited(p: Pick<PointState, 'outcome' | 'pressed' | 'asked' | 'wholeAsked'>): boolean {
  return p.pressed === true || p.asked === true || p.wholeAsked === true || p.outcome === 'unaided' || p.outcome === 'with_help';
}

/** Null while the point is open. */
export function ending(p: Closing): Ending | null {
  if (!p.done) return null;
  if (p.outcome === null) return 'moved_on';
  if (p.outcome === 'shown') return 'shown';
  const pressed = p.pressed === true;
  if (p.outcome === 'unaided') return pressed ? 'unaided_pressed' : 'unaided';
  return pressed ? 'with_help_pressed' : 'with_help';
}

/**
 * The most the app will ever show for a point, whatever the model proposed: nothing unless the
 * point was credited, and at most Competent when the answer needed a further question or help, or
 * did the whole habit where the call was to do less. The neutral question on a point pressed in
 * full (`asked`) costs nothing. Never raises a proposal.
 */
export function capPlacement(p: Closing, proposed: Rung | null): Rung | null {
  if (!p.done || !isCredited(p) || proposed === null) return null;
  // Help asked for that only handed over facts counts as help here too (`handedHelp`, each a nudge; finding (e), M-6).
  if ((p.followUps > 0 || (p.handedHelp ?? []).length > 0 || p.pressed === true || p.wholeOnly === true) && proposed === 'expert') return 'competent';
  return proposed;
}

/** The reason under the ladder for a point closed on the whole habit where the call was to do less (draft copy). */
export const WHOLE_ONLY_REASON = 'This answer did the full habit where the call was to do less, so it reads as Competent at most.';
/** The reason under the ladder when the whole habit came first and the call came after the neutral question (draft copy). */
export const AFTER_QUESTION_REASON =
  'This answer did the whole habit and then, when the mentor asked how hard the point was worth pressing, made the call, so it reads as Competent at most.';

/** The device's reason for a point where less is the call, placed Novice and not capped. */
export const LESS_NOVICE_REASON = 'This answer made the call without giving the reason in this context, so it reads as Novice.'; // approved by the lead, 2026-11-24
/** The device's reason for a point where less is the call, placed Competent and not capped. */
export const LESS_COMPETENT_REASON = 'This answer made the call and gave the reason in this context, so it reads as Competent.'; // approved by the lead, 2026-11-24

/**
 * The device's reason for a placed point where less is the call, when the model's is not shown (none, one that would be cut,
 * or one that grades). A rung the cap lowered, or a point closed on the whole habit or after the neutral question (the lines
 * that say "Competent at most") keeps its line; an uncapped rung has its own, which says what the rung says: for the top rung
 * the one of the point's `kind` (`LESS_EXPERT_REASONS`). `proposed` is the placement the read holds, before the cap. Null
 * when not placed.
 */
export function lessFixedReason(p: Closing, proposed: Rung | null, kind: PointKind): string | null {
  const line = fixedReason(p);
  if (line === null) return null;
  const rung = capPlacement(p, proposed);
  const lowered = rung !== proposed;
  const capped = lowered || p.wholeOnly === true || (p.wholeAsked === true && p.pressed === true);
  if (capped) return line;
  if (rung === 'novice') return LESS_NOVICE_REASON;
  if (rung === 'expert') return LESS_EXPERT_REASONS[kind];
  if (rung === 'competent') return LESS_COMPETENT_REASON;
  return line;
}

/** The reason the cap gives, in the app's words, for a placed point. Null when not placed. */
export function fixedReason(p: Closing): string | null {
  const e = ending(p);
  if (e === null || e === 'shown' || e === 'moved_on') return null;
  if (p.wholeOnly === true) return WHOLE_ONLY_REASON;
  if (p.wholeAsked === true && p.pressed === true) return AFTER_QUESTION_REASON;
  if (e === 'unaided') return 'This answer reached the key idea with no further question.';
  if (e === 'unaided_pressed') {
    return 'This answer reached the key idea with no further question. The mentor asked one more question for a specific it left out, so it reads as Competent at most.';
  }
  if (e === 'with_help') return 'This answer reached the key idea after a further question, so it reads as Competent at most.';
  return 'This answer reached the key idea after a further question, and the mentor asked one more for a specific it left out, so it reads as Competent at most.';
}
