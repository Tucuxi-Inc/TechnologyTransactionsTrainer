import { z } from 'zod';
import { RungSchema, type Fact, type HabitCard, type Point, type Rung, type Scenario } from '@/content/schema';
import type { Content } from '@/content/load';
import { FOLLOW_UP } from '@/config/thresholds';
import { MAX_ANSWER_CHARS, MODEL_NOTE_ACCEPT_CHARS, MODEL_QUOTE_SHOWN_CHARS } from '@/engine/budget';
import { holdBackOpener, withoutPraiseOpener } from '@/engine/opener';
import { ownShownProblem, pairOf, wordFollowUp } from '@/engine/followup';
import { capPlacement, ending } from '@/engine/ladder';
import type { Vocabulary } from '@/engine/own/identify';
import { OWN_REVEAL_LEAD } from '@/engine/own/plan';
import { OWN_RULES } from '@/engine/own/read';
import { ownFeedback, reaskWordOf } from '@/engine/own/stages';
import { otherScriptProblem, scriptHeldStream, sessionLearnerText, type StreamText } from '@/engine/script-check';
import { MAX_REASKS, reportReask } from '@/provider/retry';
import { acknowledgePrompt, extraEntry, hasNothingEntry, isOwn, readAnswerPrompt, readPressReplyPrompt, type LadderNote } from '@/engine/prompts';
import { DIMENSION_ASK, fullHere, LESS_LEVELS, LESS_NUDGE, LESS_SMALLER, lessPlacement, lessReveal, MODEL_REASON, placedLine, WEIGHED_HOLDING_BACK, WORTH_PRESSING } from '@/engine/less-point';
import { decidingDue, freeDue, giveBeforeAdvise, uncountedNotices, type Help, type Outcome, type PointRead, type PointState, type SessionState, type Turn } from '@/engine/session';
import { answersOn, earlierAnswers, findQuote, findQuoteCarried, isHere, isUnsure, pointOrdinal, UNSURE_TEXT, words, type EarlierAnswers, type QuoteSpan } from '@/engine/quote';
import { grades } from '@/engine/readback';
import { structuredWithRetry } from '@/provider/retry';
import type { CallResult, FailReason, Provider } from '@/provider/types';
import { deviceRead, drift, unsureRead, type DeviceRead } from '@/engine/device-read';

export type Gap = 'none' | 'missing_idea' | 'misapplied' | 'misconception' | 'incomplete';
/**
 * A reading the app can back. `found` is the merged ticks: earlier ones kept, new ones only where the
 * learner's own words were found, on this point or, carried (`from`), at an earlier point of the session.
 * `shows[i]` is `found[i] !== null`, except the key notice: `shows[0]` is true only when its words were
 * typed on this point, since a point never closes on a carried key alone (M3). `carriedKey` is then the
 * index of the earlier point that holds the key's words, and null otherwise. `dropped` counts this
 * reading's claimed ticks whose words were never found.
 */
export interface Reading {
  shows: boolean[];
  found: (QuoteSpan | null)[];
  gap: Gap;
  touched: string[];
  /** The model's rung for this answer. Absent on a reading of the learner's own scenario, which places nothing. */
  placement?: Rung;
  dropped: number;
  carriedKey: number | null;
  /** Ids the reply named in "touched" that are not habits of the scenario: dropped, kept only to be counted. Absent when none. */
  droppedTouched?: string[];
  /**
   * On a point where less is the call: the words typed on this point that do the whole habit there, kept as any tick
   * is and never carried from an earlier point; null when not found. Absent on every other point.
   */
  whole?: QuoteSpan | null;
  /**
   * On a point whose statement still keeps something to do: the words typed on this point that say the learner would do none of
   * it and let the matter go entirely, kept as any tick is and never carried; null when not found. Absent on every other point.
   */
  nothing?: QuoteSpan | null;
  /**
   * In the reply to the neutral question on a point pressed in full: the reply's words saying the point is not worth
   * pressing in full here; null when not found. Absent on every other reading.
   */
  holdsBack?: QuoteSpan | null;
}
/** `reply` is the reading of a reply to the press: whether it supplies the one idea pressed. */
export type Input =
  | { kind: 'reading'; reading: Reading }
  | { kind: 'reply'; supplies: boolean }
  | { kind: 'unsure' }
  | { kind: 'help'; help: Help | 'show' };
/**
 * `carried`: the step is the carried ask (CARRIED_ASK), and this is the earlier point that holds the key's words.
 * `neutral`: a 'press' step that asks the neutral question (WORTH_PRESSING), not the point's own press.
 * `fact`: a 'nudge' step that is the colleague giving the fact the point's statement turns on, then the point's question again.
 * `again`: the point's question put again at no cost, where the key relies on a fact the learner has not got (`keyDue`): no follow-up
 * is used and no line of the ladder is said or passed over, so the nudge and every smaller step are still to come. It is a step of its
 * own; the free facts come with it as with any step (`freeHanded`), and never in place of one (R-T20-2; R-T20-3, R1b).
 */
export type Step = { say: 'acknowledge' | 'nudge' | 'smaller' | 'reveal' | 'press' | 'tell'; point: PointState; carried?: number; neutral?: true; fact?: true; again?: true };

/**
 * What kind of point the ladder climbs. `less`: a point where less than the whole habit is the call (its spec has `depth`).
 * `ask`: a point pressed in full on which the neutral question is asked (its spec has `ask`). `factDue`: on a `less` point, the fact its
 * statement turns on is still to be given (`decidingDue`: not asked, not given before), the one fact whose giving is a follow-up (D2).
 * The other facts a point relies on never set it: they are handed over free (`freeHanded`, ruling R-T20-2). None: every other point.
 */
export interface PointWay {
  less?: boolean;
  ask?: boolean;
  factDue?: boolean;
  /**
   * The key notice relies on a fact the learner has not got (`uncountedNotices`; paid run 3, finding 1): a reading that misses it, "I'm
   * not sure", "Nudge me" and "Make it smaller" are not held against them (R-T20-3, R1a: an honest "I'm not sure" costs no more than a
   * throwaway answer). The step is `again`: the point's question put again, at no cost, with the free facts handed over beside it; from
   * then on the key counts as on any point. "Show me" still shows.
   */
  keyDue?: boolean;
}

/**
 * The device's follow-up when an answer's key notice is found only in what the learner wrote at an earlier point
 * (M3): it says so, then asks what this point asks more of it. `more` is a question: the follow-up the point says next (its
 * nudge, or its next smaller step) where a model worded it to the answer (paid run 3, finding 2); otherwise the point's own
 * question, as before. Never the card's own line, which is nearly always a statement (R-T20-3, R6).
 */
export const CARRIED_ASK = (ordinal: string, more: string): string =>
  `You raised this at the ${ordinal} point, and it counts here too. This question asks something more of it: ${more}`;

/** The rung a missed reading asks for, by the gap the reading names (Q3). */
export const FOLLOW_UP_FOR_GAP: Record<Gap, 'nudge' | 'smaller'> = {
  none: 'nudge',
  missing_idea: 'nudge',
  misapplied: 'nudge',
  misconception: 'nudge',
  incomplete: 'smaller',
};

/**
 * How the ladder climbs on a point: how many smaller steps its criterion has, and whether the
 * learner's level has drifted toward more help (every miss then asks for the smaller rung).
 */
export interface Ladder {
  smallerSteps: number;
  drift: boolean;
}
const DEFAULT_LADDER: Ladder = { smallerSteps: 1, drift: false };

export { UNSURE_TEXT };
const READ_MAX_TOKENS = 700;
const PRESS_READ_MAX_TOKENS = 200;
const ACK_MAX_TOKENS = 300;
const REASON_SHOWN_CHARS = 300;
const RECENT_TURNS = 6;

/**
 * The outcome a point closes with when it is credited (isCredited holds of it then). A press is not
 * a follow-up, so it never changes this.
 */
const creditOutcome = (point: PointState): Outcome => (point.followUps === 0 && (point.handedHelp ?? []).length === 0 ? 'unaided' : 'with_help');

