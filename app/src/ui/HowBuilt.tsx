// How the mentor was built (X1; M3 Task 10, PRD §6.8): one page, four pieces, with a list of them at its top. The story (Story.tsx);
// the habit map (HabitMap), with the learner's own records only where the learner came from inside the app (Home or Settings) and a
// session exists, else with none and X32 (Q7); what the mentor did (Replay) for the newest finished session the app hands in, else
// M58; and the six questions (SixQuestions.tsx). The about section (Task 11, X23 to X30) is first on the about page (`#about`) and
// last from anywhere else. It describes the method in general: no card id, nothing about where these habits
// came from. Opening it reads the map's layout (the app's own chunk) and, where they are shown, the records; it asks no provider,
// and its only link to another host is the Mapper's, which requests nothing until it is pressed.
import { useEffect, useId, useLayoutEffect, useRef, useState, type MouseEvent } from 'react';
import type { Catalog } from '@/content/catalog';
import type { MapLayout } from '@/content/map-layout';
import type { Scenario } from '@/content/schema';
import type { HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import type { Store } from '@/store/db';
import { REPLAY_BEFORE_ANY } from '@/ui/copy-batch-5';
import {
  ABOUT_BULLET_1,
  ABOUT_BULLET_2,
  ABOUT_BULLET_3,
  ABOUT_HEADING,
  ABOUT_TEACHES,
  ABOUT_WHAT,
  ABOUT_WHO,
  ABOUT_WHY,
  EXPLAINER_HEADING,
  EXPLAINER_MAP_NO_EVIDENCE,
  EXPLAINER_SECTION_1,
  EXPLAINER_SECTION_2,
  EXPLAINER_SECTION_3,
  EXPLAINER_SECTION_4,
} from '@/ui/copy-batch-6';
import { MAP_FAILED } from '@/ui/copy-batch-7';
import { SixQuestions } from '@/ui/explain/SixQuestions';
import { Story } from '@/ui/explain/Story';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { HabitMap } from '@/ui/map/HabitMap';
import { loadLayout } from '@/ui/map/load-layout';
import { Replay } from '@/ui/map/Replay';
import { reducedMotion } from '@/ui/map/use-3d';

/** Where the explainer was opened from: Welcome's link, Home's (X31), Settings' (Task 11), or the about page (`#about`, Task 11). */
export type ExplainFrom = 'welcome' | 'home' | 'settings' | 'about';

/**
 * Q7: the learner's own records are shown only when the explainer was opened from inside the app, from Home or Settings (and then
 * only once a session exists). From Welcome or the about page the map shows no evidence, whatever is stored.
 */
export const showsRecords = (from: ExplainFrom) => from === 'home' || from === 'settings';

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; layout: MapLayout; records: HabitRecord[] | null };

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };

/**
 * The records to show: none from Welcome or the about page, none with no store, and none without the newest finished session the app
 * read with its scenario. The map and the replay go on the same read, so the map never shows records while the replay says M58.
 */
async function recordsFor(store: Store | null, from: ExplainFrom, hasSession: boolean): Promise<HabitRecord[] | null> {
  if (!store || !showsRecords(from) || !hasSession) return null;
  return store.getHabits<HabitRecord>();
}

/** Where the learner left the explainer for the map screen: the section, and the place chosen in it. */
export type ExplainReturn = {
  section: 'map' | 'replay';
  id: string;
  /** The control it was chosen with: the replay's list of steps, or a map (whose flat and list forms both mark each place `data-node`). */
  via: 'list' | 'map';
};

