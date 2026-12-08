import { useEffect, useId, useRef, useState, type ChangeEvent } from 'react';
import { OWN_TEXT_MAX } from '@/content/schema';
import { loadReader } from '@/doc/load';
import { DOC_FILE_BYTES_MAX, type DocRead } from '@/doc/types';
import { splitSections } from '@/engine/triage/sections';
import type { Triage } from '@/engine/triage/types';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import {
  DOC_REFUSALS, QUESTION_LABEL, QUESTION_TOO_LONG, READING_FILE, START_HEADING, START_QUESTION, START_QUESTION_LINE, START_UPLOAD, START_UPLOAD_LINE,
} from '@/ui/copy-batch-13';
import { NOT_KEPT, QUESTION_DESTINATION, QUESTION_SEND, START_CANCEL } from '@/ui/copy-batch-14';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { PROVIDER_NAME } from '@/ui/own/SendNotice';
import { PRIMARY, PRIMARY_CLASS, QUIET } from '@/ui/session/parts';
import { documentTriage, questionTriage } from './newTriage';
import { OfflineLine } from '@/ui/OfflineLine';

/** What the file chooser takes: PDF and Word, by extension and by type (the Settings import's pattern, which the Mac app's web view honors). */
export const TRIAGE_ACCEPT = '.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** The app's own reader, loaded only when a file is chosen (its libraries are chunks of their own). */
const readWithApp = async (file: { name: string; bytes: ArrayBuffer }): Promise<DocRead> => (await loadReader()).readDocument(file);

const CARD = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };

/**
 * The start (spec §6.1): upload a document, or type a product-counsel question. A file is read on this device; one that cannot be read
 * is turned away with its line, and nothing is kept or sent. A file that reads, or a question within the limit, is kept as a triage at
 * once, holding its text; nothing is sent from here (the notice comes next, on the triage screen, where Go back at this first notice
 * removes it again: the lead's rulings on A7 and the typed question). There is no drag and drop: the file comes through the chooser only.
 */
