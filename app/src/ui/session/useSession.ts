import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addCalls, counted, type CallCounts } from '@/engine/calls';
import { CardLoadError, type Catalog } from '@/content/catalog';
import type { Content } from '@/content/load';
import type { Level, Scenario } from '@/content/schema';
import { openPoint, resumeSession } from '@/engine/analyse';
import { devAttemptRecord } from '@/store/attempt-record';
import { generateScenario, type SituationDraft, type Written } from '@/engine/generate';
import { applySession, mapMoves, type HabitRecord } from '@/engine/progress';
import { finish } from '@/engine/reflect';
import type { Target } from '@/engine/picker';
import { adoptSession, startOnDraft, startSession, type SessionState } from '@/engine/session';
import type { FailReason, Provider } from '@/provider/types';
import { ScenarioGone, type Store } from '@/store/db';
import { failMessage } from '@/ui/failures';
import type { Drafting, DraftStart } from './Drafting';
import { freeScenarioId, sessionContent } from './sessionContent';
import { adoptKept, keepCards } from './cardCopies';
import { cardIdsOf } from '@/content/compact';
import type { Vocabulary } from '@/engine/own/identify';
import type { StreamText } from '@/engine/script-check';
import { loadBundledVocabulary } from '@/ui/own/OwnPaste';

/**
 * What went wrong with the last call: the mentor could not assess, or the provider failed. `struggling` is set on a
 * could-not-assess or unusable-reply problem told while SessionApi.struggling is true, and only on the newest such line:
 * its line then says STRUGGLING and RECOMMENDATION_NOTE (ProblemLine). It is taken off when a newer line takes it or the
 * line is lowered.
 */
export type Problem = ({ kind: 'could_not_assess' } | { kind: 'failure'; reason: FailReason; message: string }) & { struggling?: true };

/** This many calls in a row whose reply could not be used raise the struggling line (PRD §6.11, §7.9). */
export const STRUGGLING_AFTER = 2;

const unflagged = (p: Problem | null): Problem | null => {
  if (!p?.struggling) return p;
  const rest: Problem = { ...p };
  delete rest.struggling;
  return rest;
};

export type CallOutcome = { state: SessionState; couldNotAssess?: true; failure?: FailReason; repeat?: true };

export interface CallOptions {
  /**
   * The call was not started by the learner (Reflect's narrative), so settling it does not send
   * focus back to the stage's home control: it stays wherever the learner has put it.
   */
  keepFocus?: true;
  /**
   * The learner's one question to the colleague after Frame (askLate): while it is out `askingLate` is set; a failure
   * is told in Frame's words as `lateProblem`, beside the margin's box; and the stage's `problem` is left as it was, so a
   * stage line showing (Analyze's Move on with it) stays.
   */
  late?: true;
  /**
   * The call says nothing about whether the model can return the mentor's format (Reflect's narrative: a text call whose
   * failures are never shown), so it neither counts toward the struggling line nor lowers it. A call that made no request
   * of the provider is treated the same way without the option.
   */
  neutral?: true;
}

/** On Reflect, Done for now waits this long for a call in flight, then cancels it and finishes. */
export const FINISH_WAIT_MS = 5_000;