/**
 * The ladder. Pure: returns null once the point is done. `press` is the index of the notice the
 * point's spec presses on, if it has one.
 *
 * A credited answer that did not show the pressed notice gets one more question ('press'): the
 * point stays open and uses no follow-up. Whatever comes next closes it with the credit it had
 * earned: an acknowledgement if the reply supplies the idea, the scripted telling line ('tell')
 * otherwise. The help buttons and "I'm not sure" close it the same way: never a reveal, never
 * 'shown'. A `reply` with nothing pressed earns nothing and climbs the ladder as a miss does.
 *
 * Which follow-up: the point's lines, in ladder order, are the nudge and then each smaller step. The
 * rung asked for is 'smaller' for "Make it smaller", for a missed reading whose gap maps to it, and
 * for any miss or "I'm not sure" while the ladder drifts; otherwise 'nudge'. The line said is the
 * first not yet said at or after that rung, else the first not yet said before it. `help` records it.
 * A press answered only by handing over the facts the key rests on (R-T20-3) says no line: it is recorded in `handedHelp` as the
 * help given, a nudge, whichever button was pressed (review 2, M-6).
 *
 * A reading whose key notice is found only at an earlier point (`carriedKey`) is a miss: the first time on the point
 * the follow-up is the carried ask (`carried` on the step), which says the next line not yet said from the nudge and is
 * recorded in `help` as that line, and after that the ladder goes on as for any miss.
 */
export function nextStep(held: PointState, input: Input, press?: number, ladder: Ladder = DEFAULT_LADDER, way: PointWay = {}): Step | null {
  // A mark of the question of fact never outlives the step: it is set again, by the caller, only on the follow-up that is that question.
  const { factAsked: _held, ...point } = held;
  if (point.done) return null;

  if (point.pressed) {
    const supplied = input.kind === 'reply' && input.supplies;
    return { say: supplied ? 'acknowledge' : 'tell', point: { ...point, done: true, outcome: creditOutcome(point) } };
  }

  // The neutral question on a point pressed in full is open: whatever comes, the point closes with the credit it had.
  if (way.ask && point.asked) return { say: 'tell', point: { ...point, done: true, outcome: creditOutcome(point) } };

  // The neutral question after the whole habit is open: the call, made now, is credited after a further question (pressed);
  // anything else closes the point on the whole habit, and the reveal follows.
  if (way.less && point.wholeAsked) {
    if (input.kind === 'reading' && input.reading.shows[0] === true) {
      return { say: 'acknowledge', point: { ...point, done: true, outcome: creditOutcome(point), pressed: true } };
    }
    return { say: 'tell', point: { ...point, done: true, outcome: creditOutcome(point), wholeOnly: true } };
  }

  if (input.kind === 'reading' && input.reading.shows[0] === true) {
    if (press !== undefined && input.reading.shows[press] !== true) return { say: 'press', point: { ...point, pressed: true } };
    // A point pressed in full, credited: the neutral question, which uses no follow-up and costs nothing.
    if (way.ask) return { say: 'press', neutral: true, point: { ...point, asked: true } };
    return { say: 'acknowledge', point: { ...point, done: true, outcome: creditOutcome(point) } };
  }

  // The whole habit done where less is the call, and the call not made: the neutral question, before anything is revealed.
  // R-H: the deciding fact, still due, is given by the colleague before that question; it is not a follow-up there.
  if (way.less && input.kind === 'reading' && input.reading.whole != null) {
    if (way.factDue && !point.factGiven) return { say: 'press', neutral: true, fact: true, point: { ...point, wholeAsked: true, factGiven: true } };
    return { say: 'press', neutral: true, point: { ...point, wholeAsked: true } };
  }

  const reveal = (): Step => ({ say: 'reveal', point: { ...point, done: true, outcome: 'shown' } });
  const follow = (say: 'nudge' | 'smaller'): Step => ({
    say,
    point: { ...point, followUps: (point.followUps + 1) as 1 | 2, help: [...point.help, say] },
  });

  if (input.kind === 'help' && input.help === 'show') return reveal();
  // A key notice whose fact the learner lacks (finding 1; R-T20-3, R1): a miss on it, "I'm not sure" or a help press asking for a line is
  // not held against them. The question again, at no cost (`again`); the facts come with it.
  const notHeld = input.kind === 'unsure' || (input.kind === 'help' && input.help !== 'show') || (input.kind === 'reading' && input.reading.carriedKey === null);
  // A button the learner pressed (a help button, or "I'm not sure") still counts as help (finding (e); PRD §6.5): recorded in
  // `handedHelp`, not in `help`, since no line of the ladder was said. The mentor's own re-ask after a miss stays free.
  if (way.keyDue && notHeld) {
    if (input.kind === 'reading') return { say: 'nudge', again: true, point };
    // Counted as the help given, not the button pressed: the facts and the question again, a nudge, whichever was pressed; no
    // smaller question was asked (review 2, M-6).
    return { say: 'nudge', again: true, point: { ...point, handedHelp: [...(point.handedHelp ?? []), 'nudge'] } };
  }
  if (point.followUps >= 2) return reveal();
  if (input.kind === 'reading' && input.reading.carriedKey !== null && !point.carriedAsked) {
    // The carried ask names what to add: the next of the point's lines not yet said, from the nudge (run 3, finding 2).
    const line = lineFor(point.help, 'nudge', ladder.smallerSteps) ?? 'nudge';
    const { point: next } = follow(line);
    return { say: line, carried: input.reading.carriedKey, point: { ...next, carriedAsked: true } };
  }
  // D2: the fact the call turns on, not learned in Frame, is given by the colleague in place of the first follow-up. The other facts a
  // point relies on are no follow-up at all (ruling R-T20-2): the caller hands them over with the step (`freeHanded`).
  if (way.less && way.factDue && !point.factGiven) {
    const { point: next } = follow('nudge');
    return { say: 'nudge', fact: true, point: { ...next, factGiven: true } };
  }

  // After the fact was given, the device's nudge is still to come: the fact's follow-up does not count as it.
  const said = way.less && point.factGiven ? point.help.slice(1) : point.help;
  const say = lineFor(said, rungAsked(input, ladder.drift, way.less === true), ladder.smallerSteps);
  return say === null ? reveal() : follow(say);
}

/**
 * On a point where less is the call a missed reading asks for the nudge whatever its gap: the gap is the card's, the lines the
 * context's. There the less flag wins over drift (ruling R-M2-1).
 */
function rungAsked(input: Input, drift: boolean, less = false): Help {
  if (input.kind === 'help') return input.help === 'smaller' ? 'smaller' : 'nudge';
  if (less) return 'nudge';
  if (drift) return 'smaller';
  return input.kind === 'reading' ? FOLLOW_UP_FOR_GAP[input.reading.gap] : 'nudge';
}

/** The line to say for the rung asked for, given the lines already said; null when every line has been said. */
function lineFor(help: Help[], rung: Help, smallerSteps: number): Help | null {
  const lines: Help[] = ['nudge', ...Array.from({ length: Math.max(1, smallerSteps) }, (): Help => 'smaller')];
  const smallerSaid = help.filter((h) => h === 'smaller').length;
  // Smaller steps are said in order, so the first k of them are the ones said.
  const said = (i: number) => (i === 0 ? help.includes('nudge') : i - 1 < smallerSaid);
  const from = rung === 'nudge' ? 0 : 1;
  for (let i = from; i < lines.length; i++) if (!said(i)) return lines[i];
  for (let i = 0; i < from; i++) if (!said(i)) return lines[i];
  return null;
}

/**
 * The ladder for the current point: its criterion's smaller steps, or on a point where less is the call the one device line;
 * and whether the session's on-device readings, the turn being handled included, show drift.
 */
function ladderFor(spec: Point, card: HabitCard, drifting: boolean): Ladder {
  return { smallerSteps: spec.depth ? 1 : criterionOf(spec, card).smaller_steps.length, drift: drifting };
}

/** The Session copy shown in Analyze once drift has shortened the path. Not a turn, and no model writes it. */
export const PAUSE_LINE = 'This is a good place to pause if you want one. Done for now keeps your place.';

/** Every point's on-device readings, in session order. */
export function sessionDeviceReads(state: SessionState): DeviceRead[] {
  return state.points.flatMap((p) => p.device ?? []);
}

/**
 * The step for an input with the session's drift, and whether drift chose it: the same point and input without drift would
 * have said another follow-up. Only then is a pause offered.
 */
function steppedWithDrift(point: PointState, input: Input, press: number | undefined, ladder: Ladder, way: PointWay): { step: Step | null; driftChose: boolean } {
  const step = nextStep(point, input, press, ladder, way);
  if (!ladder.drift || step === null) return { step, driftChose: false };
  const plain = nextStep(point, input, press, { ...ladder, drift: false }, way);
  if (plain?.say === step.say) return { step, driftChose: false };
  // The follow-up drift chose is recorded on the point, by its place in `help`, so the map counts it as the nudge (R-M2-1).
  const at = step.point.help.length - 1;
  return { step: { ...step, point: { ...step.point, drifted: [...(point.drifted ?? []), at] } }, driftChose: true };
}

