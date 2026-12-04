import { ORCHESTRATION } from '@/config/thresholds';
import type { Context, Flip } from '@/content/context-poles';
import { kindOf, MOVES, outranks, usable } from '@/content/depth';
import type { DepthEntry, PointKind } from '@/content/depth';
import { contradictsFull, holds, turned, turnedFor } from '@/engine/context';
import type { Level } from '@/content/schema';
import { practised } from '@/engine/progress';
import type { HabitRecord } from '@/engine/progress';

/**
 * When a session has its one point where less is the call, and on which statement: from the learner's history, the level's
 * rate and the depth index alone. No model call; every draw is one call of the caller's `rng`, made whatever it returns.
 */

/** The habit has been practiced in full (evidence with no depth) at least ORCHESTRATION.fullFirst times: it may be a "do less" point. */
export function fullPracticed(r: HabitRecord | undefined): boolean {
  return (r?.evidence ?? []).filter((e) => e.depth === undefined && practised(e)).length >= ORCHESTRATION.fullFirst;
}

/**
 * The learner has met a point where less was the call, on any habit: one that closed, however it ended (credited, shown the
 * reveal, or moved past after the mentor could not assess). Evidence is written when a session finishes, when every one of its
 * points has closed, so evidence of such a point is one that closed.
 */
export function metLess(records: readonly HabitRecord[]): boolean {
  return records.some((r) => r.evidence.some((e) => e.depth !== undefined));
}

/**
 * Whether this session has a "do less" point: always when `force` (the look-alike, until one has been met); always from the
 * session ORCHESTRATION.firstContrastFrom on for a learner who has not met one; else at the level's rate. One rng call, always.
 */
export function lessDue(a: { level: Level; habits: HabitRecord[]; finished: string[]; force: boolean; rng: () => number }): boolean {
  const r = a.rng();
  if (a.force) return true;
  if (!metLess(a.habits) && a.finished.length >= ORCHESTRATION.firstContrastFrom - 1) return true;
  return r < ORCHESTRATION.lessRate[a.level];
}

/**
 * What the learner has met on points where less was the call, by statement id: when last (the latest `at` of evidence carrying
 * the id) and the point's kind. Evidence stored without an id (everything written before the id was) counts as not met.
 */
export type Met = ReadonlyMap<string, { at: number; kind: PointKind; n?: number }>;

/** `n`: how many finished points rest on the statement (every evidence carrying its id); a value built without it counts as one. */
export function metStatements(records: readonly HabitRecord[]): Met {
  const out = new Map<string, { at: number; kind: PointKind; n: number }>();
  for (const r of records) {
    for (const e of r.evidence) {
      if (e.statement === undefined || e.depth === undefined) continue;
      const have = out.get(e.statement);
      out.set(e.statement, { at: have && have.at >= e.at ? have.at : e.at, kind: have && have.at >= e.at ? have.kind : e.depth, n: (have?.n ?? 0) + 1 });
    }
  }
  return out;
}

/** The kinds of a "do less" point, in the one order the draw takes them: lightly, then the kinds of what is done instead. */
export const LESS_KINDS: readonly PointKind[] = ['lightly', ...(Object.keys(MOVES) as Exclude<PointKind, 'lightly'>[])];

/** A statement a point may be made of (`usable`), with the habit it is a statement of. */
export interface Candidate { habit: string; entry: DepthEntry }

/** His (the expert's, or a model's he confirmed) before a model's, keeping the order given within each. */
const hisFirst = <T extends { entry: DepthEntry }>(list: readonly T[]): T[] => [...list.filter((c) => c.entry.call !== 'model'), ...list.filter((c) => c.entry.call === 'model')];

/** The least recently met of `list`, every one of which is met: the earliest latest meeting; ties, the first in the order given. */
function leastRecent<T extends { entry: DepthEntry }>(list: readonly T[], met: Met): T | null {
  let best: T | null = null;
  for (const c of list) if (best === null || met.get(c.entry.id)!.at < met.get(best.entry.id)!.at) best = c;
  return best;
}

/**
 * The statement a "do less" point is made of, chosen before its habit, from `candidates` (every eligible statement, in index
 * order: habit, then statement) and one draw `r` (0 <= r < 1; the picker's one statement draw). A kind is in the draw only while
 * one of its candidates is not met; the kind is drawn evenly among those, `floor(r * kinds)`; within it, his unmet statements, or
 * where he has none unmet a model's unmet ones, and the statement is drawn evenly among them by what is left of the same value,
 * `floor((r * kinds - kind index) * tier size)`. Over r uniform, the kind and, given the kind, the statement are each uniform.
 * Every candidate met: the least recently met, whatever its kind, and r is not used. Null when there is no candidate.
 */
