// The learner's habit map: the build's layout (src/content/map-layout.ts) drawn as an SVG with one tab stop and roving focus,
// or as a list of buttons, or (where WebGL is, M3 Task 17) in 3D (Map3D.tsx, its own lazy chunk), filtered by each card's own origin. It reads the learner's habit records and nothing else, and it
// fetches nothing: the layout arrives through load-layout.ts. A habit's state is read from its record and never invented: a
// habit with no record is "Not met yet" (M18). A topic is deal knowledge and never shows a state.
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { MAP_ROW_ORDER, NODE_H, NODE_W, type MapLayout, type MapNode, type NodeKind, type Row } from '@/content/map-layout';
import type { HabitRecord, HabitState } from '@/engine/progress';
import {
  AI_READING_LINE,
  FILTER_AI,
  FILTER_ALL,
  FILTER_EXPERT,
  FILTER_GROUP,
  FILTER_RESEARCH,
  LAYER_EXPERT,
  LAYER_GENERAL,
  MAP_HEADING,
  MAP_HINT,
  MAP_LABEL,
  TOPIC_BAND,
  TOPIC_NODE_LABEL,
  VIEW_LIST,
  VIEW_MAP,
} from '@/ui/copy-batch-5';
import { MAP_3D_FAILED, MAP_FILTER_EMPTY, VIEW_3D } from '@/ui/copy-batch-7';
import { LIVE_NOW } from '@/ui/copy-batch-8';
import { FULL_NAME } from '@/ui/copy-batch-11';
import type { LiveLayer } from './live';
import { FOCUS } from '@/ui/focus';
import { cssOf, LABEL_SIZE, LANTERN_FILL, met, NAME_CHARS, NAME_SIZE, OUTLINE, ROW_LABEL, STATE_SIZE, stateLabel, TOPIC_CHARS, wrap, type Bg, type Shown } from './map-look';
// The 3D view and its library (`three`) come through load-map3d.ts: a chunk of their own, fetched from the app's own origin only
// when the 3D view opens, and fetched again at the next opening if it could not be.
import { loadedMap3D, loadMap3D } from './load-map3d';
import { CANVAS_HEIGHT, glHasFailed, readEnv, recordGlFailure, reducedMotion, rememberedView, rememberView, use3D, type MapView } from './use-3d';


/** Where the map was opened from, so its way back returns there. `replay`: a habit chosen on the replay (Task 9). */
export type MapFrom =
  | { name: 'home' }
  | { name: 'explain' }
  | { name: 'reflect'; sessionId: string }
  | { name: 'finished'; sessionId: string }
  | { name: 'replay' };

/** The time between one numbered place's arrival and the next, on the replay's opening (seconds). */
export const ORDER_STEP_S = 0.35;

type Origin = MapNode['origin'];
type Filter = 'all' | Origin;
const FILTERS: readonly { id: Filter; label: string }[] = [
  { id: 'all', label: FILTER_ALL },
  { id: 'expert_work', label: FILTER_EXPERT },
  { id: 'research', label: FILTER_RESEARCH },
  { id: 'model_drafted', label: FILTER_AI },
];

/** The ways the map can be shown: the flat map and the list always, the 3D view (M3 Task 17) only where WebGL is. */
export type { MapView };
const VIEWS: readonly { id: MapView; label: string }[] = [
  { id: 'map', label: VIEW_MAP },
  { id: 'list', label: VIEW_LIST },
  { id: '3d', label: VIEW_3D },
];
/**
 * The first view: below md the list; with the 3D view the default (WebGL, motion allowed, wide), the 3D view, or what the learner
 * chose over it earlier this page session; else the flat map.
 */
function firstView(env: ReturnType<typeof readEnv>, flat: boolean): MapView {
  if (!env.wide) return 'list';
  return use3D(env).byDefault && !flat ? (rememberedView() ?? '3d') : 'map';
}

/**
 * What each kind of text the map draws is drawn in, and what it stands on. The drawing and the list take their colours from here, and
 * MAP_TEXT_PAIRS is made from it, so a colour changed below changes the pair that is checked. The drawing's frame and the page are
 * --sheet. HabitMap.test.tsx reads every SVG text of the flat map as drawn, with the shape under it, and holds each to MAP_TEXT_PAIRS
 * and 4.5:1 in both themes; tokens.test.ts holds every pair to TEXT_PAIRS.
 */
export const MAP_DRAWN = {
  /** The drawing's band and layer labels, on the frame. */
  bandLabel: { fg: '--muted', bg: '--sheet' },
  /** A habit's name and state, not met yet or with no evidence shown, on its place; the list's buttons and the page's own lines. */
  habit: { fg: '--ink', bg: '--sheet' },
  /** A habit met or beyond: the lantern fill, in the drawing and on the list's state. */
  met: { fg: '--ink', bg: LANTERN_FILL },
  /** A topic's name, on its place and its list button. */
  topic: { fg: '--ink', bg: '--margin' },
  /** The replay's order number, on its disc; and the pressed view. */
  onAccent: { fg: '--sheet', bg: '--accent' },
  /** The hint, the list's tier headings and a state not met yet in the list. */
  quiet: { fg: '--muted', bg: '--sheet' },
  /** A view not pressed. */
  view: { fg: '--accent', bg: '--sheet' },
} as const satisfies Record<string, { fg: string; bg: Bg }>;

