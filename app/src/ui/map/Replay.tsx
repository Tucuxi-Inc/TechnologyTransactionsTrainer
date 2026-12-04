// What the mentor did (M3 Task 9, PRD §6.8 piece 3): for a session, the habits the mentor chose, in order, each with the reason
// its plan recorded, and the map with that chain numbered. It is read from the stored session and scenario only: opening it sends
// nothing and asks no provider. Opened from M54 on Reflect and on both finished views; with no session (the explainer and the
// about page, Task 10) it says what it will show (M58) and numbers nothing.
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { MapLayout } from '@/content/map-layout';
import type { Scenario } from '@/content/schema';
import { replayOf } from '@/engine/replay';
import type { SessionState } from '@/engine/session';
import { REPLAY_BEFORE_ANY, REPLAY_HEADING, REPLAY_LEAD, REPLAY_NO_PLAN, REPLAY_OWN } from '@/ui/copy-batch-5';
import { MAP_FAILED } from '@/ui/copy-batch-7';
import { REPLAY_NEXT, REPLAY_PAUSE, REPLAY_PLAY, REPLAY_PREVIOUS, REPLAY_STEP_OF } from '@/ui/copy-batch-8';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { HabitMap, ORDER_STEP_S } from './HabitMap';
import { loadLayout } from './load-layout';
import { liveOfReplay, namedSteps } from './live';
import { reducedMotion } from './use-3d';

/** The time between one step and the next while the replay plays. */
export const PLAY_STEP_MS = 1600;

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };

/**
 * Every text and background pair the replay draws around its map (the map's own are MAP_TEXT_PAIRS): its text in --ink on the page's
 * --sheet, M57 in --muted, a step's habit and the quiet buttons in --accent, and a step's number in --sheet on --accent.
 * tokens.test.ts holds each to 4.5:1 in both themes.
 */
export const REPLAY_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['--ink', '--sheet'],
  ['--muted', '--sheet'],
  ['--accent', '--sheet'],
  ['--sheet', '--accent'],
];
/** The pairs of the replay's step controls and their line: M93 to M96 in --accent on --sheet, M97 in --ink on --sheet. */
export const REPLAY_STEP_COPY_PAIRS: Record<'M93' | 'M94' | 'M95' | 'M96' | 'M97', [fg: string, bg: string][]> = {
  M93: [['--accent', '--sheet']],
  M94: [['--accent', '--sheet']],
  M95: [['--accent', '--sheet']],
  M96: [['--accent', '--sheet']],
  M97: [['--ink', '--sheet']],
};
/** Past the last number's start, the time after which the opening's motion is over whether or not its end was seen. */
const SETTLE_MS = 1500;

/**
 * The replay. `scenario` and `session` null: before any session (M58), the map with nothing numbered. Otherwise M55, the chain as
 * an ordered list (each step its habit, which opens the map at it, and the reason recorded for it, if one was), M56 once when no
 * step has a reason, M57 when the reasons are an own scenario's (written by a model), and the map with the chain numbered. The
 * numbers are the chain's order, never a rank. They arrive once, in order, as the replay opens, and never again on a later render;
 * under reduced motion they are there at once. A step whose habit the map does not hold is left out: its name is not known.
 * `onOpen` is told the place chosen (a step's habit, or any place on its map).
 */