export function chooseLess<T extends Candidate>(candidates: readonly T[], met: Met, r: number): T | null {
  const unmet = candidates.filter((c) => !met.has(c.entry.id));
  const kinds = LESS_KINDS.filter((k) => unmet.some((c) => kindOf(c.entry) === k));
  if (kinds.length === 0) return leastRecent(candidates, met);
  const x = r * kinds.length;
  const k = Math.min(kinds.length - 1, Math.floor(x));
  const ofKind = unmet.filter((c) => kindOf(c.entry) === kinds[k]);
  const his = ofKind.filter((c) => c.entry.call !== 'model');
  const tier = his.length > 0 ? his : ofKind;
  const rest = Math.min(Math.max(x - k, 0), 1);
  return tier[Math.min(tier.length - 1, Math.floor(rest * tier.length))];
}

/**
 * The look-alike's one changed fact: the earlier situation (`base`) with one fact turned, for the habit the earlier scenario's
 * point practiced. No rng call: the same input always gives the same flip.
 *
 * - The earlier point was in full (`'full'`): a statement a point may be made of (`usable`), tagged, of which exactly one tag
 *   differs from `base` and every other holds there, and which no statement of another level that outranks it (`outranks`, as
 *   the context's own rule reads it) would be true of once that fact is turned. That fact turns to the statement's pole, and the
 *   statement is the point's: less is the call there. Among the statements found, by what the learner has `met` (metStatements):
 *   one not yet met, of the kind the learner has met fewest times (points finished, over every habit `met` covers; a kind never
 *   met counts none); among equals, his (the expert's, or a model's he confirmed) before a model's, then index order; every one
 *   met, the least recently met. With nothing met: his before a model's, in index order, as before.
 * - The earlier point was done less (`{ statement }`): one of that statement's tags is turned back, to the pole a statement in
 *   full of the habit names (`turnedFor`, the rule the changed fact of that session was set by; `turned` where none does), and no
 *   statement is chosen: the habit is done in full. The first tag whose turned context does not contradict a habit pressed in
 *   full by the context solver's rule (`contradictsFull`: a statement of his, lightly or not at all, true there; a model's never
 *   counts, as it never counts against a first context); where the pole a statement names would, the pole `turned` gives is
 *   tried for the same tag before the next. The first tag is the changed fact of that session, a later one is taken only when
 *   the first fails. None when no tag does, when the index no
 *   longer holds the statement, when it has no tag, or when the earlier situation did not make its tags true. `met` plays no part.
 *
 * Null when there is none.
 */
export function flipOf(entries: readonly DepthEntry[], base: Context, was: 'full' | { statement: string }, met: Met = new Map()): { entry: DepthEntry | null; flip: Flip } | null {
  if (was !== 'full') {
    // The habit is pressed in full in the turned context, so the context must not contradict that, by the context solver's own
    // rule (`contradictsFull`: no statement of his doing less is true there): the first of the statement's tags that passes.
    const tags = entries.find((e) => e.id === was.statement)?.tags ?? [];
    for (const tag of tags) {
      if (base[tag.dimension] !== tag.pole) return null;
      // The pole a statement in full of the habit names (turnedFor); where that context would contradict a habit pressed in full,
      // the pole `turned` gives is tried for the same tag before the next.
      const named = turnedFor(entries, base, tag) as string;
      const middle = (turned as (d: string, p: string) => string)(tag.dimension, tag.pole);
      for (const to of named === middle ? [named] : [named, middle]) {
        if (contradictsFull(entries, { ...base, [tag.dimension]: to } as Context)) continue;
        return { entry: null, flip: { dimension: tag.dimension, from: tag.pole, to } as Flip };
      }
    }
    return null;
  }
  const found: { entry: DepthEntry; flip: Flip }[] = [];
  for (const e of usable(entries)) {
    const differs = e.tags.filter((t) => base[t.dimension] !== t.pole);
    if (differs.length !== 1) continue;
    const t = differs[0];
    const after = { ...base, [t.dimension]: t.pole } as Context;
    if (entries.some((o) => o.id !== e.id && o.level !== e.level && outranks(o, e) && holds(o.tags, after))) continue;
    found.push({ entry: e, flip: { dimension: t.dimension, from: base[t.dimension], to: t.pole } as Flip });
  }
  // The order, with no draw: among the statements not met, the kind the learner has met fewest times (a kind never met is zero),
  // then his before a model's, then index order; every candidate met, the least recently met. A kind's count is the points the
  // learner has finished on a statement of that kind, over every habit `met` covers (the statement's kind is the one its
  // evidence recorded, so a statement no longer in the index still counts for its kind).
  const times = new Map<PointKind, number>();
  for (const m of met.values()) times.set(m.kind, (times.get(m.kind) ?? 0) + (m.n ?? 1));
  const timesOf = (f: { entry: DepthEntry }) => times.get(kindOf(f.entry)!) ?? 0;
  const unmet = hisFirst(found.filter((f) => !met.has(f.entry.id)));
  let best: (typeof found)[number] | null = null;
  for (const f of unmet) if (best === null || timesOf(f) < timesOf(best)) best = f;
  return best ?? leastRecent(found, met);
}
