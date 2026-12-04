import type { Rung } from '@/content/schema';
import type { Content } from '@/content/load';
import { MODEL_NOTE_SHOWN_CHARS, trimModelText } from '@/engine/budget';
import { holdBackOpener, withoutPraiseOpener } from '@/engine/opener';
import { capPlacement, ending, endingText, isCredited, OPEN_TO_PRACTICE, type Ending } from '@/engine/ladder';
import type { Vocabulary } from '@/engine/own/identify';
import { OWN_RULES } from '@/engine/own/read';
import { ownShownProblem } from '@/engine/followup';
import { FEEDBACK_HEAD } from '@/engine/generate';
import { OWN_NARRATIVE_HABIT_PROBLEM, OWN_OTHER_HABIT_PROBLEM, ownFeedback, reaskWordOf } from '@/engine/own/stages';
import { OTHER_SCRIPT_PROBLEM, otherScriptProblem, scriptHeldStream, sessionLearnerText } from '@/engine/script-check';
import { reportReask } from '@/provider/retry';
import { isOwn, sessionNarrativePrompt } from '@/engine/prompts';
import type { PointState, SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';

/** How one point ended, in the app's words: all the narrative is built from. */
export interface NarrativeRow {
  habit: string;
  ending: Ending;
  /** Capped; null when not placed, for a point with no checked read, and on an own scenario. */
  rung: Rung | null;
  /** Labels of the specifics found, and of those not found. Both empty for a point with no checked read. */
  found: string[];
  open: string[];
  /** Closed on the whole habit where the call was to do less. Absent on every other row. */
  wholeOnly?: true;
  /** The whole habit first, then the call after the neutral question. Absent on every other row. */
  afterQuestion?: true;
}

export const NARRATIVE_MAX_TOKENS = 250;

/**
 * One row per closed point, from how it ended and nothing the learner typed. On an own scenario no row has a rung, even
 * from a session stored with a placement: the narrative there is told none (the lead, 2026-11-23).
 */
export function narrativeRows(state: SessionState, content: Content): NarrativeRow[] {
  const s = content.scenario(state.scenarioId);
  const own = isOwn(s);
  const rows: NarrativeRow[] = [];
  state.points.forEach((point, i) => {
    const spec = s.points[i];
    const end = ending(point);
    if (!spec || end === null) return;
    const read = checkedRead(point);
    // A notice not counted against the learner (paid run 3, finding 1) is neither found nor open: the point is told as if it had not got it.
    const counts = (j: number) => !!read && (!(read.uncounted ?? []).includes(j) || read.found[j] != null);
    const labels = (found: boolean) => (read ? spec.notices.filter((_, j) => counts(j) && (read.found[j] != null) === found).map((n) => n.label) : []);
    rows.push({
      habit: content.habit(spec.habit).name,
      ending: end,
      rung: own ? null : capPlacement(point, read?.placement ?? null),
      found: labels(true),
      open: labels(false),
      ...(point.wholeOnly ? { wholeOnly: true as const } : {}),
      ...(point.wholeAsked && point.pressed ? { afterQuestion: true as const } : {}),
    });
  });
  return rows;
}

/**
 * Asks once, at Reflect, for the mentor's short narrative of the session. Success stores it
 * trimmed; any failure but a cancel stores null, so it is not asked again; a cancel leaves it to
 * ask again. Never returns a failure: no problem line is ever shown for it.
 *
 * On the learner's own scenario (ruling T26-c, as for every model text there) it is not streamed:
 * each sentence is kept only if the device check (`ownTextRefused`) accepts it against the text as
 * sent, the habits' names and the points' labels. With no `vocabulary` the check cannot run, so no
 * call is made and the narrative is null.
 */
export async function tellSession(
  state: SessionState,
  content: Content,
  p: Provider,
  now: number,
  onText?: (d: string) => void,
  signal?: AbortSignal,
  vocabulary?: Vocabulary | null,
): Promise<{ state: SessionState }> {
  if (state.stage !== 'reflect' || state.narrative !== undefined) return { state };
  // With no closed point credited on words the app checked, nothing was found to speak of: no call.
  if (!state.points.some((point) => ending(point) !== null && isCredited(point) && checkedRead(point) !== null)) {
    return { state: { ...state, narrative: null, updatedAt: now } };
  }
  try {
    const s = content.scenario(state.scenarioId);
    const own = isOwn(s);
    if (own && !vocabulary) return { state: { ...state, narrative: null, updatedAt: now } };
    const rows = narrativeRows(state, content);
    const habits = own ? [...new Set(s.points.map((point) => content.habit(point.habit).name))] : [];
    const given = own ? s.points.flatMap((point) => [content.habit(point.habit).name, ...point.notices.map((n) => n.label)]) : [];
    // The learner's own words in the session: a run of another script they wrote may be quoted back (`otherScriptProblem`).
    const learner = sessionLearnerText(state, s);
    /** One call: the text kept, whether a sentence was refused for naming a habit otherwise, and the call's failure when it was cancelled. */
    const ask = async (feedback?: string, stream = true) => {
      const { system, user } = sessionNarrativePrompt(rows, own ? OWN_RULES : undefined, habits, feedback);
      // What streams loses its praise opener before it is shown (ruling 14): the page shapes `streamedNarrative` from this. It stops
      // before a letter from another script (`scriptHeldStream`); a re-ask does not stream.
      const script = own || !stream ? undefined : scriptHeldStream(onText);
      const held = holdBackOpener(script?.onText);
      let finished = false;
      let r: Awaited<ReturnType<Provider['text']>>;
      try {
        r = await p.text({ purpose: 'reflect_narrative', system, user, maxTokens: NARRATIVE_MAX_TOKENS, onText: held?.onText, signal });
        finished = r.ok && !signal?.aborted;
      } finally {
        // A call that was cancelled, failed or threw shows nothing it was holding.
        held?.end({ discard: !finished });
      }
      let text = r.ok ? narrativeText(withoutPraiseOpener(r.value).text) : null;
      // The true reasons sentences were dropped, each once, in the order met: a habit named by a name that is not the session's
      // is the narrative's own line; any other cause is the line the other own texts' re-asks use for it.
      const problems: string[] = [];
      let kept = 0;
      if (own && text !== null) {
        // Each sentence passes through the one rule on a habit's name too: it names a habit of the session by its name, or none.
        text = keepSentences(text, (sentence) => {
          const problem = otherScriptProblem(sentence, learner) ?? ownShownProblem(sentence, s, given, vocabulary ?? null, habits);
          if (problem === null) {
            kept++;
            return true;
          }
          const told = problem === OWN_OTHER_HABIT_PROBLEM ? OWN_NARRATIVE_HABIT_PROBLEM : problem;
          if (!problems.includes(told)) problems.push(told);
          return false;
        });
      }
      return { r, text, problems, kept, script };
    };
    const first = await ask();
    let { r, text, kept } = first;
    const { problems, script } = first;
    if (!r.ok && r.reason === 'cancelled') return { state };
    // One re-ask, on the learner's own scenario only, when the filter would leave nothing or would drop a sentence for naming a
    // habit otherwise. Its reason is the true one or none: the lines of the causes that dropped sentences, and no line when the
    // reply was refused whole. Of the two replies the one that keeps more sentences is used (a tie keeps the first); a second
    // call that fails or keeps nothing leaves the first. There is no second re-ask.
    if (own && r.ok && (text === null || problems.includes(OWN_NARRATIVE_HABIT_PROBLEM) || problems.includes(OTHER_SCRIPT_PROBLEM)) && !signal?.aborted) {
      const first = { text, kept };
      const feedback = problems.length === 0 ? undefined : [FEEDBACK_HEAD, ...problems.map((x) => `- ${x}`)].join('\n');
      reportReask(p, reaskWordOf(problems.includes(OWN_NARRATIVE_HABIT_PROBLEM) ? OWN_NARRATIVE_HABIT_PROBLEM : (problems[0] ?? '')));
      ({ r, text, kept } = await ask(feedback));
      if (!r.ok && r.reason === 'cancelled') return { state };
      if (!(text !== null && kept > first.kept)) ({ text, kept } = first);
    }
    // On a written or bundled scenario the narrative is checked whole for a letter from another script: refused, it is asked for once
    // more (not streamed), told why; a second reply that fails or is refused too leaves no narrative. What streamed is cut back to
    // its last finished sentence before the re-ask, as the acknowledgement's is.
    if (!own && r.ok && text !== null && otherScriptProblem(text, learner) !== null && !signal?.aborted) {
      script?.cutBack();
      reportReask(p, reaskWordOf(OTHER_SCRIPT_PROBLEM));
      ({ r, text } = await ask(ownFeedback(OTHER_SCRIPT_PROBLEM), false));
      if (!r.ok && r.reason === 'cancelled') return { state };
      if (text !== null && otherScriptProblem(text, learner) !== null) text = null;
    }
    return { state: { ...state, narrative: text === null ? null : trimModelText(text, MODEL_NOTE_SHOWN_CHARS), updatedAt: now } };
  } catch {
    // Never raises: a throw is a narrative that could not be had, unless the call was cancelled.
    if (signal?.aborted) return { state };
    return { state: { ...state, narrative: null, updatedAt: now } };
  }
}

/** What may close a sentence after its stop: quotation marks, brackets, markdown emphasis. */
const CLOSERS = `["'”’)\\]*_]*`;
/** A sentence's stop: . ! ? or the full-width ？, with anything that closes it. */
const STOP = `[.!?？]${CLOSERS}`;
/**
 * Not a sentence end: the last full stop of an initialism ("U.S.", "U.K."), that is a full stop
 * right after a single capital letter that itself follows a full stop, whatever comes next. A
 * one-letter word after a space ("Schedule B.") ends its sentence as usual.
 */
const NOT_INITIAL = '(?<!\\.\\p{Lu}\\.)';
/**
 * Between two sentences: a stop (not an initialism's), spaces, and a next word that does not begin
 * in lower case. So "U.S. law" and "U.S. Law" are inside one sentence, and a sentence holding them
 * stands or goes whole.
 */
const SENTENCE_BREAK = new RegExp(`(?<=${STOP})${NOT_INITIAL}\\s+(?=[^\\s\\p{Ll}])`, 'u');
/** The end of a finished sentence while streaming: the same break, with the next sentence begun. */
const FINISHED = new RegExp(`${STOP}${NOT_INITIAL}\\s+(?=[^\\s\\p{Ll}])`, 'gu');

/**
 * Every sentence `keep` refuses removed. Sentences left on a line are joined by one space; a line
 * left empty goes, and blank lines between what is left collapse to one. Null when nothing is left.
 */
function keepSentences(text: string, keep: (sentence: string) => boolean): string | null {
  const lines: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === '') {
      if (lines.length > 0 && lines[lines.length - 1] !== '') lines.push('');
      continue;
    }
    const kept = line.split(SENTENCE_BREAK).filter((s) => keep(s.trim()));
    if (kept.length > 0) lines.push(kept.join(' '));
  }
  const out = lines.join('\n').trim();
  return out === '' ? null : out;
}