/** Every text and background pair the map draws, made from MAP_DRAWN (each pair once); tokens.test.ts holds each to 4.5:1 in both themes. */
export const MAP_TEXT_PAIRS: [fg: string, bg: Bg][] = Object.values(MAP_DRAWN)
  .map(({ fg, bg }): [string, Bg] => [fg, bg])
  .filter(([fg, bg], i, all) => all.findIndex(([f, b]) => f === fg && cssOf(b) === cssOf(bg)) === i);
/** A place's name as the drawing shows it: at most two lines, shortened with an ellipsis when it does not fit (map-look.ts's wrap). */
export const drawnLines = (n: Pick<MapNode, 'name' | 'kind'>): string[] => wrap(n.name, n.kind === 'habit' ? NAME_CHARS : TOPIC_CHARS, 2);
/** Whether the drawing shortens a place's name: its drawn lines, run together, are not the whole name. */
export const isShortened = (n: Pick<MapNode, 'name' | 'kind'>): boolean => drawnLines(n).join(' ') !== n.name.trim().split(/\s+/).join(' ');

/**
 * A place's accessible name (its number aside). A name the drawing shows whole: the habit and its state, the habit alone, or M60.
 * A name the drawing shortens (the design session's ruling (a), M4 Task 9): its drawn form, then its state when one is shown, then
 * M138 and the full name, so the words drawn on the place are read first and in the drawn order (WCAG 2.5.3), and the whole name
 * is still said. M138 is never drawn.
 */
export function placeName(n: Pick<MapNode, 'name' | 'kind'>, state: Shown | null): string {
  const full = n.kind === 'topic' ? TOPIC_NODE_LABEL(n.name) : n.name;
  if (!isShortened(n)) return state === null || n.kind === 'topic' ? full : `${full}, ${stateLabel(state)}`;
  const parts = [drawnLines(n).join(' ')];
  if (state !== null && n.kind === 'habit') parts.push(stateLabel(state));
  return `${parts.join(', ')}, ${FULL_NAME} ${full}`;
}

/** The room above the first band for its label. */
const LABEL_ROOM = 30;
const ARROWS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] as const;
type Arrow = (typeof ARROWS)[number];
const isArrow = (k: string): k is Arrow => (ARROWS as readonly string[]).includes(k);

/**
 * Where an arrow key moves focus from `from`, among the `shown` nodes. Left and Right move along the node's row (its band) in
 * reading order, left to right and then onto the band's next line. Up and Down move to the nearest shown line above or below,
 * whichever band it is in (the topic band included), and to the node on it nearest across (the left one on a tie). At an edge,
 * or from a node the layout does not hold, it stays put: it returns `from`.
 */
export function nextFocus(layout: MapLayout, shown: ReadonlySet<string>, from: string, key: Arrow): string {
  const at = layout.nodes.find((n) => n.id === from);
  if (!at) return from;
  const live = layout.nodes.filter((n) => n === at || shown.has(n.id));
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const row = live.filter((n) => n.row === at.row).sort((a, b) => a.y - b.y || a.x - b.x);
    return row[row.indexOf(at) + (key === 'ArrowRight' ? 1 : -1)]?.id ?? from;
  }
  const down = key === 'ArrowDown';
  const ys = live.map((n) => n.y).filter((y) => (down ? y > at.y : y < at.y));
  if (ys.length === 0) return from;
  const y = down ? Math.min(...ys) : Math.max(...ys);
  const line = live.filter((n) => n.y === y).sort((a, b) => Math.abs(a.x - at.x) - Math.abs(b.x - at.x) || a.x - b.x);
  return line[0].id;
}

/**
 * The map's tab stop once a filter shows only `shown`: `active` if it is still shown, else the next shown node in the map's
 * order after it, else the nearest shown one before it; null when nothing is shown (focus then stays on the filter).
 */
function stopAfterFilter(layout: MapLayout, shown: ReadonlySet<string>, active: string | null): string | null {
  if (active !== null && shown.has(active)) return active;
  const i = layout.nodes.findIndex((n) => n.id === active);
  const after = layout.nodes.slice(i + 1).find((n) => shown.has(n.id));
  const before = [...layout.nodes.slice(0, Math.max(0, i))].reverse().find((n) => shown.has(n.id));
  return (after ?? before)?.id ?? null;
}

