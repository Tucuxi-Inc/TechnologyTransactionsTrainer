import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { AGREE, AGREEMENT_HEADING, COPYRIGHT, DISAGREE, DISAGREED, TERMS_OF } from '@/ui/copy-batch-10';
import { FOCUS } from '@/ui/focus';
import { LegalSections } from './LegalText';
import { PRIVACY } from './privacy';
import { TermsText } from './TermsPage';
import { PRIVACY_TITLE, TERMS, TERMS_LEAD, TERMS_TITLE } from './terms';

/**
 * Every text pair the agreement screen and the legal pages draw (checked in theme/tokens.test.ts, both themes): the text, T0 and
 * the headings in --ink on --sheet; the footer and the copyright in --muted on --sheet; "I do not agree" and Back in --accent on
 * --sheet; "I agree" in --sheet on --accent. The backdrop is --margin and holds no text.
 */
export const LEGAL_TEXT_PAIRS: [fg: string, bg: string][] = [
  ['--ink', '--sheet'],
  ['--muted', '--sheet'],
  ['--accent', '--sheet'],
  ['--sheet', '--accent'],
];

/**
 * The agreement before first use (M4 Task 7), as FabledKindred's: a modal dialog whose one scrolling body holds T0, TL1, the terms
 * in full and the privacy notice in full. Focus starts on the body and Tab stays in the dialog; Escape does nothing. There is no
 * checkbox and no read-to-the-end: "I agree" calls `onAgree`; "I do not agree" says, in a polite live region, that the app cannot be
 * used, and nothing else happens. The app behind it is not drawn (App.tsx), so nothing else can be pressed.
 */
export function Agreement({ onAgree }: { onAgree: () => void }) {
  const headingId = useId();
  const body = useRef<HTMLDivElement>(null);
  const yes = useRef<HTMLButtonElement>(null);
  const no = useRef<HTMLButtonElement>(null);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    body.current?.focus({ preventScroll: true });
  }, []);

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      return;
    }
    if (e.key !== 'Tab') return;
    const ring = [body.current, yes.current, no.current].filter((x): x is HTMLDivElement | HTMLButtonElement => x !== null);
    const at = ring.indexOf(document.activeElement as HTMLDivElement | HTMLButtonElement);
    if (e.shiftKey && at <= 0) {
      e.preventDefault();
      ring[ring.length - 1].focus();
    } else if (!e.shiftKey && (at === -1 || at === ring.length - 1)) {
      e.preventDefault();
      ring[0].focus();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'var(--margin)', fontFamily: 'var(--font-ui)' }}
      data-agreement=""
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        onKeyDown={keys}
        className="flex max-h-full w-full max-w-2xl flex-col rounded p-4"
        style={{ background: 'var(--sheet)', color: 'var(--ink)', border: '1px solid var(--line)' }}
      >
        <h2 id={headingId} className="mb-3 text-2xl font-semibold">
          {AGREEMENT_HEADING}
        </h2>
        <div
          ref={body}
          tabIndex={0}
          data-terms-body=""
          aria-labelledby={headingId}
          className={`mb-3 min-h-0 flex-1 overflow-y-auto rounded pr-2 ${FOCUS}`}
          style={{ maxHeight: '60vh' }}
        >
          <p className="mb-3">
            <strong>{TERMS.notice}</strong>
          </p>
          <p className="mb-3">{TERMS_LEAD}</p>
          <h3 className="mb-2 mt-6 text-xl font-semibold">{TERMS_TITLE}</h3>
          <TermsText level={4} />
          <h3 className="mb-2 mt-6 text-xl font-semibold">{PRIVACY_TITLE}</h3>
          <LegalSections sections={PRIVACY.sections} level={4} />
        </div>
        <p aria-live="polite" className="mb-2 min-h-[1.5em]">
          {refused ? DISAGREED : ''}
        </p>
        <div className="mb-3 flex flex-wrap gap-2">
          <button
            ref={yes}
            type="button"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              onAgree();
            }}
            className={`rounded px-4 py-2 font-semibold ${FOCUS}`}
            style={{ background: 'var(--accent)', color: 'var(--sheet)' }}
          >
            {AGREE}
          </button>
          <button
            ref={no}
            type="button"
            onClick={() => setRefused(true)}
            className={`rounded px-4 py-2 ${FOCUS}`}
            style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
          >
            {DISAGREE}
          </button>
        </div>
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {`${TERMS_OF(TERMS.version)} ${COPYRIGHT}`}
        </p>
      </div>
    </div>
  );
}