export function Replay({
  layout,
  scenario,
  session,
  onOpen,
  embedded = false,
  afterHeading,
}: {
  layout: MapLayout;
  scenario: Scenario | null;
  session: SessionState | null;
  /** `via`: where it was chosen, the chain's list or the map, so a page returning here can give focus back to that control. */
  onOpen: (habit: string, via: 'list' | 'map') => void;
  /**
   * Inside a page that names it with its own heading (the explainer, Task 10, whose X4 is M53's words): the replay draws no heading
   * of its own and its map none either, and neither takes focus, which stays where that page put it.
   */
  embedded?: boolean;
  /** Drawn right after the heading, before the replay: the screen's Back, the first control in tab order. */
  afterHeading?: ReactNode;
}) {
  const replay = useMemo(() => (scenario && session ? replayOf(scenario, session) : null), [scenario, session]);
  const names = useMemo(() => new Map(layout.nodes.filter((n) => n.kind === 'habit').map((n) => [n.id, n.name])), [layout]);
  // Only steps whose habit the session has named (I1's guard, `namedSteps`): every step, for the finished or Reflect-stage sessions a
  // replay is opened on today.
  const steps = useMemo(() => namedSteps(replay?.steps ?? [], session).filter((s) => names.has(s.habit)), [replay, session, names]);
  const highlight = useMemo(() => steps.map((s) => ({ id: s.habit, order: s.order })), [steps]);
  // Decided once, as the replay opens: motion only where it is welcome, and only with something to number.
  const [animate, setAnimate] = useState(() => steps.length > 0 && !reducedMotion());
  useEffect(() => {
    if (!animate) return;
    // The last number's end clears it (onAnimated); this does if that end is never seen (the list shown, or the map left).
    // The last to start is the highest order, which may exceed the count where a step is left out.
    const last = Math.max(...steps.map((s) => s.order));
    const t = setTimeout(() => setAnimate(false), (last - 1) * ORDER_STEP_S * 1000 + SETTLE_MS);
    return () => clearTimeout(t);
    // Once, as it opens.
  }, []);
  const leadId = useId();
  const anyReason = steps.some((s) => s.reason !== null);
  // The live layer over the map (Task 18): step `at` active, the steps before it lit. It plays by itself, one step every
  // PLAY_STEP_MS, only while the 3D graph is the view shown and motion is welcome: never below md, with the flat map or the list
  // chosen, on an embedded replay showing no graph, or under reduced motion. There only the step controls move it, and the status
  // line changes only when the learner moves it.
  const [motion] = useState(() => !reducedMotion());
  const [graphShown, setGraphShown] = useState(false);
  const playable = motion && graphShown;
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(() => motion && steps.length > 1);
  useEffect(() => {
    if (!playing || !playable) return;
    if (at >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    const t = setTimeout(() => setAt((a) => Math.min(a + 1, steps.length - 1)), PLAY_STEP_MS);
    return () => clearTimeout(t);
  }, [playing, playable, at, steps.length]);
  const live = useMemo(() => liveOfReplay(steps, at, layout), [steps, at, layout]);
  const step = steps[at];
  const move = (by: number) => {
    setPlaying(false);
    setAt((a) => Math.max(0, Math.min(steps.length - 1, a + by)));
  };
  const togglePlay = () => {
    if (playing) return setPlaying(false);
    // Play from the last step starts again from the first.
    if (at >= steps.length - 1) setAt(0);
    setPlaying(true);
  };

  return (
    <>
      <section className={`mx-auto max-w-6xl px-4 ${embedded ? 'pt-2' : 'pt-10'}`} style={{ fontFamily: 'var(--font-ui)' }}>
        {!embedded && <FocusHeading className="mb-3 text-2xl">{REPLAY_HEADING}</FocusHeading>}
        {afterHeading && <div className="mb-4">{afterHeading}</div>}
        {replay === null ? (
          <p className="max-w-prose">{REPLAY_BEFORE_ANY}</p>
        ) : (
          <>
            <p id={leadId} className="mb-3 max-w-prose">
              {REPLAY_LEAD}
            </p>
            <ol aria-labelledby={leadId} className="mb-4 grid max-w-prose gap-3">
              {steps.map((s) => (
                // `value`: the spoken order is the chain's, as drawn, even where a step is left out.
                <li key={s.order} value={s.order} className="flex items-start gap-3">
                  {/* The step's number, seen; a screen reader has it from the ordered list itself. */}
                  <span
                    data-step-number=""
                    aria-hidden="true"
                    className="inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-1 text-sm font-bold"
                    style={{ background: 'var(--accent)', color: 'var(--sheet)' }}
                  >
                    {s.order}
                  </span>
                  <div className="min-w-0">
                    <button type="button" data-step-habit={s.habit} onClick={() => onOpen(s.habit, 'list')} className={`rounded text-left font-semibold underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
                      {names.get(s.habit)}
                    </button>
                    {s.reason !== null && <p className="mt-0.5">{s.reason}</p>}
                  </div>
                </li>
              ))}
            </ol>
            {!anyReason && <p className="mb-2 text-sm">{REPLAY_NO_PLAN}</p>}
            {replay.byModel && anyReason && (
              <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
                {REPLAY_OWN}
              </p>
            )}
          </>
        )}
      </section>
      {replay !== null && step !== undefined && (
        <section data-replay-steps="" className="mx-auto max-w-6xl px-4 pt-4" style={{ fontFamily: 'var(--font-ui)' }}>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {playable && (
              <button type="button" data-replay-play="" onClick={togglePlay} className={`rounded px-3 py-1 text-sm font-semibold ${FOCUS}`} style={QUIET}>
                {playing ? REPLAY_PAUSE : REPLAY_PLAY}
              </button>
            )}
            {/* aria-disabled, not disabled, at either end: a control that has focus keeps it. */}
            <button type="button" aria-disabled={at === 0} onClick={() => at > 0 && move(-1)} className={`rounded px-3 py-1 text-sm font-semibold ${FOCUS}`} style={QUIET}>
              {REPLAY_PREVIOUS}
            </button>
            <button type="button" aria-disabled={at >= steps.length - 1} onClick={() => at < steps.length - 1 && move(1)} className={`rounded px-3 py-1 text-sm font-semibold ${FOCUS}`} style={QUIET}>
              {REPLAY_NEXT}
            </button>
            <p role="status" data-replay-at={at} className="text-sm font-semibold">
              {REPLAY_STEP_OF(at + 1, steps.length)}
            </p>
          </div>
          <div data-replay-step={step.habit} className="max-w-prose">
            <p className="font-semibold" style={{ color: 'var(--ink)' }}>
              {names.get(step.habit)}
            </p>
            {/* As the list says it: the step's reason where one was kept; M56 (none kept) and M57 (an own scenario's) stand once, above. */}
            {step.reason !== null && <p className="text-sm">{step.reason}</p>}
          </div>
        </section>
      )}
      <HabitMap
        layout={layout}
        live={replay !== null && steps.length > 0 ? live : undefined}
        onGraph={setGraphShown}
        // No-evidence mode: the replay shows the mentor's choices, not the learner's states.
        records={null}
        highlight={highlight}
        animate={animate}
        onAnimated={() => setAnimate(false)}
        takeFocus={false}
        heading={!embedded}
        onOpen={(id) => onOpen(id, 'map')}
      />
    </>
  );
}

type Loaded = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; layout: MapLayout };

/**
 * The replay as a screen: the build's layout read as it opens (load-layout.ts, as the map screen reads it), then the replay, with
 * the app's Back to wherever it was opened from. If the layout cannot be read, M84 with Try again, as on the map screen.
 */
export function ReplayScreen({
  scenario,
  session,
  onOpen,
  onBack,
  load = loadLayout,
}: {
  scenario: Scenario | null;
  session: SessionState | null;
  onOpen: (habit: string) => void;
  onBack: () => void;
  /** The layout's reader: loadLayout unless a test says otherwise. */
  load?: () => Promise<MapLayout>;
}) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // The loading screen's Back and the ready screen's are two elements. A learner who tabbed onto the first while the layout loaded
  // keeps focus on Back: the ready screen's Back takes it as it replaces the first (as the map screen's does).
  const backRef = useRef<HTMLButtonElement>(null);
  const backHadFocus = useRef(false);
  useLayoutEffect(() => {
    if (loaded.kind !== 'ready' || !backHadFocus.current) return;
    backHadFocus.current = false;
    backRef.current?.focus({ preventScroll: true });
  }, [loaded.kind]);
  useEffect(() => {
    let live = true;
    load().then(
      (layout) => {
        if (!live) return;
        backHadFocus.current = backRef.current !== null && document.activeElement === backRef.current;
        setLoaded({ kind: 'ready', layout });
      },
      (e: unknown) => {
        console.warn('Could not open the replay.', e);
        if (live) setLoaded({ kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  // The one Back, at the top in every state, after the heading and before the replay, as the map screen's is.
  const back = (
    <button ref={backRef} type="button" onClick={onBack} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
      Back
    </button>
  );
  if (loaded.kind !== 'ready') {
    return (
      <section className="mx-auto max-w-6xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
        <FocusHeading className="mb-3 text-2xl">{REPLAY_HEADING}</FocusHeading>
        <div className="mb-4">{back}</div>
        {loaded.kind === 'failed' && (
          <>
            <p role="alert" className="mb-3">
              {MAP_FAILED}
            </p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
              Try again
            </button>
          </>
        )}
      </section>
    );
  }
  return <Replay layout={loaded.layout} scenario={scenario} session={session} onOpen={onOpen} afterHeading={back} />;
}
