import { z } from 'zod';
import type { Fact, Level, Rung, Scenario, Suggestion } from '@/content/schema';
import { matchFactPrompt } from '@/engine/prompts';
import type { FailReason, Provider, Purpose } from '@/provider/types';
import { structuredWithRetry } from '@/provider/retry';
import type { QuoteSpan } from '@/engine/quote';
import type { MapMove } from '@/engine/progress';
import type { Target } from '@/engine/picker';
import type { SituationDraft } from '@/engine/generate';
import type { OwnAudience } from '@/engine/own/read';
import type { DeviceRead } from '@/engine/device-read';
import { givenFacts } from '@/engine/route-table';

export type Outcome = 'unaided' | 'with_help' | 'shown';
/** A follow-up said on a point: the nudge, or the next of the criterion's smaller steps. */
export type Help = 'nudge' | 'smaller';

export interface Turn {
  role: 'mentor' | 'learner' | 'colleague';
  text: string;
  kind?: 'question' | 'nudge' | 'smaller' | 'reveal' | 'acknowledge' | 'note' | 'press' | 'tell';
  /** A follow-up the model worded. Absent on the card's own line. */
  worded?: true;
}

/** The mentor's read of a point: what the app could back in the learner's own words, and where the model placed it. */
export interface PointRead {
  /** One per notice; once set, never unset. */
  found: (QuoteSpan | null)[];
  /** The model's, from the reading that credited the key notice; before caps. */
  placement: Rung | null;
  /**
   * The model's one sentence on why the answer sits where it does, from the acknowledgement that
   * credited the habit. Null when it was not asked for, not given, or the call failed.
   */
  reason: string | null;
  /** Ticks the model claimed whose words were never found, over all readings. */
  dropped: number;
  /**
   * On a point where less is the call: the learner's words, typed on this point, that do the whole habit there. Null:
   * read for and not found. Absent: not such a point, or stored before it existed. Once set, never unset.
   */
  whole?: QuoteSpan | null;
  /**
   * On a point whose statement still keeps something to do: the learner's words, typed on this point, that say they would do
   * none of it and let the matter go entirely. Null: read for and not found. Absent: not such a point, or stored before it
   * existed (read as null at the next answer). Once set, never unset. It credits nothing; it only keeps a key tick from being
   * set on the same words.
   */
  nothing?: QuoteSpan | null;
  /**
   * On a point pressed in full that was asked the neutral question: the learner's words, in the reply to it, saying the
   * point is not worth pressing in full here. Absent until that reply is read.
   */
  holdsBack?: QuoteSpan | null;
  /**
   * The notices other than the key, by index, not counted against the learner (`uncountedNotices`) as the point stood after its last
   * step: neither in the count nor read for. Kept on the read so a closed point stays as it closed; a fact given at a later point does
   * not reopen it. Absent when every notice counts, and on every read stored before it existed.
   */
  uncounted?: number[];
}