export function HabitMap({
  layout,
  records,
  focus,
  highlight,
  animate = false,
  onAnimated,
  takeFocus = true,
  openId,
  onOpen,
  heading = true,
  afterHeading,
  live,
  now,
  onGraph,
}: {
  /** Drawn right after the map's heading, before anything else: the map screen's one Back, so it is the first control at the top. */
  afterHeading?: ReactNode;
  /** Told whether the 3D graph is the view shown (its chunk arrived, and it is drawing), each time that changes. */
  onGraph?: (shown: boolean) => void;
  /**
   * Where the mentor is (Task 18): a session's or its replay's live layer, drawn on the 3D view. With it, a highlight no longer sends
   * the map to the flat view first.
   */
  live?: LiveLayer;
  /** The habit being worked now, said in words (M92) wherever the 3D view is not shown: the flat map numbers the chain, this names the place. */
  now?: string;
  layout: MapLayout;
  /**
   * The learner's records: [] means none, and every habit then reads "Not met yet". null is Q7's no-evidence mode (the explainer
   * and the about page, for a visitor): no habit shows a state at all, as a topic does not, and each is named by its name only.
   */
  records: HabitRecord[] | null;
  /** A habit or topic to open at: it takes focus when the map is shown. */
  focus?: string;
  /**
   * The replay's chain (Task 9); habits only. Each is drawn with its order number (an order, not a rank) on the flat map and in the
   * list, and says it first to a screen reader. The 3D view does not number it. With a highlight the map opens on the flat map
   * where the 3D view would be its default, so the chain is seen numbered; the 3D view stays offered.
   */
  highlight?: { id: string; order: number }[];
  /**
   * The flat map's numbers arrive one after another, in order (motion.css's `pop`, which runs once and never under reduced motion).
   * The caller sets it only on opening, and only when motion is welcome, and clears it once `onAnimated` (the last number has
   * arrived, or the learner changed the view or the filter) is told: a later render never plays it again.
   */
  animate?: boolean;
  onAnimated?: () => void;
  /** Whether the map takes focus as it is shown (its place, else its heading). False where the screen around it has its own heading that does. */
  takeFocus?: boolean;
  /**
   * The place whose panel is open (Task 5), if any. It is the map's tab stop, a topic's lines are drawn while its panel is open,
   * and when the panel closes (this goes back to undefined) focus returns to it, scrolled into view in the frame.
   */
  openId?: string;
  onOpen: (id: string, kind: NodeKind) => void;
  /**
   * Whether the map draws its own heading (M4). False inside a page that names the map with a heading of its own (the explainer,
   * Task 10), where `takeFocus` is false too.
   */
  heading?: boolean;
}) {
  const [filter, setFilter] = useState<Filter>('all');
  // Read once, as the map opens: WebGL, reduced motion and the md breakpoint.
  const [env] = useState(readEnv);
  // A 3D view that could not draw is no longer offered, here or on any map opened later this page session (use-3d.ts keeps it).
  const [glFailed, setGlFailed] = useState(glHasFailed);
  const offered3D = use3D(env).offered && !glFailed;
  // A chain to number opens on the flat map, unless the map shows a live layer (Task 18): the 3D view plays it, where it is the default.
  const [view, setView] = useState<MapView>(() => firstView(env, live === undefined && (highlight ?? []).length > 0));
  // The 3D view handed over to the flat map (its chunk could not be loaded, or it could not draw): M86 says so above the map, until
  // the learner picks a view again or the 3D view loads on a retry.
  const [fellBack, setFellBack] = useState(false);
  /** The opening's arrival is over once the learner changes the view or the filter: a place drawn again never pops again. */
  const settle = () => {
    if (animate) onAnimated?.();
  };
  const chooseView = (v: MapView) => {
    settle();
    // A choice made over the 3D default is kept for the page session, in memory only.
    if (use3D(env).byDefault) rememberView(v);
    setFellBack(false);
    setView(v);
  };
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const toFlat = () => {
    setView((v) => (v === '3d' ? 'map' : v));
    setFellBack(true);
  };
  const glFailure = () => {
    recordGlFailure();
    setGlFailed(true);
    toFlat();
  };
  // The 3D view's module: at hand if it already arrived, else fetched when the 3D view is shown. A chunk that cannot be fetched
  // shows the flat map, and the 3D view stays offered: pressing it again tries again.
  const [map3D, setMap3D] = useState(loadedMap3D);
  useEffect(() => {
    if (view !== '3d' || !offered3D || map3D) return;
    let live = true;
    loadMap3D().then(
      (m) => {
        if (!live) return;
        setMap3D(m);
        setFellBack(false);
      },
      (e: unknown) => {
        console.warn('The 3D view could not be fetched; the flat map is shown.', e);
        if (live) toFlat();
      },
    );
    return () => {
      live = false;
    };
  }, [view, offered3D, map3D]);
  // Whether the 3D graph is what is shown: its view chosen, offered, and its chunk arrived. A view that cannot draw hands over to the
  // flat map (glFailure), so this turns false again.
  const graphShown = view === '3d' && offered3D && map3D !== null;
  useEffect(() => {
    onGraph?.(graphShown);
  }, [graphShown]);
  const byId = useMemo(() => new Map(layout.nodes.map((n) => [n.id, n])), [layout]);
  const [active, setActive] = useState<string | null>(() => (focus !== undefined && byId.has(focus) ? focus : null));
  const [focused, setFocused] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const nodeRefs = useRef(new Map<string, SVGGElement>());
  const cardRefs = useRef(new Map<string, HTMLButtonElement>());
  const captionRef = useRef<HTMLParagraphElement>(null);
  const radioName = `map-filter-${useId()}`;

  const states = useMemo(() => {
    const m = new Map<string, HabitState>();
    for (const r of records ?? []) if (byId.get(r.habit)?.kind === 'habit') m.set(r.habit, r.state);
    return m;
  }, [records, byId]);
  /** A habit's state; null for a topic, and for every habit in no-evidence mode (records null). */
  const stateOf = (n: MapNode): Shown | null => (n.kind === 'habit' && records !== null ? (states.get(n.id) ?? 'none') : null);
  /** A node's name as shown in the caption, whole: the habit and its state, the habit alone, or M60. */
  const labelOf = (n: MapNode): string => {
    if (n.kind === 'topic') return TOPIC_NODE_LABEL(n.name);
    const s = stateOf(n);
    return s === null ? n.name : `${n.name}, ${stateLabel(s)}`;
  };
  /** A place's name as read to a screen reader (placeName): with a shortened name, its drawn form first (ruling (a)). */
  const placeLabelOf = (n: MapNode): string => placeName(n, stateOf(n));
  const [hovered, setHovered] = useState<string | null>(null);
  const order = useMemo(() => new Map((highlight ?? []).filter((h) => byId.get(h.id)?.kind === 'habit').map((h) => [h.id, h.order])), [highlight, byId]);
  /** The last number to arrive: its end tells `onAnimated`. */
  const lastOrder = order.size > 0 ? Math.max(...order.values()) : null;
  /** A node's name for a screen reader: a numbered place says its number first. */
  const spokenOf = (n: MapNode): string => {
    const o = order.get(n.id);
    return o === undefined ? placeLabelOf(n) : `${o}. ${placeLabelOf(n)}`;
  };

  const shownFor = (f: Filter) => new Set(layout.nodes.filter((n) => f === 'all' || n.origin === f).map((n) => n.id));
  const shown = useMemo(() => shownFor(filter), [layout, filter]);
  const stop = active !== null && shown.has(active) ? active : (layout.nodes.find((n) => shown.has(n.id))?.id ?? null);

  // The map takes focus when it is shown: at the node or card it was opened at, else at its heading.
  useLayoutEffect(() => {
    if (!takeFocus) return;
    const at = focus !== undefined ? (nodeRefs.current.get(focus) ?? cardRefs.current.get(focus)) : undefined;
    (at ?? headingRef.current)?.focus({ preventScroll: false });
    // Once, as the map is shown; a later `focus` (a panel opened from it) does not move focus again.
  }, []);

  const chooseFilter = (f: Filter) => {
    settle();
    setFilter(f);
    // A node hidden while it is the tab stop hands the stop on to a shown one; focus stays on the filter the learner used.
    setActive(stopAfterFilter(layout, shownFor(f), active));
  };

  /**
   * Focus a place without the browser's own jump, then the least scroll that brings it into view inside the frame; smooth only
   * when motion is welcome (motion answers the key press, and none under reduced motion).
   */
  const bringTo = (el: SVGGElement | HTMLButtonElement | HTMLCanvasElement | null | undefined, focus: boolean) => {
    if (focus) el?.focus({ preventScroll: true });
    const behavior: ScrollBehavior = reducedMotion() ? 'auto' : 'smooth';
    // On the drawing, the place's own shape is scrolled into view, not its group: Firefox scrolls nothing for an SVG <g> (M4 Task 9,
    // prod-firefox's map spec), and scrolls for a shape as the other browsers do.
    const target = el instanceof SVGGElement ? (el.querySelector('[data-place-shape]') ?? el) : el;
    target?.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior });
    // Then the caption: the frame is shorter than the window by more than the caption, so with the caption in view the whole
    // frame is too, and the place just scrolled into the frame stays in sight.
    if (el instanceof SVGGElement) captionRef.current?.scrollIntoView?.({ block: 'nearest', behavior });
  };

  const onNodeKey = (n: MapNode) => (e: KeyboardEvent) => {
    if (isArrow(e.key)) {
      e.preventDefault();
      const to = nextFocus(layout, shown, n.id, e.key);
      if (to === n.id) return;
      setActive(to);
      bringTo(nodeRefs.current.get(to), true);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(n.id, n.kind);
    }
    // Escape belongs to the open panel (NodePanel), which has focus while it is open: it closes, and focus returns here (openId).
  };

  // A panel opened (or moved by one of its links) makes its place the tab stop and brings it into view; focus is the panel's.
  // When it closes, focus returns to its place, in the view shown; to the tab stop, or the heading, if a filter hides it.
  const wasOpen = useRef<string | undefined>(openId);
  /** An open place a filter hid: drawn once the filter is All again, then brought into view. */
  const pendingView = useRef<string | null>(null);
  // A place's own element in the view shown. The 3D view has one element for every place, its canvas (out of the tab order, but
  // focusable), so focus returns to it when a panel opened from it closes: never to nothing.
  const elOf = (id: string) => (view === 'map' ? nodeRefs.current.get(id) : view === 'list' ? cardRefs.current.get(id) : canvasRef.current);
  useLayoutEffect(() => {
    const was = wasOpen.current;
    wasOpen.current = openId;
    if (openId === was) return;
    if (openId !== undefined) {
      if (!byId.has(openId)) return;
      setActive(openId);
      // A link to a place the filter hides shows every place again, so the open place is drawn, and focus returns to it on close.
      if (!shown.has(openId)) {
        setFilter('all');
        pendingView.current = openId;
        return;
      }
      bringTo(elOf(openId), false);
      return;
    }
    if (was === undefined) return;
    const back = shown.has(was) ? elOf(was) : stop !== null ? elOf(stop) : undefined;
    if (back) bringTo(back, true);
    else headingRef.current?.focus({ preventScroll: true });
    // Only a change of the open place moves focus.
  }, [openId]);
  // Once the filter shown again has drawn the open place, it is brought into view (focus stays in its panel).
  useLayoutEffect(() => {
    const id = pendingView.current;
    if (id === null || !shown.has(id)) return;
    pendingView.current = null;
    bringTo(elOf(id), false);
  }, [shown]);

  const nodes = layout.nodes.filter((n) => shown.has(n.id));
  const habitCount = nodes.filter((n) => n.kind === 'habit').length;
  const topicCount = nodes.length - habitCount;
  // A topic's lines: while its panel is open, else while it has focus.
  const topicAt = (id: string | null | undefined) => (id != null && shown.has(id) && byId.get(id)?.kind === 'topic' ? byId.get(id)! : null);
  const focusedTopic = openId !== undefined ? topicAt(openId) : topicAt(focused);

  const drawing = (
    // The frame scrolls, both ways, never the page: the drawing is tall (the design session's ruling (a)), and the caption under the
    // frame stays in view while the frame scrolls.
    <div
      data-map-frame=""
      className="overflow-auto rounded"
      style={{ border: '1px solid var(--line)', background: cssOf(MAP_DRAWN.bandLabel.bg), maxHeight: 'min(calc(100vh - 8rem), 56rem)', overscrollBehavior: 'contain' }}
    >
      <svg
        role="group"
        aria-label={MAP_LABEL(habitCount, topicCount)}
        viewBox={`0 ${-LABEL_ROOM} ${layout.width} ${layout.height + LABEL_ROOM}`}
        style={{ display: 'block', width: '100%', minWidth: 720, height: 'auto' }}
        fontFamily="var(--font-ui)"
      >
        {layout.bands.map((b) => {
          const first = b.row === 'e3' || b.row === 'u3';
          return (
            <g key={b.row} data-band={b.row} aria-hidden="true">
              <text x={6} y={b.y - 11} fontSize={LABEL_SIZE} fill={cssOf(MAP_DRAWN.bandLabel.fg)} fontWeight={600}>
                {ROW_LABEL[b.row]}
              </text>
              {first && (
                <text x={layout.width - 6} y={b.y - 11} fontSize={LABEL_SIZE} fill={cssOf(MAP_DRAWN.bandLabel.fg)} fontWeight={700} textAnchor="end">
                  {b.row === 'e3' ? LAYER_EXPERT : LAYER_GENERAL}
                </text>
              )}
            </g>
          );
        })}
        {/* The expert habits' general moves, drawn lightly: on a wrapped band they cross. */}
        <g aria-hidden="true">
          {layout.links
            .filter((k) => shown.has(k.from) && shown.has(k.to))
            .map((k) => {
              const a = byId.get(k.from)!;
              const b = byId.get(k.to)!;
              return (
                <line
                  key={`${k.from}>${k.to}`}
                  data-link=""
                  data-from={k.from}
                  data-to={k.to}
                  x1={a.x}
                  y1={a.y + NODE_H / 2}
                  x2={b.x}
                  y2={b.y - NODE_H / 2}
                  stroke="var(--muted)"
                  strokeOpacity={0.3}
                  strokeWidth={1}
                />
              );
            })}
        </g>
        {focusedTopic && (
          <g aria-hidden="true">
            {focusedTopic.habits
              .filter((h) => shown.has(h))
              .map((h) => {
                const to = byId.get(h)!;
                return (
                  <line
                    key={h}
                    data-topic-line=""
                    data-from={focusedTopic.id}
                    data-to={h}
                    x1={focusedTopic.x}
                    y1={focusedTopic.y - NODE_H / 2}
                    x2={to.x}
                    y2={to.y + NODE_H / 2}
                    stroke="var(--accent)"
                    strokeWidth={1.75}
                  />
                );
              })}
          </g>
        )}
        {nodes.map((n) => {
          const s = stateOf(n);
          const habit = n.kind === 'habit';
          const label = spokenOf(n);
          const numbered = order.get(n.id);
          // A habit in no-evidence mode has a plain outline and no state, as a topic has none.
          const outline = s !== null ? OUTLINE[s] : { width: 1.25 };
          const nameLines = drawnLines(n);
          // Two name lines and the state line; a name on one line sits where the first would.
          const nameY = (i: number) => (s === null && nameLines.length === 1 ? NODE_H / 2 + 6 : 22 + i * 19);
          return (
            <g
              key={n.id}
              ref={(el) => {
                if (el) nodeRefs.current.set(n.id, el);
                else nodeRefs.current.delete(n.id);
              }}
              data-node={n.id}
              data-kind={n.kind}
              data-state={s ?? undefined}
              data-order={order.get(n.id)}
              className={s !== null ? `outline-${s}` : undefined}
              role="button"
              aria-label={label}
              tabIndex={stop === n.id ? 0 : -1}
              transform={`translate(${n.x - NODE_W / 2} ${n.y - NODE_H / 2})`}
              style={{ cursor: 'pointer', outline: 'none' }}
              onKeyDown={onNodeKey(n)}
              onClick={() => onOpen(n.id, n.kind)}
              onFocus={() => {
                setActive(n.id);
                setFocused(n.id);
                // The latest of focus and pointer is the one captioned: a keyboard move takes the caption back from a hover.
                setHovered(null);
              }}
              onBlur={() => setFocused((f) => (f === n.id ? null : f))}
              // Hover is taken from the pointer moving, not from a place scrolled under a pointer that stands still.
              onMouseMove={() => setHovered((h) => (h === n.id ? h : n.id))}
              onMouseLeave={() => setHovered((h) => (h === n.id ? null : h))}
            >
              <title>{label}</title>
              {focused === n.id && (
                <rect x={-4} y={-4} width={NODE_W + 8} height={NODE_H + 8} rx={habit ? 13 : 2} fill="none" stroke="var(--accent)" strokeWidth={2.5} />
              )}
              {habit ? (
                <>
                  <rect
                    data-outline=""
                    data-place-shape=""
                    width={NODE_W}
                    height={NODE_H}
                    rx={10}
                    fill={cssOf(met(s) ? MAP_DRAWN.met.bg : MAP_DRAWN.habit.bg)}
                    stroke={met(s) ? 'var(--ink)' : 'var(--muted)'}
                    strokeWidth={outline.width}
                    strokeDasharray={outline.dash}
                  />
                  {outline.double && (
                    <rect data-outline="" x={3.5} y={3.5} width={NODE_W - 7} height={NODE_H - 7} rx={7} fill="none" stroke="var(--ink)" strokeWidth={1.25} />
                  )}
                  {numbered !== undefined && (
                    // The replay's chain: a ring in the accent and the place's order number at its corner (MAP_DRAWN.onAccent).
                    // Read to a screen reader through the node's own name, so hidden here. It comes before the name in the
                    // document, as the number comes first in the node's name (WCAG 2.5.3, label in name: the words drawn on a place
                    // read in the same order within its name).
                    <g
                      data-order-badge=""
                      aria-hidden="true"
                      {...(animate ? { 'data-animate': '', className: 'pop' } : {})}
                      style={{
                        transformBox: 'fill-box',
                        transformOrigin: 'center',
                        ...(animate ? { animationDelay: `${(numbered - 1) * ORDER_STEP_S}s` } : {}),
                      }}
                      onAnimationEnd={animate && numbered === lastOrder ? () => onAnimated?.() : undefined}
                    >
                      <rect x={-3} y={-3} width={NODE_W + 6} height={NODE_H + 6} rx={12} fill="none" stroke="var(--accent)" strokeWidth={2} />
                      <circle cx={2} cy={2} r={13} fill={cssOf(MAP_DRAWN.onAccent.bg)} />
                      <text x={2} y={7} textAnchor="middle" fontSize={STATE_SIZE} fontWeight={700} fill={cssOf(MAP_DRAWN.onAccent.fg)}>
                        {numbered}
                      </text>
                    </g>
                  )}
                  {/* Between each drawn text, a space the drawing does not show (a text node of a group is never painted), so the
                      words drawn on the place read as words, as they do in its name, and not run together (WCAG 2.5.3). */}
                  {nameLines.map((l, i) => (
                    <Fragment key={i}>
                      {' '}
                      <text data-name-text="" x={NODE_W / 2} y={nameY(i)} textAnchor="middle" fontSize={NAME_SIZE} fontWeight={600} fill={cssOf(met(s) ? MAP_DRAWN.met.fg : MAP_DRAWN.habit.fg)}>
                        {l}
                      </text>
                    </Fragment>
                  ))}
                  {s !== null && (
                    <>
                      {' '}
                      <text data-state-text="" x={NODE_W / 2} y={61} textAnchor="middle" fontSize={STATE_SIZE} fill={cssOf(met(s) ? MAP_DRAWN.met.fg : MAP_DRAWN.habit.fg)}>
                        {stateLabel(s)}
                      </text>
                    </>
                  )}
                </>
              ) : (
                <>
                  {/* A topic is square-cornered, with a square mark: deal knowledge, never a habit. */}
                  <rect data-place-shape="" width={NODE_W} height={NODE_H} rx={0} fill={cssOf(MAP_DRAWN.topic.bg)} stroke="var(--accent)" strokeWidth={1.25} />
                  <rect x={7} y={NODE_H / 2 - 5} width={10} height={10} fill="var(--accent)" />
                  {nameLines.map((l, i) => (
                    <Fragment key={i}>
                      {' '}
                      <text
                        data-name-text=""
                        x={NODE_W / 2 + 9}
                        y={nameLines.length === 1 ? NODE_H / 2 + 6 : NODE_H / 2 - 4 + i * 19}
                        textAnchor="middle"
                        fontSize={NAME_SIZE}
                        fill={cssOf(MAP_DRAWN.topic.fg)}
                      >
                        {l}
                      </text>
                    </Fragment>
                  ))}
                </>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
  // The place under the pointer, else the one with focus: its whole name and state, under the frame, for a name shortened on
  // its place. Hidden from screen readers, which hear the same words as the node's own name.
  const captioned = [hovered, focused].map((id) => (id !== null && shown.has(id) ? byId.get(id) : undefined)).find((n) => n !== undefined);
  const caption = (
    <p ref={captionRef} data-map-caption="" aria-hidden="true" className="mt-2 min-h-6 font-semibold" style={{ color: cssOf(MAP_DRAWN.habit.fg) }}>
      {captioned ? labelOf(captioned) : ''}
    </p>
  );
  // A filter that shows nothing: M83 in place of the drawing or the list, and the tab stop on the filter the learner used.
  const empty = (
    <p data-map-empty="" role="status" className="rounded p-4" style={{ border: '1px dashed var(--line)', color: cssOf(MAP_DRAWN.habit.fg), background: cssOf(MAP_DRAWN.habit.bg) }}>
      {MAP_FILTER_EMPTY}
    </p>
  );

  const byName = (a: MapNode, b: MapNode) => a.name.localeCompare(b.name, 'en') || (a.id < b.id ? -1 : 1);
  const card = (n: MapNode) => {
    const s = stateOf(n);
    const numbered = order.get(n.id);
    const ref = (el: HTMLButtonElement | null) => {
      if (el) cardRefs.current.set(n.id, el);
      else cardRefs.current.delete(n.id);
    };
    const named = s !== null ? `${n.name}, ${stateLabel(s)}` : n.name;
    return (
      <li key={n.id}>
        <button
          ref={ref}
          type="button"
          data-card={n.id}
          data-kind={n.kind}
          data-state={s ?? undefined}
          aria-label={numbered !== undefined ? `${numbered}. ${named}` : s !== null ? named : undefined}
          data-order={numbered}
          onClick={() => onOpen(n.id, n.kind)}
          className={`flex w-full flex-wrap items-center justify-between gap-2 rounded px-3 py-2 text-left ${FOCUS}`}
          style={{
            border: n.kind === 'topic' ? '1px solid var(--accent)' : numbered !== undefined ? '2px solid var(--accent)' : '1px solid var(--line)',
            background: cssOf(n.kind === 'topic' ? MAP_DRAWN.topic.bg : MAP_DRAWN.habit.bg),
            color: cssOf(n.kind === 'topic' ? MAP_DRAWN.topic.fg : MAP_DRAWN.habit.fg),
          }}
        >
          {/* A space between the number, the name and the state (a flex container draws none), so they read as words, as in the
              button's name (WCAG 2.5.3). */}
          <span className="flex items-center gap-2 font-semibold">
            {numbered !== undefined && (
              <>
                <span
                  data-order-badge=""
                  aria-hidden="true"
                  className="inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-sm font-bold"
                  style={{ background: cssOf(MAP_DRAWN.onAccent.bg), color: cssOf(MAP_DRAWN.onAccent.fg) }}
                >
                  {numbered}
                </span>{' '}
              </>
            )}
            {n.name}
          </span>
          {s !== null && ' '}
          {s !== null &&
            (met(s) ? (
              <span className="rounded px-2 text-sm" style={{ background: cssOf(MAP_DRAWN.met.bg), color: cssOf(MAP_DRAWN.met.fg), border: '1px solid var(--ink)' }}>
                {stateLabel(s)}
              </span>
            ) : (
              <span className="rounded px-2 text-sm" style={{ color: cssOf(MAP_DRAWN.quiet.fg), border: '1px dashed var(--muted)' }}>
                {stateLabel(s)}
              </span>
            ))}
        </button>
      </li>
    );
  };
  const inRow = (rows: Row[]) => nodes.filter((n) => rows.includes(n.row)).sort(byName);
  // The list reads as the map does, top to bottom: each layer's tiers in MAP_ROW_ORDER, then the topics.
  const layers: { label: string; tiers: Row[] }[] = [
    { label: LAYER_EXPERT, tiers: MAP_ROW_ORDER.filter((r) => r.startsWith('e')) },
    { label: LAYER_GENERAL, tiers: MAP_ROW_ORDER.filter((r) => r.startsWith('u')) },
  ];
  const topics = inRow(['t']);
  // Two columns from sm; while a panel is open (the map is narrower by its width from md), one column below lg.
  const listCols = openId !== undefined ? 'lg:grid-cols-2' : 'sm:grid-cols-2';
  const list = (
    <div data-testid="map-list" className="grid gap-6">
      {layers.map(
        (l) =>
          inRow(l.tiers).length > 0 && (
            <section key={l.label}>
              <h3 className="mb-2 text-lg font-semibold">{l.label}</h3>
              {l.tiers.map(
                (r) =>
                  inRow([r]).length > 0 && (
                    <div key={r} className="mb-3">
                      <h4 className="mb-1 text-sm font-semibold" style={{ color: cssOf(MAP_DRAWN.quiet.fg) }}>
                        {ROW_LABEL[r]}
                      </h4>
                      <ul className={`grid gap-2 ${listCols}`}>{inRow([r]).map(card)}</ul>
                    </div>
                  ),
              )}
            </section>
          ),
      )}
      {topics.length > 0 && (
        <section>
          <h3 className="mb-2 text-lg font-semibold">{TOPIC_BAND}</h3>
          <ul className={`grid gap-2 ${listCols}`}>{topics.map(card)}</ul>
        </section>
      )}
    </div>
  );

  return (
    // While a panel is open (NodePanel stands 30rem wide at the right from md; below md it covers the viewport), its width is kept
    // clear here, so no control of the map (the filter, the view switch, the 3D view's own) stands hidden behind it.
    <section data-map-section="" className={`mx-auto max-w-6xl px-4 py-10${openId !== undefined ? ' md:pr-[30rem]' : ''}`} style={{ fontFamily: 'var(--font-ui)' }}>
      {heading && (
        <h2 ref={headingRef} tabIndex={-1} className={`mb-2 text-2xl rounded ${FOCUS}`}>
          {MAP_HEADING}
        </h2>
      )}
      {afterHeading && <div className="mb-4">{afterHeading}</div>}
      {/* M5 says the map is the mentor's reading of the learner's answers: true only where records are shown, never in no-evidence mode. */}
      {records !== null && <p className="mb-1">{AI_READING_LINE}</p>}
      {/* M29's second sentence (a habit shows your evidence) is true only where records are shown: like M5, never in no-evidence mode. */}
      {records !== null && (
        <p className="mb-5 text-sm" style={{ color: cssOf(MAP_DRAWN.quiet.fg) }}>
          {MAP_HINT}
        </p>
      )}
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <fieldset>
          <legend className="mb-1 text-sm font-semibold">{FILTER_GROUP}</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {FILTERS.map((f) => (
              <label key={f.id} className="inline-flex items-center gap-1.5 text-sm">
                <input
                  type="radio"
                  name={radioName}
                  value={f.id}
                  checked={filter === f.id}
                  onChange={() => chooseFilter(f.id)}
                  className={FOCUS}
                  style={{ accentColor: 'var(--accent)' }}
                />
                {f.label}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="flex gap-1">
          {VIEWS.filter((v) => v.id !== '3d' || offered3D).map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => chooseView(v.id)}
              className={`rounded px-3 py-1 text-sm font-semibold ${FOCUS}`}
              style={
                view === v.id
                  ? { background: cssOf(MAP_DRAWN.onAccent.bg), color: cssOf(MAP_DRAWN.onAccent.fg), border: '1px solid var(--accent)' }
                  : { background: cssOf(MAP_DRAWN.view.bg), color: cssOf(MAP_DRAWN.view.fg), border: '1px solid var(--line)' }
              }
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
      {fellBack && (
        <p data-map-3d-failed="" role="status" className="mb-3" style={{ color: cssOf(MAP_DRAWN.habit.fg) }}>
          {MAP_3D_FAILED}
        </p>
      )}
      {now !== undefined && byId.get(now)?.kind === 'habit' && !(view === '3d' && offered3D) && (
        <p data-live-now="" className="mb-3 font-semibold" style={{ color: cssOf(MAP_DRAWN.habit.fg) }}>
          {LIVE_NOW(byId.get(now)!.name)}
        </p>
      )}
      {nodes.length === 0 ? (
        empty
      ) : view === 'map' ? (
        <>
          {drawing}
          {caption}
        </>
      ) : view === '3d' && offered3D ? (
        <>
          {map3D ? (
            <map3D.default
              layout={layout}
              records={records}
              shown={shown}
              openId={openId}
              focus={focus}
              reducedMotion={env.reducedMotion}
              onOpen={onOpen}
              onHover={setHovered}
              onFail={glFailure}
              canvasRef={canvasRef}
              live={live}
            />
          ) : (
            // Until the chunk arrives, the canvas's room, empty: nothing to read, and the switch above keeps focus.
            <div data-map3d-loading="" aria-hidden="true" className="rounded" style={{ height: CANVAS_HEIGHT, border: '1px solid var(--line)', background: 'var(--sheet)' }} />
          )}
          {caption}
        </>
      ) : (
        list
      )}
    </section>
  );
}
