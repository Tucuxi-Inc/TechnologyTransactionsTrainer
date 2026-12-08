import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Catalog } from '@/content/catalog';
import { openPoint } from '@/engine/analyse';
import { givenFacts, toAnalyse } from '@/engine/session';
import type { Provider } from '@/provider/types';
import type { Settings, Store } from '@/store/db';
import type { Vocabulary } from '@/engine/own/identify';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import type { SessionState } from '@/engine/session';
import type { SituationDraft } from '@/engine/generate';
import { glossaryOn, glossTerms } from '@/engine/levels';
import type { StageWords } from '@/ui/Gloss';
import { CARDS_FAILED, CARDS_UNUSABLE, CARDS_UNUSABLE_DETAIL } from '@/ui/failures';
import { FOCUS } from '@/ui/focus';
import { StageRail, type Stage } from '@/ui/StageRail';
import { LIVE_OPEN } from '@/ui/copy-batch-8';
import { LiveView } from '@/ui/map/LiveView';
import { AdviseStage } from './AdviseStage';
import { AnalyseStage } from './AnalyseStage';
import { DraftFailed, DraftingLine, DraftWaiting, type DraftStart } from './Drafting';
import { FrameStage } from './FrameStage';
import { QUIET, QUIET_CLASS, scenarioLine } from './parts';
import { ReflectStage } from './ReflectStage';
import { FromYourQuestions, SessionPanel } from './SessionPanel';
import { useSession } from './useSession';

export { CARDS_FAILED, CARDS_UNUSABLE, CARDS_UNUSABLE_DETAIL } from '@/ui/failures';
/** The session's stored scenario could not be read just now; nothing was changed, and trying again may work. */
export const SESSION_UNREADABLE = 'This session could not be opened just now. Nothing has been changed. Try again, or go back to Home.';
/** The session's scenario was deleted while it was open (ruling T26-k). New copy, a draft for the lead. */
export const SCENARIO_DELETED = 'This scenario was deleted. Nothing more is saved.';
/** Shown while the session and its cards are being read, and under a Try again that is out. */
export const GETTING_READY = 'Getting this scenario ready…';

/**
 * The session's waiting screen on its own, holding focus from the commit that shows it: what the app shows in place of a session while
 * something before it is read (draft triage's DepthGate and its chunk, Task 21), so focus never rests on nothing.
 */
export function GettingReady() {
  const line = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => line.current?.focus({ preventScroll: true }), []);
  return (
    <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
      <p ref={line} role="status" tabIndex={-1} className="mt-4 rounded" style={{ color: 'var(--muted)' }}>
        {GETTING_READY}
      </p>
    </section>
  );
}

/**
 * In the header of a session on the learner's own scenario, and no other (ruling T26-i; a draft for the lead): what the
 * learner writes from here on is sent as they write it. Its last sentence, about a check for names on the first text, went
 * when the first text came to be sent as written too (2026-11-23).
 */
export const OWN_SENT_LINE =
  'What you write in this session is sent to the provider when you send it. Your Frame questions, and what you said you know, are sent later with your draft or your reply to the hypothetical.';
const PROVIDER_NAME: Record<Provider['id'], string> = { anthropic: 'Anthropic', ollama: 'Ollama', scripted: 'the scripted test provider' };
/** The destination an own session's text goes to, named beside OWN_SENT_LINE (a draft for the lead). */
export const ownDestinationLine = (provider: Pick<Provider, 'id' | 'model'>): string =>
  `This session uses ${PROVIDER_NAME[provider.id]}, model ${provider.model}.`;

/** Where a shared waiting line is kept: a way to ask for it (+1) and to let it go (-1). None outside `OneWaitingLine`. */
const WaitingLineShare = createContext<((change: 1 | -1) => void) | null>(null);

/**
 * One waiting line for the whole open of a session (Task 21, ruling R43). The screens a session passes through before it is drawn (the
 * depth gate's chunk loading, the gate's check, the session's own first read) each ask for the line here instead of drawing their own,
 * so the learner gets one line, drawn once, holding focus from the click until the session, a notice or a refusal is drawn: no line torn
 * down and drawn again, and no moment with focus on nothing. The line goes once none of them asks for it. With `on` false (a session
 * opened on a written draft, which has its own hand-over), every screen inside draws its own as before.
 */
