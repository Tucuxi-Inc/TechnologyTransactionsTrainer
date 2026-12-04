// The habit map as a graph, for the 3D view (M3 Task 18): one node for every place of the flat map, on its row's tier, and one edge
// for every general move and every topic link. No `three` here: this module is in the map's own code, so it is testable without
// WebGL, and the library is fetched only when the 3D view opens (Graph3D.ts, in the 3D chunk).
// A habit's state is read from its record and never invented, by the flat map's rules (map-look.ts): a habit with no record is
// `none` (Not met yet), a topic has no state, and in no-evidence mode (records null) no habit has one either.
import { MAP_ROW_ORDER, type MapLayout, type NodeKind, type Row } from '@/content/map-layout';
import type { HabitRecord, HabitState } from '@/engine/progress';
import { met, OUTLINE, stateLabel, type Shown } from './map-look';

/** A node's tier: its row on the flat map ('e3' … 'u1', then 't' for deal knowledge), stacked on Z in MAP_ROW_ORDER. */
export type GraphTier = Row;
export interface GraphNode {
  id: string;
  kind: NodeKind;
  name: string;
  tier: GraphTier;
  /** The learner's state: `none` with no record; null for a topic, and for every habit in no-evidence mode. */
  state: 'none' | HabitState | null;
}
export interface GraphLink {
  source: string;
  target: string;
  type: 'general_move' | 'topic';
}

/** The height between one tier and the next. */
export const TIER_STEP = 80;
/** Each tier's height on Z: expert 3 highest, then expert 2 and 1, universal 3 to 1, deal knowledge lowest, one fixed step apart. */
export const TIER_Z: Record<GraphTier, number> = Object.fromEntries(
  MAP_ROW_ORDER.map((r, i) => [r, ((MAP_ROW_ORDER.length - 1) / 2 - i) * TIER_STEP]),
) as Record<GraphTier, number>;

/** A link's key, the same whichever way round it is named. */
export const linkKey = (a: string, b: string) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

/** The graph of `layout`, with each habit's state from `records` (null: no-evidence mode, no state at all). */
export function graphOf(layout: MapLayout, records: HabitRecord[] | null): { nodes: GraphNode[]; links: GraphLink[] } {
  const kinds = new Map(layout.nodes.map((n) => [n.id, n.kind]));
  const states = new Map<string, HabitState>();
  for (const r of records ?? []) if (kinds.get(r.habit) === 'habit') states.set(r.habit, r.state);
  const nodes: GraphNode[] = layout.nodes.map((n) => ({
    id: n.id,
    kind: n.kind,
    name: n.name,
    tier: n.row,
    state: n.kind === 'topic' || records === null ? null : (states.get(n.id) ?? 'none'),
  }));
  const links: GraphLink[] = [];
  const seen = new Set<string>();
  const add = (source: string, target: string, type: GraphLink['type']) => {
    if (source === target || !kinds.has(source) || !kinds.has(target)) return;
    const k = linkKey(source, target);
    if (seen.has(k)) return;
    seen.add(k);
    links.push({ source, target, type });
  };
  for (const l of layout.links) add(l.from, l.to, 'general_move');
  for (const n of layout.nodes) {
    if (n.kind !== 'topic') continue;
    for (const h of n.habits) add(n.id, h, 'topic');
    for (const t of n.related) add(n.id, t, 'topic');
  }
  return { nodes, links };
}

/** A state's ring in the progress look: dashed, thin, medium, thick, double, as the flat map's outlines. */
export type Ring = 'dashed' | 'thin' | 'medium' | 'thick' | 'double';
const RING: Record<Shown, Ring> = { none: 'dashed', met: 'thin', practised: 'medium', repeated: 'thick', taught_back: 'double' };

/**
 * How a node looks in the progress look, by the flat map's rules: its ring (one shape per state, so a state is never told by colour
 * alone), the lantern fill only from Met, and the state's word, shown on hover and in the panel. A topic, and a habit in no-evidence
 * mode, has none of them.
 */
export function progressLook(n: Pick<GraphNode, 'kind' | 'state'>): { ring: Ring | null; lantern: boolean; word: string | null } {
  if (n.kind === 'topic' || n.state === null) return { ring: null, lantern: false, word: null };
  return { ring: RING[n.state], lantern: met(n.state), word: stateLabel(n.state) };
}
/** The ring widths, from the flat map's outlines (OUTLINE), so the two never draw a state differently. */
export const RING_WIDTH: Record<Ring, number> = {
  dashed: OUTLINE.none.width,
  thin: OUTLINE.met.width,
  medium: OUTLINE.practised.width,
  thick: OUTLINE.repeated.width,
  double: OUTLINE.taught_back.width,
};