/** The session-level marks a step adds: the pause, on the point where drift first chose a follow-up, once a session. */
const pauseMark = (state: SessionState, driftChose: boolean): Partial<SessionState> =>
  driftChose && state.pauseOffered === undefined ? { pauseOffered: state.current } : {};

/** Whether Analyze shows PAUSE_LINE: only on the point where the pause was offered (R-M2-1). */
export const pauseShown = (state: SessionState): boolean => state.stage === 'analyse' && state.pauseOffered === state.current;

/**
 * What kind of point this is, for the ladder: a point where less is the call, one that asks the neutral question, and, on
 * the first, whether the fact its statement turns on is still to be given (D2): the point stores it, the scenario holds it,
 * the learner did not learn it in Frame, and it has not been given on the point.
 */
function wayOf(state: SessionState, s: Scenario, spec: Point, point: PointState): PointWay {
  // Only the deciding fact costs a follow-up (ruling R-T20-2): the facts the point relies on are handed over free (`freeHanded`).
  const due = !point.factGiven && decidingDue(state, s, state.current) !== null;
  // The key's facts are among the free ones (`freeDue` reads the notices'), so the step that hands them over always has them to hand.
  const keyDue = uncountedNotices(state, s, state.current).includes(0) && freeDue(state, s, state.current).length > 0;
  return { ...(spec.depth ? { less: true } : {}), ...(spec.ask ? { ask: true } : {}), ...(due ? { factDue: true } : {}), ...(keyDue ? { keyDue: true } : {}) };
}

/**
 * The read with `uncounted` as the point stands once a step is taken (`state`, the step's point in place): the notices other than the
 * key that the learner still cannot be held to, not found. Absent when there is none, so a read where every notice counts is as it was.
 */
function counting(read: PointRead, state: SessionState, s: Scenario): PointRead {
  const left = uncountedNotices(state, s, state.current).filter((j) => j > 0 && (read.found[j] ?? null) === null);
  // Unchanged, the read is the same object, so a screen that compares reads sees no new one.
  if (left.join() === (read.uncounted ?? []).join()) return read;
  const { uncounted: _was, ...rest } = read;
  return left.length > 0 ? { ...rest, uncounted: left } : rest;
}

/** The session with the current point's read brought up to date by `counting`, once the step's point is in place. */
const withCounting = (state: SessionState, s: Scenario): SessionState => {
  const point = state.points[state.current];
  if (!point?.read) return state;
  const read = counting(point.read, state, s);
  return read === point.read ? state : { ...state, points: state.points.map((x, i) => (i === state.current ? { ...x, read } : x)) };
};

const criterionOf = (spec: Point, card: HabitCard) => card.criteria.find((c) => c.id === spec.target)!;

// Model output: a quote is checked against the learner's answers, so a long one is not rejected for
// its length; only a runaway one is refused.
const quoteField = z.string().max(MODEL_NOTE_ACCEPT_CHARS);

/**
 * The reader's reply. A session that is not own requires a placement. An own scenario's names none, so the key is
 * optional there (R2): zod's object drops a key it does not name, and a reply that carries one anyway, whatever it
 * holds, is accepted and nothing of it is kept.
 */
function readingSchema(s: Scenario, entries: number): z.ZodType<ReadReply> {
  const base = z.object({
    specifics: z.array(z.object({ shown: z.boolean(), quote: quoteField })).length(entries),
    gap: z.enum(['none', 'missing_idea', 'misapplied', 'misconception', 'incomplete']),
    // Any string is accepted here (the schema stays one a provider can be sent). An id the scenario does not have, a
    // misspelling, is dropped after the parse, not a reason to refuse the reading; readAnswer records it.
    touched: z.array(z.string()),
  });
  return isOwn(s) ? base : base.extend({ placement: RungSchema });
}
type ReadReply = { specifics: { shown: boolean; quote: string }[]; gap: Gap; touched: string[]; placement?: Rung };

/**
 * Reads an answer against the point's notices. `answers` is every answer typed on the point, this one
 * last; `found` is the ticks already earned. A notice not yet found that the model calls shown but
 * quotes with words the learner never typed is asked for again; on the reply kept it is not ticked
 * and counts as dropped, and if it is the key notice the reading is unusable.
 *
 * `earlier`: the learner's typed answers at earlier points of the session (none on a point where less is the call). A quote is looked for first in
 * `answers` and only then there (findQuoteCarried); found only there, its span carries `from`. A notice found on
 * this point is never replaced by a carried span. A key held as carried is judged again, so words on this point
 * can replace it; a repeat claim on it with words found nowhere is dropped and it stays carried. Any other notice
 * held, carried or not, is marked already found to the reader and asked nothing again.
 *
 * `extra`: on a point where less is the call, one more entry is listed after the notices, the whole habit (`whole`: its words
 * already found on this point, if any); in the reading of the reply to the neutral question on a point pressed in full,
 * `holdingBack` lists "holding back". Either is held to the rule of any tick: called shown without the learner's words it
 * is asked for again, and still without them it is dropped. The whole habit's words are looked for only in this point's
 * answers, never carried; holding back's only in the reply. On a point where less is the call, a key tick whose words are the
 * same as, or lie wholly inside, the whole habit's words kept, with no other notice found, is not kept (ruling R-N).
 */
