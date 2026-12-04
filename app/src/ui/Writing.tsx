import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addCalls, counted, type CallCounts } from '@/engine/calls';
import { CardLoadError, type Catalog } from '@/content/catalog';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { fitDue } from '@/engine/fit';
import { generateScenario, planAsWritten, type GenerateProgress } from '@/engine/generate';
import { lessTarget } from '@/engine/generate-shape';
import { offeredSeeds, type GeneratePlan } from '@/engine/picker';
import type { Provider } from '@/provider/types';
import { devAttemptRecord } from '@/store/attempt-record';
import type { Store } from '@/store/db';
import { CARDS_FAILED, CARDS_UNUSABLE, CARDS_UNUSABLE_DETAIL, failFact, failMessage, LOCAL_MODEL_FACT, WRITING_SITUATION, writingQuestion } from '@/ui/failures';
import { FocusHeading } from '@/ui/FocusHeading';
import { QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { earlierHeld, freeScenarioId } from '@/ui/session/sessionContent';
import type { DraftStart } from '@/ui/session/Drafting';

export const WRITING = 'Writing a scenario for you…';
/** The written reply could not be used: nothing is stored and no session starts. */
export const COULD_NOT_WRITE =
  "This model could not write a scenario in the mentor's format. Try again, choose a different model, or do a reviewed scenario again.";
/** COULD_NOT_WRITE where there is no reviewed scenario to do: it names only the controls on the screen. */
export const COULD_NOT_WRITE_NO_SEED = "This model could not write a scenario in the mentor's format. Try again, or choose a different model.";
/** A refusal where there is no reviewed scenario to do. */
export const REFUSED_NO_SEED = 'The provider declined to write that scenario. Try again.';
/** Beside Do a reviewed scenario again when the reviewed scenario offered is another level's (offeredSeeds' fallback). */
export const FALLBACK_SEEDS_LINE = "This build's scenarios are written with extra guidance. More levels arrive in a later build.";
/** Home's sentence for a start that failed (its twin is the line under the doors in Home.tsx). */
export const START_FAILED = "That scenario couldn't be started. Try again.";

type View =
  | { kind: 'writing'; at: GenerateProgress | null }
  | { kind: 'failed'; message: string }
  | { kind: 'cards'; why: 'fetch' | 'check' };

/** The ids of the cards a plan's scenario will be written from: its target habits and its topics. */
const cardIdsOfPlan = (plan: GeneratePlan) => [...new Set([...plan.targets.map((t) => t.habit), ...plan.topics])];

/** The most topic cards fetched beyond the plan's own, for the fit call to choose among. */
const CANDIDATE_TOPICS_MAX = 5;

/**
 * The content with the candidate topics the fit call may choose among, where the plan as it will be written is due one (`fitDue`):
 * the topic ids the catalog's index names for the statement's habit and for the anchor, beside the plan's own, at most five. Each card
 * is fetched on its own, from the app's own origin as every card is, and best effort: a card that does not load is not offered, and
 * nothing about it is shown. With none loaded, or if the content cannot then be put together, the content as it was. The content
 * the writer is given is also the one the questions are written from (`onDraft`), so a topic chosen is held there.
 */
async function withCandidateTopics(catalog: Catalog, plan: GeneratePlan, loaded: Content, earlier: Scenario | null): Promise<Content> {
  // Best effort as a whole: whatever throws or rejects while the candidates are looked up or loaded (the plan helper, the index, the
  // sampler, a fetch, the putting together) leaves the writing going on the content as it was, and shows nothing.
  try {
    if (!fitDue(planAsWritten(plan, loaded))) return loaded;
    const own = cardIdsOfPlan(plan);
    const entries = catalog.index().entries;
    const named = [lessTarget(plan)?.habit, plan.anchor].flatMap((h) => [...(entries.find((e) => e.id === h)?.topics ?? [])]);
    const candidates = [...new Set(named)].filter((id) => !own.includes(id) && !catalog.sampleOnly(id)).slice(0, CANDIDATE_TOPICS_MAX);
    if (candidates.length === 0) return loaded;
    const got = (await Promise.all(candidates.map((id) => catalog.load([id]).then(() => id, () => null)))).filter((id): id is string => id !== null);
    if (got.length === 0) return loaded;
    const more = await catalog.load([...own, ...got]);
    return earlier ? more.withScenarios([earlier]) : more;
  } catch {
    return loaded;
  }
}

/** A new scenario id that no bundled scenario holds (a stored scenario under a bundled id would never run). */
function newScenarioId(catalog: Catalog): string {
  let id = crypto.randomUUID();
  while (!freeScenarioId(catalog, id)) id = crypto.randomUUID();
  return id;
}

/**
 * The waiting screen: it waits only for the situation. As soon as the situation has passed its checks this run stops
 * (before any question is asked for) and `onDraft` hands it over, so the session opens in Frame on it while its
 * questions are written there, and saved there once they pass (useSession). Nothing is stored here. One run per mount
 * and per Try again; Cancel and unmount abort the call in flight.
 */
export function Writing({
  catalog,
  provider,
  plan,
  store,
  onCancel,
  onSeedAgain,
  onDraft,
}: {
  /** The cards the scenario is written from are loaded from here when the run starts. */
  catalog: Catalog;
  provider: Provider;
  plan: GeneratePlan;
  /**
   * Where the earlier written scenario a look-alike's plan names is read from (earlierHeld), and where a development build keeps
   * its record of each attempt (store/attempt-record.ts).
   */
  store?: Store;
  /** Back to Home: Cancel, and Back to Home after a failure. */
  onCancel: () => void;
  /** Do a reviewed scenario again: given the reviewed scenario offered. */
  onSeedAgain?: (scenarioId: string) => void;
  /** The situation has passed its checks: open the session in Frame on it. */
  onDraft: (start: DraftStart) => void;
}) {
  const [view, setView] = useState<View>({ kind: 'writing', at: null });
  const [attempt, setAttempt] = useState(0);
  // Every model call this screen makes, over every Try again, counted and handed over with the situation: the session it opens
  // starts its record of calls from them.
  const writingCalls = useRef<CallCounts | undefined>(undefined);
  const made = useMemo(() => counted(provider, (purpose) => (writingCalls.current = addCalls(writingCalls.current, { [purpose]: 1 }))), [provider]);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const tryRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const controller = useRef<AbortController | null>(null);
  // One press at a time on the failure views: a second press of any button does nothing until the first has settled.
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const mounted = useRef(true);
  // The failure message: focus rests here while the buttons are disabled, so it never falls to the page body.
  const holdRef = useRef<HTMLElement>(null);
  const headingId = useId();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // The reviewed scenario this learner would be offered (their level's, or the nearest level's).
  const offered = offeredSeeds(catalog, plan.level);
  const seed = onSeedAgain ? offered.seeds[0] : undefined;

  useEffect(() => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    const live = () => !ctrl.signal.aborted;
    // A new run is the screen changing: the press that started it has settled.
    busy.current = false;
    setPending(false);
    setView({ kind: 'writing', at: null });

    const run = async () => {
      let loaded: Content;
      try {
        loaded = await catalog.load(cardIdsOfPlan(plan));
      } catch (e) {
        console.warn("Could not load the cards this scenario is written from.", e);
        // Only a rejection that says it is a check failure is one; anything else is a fetch worth trying again.
        const why = e instanceof CardLoadError && e.why === 'check' ? 'check' : 'fetch';
        if (live()) setView({ kind: 'cards', why });
        return;
      }
      if (!live()) return;
      // A look-alike built on a written scenario kept on this device: the writer is given that one scenario, the one the plan
      // names, and no other. Not held now (or no store): the plan is written with nothing to contrast with (planAsWritten).
      const earlier = store
        ? await earlierHeld(catalog, store, plan).catch((e: unknown) => {
            console.warn('Could not read the earlier scenario; the look-alike is written without it.', e);
            return null;
          })
        : null;
      if (!live()) return;
      if (earlier) loaded = loaded.withScenarios([earlier]);
      loaded = await withCandidateTopics(catalog, plan, loaded, earlier);
      if (!live()) return;
      const scenarioId = newScenarioId(catalog);
      const record = devAttemptRecord({ store, provider, plan, scenarioId });
      const r = await generateScenario(made, plan, loaded, scenarioId, {
        signal: ctrl.signal,
        onAttempt: record.onAttempt,
        onReview: record.onReview,
        // The clash check after the situation (Task 69): made here, before the hand-over; never on the session screen's writing of the points.
        onClash: record.onClash,
        onProgress: (at) => live() && setView({ kind: 'writing', at }),
        // Stopped here, before the first question is asked for: the session screen writes them on this situation.
        onSituation: (draft, situation) => {
          if (!live()) return;
          record.handedOver();
          ctrl.abort();
          const calls = writingCalls.current;
          onDraft({ plan, content: loaded, scenarioId, draft, situation, ...(calls === undefined ? {} : { calls: { ...calls } }) });
        },
      });
      void record.finish(r); // never waited for: a slow or failed write cannot hold the session
      if (!live()) return;
      const couldNotWrite = () => setView({ kind: 'failed', message: seed ? COULD_NOT_WRITE : COULD_NOT_WRITE_NO_SEED });
      if (!r.ok) {
        if (r.reason === 'unusable') return couldNotWrite();
        const message = r.reason === 'refused' && !seed ? REFUSED_NO_SEED : failMessage(provider.id, r.reason, 'home');
        return setView({ kind: 'failed', message });
      }
      // A run that is still live with a whole scenario never handed over its situation: nothing can open on it.
      return couldNotWrite();
    };
    run().catch((e: unknown) => {
      console.warn('Writing the scenario failed unexpectedly.', e);
      if (live()) setView({ kind: 'failed', message: failMessage(provider.id, 'provider', 'home') });
    });
    return () => ctrl.abort();
    // One run per mount and per Try again; the plan and provider of a mounted screen do not change.
  }, [attempt]);

  // Focus is never left on nothing: each view puts it on its first control in the commit that shows it.
  // While a press is pending the buttons are disabled, so focus goes to the message; when it settles, back to the first control.
  useLayoutEffect(() => {
    if (view.kind === 'writing') cancelRef.current?.focus({ preventScroll: true });
    else if (pending) holdRef.current?.focus({ preventScroll: true });
    else if (view.kind === 'cards' && view.why === 'check') backRef.current?.focus({ preventScroll: true });
    else tryRef.current?.focus({ preventScroll: true });
  }, [view.kind, pending]);

  const cancel = () => {
    controller.current?.abort();
    onCancel();
  };
  /** Runs one press of a failure-view button: nothing happens while another is unsettled. `go` may return a promise. */
  const press = (go: () => unknown, settlesWithScreen = false) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setStartFailed(false);
    if (settlesWithScreen) return void go();
    const release = () => {
      busy.current = false;
      if (mounted.current) setPending(false);
    };
    let result: Promise<unknown>;
    try {
      result = Promise.resolve(go());
    } catch (e) {
      result = Promise.reject(e);
    }
    result.then(release, (e: unknown) => {
      console.warn('A press on the waiting screen failed.', e);
      if (mounted.current) setStartFailed(true);
      release();
    });
  };
  // A new run releases it when it starts.
  const tryAgain = () => press(() => setAttempt((n) => n + 1), true);
  // Back to Home is never held by a pending press: a start that hangs must not trap the learner. A second press is harmless.
  const leave = cancel;
  const section = 'mx-auto max-w-xl px-4 py-12';
  const backHome = (
    <button ref={backRef} type="button" onClick={leave} className={QUIET_CLASS} style={QUIET}>
      Back to Home
    </button>
  );

  if (view.kind === 'cards') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        {view.why === 'fetch' ? (
          <p ref={holdRef as React.RefObject<HTMLParagraphElement>} tabIndex={-1} role="alert" className="mb-4">
            {CARDS_FAILED}
          </p>
        ) : (
          <div ref={holdRef as React.RefObject<HTMLDivElement>} tabIndex={-1} role="alert" className="mb-4">
            <h2 className="mb-2 text-lg font-semibold">{CARDS_UNUSABLE}</h2>
            <p>{CARDS_UNUSABLE_DETAIL}</p>
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          {view.why === 'fetch' && (
            <button ref={tryRef} type="button" disabled={pending} onClick={tryAgain} className={QUIET_CLASS} style={QUIET}>
              Try again
            </button>
          )}
          {backHome}
        </div>
      </section>
    );
  }

  if (view.kind === 'failed') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        <p ref={holdRef as React.RefObject<HTMLParagraphElement>} tabIndex={-1} role="alert" className="mb-2">
          {view.message}
          {/* A space between the two sentences, so the alert's text reads as two sentences (the span is drawn as a block). */}
          {failFact(view.message, 'home') && ' '}
          {failFact(view.message, 'home') && (
            <span className="mt-2 block text-sm" style={{ color: 'var(--muted)' }}>
              {failFact(view.message, 'home')}
            </span>
          )}
        </p>
        <p role="status" className="mb-2">
          {startFailed ? START_FAILED : ''}
        </p>
        {seed && offered.fallback && (
          <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
            {FALLBACK_SEEDS_LINE}
          </p>
        )}
        <div className="mt-4 flex flex-wrap gap-3">
          <button ref={tryRef} type="button" disabled={pending} onClick={tryAgain} className={QUIET_CLASS} style={QUIET}>
            Try again
          </button>
          {seed && onSeedAgain && (
            <button type="button" disabled={pending} onClick={() => press(() => onSeedAgain(seed.id))} className={QUIET_CLASS} style={QUIET}>
              Do a reviewed scenario again
            </button>
          )}
          {backHome}
        </div>
      </section>
    );
  }

  const step = view.at === null ? '' : view.at.step === 'situation' ? WRITING_SITUATION : writingQuestion(view.at.n, view.at.of);
  return (
    <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading id={headingId} className="mb-2 text-xl font-semibold">
        {WRITING}
      </FocusHeading>
      <div role="status" className="rounded">
        <p className="mb-2" style={{ color: 'var(--muted)', minHeight: '1.5em' }}>
          {step}
        </p>
      </div>
      {provider.id === 'ollama' && (
        <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
          {LOCAL_MODEL_FACT}
        </p>
      )}
      <button ref={cancelRef} type="button" aria-describedby={headingId} onClick={cancel} className={`mt-2 ${QUIET_CLASS}`} style={QUIET}>
        Cancel
      </button>
    </section>
  );
}
