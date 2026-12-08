// The map as a screen: the build's layout (one dynamic import, its own chunk) and the learner's habit records, read when it
// opens, then the map, and the panel of the place chosen on it (NodePanel, Task 5). Opening either sends nothing to any host and
// asks no provider: the chunk comes from the app's own origin, and a panel's first view reads only the compact entries.
// If either cannot be read, the screen says so (M84) with Try again, and never shows the map: a habit's state is never
// guessed, and a learner whose records could not be read is never shown "Not met yet".
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Catalog } from '@/content/catalog';
import type { MapLayout, NodeKind } from '@/content/map-layout';
import type { HabitRecord } from '@/engine/progress';
import type { Store } from '@/store/db';
import { AI_READING_LINE, MAP_HEADING } from '@/ui/copy-batch-5';
import { MAP_FAILED } from '@/ui/copy-batch-7';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { HabitMap } from './HabitMap';
import { loadLayout } from './load-layout';
import { NodePanel, placeName } from './NodePanel';
import { OfflineLine } from '@/ui/OfflineLine';

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; layout: MapLayout; records: HabitRecord[] | null };

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };

export function MapScreen({
  store,
  catalog,
  focus,
  onOpen,
  onPanel,
  onBack,
  onTeachBack,
  onOpenSession,
  onOpenTriage,
  noEvidence = false,
}: {
  /**
   * Q7's no-evidence mode (opened from an explainer reached from Welcome or the about page): the records are not read, and the map
   * and its panels draw no state, no evidence, no teach-back and no M5, as on that explainer.
   */
  noEvidence?: boolean;
  store: Store;
  catalog: Catalog;
  focus?: string;
  /** Told of each place whose panel opens (the app keeps it as the screen's focus). */
  onOpen?: (id: string, kind: NodeKind) => void;
  /** The node panel opened, moved or closed. */
  onPanel?: () => void;
  onBack: () => void;
  /** A Repeated habit's Teach it back (M31), from its panel. Until it is given, the panel draws no offer. */
  onTeachBack?: (habit: string) => void;
  /** An evidence row on a panel opens its finished session to read (Task 8). Until it is given, the rows are plain text. */
  onOpenSession?: (sessionId: string) => void;
  /** A triage's evidence row opens its triage (draft triage). Until it is given, a triage's row is plain text. */
  onOpenTriage?: (triageId: string) => void;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  // Bumped by Try again: the layout (loadLayout tries the import again after a failure) and the records are both read afresh.
  const [attempt, setAttempt] = useState(0);
  // The place whose panel is open. Its links move it (close this panel, open that one); Escape and Close set it to null, and the
  // map returns focus to the place it was opened from.
  const [open, setOpen] = useState<{ id: string; kind: NodeKind } | null>(null);
  // The loading screen's Back and the loaded screen's are two elements. A learner who tabbed onto the first while the map loaded keeps
  // focus on Back: the loaded screen's Back takes it as it replaces the first, so focus never rests on nothing.
  const backRef = useRef<HTMLButtonElement>(null);
  const backHadFocus = useRef(false);
  useLayoutEffect(() => {
    if (loaded.kind !== 'ready' || !backHadFocus.current) return;
    backHadFocus.current = false;
    backRef.current?.focus({ preventScroll: true });
  }, [loaded.kind]);
  useEffect(() => {
    let live = true;
    Promise.all([loadLayout(), noEvidence ? null : store.getHabits<HabitRecord>()]).then(
      ([layout, records]) => {
        if (!live) return;
        backHadFocus.current = backRef.current !== null && document.activeElement === backRef.current;
        setLoaded({ kind: 'ready', layout, records });
      },
      (e: unknown) => {
        console.warn('Could not open the habit map.', e);
        if (live) setLoaded({ kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [store, attempt, noEvidence]);

  // The app's existing Back (as on Settings and How this was built): no line of batch 5 names the map's way back. It is the one Back,
  // at the top in every state: the first control after the heading, as the replay's is.
  const back = (
    <button ref={backRef} type="button" onClick={onBack} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
      Back
    </button>
  );
  if (loaded.kind !== 'ready') {
    // The heading is there from the first commit, so focus never rests on the page while the layout arrives. A failure stays
    // on screen while Try again reads again, so the button that has focus is never taken away from under it.
    return (
      <section className="mx-auto max-w-6xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
        <FocusHeading className="mb-2 text-2xl">{MAP_HEADING}</FocusHeading>
        <div className="mb-4">{back}</div>
        {!noEvidence && <p className="mb-5">{AI_READING_LINE}</p>}
        {loaded.kind === 'failed' && (
          <>
            <p role="alert" className="mb-3">
              {MAP_FAILED}
            </p>
            {/* The app's existing Try again, as on the session's failed fetch of its cards: inline there too, no constant. */}
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
              Try again
            </button>
          </>
        )}
      </section>
    );
  }
  const openAt = (id: string, kind: NodeKind) => {
    // A place with no name has no panel: a dialog is never left without its name.
    if (placeName(id, loaded.layout, catalog) === null) return;
    setOpen({ id, kind });
    onPanel?.();
    onOpen?.(id, kind);
  };
  return (
    <>
      <HabitMap layout={loaded.layout} records={loaded.records} focus={focus} openId={open?.id} onOpen={openAt} afterHeading={
          <>
            {back}
            <OfflineLine show={!open} className="mx-auto max-w-6xl px-4 pt-2" />
          </>
        } />
      {open && (
        // Keyed by the place: a link that moves the panel opens a new one, which takes focus as it opens.
        <NodePanel
          key={open.id}
          id={open.id}
          kind={open.kind}
          layout={loaded.layout}
          catalog={catalog}
          store={store}
          records={loaded.records}
          onClose={() => {
            setOpen(null);
            onPanel?.();
          }}
          onGoTo={openAt}
          onTeachBack={onTeachBack}
          onOpenSession={onOpenSession}
          onOpenTriage={onOpenTriage}
        />
      )}
    </>
  );
}
