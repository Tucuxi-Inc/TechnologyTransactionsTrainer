// The 3D graph's data and its live layer (M3 Task 18), with no `three`: the graph of the map's layout, its tiers' heights, the
// progress look's rules, and the live layer of a session and of its replay.
import { layoutMap, MAP_ROW_ORDER, type MapLayout } from '@/content/map-layout';
import type { Scenario } from '@/content/schema';
import type { HabitRecord } from '@/engine/progress';
import type { PointState, SessionState } from '@/engine/session';
import type { ReplayStep } from '@/engine/replay';
import { NOT_MET_YET } from '@/ui/copy-batch-5';
import { STATE_NAME } from '@/ui/state-names';
import { graphOf, linkKey, progressLook, TIER_STEP, TIER_Z } from './graph-data';
import { currentNamed, liveOfReplay, liveOfSession, namedSteps, NO_LIVE, reachedChain } from './live';
import { met, OUTLINE } from './map-look';

const habit = (id: string, name: string, layer: 'expert' | 'universal', tier: 1 | 2 | 3, moves: string[] = []) => ({
  id, kind: 'habit', name, layer, tier, depth: 'teaching',
  links: { comes_after: [], works_with: [], general_moves: moves.map((card) => ({ card, adds: 'Adds a step.', reviewed: true })) },
  provenance: { origin: 'expert_work', reviewed: true },
});
const topic = (id: string, name: string, works: string[]) => ({ id, kind: 'topic', name, links: { works_with: works }, provenance: { origin: 'research', reviewed: true } });
const layout = (): MapLayout =>
  layoutMap([
    habit('stub-e3-a', 'Alpha move', 'expert', 3, ['stub-u3-c', 'stub-u1-d']),
    habit('stub-e2-b', 'Bravo move', 'expert', 2, ['stub-u1-d']),
    habit('stub-e1-e', 'Echo move', 'expert', 1),
    habit('stub-u3-c', 'Charlie step', 'universal', 3),
    habit('stub-u2-f', 'Foxtrot step', 'universal', 2),
    habit('stub-u1-d', 'Delta step', 'universal', 1),
    topic('stub-t-1', 'Zulu terms', ['stub-e3-a', 'stub-u1-d', 'stub-t-2']),
    topic('stub-t-2', 'Yankee terms', ['stub-e2-b']),
  ]);

describe('the graph of the map', () => {
  test('graphOf gives every flat-map place one node, on its row\'s tier, and every general move and topic link one edge', () => {
    const l = layout();
    const g = graphOf(l, []);
    expect(g.nodes.map((n) => n.id).sort()).toEqual(l.nodes.map((n) => n.id).sort());
    for (const n of l.nodes) {
      const node = g.nodes.find((x) => x.id === n.id)!;
      expect(node.tier).toBe(n.row);
      expect(node.kind).toBe(n.kind);
      expect(node.name).toBe(n.name);
    }
    const keys = g.links.map((k) => linkKey(k.source, k.target));
    expect(new Set(keys).size).toBe(keys.length);
    const want = new Set<string>();
    for (const k of l.links) want.add(`general_move ${linkKey(k.from, k.to)}`);
    for (const n of l.nodes) {
      for (const h of n.habits) want.add(`topic ${linkKey(n.id, h)}`);
      for (const t of n.related) want.add(`topic ${linkKey(n.id, t)}`);
    }
    expect(new Set(g.links.map((k) => `${k.type} ${linkKey(k.source, k.target)}`))).toEqual(want);
    expect(l.links.length).toBe(3);
    expect(g.links.filter((k) => k.type === 'topic').length).toBe(4);
  });

  test('TIER_Z keeps expert above universal above deal knowledge, one fixed step apart', () => {
    const zs = MAP_ROW_ORDER.map((r) => TIER_Z[r]);
    for (let i = 1; i < zs.length; i++) expect(zs[i - 1] - zs[i]).toBe(TIER_STEP);
    expect(TIER_STEP).toBeGreaterThan(0);
    expect(Math.min(TIER_Z.e3, TIER_Z.e2, TIER_Z.e1)).toBeGreaterThan(Math.max(TIER_Z.u3, TIER_Z.u2, TIER_Z.u1));
    expect(Math.min(TIER_Z.u3, TIER_Z.u2, TIER_Z.u1)).toBeGreaterThan(TIER_Z.t);
  });

  test('in progress mode a node\'s state follows the flat map\'s rules, never colour alone, and a topic has none', () => {
    const l = layout();
    const records: HabitRecord[] = [
      { habit: 'stub-e3-a', state: 'met', evidence: [] },
      { habit: 'stub-e2-b', state: 'practised', evidence: [] },
      { habit: 'stub-u3-c', state: 'repeated', evidence: [] },
      { habit: 'stub-u1-d', state: 'taught_back', evidence: [] },
      // A record on a topic is never read as a state.
      { habit: 'stub-t-1', state: 'met', evidence: [] },
    ];
    const g = graphOf(l, records);
    const of = (id: string) => g.nodes.find((n) => n.id === id)!;
    expect(of('stub-e1-e').state).toBe('none');
    expect(of('stub-t-1').state).toBeNull();
    const looks = ['stub-e1-e', 'stub-e3-a', 'stub-e2-b', 'stub-u3-c', 'stub-u1-d'].map((id) => progressLook(of(id)));
    // One ring for each state, each a different shape: never told by colour alone.
    expect(looks.map((k) => k.ring)).toEqual(['dashed', 'thin', 'medium', 'thick', 'double']);
    expect(new Set(looks.map((k) => k.ring)).size).toBe(5);
    // The lantern fill only from Met, as the flat map's.
    for (const id of ['stub-e1-e', 'stub-e3-a', 'stub-e2-b', 'stub-u3-c', 'stub-u1-d']) expect(progressLook(of(id)).lantern).toBe(met(of(id).state));
    // The state's word, as the flat map says it.
    expect(looks.map((k) => k.word)).toEqual([NOT_MET_YET, STATE_NAME.met, STATE_NAME.practised, STATE_NAME.repeated, STATE_NAME.taught_back]);
    expect(OUTLINE.none.dash).toBeDefined();
    expect(progressLook(of('stub-t-1'))).toEqual({ ring: null, lantern: false, word: null });
    // No-evidence mode: no habit has a state.
    for (const n of graphOf(l, null).nodes) expect(progressLook(n)).toEqual({ ring: null, lantern: false, word: null });
  });
});