export interface PointState {
  followUps: 0 | 1 | 2;
  help: Help[];
  outcome: Outcome | null;
  done: boolean;
  pending: boolean;
  turns: Turn[];
  /**
   * Set once the point has been credited and the mentor has asked its press. Absent means not
   * pressed, so sessions stored before presses existed load as they are.
   */
  pressed?: true;
  /**
   * Set when the point's last follow-up was the question that brings out the fact after a misconception: the next one
   * asks whether it matters here. Cleared once that is said, or when a help button or "I'm not sure" is. Absent on
   * every point stored before it existed.
   */
  factAsked?: true;
  /**
   * Set once the device has said the carried ask on this point (CARRIED_ASK: the key was found only at an earlier
   * point). Never cleared. Absent on every point stored before it existed.
   */
  carriedAsked?: true;
  /**
   * A point where less was the call, closed credited on the whole habit done there and not on the call (placed Competent
   * at most). Absent on every other point, and on every point stored before it existed.
   */
  wholeOnly?: true;
  /** A point where less is the call: the whole habit was found, and the mentor has asked the neutral question. Never cleared. */
  wholeAsked?: true;
  /** A point pressed in full: credited, and the mentor has asked the neutral question. Not `pressed`: it costs nothing. Never cleared. */
  asked?: true;
  /** A point where less is the call: the colleague has given the fact its statement turns on, so it is not given twice. Never cleared. */
  factGiven?: true;
  /**
   * The help the learner asked for (a help button, or "I'm not sure" as a nudge) that the device answered only by handing over the
   * facts the key rests on and asking the question again (R-T20-3). It said no line of the ladder, so it is not in `help` and uses no
   * follow-up; but it counts as help (the design session's ruling on hands-on finding (e), PRD §6.5): the outcome, the cap and progress
   * read it with `help` (`helpCounted`). Each is recorded as the help given, a nudge, whichever button was pressed (review 2, M-6).
   * The mentor's own re-ask after a miss is not here: that stays free. Absent when none was asked,
   * and on every point stored before it existed.
   */
  handedHelp?: Help[];
  /**
   * The ids of every fact the colleague handed over on this point, in the order given: the deciding fact (with `factGiven`) and the facts
   * the point relies on, handed over free (Task 20, ruling R-T20-2). Absent until one is, and on a point stored before it existed, whose
   * `factGiven` names its statement's fact (`depth.fact`) alone.
   */
  gave?: string[];
  /** Absent: not yet read, or stored before the read existed. */
  read?: PointRead;
  /**
   * On a point closed with no read (moved on after an answer could not be assessed): the notices, by index, the key among them, that the
   * learner could not be held to when it closed (`uncountedNotices`; review M2), so the closed read does not show their labels. Absent on
   * every other point (a point with a read keeps them on the read), and on every point stored before it existed.
   */
  uncounted?: number[];
  /**
   * The on-device reading of each learner turn on the point, in order, kept beside the model's read. It awards nothing.
   * Absent on a point with no learner turn yet, and on every point stored before it existed.
   */
  device?: DeviceRead[];
  /**
   * The follow-ups drift chose, by their index in `help`: each is a smaller question said where, without drift, the nudge
   * would have been. For the map such a follow-up counts as that nudge (ruling R-M2-1), so drift never changes whether a
   * point counts as practised. Absent when drift chose none, and on every point stored before it existed.
   */
  drifted?: number[];
}

export interface Asked {
  question: string;
  fact: string | null;
  reply: string;
  /**
   * In an own session: the learner marked this question as one they would need to find out (its reply is then empty).
   * Absent on every other question, and on every seed or written session.
   */
  findOut?: true;
  /**
   * The one question the learner may ask the colleague after Frame, in Analyze or Advise (askLate). It does not count
   * toward Frame's cap. Absent on every Frame question, and on every session stored before it existed.
   */
  late?: true;
}