export async function readAnswer(
  p: Provider,
  s: Scenario,
  card: HabitCard,
  point: Point,
  answer: string,
  recent: string[],
  answers: string[],
  found: (QuoteSpan | null)[],
  signal?: AbortSignal,
  earlier: EarlierAnswers[] = [],
  extra: { whole?: QuoteSpan | null; nothing?: QuoteSpan | null; holdingBack?: boolean; uncounted?: readonly number[] } = {},
): Promise<CallResult<Reading>> {
  // Notices other than the key that the learner cannot yet be held to (`uncountedNotices`; paid run 3, finding 1), not found: dropped
  // from the reading (the coordinator's ruling on re-review N2). The reader is given the point with the kept notices only, renumbered, and
  // told nothing of the others; the reply's length is the kept notices', set here in code; and the reading is mapped back onto the point's
  // own notices, a dropped one keeping what it had (nothing). So neither the placement nor the gap can turn on a dropped notice,
  // whatever the model writes. The press is dropped with its notice. Never on a point where less is the call, which has none.
  const drop = point.depth === undefined ? (extra.uncounted ?? []).filter((j) => j > 0 && j < point.notices.length && (found[j] ?? null) === null) : [];
  if (drop.length > 0) {
    const kept = point.notices.map((_, i) => i).filter((i) => !drop.includes(i));
    const pressAt = point.press ? kept.indexOf(point.press.notice) : -1;
    const { press: _press, ...rest } = point;
    const read: Point = { ...rest, notices: kept.map((i) => point.notices[i]), ...(point.press && pressAt > 0 ? { press: { ...point.press, notice: pressAt } } : {}) };
    const r = await readAnswer(p, s, card, read, answer, recent, answers, kept.map((i) => found[i] ?? null), signal, earlier, { ...extra, uncounted: [] });
    if (!r.ok) return r;
    const back = <T,>(xs: readonly T[], none: (i: number) => T): T[] => point.notices.map((_, i) => (kept.includes(i) ? xs[kept.indexOf(i)] : none(i)));
    return { ok: true, value: { ...r.value, shows: back(r.value.shows, () => false), found: back(r.value.found, () => null) } };
  }
  const before = point.notices.map((_, i) => found[i] ?? null);
  // Held: a tick the reader is not asked to judge again. A carried key is not held: only words here close the point.
  const held = before.map((f, i) => (i === 0 ? isHere(f) : f !== null));
  const more = extraEntry(card, point, { holdingBack: extra.holdingBack });
  const n = point.notices.length;
  const wholeBefore = more?.kind === 'whole' ? (extra.whole ?? null) : null;
  // Where the statement still keeps something, one more entry sits between the notices and the whole habit's: doing none of it.
  const hasNothing = hasNothingEntry(s, card, point);
  const nothingBefore = hasNothing ? (extra.nothing ?? null) : null;
  const nothingAt = hasNothing ? n : -1;
  const moreAt = n + (hasNothing ? 1 : 0);
  // On a point where less is the call nothing is carried in: the read looks only at what was typed on this point, so the call
  // is never confirmed there before it is made, and no reason from another point counts toward its ladder (ruling on M1).
  const from = point.depth === undefined ? earlier : [];
  const { system, user } = readAnswerPrompt(s, card, point, answer, recent, held, from, {
    wholeFound: wholeBefore !== null, nothingFound: nothingBefore !== null, holdingBack: extra.holdingBack,
  });
  const locate = (quote: string) => findQuoteCarried(quote, answers, from);
  // The extra entry's words: the whole habit's in this point's answers only; holding back's in the reply only.
  const locateExtra = (quote: string): QuoteSpan | null => {
    if (more?.kind === 'whole') return findQuote(quote, answers);
    const span = findQuote(quote, [answer]);
    return span && { ...span, answer: answers.length - 1 };
  };
  const unbacked = (sp: { shown: boolean; quote: string }, i: number) =>
    i < n
      ? !held[i] && sp.shown && locate(sp.quote) === null
      : (i === nothingAt ? nothingBefore : wholeBefore) === null && sp.shown && locateExtra(sp.quote) === null;
  const reask = (v: ReadReply) => v.specifics.some(unbacked);
  const schema = readingSchema(s, moreAt + (more === null ? 0 : 1));
  const r = await structuredWithRetry(p, { purpose: 'read_answer', system, user, schema, maxTokens: READ_MAX_TOKENS, signal }, reask, undefined, undefined, () => 'quote not found');
  if (!r.ok) return r;
  const { specifics, gap } = r.value;
  const habitIds = new Set(s.points.map((x) => x.habit));
  const touched = r.value.touched.filter((h) => habitIds.has(h));
  // Distinct ids, as `touched` is deduped when accumulated: the count is of ids per reading, not of times one was written.
  const droppedTouched = [...new Set(r.value.touched.filter((h) => !habitIds.has(h)))];
  // A key never held, claimed without words: unusable. One held as carried keeps that tick and the claim is dropped.
  if (unbacked(specifics[0], 0) && before[0] === null) return { ok: false, reason: 'unusable', message: 'the key notice was called shown without the learner\'s words' };
  const merged = before.map((f, i) => {
    if (isHere(f)) return f;
    const at = specifics[i].shown ? locate(specifics[i].quote) : null;
    // Words on this point replace a carried tick; a carried one never replaces a tick already held.
    return isHere(at) ? at : (f ?? at);
  });
  const dropped = specifics.filter(unbacked).length;
  const extraSpan = more !== null && wholeBefore === null && specifics[moreAt].shown ? locateExtra(specifics[moreAt].quote) : null;
  const whole = more?.kind === 'whole' ? (wholeBefore ?? extraSpan) : undefined;
  const nothingSpan = hasNothing && nothingBefore === null && specifics[nothingAt].shown ? locateExtra(specifics[nothingAt].quote) : null;
  const nothing = hasNothing ? (nothingBefore ?? nothingSpan) : undefined;
  // Ruling R-N: on a point where less is the call, a key tick set now on words that are the whole habit's own words (the same, or
  // wholly inside them), with no other notice of the call found, is not kept: the point is read as the whole habit only. The same
  // for the words of doing none of it, where the statement still keeps something: raising nothing is not the call there, so there
  // the key tick is dropped whatever other notice was found (a reason for letting the matter go is not the call either). Neither
  // rule credits anything: each can only take the key tick away.
  const keyNow = !isHere(before[0]) && isHere(merged[0]);
  if (keyNow && whole != null && wordsInside(merged[0]!.text, whole.text) && merged.slice(1).every((f) => f === null)) merged[0] = before[0];
  if (!isHere(before[0]) && isHere(merged[0]) && nothing != null && wordsInside(merged[0]!.text, nothing.text)) merged[0] = before[0];
  const shows = merged.map((f, i) => (i === 0 ? isHere(f) : f !== null));
  const carriedKey = merged[0] !== null && !isHere(merged[0]) ? merged[0].from! : null;
  const value: Reading = { shows, found: merged, gap, touched, dropped, carriedKey };
  // An own scenario's reading carries no placement, whatever the reply held (the lead, 2026-11-23): its schema names none.
  if (r.value.placement !== undefined) value.placement = r.value.placement;
  if (droppedTouched.length > 0) value.droppedTouched = droppedTouched;
  if (more !== null) {
    if (more.kind === 'whole') value.whole = whole;
    else value.holdsBack = extraSpan;
  }
  if (hasNothing) value.nothing = nothing;
  return { ok: true, value };
}

/** True when the words of `inner` (as quote.ts reads words) stand, in order and together, among the words of `outer`. */
function wordsInside(inner: string, outer: string): boolean {
  const a = words(inner).map((w) => w.word);
  const b = words(outer).map((w) => w.word);
  if (a.length === 0 || a.length > b.length) return false;
  for (let i = 0; i + a.length <= b.length; i++) if (a.every((w, j) => b[i + j] === w)) return true;
  return false;
}

/**
 * Reads a reply to the point's press: does it supply the one idea pressed, in the reply's own words?
 * The quote is checked against the reply alone (the last of `answers`), and its span is stored at
 * that index. A reply that claims the idea without such words (quoting an earlier answer, or words
 * never typed) is asked for again, and after the last re-ask cannot be assessed ('unusable'): the
 * app cannot say it was supplied, and saying it was not could be false.
 */
export async function readPressReply(
  p: Provider,
  s: Scenario,
  point: Point,
  reply: string,
  recent: string[],
  answers: string[],
  signal?: AbortSignal,
): Promise<CallResult<{ supplies: boolean; quote: QuoteSpan | null }>> {
  const { system, user } = readPressReplyPrompt(s, point, reply, recent);
  const schema = z.object({ supplies: z.boolean(), quote: quoteField });
  const inReply = (q: string): QuoteSpan | null => {
    const span = findQuote(q, [reply]);
    return span && { ...span, answer: answers.length - 1 };
  };
  const reask = (v: z.infer<typeof schema>) => v.supplies && inReply(v.quote) === null;
  const r = await structuredWithRetry(p, { purpose: 'read_answer', system, user, schema, maxTokens: PRESS_READ_MAX_TOKENS, signal }, reask, undefined, undefined, () => 'quote not found');
  if (!r.ok) return r;
  if (!r.value.supplies) return { ok: true, value: { supplies: false, quote: null } };
  const quote = inReply(r.value.quote);
  if (quote === null) return { ok: false, reason: 'unusable', message: "the reply was called supplied without the learner's words" };
  return { ok: true, value: { supplies: true, quote } };
}

// A blank line: a line break (LF or CRLF), any spaces or tabs, another line break.
const BLANK_LINE = /\r?\n[ \t]*\r?\n/;

/**
 * An acknowledgement asked for a reason is two paragraphs: what the learner got right, then, after
 * a blank line, why the answer reads where it does. Only the first is the mentor's turn.
 */
export function splitAcknowledgement(text: string): { said: string; reason: string | null } {
  const [said = '', next = ''] = text.trim().split(BLANK_LINE);
  const reason = next.trim();
  return { said: said.trim(), reason: reason === '' ? null : reason };
}

/**
 * A written or bundled session's acknowledgement: streamed through the first paragraph's cut and then the hold-back that
 * takes a praise opener off before it is shown (ruling 14), so what is stored is what was shown. A failed call is ''.
 * A text with a letter from another script the learner did not write (`otherScriptProblem` against `learner`) is asked for again,
 * MAX_REASKS times at most, each re-ask saying what was refused and not streamed; still refused, it is '' (the fallback line shows).
 * The stream stops before such a letter (`scriptHeldStream`), so the learner does not read it while it arrives.
 */
async function streamedAcknowledgement(
  p: Provider, prompt: (feedback?: string) => { system: string; user: string }, learner: readonly string[], onText: StreamText | undefined, signal?: AbortSignal,
): Promise<string> {
  let feedback: string | undefined;
  for (let ask = 0; ask <= MAX_REASKS; ask++) {
    if (ask > 0 && signal?.aborted) return '';
    // Only the first ask streams: a re-ask's text is shown once it is checked.
    const script = ask === 0 ? scriptHeldStream(onText) : undefined;
    const held = holdBackOpener(script?.onText);
    let finished = false;
    let r: Awaited<ReturnType<Provider['text']>>;
    try {
      r = await p.text({ purpose: 'acknowledge', ...prompt(feedback), maxTokens: ACK_MAX_TOKENS, onText: firstParagraph(held?.onText), signal });
      finished = r.ok && !signal?.aborted;
    } finally {
      // A call that did not finish shows nothing it was holding.
      held?.end({ discard: !finished });
    }
    if (!r.ok) return '';
    const problem = otherScriptProblem(r.value, learner);
    if (problem === null) return r.value;
    // Refused: what was shown is cut back to its last finished sentence until the re-ask's text, or the fallback, replaces it.
    script?.cutBack();
    feedback = ownFeedback(problem);
    // Said only when another ask follows: the last refused text is not asked for again.
    if (ask < MAX_REASKS) reportReask(p, reaskWordOf(problem));
  }
  return '';
}

/**
 * Wraps `onText` so only the first paragraph streams: deltas pass until the text so far holds a
 * blank line after some text, then only the part before it, then nothing.
 */