export interface SessionApi {
  state: SessionState | null;
  missing: boolean;
  /**
   * The session's stored scenario could not be read just now (the store's read rejected): it may be fine, so trying
   * again may work. Nothing was marked or saved, and Home still offers the session.
   */
  unreadable: boolean;
  /**
   * The content this session runs on: its own cards, fetched and checked, and its scenario, bundled or kept
   * on the device (sessionContent); null until loaded. The stages read cards only from here, so no stage is
   * ever shown on cards that were not checked.
   */
  content: Content | null;
  /** The session's cards could not be fetched: trying again may work. Nothing was changed or saved. */
  cardsFailed: boolean;
  /**
   * The session's cards, or its scenario, arrived and failed their checks (or name a card the catalog does not
   * have): a fault in the content, which trying again cannot fix. The stored session is marked `cannotOpen` (and
   * nothing else in it changes), so Home stops offering it.
   */
  cardsUnusable: boolean;
  /** Asks the catalog again for the session's cards (a failed fetch is not remembered; a successful one is). */
  retry(): void;
  /** The session and its cards are being read: at the start, and while a retry is out. */
  loading: boolean;
  /** A provider call is in flight. */
  busy: boolean;
  /** The call in flight is the learner's one question to the colleague after Frame (CallOptions.late). */
  askingLate: boolean;
  /** What went wrong with the last later question (CallOptions.late); null once one is out again or has been answered. */
  lateProblem: Problem | null;
  /** The mentor's acknowledgement as it streams in. */
  streaming: string;
  /**
   * The call in flight has handed over a preview (the point as it will stand once the reading is
   * done) and it is what is shown. Display only: a preview is never saved.
   */
  previewing: boolean;
  problem: Problem | null;
  /**
   * True once STRUGGLING_AFTER calls in a row in this visit ended as could-not-assess or `unusable`; false again after
   * a call that succeeds. A call that fails for another reason (a refusal, a rate limit, no connection) breaks the run
   * but does not lower the line once it is up; a cancelled call does neither. Only calls made through `call` count, and
   * only those that made a request of the provider and are not `neutral` (Reflect's narrative): the writing of a draft's
   * questions, and the review pass and clash check inside it, are not among them. While it is true, the struggling lines
   * go only on a could-not-assess or unusable-reply line (ruling R-M2-3).
   */
  struggling: boolean;
  /** Apply a synchronous engine step: shown, saved, and any old problem cleared. */
  commit(next: SessionState): void;
  /**
   * Run a provider call from the current state. `shown` is what to display meanwhile (the
   * pending mark); the call itself always gets the state from before it. Resolves true when
   * the call succeeded.
   */
  call(
    run: (
      before: SessionState,
      /** Adds `d` to the streaming text; with `how.replace`, replaces it (a refused stream cut back, engine/script-check.ts). */
      onText: StreamText,
      signal: AbortSignal,
      onPreview: (preview: SessionState) => void,
    ) => Promise<CallOutcome>,
    shown?: (s: SessionState) => SessionState,
    options?: CallOptions,
  ): Promise<boolean>;
  /** Cancels the call in flight, if any; its result, whenever it comes, is dropped. */
  cancel(): void;
  /** Counts settled calls, so the view can return focus once each one is over. */
  settled: number;
  /** finishSession is running (it may be waiting for a call to settle first). */
  finishing: boolean;
  /** The last finish could not save the habit records; the session was left at Reflect. */
  saveFailed: boolean;
  /**
   * Finish the session: wait for any call in flight (at most FINISH_WAIT_MS, then cancel it),
   * fold the session into the habit records once, then save it as done. If the habit records cannot be saved, the session stays
   * unfinished so a later finish retries, and this resolves false.
   */
  finishSession(scenario: Scenario): Promise<boolean>;
  /**
   * A session begun on a draft whose questions are not yet stored: where their writing stands. Null for every other
   * session, and from the moment the whole scenario and the session are stored and its content has resolved.
   */
  drafting: Drafting | null;
  /** The situation the session is shown on while `drafting` is set; null otherwise. */
  draft: SituationDraft | null;
  /** The session began on a draft (the line under Frame's heading stays, empty, once the questions are ready). */
  bornDraft: boolean;
  /**
   * After a failure of the writing: asks for the questions again on the same situation; after a failed save: saves
   * the scenario that passed again, with no call. Nothing otherwise, so a second press while the first runs is nothing.
   */
  retryQuestions(): void;
  /**
   * In a session on the learner's own scenario: the on-device check's vocabulary, loaded before the session shows,
   * with which the model text the later stages show is checked (ruling T26-c). Null in every other session, and when
   * it could not be loaded (then no model text that needs the check is accepted).
   */
  vocabulary: Vocabulary | null;
  /**
   * The vocabulary for an own session, loading it again when it could not be loaded before (M2): so Try again after a
   * failed load tries the load first. In some browsers a failed import of the chunk stays failed for the life of the page
   * (loadBundledVocabulary), so the load may fail again; then no model text that needs the check is accepted. Null in every other session, and when it still cannot be loaded.
   */
  ensureVocabulary(): Promise<Vocabulary | null>;
  /**
   * The session's scenario was deleted (perhaps in another tab) and a save was refused for it (ruling T26-k): nothing
   * more is saved and no call is made. The screen says so.
   */
  scenarioGone: boolean;
  /**
   * The provider every call of this session is to be made through: the one given, counted (engine/calls.ts `counted`). Each call
   * it makes is added to the session's `calls` when the session is next saved.
   */
  provider: Provider;
}