export interface SessionState {
  id: string;
  scenarioId: string;
  level: Level;
  stage: 'frame' | 'analyse' | 'advise' | 'reflect' | 'done';
  asked: Asked[];
  points: PointState[];
  current: number;
  touched: string[];
  /**
   * Habit ids the reader named in "touched" that are not habits of the scenario, dropped from the reading (not refused), each with
   * the point it was named at. Never shown to the learner; a run report counts them. Absent: none yet, or stored before this was kept.
   */
  droppedTouched?: { point: number; id: string }[];
  draft: string | null;
  notes: string[];
  /**
   * The reply the last note was given on, set only when a note comes back (`draft` is kept after a failed call too). Revise is
   * unavailable while the reply, trimmed, is this one (hands-on finding (g); review I1). Absent: no note yet, or stored before it
   * was kept, when `draft` stands in.
   */
  notedDraft?: string;
  revised: boolean;
  variantReply: string | null;
  variantNote: string | null;
  /** The mentor's narrative at Reflect. Absent: not asked yet. Null: asked, nothing to show. */
  narrative?: string | null;
  /**
   * What the session moved on the habit map, written once, when it finishes. Absent: not finished
   * yet, or finished before the map was kept.
   */
  map?: MapMove[];
  /**
   * Why each habit was chosen: the picker's targets, kept as they were when the session began. Absent on
   * sessions stored before M2 and on sessions started without a plan.
   */
  plan?: Target[];
  /**
   * Set once, by the session screen, when this session's content resolved to "missing" or to a failure that trying
   * again cannot fix (its cards arrived and failed their checks). Only Home reads it: it does not offer the session
   * as "Pick up where you left off". Absent on every other session, and on sessions stored before it existed.
   */
  cannotOpen?: true;
  /**
   * In an own session: who the learner is writing to in Advise. Absent until the first draft is sent or the learner
   * chooses (the reading's guess is then shown selected); the learner's choice from then on (ruling T26-b).
   */
  audience?: OwnAudience;
  /**
   * The index of the point on which drift on the device reading first chose a follow-up (the smaller question in place of
   * the nudge). Set once and never changed: a pause is offered once a session. Analyze shows PAUSE_LINE only while that point
   * is the current one, so the line goes when the learner moves on and does not come back on a later point (ruling R-M2-1).
   * Absent on every other session, and on sessions stored before it existed.
   */
  pauseOffered?: number;
  /**
   * The model calls made for this session, by purpose: every call counted once, re-asks, shortening calls and calls that failed
   * included, and on a written scenario the calls that wrote it (engine/calls.ts `counted`, added by useSession when it saves).
   * Absent until a call is made, and on every session stored before it existed.
   */
  calls?: Partial<Record<Purpose, number>>;
  /**
   * The ids of the facts the good points rely on that the colleague gave before Advise (`giveBeforeAdvise`, set as the session moves
   * into Advise; copy batch 2, B4). Free, as every fact but the deciding one is (ruling R-T20-2). Absent when none was given, and on every
   * session stored before it existed.
   */
  adviseGiven?: string[];
  /**
   * The id of the triage whose issue this session goes into depth on, set once, when the depth session starts (DepthStart; ruling R39).
   * A depth session carries its triage's document text, so the depth gates hold a marked session back whether or not its triage can be
   * read. Absent on every other session, and on depth sessions stored before it existed (found then through the triage's issues).
   */
  triageId?: string;
  startedAt: number;
  updatedAt: number;
}

export const FRAME_CAP: Record<Level, number> = { guided: 3, supported: 4, independent: 5 };

// The facts the colleague gave unasked live in the route table's leaf (engine/route-table.ts), which imports no provider code; they
// are re-exported here, where the rest of the app has always found them.
export { givenFacts, type GivenFact } from '@/engine/route-table';

/** The ids of the facts the learner has: asked for (in Frame or after it), or given by the colleague at a point or before Advise. */
export const knownFacts =(state: Pick<SessionState, 'points' | 'asked' | 'adviseGiven'>, s: Pick<Scenario, 'points' | 'facts'>): Set<string | null> =>
  new Set<string | null>([...state.asked.map((a) => a.fact), ...givenFacts(state, s).map((g) => g.fact.id), ...(state.adviseGiven ?? [])]);

/** Facts by id, in the order given, each once, that the scenario holds and the learner neither asked for nor was given before. */
function unknownFacts(state: Pick<SessionState, 'points' | 'asked' | 'adviseGiven'>, s: Pick<Scenario, 'points' | 'facts'>, ids: readonly string[]): Fact[] {
  const known = knownFacts(state, s);
  const out: Fact[] = [];
  for (const id of ids) {
    const fact = s.facts.find((f) => f.id === id);
    if (fact && !known.has(id) && !out.includes(fact)) out.push(fact);
  }
  return out;
}

type Knows = Pick<SessionState, 'points' | 'asked' | 'adviseGiven'>;

