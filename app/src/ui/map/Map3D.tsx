// The habit map in 3D (M3 Task 18): the lead's force graph (Graph3D.ts, a port of his earlier graph), its tiers held on Z, with the
// live layer of a session or its replay. This module, the graph library, its sprite text and `three` are one chunk, fetched from
// the app's own origin only when the 3D view opens (HabitMap.tsx imports it lazily); nothing here asks any host for anything.
// - One canvas, named for a screen reader (M81) and out of the tab order: the flat map and the list, one press away on the view
//   switch, serve the keyboard, screen readers, reduced motion and small screens. Focus returns here when a panel opened from a
//   place closes, so it never rests on nothing.
// - A click or tap on a place moves the camera to it and opens its panel through the same onOpen as the flat map; the panel names
//   it, so nothing is readable only on hover. A drag turns the graph. Under the canvas: M80 (the whole map), turning (M100, never
//   under reduced motion), and where the learner's records are shown the two looks (M98, M99), kept for the page session in memory.
// - The graph is disposed of on unmount: every geometry, material and texture, and the GL context given back.
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { MapLayout, NodeKind } from '@/content/map-layout';
import type { HabitRecord } from '@/engine/progress';
import { MAP3D_HINT, MAP3D_LABEL, MAP3D_WHOLE } from '@/ui/copy-batch-7';
import { MODE_PROGRESS, MODE_TIERS, ROTATE_OFF, ROTATE_ON } from '@/ui/copy-batch-8';
import { FOCUS } from '@/ui/focus';
import { graphOf } from './graph-data';
import { Graph3D, type GraphMode } from './Graph3D';
import { NO_LIVE, type LiveLayer } from './live';
import type { Bg } from './map-look';
import { CANVAS_HEIGHT, rememberedMode, rememberMode } from './use-3d';

/**
 * Every text and background pair the 3D view draws; tokens.test.ts holds each to 4.5:1 in both themes. The active habit's name and
 * the hover name in --ink on --sheet (the canvas's own background), the controls in --accent on --sheet, a pressed look in --sheet on
 * --accent, and the hint (M82) in --muted on --sheet.
 */
export const MAP3D_TEXT_PAIRS: [fg: string, bg: Bg][] = [
  ['--ink', '--sheet'],
  ['--accent', '--sheet'],
  ['--sheet', '--accent'],
  ['--muted', '--sheet'],
];
/** The pairs of the 3D view's own lines of copy (M81 is a name, read and never drawn). M98 and M99 pressed draw --sheet on --accent. */
export const MAP3D_COPY_PAIRS: Record<'M80' | 'M82' | 'M98' | 'M99' | 'M100', [fg: string, bg: Bg][]> = {
  M80: [['--accent', '--sheet']],
  M82: [['--muted', '--sheet']],
  M98: [['--accent', '--sheet'], ['--sheet', '--accent']],
  M99: [['--accent', '--sheet'], ['--sheet', '--accent']],
  M100: [['--accent', '--sheet']],
};

const E2E = import.meta.env.VITE_E2E === '1';
const QUIET = { background: 'var(--sheet)', color: 'var(--accent)', border: '1px solid var(--line)' };
const PRESSED = { background: 'var(--accent)', color: 'var(--sheet)', border: '1px solid var(--accent)' };

