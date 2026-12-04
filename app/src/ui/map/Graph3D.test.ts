// The port of the lead's graph (Graph3D.ts, M3 Task 18), over a stand-in for the graph library: jsdom has no WebGL, so the library
// is replaced by one that records what it is told, and `three` itself makes the objects. What is tested is the port's own part: the
// tier force, the live layer, the two looks, reduced motion, settling, sleeping and dispose.
import type { Mock } from 'vitest';
import { BufferGeometry, Group, Mesh, MeshLambertMaterial, Sprite, SpriteMaterial, Texture } from 'three';
import { COOLDOWN_TICKS, Graph3D } from './Graph3D';
import { TIER_Z, type GraphLink, type GraphNode } from './graph-data';
import { linkKey, liveOfSession } from './live';
import type { MapLayout } from '@/content/map-layout';
import type { Scenario } from '@/content/schema';
import type { PointState, SessionState } from '@/engine/session';

type Fake = {
  calls: Map<string, unknown[][]>;
  last: (name: string) => unknown[] | undefined;
  renderer: { domElement: HTMLCanvasElement; dispose: Mock<() => void>; forceContextLoss: Mock<() => void> };
  controls: { dispose: Mock<() => void> };
  destructor: Mock<() => void>;
};
const lib = vi.hoisted(() => ({ made: [] as Fake[] }));
vi.mock('3d-force-graph', () => ({
  default: () => (host: HTMLElement) => {
    const calls = new Map<string, unknown[][]>();
    const canvas = document.createElement('canvas');
    host.appendChild(canvas);
    const fake: Fake = {
      calls,
      last: (name) => calls.get(name)?.at(-1),
      renderer: { domElement: canvas, dispose: vi.fn(), forceContextLoss: vi.fn() },
      controls: { dispose: vi.fn() },
      destructor: vi.fn(),
    };
    lib.made.push(fake);
    const camera = { up: { set: () => {} }, position: { x: 0, y: -500, z: 100 } };
    const own: Record<string, (...a: unknown[]) => unknown> = {
      camera: () => camera,
      renderer: () => fake.renderer,
      controls: () => fake.controls,
      _destructor: () => fake.destructor(),
      cameraPosition: (...a: unknown[]) => (a.length === 0 ? { ...camera.position } : undefined),
      graph2ScreenCoords: (x: unknown, y: unknown) => ({ x: Number(x) + 200, y: Number(y) + 200, z: 0 }),
      d3Force: (...a: unknown[]) => (a.length === 1 ? undefined : null),
    };
    const instance: Record<string, unknown> = new Proxy({}, {
      get: (_, name: string) => (...args: unknown[]) => {
        if (!calls.has(name)) calls.set(name, []);
        calls.get(name)!.push(args);
        if (name in own) {
          const out = own[name](...args);
          if (out !== undefined && out !== null) return out;
          if (args.length === 0 || name === 'cameraPosition') return out ?? instance;
          return instance;
        }
        // An accessor read back with no argument returns what it was last set to.
        if (args.length === 0) return calls.get(name)!.slice(0, -1).at(-1)?.[0];
        return instance;
      },
    });
    return instance;
  },
}));
// Each name label made, with its own material and canvas texture, so a test can count what was freed.
const labels = vi.hoisted(() => ({ made: [] as { material: { dispose: () => void; map: { dispose: () => void } } }[] }));
vi.mock('three-spritetext', () => ({
  default: class {
    position = { set: () => {} };
    material = { map: { dispose: vi.fn() }, dispose: vi.fn() };
    removeFromParent() {}
    text: string;
    constructor(text: string) {
      this.text = text;
      labels.made.push(this);
    }
  },
}));