/**
 * The fact a "do less" point's statement turns on (`depth.fact`), when the colleague is still to give it on point `index` (D2): the
 * learner did not ask for it and it was not given before. It is the one fact whose giving counts as the point's first follow-up. Null
 * on every other point, and once the point has given it (`factGiven`).
 */
export function decidingDue(state: Knows, s: Pick<Scenario, 'points' | 'facts'>, index: number): Fact | null {
  const fact = s.points[index]?.depth?.fact;
  if (fact === undefined || state.points[index]?.factGiven === true) return null;
  return unknownFacts(state, s, [fact])[0] ?? null;
}

/**
 * The facts point `index` relies on (`relies`), other than its deciding fact, that the learner did not ask for and was not given before:
 * handed over free (ruling R-T20-2), with whatever the point says first after an answer that does not credit it, and never in place of
 * it. A fact handed over is in `givenFacts` from then on, so it is never handed over twice.
 */
export function freeDue(state: Knows, s: Pick<Scenario, 'points' | 'facts'>, index: number): Fact[] {
  const spec = s.points[index];
  if (spec === undefined) return [];
  // A notice's facts are among its point's (`withRelied`); they are read here too, so a notice never waits on a fact nobody hands over.
  const ids = [...(spec.relies ?? []), ...spec.notices.flatMap((n) => n.relies ?? [])];
  return unknownFacts(state, s, inFactOrder(s, ids.filter((id) => id !== spec.depth?.fact)));
}

/**
 * The notices of point `index`, by index, that the learner cannot yet be held to (paid run 3, finding 1; the controller's ruling): a
 * notice that relies (`relies`) on a fact of the scenario the learner has not got, neither asked for nor given, at this point or before.
 * Such a notice counts neither as missed in the read's count nor in its placement or credit until its fact is given; from then on it
 * counts as any other. The key notice among them is not held against the learner either: a reading that misses it hands its facts over
 * and puts the question again, with no follow-up used (engine/analyse.ts `nextStep`, `keyDue`). Facts are never handed over before the
 * first answer, which would undercut Frame. None on a point where less is the call, whose fact is its deciding fact (D2, R-T20-2), and
 * none for a notice stored without `relies`.
 */
export function uncountedNotices(state: Knows, s: Pick<Scenario, 'points' | 'facts'>, index: number): number[] {
  const spec = s.points[index];
  if (spec === undefined || spec.depth !== undefined) return [];
  const known = knownFacts(state, s);
  const held = new Set(s.facts.map((f) => f.id));
  return spec.notices.flatMap((n, j) => ((n.relies ?? []).some((id) => held.has(id) && !known.has(id)) ? [j] : []));
}

/**
 * Every fact the colleague is still to give on point `index` (Task 20): the deciding fact first (`decidingDue`), then the free ones
 * (`freeDue`). No stage calls it: a stage needs the two apart, since only the deciding fact is a follow-up (R-T20-2). It is kept as the
 * one statement of the whole set and its order, which the tests read beside a stage's turns, so the two halves cannot drift apart unseen.
 */
export function factsDue(state: Knows, s: Pick<Scenario, 'points' | 'facts'>, index: number): Fact[] {
  const deciding = decidingDue(state, s, index);
  return [...(deciding ? [deciding] : []), ...freeDue(state, s, index).filter((f) => f !== deciding)];
}

/** Fact ids in the order the scenario lists its facts. */
const inFactOrder = (s: Pick<Scenario, 'facts'>, ids: readonly string[]): string[] => s.facts.map((f) => f.id).filter((id) => ids.includes(id));

/**
 * The facts the good points rely on (`advise.relies`) that the learner neither asked for nor was given at a point: what the colleague
 * gives before Advise (Task 20; copy batch 2, B4 and B5).
 */
export function adviseFactsDue(state: Pick<SessionState, 'points' | 'asked' | 'adviseGiven'>, s: Pick<Scenario, 'points' | 'facts' | 'advise'>): Fact[] {
  return unknownFacts(state, s, inFactOrder(s, s.advise.relies ?? []));
}