export function TriageStart({
  store,
  provider,
  onStarted,
  onCancel,
  readFile = readWithApp,
}: {
  store: Pick<Store, 'saveTriage' | 'getSettings'>;
  /** Where the question will go, named under its box; nothing is sent here. */
  provider: Provider;
  onStarted: (triageId: string) => void;
  onCancel: () => void;
  /** Reads a chosen file (the app's own reader unless a test gives one). */
  readFile?: (file: { name: string; bytes: ArrayBuffer }) => Promise<DocRead>;
}) {
  const ids = { upload: useId(), question: useId(), qline: useId(), long: useId() };
  const fileRef = useRef<HTMLInputElement>(null);
  const [reading, setReading] = useState(false);
  const [line, setLine] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  // The question could not be kept on the device (NOT_KEPT); nothing was sent.
  const [questionLine, setQuestionLine] = useState<string | null>(null);
  const busy = useRef(false);
  /** Which card's button was last pressed: the offline line, if one comes, is said under that one. */
  const [pressed, setPressed] = useState<'file' | 'question' | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const level = () => store.getSettings().then((s) => s.level, () => 'guided' as const);

  /** Keeps the triage, then hands it on. A save that fails says so (the unreadable line has no place here: the file read). */
  const keep = async (make: (id: string, level: Triage['level'], now: number) => Triage) => {
    const t = make(crypto.randomUUID(), await level(), Date.now());
    await store.saveTriage(t);
    if (mounted.current) onStarted(t.id);
  };

  const fileChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || busy.current) return;
    // Too large to read on the page's thread: refused by its size, before any of it is read.
    if (file.size > DOC_FILE_BYTES_MAX) {
      setLine(DOC_REFUSALS.too_long);
      return;
    }
    busy.current = true;
    setPressed('file');
    setLine(null);
    setReading(true);
    try {
      let read: DocRead;
      try {
        read = await readFile({ name: file.name, bytes: await file.arrayBuffer() });
      } catch (err) {
        console.warn('Could not read the file.', err);
        if (mounted.current) setLine(DOC_REFUSALS.unreadable);
        return;
      }
      if (!mounted.current) return;
      if (!read.ok) {
        setLine(DOC_REFUSALS[read.why]);
        return;
      }
      const { docText, sections } = splitSections(read.lines);
      if (sections.length === 0) {
        setLine(DOC_REFUSALS.empty);
        return;
      }
      try {
        await keep((id, lvl, now) => documentTriage(id, lvl, { name: file.name, docText, sections }, now));
      } catch (err) {
        // The file read; the device could not keep it. Said as that, not as a file the app cannot read.
        console.warn('Could not keep the file.', err);
        if (mounted.current) setLine(NOT_KEPT);
      }
    } finally {
      busy.current = false;
      if (mounted.current) setReading(false);
    }
  };

  const tooLong = question.length > OWN_TEXT_MAX;
  const sendable = question.trim() !== '' && !tooLong;
  const send = async () => {
    if (!sendable || busy.current) return;
    busy.current = true;
    setPressed('question');
    setQuestionLine(null);
    try {
      await keep((id, lvl, now) => questionTriage(id, lvl, question, now));
    } catch (err) {
      console.warn('Could not keep the question.', err);
      if (mounted.current) setQuestionLine(NOT_KEPT);
    } finally {
      busy.current = false;
    }
  };

  return (
    <section className="mx-auto max-w-3xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-5 text-2xl">{START_HEADING}</FocusHeading>
      <div className="grid gap-4">
        <div className="rounded p-4" style={CARD}>
          <h3 className="mb-1 font-semibold">{START_UPLOAD}</h3>
          <p id={ids.upload} className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
            {START_UPLOAD_LINE}
          </p>
          <button type="button" aria-describedby={ids.upload} disabled={reading} onClick={() => fileRef.current?.click()} className={PRIMARY_CLASS} style={PRIMARY}>
            {START_UPLOAD}
          </button>
          <input ref={fileRef} type="file" accept={TRIAGE_ACCEPT} hidden data-triage-file="" onChange={(e) => void fileChosen(e)} />
          <p role="status" className="mt-2 text-sm">
            {reading ? READING_FILE : (line ?? '')}
          </p>
          <OfflineLine show={pressed === 'file'} />
        </div>
        <div className="rounded p-4" style={CARD}>
          <h3 className="mb-1 font-semibold">{START_QUESTION}</h3>
          <p id={ids.qline} className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
            {START_QUESTION_LINE}
          </p>
          <label htmlFor={ids.question} className="mb-1 block text-sm font-semibold">
            {QUESTION_LABEL}
          </label>
          <textarea
            id={ids.question}
            rows={5}
            value={question}
            aria-describedby={`${ids.qline}${tooLong ? ` ${ids.long}` : ''}`}
            onChange={(e) => setQuestion(e.target.value)}
            className={`w-full rounded p-2 ${FOCUS}`}
            style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
          />
          <p id={ids.long} aria-live="polite" className="text-sm">
            {tooLong ? QUESTION_TOO_LONG(question.length, OWN_TEXT_MAX) : ''}
          </p>
          <p className="mt-2 text-sm">{QUESTION_DESTINATION(PROVIDER_NAME[provider.id], provider.model)}</p>
          <button type="button" disabled={!sendable} onClick={() => void send()} className={`mt-3 ${PRIMARY_CLASS}`} style={PRIMARY}>
            {QUESTION_SEND}
          </button>
          <p role="status" className="mt-2 text-sm">
            {questionLine ?? ''}
          </p>
          <OfflineLine show={pressed === 'question'} />
        </div>
      </div>
      <button type="button" onClick={onCancel} className={`mt-6 rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
        {START_CANCEL}
      </button>
    </section>
  );
}
