import type { PointKind } from '@/content/depth';
import type { Scenario } from '@/content/schema';
import { answersOn, isAnswer, isHere } from '@/engine/quote';
import type { Help, Outcome, PointState, SessionState } from '@/engine/session';

/**
 * The help a point counts: the ladder's lines said (`help`), then the help asked for that only handed over facts (`handedHelp`). After
 * `help`, so `drifted`'s indices into `help` still hold. What the outcome, the cap and progress read; the ladder reads `help` alone.
 * Here, not in session.ts: the finished views reach progress, and must reach no code that starts a session.
 */
export const helpCounted = (p: Pick<PointState, 'help' | 'handedHelp'>): Help[] => [...(p.help ?? []), ...(p.handedHelp ?? [])];

export type HabitState = 'met' | 'practised' | 'repeated' | 'taught_back';
export interface Evidence {
  sessionId: string;
  scenarioId: string;
  at: number;
  outcome: Outcome | null;
  help: Help[];
  quote: string;
  /** A point where less was the call: its kind. Absent on a point done in full, and on all evidence stored before it existed. */
  depth?: PointKind;
  /**
   * On such a point: the app's id of the statement it was made of, and nothing else of the statement (no words, no fact of the
   * situation), so the picker can tell which statements the learner has met. Absent on a point done in full, and on all evidence
   * stored before it existed, which counts as not met.
   */
  statement?: string;
  /** On such a point: the call's key notice was found in the learner's words on it. Absent otherwise. */
  call?: true;
  /** The point's follow-ups that drift chose, by index in `help` (PointState.drifted). Absent when none, and on evidence stored before it existed. */
  drifted?: number[];
  /** Where the evidence came from: a draft triage's call. Absent on a session's evidence, and on all evidence stored before it existed. */
  source?: 'triage';
}
/** One part of the mentor's reading of a teach-back: whether the explanation did it, and the learner's own words that show it. */
export interface Shown {
  shown: boolean;
  quote: string;
}
export interface TeachRead {
  when: Shown;
  whenNot: Shown;
  answered: Shown;
}
export interface TeachBack {
  id: string;
  at: number;
  explanation: string;
  caseText: string;
  question: string;
  answer: string;
  read: TeachRead;
  note: string;
  taught: boolean;
  /** A quote was refused for repeating the card's own words (Q4). */
  cardWords?: true;
}
export interface HabitRecord {
  habit: string;
  state: HabitState;
  evidence: Evidence[];
  teachBacks?: TeachBack[];
  /**
   * Set by a triage's pruning (Task 21's second wave) on a record it left with no evidence: the record is kept (updated, not deleted;
   * the store cannot drop one), and the store reads a record so marked, while it holds no evidence, as no record, so the habit is
   * not met again. Evidence added later makes it read as before.
   */
  emptied?: true;
}

const QUOTE_MAX = 200;
const RANK: Record<HabitState, number> = { met: 0, practised: 1, repeated: 2, taught_back: 3 };

/**
 * The learner's words that stand as evidence for the point: their last answer, or, once the
 * mentor has pressed, the answer that earned the credit. A reply to the press is about one more
 * idea, not the habit. On a point where less was the call and the call came after the neutral
 * question, the answer that made the call (not the earlier one that did the whole habit).
 */
function lastAnswer(point: PointState, spec: Scenario['points'][number]): string {
  const key = point.read?.found[0];
  const made = spec.depth !== undefined && point.wholeAsked === true && isHere(key) ? answersOn(point)[key!.answer] : undefined;
  const press = point.turns.findIndex((t) => t.kind === 'press');
  const turns = press < 0 ? point.turns : point.turns.slice(0, press);
  const t = [...turns].reverse().find(isAnswer);
  const text = made ?? (t ? t.text : '');
  return text.length > QUOTE_MAX ? `${text.slice(0, QUOTE_MAX - 1).trimEnd()}…` : text;
}

/**
 * How deep the point was, for its evidence: on a point where less was the call, its kind, its statement's id (the id only), and
 * whether the call was found on it.
 */
function depthOf(point: PointState, spec: Scenario['points'][number]): Pick<Evidence, 'depth' | 'statement' | 'call'> {
  if (spec.depth === undefined) return {};
  return { depth: spec.depth.level, statement: spec.depth.statement, ...(isHere(point.read?.found[0]) ? { call: true as const } : {}) };
}

/**
 * Unaided, or helped by one nudge and nothing smaller. Home and Reflect both use this rule. A smaller question that drift chose
 * counts as the nudge it was said in place of (ruling R-M2-1): the on-device reading never changes what a point counts as.
 */
export const practised = (e: Pick<Evidence, 'outcome' | 'help' | 'drifted'>): boolean => {
  if (e.outcome === 'unaided') return true;
  const help = e.help.map((h, i) => (e.drifted?.includes(i) ? 'nudge' : h));
  return e.outcome === 'with_help' && help.length === 1 && help[0] === 'nudge';
};

/** The point's drifted follow-ups, for its evidence; nothing when drift chose none. */
const driftedOf = (point: PointState): Pick<Evidence, 'drifted'> => (point.drifted?.length ? { drifted: [...point.drifted] } : {});