/** Starts and saves a session on `scenario`; `plan` is the picker's targets, kept on the session as why each habit was chosen. */
export async function createSession(store: Store, scenario: Scenario, level: Level, plan?: Target[]): Promise<string> {
  const id = crypto.randomUUID();
  await store.saveSession(startSession(scenario, level, Date.now(), id, plan));
  return id;
}

/**
 * `start`: the session begins in Frame on this draft (only the first value is read). Nothing of it is stored while its
 * questions are written: when the whole scenario has passed its checks, the scenario is saved, then the session as it
 * stands (adoptSession), and from then on it is an ordinary stored session, its content resolved by sessionContent.
 */
/** What a draft session tells its screen: whether it still counts as a draft, and that it has been stored. */
export interface DraftEvents {
  /**
   * True while the questions are written, failed, or their save failed (leaving then keeps nothing); false from the
   * moment the save begins, from which the work is kept.
   */
  onDraftChange?: (stillDraft: boolean) => void;
  /** The scenario and the session are both stored. Told even when the screen has gone meanwhile. */
  onStored?: () => void;
}

export function useSession(
  store: Store,
  catalog: Catalog,
  provider: Provider,
  sessionId: string,
  start?: DraftStart,
  events: DraftEvents = {},
  /** Loads the word list the check on model text needs in an own session; the app's own loader unless a test gives one. */
  loadVocabularyGiven?: () => Promise<Vocabulary>,
): SessionApi {
  const loadVocabulary = loadVocabularyGiven ?? loadBundledVocabulary;
  const begun = useRef(start).current;
  // The session's model calls: those already on the record (as it was loaded or last saved, or the calls that wrote a draft's
  // situation, handed over with it) and those made through `made` since. Each save adds the second to the first, once.
  const callsSaved = useRef<CallCounts | undefined>(begun?.calls);
  const callsSince = useRef<CallCounts>({});
  const made = useMemo(() => {
    const c = counted(provider, (purpose) => (callsSince.current = addCalls(callsSince.current, { [purpose]: 1 })!));
    // A request made by the call in flight (`call`), known by its signal: a call that made none is neutral to the struggling
    // line. The writing of a draft's questions, which runs beside Frame's calls through this same provider, has its own signal.
    const mark = (signal: AbortSignal | undefined) => {
      if (signal !== undefined && signal === controller.current?.signal) requested.current = signal;
    };
    return {
      ...c,
      structured: ((r) => {
        mark(r.signal);
        return c.structured(r);
      }) as Provider['structured'],
      text: (r) => {
        mark(r.signal);
        return c.text(r);
      },
    } satisfies Provider;
  }, [provider]);
  /** The session as it is saved: every call made so far is in its `calls`. */
  const withCalls = (s: SessionState): SessionState => {
    const all = addCalls(callsSaved.current, callsSince.current);
    callsSaved.current = all;
    callsSince.current = {};
    return all === undefined ? s : { ...s, calls: all };
  };
  // The check's vocabulary for a session on the learner's own scenario, and whether the session loaded is one.
  const [vocabulary, setVocabulary] = useState<Vocabulary | null>(null);
  const vocabularyRef = useRef<Vocabulary | null>(null);
  const ownLoaded = useRef(false);
  // A scenario kept in the store (not bundled): every save of this session requires it (ruling T26-k).
  const kept = useRef<string | null>(null);
  const [scenarioGone, setScenarioGoneNow] = useState(false);
  const gone = useRef(false);
  const told = useRef(events);
  told.current = events;
  const [state, setState] = useState<SessionState | null>(() => (begun ? startOnDraft(begun.draft, begun.plan.level, Date.now(), sessionId) : null));
  const [missing, setMissing] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const [content, setContent] = useState<Content | null>(null);
  const [cardsFailed, setCardsFailed] = useState(false);
  const [cardsUnusable, setCardsUnusable] = useState(false);
  const [loading, setLoading] = useState(!begun);
  const [drafting, setDraftingNow] = useState<Drafting | null>(begun ? { phase: 'writing', at: null } : null);
  const draftingRef = useRef(drafting);
  const stillDraft = (d: Drafting | null) => d !== null && d.phase !== 'saving';
  const setDrafting = (d: Drafting | null) => {
    const was = stillDraft(draftingRef.current);
    draftingRef.current = d;
    setDraftingNow(d);
    if (was !== stillDraft(d)) told.current.onDraftChange?.(stillDraft(d));
  };
  const [questionsAttempt, setQuestionsAttempt] = useState(0);
  // The draft's scenario and the session have been saved: from here every change is saved as for any session.
  const stored = useRef(!begun);
  // The whole scenario the draft session was adopted onto, once it passed: a Frame state from before (a call that
  // was out meanwhile) is carried onto it when it settles.
  const adoption = useRef<Written | null>(null);
  // A whole scenario that passed and could not be saved: Try the questions again saves it again rather than writing.
  const unsaved = useRef<Written | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [askingLate, setAskingLate] = useState(false);
  const [lateProblem, setLateProblem] = useState<Problem | null>(null);
  const [streaming, setStreaming] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  // Calls in a row, in this visit, whose reply could not be used; and whether the struggling line is up.
  const unusableRun = useRef(0);
  // The signal of the call in flight once it has made a request of the provider; null until it does.
  const requested = useRef<AbortSignal | null>(null);
  const strugglingRef = useRef(false);
  const [struggling, setStruggling] = useState(false);
  const [settled, setSettled] = useState(0);
  const [finishingNow, setFinishing] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const settling = useRef<Promise<void>>(Promise.resolve());
  const current = useRef<SessionState | null>(state);
  const inFlight = useRef(false);
  const finishing = useRef(false);
  const live = useRef(true);
  const saves = useRef<Promise<unknown>>(Promise.resolve());
  // The call in flight: its abort control and a ticket. A call whose ticket is no longer current
  // was cancelled, and whatever it returns is dropped.
  const controller = useRef<AbortController | null>(null);
  const ticket = useRef(0);
  const release = useRef<() => void>(() => {});

  // Saves run one after another, and a pending flag never reaches storage. A draft session is never saved: its
  // first save is the adoption's, once its scenario is whole.
  const save = useCallback(
    // Resolves true once this state is saved, false when it was not (nothing to save yet, the scenario gone, or the write failed).
    (s: SessionState): Promise<boolean> => {
      if (!stored.current || gone.current) return saves.current.then(() => false);
      const options = kept.current === null ? undefined : { requireScenario: kept.current };
      const run = saves.current.then(() => store.saveSession(resumeSession(withCalls(s)), options));
      const result = run.then(
        () => true,
        (e: unknown) => {
          if (e instanceof ScenarioGone) scenarioWentAway();
          else console.warn('Could not save the session; it will carry on in this window.', e);
          return false;
        },
      );
      saves.current = result;
      return result;
    },
    [store],
  );

  const show = (s: SessionState) => {
    current.current = s;
    setState(s);
  };
  /** A Frame state from before the adoption (a call that was out meanwhile), carried onto the whole scenario. */
  const onto = (s: SessionState): SessionState =>
    adoption.current && s.points.length === 0 ? adoptSession(s, adoption.current.scenario, adoption.current.targets) : s;

  useEffect(() => {
    live.current = true;
    // Nothing is known of the session this run loads: it is not treated as the learner's own until it is.
    ownLoaded.current = false;
    vocabularyRef.current = null;
    setVocabulary(null);
    // This run's own flag: a retry starts a new run, and an older one's results are dropped.
    let mine = true;
    const here = () => mine && live.current;
    if (!stored.current) {
      // A draft: nothing to read. The writing of its questions runs in its own effect.
      return () => {
        mine = false;
        live.current = false;
        controller.current?.abort();
      };
    }
    // A retry leaves the failure screen up (Try again disabled) until it settles.
    setLoading(true);
    // Nothing to show: no failure screen stays up over "could not be found".
    const notFound = () => {
      setCardsFailed(false);
      setCardsUnusable(false);
      setUnreadable(false);
      setMissing(true);
    };
    // A session whose content can never resolve is marked, once, so Home stops offering it. The record is read again
    // when the save's turn comes, so a newer save is not overwritten, and saved with the mark added and nothing else
    // changed: not through the engine, not through resumeSession. A session no longer in the store is not saved.
    const markCannotOpen = (loaded: SessionState) => {
      if (loaded.cannotOpen) return;
      saves.current = saves.current
        .then(async () => {
          const latest = await store.getSession<SessionState>(loaded.id);
          if (!latest || latest.cannotOpen) return;
          const marked: SessionState = { ...latest, cannotOpen: true };
          // Marked before the content resolves, so no kept scenario is known yet: nothing to require.
          await store.saveSession(marked);
        })
        .catch((e: unknown) => console.warn('Could not mark the session as one that cannot open.', e));
    };
    store
      .getSession<SessionState>(sessionId)
      .then(async (loaded) => {
        if (!here()) return;
        if (!loaded) return notFound();
        // The calls on the record are those saved; any made in this visit and not yet saved are added at the next save.
        callsSaved.current = loaded.calls;
        // The cards kept beside the session, where they are this build's, so its content needs no network (cardCopies.ts).
        const adopted = await adoptKept(store, catalog, loaded.id);
        if (!here()) return;
        // The scenario and its cards, resolved and checked before anything is shown or saved. A session
        // whose scenario cannot be had (retired, or a stored one that no longer passes) is as good as missing.
        const resolved = await sessionContent(catalog, store, loaded.scenarioId);
        if (!here()) return;
        // Kept now when no copy of these cards was: a session started here, one from before the copies, or one imported.
        if (resolved.kind === 'ready' && !cardIdsOf(resolved.scenario).every((id) => adopted.has(id))) void keepCards(store, catalog, loaded.id, resolved.scenario);
        if (resolved.kind === 'unreadable') {
          // Nothing is known about the record: not marked, not saved, and the learner may try again.
          setCardsFailed(false);
          setCardsUnusable(false);
          return setUnreadable(true);
        }
        if (resolved.kind === 'missing') {
          markCannotOpen(loaded);
          return notFound();
        }
        if (resolved.kind === 'cards_failed') {
          // Only a card that could not be fetched is worth asking for again, and only that one leaves the session unmarked.
          const unusable = resolved.error instanceof CardLoadError && resolved.error.why === 'check';
          console.warn(unusable ? "This scenario's cards arrived and could not be used." : "Could not load this scenario's cards.", resolved.error);
          if (unusable) markCannotOpen(loaded);
          // An earlier unreadable read is over: this screen replaces it.
          setUnreadable(false);
          setCardsFailed(!unusable);
          return setCardsUnusable(unusable);
        }
        const own = resolved.scenario.source === 'own';
        ownLoaded.current = own;
        // A scenario kept in this browser, not one the build bundles: its saves require it to be there still.
        kept.current = freeScenarioId(catalog, resolved.scenario.id) ? resolved.scenario.id : null;
        if (own) {
          // The check's vocabulary comes from the app's own build output; loading it sends nothing.
          const v = await loadVocabulary().catch((e: unknown) => {
            console.warn("The word list for checking the mentor's text could not be loaded; model text that needs it is not shown.", e);
            return null;
          });
          if (!here()) return;
          vocabularyRef.current = v;
          setVocabulary(v);
        }
        // Whether the teaching material is all reviewed is a question about the whole set: the catalog's.
        const held: Content = { ...resolved.content, allReviewed: () => catalog.allReviewed() };
        const resumed = resumeSession(loaded);
        const opened = openPoint(resumed, held, Date.now());
        setCardsFailed(false);
        setCardsUnusable(false);
        setUnreadable(false);
        setContent(held);
        show(opened);
        if (opened !== loaded) save(opened);
      })
      .catch((e: unknown) => {
        console.warn('Could not load the session.', e);
        if (here()) notFound();
      })
      .finally(() => {
        if (here()) setLoading(false);
      });
    return () => {
      mine = false;
      live.current = false;
      // Leaving the session (Done for now, Change provider, any unmount) stops the call in flight.
      controller.current?.abort();
    };
  }, [store, catalog, sessionId, save, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  /** The scenario is gone: the call in flight is stopped, nothing more is saved and no call is made (ruling T26-k). */
  function scenarioWentAway() {
    if (gone.current) return;
    gone.current = true;
    controller.current?.abort();
    if (live.current) setScenarioGoneNow(true);
  }

  const ensureVocabulary = async (): Promise<Vocabulary | null> => {
    if (!ownLoaded.current || vocabularyRef.current) return vocabularyRef.current;
    const v = await loadVocabulary().catch((e: unknown) => {
      console.warn("The word list for checking the mentor's text could not be loaded; model text that needs it is not shown.", e);
      return null;
    });
    if (v && live.current) {
      vocabularyRef.current = v;
      setVocabulary(v);
    }
    return v;
  };

  // The draft session's questions: written on the same situation, each run started by the session opening or by Try
  // the questions again. Leaving (unmount) aborts the run, and nothing is stored, until the save has begun.
  useEffect(() => {
    if (!begun) return;
    const ctrl = new AbortController();
    const alive = () => !ctrl.signal.aborted && live.current;
    const failed = (detail: string | null) => alive() && setDrafting({ phase: 'failed', detail });

    /** The whole scenario passed: saved, then the session as it stands, then its content resolved as any session's. */
    const keep = async (written: Written) => {
      setDrafting({ phase: 'saving', at: draftingRef.current && 'at' in draftingRef.current ? draftingRef.current.at : null });
      adoption.current = written;
      const adopted = onto(current.current!);
      current.current = adopted;
      // A call out keeps its own display until it settles, onto the adopted state.
      if (!inFlight.current) setState(adopted);
      // From here the work is kept: neither leaving nor anything else stops these two writes.
      let scenarioKept = false;
      const run = saves.current.then(async () => {
        await store.saveScenario(written.scenario);
        scenarioKept = true;
        stored.current = true;
        await store.saveSession(resumeSession(withCalls(current.current!)));
      });
      saves.current = run.catch(() => {});
      try {
        await run;
      } catch (e) {
        console.warn('Could not save the written scenario or its session.', e);
        stored.current = false;
        unsaved.current = written;
        if (live.current) setDrafting({ phase: 'unsaved', scenarioKept });
        // Left meanwhile: a scenario saved without its session would be kept with nothing offering it (ruling T26-d).
        else if (scenarioKept) discard(written.scenario.id);
        return;
      }
      unsaved.current = null;
      kept.current = written.scenario.id;
      told.current.onStored?.();
      if (!live.current) return;
      const resolved = await sessionContent(catalog, store, written.scenario.id);
      if (!live.current) return;
      if (resolved.kind !== 'ready') {
        // Stored, and its content could not be had just now: the session is read again as any stored session is.
        setDrafting(null);
        return retry();
      }
      // The whole scenario is stored, and its cards are held: they are kept beside the session from its start.
      void keepCards(store, catalog, current.current!.id, resolved.scenario);
      setContent({ ...resolved.content, allReviewed: () => catalog.allReviewed() });
      setDrafting(null);
    };

    const run = async () => {
      if (unsaved.current) return keep(unsaved.current);
      setDrafting({ phase: 'writing', at: null });
      const record = devAttemptRecord({ store, provider, plan: begun.plan, scenarioId: begun.scenarioId });
      const r = await generateScenario(made, begun.plan, begun.content, begun.scenarioId, {
        signal: ctrl.signal,
        situation: begun.situation,
        onAttempt: record.onAttempt,
        onReview: record.onReview,
        onProgress: (at) => alive() && setDrafting({ phase: 'writing', at }),
      });
      void record.finish(r); // never waited for: a slow or failed write cannot hold the session
      if (!alive()) return;
      if (!r.ok) return failed(r.reason === 'unusable' ? null : failMessage(provider.id, r.reason, 'draft'));
      // The last gate before anything is stored: the scenario on the cards it was written from.
      if (begun.content.withScenarios([r.value.scenario]).check(r.value.scenario).length > 0) return failed(null);
      await keep(r.value);
    };
    run().catch((e: unknown) => {
      console.warn('Writing the questions failed unexpectedly.', e);
      failed(failMessage(provider.id, 'provider', 'draft'));
    });
    return () => ctrl.abort();
    // One run per opening and per Try the questions again; the draft and provider of a mounted session do not change.
  }, [questionsAttempt]);

  // A written scenario saved without its session is removed when the learner leaves the screen that says its save
  // failed (ruling T26-d): Back to Home, or any other way out. If the delete fails, it is said in the console only.
  const discard = (id: string) => {
    store.deleteScenario(id).catch((e: unknown) => console.warn('Could not remove the scenario saved without its session.', e));
  };
  useEffect(
    () => () => {
      const d = draftingRef.current;
      if (d?.phase === 'unsaved' && d.scenarioKept && unsaved.current) discard(unsaved.current.scenario.id);
    },
    [],
  );

  const retryQuestions = () => {
    // Once per failure: a second call while the new run is writing does nothing.
    const phase = draftingRef.current?.phase;
    if (phase !== 'failed' && phase !== 'unsaved') return;
    setDrafting({ phase: 'writing', at: null });
    setQuestionsAttempt((n) => n + 1);
  };

  const commit = (next: SessionState) => {
    if (inFlight.current || gone.current) return;
    // No stage beyond Frame opens on a draft: Analyze needs the whole scenario, stored.
    if (draftingRef.current !== null && next.stage !== 'frame') return;
    const after = onto(next);
    setProblem(null);
    show(after);
    save(after);
  };

  const call: SessionApi['call'] = async (run, shown, options) => {
    const before = current.current;
    if (!before || inFlight.current || finishing.current || gone.current) return false;
    inFlight.current = true;
    const mine = ++ticket.current;
    const ctrl = new AbortController();
    controller.current = ctrl;
    requested.current = null;
    settling.current = new Promise<void>((r) => (release.current = r));
    setBusy(true);
    setAskingLate(options?.late === true);
    // A later question leaves a stage line that is showing (Analyze's Move on with it); it clears only its own.
    if (options?.late) setLateProblem(null);
    else setProblem(null);
    setStreaming('');
    if (shown) setState(shown(before));
    let r: CallOutcome;
    try {
      // A preview replaces the pending display while the call goes on; like it, it is shown and
      // never saved (current.current, the base of every save, stays the state from before).
      const preview = (p: SessionState) => {
        if (!live.current || mine !== ticket.current) return;
        setState(p);
        setPreviewing(true);
      };
      r = await run(before, (d, how) => live.current && mine === ticket.current && setStreaming((t) => (how?.replace ? d : t + d)), ctrl.signal, preview);
    } catch (e) {
      console.warn('A provider call failed unexpectedly.', e);
      r = { state: before, failure: 'provider' };
    }
    // Cancelled: cancel() has already put everything back, so the result is dropped.
    if (mine !== ticket.current) return false;
    inFlight.current = false;
    controller.current = null;
    if (!live.current) {
      release.current();
      return false;
    }
    setBusy(false);
    setAskingLate(false);
    setStreaming('');
    setPreviewing(false);
    const settledState = onto(r.state);
    show(settledState);
    save(settledState);
    // The run of unusable replies: raised at STRUGGLING_AFTER, lowered only by a call that succeeds. A neutral call (the
    // option, or one that made no request of the provider) neither counts nor lowers: it says nothing of the model's format.
    const ok = !r.couldNotAssess && !r.failure;
    const unusableReply = r.couldNotAssess === true || r.failure === 'unusable';
    // A could-not-assess that asked no model (today: an own session's draft note when the check's word list could not be
    // loaded, engine/advise.ts `ownDraft`) is neutral too, and its line carries no struggling lines even while they are up:
    // nothing the model returned was judged, so nothing says the model is struggling (Task 16 re-review N-b).
    const counts = options?.neutral !== true && requested.current === ctrl.signal;
    if (counts) {
      if (unusableReply) unusableRun.current++;
      else if (r.failure !== 'cancelled') unusableRun.current = 0;
      if (unusableRun.current >= STRUGGLING_AFTER) strugglingRef.current = true;
      else if (ok) strugglingRef.current = false;
    }
    setStruggling(strugglingRef.current);
    // The line goes only on a could-not-assess or unusable-reply line, from a call that counted (ruling R-M2-3): a refusal,
    // a rate limit or no connection is its own situation. An older line loses it only when this one takes it, or when the
    // line is lowered; otherwise it stays where it is.
    const takes = counts && unusableReply && strugglingRef.current;
    if (takes || !strugglingRef.current) {
      setProblem(unflagged);
      setLateProblem(unflagged);
    }
    const flag = takes ? { struggling: true as const } : {};
    // The later question's failure goes beside its box; the stage's problem, if one shows, is left alone.
    const tell = options?.late ? setLateProblem : setProblem;
    if (r.couldNotAssess) tell({ kind: 'could_not_assess', ...flag });
    else if (r.failure && r.failure !== 'cancelled') {
      // The later question is matched as Frame's are, so its failure is told in Frame's words.
      const where = options?.late ? 'frame' : before.stage === 'done' ? 'reflect' : before.stage;
      tell({ kind: 'failure', reason: r.failure, message: failMessage(provider.id, r.failure, where), ...flag });
    }
    if (!options?.keepFocus) setSettled((n) => n + 1);
    release.current();
    return ok;
  };

  const cancel = () => {
    if (!inFlight.current) return;
    ticket.current++;
    controller.current?.abort();
    controller.current = null;
    inFlight.current = false;
    release.current();
    if (!live.current) return;
    setBusy(false);
    setAskingLate(false);
    setStreaming('');
    setPreviewing(false);
    // What was shown meanwhile (the pending mark) goes; the state from before the call stays.
    if (current.current) setState(current.current);
    setSettled((n) => n + 1);
  };

  const finishSession = async (scenario: Scenario): Promise<boolean> => {
    if (finishing.current) return false;
    finishing.current = true;
    setFinishing(true);
    setSaveFailed(false);
    // A call still in flight (the changed-fact reply) may settle first, so its result is kept; one
    // that has not answered within FINISH_WAIT_MS is cancelled, and the session finishes without it.
    if (inFlight.current) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const waited = new Promise<void>((r) => (timer = setTimeout(r, FINISH_WAIT_MS)));
      await Promise.race([settling.current, waited]);
      clearTimeout(timer);
      cancel();
    }
    const before = current.current;
    const finished = before ? finish(before, Date.now()) : before;
    if (!before || !finished || finished === before) {
      finishing.current = false;
      if (live.current) setFinishing(false);
      return before?.stage === 'done';
    }
    let done: SessionState;
    try {
      const records = await store.getHabits<HabitRecord>();
      await store.saveHabits(applySession(records, finished, scenario), kept.current === null ? undefined : { requireScenario: kept.current });
      // What moved on the map, from the records as they were before this session: kept on the
      // session so its Reflect shows the same moves however the map moves on later.
      done = { ...finished, map: mapMoves(records, finished, scenario, (id) => catalog.sampleOnly(id)) };
    } catch (e) {
      if (e instanceof ScenarioGone) {
        finishing.current = false;
        if (live.current) setFinishing(false);
        scenarioWentAway();
        return false;
      }
      // Leave the session at Reflect: applySession is idempotent on the session id, so the
      // next finish retries safely. Marking it done now would lose its evidence for good.
      console.warn('Could not save your habit progress.', e);
      finishing.current = false;
      if (live.current) {
        setFinishing(false);
        setSaveFailed(true);
      }
      return false;
    }
    if (live.current) show(done);
    await save(done);
    // A finished session keeps its cards beside it, whatever its scenario (Q2, the lead, 2026-11-27, reversing M2's Task 16 ruling
    // that dropped a reviewed or written session's copy here): its finished view (App `openFinished`, `openOwn`) reads them, so it
    // opens with no network. Erasing everything, an import and deleting its scenario still remove them.
    finishing.current = false;
    if (live.current) setFinishing(false);
    return true;
  };

  return {
    state, missing, unreadable, content, cardsFailed, cardsUnusable, retry, loading, busy, askingLate, lateProblem, streaming, previewing, problem, struggling, commit, call, cancel,
    settled, finishing: finishingNow, saveFailed, finishSession,
    drafting, draft: drafting && begun ? begun.draft : null, bornDraft: begun !== undefined, retryQuestions, vocabulary,
    ensureVocabulary, scenarioGone, provider: made,
  };
}