export default function Map3D({
  layout,
  records,
  shown,
  openId,
  focus,
  reducedMotion,
  live = NO_LIVE,
  onOpen,
  onHover,
  onFail,
  canvasRef,
}: {
  layout: MapLayout;
  records: HabitRecord[] | null;
  shown: ReadonlySet<string>;
  openId?: string;
  /** A place the map was opened at: the camera goes there once the layout has settled. */
  focus?: string;
  reducedMotion: boolean;
  /** Where the mentor is: a session's or its replay's live layer. */
  live?: LiveLayer;
  onOpen: (id: string, kind: NodeKind) => void;
  /** The place under the pointer, for the map's caption; null when none. */
  onHover: (id: string | null) => void;
  /** The view cannot draw (no WebGL2, or the context was lost): its host shows the flat map instead. */
  onFail: () => void;
  canvasRef?: RefObject<HTMLCanvasElement | null>;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const graph = useRef<Graph3D | null>(null);
  const [ready, setReady] = useState(false);
  // The latest props, for the graph's handlers, which are set once.
  const props = useRef({ onOpen, onHover, onFail });
  props.current = { onOpen, onHover, onFail };
  // The progress look is offered only where the learner's records are shown; the choice is kept for the page session, in memory.
  const modes = records !== null;
  const [mode, setMode] = useState<GraphMode>(() => (modes ? rememberedMode() : 'tiers'));
  const [turning, setTurning] = useState(false);

  useLayoutEffect(() => {
    const box = holder.current!;
    let g: Graph3D;
    try {
      g = new Graph3D(box, {
        reducedMotion,
        onNodeClick: (id, kind) => props.current.onOpen(id, kind),
        onHover: (id) => props.current.onHover(id),
        // The graph says when turning starts or stops (a click on a place, M80 or a panel's link stops it): M100 follows it.
        onRotate: setTurning,
      });
    } catch (e) {
      console.warn('The 3D view could not make a WebGL context; the flat map is shown.', e);
      box.replaceChildren();
      props.current.onFail();
      return undefined;
    }
    const el = g.canvas;
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', MAP3D_LABEL);
    el.tabIndex = -1;
    el.className = `block rounded ${FOCUS}`;
    el.style.touchAction = 'none';
    if (canvasRef) canvasRef.current = el;
    graph.current = g;
    setReady(true);
    const lost = (e: Event) => {
      e.preventDefault();
      props.current.onFail();
    };
    el.addEventListener('webglcontextlost', lost);
    // The theme follows the system until a look is stored, and can change while the view is open.
    const theme = new MutationObserver(() => g.recolour());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    // The end-to-end build only: the shown places' screen positions, once the layout has settled (the bundle check fails a normal
    // build that holds the attribute's name).
    const e2e = E2E
      ? setInterval(() => {
          if (g.layoutSettled) el.setAttribute('data-e2e-nodes', JSON.stringify(g.screenPositions().map((p) => ({ id: p.id, x: Math.round(p.x), y: Math.round(p.y) }))));
        }, 100)
      : null;
    return () => {
      if (e2e !== null) clearInterval(e2e);
      theme.disconnect();
      // Taken off first: giving the context back below would otherwise read as a lost one.
      el.removeEventListener('webglcontextlost', lost);
      graph.current = null;
      if (canvasRef && canvasRef.current === el) canvasRef.current = null;
      g.dispose();
    };
  }, []);

  useEffect(() => {
    graph.current?.setData(graphOf(layout, records));
  }, [ready, layout, records]);
  useEffect(() => {
    graph.current?.setMode(mode);
  }, [ready, mode]);
  useEffect(() => {
    graph.current?.setShown(shown);
  }, [ready, shown]);
  useEffect(() => {
    graph.current?.setLive(live);
  }, [ready, live]);
  // The open place, ringed, and the camera sent to it (a panel's link moves it too).
  useEffect(() => {
    const g = graph.current;
    if (!g) return;
    g.setOpen(openId ?? null);
    if (openId !== undefined) g.focusNode(openId);
  }, [ready, openId]);
  // A place the map was opened at: the camera goes there once its place is known.
  useEffect(() => {
    const g = graph.current;
    if (!g || focus === undefined || openId !== undefined) return;
    const t = setTimeout(() => g.focusNode(focus), 1200);
    return () => clearTimeout(t);
  }, [ready]);

  const whole = () => {
    graph.current?.reset();
  };
  const turn = () => {
    graph.current?.setAutoRotate(!turning);
  };
  const chooseMode = (m: GraphMode) => {
    rememberMode(m);
    setMode(m);
  };

  return (
    <div data-map3d="">
      <div ref={holder} data-graph3d="" className="relative overflow-hidden rounded" style={{ height: CANVAS_HEIGHT, border: '1px solid var(--line)', background: 'var(--sheet)' }} />
      {/* At the left, under the canvas: an open panel stands at the right and never covers the way back to the whole map. */}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <button type="button" onClick={whole} className={`rounded px-3 py-1 text-sm font-semibold ${FOCUS}`} style={QUIET}>
          {MAP3D_WHOLE}
        </button>
        {!reducedMotion && (
          <button type="button" data-turn="" onClick={turn} className={`rounded px-3 py-1 text-sm font-semibold ${FOCUS}`} style={QUIET}>
            {turning ? ROTATE_OFF : ROTATE_ON}
          </button>
        )}
        {modes && (
          <div className="flex gap-1">
            {(
              [
                ['tiers', MODE_TIERS],
                ['progress', MODE_PROGRESS],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                aria-pressed={mode === m}
                onClick={() => chooseMode(m)}
                className={`rounded px-3 py-1 text-sm font-semibold ${FOCUS}`}
                style={mode === m ? PRESSED : QUIET}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {MAP3D_HINT}
        </p>
      </div>
    </div>
  );
}
