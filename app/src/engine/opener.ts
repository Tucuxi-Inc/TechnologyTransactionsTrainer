/**
 * A note opens with the observation, not with praise (the project lead's ruling, 2026-11-23). The model's notes to the
 * learner (the margin note, the changed-fact note, the closing narrative, an own session's acknowledgement) are sometimes
 * written to open "I like how you led with the decision" or "You correctly identified the date". The device takes that
 * opener off, the way it takes a lead-in off a question: nothing is refused and no call is spent. The note's observation
 * stays, byte for byte, and a capital opens it.
 *
 * The forms are a closed list, tried in this order at the very start of the note only (after white space), and exactly one
 * is applied, once. Nothing is told to a model here and nothing is shown to a learner.
 */
import { sentencesOf } from '@/engine/generate-checks';
import { givesVerdict } from '@/engine/verdict';

/** "I like how you " becomes "You "; with "you're", "you are", "you've" or "you have", "You're", "You are", "You've", "You have". Group 1 is the "you" and its ending. */
export const LIKED_HOW = /^[Ii] (?:(?:really|especially|particularly) )?(?:like|love|appreciate|admire) (?:how|that|the way) (you(?:['\u2019](?:re|ve)| are| have)?) /;
/** "You correctly " before a word that is not a conjunction (and, or, but, yet, nor), with no comma after the adverb, becomes "You "; "You've correctly " and "You have correctly " keep their "You've" and "You have". Group 1 is the ending. */
export const ADVERB_FIRST = /^[Yy]ou(['\u2019]ve| have)? (?:correctly|rightly|accurately|wisely|astutely|smartly|nicely|cleverly) (?=\p{L})(?!(?:[Aa]nd|[Oo]r|[Bb]ut|[Yy]et|[Nn]or)(?!\p{L}))/u;
/** A sentence that is only praise, whole: "Great job.", "Good catch here!". */
export const PRAISE_ONLY = /^(?:[Gg]reat|[Gg]ood|[Nn]ice|[Ee]xcellent|[Ss]trong|[Ss]olid|[Ww]ell) (?:job|work|start|point|catch|thinking|done|said|put)(?: here| on this)?[.!]$/;
/** What is left after a trim is at least this many characters, or the note is kept as written. */
export const MIN_LEFT = 20;

/** The note with its praise opener taken off, or as written (`trimmed: false`) when none of the forms opens it or too little would be left. */
export function withoutPraiseOpener(note: string): { text: string; trimmed: boolean } {
  const kept = { text: note, trimmed: false };
  const t = note.trimStart();
  let left: string | null = null;
  const liked = LIKED_HOW.exec(t);
  const adverb = liked ? null : ADVERB_FIRST.exec(t);
  if (liked) left = `${liked[1]} ${t.slice(liked[0].length)}`;
  else if (adverb) left = `You${adverb[1] ?? ''} ${t.slice(adverb[0].length)}`;
  else {
    // A first sentence that is only praise, dropped when another follows. A verdict phrase is the verdict check's to see.
    const sentences = sentencesOf(t);
    const first = sentences[0];
    if (sentences.length > 1 && first !== undefined && t.startsWith(first) && PRAISE_ONLY.test(first) && !givesVerdict(first)) {
      left = t.slice(first.length).trimStart();
    }
  }
  if (left === null || left.length < MIN_LEFT || !/^\p{L}/u.test(left)) return kept;
  return { text: left.charAt(0).toUpperCase() + left.slice(1), trimmed: true };
}

/**
 * How many characters of a note (not counting white space before it) are held back while it streams: the longest opener
 * ("I particularly appreciate the way you have ", 43) plus the twenty characters the floor needs, with room to spare.
 */
export const HOLD_BACK_CHARS = 80;

/**
 * Wraps an `onText` callback so a note that streams loses its praise opener before the learner reads it. The first
 * characters are held until HOLD_BACK_CHARS have arrived (after any leading white space) or `end` is called; the held
 * text goes out through `withoutPraiseOpener`, and everything after passes as it arrives. The chunks emitted, joined,
 * equal `withoutPraiseOpener(whole text).text`. Call `end` when the stream is over, and `end({ discard: true })` when the call was cancelled, failed or threw. Undefined
 * when there is no callback.
 */
export function holdBackOpener(onText?: (d: string) => void): { onText: (d: string) => void; end: (options?: { discard?: boolean }) => void } | undefined {
  if (!onText) return undefined;
  let held = '';
  let released = false;
  let dropped = false;
  const release = () => {
    released = true;
    const out = withoutPraiseOpener(held).text;
    held = '';
    if (out !== '') onText(out);
  };
  return {
    onText: (d) => {
      if (dropped) return;
      if (released) return onText(d);
      held += d;
      if (held.trimStart().length >= HOLD_BACK_CHARS) release();
    },
    // `discard` is for a call that was cancelled, failed or threw: what is held is never shown, and nothing more is.
    end: (options) => {
      if (options?.discard) {
        dropped = true;
        held = '';
      } else if (!released && !dropped) release();
    },
  };
}
