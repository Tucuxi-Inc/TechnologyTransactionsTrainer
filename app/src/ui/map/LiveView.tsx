// The live view of a session (M3 Task 18): the habit map beside the stage, with where the mentor is. The 3D graph plays the live
// layer (live.ts) where it is the map's default; elsewhere the flat map numbers the session's chain and M92 names the current point's
// place in words. All of it under the session's naming guard: only points whose habit is named (done, or an answer read) are marked,
// numbered or linked, so nothing says which habit the mentor wants before the learner has answered. Neither view is forced, and the view itself is the learner's to open (M90) and close (M91), never opened for them.
// It reads the session's state only, as it is shown: it sends nothing, stores nothing and asks no provider. The layout comes from the
// app's own origin (load-layout.ts), as the map screen's does.
// From xl (80rem, SIDE) it is a side sheet beside the stage, as a place's panel is, and opening it leaves focus where it was: there the
// stage keeps a column of over 500 px beside its margin. Narrower, a sheet beside the stage would crush it (at 768 px its answer box
// would be about 22 px wide), so below xl the view covers the viewport, with its close (M91), which takes focus, and everything behind
// it is inert. The mode follows the width as it crosses xl while the view is open. Escape and M91 close it, and the session returns
// focus to its control.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { MapLayout } from '@/content/map-layout';
import type { Scenario } from '@/content/schema';
import type { SessionState } from '@/engine/session';
import { MAP_FAILED } from '@/ui/copy-batch-7';
import { LIVE_CLOSE, LIVE_OPEN } from '@/ui/copy-batch-8';
import { FOCUS } from '@/ui/focus';
import { HabitMap } from './HabitMap';
import { currentNamed, liveOfSession, reachedChain } from './live';
import { loadLayout } from './load-layout';

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };

/** The pairs of the live view's own lines: M90 (the stage rail's control, on --margin) and M91 (on the sheet), and M92 (--ink on --sheet). */
export const LIVE_COPY_PAIRS: Record<'M90' | 'M91' | 'M92', [fg: string, bg: string][]> = {
  M90: [['--accent', '--sheet']],
  M91: [['--accent', '--sheet']],
  M92: [['--ink', '--sheet']],
};

/** Tailwind's `xl`: from here the live view stands beside the stage; below it, it covers the viewport. */
export const SIDE = '(min-width: 80rem)';
const wide = () => typeof window.matchMedia !== 'function' || window.matchMedia(SIDE).matches;

export function LiveView({
  scenario,
  state,
  onClose,
  load = loadLayout,
}: {
  scenario: Scenario;
  state: SessionState;
  onClose: () => void;
  /** The layout's reader: loadLayout unless a test says otherwise. */
  load?: () => Promise<MapLayout>;
}) {
  const [layout, setLayout] = useState<MapLayout | null | 'failed'>(null);
  useEffect(() => {
    let live = true;
    load().then(
      (l) => {
        if (live) setLayout(l);
      },
      (e: unknown) => {
        console.warn('Could not open the live view.', e);
        if (live) setLayout('failed');
      },
    );
    return () => {
      live = false;
    };
  }, []);
  const closeRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  // Side sheet or overlay, as the width is now: followed as it crosses xl, not only read as the view opens.
  const [side, setSide] = useState(wide);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(SIDE);
    const follow = () => setSide(query.matches);
    query.addEventListener?.('change', follow);
    follow();
    return () => query.removeEventListener?.('change', follow);
  }, []);
  // Below xl the view covers the stage, as a modal does: everything behind it is made inert (no focus, no pointer, out of the
  // accessibility tree) and its close takes focus. From xl it stands beside the stage, which stays live and keeps focus. Each
  // element made inert here is made live again when the view closes or widens into a side sheet; one already inert is left alone.
  useLayoutEffect(() => {
    if (side) return;
    const made: Element[] = [];
    for (let at: Element | null = sheetRef.current; at && at.parentElement && at !== document.body; at = at.parentElement) {
      for (const sibling of Array.from(at.parentElement.children)) {
        if (sibling === at || sibling.hasAttribute('inert')) continue;
        sibling.setAttribute('inert', '');
        made.push(sibling);
      }
    }
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      for (const el of made) el.removeAttribute('inert');
    };
  }, [side]);
  const ready = layout !== null && layout !== 'failed' ? layout : null;
  const live = useMemo(() => (ready ? liveOfSession(scenario, state, ready) : null), [scenario, state, ready]);
  // The session's naming guard (I1): only the points reached are numbered, and M92 names the current place only once it is named.
  const highlight = useMemo(() => reachedChain(scenario, state), [scenario, state]);
  const now = currentNamed(scenario, state) ?? undefined;
  // A place chosen on the view is named under it: a tap has no hover.
  const [picked, setPicked] = useState<string | null>(null);
  const pickedName = picked !== null && ready ? (ready.nodes.find((n) => n.id === picked)?.name ?? null) : null;
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <aside
      ref={sheetRef}
      aria-label={LIVE_OPEN}
      data-live-mode={side ? 'side' : 'overlay'}
      data-live-view=""
      onKeyDown={onKey}
      className="fixed inset-0 z-20 overflow-y-auto xl:inset-y-0 xl:right-0 xl:left-auto xl:w-[30rem]"
      style={{ background: 'var(--sheet)', color: 'var(--ink)', borderLeft: '2px solid var(--line)', fontFamily: 'var(--font-ui)', overscrollBehavior: 'contain' }}
    >
      <div className="flex justify-end px-4 pt-4">
        <button ref={closeRef} type="button" onClick={onClose} className={`rounded px-3 py-1 ${FOCUS}`} style={QUIET}>
          {LIVE_CLOSE}
        </button>
      </div>
      {layout === 'failed' && (
        <p role="alert" className="px-4 py-3">
          {MAP_FAILED}
        </p>
      )}
      {ready && live && (
        <>
          <HabitMap layout={ready} records={null} highlight={highlight} live={live} now={now} takeFocus={false} heading={false} onOpen={(id) => setPicked(id)} />
          {pickedName !== null && (
            <p data-live-picked="" className="px-4 pb-6 font-semibold">
              {pickedName}
            </p>
          )}
        </>
      )}
    </aside>
  );
}