const A = 'stub-e3-a';
const B = 'stub-e2-b';
const D = 'stub-u1-d';
const chain = (own = false) => ({ source: own ? 'own' : 'written', points: [{ habit: A }, { habit: B }, { habit: D }] }) as unknown as Scenario;
const point = (done: boolean, outcome: PointState['outcome'] = null, pending = false) => ({ done, pending, outcome, turns: [], followUps: 0, help: [] }) as unknown as PointState;
/** A point still open whose answer has been read: its habit is named (`habitNamed`). */
const readPoint = (pending = false) => ({ ...point(false, null, pending), read: { specifics: [], gap: 'none', touched: [] } }) as unknown as PointState;
const session = (stage: SessionState['stage'], current: number, points: PointState[]) => ({ stage, current, points }) as unknown as SessionState;
const nodesOf = (l: { nodes: ReadonlyMap<string, string> }) => Object.fromEntries(l.nodes);

describe('the live layer', () => {
  test('liveOfSession marks the current point\'s habit active only once it is named and while it is worked, done points lit, and links only to named habits', () => {
    const l = layout();
    const working = liveOfSession(chain(), session('analyse', 1, [point(true, 'unaided'), readPoint(), point(false)]), l);
    expect(nodesOf(working)).toEqual({ [A]: 'lit', [B]: 'active' });
    // From B to the named rest of the chain (A); B's general move runs to D, a chain habit not yet named, so it is not drawn.
    expect(working.links).toEqual(new Set([linkKey(B, A)]));
    // A's general moves run to Charlie and Delta: Charlie is no point of the chain, Delta is one not yet named.
    const first = liveOfSession(chain(), session('analyse', 0, [readPoint(), point(false), point(false)]), l);
    expect(nodesOf(first)).toEqual({ [A]: 'active' });
    expect(first.links).toEqual(new Set([linkKey(A, 'stub-u3-c')]));
    // Once D's point is done (named), the links to it are drawn.
    const later = liveOfSession(chain(), session('analyse', 1, [point(true), readPoint(), point(true)]), l);
    expect(later.links).toEqual(new Set([linkKey(B, A), linkKey(B, D)]));
    // Ended, not yet moved on: nothing active, the point lit.
    const ended = liveOfSession(chain(), session('analyse', 1, [point(true), point(true, 'shown'), point(false)]), l);
    expect(nodesOf(ended)).toEqual({ [A]: 'lit', [B]: 'lit' });
    expect(ended.links.size).toBe(0);
  });

  test('liveOfSession outside analyse has nothing active, and never marks an outcome', () => {
    const l = layout();
    expect(nodesOf(liveOfSession(chain(), session('frame', 0, [point(false), point(false), point(false)]), l))).toEqual({});
    const advise = liveOfSession(chain(), session('advise', 2, [point(true, 'unaided'), point(true, 'with_help'), point(true, 'shown')]), l);
    expect(nodesOf(advise)).toEqual({ [A]: 'lit', [B]: 'lit', [D]: 'lit' });
    expect(advise.links.size).toBe(0);
    // The same points with any outcomes, or none (a skipped point), draw the same layer: an outcome is never read.
    const outcomes: PointState['outcome'][] = ['unaided', 'with_help', 'shown', null];
    const layers = outcomes.map((o) => liveOfSession(chain(), session('analyse', 2, [point(true, o), point(true, o), point(false)]), l));
    for (const k of layers) {
      expect(nodesOf(k)).toEqual(nodesOf(layers[0]));
      expect(k.links).toEqual(layers[0].links);
      for (const v of k.nodes.values()) expect(['active', 'lit']).toContain(v);
    }
  });

  test('mid-point, before an answer is read, nothing of the current point shows: no active habit, no link; once it is read, they do', () => {
    const l = layout();
    // The first point, before its first answer: nothing at all (no earlier point to show).
    const first = liveOfSession(chain(), session('analyse', 0, [point(false), point(false), point(false)]), l);
    expect(nodesOf(first)).toEqual({});
    expect(first.links.size).toBe(0);
    // The second, before its answer: only where the first was.
    const second = liveOfSession(chain(), session('analyse', 1, [point(true, 'unaided'), point(false), point(false)]), l);
    expect(nodesOf(second)).toEqual({ [A]: 'lit' });
    expect(second.links.size).toBe(0);
    expect(currentNamed(chain(), session('analyse', 1, [point(true, 'unaided'), point(false), point(false)]))).toBeNull();
    expect(reachedChain(chain(), session('analyse', 1, [point(true, 'unaided'), point(false), point(false)]))).toEqual([{ id: A, order: 1 }]);
    // Read: B is active, named, numbered and linked.
    const read = session('analyse', 1, [point(true, 'unaided'), readPoint(), point(false)]);
    expect(nodesOf(liveOfSession(chain(), read, l))).toEqual({ [A]: 'lit', [B]: 'active' });
    expect(currentNamed(chain(), read)).toBe(B);
    expect(reachedChain(chain(), read)).toEqual([{ id: A, order: 1 }, { id: B, order: 2 }]);
  });

  test('a call in flight never marks the next point active early, and a failed call leaves the layer as the stage shows it', () => {
    const l = layout();
    const before = session('analyse', 0, [readPoint(), point(false), point(false)]);
    // A second answer is sent: the point is pending, the stage and the current point unchanged.
    const pending = session('analyse', 0, [readPoint(true), point(false), point(false)]);
    expect(nodesOf(liveOfSession(chain(), pending, l))).toEqual({ [A]: 'active' });
    expect(liveOfSession(chain(), pending, l).links).toEqual(liveOfSession(chain(), before, l).links);
    // The call failed: pending cleared, nothing else changed; the layer is the one before the call.
    const failed = session('analyse', 0, [readPoint(false), point(false), point(false)]);
    expect(nodesOf(liveOfSession(chain(), failed, l))).toEqual(nodesOf(liveOfSession(chain(), before, l)));
    // A first answer in flight names nothing yet.
    expect(nodesOf(liveOfSession(chain(), session('analyse', 0, [point(false, null, true), point(false), point(false)]), l))).toEqual({});
  });

  test('the replay shows only steps whose habit the session has named', () => {
    const steps: ReplayStep[] = [A, B, D].map((habit, i) => ({ order: i + 1, habit, reason: null }));
    expect(namedSteps(steps, session('analyse', 1, [point(true), point(false), point(false)])).map((s) => s.habit)).toEqual([A]);
    expect(namedSteps(steps, session('reflect', 2, [point(true), point(true), point(true)])).map((s) => s.habit)).toEqual([A, B, D]);
    expect(namedSteps(steps, null)).toEqual(steps);
  });

  test('an own scenario uses its own chain, and a skipped point or a habit the map does not hold breaks nothing', () => {
    const l = layout();
    const own = { source: 'own', points: [{ habit: D }, { habit: 'stub-gone' }, { habit: A }] } as unknown as Scenario;
    const k = liveOfSession(own, session('analyse', 2, [point(true, null), point(true, null), readPoint()]), l);
    expect(nodesOf(k)).toEqual({ [D]: 'lit', [A]: 'active' });
    expect([...k.links].some((x) => x.includes('stub-gone'))).toBe(false);
    const onGone = liveOfSession(own, session('analyse', 1, [point(true, null), point(false), point(false)]), l);
    expect(nodesOf(onGone)).toEqual({ [D]: 'lit' });
    expect(onGone.links.size).toBe(0);
  });

  test('liveOfReplay at step n marks step n active and the steps before it lit', () => {
    const l = layout();
    const steps: ReplayStep[] = [A, B, D].map((habit, i) => ({ order: i + 1, habit, reason: null }));
    expect(nodesOf(liveOfReplay(steps, 0, l))).toEqual({ [A]: 'active' });
    expect(nodesOf(liveOfReplay(steps, 1, l))).toEqual({ [A]: 'lit', [B]: 'active' });
    expect(nodesOf(liveOfReplay(steps, 2, l))).toEqual({ [A]: 'lit', [B]: 'lit', [D]: 'active' });
    expect(liveOfReplay(steps, 2, l).links).toEqual(new Set([linkKey(D, A), linkKey(D, B)]));
    expect(nodesOf(liveOfReplay(steps, 3, l))).toEqual({});
    expect(nodesOf(liveOfReplay([], 0, l))).toEqual(nodesOf(NO_LIVE));
  });
});