export function firstParagraph(onText?: (d: string) => void): ((d: string) => void) | undefined {
  if (!onText) return undefined;
  let seen = '';
  let ended = false;
  return (d: string) => {
    if (ended) return;
    const before = seen.length;
    seen += d;
    const start = seen.search(/\S/);
    const m = start < 0 ? null : BLANK_LINE.exec(seen.slice(start));
    if (!m) return onText(d);
    ended = true;
    const keep = start + m.index - before;
    if (keep > 0) onText(d.slice(0, keep));
  };
}

function withPoint(state: SessionState, point: PointState, now: number, extra: Partial<SessionState> = {}): SessionState {
  const points = state.points.map((x, i) => (i === state.current ? point : x));
  return { ...state, ...extra, points, updatedAt: now };
}

const active = (state: SessionState): PointState | null => {
  if (state.stage !== 'analyse') return null;
  const point = state.points[state.current];
  return point && !point.done ? point : null;
};

/** Adds the mentor's question to the current point if it has no turns yet. */
export function openPoint(state: SessionState, content: Content, now: number): SessionState {
  if (state.stage !== 'analyse') return state;
  const point = state.points[state.current];
  if (!point || point.turns.length > 0) return state;
  const spec = content.scenario(state.scenarioId).points[state.current];
  return withPoint(state, { ...point, turns: [{ role: 'mentor', kind: 'question', text: spec.question }] }, now);
}

/**
 * Contract: the UI stores markPending(state) for display, passes the state from
 * before markPending to submitAnswer, and never persists a pending state (save
 * resumeSession(state)), so a second submit can be ignored while one is in flight.
 */
export function markPending(state: SessionState, now: number): SessionState {
  const point = active(state);
  if (!point || point.pending) return state;
  return withPoint(state, { ...point, pending: true }, now);
}

/** Clears an in-flight flag left by a session saved mid-call. Run every loaded session through it. */
export function resumeSession(state: SessionState): SessionState {
  if (!state.points.some((p) => p.pending)) return state;
  return { ...state, points: state.points.map((p) => (p.pending ? { ...p, pending: false } : p)) };
}

/**
 * The ladder note for the acknowledgement that credits the habit. A press step leaves the point
 * open, so it is placed as it will stand when the press closes: whatever the reply, it closes with
 * the credit it has earned, pressed. Undefined when the capped rung is null.
 *
 * On a point where less is the call: the acknowledgement of the whole habit before the neutral question gets no note (it
 * asks for no reason, so the device's line shows under the ladder); an answer that makes the call is placed on the "do
 * less" ladder. When the call came after the neutral question the model is
 * told the key idea came after a follow-up, which is what happened, and not the press's line about a specific left out.
 */
/** The point as it will stand once the credit closes: a press step leaves it open, and whatever the reply, it closes with the credit earned. */
const closingOf = (step: Step): PointState => (step.say === 'press' ? { ...step.point, done: true, outcome: creditOutcome(step.point) } : step.point);

function ladderNote(step: Step, read: PointRead, spec: Point): LadderNote | undefined {
  if (step.neutral === true && spec.depth !== undefined) return undefined;
  const closing = closingOf(step);
  const rung = capPlacement(closing, read.placement);
  const end = ending(closing);
  if (!rung || !end) return undefined;
  if (spec.depth === undefined) return { rung, ending: end };
  return { rung, ending: closing.pressed ? 'with_help' : end, levels: LESS_LEVELS[spec.depth.level] };
}

const mentorTurn = (say: Step['say'], text: string, worded = false): Turn => ({ role: 'mentor', kind: say, text, ...(worded ? { worded: true as const } : {}) });

/**
 * The scripted line for a step. A telling line with nothing to say (a session pressed under an
 * older version of its scenario) is empty, and no mentor turn is added for it. `help` is the point's
 * follow-ups before this one: a smaller step is the next one not yet said. On the learner's own
 * scenario the reveal is OWN_REVEAL_LEAD and the card's reviewed reasoning, whatever the stored
 * point's reveal says: nothing a model wrote is ever said as the answer.
 */
function sayText(say: 'nudge' | 'smaller' | 'reveal' | 'tell', spec: Point, card: HabitCard, help: Help[], own = false): string {
  // A point where less is the call: the device's own lines about the context, and its reveal with no card reasoning after it.
  if (spec.depth) {
    if (say === 'nudge') return LESS_NUDGE;
    if (say === 'smaller') return spec.depth.tags[0] ? DIMENSION_ASK[spec.depth.tags[0].dimension] : LESS_SMALLER;
    return lessReveal(spec);
  }
  if (say === 'tell') return spec.ask ? closingFull(spec, false) : (spec.press?.tell ?? '');
  const criterion = criterionOf(spec, card);
  if (say === 'nudge') return criterion.nudge;
  if (say === 'smaller') return criterion.smaller_steps[help.filter((h) => h === 'smaller').length];
  return `${own ? OWN_REVEAL_LEAD : spec.reveal}\n\n${criterion.reasoning}`;
}

/**
 * The closing line of a point pressed in full that was asked the neutral question: "You weighed holding back here." when
 * the reply's words said so, the reason it was worth pressing in full, when that reason is a model's its label, and when a
 * model matched it to this habit the sentence that says so (`MODEL_PLACED`, the source line's).
 */
function closingFull(spec: Point, weighed: boolean): string {
  const basis = spec.ask?.basis;
  return [...(weighed ? [WEIGHED_HOLDING_BACK] : []), fullHere(spec), ...(basis?.call === 'model' ? [MODEL_REASON] : []), ...(basis?.placed ? [placedLine(basis)] : [])].join(' ');
}

/** The colleague's turns holding the facts given on a point (D2; Task 20): one turn per fact, its text as the scenario holds it. */
const factTurn = (facts: readonly Fact[]): Turn[] => facts.map((f) => ({ role: 'colleague', text: f.text }));

/**
 * The facts as a follow-up: the colleague's turns, then the point's question again, word for word. The question is the point's
 * own and carries no tag on screen (the kind the point's first question has); the follow-up is still counted and stored as a nudge.
 */
const factTurns = (facts: readonly Fact[], spec: Point): Turn[] => [...factTurn(facts), { role: 'mentor', kind: 'question', text: spec.question }];

/** The point as a step that hands facts over leaves it, with the ids of the facts handed over added to `gave`; unchanged when there are none. */
const withGave = (point: PointState, facts: readonly Fact[]): PointState =>
  facts.length === 0 ? point : { ...point, gave: [...(point.gave ?? []), ...facts.map((f) => f.id)] };

/**
 * The facts handed over free with a step (ruling R-T20-2): the facts the point relies on that the learner has not got (`freeDue`), with
 * any step that does not credit the point (a follow-up, the deciding fact's step, the carried ask, the key's free re-ask `again`, the
 * reveal) and before the neutral question after the whole habit on a "do less" point. Never with a credit, a press or a closing line.
 * They cost nothing, and they never take a step's place: the step is the one the point would have taken without them (R-T20-3, R1b).
 */
function freeHanded(step: Step, spec: Point, free: readonly Fact[]): readonly Fact[] {
  const notCredit = step.say === 'nudge' || step.say === 'smaller' || step.say === 'reveal';
  const beforeNeutral = step.say === 'press' && step.neutral === true && spec.depth !== undefined;
  return notCredit || beforeNeutral ? free : [];
}

/**
 * The one sentence the device adds, after the model's words, to the acknowledgement that closes a credited point in a written or
 * bundled session. The habit it names is the card's, put in by the device and never worded by the model. Never added in an own
 * session, to a credit that a press, the neutral question or any further question follows on the same point, to the
 * acknowledgement of the whole habit where less is the call, or to a follow-up's lead-in. `{card name}` is where the card's name
 * goes, as it stands; a name already ending in `?` or `!` takes no full stop after it (`habitAtWork`).
 */
export const HABIT_AT_WORK = 'The habit at work here: {card name}.'; // approved by the lead, 2026-11-24

/** The device's sentence for a card: its name put in as it stands (a function, so a name holding `$&` is not read as a pattern). */
export const habitAtWork = (cardName: string): string => {
  const sentence = HABIT_AT_WORK.replace('{card name}', () => cardName);
  // A name that already ends in a question mark or an exclamation mark takes no full stop after it (the design session, 2026-11-24).
  return /[?!]$/.test(cardName) ? sentence.slice(0, -1) : sentence;
};

/** The model's words, then the device's sentence, one space between: a stop is added to words that had none. */
const withHabitLine = (said: string, cardName: string): string => `${/[.!?]["'”’)\]]*$/.test(said) ? said : `${said}.`} ${habitAtWork(cardName)}`;