const nodes: GraphNode[] = [
  { id: 'a', kind: 'habit', name: 'Alpha', tier: 'e3', state: 'met' },
  { id: 'b', kind: 'habit', name: 'Bravo', tier: 'u1', state: 'none' },
  { id: 'c', kind: 'habit', name: 'Charlie', tier: 'e1', state: 'taught_back' },
  { id: 't', kind: 'topic', name: 'Terms', tier: 't', state: null },
];
const links: GraphLink[] = [
  { source: 'a', target: 'b', type: 'general_move' },
  { source: 't', target: 'a', type: 'topic' },
];
function make(reducedMotion: boolean) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const onNodeClick = vi.fn();
  const onRotate = vi.fn();
  const g = new Graph3D(host, { reducedMotion, onNodeClick, onHover: vi.fn(), onRotate });
  g.setData({ nodes, links });
  return { g, host, fake: lib.made.at(-1)!, onNodeClick, onRotate };
}
/** Each node's object as the graph gives it to the library. */
const groupOf = (fake: Fake, id: string) => accessor(fake, 'nodeThreeObject')({ id }) as Group;
/** The ring sprites drawn in a node's object, visible, with the texture each draws. */
const ringsIn = (group: Group) => group.children.filter((c): c is Sprite => c instanceof Sprite && c.visible);
/** The library's accessor for `name`, as last set. */
const accessor = (fake: Fake, name: string) => fake.last(name)![0] as (x: object) => unknown;