/** The session with the facts `adviseFactsDue` names marked given before Advise, once; unchanged when there is none. `nextPoint` calls it on the move into Advise. */
export function giveBeforeAdvise(state: SessionState, s: Pick<Scenario, 'points' | 'facts' | 'advise'>): SessionState {
  const due = adviseFactsDue(state, s);
  return due.length === 0 ? state : { ...state, adviseGiven: [...(state.adviseGiven ?? []), ...due.map((f) => f.id)] };
}
export const SUGGESTION_COUNT: Record<Level, number> = { guided: 6, supported: 3, independent: 0 };

export const NO_FACT_REPLY = "I don't know. You'd need to ask someone else.";

const MATCH_MAX_TOKENS = 64;
const MATTERS_RANK: Record<Fact['matters'], number> = { most: 0, yes: 1, no: 2 };

/** A point as a session begins it: nothing said, nothing found. */
const freshPoints = (s: Scenario): PointState[] =>
  s.points.map(() => ({ followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [] }));

export function startSession(s: Scenario, level: Level, now: number, id: string, plan?: Target[]): SessionState {
  const state: SessionState = { ...startOnDraft(s, level, now, id), points: freshPoints(s) };
  if (plan) state.plan = plan.map((t) => ({ ...t }));
  return state;
}

/**
 * A session in Frame on a written scenario's situation, before its questions are written: as startSession would
 * begin it, with no point and no plan. It is never stored: only adoptSession makes a session that may be.
 */
export function startOnDraft(d: SituationDraft, level: Level, now: number, id: string): SessionState {
  return {
    id,
    scenarioId: d.id,
    level,
    stage: 'frame',
    asked: [],
    points: [],
    current: 0,
    touched: [],
    draft: null,
    notes: [],
    revised: false,
    variantReply: null,
    variantNote: null,
    startedAt: now,
    updatedAt: now,
  };
}

/**
 * The session begun on a draft, once its scenario is whole: every field as the learner left it in Frame, the points
 * built exactly as startSession builds them for that scenario, and the plan set to a copy of `targets` (the targets
 * that got a question). Throws when the scenario is not the one the draft was for.
 */
export function adoptSession(frame: SessionState, scenario: Scenario, targets: Target[]): SessionState {
  if (frame.scenarioId !== scenario.id) throw new Error(`A session on ${frame.scenarioId} cannot be adopted onto ${scenario.id}.`);
  return { ...frame, points: freshPoints(scenario), plan: targets.map((t) => ({ ...t })) };
}

export function suggestionsFor(s: SituationDraft, level: Level): Suggestion[] {
  const count = SUGGESTION_COUNT[level];
  if (level === 'supported') {
    const rank = (sg: Suggestion) => {
      const fact = s.facts.find((f) => f.id === sg.fact);
      return fact ? MATTERS_RANK[fact.matters] : MATTERS_RANK.no + 1;
    };
    // Array.prototype.sort is stable, so ties keep the scenario's order.
    return [...s.suggestions].sort((a, b) => rank(a) - rank(b)).slice(0, count);
  }
  return s.suggestions.slice(0, count);
}

/** The questions asked in Frame: every entry but the later one, which Frame's cap does not count. */
const frameAsked = (state: SessionState): Asked[] => state.asked.filter((a) => a.late !== true);

export function canAsk(state: SessionState): boolean {
  return state.stage === 'frame' && frameAsked(state).length < FRAME_CAP[state.level];
}

/** Whether the learner may still ask the colleague one more question: in Analyze or Advise, once a session. */
export function canAskLate(state: SessionState): boolean {
  return (state.stage === 'analyse' || state.stage === 'advise') && !state.asked.some((a) => a.late === true);
}

const alreadyAsked = (state: SessionState, factId: string): boolean => state.asked.some((a) => a.fact === factId);