export function HowBuilt({
  store,
  from,
  session,
  onBack,
  onOpenHabit,
  returnTo,
  load = loadLayout,
}: {
  store: Store | null;
  /** The content the app runs on (the explainer draws from the build's map layout; kept for the screens it opens). */
  catalog: Catalog;
  from: ExplainFrom;
  /** The newest finished session and its scenario, read by the app (written or own); absent, the replay says what it will show (M58). */
  session?: { scenario: Scenario; state: SessionState };
  onBack: () => void;
  /** A place chosen on the map or a habit chosen on the replay, and its section: the app opens the map screen at it, whose Back returns here. */
  onOpenHabit?: (id: string, section: ExplainReturn['section'], via: ExplainReturn['via']) => void;
  /**
   * Shown again on Back from that map screen: focus returns to the section the learner left (its place there once drawn, else its
   * heading), and the story does not arrive again.
   */
  returnTo?: ExplainReturn;
  /** The layout's reader: loadLayout unless a test says otherwise. */
  load?: () => Promise<MapLayout>;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  // Bumped by Try again: the layout and the records are both read afresh.
  const [attempt, setAttempt] = useState(0);
  // Set by Try again: once the map is drawn, focus goes to the map section's heading (the button it was on is gone).
  const retried = useRef(false);
  const hasSession = session !== undefined;
  useEffect(() => {
    let live = true;
    Promise.all([load(), recordsFor(store, from, hasSession)]).then(
      ([layout, records]) => live && setLoaded({ kind: 'ready', layout, records }),
      (e: unknown) => {
        console.warn('Could not open the habit map on the explainer.', e);
        if (live) setLoaded({ kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [store, from, hasSession, attempt]);

  const base = useId().replace(/[^A-Za-z0-9_-]/g, '');
  // The about section (Task 11): first on the about page, last from anywhere else; the list at the top follows the page.
  const aboutFirst = from === 'about';
  const named = (key: string, name: string) => ({ key, name, id: `how-built-${key}-${base}`, headingId: `how-built-${key}-heading-${base}` });
  const [story, map, replay, six, about] = [
    named('story', EXPLAINER_SECTION_1),
    named('map', EXPLAINER_SECTION_2),
    named('replay', EXPLAINER_SECTION_3),
    named('six', EXPLAINER_SECTION_4),
    named('about', ABOUT_HEADING),
  ];
  const sections = aboutFirst ? [about, story, map, replay, six] : [story, map, replay, six, about];
  const headingId = `how-built-heading-${base}`;

  /** An in-page link: its section's heading takes focus and is brought into view; the page's address (the app's routes) is left alone. */
  const goTo = (headingOf: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    const h = document.getElementById(headingOf);
    h?.focus({ preventScroll: true });
    h?.scrollIntoView?.({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' });
  };
  const sectionHeading = (s: (typeof sections)[number]) => (
    <h3 id={s.headingId} tabIndex={-1} className={`mb-3 rounded text-xl font-semibold ${FOCUS}`}>
      {s.name}
    </h3>
  );
  const headingOf = (key: string) => document.getElementById(sections.find((s) => s.key === key)!.headingId);

  // Returning from the map screen: the section left takes focus as the page is shown, so focus never rests on nothing while the map
  // loads; once drawn, the place chosen there takes it, if it is drawn (the 3D view draws no element for it).
  useLayoutEffect(() => {
    if (returnTo) headingOf(returnTo.section)?.focus({ preventScroll: true });
    if (returnTo) headingOf(returnTo.section)?.scrollIntoView?.({ block: 'start' });
  }, []);
  const placed = useRef(false);
  useLayoutEffect(() => {
    if (loaded.kind !== 'ready') return;
    if (retried.current) {
      retried.current = false;
      headingOf('map')?.focus({ preventScroll: false });
      return;
    }
    if (!returnTo || placed.current) return;
    placed.current = true;
    const region = document.getElementById(sections.find((s) => s.key === returnTo.section)!.id);
    // The control it was chosen with: the replay's step button, else the place on the map (none in the 3D view: the heading keeps it).
    const attr = returnTo.via === 'list' ? 'data-step-habit' : 'data-node';
    const opener = region?.querySelector<HTMLElement>(`[${attr}="${CSS.escape(returnTo.id)}"]`);
    opener?.focus({ preventScroll: false });
  }, [loaded]);
  // The about page (X23 to X30): the lead's lines, each whole and in order, X25 with its three bullets as a list. No link.
  const aboutSection = (
    <section id={about.id} aria-labelledby={about.headingId} className="mb-10 max-w-prose">
      {sectionHeading(about)}
      <p className="mb-3">{ABOUT_WHY}</p>
      <p className="mb-2">{ABOUT_TEACHES}</p>
      <ul className="mb-3 grid list-disc gap-1 pl-6">
        <li>{ABOUT_BULLET_1}</li>
        <li>{ABOUT_BULLET_2}</li>
        <li>{ABOUT_BULLET_3}</li>
      </ul>
      <p className="mb-3">{ABOUT_WHAT}</p>
      <p>{ABOUT_WHO}</p>
    </section>
  );
  const open =
    (section: ExplainReturn['section']) =>
    (id: string, via: ExplainReturn['via'] = 'map') =>
      onOpenHabit?.(id, section, via);

  return (
    <div className="pb-12" style={{ fontFamily: 'var(--font-ui)' }}>
      <div className="mx-auto max-w-6xl px-4 pt-12">
        <FocusHeading id={headingId} autoFocus={!returnTo} className="mb-4 text-2xl">
          {EXPLAINER_HEADING}
        </FocusHeading>
        <nav aria-labelledby={headingId} className="mb-8">
          <ol className="grid list-decimal gap-1 pl-6">
            {sections.map((s) => (
              <li key={s.key}>
                <a href={`#${s.id}`} onClick={goTo(s.headingId)} className={`underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
                  {s.name}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        {aboutFirst && aboutSection}
        <section id={story.id} aria-labelledby={story.headingId} className="mb-10">
          {sectionHeading(story)}
          <Story arrive={!returnTo} />
        </section>
      </div>

      <section id={map.id} aria-labelledby={map.headingId} className="mb-6">
        <div className="mx-auto max-w-6xl px-4">
          {sectionHeading(map)}
          {loaded.kind === 'ready' && loaded.records === null && <p className="max-w-prose">{EXPLAINER_MAP_NO_EVIDENCE}</p>}
          {loaded.kind === 'failed' && (
            <>
              <p role="alert" className="mb-3">
                {MAP_FAILED}
              </p>
              <button
                type="button"
                onClick={() => {
                  retried.current = true;
                  setAttempt((n) => n + 1);
                }}
                className={`rounded px-4 py-2 ${FOCUS}`}
                style={QUIET}
              >
                Try again
              </button>
            </>
          )}
        </div>
        {loaded.kind === 'ready' && (
          <HabitMap layout={loaded.layout} records={loaded.records} takeFocus={false} heading={false} onOpen={(id) => open('map')(id)} />
        )}
      </section>

      <section id={replay.id} aria-labelledby={replay.headingId} className="mb-10">
        <div className="mx-auto max-w-6xl px-4">{sectionHeading(replay)}</div>
        {session ? (
          // The session's chain on its map, once the layout is read (if it cannot be, the map section says so, with Try again).
          loaded.kind === 'ready' && <Replay layout={loaded.layout} scenario={session.scenario} session={session.state} onOpen={open('replay')} embedded />
        ) : (
          // With no session: M58 alone, with no map (the map section draws it), and no error ever stands in its place.
          <div className="mx-auto max-w-6xl px-4">
            <p className="max-w-prose">{REPLAY_BEFORE_ANY}</p>
          </div>
        )}
      </section>

      <div className="mx-auto max-w-6xl px-4">
        <section id={six.id} aria-labelledby={six.headingId} className="mb-10">
          {sectionHeading(six)}
          <SixQuestions />
        </section>
        {!aboutFirst && aboutSection}
        <button type="button" onClick={onBack} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
          Back
        </button>
      </div>
    </div>
  );
}
