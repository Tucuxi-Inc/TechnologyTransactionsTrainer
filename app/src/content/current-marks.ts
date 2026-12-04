// A stored scenario's statements read again at load, by statement id, from the build's depth index and the statements' words (R-T20-3,
// R3; re-review N4): the marks of the lead's review and the words they label, together.
import { depthEntriesOf, type DepthEntry, type DepthIndex, type DepthLevel, type DepthProse } from './depth.ts';
import { PointSchema, type Point, type Scenario } from './schema.ts';

/** A statement's words, by its id; null or undefined where they are not to hand. */
export type ProseOf = (statementId: string) => DepthProse | null | undefined;

/** The index's entry for a statement at its level; none where a "do less" call would be a model's on any kind but "lightly" (the schema refuses it). */
function entryOf(entries: readonly DepthEntry[], id: string, level: DepthLevel, isDepth: boolean): DepthEntry | undefined {
  const e = entries.find((x) => x.id === id && x.level === level);
  return e === undefined || (isDepth && e.call === 'model' && level !== 'lightly') ? undefined : e;
}

/** A "do less" point's statement as it stands now: its marks and its words, or null where either is not to hand or they do not fit together. */
function depthNow(d: NonNullable<Point['depth']>, entries: readonly DepthEntry[], prose: ProseOf): NonNullable<Point['depth']> | null {
  const level: DepthLevel = d.level === 'lightly' ? 'lightly' : 'none';
  const e = entryOf(entries, d.statement, level, true);
  const pr = prose(d.statement);
  if (e === undefined || !pr) return null;
  const { reworded: _r, detailReworded: _d, placedConfirmed: _p, ...rest } = d;
  const marks = { call: e.call, detail: e.detail, placed: e.placed, ...(e.placed && e.placedConfirmed ? { placedConfirmed: true as const } : {}), ...(e.reworded ? { reworded: true as const } : {}), ...(e.detailReworded ? { detailReworded: true as const } : {}) };
  if (rest.level === 'lightly') {
    if (pr.does === undefined) return null;
    return { ...rest, ...marks, when: pr.when, does: pr.does };
  }
  // The move is the stored point's kind; words for another move are not this statement's.
  if (pr.instead !== rest.instead || pr.insteadSays === undefined || pr.givesUp === undefined || pr.noteForLater === undefined) return null;
  return { ...rest, ...marks, when: pr.when, insteadSays: pr.insteadSays, givesUp: pr.givesUp, noteForLater: pr.noteForLater };
}

/** The neutral question's basis as it stands now: its marks and its words, or null where either is not to hand. */
function basisNow(b: NonNullable<NonNullable<Point['ask']>['basis']>, entries: readonly DepthEntry[], prose: ProseOf): typeof b | null {
  const e = entryOf(entries, b.statement, 'full', false);
  const pr = prose(b.statement);
  if (e === undefined || !pr) return null;
  const { reworded: _r, placedConfirmed: _p, ...rest } = b;
  return { ...rest, call: e.call, placed: e.placed, ...(e.placed && e.placedConfirmed ? { placedConfirmed: true as const } : {}), ...(e.reworded ? { reworded: true as const } : {}), when: pr.when };
}

/**
 * A stored scenario with each statement read again by its id (R-T20-3, R3): its marks (whose call, whose detail, reworded, placed) from
 * the index in use, and the words they label (`when`, and a "do less" point's `does` or what is done instead) from the same build's
 * statements (re-review N4), so a label never sits over words it was not given for. A scenario written before the lead confirmed or
 * reworded a statement shows it as it stands now. Each statement is taken whole or not at all: where the index does not hold it, its
 * words are not to hand, or the point would no longer be a valid point, it keeps its stored marks and words together, never a mix. The
 * scenario itself, the same object, when nothing changes.
 */
export function withCurrentMarks(s: Scenario, index: DepthIndex, prose: ProseOf): Scenario {
  let changed = false;
  const points = s.points.map((p) => {
    const entries = depthEntriesOf(index, p.habit);
    let q: Point = p;
    if (p.depth) {
      const depth = depthNow(p.depth, entries, prose);
      if (depth && JSON.stringify(depth) !== JSON.stringify(p.depth)) q = { ...q, depth };
    }
    const basis = p.ask?.basis;
    if (basis) {
      const now = basisNow(basis, entries, prose);
      if (now && JSON.stringify(now) !== JSON.stringify(basis)) q = { ...q, ask: { ...p.ask, basis: now } };
    }
    // A point the words would make invalid (too long, say) is kept as stored, marks and words together.
    if (q !== p && !PointSchema.safeParse(q).success) q = p;
    if (q !== p) changed = true;
    return q;
  });
  return changed ? { ...s, points } : s;
}
