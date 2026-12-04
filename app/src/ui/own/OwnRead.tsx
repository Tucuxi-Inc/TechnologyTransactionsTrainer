import { useEffect, useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { CardLoadError, type Catalog } from '@/content/catalog';
import type { Level, Scenario } from '@/content/schema';
import type { Vocabulary } from '@/engine/own/identify';
import { drawLenses, planOwn } from '@/engine/own/plan';
import { chainFor, COULD_NOT_READ, readOwn, THIN_LINE, type OwnRead as Reading } from '@/engine/own/read';
import type { Target } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import { CARDS_FAILED, CARDS_UNUSABLE, CARDS_UNUSABLE_DETAIL, failMessage, SAVE_FAILED } from '@/ui/failures';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { OWN_TOPIC_LINE } from '@/ui/copy-batch-5';
import { OWN_READING_HEADING, OWN_TEXT_HEADING, STATED_HEADING } from '@/ui/own/finished-copy';
import { loadBundledVocabulary } from '@/ui/own/OwnPaste';
import type { Confirmed } from '@/ui/own/SendNotice';
import { PRIMARY_CLASS, PRIMARY, QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { freeScenarioId } from '@/ui/session/sessionContent';
import { createSession } from '@/ui/session/useSession';

export const READING = 'The mentor is reading…';
export const READ_HEADING = 'Here is how the mentor reads it';
export const READ_AI_LINE = 'Written by an AI model from your text. Check it before you go on.';
// The headings over the learner's text, the mentor's reading and its facts live in the leaf the finished view shares.
export { OWN_TEXT_HEADING, OWN_READING_HEADING, STATED_HEADING };
/** Back to the paste screen after a thin reading. */
export const BACK_TO_TEXT = 'Back to your text';
/**
 * When the word list the check of the reply needs cannot be loaded (the lead's sentence, 2026-11-23). It replaces the line
 * that spoke of a check before the send: since the text is sent as written, nothing before the send waits for the list.
 */
export const OWN_REPLY_UNCHECKED =
  "This page could not load what it needs to check the mentor's reply, so the reply is not shown. Reload the page to try again.";

type Read = Extract<Reading, { thin: false }>;
type View =
  | { kind: 'reading' }
  | { kind: 'read'; read: Read }
  | { kind: 'thin' }
  /**
   * The word list the check of the reply needs could not be loaded: no reply can be checked, so none is asked for or
   * shown, and there is nothing to try again here but a reload.
   */
  | { kind: 'check' }
  | { kind: 'failed'; message: string };

/**
 * The mentor reads the learner's own text: one reading per mount and per Try again, started on mount; Cancel and
 * unmount abort the call in flight. The learner confirms the restatement or goes back to fix the text. Nothing is
 * stored here.
 *
 * The word list the check of the reply needs is loaded here, on arrival, before the reading is asked for: the send the
 * learner confirmed never waits for it. When it cannot be loaded, no reading is asked for (it could not be checked, and
 * nothing unchecked is shown), and the screen says so (OWN_REPLY_UNCHECKED), with the way back to the text.
 */
export function OwnRead({
  provider,
  catalog,
  text,
  loadVocabulary = loadBundledVocabulary,
  onRight,
  onFix,
  onCancel,
}: {
  provider: Provider;
  catalog: Pick<Catalog, 'index' | 'summary' | 'teachable' | 'topics'>;
  /** The text the learner confirmed through the notice: the only text that may be sent. */
  text: Confirmed;
  /** Loads the word list the check of the reply needs (the app's own loader unless a test gives one). Without it no call is made. */
  loadVocabulary?: () => Promise<Vocabulary>;
  /** That's right: the reading, and the vocabulary this screen loaded for its check (planning checks with the same). */
  onRight: (read: Read, vocabulary: Vocabulary) => void;
  /** Back to the text, as the learner left it. */
  onFix: () => void;
  onCancel: () => void;
}) {
  const [view, setView] = useState<View>({ kind: 'reading' });
  const [attempt, setAttempt] = useState(0);
  const controller = useRef<AbortController | null>(null);
  // The vocabulary loaded for this reading's check: handed on with That's right.
  const loaded = useRef<Vocabulary | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const tryRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    const live = () => !ctrl.signal.aborted;
    setView({ kind: 'reading' });
    loadVocabulary()
      .then(
        (vocabulary) => {
          loaded.current = vocabulary;
          return live() ? readOwn(provider, catalog, text, vocabulary, ctrl.signal) : Promise.resolve(null);
        },
        (e: unknown) => {
          console.warn("The word list for checking the mentor's reply could not be loaded; no reading is asked for.", e);
          return 'check' as const;
        },
      )
      .then((r) => {
        if (r === null) return;
        if (r === 'check') return live() ? setView({ kind: 'check' }) : undefined;
        if (!live()) return;
        if (r.ok) return setView(r.value.thin ? { kind: 'thin' } : { kind: 'read', read: r.value });
        if (r.reason === 'cancelled') return;
        if (r.reason === 'unusable') return setView({ kind: 'failed', message: COULD_NOT_READ });
        const message = failMessage(provider.id, r.reason, 'own');
        setView({ kind: 'failed', message });
      })
      .catch((e: unknown) => {
        console.warn('Reading your text failed unexpectedly.', e);
        if (live()) setView({ kind: 'failed', message: failMessage(provider.id, 'provider', 'own') });
      });
    return () => ctrl.abort();
    // One reading per mount and per Try again; the provider, catalog and text of a mounted screen do not change.
  }, [attempt]);

  // Focus is never left on nothing: each view puts it on its first control in the commit that shows it (the read
  // view's heading takes it itself).
  useLayoutEffect(() => {
    if (view.kind === 'reading') cancelRef.current?.focus({ preventScroll: true });
    else if (view.kind === 'thin' || view.kind === 'check') backRef.current?.focus({ preventScroll: true });
    else if (view.kind === 'failed') tryRef.current?.focus({ preventScroll: true });
  }, [view.kind, attempt]);

  const cancel = () => {
    controller.current?.abort();
    onCancel();
  };
  const ids = useId();
  const section = 'mx-auto max-w-3xl px-4 py-10';
  const cancelButton = (ref?: Ref<HTMLButtonElement>) => (
    <button ref={ref} type="button" onClick={cancel} className={QUIET_CLASS} style={QUIET}>
      Cancel
    </button>
  );

  if (view.kind === 'read') {
    const { read } = view;
    // The topic card the reading named, by its name from the catalog's compact entry (no fetch); none when it named none.
    const topicName = read.topic === null ? null : (catalog.topics().find((t) => t.id === read.topic)?.name ?? null);
    return (
      <section className="mx-auto max-w-3xl px-4 py-10 md:max-w-6xl" style={{ fontFamily: 'var(--font-ui)' }}>
        <FocusHeading className="mb-4 text-2xl">{READ_HEADING}</FocusHeading>
        {/* Stacked below md, the learner's text first; side by side from md, equal columns. */}
        <div className="mb-6 grid gap-6 md:grid-cols-2">
          <div className="min-w-0">
            <h2 id={`${ids}-text`} className="mb-2 font-bold">
              {OWN_TEXT_HEADING}
            </h2>
            <OwnTextBox text={text} labelledBy={`${ids}-text`} />
          </div>
          <section aria-labelledby={`${ids}-reading`} className="min-w-0">
            <h2 id={`${ids}-reading`} className="mb-2 font-bold">
              {OWN_READING_HEADING}
            </h2>
            <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
              {READ_AI_LINE}
            </p>
            <p className="mb-4 whitespace-pre-wrap" style={{ fontFamily: 'var(--font-voice)' }}>
              {read.restated}
            </p>
            <h3 className="mb-2 font-bold">{STATED_HEADING}</h3>
            <ul className="list-disc pl-6" style={{ fontFamily: 'var(--font-voice)' }}>
              {read.stated.map((fact, i) => (
                <li key={i}>{fact}</li>
              ))}
            </ul>
            {topicName !== null && (
              <p data-own-topic="" className="mt-4 text-sm" style={{ color: 'var(--muted)' }}>
                {OWN_TOPIC_LINE(topicName)}
              </p>
            )}
          </section>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={() => loaded.current && onRight(read, loaded.current)} className={PRIMARY_CLASS} style={PRIMARY}>
            That's right
          </button>
          <button type="button" onClick={onFix} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
            Not quite, let me fix it
          </button>
        </div>
      </section>
    );
  }

  if (view.kind === 'thin') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        <p role="alert" className="mb-4">
          {THIN_LINE}
        </p>
        <button ref={backRef} type="button" onClick={onFix} className={QUIET_CLASS} style={QUIET}>
          {BACK_TO_TEXT}
        </button>
      </section>
    );
  }

  if (view.kind === 'check') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        <p role="alert" className="mb-4">
          {OWN_REPLY_UNCHECKED}
        </p>
        <div className="flex flex-wrap gap-3">
          <button ref={backRef} type="button" onClick={onFix} className={QUIET_CLASS} style={QUIET}>
            {BACK_TO_TEXT}
          </button>
          {cancelButton()}
        </div>
      </section>
    );
  }

  if (view.kind === 'failed') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        <p role="alert" className="mb-2">
          {view.message}
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button ref={tryRef} type="button" onClick={() => setAttempt((n) => n + 1)} className={QUIET_CLASS} style={QUIET}>
            Try again
          </button>
          {cancelButton()}
        </div>
      </section>
    );
  }

  return (
    <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
      <div role="status">
        <p className="mb-4 text-xl font-semibold">{READING}</p>
      </div>
      {cancelButton(cancelRef)}
    </section>
  );
}