/** The fallback acknowledgement of an own session (ruling T26-l; drafts for the lead): where the habit showed. */
export const OWN_FALLBACK_QUOTED_LEAD = 'This is where it showed: ';
export const OWN_FALLBACK_BARE = 'It showed in your answer.';

/**
 * The acknowledgement of a session on the learner's own scenario (ruling T26-c, extended): never streamed. The whole
 * text is received and checked on the device against the text as sent and every answer the learner gave on the point
 * (B9), and it names the point's habit by the card's name or speaks of no habit at all; one that is refused is asked
 * for again (MAX_REASKS times at most), each re-ask saying what was refused (B2). Still refused, failed, or with no
 * vocabulary to check against (then no call is made): empty, so the stage's fallback for an acknowledgement that
 * could not be written is shown.
 */
async function ownAcknowledgement(
  p: Provider,
  s: Scenario,
  prompt: (feedback?: string) => { system: string; user: string },
  answers: readonly string[],
  cardName: string,
  vocabulary: Vocabulary | null,
  signal?: AbortSignal,
  /** The learner's own words in the session (`sessionLearnerText`), for the check on another script. */
  learner: readonly string[] = [],
): Promise<string> {
  if (!vocabulary) return '';
  let feedback: string | undefined;
  for (let ask = 0; ask <= MAX_REASKS; ask++) {
    if (signal?.aborted) return '';
    const r = await p.text({ purpose: 'acknowledge', ...prompt(feedback), maxTokens: ACK_MAX_TOKENS, signal });
    if (!r.ok) return '';
    // A praise opener is taken off first (ruling 14), so the checks read, and the learner is shown, the trimmed text.
    const text = withoutPraiseOpener(r.value).text;
    // A letter from another script the learner did not write; then the one rule on a habit's name (ownHabitProblem): this point's
    // habit, by its name, or none.
    const problem = otherScriptProblem(text, learner) ?? ownShownProblem(text, s, answers, vocabulary, [cardName]);
    if (problem === null) return text;
    feedback = ownFeedback(problem);
    // Said only when another ask follows: the last refused text is not asked for again.
    if (ask < MAX_REASKS) reportReask(p, reaskWordOf(problem));
  }
  return '';
}