beforeEach(() => {
  // jsdom draws no canvas: the rings' canvases are left blank.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

test('the tier force pulls each node toward its tier\'s height, TIER_Z, whatever its place in the data', () => {
  const { fake } = make(false);
  const force = fake.calls.get('d3Force')!.find(([n]) => n === 'tier')![1] as ((alpha: number) => void) & { initialize(ns: object[]): void };
  // The same tiers in a different order: the pull follows the tier, never the index.
  const moving = [...nodes].reverse().map((n) => ({ ...n, z: 0, vz: 0 }));
  force.initialize(moving);
  force(1);
  for (const n of moving) {
    expect(Math.sign(n.vz)).toBe(Math.sign(TIER_Z[n.tier]));
    expect(n.vz).toBeCloseTo(TIER_Z[n.tier] * 0.35);
  }
  const atHeight = nodes.map((n) => ({ ...n, z: TIER_Z[n.tier], vz: 0 }));
  force.initialize(atHeight);
  force(1);
  for (const n of atHeight) expect(n.vz).toBeCloseTo(0);
});

test('the live layer: the active habit is active, the lit ones lit, and 4 particles run on each live link', () => {
  const { g, fake } = make(false);
  g.setLive({ nodes: new Map([['a', 'active'], ['c', 'lit']]), links: new Set([linkKey('a', 'b')]) });
  expect(g.nodeState('a').live).toBe('active');
  expect(g.nodeState('c').live).toBe('lit');
  expect(g.nodeState('b').live).toBeNull();
  const particles = accessor(fake, 'linkDirectionalParticles');
  expect(particles({ source: 'a', target: 'b' })).toBe(4);
  expect(particles({ source: 't', target: 'a' })).toBe(0);
  // A filtered-out end stops the particles and hides the link.
  g.setShown(new Set(['a', 'c', 't']));
  expect(accessor(fake, 'linkDirectionalParticles')({ source: 'a', target: 'b' })).toBe(0);
  expect(accessor(fake, 'linkVisibility')({ source: 'a', target: 'b' })).toBe(false);
  expect(g.nodeState('b').visible).toBe(false);
});

test("mid-point, before an answer is read, the 3D view marks, labels and links nothing of the current point; once it is read, it does", () => {
  // A session's chain a, b, c, on a layout with a general move from b to a: point 1 (a) is done, point 2 (b) is current.
  const chain = { source: 'written', points: [{ habit: 'a' }, { habit: 'b' }, { habit: 'c' }] } as unknown as Scenario;
  const map = { nodes: nodes.map((n) => ({ id: n.id, kind: n.kind })), links: [{ from: 'b', to: 'a' }] } as unknown as MapLayout;
  const pt = (done: boolean, read = false) => ({ done, pending: false, outcome: null, turns: [], followUps: 0, help: [], ...(read ? { read: {} } : {}) }) as unknown as PointState;
  const at = (second: PointState) => ({ stage: 'analyse', current: 1, points: [pt(true), second, pt(false)] }) as unknown as SessionState;
  labels.made = [];
  const { g, fake } = make(false);
  for (const n of nodes) groupOf(fake, n.id);
  const particles = () => accessor(fake, 'linkDirectionalParticles');
  g.setLive(liveOfSession(chain, at(pt(false)), map));
  expect(g.nodeState('b').live).toBeNull();
  expect(g.nodeState('a').live).toBe('lit');
  expect((labels.made as unknown as { text: string }[]).map((l) => l.text)).not.toContain('Bravo');
  expect(labels.made).toHaveLength(0);
  expect(particles()({ source: 'b', target: 'a' })).toBe(0);
  // Read: Bravo is active, its name label hangs above it, and its live link to the named Alpha runs.
  g.setLive(liveOfSession(chain, at(pt(false, true)), map));
  expect(g.nodeState('b').live).toBe('active');
  expect((labels.made as unknown as { text: string }[]).map((l) => l.text)).toEqual(['Bravo']);
  expect(particles()({ source: 'b', target: 'a' })).toBe(4);
});

test('the two looks: tiers by default, and in progress each habit its state\'s ring, a topic none', () => {
  const { g } = make(false);
  expect(g.nodeState('a')).toEqual({ live: null, mode: 'tiers', ring: null, visible: true });
  g.setMode('progress');
  expect(g.nodeState('a').ring).toBe('thin');
  expect(g.nodeState('b').ring).toBe('dashed');
  expect(g.nodeState('c').ring).toBe('double');
  expect(g.nodeState('t').ring).toBeNull();
});

test('in progress each habit\'s ring is drawn in its own object, one shape for each state, and none for a topic or in the tiers look', () => {
  const { g, fake } = make(false);
  for (const n of nodes) expect(ringsIn(groupOf(fake, n.id)), n.id).toEqual([]);
  g.setMode('progress');
  const drawn = (id: string) => ringsIn(groupOf(fake, id));
  for (const id of ['a', 'b', 'c']) expect(drawn(id), id).toHaveLength(1);
  expect(drawn('t')).toEqual([]);
  // Three states, three different textures: the shape is drawn, never only a colour or a datum.
  const maps = ['a', 'b', 'c'].map((id) => (drawn(id)[0].material as SpriteMaterial).map);
  expect(new Set(maps).size).toBe(3);
  for (const m of maps) expect(m).toBeInstanceOf(Texture);
  // Back to the tiers look: no ring is shown, and the hook says none is drawn.
  g.setMode('tiers');
  for (const n of nodes) {
    expect(ringsIn(groupOf(fake, n.id)), n.id).toEqual([]);
    expect(g.nodeState(n.id).ring).toBeNull();
  }
});

test('under reduced motion: no particles, no auto-rotate offered, the camera jumps and the layout is settled before it is drawn', () => {
  const still = make(true);
  still.g.setLive({ nodes: new Map([['a', 'active']]), links: new Set([linkKey('a', 'b')]) });
  expect(accessor(still.fake, 'linkDirectionalParticles')({ source: 'a', target: 'b' })).toBe(0);
  still.g.setAutoRotate(true);
  expect(still.g.autoRotating).toBe(false);
  expect(still.fake.last('cooldownTicks')).toEqual([1]);
  expect(still.fake.last('warmupTicks')).toEqual([COOLDOWN_TICKS]);
  const moving = make(false);
  expect(moving.fake.last('cooldownTicks')).toEqual([COOLDOWN_TICKS]);
  expect(moving.fake.last('warmupTicks')).toEqual([0]);
  // The node's place, as the library would have set it once laid out.
  for (const run of [still, moving]) {
    const data = run.fake.last('graphData')![0] as { nodes: (GraphNode & { x: number; y: number; z: number })[] };
    Object.assign(data.nodes[0], { x: 10, y: 20, z: 30 });
    run.g.focusNode('a');
  }
  expect(still.fake.last('cameraPosition')![2]).toBe(0);
  expect(moving.fake.last('cameraPosition')![2]).toBeGreaterThan(0);
});

test('turning is reported when it starts and whenever it stops, from outside or inside the graph', () => {
  const { g, fake, onRotate } = make(false);
  g.setAutoRotate(true);
  expect(onRotate).toHaveBeenLastCalledWith(true);
  // A focus (a click on a place, a panel's link) stops it: told.
  const data = fake.last('graphData')![0] as { nodes: (GraphNode & { x: number; y: number; z: number })[] };
  Object.assign(data.nodes[0], { x: 1, y: 2, z: 3 });
  g.focusNode('a');
  expect(onRotate).toHaveBeenLastCalledWith(false);
  expect(g.autoRotating).toBe(false);
  g.setAutoRotate(true);
  g.reset();
  expect(onRotate).toHaveBeenLastCalledWith(false);
  expect(onRotate).toHaveBeenCalledTimes(4);
  g.dispose();
  expect(onRotate).toHaveBeenCalledTimes(4);
});

test('a click on a shown place moves the camera to it and opens it; a hidden one opens nothing', () => {
  const { g, fake, onNodeClick } = make(false);
  const click = accessor(fake, 'onNodeClick');
  const data = fake.last('graphData')![0] as { nodes: GraphNode[] };
  click(data.nodes.find((n) => n.id === 't')!);
  expect(onNodeClick).toHaveBeenCalledWith('t', 'topic');
  g.setShown(new Set(['a']));
  click(data.nodes.find((n) => n.id === 'b')!);
  expect(onNodeClick).toHaveBeenCalledTimes(1);
});

test('the layout settles and stops, and once nothing moves the render loop sleeps; the pointer wakes it', () => {
  vi.useFakeTimers();
  const { g, fake, host } = make(false);
  expect(g.layoutSettled).toBe(false);
  vi.advanceTimersByTime(5000);
  // Not yet settled: it keeps drawing.
  expect(fake.calls.get('pauseAnimation')).toBeUndefined();
  (fake.last('onEngineStop')![0] as () => void)();
  expect(g.layoutSettled).toBe(true);
  vi.advanceTimersByTime(5000);
  expect(g.asleep).toBe(true);
  expect(fake.calls.get('pauseAnimation')).toHaveLength(1);
  host.dispatchEvent(new Event('pointermove'));
  expect(g.asleep).toBe(false);
  expect(fake.calls.get('resumeAnimation')).toHaveLength(1);
  // Live particles keep it awake.
  g.setLive({ nodes: new Map([['a', 'active']]), links: new Set([linkKey('a', 'b')]) });
  vi.advanceTimersByTime(10_000);
  expect(g.asleep).toBe(false);
  g.dispose();
});

test('dispose frees every material, geometry, ring and texture the graph made, and each label', () => {
  const materials = vi.spyOn(MeshLambertMaterial.prototype, 'dispose');
  const sprites = vi.spyOn(SpriteMaterial.prototype, 'dispose');
  const geometries = vi.spyOn(BufferGeometry.prototype, 'dispose');
  const textures = vi.spyOn(Texture.prototype, 'dispose');
  labels.made = [];
  const { g, fake } = make(false);
  g.setLive({ nodes: new Map([['a', 'active']]), links: new Set() });
  g.setMode('progress');
  g.setOpen('b');
  // What the graph made: each node's material and geometry, each ring's material and texture, and each label.
  const made = { materials: new Set<object>(), geometries: new Set<object>(), rings: new Set<object>(), textures: new Set<object>() };
  for (const n of nodes) {
    groupOf(fake, n.id).traverse((o) => {
      if (o instanceof Mesh) {
        made.materials.add(o.material);
        made.geometries.add(o.geometry);
      }
      if (o instanceof Sprite) {
        made.rings.add(o.material);
        if (o.material.map) made.textures.add(o.material.map);
      }
    });
  }
  expect(made.materials.size).toBe(nodes.length);
  expect(made.geometries.size).toBe(2);
  expect(made.rings.size).toBeGreaterThanOrEqual(4);
  expect(made.textures.size).toBe(made.rings.size);
  expect(labels.made).toHaveLength(1);
  g.dispose();
  const freed = (spy: { mock: { contexts: unknown[] } }) => new Set(spy.mock.contexts);
  for (const [what, set, spy] of [
    ['material', made.materials, materials],
    ['geometry', made.geometries, geometries],
    ['ring', made.rings, sprites],
    ['texture', made.textures, textures],
  ] as const) {
    const gone = freed(spy);
    expect([...set].filter((x) => !gone.has(x)).length, `${what}s left undisposed`).toBe(0);
  }
  for (const l of labels.made) {
    expect(l.material.dispose).toHaveBeenCalled();
    expect(l.material.map.dispose).toHaveBeenCalled();
  }
});

test('dispose gives the GL context back', () => {
  const { g, fake, host } = make(false);
  g.setLive({ nodes: new Map([['a', 'active']]), links: new Set() });
  g.setMode('progress');
  g.dispose();
  expect(fake.destructor).toHaveBeenCalledTimes(1);
  expect(fake.controls.dispose).toHaveBeenCalledTimes(1);
  expect(fake.renderer.dispose).toHaveBeenCalledTimes(1);
  expect(fake.renderer.forceContextLoss).toHaveBeenCalledTimes(1);
  expect(host.childNodes).toHaveLength(0);
});