/** A question mark anywhere, ASCII or full width: "What next?Then go." is a question too. */
const isQuestion = (sentence: string): boolean => /[?？]/.test(sentence);

/** The narrative with every sentence holding a question mark removed: Reflect has nowhere to answer one. */
export function withoutQuestions(text: string): string | null {
  return keepSentences(text, (s) => !isQuestion(s));
}

/**
 * What model text must never say: a share or a count (a percent sign or the word, "2 of 3",
 * "1 out of 3", "2/3", "half"), a score, rank or streak, or a grade of the person ("you are a
 * novice"). Case does not matter.
 */
const GRADING: RegExp[] = [
  /%|\bpercent(?:age)?s?\b/i,
  /\b\d+\s+(?:out\s+)?of\s+\d+\b/i,
  // A share as a fraction: one digit each side ("2/3"), so "24/7" and "11/22" are not.
  /\b\d\s*\/\s*\d\b/,
  // "ranks" is ordinary ("who ranks first"); the ranking words are not.
  /\b(?:scor(?:e|es|ed|ing)|rank(?:ed|ing|ings)?|streaks?)\b/i,
  // "half", but not "the first half" or "the second half" of a period.
  /(?<!\b(?:first|second)\s+)\bhalf\b/i,
  /\byou(?:\s+are|['’]re)\s+(?:an?\s+)?(?:novice|competent|expert|beginner)\b/i,
];

/**
 * The one filter for model text that must never grade or count: true when the text says any of
 * GRADING. The narrative drops each sentence it is true of; a placement reason it is true of is
 * not stored at all (a reason is one sentence, and part of one is never shown).
 */
export function grades(text: string): boolean {
  return GRADING.some((r) => r.test(text));
}

/** The narrative as it may be stored or shown: no question, and nothing that grades or counts. */
function narrativeText(text: string): string | null {
  return keepSentences(text, (s) => !isQuestion(s) && !grades(s));
}

/**
 * What may show while the narrative streams in: only finished sentences, through the same guards
 * as the stored narrative. The unfinished last sentence waits until the next one begins, so a
 * question never shows, not even in part. Empty when nothing has finished yet.
 */
export function streamedNarrative(streaming: string): string {
  let end = 0;
  for (const m of streaming.matchAll(FINISHED)) end = m.index + m[0].length;
  return narrativeText(streaming.slice(0, end)) ?? '';
}

/** One row of the session read back: how a closed point ended, where this answer sits, and the words that earned it. */
export interface ReadBackRow {
  /** Index into the session's points. */
  point: number;
  habit: string;
  /** How it ended, in the ending's words alone: "Found unaided". The count lives in the opened read. */
  ended: string;
  /** Capped; null when not placed, for a point with no read, and on the learner's own scenario. */
  rung: Rung | null;
  /**
   * The key specific's words, as the learner wrote them, for a credited point with a read;
   * OPEN_TO_PRACTICE for a point that was shown; null otherwise.
   */
  words: string | null;
}

/** The read's count, the one number it shows: the learner's own findings, "2 of 3 found". */
export function foundCount(found: number, of: number): string {
  return `${found} of ${of} found`;
}

/**
 * The point's read, when there is one the app checked: a credit whose key specific has no words
 * predates its read (sessions stored before the read, or a press closed after it), so it has none.
 * A point closed on the whole habit where less was the call is credited on the words for the whole
 * habit instead. The one rule for whether a point has a read to show: the read card and the read back both use it.
 */
export function checkedRead(point: PointState): PointState['read'] | null {
  const read = point.read;
  if (!read) return null;
  if (point.wholeOnly) return read.whole ? read : null;
  return isCredited(point) && !read.found[0] ? null : read;
}

/** The words that earned a credited point: the key specific's, or, on a point closed on the whole habit, the whole habit's. */
const creditWords = (point: PointState, read: NonNullable<PointState['read']>) => (point.wholeOnly ? (read.whole ?? null) : (read.found[0] ?? null));

/** One row per closed point, in the chain's order. Sessions stored before the read get rows with no rung and no words. */
export function readBackRows(state: SessionState, content: Content): ReadBackRow[] {
  const s = content.scenario(state.scenarioId);
  const rows: ReadBackRow[] = [];
  state.points.forEach((point, i) => {
    const spec = s.points[i];
    const end = ending(point);
    if (!spec || end === null) return;
    const read = checkedRead(point);
    const key = read ? creditWords(point, read) : null;
    rows.push({
      point: i,
      habit: content.habit(spec.habit).name,
      ended: endingText(point)!,
      // On the learner's own scenario no answer is placed (the lead, 2026-11-23), whatever a stored session holds.
      rung: read && s.source !== 'own' ? capPlacement(point, read.placement) : null,
      words: end === 'shown' ? OPEN_TO_PRACTICE : end !== 'moved_on' && key ? key.text : null,
    });
  });
  return rows;
}