export async function submitAnswer(
  state: SessionState,
  content: Content,
  answer: string,
  p: Provider,
  now: number,
  /** The streamed acknowledgement: each delta added, or, on a refused reply only, `how.replace` (the shown text cut back). */
  onText?: StreamText,
  signal?: AbortSignal,
  /**
   * Display only, never stored: called once, after a reading that credits the key specific and
   * before the acknowledgement call, with the state as it will stand apart from the acknowledgement
   * (the learner's turn, the read, the point as nextStep left it; no press turn yet).
   */
  onPreview?: (preview: SessionState) => void,
  /**
   * The on-device check's vocabulary, for a session on the learner's own scenario: a worded follow-up is checked with
   * it (ruling T26-c). Null or absent there: no follow-up is worded, and the card's line is said.
   */
  vocabulary?: Vocabulary | null,
): Promise<{ state: SessionState; couldNotAssess?: true; failure?: FailReason }> {
  const point = active(state);
  if (!point || point.pending) return { state };
  const text = answer.trim();
  if (text === '' || answer.length > MAX_ANSWER_CHARS) return { state };
  // A typed "I'm not sure" is the button: no reading, and the learner turn is stored as the button's; its follow-up is worded where
  // the button's is (`pressWorded`).
  if (isUnsure(text)) return pressWorded(state, content, 'unsure', p, now, signal);

  const s = content.scenario(state.scenarioId);
  const own = isOwn(s);
  const spec = s.points[state.current];
  const card = content.habit(spec.habit);
  const unchanged = withPoint(state, { ...point, pending: false }, now);
  const way = wayOf(state, s, spec, point);
  // The facts a step may hand over, read before the step from the session as the learner left it: the deciding fact (a follow-up) and
  // the free ones (ruling R-T20-2).
  const deciding = decidingDue(state, s, state.current);
  const free = freeDue(state, s, state.current);
  // The notices the learner cannot yet be held to (finding 1): not read for, and the press not asked on one.
  const uncounted = uncountedNotices(state, s, state.current);
  const press = spec.press && !uncounted.includes(spec.press.notice) ? spec.press.notice : undefined;

  // The reply to a neutral question is read without the mentor's acknowledgement in view, as a reply to a press is.
  const neutralOpen = point.asked === true || point.wholeAsked === true;
  const recent = point.turns.filter((t) => !neutralOpen || t.kind !== 'acknowledge').slice(-RECENT_TURNS).map((t) => `${t.role}: ${t.text}`);
  // Every answer typed on the point, this one last: a quote is checked against all of them.
  const answers = [...answersOn(point), text];
  const before: PointRead = point.read ?? { found: spec.notices.map(() => null), placement: null, reason: null, dropped: 0 };
  // A reply to the press is read against the press alone: one yes or no on the one idea.
  let input: Input;
  let read = point.read;
  let quote = '';
  let touched = state.touched;
  let droppedTouched = state.droppedTouched;
  if (point.pressed && spec.press) {
    // Its reader gets the questions and the learner's own words, not the mentor's praise of them:
    // with the praise in view a small model called a non-answer a yes.
    const heard = point.turns.filter((t) => t.kind !== 'acknowledge').slice(-RECENT_TURNS).map((t) => `${t.role}: ${t.text}`);
    const r = await readPressReply(p, s, spec, text, heard, answers, signal);
    if (!r.ok) return r.reason === 'unusable' ? { state: unchanged, couldNotAssess: true } : { state: unchanged, failure: r.reason };
    input = { kind: 'reply', supplies: r.value.supplies };
    // A credit that predates its read gets no read now: a tick needs words the app checked.
    const span = r.value.quote;
    // Chosen: a declined reply leaves the read object as it was, so the UI does not announce the
    // count again; the telling line arrives in the live log instead.
    if (read && span) read = { ...read, found: read.found.map((f, i) => (i === spec.press!.notice ? (f ?? span) : f)) };
  } else if (point.pressed) {
    // Pressed under an older version of this scenario: nothing to read against, so the point closes.
    input = { kind: 'reply', supplies: false };
  } else {
    // The reply to the neutral question on a point pressed in full is read for "holding back" too.
    const holdingBack = spec.ask !== undefined && point.asked === true;
    const extra = { whole: before.whole ?? null, nothing: before.nothing ?? null, holdingBack, uncounted };
    const r = await readAnswer(p, s, card, spec, text, recent, answers, before.found, signal, earlierAnswers(state.points, state.current), extra);
    if (!r.ok) return r.reason === 'unusable' ? { state: unchanged, couldNotAssess: true } : { state: unchanged, failure: r.reason };
    const { found, placement, dropped } = r.value;
    input = { kind: 'reading', reading: r.value };
    const keyNow = !isHere(before.found[0]) && isHere(found[0]);
    // On a point where less is the call, the reading that first finds the whole habit, the call not made, places it on the card's levels.
    const wholeNow = spec.depth !== undefined && before.whole == null && r.value.whole != null && !isHere(found[0]);
    read = {
      found,
      // The placement is the one from the reading that first sets the key tick on this point: on a point where less is the
      // call, the device's from the ticks, never the model's.
      placement: keyNow ? (spec.depth ? lessPlacement(found) : (placement ?? null)) : wholeNow ? (placement ?? null) : before.placement,
      reason: before.reason,
      dropped: before.dropped + dropped,
      ...(spec.depth ? { whole: before.whole ?? r.value.whole ?? null } : {}),
      ...(hasNothingEntry(s, card, spec) ? { nothing: before.nothing ?? r.value.nothing ?? null } : {}),
      ...(holdingBack ? { holdsBack: r.value.holdsBack ?? null } : {}),
    };
    quote = found[0]?.text ?? '';
    touched = [...new Set([...state.touched, ...r.value.touched])];
    if (r.value.droppedTouched) droppedTouched = [...(state.droppedTouched ?? []), ...r.value.droppedTouched.map((id) => ({ point: state.current, id }))];
  }

  // The on-device reading of this answer, stored beside the model's. It awards nothing: it only says whether the session drifts.
  const device = [...(point.device ?? []), deviceRead(card, text)];
  // Uncertainty is read over the session; ideas falling, over this point's turns alone (R-M2-1).
  const drifting = drift([...sessionDeviceReads(state), device[device.length - 1]], device);
  const stepped = steppedWithDrift(point, input, press, ladderFor(spec, card, drifting), way);
  const step = stepped.step!;
  const marks: Partial<SessionState> = { touched, ...(droppedTouched !== state.droppedTouched ? { droppedTouched } : {}), ...pauseMark(state, stepped.driftChose) };
  let said: string;
  let worded = false;
  // The acknowledgement before the neutral question after the whole habit is built on the whole habit's words.
  if (step.neutral && spec.depth && read?.whole) quote = read.whole.text;
  // A press credits what the learner got right in the model's words, as an acknowledgement does.
  if (step.say === 'acknowledge' || step.say === 'press') {
    // Closing a press, the line is about the idea the reply supplied, and asks for no reason.
    const repliedTo = input.kind === 'reply' && spec.press ? spec : undefined;
    // An own session places nothing (the lead, 2026-11-23). The first line of that is its reader's schema, which keeps no
    // placement, so ladderNote finds no rung (tested by "a reading without a placement is usable in an own session, and
    // one with a placement stores none"). This `!own` is a second line, for an own point stored before that change that
    // still holds a placement while open; no test reaches one, and none was found to be reachable.
    const ladder = !own && input.kind === 'reading' && read ? ladderNote(step, read, spec) : undefined;
    // An own credit is told how the point went instead, and nothing about a level; a reply to a press is not a credit.
    const went = own && input.kind === 'reading' && !step.neutral ? (ending(closingOf(step)) ?? undefined) : undefined;
    // The preview is of a reading that credits the key specific: never of the whole habit alone.
    // Counted as the stored read will be (`withCounting`), so the count shown and announced while it streams is the stored one.
    if (input.kind === 'reading' && input.reading.shows[0] === true && read && onPreview) {
      onPreview(withCounting(withPoint(state, { ...step.point, pending: false, turns: [...point.turns, { role: 'learner', text }], read, device }, now, marks), s));
    }
    // The whole habit acknowledged before the neutral question: no ladder, no reason, nothing of how far to take the point.
    const wholeAck = step.neutral === true && spec.depth !== undefined;
    // The learner's own words in the session, this answer among them: a run of another script they wrote may be quoted back.
    const learner = sessionLearnerText(state, s, [text]);
    const written = own
      ? await ownAcknowledgement(
        p, s, (feedback) => acknowledgePrompt(card, quote, text, repliedTo, ladder, OWN_RULES, feedback, false, went), answers, card.name, vocabulary ?? null, signal, learner,
      )
      : await streamedAcknowledgement(p, (feedback) => acknowledgePrompt(card, quote, text, repliedTo, ladder, undefined, feedback, wholeAck, went), learner, onText, signal);
    // The opener is taken off the first paragraph only, as it was before the learner read it (the reason is not a note's opening).
    const split = splitAcknowledgement(written);
    // An own session's was trimmed whole, before its checks, and is not trimmed again.
    const parts = own ? split : { ...split, said: withoutPraiseOpener(split.said).text.trim() };
    // A reason that grades or counts is not stored at all, so the fixed line shows instead. Nor is one that would not fit whole
    // within the limit: a cut sentence, with an ellipsis the device added, is never shown (the device's line stands in).
    // Nor is one where the cap, not the answer, set the rung (copy batch 2, B1 to B3): the read shows the device's line, and the model's
    // sentence, which would explain the rung from the content, is not used.
    const capped = ladder !== undefined && read?.placement != null && ladder.rung !== read.placement;
    if (ladder && read) read = { ...read, reason: capped || parts.reason === null || grades(parts.reason) || parts.reason.trim().length > REASON_SHOWN_CHARS ? null : parts.reason.trim() };
    const body = parts.said;
    // The quote is the learner's own words, as the app found them in an answer on this point, and
    // only a short one is quoted back. A quote that ends its own sentence takes no second full stop.
    // On the learner's own matter the fallback says where the habit showed, never that they have it (ruling T26-l).
    const stop = /[.!?]$/.test(quote) ? '' : '.';
    const quoted = own ? `${OWN_FALLBACK_QUOTED_LEAD}"${quote}"${stop}` : `You have it: "${quote}"${stop}`;
    const bare = own ? OWN_FALLBACK_BARE : 'You have it.';
    said = body !== '' ? body : quote !== '' && quote.length <= MODEL_QUOTE_SHOWN_CHARS ? quoted : bare;
    // The device's sentence goes by where the point stands (the design session, 2026-11-24): only to the acknowledgement that closes
    // the point, which the step already says (`step.point.done`), and never to a credit that a press, the neutral question or any
    // further question follows on the same point: the name could hand the learner what that question asks for. The closers that
    // credit are a reading that keeps the key tick and a reply that supplies the pressed idea. The whole habit before the neutral
    // question is never a closer (a do-less point's call is not hinted at); an own session's never carries it.
    if (!own && step.point.done === true && !wholeAck && (input.kind === 'reading' || (input.kind === 'reply' && input.supplies))) {
      said = withHabitLine(said, card.name);
    }
  } else if (step.say === 'tell' && spec.ask && input.kind === 'reading' && read) {
    // The reply to the neutral question on a point pressed in full: what it added, acknowledged as a reply to a further
    // question is; then, in the device's words, whether it weighed holding back, and the reason it was worth pressing in full.
    // Only a tick whose words are in the reply is the reply's; one carried from an earlier point counts and is not acknowledged.
    const added = read.found.findIndex((f, i) => isHere(f) && f!.answer === answers.length - 1 && (before.found[i] ?? null) === null);
    const lines: Turn[] = [];
    if (added > 0) {
      const addedQuote = read.found[added]!.text;
      const repliedTo: Point = { ...spec, press: { notice: added, question: WORTH_PRESSING, tell: WORTH_PRESSING } };
      const ack = (feedback?: string) => acknowledgePrompt(card, addedQuote, text, repliedTo, undefined, undefined, feedback);
      const body = withoutPraiseOpener(splitAcknowledgement(await streamedAcknowledgement(p, ack, sessionLearnerText(state, s, [text]), onText, signal)).said).text.trim();
      const stop = /[.!?]$/.test(addedQuote) ? '' : '.';
      const said = body !== '' ? body : addedQuote.length <= MODEL_QUOTE_SHOWN_CHARS ? `You have it: "${addedQuote}"${stop}` : 'You have it.';
      // This step closes a point that was credited before the neutral question (the key tick is held): the acknowledgement that
      // closes it carries the name, which waited for the close. Where the reply adds nothing there is no acknowledgement to carry it.
      lines.push(mentorTurn('acknowledge', own ? said : withHabitLine(said, card.name)));
    }
    lines.push(mentorTurn('tell', closingFull(spec, read.holdsBack != null)));
    const next: PointState = { ...step.point, pending: false, turns: [...point.turns, { role: 'learner', text }, ...lines], read, device };
    return { state: withCounting(withPoint(state, next, now, marks), s) };
  } else if (step.fact || step.again) {
    said = '';
  } else {
    said = sayText(step.say, spec, card, point.help, own);
    // After a typed answer that misses, the model words the card's line to what the learner wrote.
    // The reveal is never worded, and neither is any line on a point where less is the call.
    if (FOLLOW_UP.worded && !spec.depth && input.kind === 'reading' && read && (step.say === 'nudge' || step.say === 'smaller')) {
      const ask = {
        s, card, point: spec, say: step.say, line: said, gap: input.reading.gap, answer: text, recent, level: state.level,
        ...(own ? { rules: OWN_RULES } : {}),
        ...(point.factAsked ? { factAsked: true as const } : {}),
      };
      // The follow-up said now is the question of fact, whoever's words it ends up in: the next asks whether it matters.
      if (pairOf(ask) === 'fact') step.point = { ...step.point, factAsked: true };
      const w = await wordFollowUp(p, ask, read.found.map((f) => f !== null), signal, vocabulary, sessionLearnerText(state, s, [text]));
      // Cancelled: the point stays as it was, and the learner's words go back in the box.
      if (signal?.aborted) return { state: unchanged, failure: 'cancelled' };
      said = w.text;
      worded = w.worded;
    }
    // The key is found only at an earlier point (M3): the device's lead, which asks for a question after it (R-T20-3, R6). The follow-up
    // said here, where a model worded it; else (wording off, failed or refused, or the learner's own scenario) the point's question, as
    // before finding 2. Never the card's own line: nearly all of them are statements, not questions.
    if (step.carried !== undefined && !worded) {
      said = CARRIED_ASK(pointOrdinal(step.carried), spec.question);
      // The point's own question is not the question of fact: the mark is what it was before this step, so a question of fact that was
      // not put now does not make the next follow-up "does it matter" (re-review N3), and one put earlier keeps its mark (N6).
      const { factAsked: _not, ...rest } = step.point;
      step.point = point.factAsked ? { ...rest, factAsked: true } : rest;
    } else if (step.carried !== undefined) said = CARRIED_ASK(pointOrdinal(step.carried), said);
  }
  const turns: Turn[] = [...point.turns, { role: 'learner', text }];
  // The deciding fact, where this step is its follow-up, then the facts handed over free with the step.
  const decided = step.fact && deciding ? [deciding] : [];
  const handed = [...decided, ...freeHanded(step, spec, free)];
  if (step.say === 'press') {
    // The credit, then the question, which is the scenario's own words (or the neutral question) and never the model's.
    turns.push(mentorTurn('acknowledge', said), ...factTurn(handed), mentorTurn('press', step.neutral ? WORTH_PRESSING : spec.press!.question));
  } else if (step.fact || step.again) {
    // The facts, then the point's question again: the deciding fact's follow-up, or the key's free re-ask with the free facts beside it.
    turns.push(...factTurns(handed, spec));
  } else if (said !== '') {
    turns.push(...factTurn(handed), mentorTurn(step.say, said, worded));
  }
  const next: PointState = { ...withGave(step.point, said === '' && !step.fact && !step.again && step.say !== 'press' ? [] : handed), pending: false, turns };
  if (read) next.read = read;
  next.device = device;
  // The read's uncounted notices as they stand once the step's facts are handed over: a notice whose fact was just given counts now.
  return { state: withCounting(withPoint(state, next, now, marks), s) };
}