export function OneWaitingLine({ on, children }: { on: boolean; children: ReactNode }) {
  const [asking, setAsking] = useState(0);
  const change = useCallback((by: 1 | -1) => setAsking((n) => n + by), []);
  return (
    <WaitingLineShare.Provider value={on ? change : null}>
      {asking > 0 && <GettingReady />}
      {children}
    </WaitingLineShare.Provider>
  );
}

/**
 * Asks for the shared waiting line while `waiting` is true, from the commit that shows this screen's waiting state. True when there is
 * a shared line (inside `OneWaitingLine` with `on`): the screen then draws no waiting line of its own. A hand-over from one screen to
 * the next in a single commit lets one go and the next ask in that commit, so the line stays the same node.
 */
export function useSharedWaitingLine(waiting: boolean): boolean {
  const change = useContext(WaitingLineShare);
  useLayoutEffect(() => {
    if (!waiting || !change) return;
    change(1);
    return () => change(-1);
  }, [waiting, change]);
  return change !== null;
}

/** Waits on the shared waiting line, drawing nothing; on its own, the waiting line itself. (The depth gate's chunk, as it loads.) */
export function WaitingForLine() {
  return useSharedWaitingLine(true) ? null : <GettingReady />;
}

/**
 * One session, from Frame to Reflect. Every state change is saved; Done for now is always here. With `draft`, the
 * session opens in Frame on a written scenario's situation while its questions are written, and nothing is saved until
 * the whole scenario has passed its checks (useSession).
 */
