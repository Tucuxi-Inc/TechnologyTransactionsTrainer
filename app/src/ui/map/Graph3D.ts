// The habit map in 3D (M3 Task 18): a port of the lead's earlier graph,
// kept in his public shape and his dispose discipline, adapted to the map: his skills become the map's places (GraphNode), his
// tiers the map's rows, held on Z by his tier force at TIER_Z (expert 3, 2, 1, universal 3, 2, 1, deal knowledge), and his running
// steps the session's live layer (live.ts). His physics and look sliders and his category colouring are not ported: the map is a
// learner's, not an analyst's.
// - Two looks (setMode): `tiers`, his, coloured by tier; `progress`, the learner's states by the flat map's rules (graph-data.ts's
//   progressLook): one ring sprite for each state, the lantern fill only from Met, a topic none.
// - The live layer (setLive): the active habit in the lit colour, with a glow, grown x1.35 and its name on a sprite; habits lit in
//   the history tint; 4 particles along each live link; colour fades of 600 ms. Under reduced motion: no particles, no fades, no
//   camera moves, no auto-rotate, and the layout is settled before the first frame.
// - The layout settles within COOLDOWN_TICKS and stops; once nothing moves (no layout, camera, fade, particles or turning) the
//   render loop is paused, so an idle map draws nothing, and the pointer wakes it.
// - Everything is drawn here or on canvases: no worker, no socket, no remote font or texture. dispose() frees every geometry,
//   material and sprite texture, and gives the GL context back: without it each opening would leave a live context behind.
import ForceGraph3D, { type ForceGraph3DInstance } from '3d-force-graph';
import SpriteText from 'three-spritetext';
import { BoxGeometry, CanvasTexture, Color, Group, Mesh, MeshLambertMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, type BufferGeometry, type Object3D, type Texture } from 'three';
import type { NodeKind } from '@/content/map-layout';
import { graphColours, PALETTE_TOKENS, type GraphColours, type Palette } from './graph-colours';
import { linkKey, progressLook, RING_WIDTH, TIER_Z, type GraphLink, type GraphNode, type Ring } from './graph-data';
import { NO_LIVE, type LiveLayer, type LiveState } from './live';

export type GraphMode = 'tiers' | 'progress';

type GNode = GraphNode & { x?: number; y?: number; z?: number; vz?: number };
type GLink = Omit<GraphLink, 'source' | 'target'> & { source: string | GNode; target: string | GNode };

interface NodeObj {
  group: Group;
  mesh: Mesh<BufferGeometry, MeshLambertMaterial>;
  ring?: Sprite;
  open?: Sprite;
  label?: Object3D;
  live: LiveState | null;
  radius: number;
  from?: Color;
  to: Color;
  t0: number;
}