function applyInput(state: SessionState, content: Content, input: Input, now: number): SessionState {
  const point = active(state);
  if (!point || point.pending) return state;
  const s = content.scenario(state.scenarioId);
  const spec = s.points[state.current];
  const card = content.habit(spec.habit);
  // "I'm not sure" is a learner turn and is read on the device as one; a help button is not a turn.
  const turnRead = input.kind === 'unsure' ? [unsureRead(card)] : [];
  const drifting = drift([...sessionDeviceReads(state), ...turnRead], [...(point.device ?? []), ...turnRead]);
  const { step, driftChose } = steppedWithDrift(point, input, spec.press?.notice, ladderFor(spec, card, drifting), wayOf(state, s, spec, point));
  // Only a reading can acknowledge or press, and those go through submitAnswer.
  if (!step || step.say === 'acknowledge' || step.say === 'press') return state;
  const turns: Turn[] = [...point.turns];
  const device = turnRead.length > 0 ? [...(point.device ?? []), ...turnRead] : point.device;
  if (input.kind === 'unsure') turns.push({ role: 'learner', text: UNSURE_TEXT });
  // "I'm not sure" and the help buttons say the card's own line (or the device's): no call.
  // The deciding fact where this step is its follow-up, then the facts handed over free with the step (ruling R-T20-2).
  const deciding = step.fact ? decidingDue(state, s, state.current) : null;
  let handed: Fact[] = [...(deciding ? [deciding] : []), ...freeHanded(step, spec, freeDue(state, s, state.current))];
  if (step.fact || step.again) turns.push(...factTurns(handed, spec));
  else {
    const said = sayText(step.say, spec, card, point.help, isOwn(s));
    if (said !== '') turns.push(...factTurn(handed), mentorTurn(step.say, said));
    else handed = [];
  }
  return withCounting(withPoint(state, { ...withGave(step.point, handed), turns, ...(device ? { device } : {}) }, now, pauseMark(state, driftChose)), s);
}

export function pressUnsure(state: SessionState, content: Content, now: number): SessionState {
  return applyInput(state, content, { kind: 'unsure' }, now);
}

export function pressHelp(state: SessionState, content: Content, help: Help | 'show', now: number): SessionState {
  return applyInput(state, content, { kind: 'help', help }, now);
}

/**
 * Whether a follow-up said after "I'm not sure" or a help button is worded on the deal (paid run 3, finding 3): on a written
 * scenario, on a point in full, while follow-ups are worded. The card's lines are general (a criterion's smaller step reads the same in
 * every deal), and a written scenario's point was never checked against them. A reviewed scenario's points were; an own scenario's
 * follow-ups are worded only after a typed answer, under its own check; a point where less is the call says the device's lines.
 */
export const wordsHelp = (s: Pick<Scenario, 'source'>, spec: Pick<Point, 'depth'>): boolean => FOLLOW_UP.worded && s.source === 'generated' && spec.depth === undefined;

/**
 * "I'm not sure" or a help button, as `pressUnsure` and `pressHelp` take them, and then, where `wordsHelp` holds and the step said a
 * follow-up (a nudge or a smaller step), that line worded on this deal by the worded follow-up (`wordFollowUp`, one `follow_up` call):
 * the card's line is its substance, "I'm not sure" (or, for a button, the learner's last answer on the point) the answer it is fitted to;
 * a button pressed before any answer makes no call.
 * The card's line stays only where the wording failed or was refused, and its turn then carries no `worded` mark, as after a typed
 * answer. The facts handed over with the step stay as `applyInput` gave them. Cancelled: the state as it was, nothing said.
 */
export async function pressWorded(
  state: SessionState,
  content: Content,
  which: 'unsure' | Help | 'show',
  p: Provider,
  now: number,
  signal?: AbortSignal,
): Promise<{ state: SessionState; failure?: FailReason }> {
  const point = active(state);
  const next = applyInput(state, content, which === 'unsure' ? { kind: 'unsure' } : { kind: 'help', help: which }, now);
  if (!point || next === state) return { state: next };
  const s = content.scenario(state.scenarioId);
  const spec = s.points[state.current];
  const after = next.points[state.current];
  const said = after.turns.at(-1);
  if (!wordsHelp(s, spec) || after.turns.length === point.turns.length || said?.role !== 'mentor' || (said.kind !== 'nudge' && said.kind !== 'smaller')) return { state: next };
  // A button pressed before any answer has nothing of the learner's to fit a line to: the card's line, with no call (review M6).
  const last = answersOn(point).at(-1);
  if (which !== 'unsure' && last === undefined) return { state: next };
  const ask = {
    s, card: content.habit(spec.habit), point: spec, say: said.kind, line: said.text, gap: 'none' as const,
    answer: which === 'unsure' ? UNSURE_TEXT : last!,
    recent: point.turns.slice(-RECENT_TURNS).map((t) => `${t.role}: ${t.text}`),
    level: state.level,
  };
  const w = await wordFollowUp(p, ask, spec.notices.map((_, i) => (point.read?.found[i] ?? null) !== null), signal, undefined, sessionLearnerText(state, s));
  if (signal?.aborted) return { state, failure: 'cancelled' };
  if (!w.worded) return { state: next };
  return { state: withPoint(next, { ...after, turns: [...after.turns.slice(0, -1), mentorTurn(said.kind, w.text, true)] }, now) };
}

/** Moves on once the current point is done; after the last point the stage becomes advise. */
export function nextPoint(state: SessionState, content: Content, now: number): SessionState {
  if (state.stage !== 'analyse' || !state.points[state.current]?.done) return state;
  // Into Advise, the colleague gives the facts the good points rely on that the learner has not got (Task 20; copy batch 2, B4), free.
  if (state.current + 1 >= state.points.length) return giveBeforeAdvise({ ...state, stage: 'advise', updatedAt: now }, content.scenario(state.scenarioId));
  return openPoint({ ...state, current: state.current + 1, updatedAt: now }, content, now);
}

/**
 * "Move on" after the mentor could not assess an answer: closes the current point with no
 * outcome and no mentor turn (never a reveal, never 'shown'), then moves on as nextPoint does.
 * A point already credited and waiting on its press, or on the neutral question, keeps that credit:
 * after the whole habit where less is the call, as whole-only.
 */
export function skipPoint(state: SessionState, content: Content, now: number): SessionState {
  const point = active(state);
  if (!point || point.pending) return state;
  const credited = point.pressed === true || point.asked === true || point.wholeAsked === true;
  const closed: PointState = { ...point, done: true, outcome: credited ? creditOutcome(point) : null, ...(point.wholeAsked ? { wholeOnly: true as const } : {}) };
  // Closed on the whole habit: the reveal is stored, as any other close on the whole habit stores it, so it can be read afterwards.
  if (point.wholeAsked) {
    const spec = content.scenario(state.scenarioId).points[state.current];
    closed.turns = [...point.turns, mentorTurn('tell', lessReveal(spec))];
  }
  // Closed with no read: the notices the learner could not be held to are kept on the point, so their labels are not shown (review M2).
  if (!point.read) {
    const left = uncountedNotices(state, content.scenario(state.scenarioId), state.current);
    if (left.length > 0) closed.uncounted = left;
  }
  return nextPoint(withPoint(state, closed, now), content, now);
}