export function SessionView({
  store,
  catalog,
  provider,
  sessionId,
  onExit = () => {},
  exitLabel = 'Back to Home',
  onStage,
  draft,
  onDraftChange,
  onStored,
  loadVocabulary,
  onReplay,
}: {
  store: Store;
  /** The session's cards come from here, fetched and checked when the session opens. */
  catalog: Catalog;
  provider: Provider;
  sessionId: string;
  onExit?: () => void;
  /** The words of the exit on a screen shown in place of the session: Home's unless the exit goes elsewhere (a depth session's triage). */
  exitLabel?: string;
  /** Told which stage is showing, so the header can offer help only where there are hints. */
  onStage?: (stage: Stage) => void;
  /** The situation the session opens on before its questions are written (only the first value is read). */
  draft?: DraftStart;
  /** A draft session: whether it still counts as a draft, and that it has been stored (useSession's DraftEvents). */
  onDraftChange?: (stillDraft: boolean) => void;
  onStored?: () => void;
  /** Loads the word list the check on model text needs in an own session; the app's own loader unless a test gives one. */
  loadVocabulary?: () => Promise<Vocabulary>;
  /** Reflect's M54: the replay of what the mentor chose, on this session's scenario and state. Without it, the link is not drawn. */
  onReplay?: (scenario: Scenario, state: SessionState) => void;
}) {
  const api = useSession(store, catalog, provider, sessionId, draft, { onDraftChange, onStored }, loadVocabulary);
  // The development build only: the session's provider, watched, so that each call of the played session is recorded with its
  // purpose and the device's reason for asking again (src/dev/call-record.ts, loaded here and nowhere else, so that a production
  // bundle holds none of it). The writing of the scenario is not watched: it has its own record. Until the module has loaded,
  // and in a production build always, the calls are the provider's own.
  // The provider the session's calls go through is useSession's, which counts each call on the session (engine/calls.ts).
  const counting = api.provider;
  const [watched, setWatched] = useState<{ of: Provider; provider: Provider } | null>(null);
  useEffect(() => {
    if (import.meta.env.DEV) {
      let live = true;
      import('@/dev/call-record')
        .then((m) => {
          if (live) setWatched({ of: counting, provider: m.watchProvider({ store, provider: counting, sessionId }).provider });
        })
        .catch(() => {});
      return () => {
        live = false;
      };
    }
    return undefined;
  }, [store, counting, sessionId]);
  const calls = watched !== null && watched.of === counting ? watched.provider : counting;
  const { state, content } = api;
  // The settings the glossary and the plain words follow, read once as the session opens. Until they are read, and if
  // they cannot be, nothing is glossed and no plain words are shown.
  const [settings, setSettings] = useState<Pick<Settings, 'glossaryChoice' | 'startingPoint'> | null>(null);
  useEffect(() => {
    let live = true;
    store
      .getSettings()
      .then((s) => {
        if (live) setSettings(s);
      })
      .catch((e: unknown) => console.warn('Could not read saved settings.', e));
    return () => {
      live = false;
    };
  }, [store]);
  // A draft session has no content until its scenario is stored: its topic cards are loaded alone, for Frame's words.
  const [draftCards, setDraftCards] = useState<{ of: SituationDraft; content: Content } | null>(null);
  const draftScenario = api.draft;
  useEffect(() => {
    if (content || !draftScenario || draftScenario.topics.length === 0) return undefined;
    let live = true;
    catalog
      .load(draftScenario.topics)
      .then((c) => {
        if (live) setDraftCards({ of: draftScenario, content: c });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [catalog, content, draftScenario]);
  // State A: the learner pressed I'm ready on a draft. State B (the writing failed) is the hook's.
  const [waitingOn, setWaitingOn] = useState(false);
  // The later question's unsent text, kept here so it survives the margin's move from Analyze to Advise.
  const [lateText, setLateText] = useState('');
  const failedPhase = api.drafting?.phase === 'failed' || api.drafting?.phase === 'unsaved';
  const draftView: 'frame' | 'waiting' | 'failed' = failedPhase ? 'failed' : waitingOn ? 'waiting' : 'frame';
  const root = useRef<HTMLElement>(null);
  const tryAgain = useRef<HTMLButtonElement>(null);
  const backHome = useRef<HTMLButtonElement>(null);
  const missingHome = useRef<HTMLButtonElement>(null);
  const unreadableTry = useRef<HTMLButtonElement>(null);
  const waiting = useRef<HTMLParagraphElement>(null);
  const goneRegion = useRef<HTMLDivElement>(null);
  const lastSettled = useRef(api.settled);
  const busyRef = useRef<HTMLParagraphElement>(null);
  // The live view (Task 18): the learner's to open, beside the stage, and closed whenever a session starts. In memory only.
  const [liveOpen, setLiveOpen] = useState(false);
  const liveControl = useRef<HTMLButtonElement>(null);
  const liveWasOpen = useRef(false);
  useEffect(() => setLiveOpen(false), [sessionId]);
  // Closed: focus returns to its control, if it had gone into the view.
  useLayoutEffect(() => {
    const was = liveWasOpen.current;
    liveWasOpen.current = liveOpen;
    if (!was || liveOpen) return;
    const at = document.activeElement;
    if (at === null || at === document.body || !document.contains(at) || at.closest('[data-live-view]')) liveControl.current?.focus({ preventScroll: true });
  }, [liveOpen]);

  // While a call runs, or Done for now is saving, the control the learner pressed is disabled, and a disabled control that has
  // focus drops it to the page. In the commit that disables it, focus goes to the busy line, which says what is running (or,
  // while saving, to the stage's heading); the rule below takes it on once the call settles. A learner already in a control
  // that is still usable keeps it.
  // The busy line is a live region whose text appears in the same commit: with focus moved onto it, a screen reader would say it
  // twice (once for the focus, once for the live update). So when it takes focus it stops being live (aria-live="off", set here,
  // in the commit, before the browser reports the change) and the focus alone says it; it is live again once the call is over.
  // A learner whose focus was not lost (a pointer press, or a control still usable) hears it once, as a live update.
  // `waitFrom` is where focus was once the wait began (after any move here), so the rule below can tell a learner who moved.
  const waitFrom = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const el = root.current;
    const line = busyRef.current;
    if (!el || !(api.busy || api.finishing)) {
      line?.removeAttribute('aria-live');
      return;
    }
    const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
    if (!(a && a !== document.body && a.isConnected && a.disabled !== true)) {
      const onLine = api.busy && line?.textContent ? line : null;
      if (onLine) onLine.setAttribute('aria-live', 'off');
      (onLine ?? el.querySelector<HTMLElement>('[data-stage-heading]'))?.focus({ preventScroll: true });
    }
    if (waitFrom.current === null) waitFrom.current = document.activeElement;
  });

  // Focus is never left on nothing. After a call settles it returns to the stage's home control;
  // after any other action that removed or disabled the focused control, it goes there too.
  // It never moves while the learner is in a control that is still usable, and a learner who moved to a usable control while
  // the call ran stays there when it settles.
  useEffect(() => {
    const el = root.current;
    if (!el || api.busy) return;
    const from = waitFrom.current;
    waitFrom.current = null;
    // In place of Frame, state A and state B put focus themselves.
    if (draftView !== 'frame') return;
    const forced = api.settled !== lastSettled.current;
    lastSettled.current = api.settled;
    const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
    // The busy line held focus only while the call ran (above); once it settles, focus goes on from there.
    const lost = !a || a === document.body || !a.isConnected || a.disabled === true || a === busyRef.current;
    if (lost === false && from !== null && a !== from) return;
    if (!forced && !lost) return;
    const home =
      el.querySelector<HTMLElement>('[data-home]:not(:disabled)') ?? el.querySelector<HTMLElement>('[data-stage-heading]');
    if (home && home !== a) home.focus({ preventScroll: true });
  });

  const shownStage: Stage | null = state ? (state.stage === 'done' ? 'reflect' : state.stage) : null;
  useEffect(() => {
    if (shownStage) onStage?.(shownStage);
  }, [shownStage, onStage]);

  // The failure screen replaces whatever had focus: it goes to Try again, and back there when a retry fails.
  useEffect(() => {
    if (api.cardsFailed && !api.loading) tryAgain.current?.focus({ preventScroll: true });
  }, [api.cardsFailed, api.loading]);
  // The cannot-be-used screen has nothing to try again: focus goes to Back to Home. In the same commit that shows the
  // screen (a layout effect), so there is no moment between the waiting line going and focus landing.
  useLayoutEffect(() => {
    if (api.cardsUnusable && !api.loading) backHome.current?.focus({ preventScroll: true });
  }, [api.cardsUnusable, api.loading]);

  // "Could not be found" replaces the waiting line, which had focus: it goes to Back to Home, the screen's one control,
  // in the same commit.
  useLayoutEffect(() => {
    if (api.missing) missingHome.current?.focus({ preventScroll: true });
  }, [api.missing]);

  // The could-not-be-opened-just-now screen: focus goes to Try again, in the same commit that shows it, and back
  // there when a retry fails again.
  useLayoutEffect(() => {
    if (api.unreadable && !api.loading) unreadableTry.current?.focus({ preventScroll: true });
  }, [api.unreadable, api.loading]);

  // The waiting line takes focus when it appears: before the session shows, and under a Try again that is
  // out (the button is disabled meanwhile, so focus would otherwise rest on nothing). In the commit that shows it,
  // so a screen handing over to this one (the waiting screen of a written scenario) leaves no moment between.
  const waitingShown = !api.missing && !api.cardsUnusable && (api.cardsFailed || api.unreadable ? api.loading : !state || (!content && !api.draft));
  useLayoutEffect(() => {
    if (waitingShown) waiting.current?.focus({ preventScroll: true });
  }, [waitingShown]);
  // Before the session first shows, the waiting line is the app's shared one where there is one (OneWaitingLine, R43): it held focus
  // through the depth check, and is the same node here. A Try again's line, under its button, is this screen's own. Focus leaves the
  // shared line as it leaves this screen's own: the stage's heading, or the screen shown in place of the session, takes it as it shows.
  const firstWait = !api.scenarioGone && !api.cardsFailed && !api.cardsUnusable && !api.unreadable && !api.missing && (!state || (!content && !api.draft));
  const sharedLine = useSharedWaitingLine(firstWait);

  // Back to Frame from state A or B: focus goes to Frame's home control in the commit that shows Frame again.
  const lastView = useRef(draftView);
  const inFrame = state?.stage === 'frame';
  useLayoutEffect(() => {
    const was = lastView.current;
    lastView.current = draftView;
    // Go on leaves state A for Analyze, whose heading takes focus itself.
    if (was === draftView || draftView !== 'frame' || !inFrame) return;
    const el = root.current;
    const home = el?.querySelector<HTMLElement>('[data-home]:not(:disabled)') ?? el?.querySelector<HTMLElement>('[data-stage-heading]');
    home?.focus({ preventScroll: true });
  }, [draftView, inFrame]);

  // The deleted-scenario line replaces the session, and takes focus in the commit that shows it.
  useLayoutEffect(() => {
    if (api.scenarioGone) goneRegion.current?.focus({ preventScroll: true });
  }, [api.scenarioGone]);

  const waitingLine = (
    <p ref={waiting} role="status" tabIndex={-1} className="mt-4 rounded" style={{ color: 'var(--muted)' }}>
      {GETTING_READY}
    </p>
  );

  if (api.scenarioGone) {
    // In place of the session: nothing more is saved and no call is made (the stages, and their calls, are gone).
    return (
      <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
        <div ref={goneRegion} role="alert" tabIndex={-1} className={`rounded ${FOCUS}`}>
          <p className="mb-4">{SCENARIO_DELETED}</p>
          <button type="button" onClick={onExit} className={QUIET_CLASS} style={QUIET}>
            {exitLabel}
          </button>
        </div>
      </section>
    );
  }

  if (api.cardsFailed) {
    // In place of the session: nothing is changed or lost, and no session is shown on unchecked cards.
    return (
      <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
        <p role="alert" className="mb-4">
          {CARDS_FAILED}
        </p>
        <div className="flex flex-wrap gap-3">
          <button ref={tryAgain} type="button" onClick={api.retry} disabled={api.loading} className={QUIET_CLASS} style={QUIET}>
            Try again
          </button>
          <button type="button" onClick={onExit} className={QUIET_CLASS} style={QUIET}>
            {exitLabel}
          </button>
        </div>
        {api.loading && waitingLine}
      </section>
    );
  }

  if (api.cardsUnusable) {
    // In place of the session, with no Try again: the cards arrived and failed their checks, so asking again
    // cannot help. The stored session is only marked cannotOpen (useSession), so Home stops offering it.
    return (
      <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
        <div role="alert" className="mb-4">
          <h2 className="mb-2 text-lg font-semibold">{CARDS_UNUSABLE}</h2>
          <p>{CARDS_UNUSABLE_DETAIL}</p>
        </div>
        <button ref={backHome} type="button" onClick={onExit} className={QUIET_CLASS} style={QUIET}>
          {exitLabel}
        </button>
      </section>
    );
  }

  if (api.unreadable) {
    // The missing screen's layout, for a read that failed: nothing is marked or saved, and Try again runs the
    // resolution again (disabled while it is out, with the waiting line under it).
    return (
      <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
        <p className="mb-4">{SESSION_UNREADABLE}</p>
        <div className="flex flex-wrap gap-3">
          <button ref={unreadableTry} type="button" onClick={api.retry} disabled={api.loading} className={QUIET_CLASS} style={QUIET}>
            Try again
          </button>
          <button type="button" onClick={onExit} className={QUIET_CLASS} style={QUIET}>
            {exitLabel}
          </button>
        </div>
        {api.loading && waitingLine}
      </section>
    );
  }

  if (api.missing) {
    return (
      <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
        <p className="mb-4">This session could not be found.</p>
        <button ref={missingHome} type="button" onClick={onExit} className={QUIET_CLASS} style={QUIET}>
          {exitLabel}
        </button>
      </section>
    );
  }
  if (!state || (!content && !api.draft)) {
    if (sharedLine) return null;
    return (
      <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
        {waitingLine}
      </section>
    );
  }

  // The whole scenario once stored; until then, the draft the session opened on (Frame only).
  const whole = content ? content.scenario(state.scenarioId) : null;
  const scenario = whole ?? api.draft!;
  const stage = state.stage === 'done' ? 'reflect' : state.stage;

  const doneForNow = async () => {
    if (stage === 'reflect' && whole) {
      // Waits a little for a call in flight, then cancels it; never held up by one that hangs.
      if (!(await api.finishSession(whole))) return;
    } else api.cancel();
    onExit();
  };
  /** I'm ready, and Go on in state A: Analyze, only once the whole scenario is stored; until then, state A. */
  const toAnalyze = () => {
    // A draft session has no content until its scenario is stored and resolved (useSession).
    if (!content) return setWaitingOn(true);
    setWaitingOn(false);
    api.commit(openPoint(toAnalyse(state, Date.now()), content, Date.now()));
  };
  const generated = scenarioLine(scenario);
  const own = scenario.source === 'own';
  const cards = content ?? (draftCards !== null && draftCards.of === scenario ? draftCards.content : null);
  const words: StageWords = {
    terms: cards ? glossTerms(cards, scenario) : [],
    on: settings !== null && glossaryOn(settings, state.level),
    content: settings !== null ? cards : null,
    startingPoint: settings?.startingPoint ?? null,
  };
  const busyLine = api.busy ? (stage === 'frame' || api.askingLate ? 'Checking with your colleague…' : 'The mentor is reading…') : '';
  // The one question to the colleague after Frame, offered in the margin of Analyze and Advise. An own session's margin
  // (FromYourQuestions' own branch) has no box: there is no colleague, and askLate refuses its scenario.
  const late = whole ? { api, provider: calls, scenario: whole, text: lateText, onText: setLateText } : undefined;

  return (
    // While the live view is open its width is kept clear from xl, so it stands beside the stage, never over it, and the stage keeps
    // a column wide enough to read and type in. Below xl the view covers the viewport instead (LiveView.tsx).
    <div data-session-frame="" className={liveOpen ? 'xl:pr-[30rem]' : undefined}>
    <section ref={root} className="mx-auto grid max-w-4xl gap-6 px-4 py-6 sm:grid-cols-[1fr_210px]" style={{ fontFamily: 'var(--font-ui)' }}>
      <div className="min-w-0">
        <p className={`${generated ? 'mb-1' : 'mb-4'} text-sm`} style={{ color: 'var(--muted)' }}>
          {`Scenario: ${scenario.title}`}
        </p>
        {generated && (
          <p className={`${own ? 'mb-1' : 'mb-4'} text-sm`} style={{ color: 'var(--muted)' }}>
            {generated}
          </p>
        )}
        {own && (
          <p data-own-sent="" className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
            {`${ownDestinationLine(provider)} ${OWN_SENT_LINE}`}
          </p>
        )}
        {stage === 'frame' && (
          // Kept mounted under state A and B, so Back to Frame finds it as it was.
          <div hidden={draftView !== 'frame'}>
            <FrameStage
              api={api}
              state={state}
              scenario={scenario}
              provider={calls}
              below={api.bornDraft ? <DraftingLine writing={api.drafting !== null} /> : undefined}
              onReady={toAnalyze}
              words={words}
            />
          </div>
        )}
        {stage === 'frame' && draftView === 'waiting' && (
          <DraftWaiting
            at={api.drafting && 'at' in api.drafting ? api.drafting.at : null}
            ready={api.drafting === null && content !== null}
            onBack={() => setWaitingOn(false)}
            onGo={toAnalyze}
          />
        )}
        {stage === 'frame' && draftView === 'failed' && (
          <DraftFailed
            detail={api.drafting?.phase === 'failed' ? api.drafting.detail : null}
            unsaved={api.drafting?.phase === 'unsaved'}
            onRetry={() => {
              setWaitingOn(false);
              api.retryQuestions();
            }}
            onHome={onExit}
          />
        )}
        {whole && content && stage === 'analyse' && <AnalyseStage api={api} state={state} content={content} provider={calls} store={store} words={words} />}
        {whole && content && stage === 'advise' && <AdviseStage api={api} state={state} content={content} provider={calls} />}
        {whole && content && stage === 'reflect' && <ReflectStage api={api} state={state} content={content} provider={calls} store={store} onFinish={doneForNow} onReplay={onReplay ? () => onReplay(content.scenario(state.scenarioId), state) : undefined} />}
        <p ref={busyRef} role="status" tabIndex={-1} className={`mt-2 rounded text-sm ${FOCUS}`} style={{ color: 'var(--muted)', minHeight: '1.25em' }}>
          {busyLine}
        </p>
        {api.saveFailed && (
          <p role="alert" className="mt-4">
            Your progress couldn't be saved. Press Done for now to try again.
          </p>
        )}
        <div className="mt-6">
          <button
            type="button"
            onClick={doneForNow}
            disabled={api.finishing}
            data-home={stage === 'reflect' && state.variantReply !== null ? '' : undefined}
            className={QUIET_CLASS}
            style={QUIET}
          >
            Done for now
          </button>
        </div>
      </div>
      <aside className="rounded p-3" style={{ background: 'var(--margin)' }}>
        <StageRail current={stage} />
        {/* From Analyze on: in Frame no point has begun, and the numbered chain would show the points before they come. */}
        {whole && content && stage !== 'frame' && (
          <button
            ref={liveControl}
            type="button"
            data-live-control=""
            aria-expanded={liveOpen}
            onClick={() => setLiveOpen((o) => !o)}
            className={`mb-3 w-full rounded px-3 py-1 text-left text-sm font-semibold ${FOCUS}`}
            style={QUIET}
          >
            {LIVE_OPEN}
          </button>
        )}
        {stage === 'analyse' && content && <SessionPanel state={state} content={content} late={late} />}
        {stage === 'advise' && <FromYourQuestions state={state} own={own} given={content ? givenFacts(state, content.scenario(state.scenarioId)) : []} late={late} />}
      </aside>
    </section>
    {liveOpen && whole && stage !== 'frame' && <LiveView scenario={whole} state={state} onClose={() => setLiveOpen(false)} />}
    </div>
  );
}