/** His physics, as his defaults set it. */
const PHYSICS = { charge: -185, linkDistance: 72, linkStrength: 0.42, tierSeparation: 100, zStrength: 0.35, speed: 2.5 };
const LINK_OPACITY = 0.35;
const LINK_WIDTH = 0.5;
/** The camera starts level with the middle tiers, Z up, so expert 3 reads as the top of the map. */
const HOME = { pos: { x: 260, y: -560, z: 160 }, look: { x: 0, y: 0, z: 0 } };
const FADE_MS = 600;
const FIT_AFTER_TICKS = 80;
/** The layout's ticks before it stops: then it never moves again until the data changes. */
export const COOLDOWN_TICKS = 300;
/** The time a camera move takes, and the quiet after the pointer last moved, before the render loop may sleep. */
const FOCUS_MS = 1000;
const FIT_MS = 800;
const IDLE_MS = 1500;
const cancelFrame = (id: number) => {
  if (id && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const endId = (e: unknown) => (typeof e === 'object' && e !== null ? String((e as { id: unknown }).id) : String(e));

/** The app's tokens, read from the page (the theme follows the system until a look is stored). */
function readPalette(): Palette {
  const css = typeof getComputedStyle === 'function' ? getComputedStyle(document.documentElement) : null;
  return Object.fromEntries(PALETTE_TOKENS.map((t) => [t, css?.getPropertyValue(t).trim() || '#808080'])) as Palette;
}
/** His look in the app's tokens (graph-colours.ts, where each graphic colour is held to 3:1 against the canvas). */
const coloursOf: (p: Palette) => GraphColours = graphColours;

/** A ring drawn once on a canvas, for a sprite that always faces the camera: one shape for each state, never colour alone. */
function ringTexture(kind: Ring | 'open', colour: string): Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  if (g) {
    g.strokeStyle = colour;
    g.lineCap = 'round';
    const w = kind === 'open' ? 8 : RING_WIDTH[kind] * 5;
    g.lineWidth = w;
    if (kind === 'dashed') g.setLineDash([16, 12]);
    g.beginPath();
    g.arc(64, 64, 58 - w / 2, 0, Math.PI * 2);
    g.stroke();
    if (kind === 'double') {
      g.lineWidth = RING_WIDTH.thin * 5;
      g.beginPath();
      g.arc(64, 64, 58 - w - 10, 0, Math.PI * 2);
      g.stroke();
    }
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export interface Graph3DOptions {
  reducedMotion: boolean;
  onNodeClick: (id: string, kind: NodeKind) => void;
  onHover: (id: string | null) => void;
  /** Turning started or stopped, whoever stopped it. */
  onRotate?: (on: boolean) => void;
}

export class Graph3D {
  /** True when this browser can give the graph a WebGL 2 context (three r163 and later draw WebGL 2 only). */
  static supported(): boolean {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') as WebGL2RenderingContext | null;
      if (!gl) return false;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return true;
    } catch {
      return false;
    }
  }

  private fg: ForceGraph3DInstance;
  private colours = coloursOf(readPalette());
  private nodes: GNode[] = [];
  private byId = new Map<string, GNode>();
  private objs = new Map<string, NodeObj>();
  private live: LiveLayer = NO_LIVE;
  private mode: GraphMode = 'tiers';
  private shownIds: ReadonlySet<string> | null = null;
  private openId: string | null = null;
  private sphere = new SphereGeometry(1, 16, 12);
  private box = new BoxGeometry(1.5, 1.5, 1.5);
  private rings = new Map<string, SpriteMaterial>();
  /** The shape each ring material draws, so the test hook can report what is drawn, not what the data says. */
  private ringKind = new Map<SpriteMaterial, Ring | 'open'>();
  private fadeRaf = 0;
  private rotateRaf = 0;
  private rotating = false;
  private ro: ResizeObserver | null = null;
  private settled = false;
  private ticks = 0;
  private sleeping = false;
  private busyUntil = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private wake = () => this.awake(IDLE_MS);
  private disposed = false;

  private host: HTMLElement;
  private opts: Graph3DOptions;

  constructor(host: HTMLElement, opts: Graph3DOptions) {
    this.host = host;
    this.opts = opts;
    const c = this.colours;
    this.fg = ForceGraph3D({ controlType: 'trackball' })(host)
      .backgroundColor(c.bg)
      .showNavInfo(false)
      .nodeId('id')
      .nodeThreeObject((n: object) => this.objs.get((n as GNode).id)?.group ?? new Group())
      .nodeThreeObjectExtend(false)
      .nodeLabel((n: object) => this.label(n as GNode))
      .linkColor((l: object) => (this.linkLive(l as GLink) ? this.colours.lit : this.colours.link))
      .linkOpacity(LINK_OPACITY)
      .linkWidth(LINK_WIDTH)
      .linkVisibility((l: object) => this.linkShown(l as GLink))
      .linkDirectionalParticles((l: object) => this.particles(l as GLink))
      .linkDirectionalParticleWidth(2)
      .linkDirectionalParticleColor(() => this.colours.lit)
      // A drag always turns the graph: a place is never dragged out of its tier.
      .enableNodeDrag(false)
      // Under reduced motion the layout is run before the first frame, and one tick then draws it where it settled (the library
      // moves its objects only on a tick it runs, so none would leave every node at the origin).
      .cooldownTicks(opts.reducedMotion ? 1 : COOLDOWN_TICKS)
      .warmupTicks(opts.reducedMotion ? COOLDOWN_TICKS : 0)
      .onEngineTick(() => {
        // Frame the whole map once it has spread out, the first time only: after that the camera is the learner's.
        if (++this.ticks === FIT_AFTER_TICKS) this.fit();
      })
      .onEngineStop(() => {
        if (!this.settled && this.ticks < FIT_AFTER_TICKS) this.fit();
        this.settled = true;
        this.awake(this.opts.reducedMotion ? 0 : FIT_MS);
      })
      .onNodeHover((n: object | null) => {
        const id = n ? (n as GNode).id : null;
        this.opts.onHover(id !== null && this.shown(id) ? id : null);
      })
      .onNodeClick((n: object) => {
        const node = n as GNode;
        if (!this.shown(node.id)) return;
        this.focusNode(node.id);
        this.opts.onNodeClick(node.id, node.kind);
      });
    this.fg.camera().up.set(0, 0, 1); // Z up: the tiers stack top to bottom on screen
    this.fg.d3Force('tier', this.tierForce() as never);
    this.applyPhysics();
    this.fg.cameraPosition(HOME.pos, HOME.look, 0);
    if (typeof ResizeObserver === 'function') {
      this.ro = new ResizeObserver(() => {
        const { width, height } = host.getBoundingClientRect();
        if (width > 0 && height > 0) this.fg.width(width).height(height);
        this.awake(0);
      });
      this.ro.observe(host);
    }
    for (const t of ['pointermove', 'pointerdown', 'wheel', 'touchstart'] as const) host.addEventListener(t, this.wake, { passive: true });
  }

  /** The canvas the library draws on. */
  get canvas(): HTMLCanvasElement {
    return this.fg.renderer().domElement;
  }

  /** Pulls each node toward its tier's height (his tier-separation force). */
  private tierForce() {
    let nodes: GNode[] = [];
    const force = (alpha: number) => {
      const k = PHYSICS.zStrength * Math.max(alpha, 0.05);
      const sep = PHYSICS.tierSeparation / 100;
      for (const n of nodes) {
        if (n.z === undefined) continue;
        n.vz = (n.vz ?? 0) + (TIER_Z[n.tier] * sep - n.z) * k;
      }
    };
    force.initialize = (ns: object[]) => {
      nodes = ns as GNode[];
    };
    return force;
  }
  private applyPhysics() {
    (this.fg.d3Force('charge') as unknown as { strength(v: number): unknown } | undefined)?.strength(PHYSICS.charge);
    const link = this.fg.d3Force('link') as unknown as { distance(v: number): { strength(v: number): unknown } } | undefined;
    link?.distance(PHYSICS.linkDistance).strength(PHYSICS.linkStrength);
    this.fg.d3VelocityDecay(Math.min(0.95, Math.max(0.05, 1 - PHYSICS.speed / 10)));
  }

  /** The name on hover, and in the progress look the state's word: the panel names it too, for a touch with no hover. */
  private label(n: GNode): string {
    const word = this.mode === 'progress' ? progressLook(n).word : null;
    return `<div data-graph-tip=""><strong>${esc(n.name)}</strong>${word ? `<span>${esc(word)}</span>` : ''}</div>`;
  }
  private shown(id: string) {
    return this.byId.has(id) && (this.shownIds === null || this.shownIds.has(id));
  }
  private linkShown(l: GLink) {
    return this.shown(endId(l.source)) && this.shown(endId(l.target));
  }
  private linkLive(l: GLink) {
    return this.live.links.has(linkKey(endId(l.source), endId(l.target)));
  }
  private particles(l: GLink) {
    return !this.opts.reducedMotion && this.linkLive(l) && this.linkShown(l) ? 4 : 0;
  }
  private anyParticles() {
    if (this.opts.reducedMotion || this.live.links.size === 0) return false;
    return [...this.live.links].some((k) => {
      const [a, b] = k.split('\u0000');
      return this.shown(a) && this.shown(b);
    });
  }

  private baseColour(n: GNode): string {
    const c = this.colours;
    if (this.mode === 'tiers') return c.tier[n.tier];
    if (n.kind === 'topic') return c.topic;
    return progressLook(n).lantern ? c.lantern : c.plain;
  }

  setData(g: { nodes: GraphNode[]; links: GraphLink[] }): void {
    // The library moves nodes (x, y, z) and swaps a link's ends for node objects: it is given copies.
    this.nodes = g.nodes.map((n) => ({ ...n }));
    this.byId = new Map(this.nodes.map((n) => [n.id, n]));
    const links: GLink[] = g.links.filter((l) => this.byId.has(l.source) && this.byId.has(l.target)).map((l) => ({ ...l }));
    for (const o of this.objs.values()) this.disposeObj(o);
    this.objs.clear();
    for (const n of this.nodes) this.objs.set(n.id, this.makeObj(n));
    this.paint(true);
    this.settled = false;
    this.ticks = 0;
    this.fg.graphData({ nodes: this.nodes, links });
    this.awake(0);
  }

  private makeObj(n: GNode): NodeObj {
    const radius = Math.cbrt(n.kind === 'topic' ? 0.8 : 1.2) * 4;
    const colour = new Color(this.baseColour(n));
    const mesh = new Mesh<BufferGeometry, MeshLambertMaterial>(n.kind === 'topic' ? this.box : this.sphere, new MeshLambertMaterial({ color: colour.clone(), transparent: true, opacity: 0.92 }));
    mesh.scale.setScalar(radius);
    const group = new Group();
    group.add(mesh);
    return { group, mesh, live: null, radius, to: colour, t0: 0 };
  }

  private disposeObj(o: NodeObj) {
    o.mesh.material.dispose();
    if (o.label) this.disposeLabel(o.label);
  }

  /** A name label is a sprite with its own canvas texture: free both. */
  private disposeLabel(label: Object3D) {
    label.removeFromParent();
    const m = (label as Sprite).material as SpriteMaterial | undefined;
    m?.map?.dispose();
    m?.dispose?.();
  }

  /** A ring's material, made once for each shape and colour and shared. */
  private ringMaterial(kind: Ring | 'open', colour: string): SpriteMaterial {
    const key = `${kind}:${colour}`;
    let m = this.rings.get(key);
    if (!m) {
      m = new SpriteMaterial({ map: ringTexture(kind, colour), transparent: true, depthWrite: false });
      this.rings.set(key, m);
      this.ringKind.set(m, kind);
    }
    return m;
  }

  setMode(mode: GraphMode): void {
    this.mode = mode;
    this.paint(true);
    this.fg.nodeLabel((n: object) => this.label(n as GNode));
    this.awake(0);
  }

  /** The places the map's origin filter shows: the others are dimmed almost out, with their links, and cannot be chosen. */
  setShown(shown: ReadonlySet<string>): void {
    this.shownIds = shown;
    this.paint(true);
    this.fg.linkVisibility((l: object) => this.linkShown(l as GLink)).linkDirectionalParticles((l: object) => this.particles(l as GLink));
    this.awake(0);
  }

  /** The place whose panel is open: ringed in the accent. */
  setOpen(id: string | null): void {
    this.openId = id;
    this.paint(true);
    this.awake(0);
  }

  /** Show the live layer: where the mentor is. */
  setLive(live: LiveLayer): void {
    this.live = live;
    this.paint(this.opts.reducedMotion);
    // Re-set the link accessors so the library re-reads particles and colours for the live links.
    this.fg.linkColor(this.fg.linkColor()).linkDirectionalParticles((l: object) => this.particles(l as GLink));
    this.awake(this.opts.reducedMotion ? 0 : FADE_MS);
  }

  /** Colour, size and marks of every node from its look, the filter, the open place and the live layer. */
  private paint(instant: boolean) {
    const c = this.colours;
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    for (const n of this.nodes) {
      const o = this.objs.get(n.id);
      if (!o) continue;
      const live = this.live.nodes.get(n.id) ?? null;
      const target = new Color(live === 'active' ? c.lit : live === 'lit' ? c.history : this.baseColour(n));
      const m = o.mesh.material;
      m.opacity = this.shown(n.id) ? 0.92 : 0.05;
      m.emissive.set(live === 'active' ? c.lit : '#000000').multiplyScalar(live === 'active' ? 0.45 : 1);
      o.mesh.scale.setScalar(o.radius * (live === 'active' ? 1.35 : 1));
      if (!o.to.equals(target) || instant) {
        o.from = m.color.clone();
        o.to = target;
        o.t0 = now;
        if (instant) {
          m.color.copy(target);
          o.from = undefined;
        }
      }
      o.live = live;
      // The state's ring, in the progress look only.
      const look = this.mode === 'progress' ? progressLook(n) : { ring: null, lantern: false };
      if (look.ring) {
        const mat = this.ringMaterial(look.ring, look.lantern ? c.ink : c.muted);
        if (!o.ring) {
          o.ring = new Sprite(mat);
          o.group.add(o.ring);
        }
        o.ring.material = mat;
        o.ring.visible = this.shown(n.id);
        o.ring.scale.setScalar(o.radius * 3.2);
      } else if (o.ring) o.ring.visible = false;
      // The open place.
      const open = this.openId === n.id;
      if (open && !o.open) {
        o.open = new Sprite(this.ringMaterial('open', c.accent));
        o.group.add(o.open);
      }
      if (o.open) {
        o.open.material = this.ringMaterial('open', c.accent);
        o.open.visible = open;
        o.open.scale.setScalar(o.radius * 4.2);
      }
      // The active habit's name hangs above it, ink on the sheet.
      if (live === 'active' && !o.label) {
        const t = new SpriteText(n.name, 5, c.ink);
        t.backgroundColor = c.bg;
        t.padding = 1.5;
        t.borderRadius = 2;
        t.position.set(0, 0, o.radius * 1.35 + 7);
        o.label = t;
        o.group.add(t);
      } else if (live !== 'active' && o.label) {
        this.disposeLabel(o.label);
        o.label = undefined;
      }
    }
    if (!instant) this.fade();
  }

  private fade() {
    if (this.fadeRaf || typeof requestAnimationFrame !== 'function') return;
    const step = () => {
      const now = performance.now();
      let running = false;
      for (const o of this.objs.values()) {
        if (!o.from) continue;
        const k = Math.min(1, (now - o.t0) / FADE_MS);
        o.mesh.material.color.copy(o.from).lerp(o.to, k);
        if (k < 1) running = true;
        else o.from = undefined;
      }
      this.fadeRaf = running ? requestAnimationFrame(step) : 0;
    };
    this.fadeRaf = requestAnimationFrame(step);
  }

  /** The theme changed: every colour again, at once. */
  recolour(): void {
    this.colours = coloursOf(readPalette());
    this.fg.backgroundColor(this.colours.bg);
    for (const o of this.objs.values()) if (o.label) {
      this.disposeLabel(o.label);
      o.label = undefined;
    }
    this.paint(true);
    this.fg.linkColor(this.fg.linkColor());
    this.awake(0);
  }

  get autoRotating(): boolean {
    return this.rotating;
  }

  /** Orbit the camera slowly around the map. Never under reduced motion. */
  setAutoRotate(on: boolean): void {
    if (this.opts.reducedMotion) on = false;
    const was = this.rotating;
    this.rotating = on;
    // Told whenever turning starts or stops, from here or from inside (a click, a focus or reset stops it), so a control's label
    // always says what the graph is doing.
    if (was !== on && !this.disposed) this.opts.onRotate?.(on);
    cancelFrame(this.rotateRaf);
    this.rotateRaf = 0;
    if (!on || typeof requestAnimationFrame !== 'function') {
      this.awake(0);
      return;
    }
    this.awake(0);
    // Orbit around the Z (tier) axis, keeping the camera's height: the tiers stay level as it turns.
    const p = this.fg.cameraPosition();
    let angle = Math.atan2(p.x, -p.y);
    const dist = Math.max(250, Math.hypot(p.x, p.y));
    const z = p.z;
    const spin = () => {
      angle += 0.003;
      this.fg.cameraPosition({ x: dist * Math.sin(angle), y: -dist * Math.cos(angle), z });
      this.rotateRaf = requestAnimationFrame(spin);
    };
    this.rotateRaf = requestAnimationFrame(spin);
  }

  /** Back to the starting angle, with the whole map in view (M80). */
  reset(): void {
    this.setAutoRotate(false);
    this.fg.cameraPosition(HOME.pos, HOME.look, 0);
    this.fit();
  }

  private fit() {
    if (this.rotating) return;
    this.fg.zoomToFit(this.opts.reducedMotion ? 0 : FIT_MS, 24);
    this.awake(this.opts.reducedMotion ? 0 : FIT_MS);
  }

  /** Bring a node to the front of the camera: it moves there, or under reduced motion jumps. */
  focusNode(id: string): void {
    const n = this.byId.get(id);
    if (!n || n.x === undefined || n.y === undefined || n.z === undefined) return;
    this.setAutoRotate(false);
    const ms = this.opts.reducedMotion ? 0 : FOCUS_MS;
    this.fg.cameraPosition({ x: n.x + 120, y: n.y - 180, z: n.z + 40 }, { x: n.x, y: n.y, z: n.z }, ms);
    this.awake(ms);
  }

  /** What a node shows now (a test hook). */
  nodeState(id: string): { live: LiveState | null; mode: GraphMode; ring: string | null; visible: boolean } {
    const o = this.objs.get(id);
    const n = this.byId.get(id);
    if (!o || !n) throw new Error(`no node ${id}`);
    // The state's ring as drawn: a visible sprite in the node's own object, and the shape its material was made for.
    const sprite = o.ring;
    const drawn = sprite && sprite.visible && sprite.parent === o.group ? (this.ringKind.get(sprite.material as SpriteMaterial) ?? null) : null;
    return { live: o.live, mode: this.mode, ring: drawn === 'open' ? null : drawn, visible: o.mesh.material.opacity > 0.5 };
  }

  /** The shown places' screen positions in the canvas's CSS px, nearest first, leaving out one another place stands in front of. */
  screenPositions(): { id: string; kind: NodeKind; x: number; y: number }[] {
    const cam = this.fg.camera().position;
    const out: { id: string; kind: NodeKind; x: number; y: number; d: number; r: number }[] = [];
    for (const n of this.nodes) {
      if (!this.shown(n.id) || n.x === undefined || n.y === undefined || n.z === undefined) continue;
      const p = this.fg.graph2ScreenCoords(n.x, n.y, n.z);
      const o = this.objs.get(n.id)!;
      const edge = this.fg.graph2ScreenCoords(n.x + o.radius, n.y, n.z);
      const d = Math.hypot(cam.x - n.x, cam.y - n.y, cam.z - n.z);
      out.push({ id: n.id, kind: n.kind, x: p.x, y: p.y, d, r: Math.max(2, Math.hypot(edge.x - p.x, edge.y - p.y)) });
    }
    out.sort((a, b) => a.d - b.d);
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    return out
      .filter((p, i) => p.x > 8 && p.y > 8 && p.x < w - 8 && p.y < h - 8 && out.slice(0, i).every((q) => Math.hypot(q.x - p.x, q.y - p.y) > (q.r + p.r) * 1.6 + 6))
      .map(({ id, kind, x, y }) => ({ id, kind, x, y }));
  }

  /** Whether the layout has stopped. */
  get layoutSettled(): boolean {
    return this.settled;
  }

  /**
   * The render loop runs while something moves: the layout, a camera move (`ms` more), a fade, particles, turning, and for a while
   * after the pointer; then it sleeps, and an idle map draws nothing.
   */
  private awake(ms: number) {
    if (this.disposed) return;
    const now = typeof performance !== 'undefined' ? performance.now() : 0;
    this.busyUntil = Math.max(this.busyUntil, now + ms);
    if (this.sleeping) {
      this.sleeping = false;
      this.fg.resumeAnimation();
    }
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.maybeSleep(), Math.max(IDLE_MS, this.busyUntil - now + 50));
  }
  private maybeSleep() {
    this.idleTimer = null;
    if (this.disposed) return;
    const now = performance.now();
    if (!this.settled || this.rotating || this.fadeRaf || this.anyParticles() || now < this.busyUntil) {
      this.idleTimer = setTimeout(() => this.maybeSleep(), Math.max(200, this.busyUntil - now + 50));
      return;
    }
    this.sleeping = true;
    this.fg.pauseAnimation();
  }
  /** Whether the render loop is paused (a test hook). */
  get asleep(): boolean {
    return this.sleeping;
  }

  dispose(): void {
    this.disposed = true;
    this.setAutoRotate(false);
    cancelFrame(this.fadeRaf);
    this.fadeRaf = 0;
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.ro?.disconnect();
    for (const t of ['pointermove', 'pointerdown', 'wheel', 'touchstart'] as const) this.host.removeEventListener(t, this.wake);
    for (const o of this.objs.values()) this.disposeObj(o);
    this.sphere.dispose();
    this.box.dispose();
    for (const m of this.rings.values()) {
      m.map?.dispose();
      m.dispose();
    }
    this.rings.clear();
    // The library's own destructor only pauses its loop and empties the data: release the GL context and the controls' listeners
    // here, or each opening of the 3D view would leave a live context behind.
    this.fg._destructor();
    (this.fg.controls() as { dispose?: () => void } | undefined)?.dispose?.();
    const renderer = this.fg.renderer();
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement?.remove();
    }
    this.host.replaceChildren();
  }
}