function withAsked(state: SessionState, entry: Asked, now: number): SessionState {
  return { ...state, asked: [...state.asked, entry], updatedAt: now };
}

export function askSuggestion(state: SessionState, s: SituationDraft, suggestionId: string, now: number): SessionState {
  if (!canAsk(state)) return state;
  const sg = s.suggestions.find((x) => x.id === suggestionId);
  if (!sg) return state;
  const fact = s.facts.find((f) => f.id === sg.fact);
  if (!fact) return state;
  if (alreadyAsked(state, fact.id)) return state;
  return withAsked(state, { question: sg.text, fact: fact.id, reply: fact.text }, now);
}

export async function askOwnQuestion(
  state: SessionState,
  s: SituationDraft,
  question: string,
  p: Provider,
  now: number,
  signal?: AbortSignal,
): Promise<{ state: SessionState; failure?: FailReason; repeat?: true }> {
  const q = question.trim();
  if (q === '' || !canAsk(state)) return { state };
  return matchAndAsk(state, s, q, p, now, signal, {});
}

/**
 * The learner's one question to the colleague after Frame, in Analyze or Advise: matched to a fact exactly as
 * askOwnQuestion matches (same prompt, same schema, no default on failure), and kept with `late` set. The reply is the
 * fact's text or NO_FACT_REPLY, never the model's text. A failure, or a fact already asked about, adds nothing, so the
 * learner may try again. Never on the learner's own scenario, where there is no colleague.
 */
export async function askLate(
  state: SessionState,
  s: Scenario,
  question: string,
  p: Provider,
  now: number,
  signal?: AbortSignal,
): Promise<{ state: SessionState; failure?: FailReason; repeat?: true }> {
  const q = question.trim();
  if (q === '' || s.source === 'own' || !canAskLate(state)) return { state };
  return matchAndAsk(state, s, q, p, now, signal, { late: true });
}

async function matchAndAsk(
  state: SessionState,
  s: SituationDraft,
  q: string,
  p: Provider,
  now: number,
  signal: AbortSignal | undefined,
  mark: Pick<Asked, 'late'>,
): Promise<{ state: SessionState; failure?: FailReason; repeat?: true }> {
  const ids = new Set(s.facts.map((f) => f.id));
  const schema = z.object({ fact: z.string().nullable().refine((v) => v === null || ids.has(v), 'not a fact of this scenario') });
  const { system, user } = matchFactPrompt(s, q);
  const r = await structuredWithRetry(p, { purpose: 'match_fact', system, user, schema, maxTokens: MATCH_MAX_TOKENS, signal });
  if (!r.ok) return { state, failure: r.reason };

  const factId = r.value.fact;
  if (factId === null) return { state: withAsked(state, { question: q, fact: null, reply: NO_FACT_REPLY, ...mark }, now) };
  // Already answered above: nothing new to add, no question used, and the learner is told so.
  if (alreadyAsked(state, factId)) return { state, repeat: true };
  const fact = s.facts.find((f) => f.id === factId)!;
  return { state: withAsked(state, { question: q, fact: factId, reply: fact.text, ...mark }, now) };
}

/**
 * Frame in an own session, where there is no colleague to ask: the learner's question is kept with what they know of
 * the answer, or, with `known` null ("I'd need to find out"), marked to find out. No call is made. The level's Frame
 * cap holds; an empty question, or an empty `known` that is not null, changes nothing.
 */
export function askOwn(state: SessionState, question: string, known: string | null, now: number): SessionState {
  const q = question.trim();
  if (q === '' || !canAsk(state)) return state;
  if (known === null) return withAsked(state, { question: q, fact: null, reply: '', findOut: true }, now);
  const k = known.trim();
  if (k === '') return state;
  return withAsked(state, { question: q, fact: null, reply: k }, now);
}

export function toAnalyse(state: SessionState, now: number): SessionState {
  if (state.stage !== 'frame') return state;
  return { ...state, stage: 'analyse', updatedAt: now };
}