/**
 * The learner's text, as sent: the very `Confirmed` value the reading call took (no copy, no trim, no cut), drawn as text with
 * its line breaks. The box scrolls within itself, takes keyboard focus and is the one region named by the heading.
 * While more text lies below, a fade the page draws over the box's bottom edge says so with no word: a scrollbar cannot be
 * relied on (a phone shows none at rest). It is decoration (hidden from a screen reader, no pointer events), has no
 * transition or animation, and is a change of lightness at the edge in the app's own colors. Shown while
 * scrollTop + clientHeight is more than a pixel short of scrollHeight; kept right by the scroll event and a ResizeObserver
 * (the text reflows with the width), and set once on mount.
 */
function OwnTextBox({ text, labelledBy }: { text: Confirmed; labelledBy: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const measure = () => {
    const el = box.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };
  useLayoutEffect(() => {
    measure();
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text]);
  return (
    <div className="relative">
      <div
        ref={box}
        role="region"
        aria-labelledby={labelledBy}
        tabIndex={0}
        onScroll={measure}
        className={`own-box overflow-y-auto rounded border p-3 ${FOCUS}`}
        style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', borderColor: 'var(--line)', background: 'var(--margin)' }}
      >
        {text}
      </div>
      {more && <div aria-hidden="true" data-cue="more-below" className="own-cue" style={{ pointerEvents: 'none' }} />}
    </div>
  );
}

/** Every problem left in the plan is one no model can fix: the cards as they are cannot carry it. A draft for the lead. */
export const OWN_UNPLANNABLE = 'This scenario could not be planned from the cards as they are. Nothing more was sent.';

type PlanView =
  | { kind: 'planning' }
  | { kind: 'unplannable' }
  | { kind: 'failed'; message: string }
  | { kind: 'cards'; why: 'fetch' | 'check' };

/** A scenario that passed every check, with what its session starts on, waiting to be saved (again). */
type Planned = { scenario: Scenario; targets: Target[]; level: Level };

/** A new scenario id that no bundled scenario holds (a stored scenario under a bundled id would never run). */
function newScenarioId(catalog: Catalog): string {
  let id = crypto.randomUUID();
  while (!freeScenarioId(catalog, id)) id = crypto.randomUUID();
  return id;
}

/**
 * After That's right: the session is planned from the confirmed reading. The chain is sized by the reading
 * (chainFor), the cards are loaded, one model call writes a question and a label per point (planOwn), and only a
 * scenario that passed every check is saved, then its session, which `onReady` opens. The waiting line and Cancel are
 * the reading's; Cancel and unmount abort the call. Once the save has begun, Cancel does nothing and leaving keeps the
 * session (`onStored` is told, so Home offers it). Failures read as the reading's, with Try again and Cancel; Try
 * again after a failed save saves again with no call. One run per mount and per Try again.
 */
export function OwnPlanning({
  store,
  catalog,
  provider,
  text,
  read,
  vocabulary,
  onReady,
  onCancel,
  onStored,
}: {
  store: Store;
  catalog: Catalog;
  provider: Provider;
  /** The text as it was sent (as typed, confirmed through the notice): the only text the scenario keeps. */
  text: Confirmed;
  read: Read;
  /** The on-device check's vocabulary, loaded by the reading screen. */
  vocabulary: Vocabulary;
  onReady: (sessionId: string) => void;
  onCancel: () => void;
  /** The scenario and its session are stored; told even when this screen has gone meanwhile. */
  onStored?: () => void;
}) {
  const [view, setView] = useState<PlanView>({ kind: 'planning' });
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const controller = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const unsaved = useRef<Planned | null>(null);
  // The id of a scenario saved whose session could not be (ruling T26-d): removed when the learner leaves this screen.
  const orphan = useRef<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const tryRef = useRef<HTMLButtonElement>(null);
  const statusRef = useRef<HTMLDivElement>(null);
  const holdRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  /** Removes a scenario saved without its session, once; a delete that fails is said in the console only. */
  const dropOrphan = () => {
    const id = orphan.current;
    if (id === null) return;
    orphan.current = null;
    store.deleteScenario(id).catch((e: unknown) => console.warn('Could not remove the scenario saved without its session.', e));
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Leaving, however: a save still running settles on its own; one that failed leaves an orphan to remove.
      if (!savingRef.current) dropOrphan();
    };
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    controller.current = ctrl;
    const live = () => !ctrl.signal.aborted;
    setView({ kind: 'planning' });

    const keep = async (planned: Planned) => {
      savingRef.current = true;
      setSaving(true);
      try {
        // From here the work is kept whether or not the learner stays: the session is created and Home offers it.
        await store.saveScenario(planned.scenario);
        orphan.current = planned.scenario.id;
        const sessionId = await createSession(store, planned.scenario, planned.level, planned.targets);
        orphan.current = null;
        unsaved.current = null;
        onStored?.();
        if (live()) onReady(sessionId);
      } catch (e) {
        console.warn('Could not save your scenario or its session.', e);
        unsaved.current = planned;
        if (live()) setView({ kind: 'failed', message: SAVE_FAILED });
      } finally {
        savingRef.current = false;
        if (mounted.current) setSaving(false);
        // Left while the save ran, and it failed after the scenario was kept: nothing offers it, so it goes.
        else dropOrphan();
      }
    };

    const run = async () => {
      if (unsaved.current) return keep(unsaved.current);
      const { level } = await store.getSettings();
      if (!live()) return;
      const habits = await store.getHabits<HabitRecord>();
      if (!live()) return;
      const targets = chainFor(read, catalog, level, habits);
      // No chain, no point to plan: Try again would repeat the same arithmetic with no call (B6).
      if (targets.length === 0) return setView({ kind: 'unplannable' });
      let content;
      try {
        // The topic card the reading named comes with the habits: the scenario names it, and its session shows its words.
        content = await catalog.load([...targets.map((t) => t.habit), ...(read.topic ? [read.topic] : [])]);
      } catch (e) {
        console.warn('Could not load the cards for your scenario.', e);
        if (live()) setView({ kind: 'cards', why: e instanceof CardLoadError && e.why === 'check' ? 'check' : 'fetch' });
        return;
      }
      if (!live()) return;
      const r = await planOwn(
        provider, content, { text, read, targets, lenses: drawLenses(targets.length), id: newScenarioId(catalog), level }, vocabulary, ctrl.signal,
      );
      if (!live()) return;
      if (!r.ok) {
        if (r.reason === 'cancelled') return;
        // No model can fix it, so no capability note and no Try again.
        if (r.reason === 'unplannable') return setView({ kind: 'unplannable' });
        if (r.reason === 'unusable') return setView({ kind: 'failed', message: COULD_NOT_READ });
        const message = failMessage(provider.id, r.reason, 'own');
        return setView({ kind: 'failed', message });
      }
      await keep({ scenario: r.value, targets, level });
    };
    run().catch((e: unknown) => {
      console.warn('Planning your scenario failed unexpectedly.', e);
      if (live()) setView({ kind: 'failed', message: failMessage(provider.id, 'provider', 'own') });
    });
    return () => ctrl.abort();
    // One run per mount and per Try again; what a mounted screen plans from does not change.
  }, [attempt]);

  // Focus is never left on nothing: each view puts it on its first control in the commit that shows it; while the save
  // runs, Cancel is disabled, so focus rests on the waiting line.
  useLayoutEffect(() => {
    if (view.kind === 'planning') (saving ? statusRef : cancelRef).current?.focus({ preventScroll: true });
    else if (view.kind === 'cards' && view.why === 'check') cancelRef.current?.focus({ preventScroll: true });
    else if (view.kind === 'unplannable') backRef.current?.focus({ preventScroll: true });
    else tryRef.current?.focus({ preventScroll: true });
  }, [view.kind, saving, attempt]);

  const cancel = () => {
    if (savingRef.current) return;
    controller.current?.abort();
    dropOrphan();
    onCancel();
  };
  // No double-press guard is needed: presses in one tick are one change of `attempt` (one run), and the run's first
  // commit replaces this view, so no second press can land on the button.
  const tryAgain = () => {
    holdRef.current?.focus({ preventScroll: true });
    setAttempt((n) => n + 1);
  };
  const section = 'mx-auto max-w-3xl px-4 py-10';
  const cancelButton = (
    <button ref={cancelRef} type="button" disabled={saving} onClick={cancel} className={QUIET_CLASS} style={QUIET}>
      Cancel
    </button>
  );
  const tryButton = (
    <button ref={tryRef} type="button" onClick={tryAgain} className={QUIET_CLASS} style={QUIET}>
      Try again
    </button>
  );

  if (view.kind === 'unplannable') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        <p role="alert" className="mb-4">
          {OWN_UNPLANNABLE}
        </p>
        <div className="flex flex-wrap gap-3">
          <button ref={backRef} type="button" onClick={onCancel} className={QUIET_CLASS} style={QUIET}>
            {BACK_TO_TEXT}
          </button>
          {cancelButton}
        </div>
      </section>
    );
  }

  if (view.kind === 'cards') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        <div ref={holdRef} tabIndex={-1} role="alert" className="mb-4">
          {view.why === 'fetch' ? (
            <p>{CARDS_FAILED}</p>
          ) : (
            <>
              <h2 className="mb-2 text-lg font-semibold">{CARDS_UNUSABLE}</h2>
              <p>{CARDS_UNUSABLE_DETAIL}</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {view.why === 'fetch' && tryButton}
          {cancelButton}
        </div>
      </section>
    );
  }

  if (view.kind === 'failed') {
    return (
      <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
        <div ref={holdRef} tabIndex={-1} role="alert" className="mb-2">
          <p>{view.message}</p>
        </div>
        <div className="mt-4 flex flex-wrap gap-3">
          {tryButton}
          {cancelButton}
        </div>
      </section>
    );
  }

  return (
    <section className={section} style={{ fontFamily: 'var(--font-ui)' }}>
      <div ref={statusRef} role="status" tabIndex={-1} className="rounded">
        <p className="mb-4 text-xl font-semibold">{READING}</p>
      </div>
      {cancelButton}
    </section>
  );
}
