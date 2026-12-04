// Teach-back's screen (M3 Task 7). A learner whose habit is Repeated explains it in up to 150 words to a simulated first-year (M33,
// M34, M35); on Send (M36) the first-year writes a short case and asks one question (M37 while it does, M38 over it); the learner
// answers (M39, M40) and the mentor's reading says whether the habit is taught back (M41, or M43 with M44 to M46 for what is missing,
// M42 when words were taken from the card), with its note. M47 always; M48 leaves.
//
// Nothing is sent before a Send, and each text goes as typed. A teach-back is stored (applyTeachBack, then saveHabits) only after a
// usable reading: leaving, Cancel, a failed call and "I'm not sure" store nothing. A reading that could not be had says the mentor
// could not assess it, with Try again, which sends the same texts to the reading again and never asks the first-year again.
import { useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Catalog } from '@/content/catalog';
import type { HabitCard } from '@/content/schema';
import { TEACH_BACK } from '@/config/thresholds';
import { MAX_ANSWER_CHARS } from '@/engine/budget';
import { applyTeachBack, type HabitRecord, type TeachBack as TeachBackRecord } from '@/engine/progress';
import { askFirstYear, readTeachBack, wordCount, type TeachBackOutcome } from '@/engine/teachback';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import {
  TEACH_ANSWER_BOX,
  TEACH_ANSWER_MISSING,
  TEACH_ASK,
  TEACH_CARD_WORDS,
  TEACH_COUNTER,
  TEACH_CREDITED,
  TEACH_LEAVE,
  TEACH_NOT_YET,
  TEACH_OVER,
  TEACH_SEND,
  TEACH_SEND_ANSWER,
  TEACH_SPEAKER,
  TEACH_STANDING,
  TEACH_WAITING,
  TEACH_WHEN_MISSING,
  TEACH_WHEN_NOT_MISSING,
} from '@/ui/copy-batch-5';
import { TEACH_ANSWER_COUNT, TEACH_FIRST_YEAR_REFUSED, TEACH_SAVE_FAILED } from '@/ui/copy-batch-7';
import { CARDS_FAILED, failMessage } from '@/ui/failures';
import { isUnsure } from '@/engine/quote';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { READING } from '@/ui/own/OwnRead';
import { LearnerBubble, MentorLine, PRIMARY, PRIMARY_CLASS, ProblemLine, QUIET, QUIET_CLASS } from '@/ui/session/parts';
import type { Problem } from '@/ui/session/useSession';

/**
 * The text and background pairs this screen draws, each one of theme/tokens.test.ts's checked pairs: body text and the first-year's
 * in --ink on --sheet, the counter, speaker and standing line in --muted on --sheet, the learner's texts on --bubble, the problem line
 * on --margin, quiet buttons in --accent on --sheet, the Send buttons in --sheet on --accent.
 */
export const TEACHBACK_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['--ink', '--sheet'],
  ['--muted', '--sheet'],
  ['--ink', '--bubble'],
  ['--ink', '--margin'],
  ['--accent', '--sheet'],
  ['--sheet', '--accent'],
];

type FirstYear = { caseText: string; question: string };
type Read = Extract<TeachBackOutcome, { kind: 'read' }>;

/**
 * Where the screen is. `explain`: the explanation box (with `problem` after the first-year's call failed). `asking`: the first-year
 * writes. `answer`: the answer box under the first-year's case. `reading`: the mentor reads. `failed`: the reading could not be had
 * (`problem`), the answer as sent shown. `read`: the reading. `unsure`: the answer was "I'm not sure", so nothing was read.
 */
type View =
  | { kind: 'explain'; problem?: Problem }
  | { kind: 'asking' }
  | { kind: 'answer' }
  | { kind: 'reading' }
  | { kind: 'failed'; problem: Problem }
  | { kind: 'read'; outcome: Read; record: TeachBackRecord; save: 'saving' | 'saved' | 'failed' }
  | { kind: 'unsure' };