const OUTCOME_RANK: Record<Outcome, number> = { unaided: 3, with_help: 2, shown: 1 };
const strength = (e: Evidence): number => (practised(e) ? 10 : 0) + (e.outcome ? OUTCOME_RANK[e.outcome] : 0);

export function stateFrom(evidence: Evidence[]): Exclude<HabitState, 'taught_back'> {
  const scenarios = new Set(evidence.filter(practised).map((e) => e.scenarioId));
  if (scenarios.size >= 2) return 'repeated';
  return scenarios.size === 1 ? 'practised' : 'met';
}

/** Folds one session into the habit records. Pure, idempotent on sessionId, and never lowers a state. */
export function applySession(records: HabitRecord[], state: SessionState, s: Scenario): HabitRecord[] {
  if (s.sample) return records.map((r) => ({ ...r, evidence: [...r.evidence] }));

  const mine = new Map<string, Evidence>();
  const consider = (habit: string, e: Evidence) => {
    const have = mine.get(habit);
    if (!have || strength(e) > strength(have)) mine.set(habit, e);
  };
  const base = { sessionId: state.id, scenarioId: state.scenarioId, at: state.updatedAt };

  const pointHabits = new Set(s.points.map((p) => p.habit));
  s.points.forEach((spec, i) => {
    const point = state.points[i];
    if (!point) return;
    if (point.done && point.outcome !== null) {
      consider(spec.habit, { ...base, outcome: point.outcome, help: helpCounted(point), quote: lastAnswer(point, spec), ...depthOf(point, spec), ...driftedOf(point) });
    } else if (point.outcome === null && point.turns.length > 0) {
      // Opened but closed without an outcome: still open, or moved past after could-not-assess.
      consider(spec.habit, { ...base, outcome: null, help: helpCounted(point), quote: lastAnswer(point, spec), ...depthOf(point, spec), ...driftedOf(point) });
    }
  });
  for (const habit of state.touched) {
    if (!pointHabits.has(habit)) consider(habit, { ...base, outcome: null, help: [], quote: '' });
  }

  const out = records.map((r) => ({ ...r, evidence: [...r.evidence] }));
  for (const [habit, e] of mine) {
    const i = out.findIndex((r) => r.habit === habit);
    if (i >= 0 && out[i].evidence.some((x) => x.sessionId === state.id)) continue;
    const evidence = [...(i >= 0 ? out[i].evidence : []), e];
    const prior = i >= 0 ? out[i].state : 'met';
    const derived = stateFrom(evidence);
    const next: HabitRecord = { ...(i >= 0 ? out[i] : {}), habit, state: RANK[derived] >= RANK[prior] ? derived : prior, evidence };
    if (i >= 0) out[i] = next;
    else out.push(next);
  }
  return out;
}

/** Teach-back is offered on a habit that is Repeated or already taught back. */
export const teachBackOffered = (r: HabitRecord | undefined): boolean => r?.state === 'repeated' || r?.state === 'taught_back';

/**
 * Keeps a teach-back on its habit and, when it was credited, makes the habit taught back. Pure. A habit with no record, or below
 * Repeated, is returned unchanged and nothing is kept. An uncredited try is kept and the state stays. Never lowers a state.
 */
export function applyTeachBack(records: HabitRecord[], habit: string, t: TeachBack): HabitRecord[] {
  const i = records.findIndex((r) => r.habit === habit);
  if (i < 0 || !teachBackOffered(records[i])) return records;
  const r = records[i];
  const next: HabitRecord = { ...r, state: t.taught ? 'taught_back' : r.state, teachBacks: [...(r.teachBacks ?? []), t] };
  return records.map((x, j) => (j === i ? next : x));
}

/** One habit's place on the map before this session and after it. `before` is null for a habit new to the map. */
export interface MapMove {
  habit: string;
  before: HabitState | null;
  after: HabitState;
}

/**
 * What this session moves on the map: each habit it gives evidence for, in the chain's order and
 * then the habits touched outside it, with its state before this session and after it. "Before"
 * leaves out this session's evidence even when the records already hold it, so it can be computed
 * before the session is applied or after. The sample earns nothing, so it moves nothing. A habit the caller
 * hides (a sample-only card) has no move, though its record is still written by applySession.
 */
export function mapMoves(records: HabitRecord[], state: SessionState, s: Scenario, hidden: (habit: string) => boolean = () => false): MapMove[] {
  if (s.sample) return [];
  const before: HabitRecord[] = [];
  for (const r of records) {
    const evidence = r.evidence.filter((e) => e.sessionId !== state.id);
    if (evidence.length === r.evidence.length || r.state === 'taught_back') before.push({ ...r, evidence });
    // A state never goes down and evidence is never removed, so the state is what the rest derives (a taught-back habit stays so).
    else if (evidence.length > 0) before.push({ ...r, evidence, state: stateFrom(evidence) });
  }
  const after = applySession(before, state, s);
  const order = [...new Set([...s.points.map((p) => p.habit), ...state.touched])];
  const moves: MapMove[] = [];
  for (const habit of order) {
    if (hidden(habit)) continue;
    const now = after.find((r) => r.habit === habit);
    if (!now || !now.evidence.some((e) => e.sessionId === state.id)) continue;
    moves.push({ habit, before: before.find((r) => r.habit === habit)?.state ?? null, after: now.state });
  }
  return moves;
}
