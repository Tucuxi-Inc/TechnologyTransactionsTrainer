import { useEffect, useId, useLayoutEffect, useRef, useState, type ComponentType } from 'react';
import type { Catalog } from '@/content/catalog';
import { COULD_NOT_READ, deviceTitle, THIN_LINE } from '@/engine/own/read';
import type { Vocabulary } from '@/engine/own/identify';
import { resumeCleared, type Cleared } from '@/engine/triage/consent';
import { callsEstimate } from '@/engine/triage/estimate';
import { nextChunk } from '@/engine/triage/issues';
import { readingFromOwn, readQuestion } from '@/engine/triage/product';
import { prefillOf, readingOf, readStructure } from '@/engine/triage/structure';
import { TriageSchema, type Triage, type TriageStep } from '@/engine/triage/types';
import type { Provider, Purpose } from '@/provider/types';
import type { Store } from '@/store/db';
import { QUESTION_LABEL, QUESTION_TOO_LONG, STEP_NAMES } from '@/ui/copy-batch-13';
import { QUESTION_CALLS_ESTIMATE, QUESTION_SEND, READ_TRY_AGAIN, READING_STOPPED, READING_TRIAGE, STEP_LATER, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { failMessage } from '@/ui/failures';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { loadBundledVocabulary } from '@/ui/own/OwnPaste';
import { confirmForTriage, PROVIDER_NAME, SendNotice } from '@/ui/own/SendNotice';
import { PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { OWN_TEXT_MAX } from '@/content/schema';
import { RESUME_NOTICE_LINE } from '@/ui/copy-batch-13';
import { added, counting } from './countCalls';
import { runHidden } from './hiddenRunner';
import { productContextFrom, withConsent } from './newTriage';
import { ReadCorrect } from './ReadCorrect';
import { TriageNotice } from './TriageNotice';
import { TriageRail } from './TriageRail';

/**
 * What every step after the read is given (Tasks 17 to 19 add theirs to the app's step views, `TriageFlow`): the triage as kept, the
 * clearance its notice gave (every engine call takes it), the provider it names, the catalog and the word list the device's checks
 * need, `save` (keeps the triage and shows it: the step's own changes, saved as the learner goes), `update` and `onExit` (back to Home).
 */
export interface StepProps {
  triage: Triage;
  cleared: Cleared;
  provider: Provider;
  catalog: Pick<Catalog, 'index' | 'summary' | 'teachable' | 'topics'>;
  vocabulary: Vocabulary;
  save: (t: Triage) => Promise<void>;
  /**
   * The triage as it stands now, changed by `f`, then kept and shown; it gives the triage it kept. For a change made after a call, so
   * what was saved meanwhile (the hidden reading's chunks, saved in the background) is not written over.
   */
  update: (f: (t: Triage) => Triage) => Promise<Triage>;
  onExit: () => void;
  /** Set when the step is opened again from the rail (the context, from the sweep on): back to the step the learner was on. */
  back?: () => void;
  /**
   * The mentor's hidden reading stopped on a failure (Task 18): the step says so (READING_STOPPED) in place of MENTOR_STILL_READING,
   * and `readAgain` goes on from where it stopped. Absent: it did not stop.
   */
  reading?: { stopped: boolean; readAgain: () => void };
}

/** The line a step shows when the mentor's hidden reading stopped on a failure, with Try again (Task 18). Nothing when it did not. */
export function ReadingStopped({ reading }: { reading: StepProps['reading'] }) {
  if (!reading?.stopped) return null;
  return (
    <div role="status" className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
      <p className="mb-2">{READING_STOPPED}</p>
      <button type="button" onClick={reading.readAgain} className={QUIET_CLASS} style={QUIET}>
        {READ_TRY_AGAIN}
      </button>
    </div>
  );
}

/** The steps during which the mentor's hidden reading runs, once the context is set: the sweep, and the sort after it (Task 18). */
const READS_DURING: ReadonlySet<TriageStep> = new Set(['sweep', 'sort']);

/** The screens of the steps after the read, by step. A step with none shows its name and STEP_LATER. */
export type StepViews = Partial<Record<Exclude<TriageStep, 'read'>, ComponentType<StepProps>>>;

/** The steps from which the context can be opened again from the rail (M189). */
const CONTEXT_AGAIN: ReadonlySet<TriageStep> = new Set(['sweep', 'sort', 'depth', 'reflect']);

type Reading = { kind: 'idle' } | { kind: 'reading' } | { kind: 'thin' } | { kind: 'failed'; message: string };

/**
 * A thin question, open to edit (Task 21): the learner's words in the start screen's box, held to the same limit (OWN_TEXT_MAX, with
 * QUESTION_TOO_LONG past it). Send hands on the edited words, trimmed of nothing; nothing is sent from here (the notice comes next).
 */
function QuestionEdit({ question, onSend }: { question: string; onSend: (question: string) => void }) {
  const ids = { box: useId(), long: useId() };
  const [text, setText] = useState(question);
  const tooLong = text.length > OWN_TEXT_MAX;
  const sendable = text.trim() !== '' && !tooLong && text !== question;
  return (
    <div className="mb-4">
      <label htmlFor={ids.box} className="mb-1 block text-sm font-semibold">
        {QUESTION_LABEL}
      </label>
      <textarea
        id={ids.box}
        rows={5}
        value={text}
        aria-describedby={tooLong ? ids.long : undefined}
        onChange={(e) => setText(e.target.value)}
        className={`w-full rounded p-2 ${FOCUS}`}
        style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
      />
      <p id={ids.long} aria-live="polite" className="text-sm">
        {tooLong ? QUESTION_TOO_LONG(text.length, OWN_TEXT_MAX) : ''}
      </p>
      <button type="button" disabled={!sendable} onClick={() => onSend(text)} className={`mt-3 ${PRIMARY_CLASS}`} style={PRIMARY}>
        {QUESTION_SEND}
      </button>
    </div>
  );
}

/**
 * One triage, step by step (spec §6), with its rail. Nothing is sent until the notice for this provider and model has been accepted:
 * a triage whose recorded consent names another provider or model (`resumeCleared` gives null) shows the notice again, before any
 * step. A document's notice is the upload notice (`TriageNotice`); a typed question's is Bring my own's (`SendNotice`, unchanged), and
 * its text reaches the engine only through `confirmForTriage`. Go back at the first notice of a triage just made (`fresh`) removes it,
 * text and all (`backFromNotice`); at any other notice it keeps it. The read step reads once per arrival when nothing has been read yet:
 * a document's structure (`readStructure`), or a question's facts (`readQuestion`, which holds the length limit before any call).
 * From the sweep and on through the sort, the mentor's hidden reading runs in the background (`runHidden`), once the context is set and
 * never before; a failure that stops it is shown with Try again (`ReadingStopped`). Leaving
 * the screen, or going back to Home, aborts a call in flight and stops the hidden reading. The steps after the read are `views`'s
 * (the app's are `TriageFlow`'s); with none for a step, its name and STEP_LATER.
 */
export function TriageScreen({
  store,
  catalog,
  provider,
  triageId,
  onExit,
  loadVocabulary = loadBundledVocabulary,
  views = {},
  fresh = false,
  onRemoved,
}: {
  store: Pick<Store, 'getTriage' | 'saveTriage'> & Partial<Pick<Store, 'deleteTriage'>>;
  catalog: Pick<Catalog, 'index' | 'summary' | 'teachable' | 'topics'>;
  provider: Provider;
  triageId: string;
  onExit: () => void;
  loadVocabulary?: () => Promise<Vocabulary>;
  views?: StepViews;
  /**
   * The triage was made moments ago on the start screen, and this is its first notice (the lead's rulings on A7 and the typed
   * question): Go back at that notice removes it, with the text it holds, before anything was sent, and calls `onRemoved`.
   */
  fresh?: boolean;
  /** A fresh triage was removed at its first notice: what it held, so Home can say what went. */
  onRemoved?: (what: 'document' | 'question') => void;
}) {
  const [triage, setTriage] = useState<Triage | null>(null);
  const [cleared, setCleared] = useState<Cleared | null>(null);
  const [vocabulary, setVocabulary] = useState<Vocabulary | null>(null);
  const [reading, setReading] = useState<Reading>({ kind: 'idle' });
  const [attempt, setAttempt] = useState(0);
  // A question's notice is shown afresh (a new key) when its consent could not be kept, so it can be answered again.
  const [noticeKey, setNoticeKey] = useState(0);
  // The context, opened again from the rail at a later step.
  const [contextAgain, setContextAgain] = useState(false);
  // The hidden reading stopped on a failure; Try again clears it, which starts the reading again from where it stopped.
  const [hiddenStopped, setHiddenStopped] = useState(false);
  const tryRef = useRef<HTMLButtonElement>(null);
  // The triage as last kept or shown, for a change made after a call (`update`) and for the hidden reading.
  const latest = useRef<Triage | null>(null);
  const hidden = useRef<AbortController | null>(null);

  // The triage as kept, checked against its schema: one that is gone or cannot be read goes back to Home.
  useEffect(() => {
    let live = true;
    store
      .getTriage<unknown>(triageId)
      .then((raw) => {
        if (!live) return;
        const parsed = TriageSchema.safeParse(raw);
        if (!parsed.success) return onExit();
        latest.current = parsed.data;
        setTriage(parsed.data);
        setCleared(resumeCleared(parsed.data, provider));
      })
      .catch((e: unknown) => {
        console.warn('Could not read the triage.', e);
        if (live) onExit();
      });
    return () => {
      live = false;
    };
    // One triage and one provider per mount: the app gives a new key for either.
  }, []);

  const save = async (t: Triage) => {
    latest.current = t;
    setTriage(t);
    await store.saveTriage(t);
  };
  const update = async (f: (t: Triage) => Triage): Promise<Triage> => {
    if (latest.current === null) throw new Error('There is no triage to change.');
    const next = f(latest.current);
    await save(next);
    return next;
  };
  const keep = (t: Triage) => void save(t).catch((e: unknown) => console.warn('Could not save the triage.', e));
  /**
   * A thin question, edited (Task 21): kept with its new words and title, no longer marked thin, and with no consent, so the notice shows
   * again before the edited text is sent (it is not the text the learner confirmed). The reading then runs once, as on a first arrival.
   */
  const edited = async (question: string) => {
    if (latest.current === null) return;
    const { thin: _thin, ...cur } = latest.current;
    // The clearance goes first, so no reading starts on the edited words before the notice is answered.
    setCleared(null);
    setReading({ kind: 'idle' });
    await save({ ...cur, source: { question }, title: deviceTitle(question), consent: null, updatedAt: Date.now() });
  };
  /** Back to Home: the hidden reading is stopped first, so nothing is sent or saved once the learner has left. */
  const leave = () => {
    hidden.current?.abort();
    onExit();
  };
  // A notice was accepted on this screen: any notice after it (an edited question's) is not the first, and Go back keeps the triage.
  const answered = useRef(false);
  useEffect(() => {
    if (cleared) answered.current = true;
  }, [cleared]);
  /**
   * Go back at a notice. At the first notice of a triage made moments ago (`fresh`, never accepted, nothing sent), the triage and the
   * text it holds are removed (the lead's rulings on A7 and the typed question) and Home says what went. Any other notice (a resumed
   * triage, or a provider or model changed since) keeps the triage and goes back to Home. A removal that fails keeps it too.
   */
  const backFromNotice = () => {
    const t = latest.current;
    // A recorded consent means a notice was accepted before (on an earlier visit to this screen, as when Settings changed the model
    // and the app opened the triage again): not a first notice, whatever this screen was opened as.
    if (!fresh || answered.current || t === null || t.consent !== null || !store.deleteTriage || !onRemoved) return leave();
    const what = 'question' in t.source ? 'question' : 'document';
    hidden.current?.abort();
    store.deleteTriage(t.id).then(
      () => onRemoved(what),
      (e: unknown) => {
        console.warn('Could not remove the triage; it is kept.', e);
        onExit();
      },
    );
  };

  // The read: once cleared, at the read step with nothing read yet. One reading per arrival and per Try again; leaving aborts it.
  // A question read as thin is not read again on arrival: the learner edits it first (`QuestionEdit`), which clears the mark.
  const needsReading = triage !== null && cleared !== null && triage.step === 'read' && triage.reading === null && triage.thin !== true;
  useEffect(() => {
    if (!needsReading || !triage || !cleared) return;
    const ctrl = new AbortController();
    const live = () => !ctrl.signal.aborted;
    const t = triage;
    const tally: Partial<Record<Purpose, number>> = {};
    const p = counting(provider, tally);
    setReading({ kind: 'reading' });
    (async () => {
      const v = vocabulary ?? (await loadVocabulary());
      if (!live()) return;
      setVocabulary(v);
      let next: Triage | null = null;
      if ('question' in t.source) {
        const r = await readQuestion(p, cleared, t, catalog, confirmForTriage(cleared, t.source.question), v, ctrl.signal);
        if (!live()) return;
        if (r.ok && !r.value.thin) next = { ...t, reading: readingFromOwn(r.value) };
        else if (r.ok) {
          // Kept as thin, so coming back to the step offers the question to edit and sends nothing on its own.
          next = { ...t, thin: true };
          setReading({ kind: 'thin' });
        }
        else if (r.reason === 'too_long') setReading({ kind: 'failed', message: QUESTION_TOO_LONG(t.source.question.length, OWN_TEXT_MAX) });
        else if (r.reason === 'cancelled') return;
        else setReading({ kind: 'failed', message: r.reason === 'unusable' ? COULD_NOT_READ : failMessage(provider.id, r.reason, 'own') });
      } else {
        const r = await readStructure(p, cleared, t, v, ctrl.signal);
        if (!live()) return;
        if (r.ok) {
          const kind = r.value.docKind === 'product' ? 'product' : 'draft';
          next = { ...t, kind, reading: readingOf(r.value), context: kind === 'product' ? productContextFrom(prefillOf(r.value, t)) : null };
        } else if (r.reason === 'cancelled') return;
        else setReading({ kind: 'failed', message: r.reason === 'unusable' ? COULD_NOT_READ : failMessage(provider.id, r.reason, 'own') });
      }
      // The calls made are counted on the triage whether or not the reading was kept.
      const stamped = { ...(next ?? t), calls: added(t.calls, tally), updatedAt: Date.now() };
      await save(stamped);
      if (next && next.thin !== true && live()) setReading({ kind: 'idle' });
    })().catch((e: unknown) => {
      console.warn('Reading the triage failed unexpectedly.', e);
      if (live()) setReading({ kind: 'failed', message: failMessage(provider.id, 'provider', 'own') });
    });
    return () => ctrl.abort();
    // One reading per arrival at an unread read step, and per Try again.
  }, [needsReading, attempt]);

  // A step with its own screen gets the word list the device's checks need, loaded once.
  useEffect(() => {
    if (!cleared || vocabulary || needsReading) return;
    let live = true;
    loadVocabulary().then((v) => live && setVocabulary(v), (e: unknown) => console.warn('Could not load the word list.', e));
    return () => {
      live = false;
    };
  }, [cleared, needsReading]);

  // The mentor's hidden reading: at the sweep and on through the sort (Task 18, so the silences it finds still arrive), once the
  // context is set, while a chunk is left to read and it has not stopped on a failure. It is read from and saved into the triage as
  // shown (`latest`), so the learner's own changes and the reading's chunks never write over each other; leaving stops it. A failure
  // that stops it is shown (`ReadingStopped`), and Try again starts it again.
  const hiddenDue =
    triage !== null && cleared !== null && vocabulary !== null && READS_DURING.has(triage.step) && nextChunk(triage) !== null && !hiddenStopped;
  useEffect(() => {
    if (!hiddenDue || !triage || !cleared || !vocabulary) return;
    const ctrl = new AbortController();
    hidden.current = ctrl;
    const shown: Pick<Store, 'getTriage' | 'saveTriage'> = {
      getTriage: async <T,>() => (latest.current ?? undefined) as T | undefined,
      saveTriage: (t) => save(t as Triage),
    };
    const stopped = () => {
      if (!ctrl.signal.aborted) setHiddenStopped(true);
    };
    runHidden(shown, provider, cleared, triage.id, vocabulary, ctrl.signal).then(
      (how) => how === 'failed' && stopped(),
      (e: unknown) => {
        console.warn("The mentor's reading stopped.", e);
        stopped();
      },
    );
    return () => ctrl.abort();
    // One reading per arrival at the sweep or the sort with chunks left, and per Try again.
  }, [hiddenDue]);

  useLayoutEffect(() => {
    if (reading.kind === 'failed') tryRef.current?.focus({ preventScroll: true });
  }, [reading.kind]);

  if (!triage) return null;

  const notice = () => {
    if (cleared) return null;
    if ('question' in triage.source) {
      const estimate = callsEstimate(triage);
      return (
        <SendNotice
          key={noticeKey}
          provider={provider}
          text={triage.source.question}
          // Why the notice shows again, inside it, where a screen reader hears it (the page behind the notice is inert).
          {...(triage.consent !== null ? { note: RESUME_NOTICE_LINE } : {})}
          // The calls working through the question takes, counted on the device (as the upload notice's CALLS_ESTIMATE).
          estimate={QUESTION_CALLS_ESTIMATE(estimate.low, estimate.high, PROVIDER_NAME[provider.id])}
          onSend={() => {
            // The consent is kept before the screen takes it, and before the clearance is made. One that could not be kept makes
            // none: nothing is sent, and the notice is shown afresh (as TriageNotice lets its Send be pressed again).
            const t = withConsent(triage, provider, Date.now());
            store.saveTriage(t).then(
              () => {
                latest.current = t;
                setTriage(t);
                setCleared(resumeCleared(t, provider));
              },
              (e: unknown) => {
                console.warn('Could not save that the notice was accepted; nothing was sent.', e);
                setNoticeKey((n) => n + 1);
              },
            );
          }}
          onBack={backFromNotice}
        />
      );
    }
    return (
      <TriageNotice
        store={store}
        triage={triage}
        provider={provider}
        onCleared={(c, t) => {
          latest.current = t;
          setTriage(t);
          setCleared(c);
        }}
        onBack={backFromNotice}
      />
    );
  };

  const body = () => {
    if (!cleared) {
      // Behind the notice: the step's name. Why the notice shows again is said inside the notice itself, for either kind.
      return (
        <FocusHeading autoFocus={false} className="mb-3 text-2xl">
          {STEP_NAMES[triage.step === 'done' ? 'reflect' : triage.step]}
        </FocusHeading>
      );
    }
    if (triage.step === 'read') {
      if (triage.reading)
        return <ReadCorrect key={triage.id} triage={triage} onSave={keep} onNext={(t) => keep(t)} />;
      if ((reading.kind === 'thin' || triage.thin === true) && 'question' in triage.source) {
        return (
          <>
            <p role="alert" className="mb-4">
              {THIN_LINE}
            </p>
            <QuestionEdit question={triage.source.question} onSend={(q) => void edited(q).catch((e: unknown) => console.warn('Could not keep the question.', e))} />
          </>
        );
      }
      if (reading.kind === 'thin' || reading.kind === 'failed') {
        return (
          <>
            <p role="alert" className="mb-4">
              {reading.kind === 'thin' ? THIN_LINE : reading.message}
            </p>
            {reading.kind === 'failed' && (
              <button ref={tryRef} type="button" onClick={() => setAttempt((n) => n + 1)} className={QUIET_CLASS} style={QUIET}>
                {READ_TRY_AGAIN}
              </button>
            )}
          </>
        );
      }
      return <p role="status">{READING_TRIAGE}</p>;
    }
    const step = triage.step === 'done' ? 'reflect' : triage.step;
    const props = vocabulary
      ? { triage, cleared, provider, catalog, vocabulary, save, update, onExit: leave, reading: { stopped: hiddenStopped, readAgain: () => setHiddenStopped(false) } }
      : null;
    const Context = views.context;
    if (contextAgain && Context && props) return <Context {...props} back={() => setContextAgain(false)} />;
    const View = views[step];
    if (View && props) return <View {...props} />;
    return (
      <>
        <FocusHeading className="mb-3 text-2xl">{STEP_NAMES[step]}</FocusHeading>
        <p>{STEP_LATER}</p>
      </>
    );
  };

  return (
    <section className="mx-auto max-w-3xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
      <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
        {triage.title}
      </p>
      <TriageRail
        step={triage.step}
        onChangeContext={
          cleared && vocabulary && views.context && !contextAgain && CONTEXT_AGAIN.has(triage.step) ? () => setContextAgain(true) : undefined
        }
      />
      {body()}
      <button type="button" onClick={leave} className={`mt-8 rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
        {TRIAGE_TO_HOME}
      </button>
      {notice()}
    </section>
  );
}
