// The 3D map's live layer (M3 Task 18): where the mentor is, in a session or in its replay, after the lead's earlier graph,
// whose running step's skills light up with particles along the links they use. Here the current
// point's habit is `active` while it is being worked, the habits of points already worked are `lit` (the history tint), and links
// run from the active habit to the other habits of the session's chain and along its general moves.
// The session's naming guard (`habitNamed`, engine/naming.ts) holds for every view of it (I1, the lead's ruling): a point's habit is
// marked, numbered or linked only once it is named (its point done, or an answer on it read). Before the first answer nothing of the
// current point shows; a link never runs to a chain habit not yet named.
// It shows where the mentor is, never a grade: no point's outcome (unaided, with help, shown) is read, so nothing on the graph can
// say one. No `three` here, and nothing is sent, stored or asked: it is a function of the session's state and the layout.
import type { MapLayout } from '@/content/map-layout';
import { habitNamed } from '@/engine/naming';
import type { Scenario } from '@/content/schema';
import type { ReplayStep } from '@/engine/replay';
import type { SessionState } from '@/engine/session';
import { linkKey } from './graph-data';

export { linkKey };
export type LiveState = 'active' | 'lit';
export interface LiveLayer {
  nodes: ReadonlyMap<string, LiveState>;
  /** Links by linkKey(a, b). */
  links: ReadonlySet<string>;
}
export const NO_LIVE: LiveLayer = { nodes: new Map(), links: new Set() };

/**
 * The layer for a chain of habits: `active` the one at `at` (or none), `lit` each in `done`, links from the active one. `unnamed`:
 * chain habits not yet named, which no link reaches (none for a replay, whose chain is the session's as it ended).
 */
function layerOf(chain: readonly string[], active: string | null, done: readonly string[], layout: MapLayout, unnamed: ReadonlySet<string> = new Set()): LiveLayer {
  const habits = new Set(layout.nodes.filter((n) => n.kind === 'habit').map((n) => n.id));
  const nodes = new Map<string, LiveState>();
  for (const h of done) if (habits.has(h)) nodes.set(h, 'lit');
  const links = new Set<string>();
  if (active !== null && habits.has(active)) {
    nodes.set(active, 'active');
    for (const h of chain) if (h !== active && habits.has(h) && !unnamed.has(h)) links.add(linkKey(active, h));
    for (const l of layout.links) {
      if (l.from !== active && l.to !== active) continue;
      if (unnamed.has(l.from === active ? l.to : l.from)) continue;
      links.add(linkKey(l.from, l.to));
    }
  }
  return { nodes, links };
}

/** What of a session's chain is named (`habitNamed`): its points' habits, by point, and the chain habits not yet named. */
function namedOf(scenario: Scenario, state: SessionState): { named: boolean[]; unnamed: Set<string> } {
  const named = scenario.points.map((_, i) => habitNamed(state.points[i]));
  const known = new Set(scenario.points.filter((_, i) => named[i]).map((p) => p.habit));
  return { named, unnamed: new Set(scenario.points.map((p) => p.habit).filter((h) => !known.has(h))) };
}

/**
 * The current point's habit while it is being worked, once it is named: the stage is `analyse`, the point is not done, and an answer
 * on it has been read. Null otherwise, and so before the first answer on a point. A call in flight changes neither the stage nor the
 * current point, so the next point is never current early.
 */
export function currentNamed(scenario: Scenario, state: SessionState): string | null {
  const point = state.points[state.current];
  if (state.stage !== 'analyse' || point === undefined || point.done || !habitNamed(point)) return null;
  return scenario.points[state.current]?.habit ?? null;
}

/**
 * A session's chain as the live view may number it (the flat map and the list): only the points already reached, each by its order.
 * A point is reached once its habit is named; one not yet reached has no number, no mark and no highlight.
 */
export function reachedChain(scenario: Scenario, state: SessionState): { id: string; order: number }[] {
  const { named } = namedOf(scenario, state);
  return scenario.points.flatMap((p, i) => (named[i] ?[{ id: p.habit, order: i + 1 }] : []));
}

/**
 * A session's live layer. The current point's habit is `active` once it is named and while it is being worked (`currentNamed`). The
 * habits of points done are `lit`, skipped ones among them. Outside `analyse` nothing is active and the points done stay lit. Links
 * run only to habits already named. An own scenario's chain is its own.
 */
export function liveOfSession(scenario: Scenario, state: SessionState, layout: MapLayout): LiveLayer {
  const chain = scenario.points.map((p) => p.habit);
  const done = chain.filter((_, i) => state.points[i]?.done === true);
  return layerOf(chain, currentNamed(scenario, state), done, layout, namedOf(scenario, state).unnamed);
}

/** The replay's live layer at step `at` (0-based, the step shown): that step's habit active, the steps before it lit. */
export function liveOfReplay(steps: ReplayStep[], at: number, layout: MapLayout): LiveLayer {
  const chain = steps.map((s) => s.habit);
  if (at < 0 || at >= steps.length) return layerOf(chain, null, [], layout);
  return layerOf(chain, chain[at], chain.slice(0, at), layout);
}

/**
 * The replay's steps that may be shown for `session`: those whose point's habit is named. A replay opens from Reflect or a finished
 * view, where every point is done, so today this keeps every step; it is the guard should a replay ever be given a session mid-point.
 */
export function namedSteps<T extends { order: number }>(steps: readonly T[], session: SessionState | null): T[] {
  return session === null ? [...steps] : steps.filter((s) => habitNamed(session.points[s.order - 1]));
}