/** The answer's text with at most `max` words: typing stops at the cap, the words kept exactly as typed (as CappedBox does with characters). */
function capWords(text: string, max: number): string {
  if (wordCount(text) <= max) return text;
  const re = /\S+/g;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text)) !== null) {
    if (++n === max) return text.slice(0, m.index + m[0].length);
  }
  return text;
}

/** A reading that could not be had: the mentor could not assess it (unusable, refused, network); any other failure in its own words. */
const readingProblem = (provider: Provider, reason: Parameters<typeof failMessage>[1]): Problem =>
  reason === 'unusable' || reason === 'refused' || reason === 'network'
    ? { kind: 'could_not_assess' }
    : { kind: 'failure', reason, message: failMessage(provider.id, reason, 'own') };

export function TeachBack({
  habit,
  catalog,
  store,
  provider,
  onDone,
  initial = '',
  onDraft,
}: {
  habit: string;
  catalog: Catalog;
  store: Store;
  provider: Provider;
  /** M48: back to the map. Leaving before a usable reading stores nothing. */
  onDone: () => void;
  /** The explanation the box opens with: what was typed before a change of provider (the app holds it in memory, never stored). */
  initial?: string;
  /** Told of the explanation as it is typed, so a change of provider can bring it back. Nothing is sent. */
  onDraft?: (raw: string) => void;
}) {
  const name = catalog.name(habit) ?? '';
  const [view, setView] = useState<View>({ kind: 'explain' });
  const [explanation, setExplanationNow] = useState(initial);
  const setExplanation = (raw: string) => {
    setExplanationNow(raw);
    onDraft?.(raw);
  };
  const [answer, setAnswer] = useState('');
  // What was sent, as typed: the explanation once the first-year has answered it, and the answer once it is sent to the reading.
  const [sent, setSent] = useState<{ explanation: string; firstYear: FirstYear } | null>(null);
  const [sentAnswer, setSentAnswer] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const card = useRef<HabitCard | null>(null);
  useEffect(() => () => controller.current?.abort(), []);

  const ids = useId();
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const answerRef = useRef<HTMLTextAreaElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const firstYearRef = useRef<HTMLElement>(null);
  const outcomeRef = useRef<HTMLElement>(null);
  const problemRef = useRef<HTMLDivElement>(null);
  const saveFailedRef = useRef<HTMLButtonElement>(null);
  // Where focus goes when the view changes: the part that has just arrived, or the control the learner goes on from.
  const [focusTo, setFocusTo] = useState<'box' | 'answer' | 'firstYear' | 'outcome' | 'cancel' | 'problem' | 'saveFailed' | null>(null);
  useLayoutEffect(() => {
    const el =
      focusTo === 'saveFailed' ? saveFailedRef.current
      : focusTo === 'box' ? boxRef.current
      : focusTo === 'answer' ? answerRef.current
      : focusTo === 'firstYear' ? firstYearRef.current
      : focusTo === 'outcome' ? outcomeRef.current
      : focusTo === 'cancel' ? cancelRef.current
      : focusTo === 'problem' ? problemRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])') ?? null
      : null;
    el?.focus({ preventScroll: false });
  }, [focusTo, view]);
  const go = (next: View, to: typeof focusTo) => {
    setView(next);
    setFocusTo(to);
  };

  /** The habit's card, loaded once from the app's own origin when it is first needed. */
  const cardOf = async (): Promise<HabitCard> => {
    if (card.current) return card.current;
    const content = await catalog.load([habit]);
    card.current = content.habit(habit);
    return card.current;
  };

  const words = wordCount(explanation);
  const sendable = words > 0 && words <= TEACH_BACK.wordsMax;

  const sendExplanation = async () => {
    if (!sendable) return;
    const text = explanation;
    const ctrl = new AbortController();
    controller.current = ctrl;
    go({ kind: 'asking' }, 'cancel');
    let c: HabitCard;
    try {
      c = await cardOf();
    } catch (e) {
      console.warn('Could not load the habit card for teach-back.', e);
      if (!ctrl.signal.aborted) go({ kind: 'explain', problem: { kind: 'failure', reason: 'network', message: CARDS_FAILED } }, 'problem');
      return;
    }
    if (ctrl.signal.aborted) return;
    const r = await askFirstYear(provider, c, text, ctrl.signal);
    if (ctrl.signal.aborted || (!r.ok && r.reason === 'cancelled')) return;
    if (!r.ok) {
      // A refusal here is the first-year's question declined: M89 names the box that is on this screen.
      const message = r.reason === 'refused' ? TEACH_FIRST_YEAR_REFUSED : failMessage(provider.id, r.reason, 'own');
      return go({ kind: 'explain', problem: { kind: 'failure', reason: r.reason, message } }, 'problem');
    }
    setSent({ explanation: text, firstYear: r.value });
    go({ kind: 'answer' }, 'firstYear');
  };

  /** The reading of `said` against what was sent. Stored only once it is a usable reading, and only if the learner is still here. */
  const sendAnswer = async (said: string) => {
    if (!sent || said.trim() === '' || view.kind === 'reading' || view.kind === 'read') return;
    setSentAnswer(said);
    // "I'm not sure" makes no reading (readTeachBack would return at once): nothing is said to be reading it.
    if (isUnsure(said)) return go({ kind: 'unsure' }, 'outcome');
    const ctrl = new AbortController();
    controller.current = ctrl;
    go({ kind: 'reading' }, 'cancel');
    const c = await cardOf();
    const t = { explanation: sent.explanation, caseText: sent.firstYear.caseText, question: sent.firstYear.question, answer: said };
    const r = await readTeachBack(provider, c, t, ctrl.signal);
    if (ctrl.signal.aborted || (!r.ok && r.reason === 'cancelled')) return;
    if (!r.ok) return go({ kind: 'failed', problem: readingProblem(provider, r.reason) }, 'problem');
    if (r.value.kind === 'unsure') return go({ kind: 'unsure' }, 'outcome');
    const outcome = r.value;
    const record: TeachBackRecord = {
      id: crypto.randomUUID(),
      at: Date.now(),
      ...t,
      read: outcome.read,
      note: outcome.note,
      taught: outcome.taught,
      ...(outcome.cardWords ? { cardWords: true as const } : {}),
    };
    // From here the reading is shown and Cancel is gone: the save that starts now runs to its end and shows its outcome.
    go({ kind: 'read', outcome, record, save: 'saving' }, 'outcome');
    void saveRecord(outcome, record);
  };

  /**
   * Keeps the try on its habit (applyTeachBack, then saveHabits). A record already holding this try's id is not kept again, so a
   * retry after a save that did land never stores a second try. A failure shows M87 with Try again, which retries only the save.
   */
  const saveRecord = async (outcome: Read, record: TeachBackRecord) => {
    let ok = true;
    try {
      const records = await store.getHabits<HabitRecord>();
      const mine = records.find((y) => y.habit === habit);
      if (!mine?.teachBacks?.some((x) => x.id === record.id)) {
        const next = applyTeachBack(records, habit, record);
        const changed = next.filter((x) => x.habit === habit && x !== mine);
        // Nothing to keep (the habit's record is gone, or below Repeated, by the time of the save): nothing was saved, so it is the
        // failed save (M87), never "Taught back".
        if (changed.length === 0) ok = false;
        else await store.saveHabits(changed);
      }
    } catch (e) {
      console.warn('Could not save the teach-back.', e);
      ok = false;
    }
    setView((v) => (v.kind === 'read' && v.record.id === record.id ? { kind: 'read', outcome, record, save: ok ? 'saved' : 'failed' } : v));
    if (!ok) setFocusTo('saveFailed');
  };
  const retrySave = (v: Extract<View, { kind: 'read' }>) => {
    setView({ ...v, save: 'saving' });
    setFocusTo('outcome');
    void saveRecord(v.outcome, v.record);
  };

  const cancel = () => {
    controller.current?.abort();
    if (view.kind === 'asking') go({ kind: 'explain' }, 'box');
    else if (view.kind === 'reading') go({ kind: 'answer' }, 'answer');
  };
  const cancelButton = (
    <button ref={cancelRef} type="button" onClick={cancel} className={QUIET_CLASS} style={QUIET}>
      Cancel
    </button>
  );

  const explaining = view.kind === 'explain' || view.kind === 'asking';
  const answering = view.kind === 'answer' || view.kind === 'reading';

  return (
    <section className="mx-auto max-w-3xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)', color: 'var(--ink)' }}>
      <FocusHeading className="mb-3 text-2xl">{name}</FocusHeading>
      <p id={`${ids}-ask`} className="mb-3">
        {TEACH_ASK(name)}
      </p>

      {explaining ? (
        <div className="mb-4">
          <textarea
            ref={boxRef}
            aria-labelledby={`${ids}-ask`}
            aria-describedby={`${ids}-count ${ids}-over`}
            rows={7}
            value={explanation}
            maxLength={MAX_ANSWER_CHARS}
            disabled={view.kind === 'asking'}
            onChange={(e) => setExplanation(e.target.value.slice(0, MAX_ANSWER_CHARS))}
            className={`w-full rounded p-2 disabled:opacity-60 ${FOCUS}`}
            style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
          />
          <p id={`${ids}-count`} className="text-right text-xs" style={{ color: 'var(--muted)' }}>
            {TEACH_COUNTER(words)}
          </p>
          <div id={`${ids}-over`} aria-live="polite">
            {words > TEACH_BACK.wordsMax && <p className="mb-2">{TEACH_OVER}</p>}
          </div>
          {view.kind === 'explain' && view.problem && (
            <div ref={problemRef}>
              <ProblemLine problem={view.problem} onRetry={() => void sendExplanation()} canRetry={sendable} />
            </div>
          )}
          {view.kind === 'explain' && (
            <button type="button" onClick={() => void sendExplanation()} disabled={!sendable} className={PRIMARY_CLASS} style={PRIMARY}>
              {TEACH_SEND}
            </button>
          )}
          {view.kind === 'asking' && (
            <>
              <div role="status">
                <p className="mb-3">{TEACH_WAITING}</p>
              </div>
              {cancelButton}
            </>
          )}
        </div>
      ) : (
        sent && <LearnerBubble text={sent.explanation} />
      )}

      {sent && !explaining && (
        <section
          ref={firstYearRef}
          tabIndex={-1}
          aria-labelledby={`${ids}-speaker`}
          data-speaker="first-year"
          className={`mb-4 rounded ${FOCUS}`}
        >
          <p id={`${ids}-speaker`} className="text-xs font-bold" style={{ color: 'var(--muted)' }}>
            {TEACH_SPEAKER}
          </p>
          <p className="mb-2 max-w-prose">{sent.firstYear.caseText}</p>
          <p className="max-w-prose font-semibold">{sent.firstYear.question}</p>
        </section>
      )}

      {answering ? (
        <div className="mb-4">
          <label htmlFor={`${ids}-answer`} className="mb-1 block font-semibold">
            {TEACH_ANSWER_BOX}
          </label>
          <textarea
            ref={answerRef}
            id={`${ids}-answer`}
            rows={4}
            value={answer}
            maxLength={MAX_ANSWER_CHARS}
            disabled={view.kind === 'reading'}
            aria-describedby={`${ids}-answer-count`}
            onChange={(e) => setAnswer(capWords(e.target.value.slice(0, MAX_ANSWER_CHARS), TEACH_BACK.answerWordsMax))}
            className={`w-full rounded p-2 disabled:opacity-60 ${FOCUS}`}
            style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
          />
          <p id={`${ids}-answer-count`} className="mb-2 text-right text-xs" style={{ color: 'var(--muted)' }}>
            {TEACH_ANSWER_COUNT(wordCount(answer))}
          </p>
          {view.kind === 'answer' && (
            <button type="button" onClick={() => void sendAnswer(answer)} disabled={answer.trim() === ''} className={PRIMARY_CLASS} style={PRIMARY}>
              {TEACH_SEND_ANSWER}
            </button>
          )}
          {view.kind === 'reading' && (
            <>
              <div role="status">
                <p className="mb-3">{READING}</p>
              </div>
              {cancelButton}
            </>
          )}
        </div>
      ) : (
        sentAnswer !== null && (view.kind === 'failed' || view.kind === 'read' || view.kind === 'unsure') && <LearnerBubble text={sentAnswer} />
      )}

      {view.kind === 'failed' && (
        <div ref={problemRef}>
          {/* Move on, which COULD_NOT_ASSESS names, is the way back to the map; another failure's sentence names no Move on. */}
          <ProblemLine problem={view.problem} onRetry={() => sentAnswer !== null && void sendAnswer(sentAnswer)} onMoveOn={view.problem.kind === 'could_not_assess' ? onDone : undefined} />
        </div>
      )}

      {view.kind === 'read' && <Outcome outcome={view.outcome} ref_={outcomeRef} />}
      {view.kind === 'read' && view.save === 'failed' && (
        <div role="alert" className="my-3 rounded p-3" style={{ border: '1px solid var(--line)', background: 'var(--margin)' }}>
          <p className="mb-2">{TEACH_SAVE_FAILED}</p>
          <button ref={saveFailedRef} type="button" onClick={() => retrySave(view)} className={QUIET_CLASS} style={QUIET}>
            Try again
          </button>
        </div>
      )}
      {view.kind === 'unsure' && (
        // Nothing read the explanation: only that the answer did not yet take up the question, and the way to answer again.
        <section ref={outcomeRef} tabIndex={-1} aria-label={TEACH_NOT_YET} className={`mb-4 rounded ${FOCUS}`}>
          <p className="mb-2 font-semibold">{TEACH_NOT_YET}</p>
          <p className="mb-3">{TEACH_ANSWER_MISSING}</p>
          <button
            type="button"
            onClick={() => {
              setAnswer('');
              go({ kind: 'answer' }, 'answer');
            }}
            className={QUIET_CLASS}
            style={QUIET}
          >
            Try again
          </button>
        </section>
      )}

      <div className="mt-6">
        {/* Waits while the reading's save runs, so the map it opens shows the try, and a failure is said here, where the learner is. */}
        <button
          type="button"
          onClick={onDone}
          disabled={view.kind === 'read' && view.save === 'saving'}
          className={`rounded px-4 py-2 disabled:opacity-50 ${FOCUS}`}
          style={QUIET}
        >
          {TEACH_LEAVE}
        </button>
      </div>
      <p className="mt-6 text-sm" style={{ color: 'var(--muted)' }}>
        {TEACH_STANDING}
      </p>
    </section>
  );
}

/** The mentor's reading: taught back (M41), or not yet (M43) with what is missing (M44 to M46); M42 for the card's words; the note. */
function Outcome({ outcome, ref_ }: { outcome: Read; ref_: RefObject<HTMLElement | null> }) {
  const { read, taught, cardWords, note } = outcome;
  const head = taught ? TEACH_CREDITED : TEACH_NOT_YET;
  return (
    <section ref={ref_} tabIndex={-1} aria-label={head} className={`mb-4 rounded ${FOCUS}`}>
      <p className="mb-2 font-semibold">{head}</p>
      {!taught && (
        <ul className="mb-2 grid gap-1">
          {!read.when.shown && <li>{TEACH_WHEN_MISSING}</li>}
          {!read.whenNot.shown && <li>{TEACH_WHEN_NOT_MISSING}</li>}
          {!read.answered.shown && <li>{TEACH_ANSWER_MISSING}</li>}
        </ul>
      )}
      {cardWords && <p className="mb-2">{TEACH_CARD_WORDS}</p>}
      <MentorLine text={note} />
    </section>
  );
}
