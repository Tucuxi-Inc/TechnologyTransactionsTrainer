import { useId, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Cleared } from '@/engine/triage/consent';
import type { Triage } from '@/engine/triage/types';
import { UPLOAD_LEGAL } from '@/legal/upload';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import { RESUME_NOTICE_LINE } from '@/ui/copy-batch-13';
import { CALLS_ESTIMATE, DOCUMENT_DESTINATION, NOTICE_HEADING } from '@/ui/copy-batch-14';
import { callsEstimate } from '@/engine/triage/estimate';
import { FOCUS } from '@/ui/focus';
import { OWN_SEND_BACK, OWN_SEND_CONFIRM, PROVIDER_NAME } from '@/ui/own/SendNotice';
import { PRIMARY, PRIMARY_CLASS, QUIET } from '@/ui/session/parts';
import { withConsent } from './newTriage';

/**
 * The upload notice (spec §4): before a document's text is first sent, and again whenever the provider or the model differs from the
 * one the triage's notice named. It names the provider and the model, with the lead's text (`UPLOAD_LEGAL.notice`). Send records the
 * consent on the triage (provider, model, time) and only then hands on a `Cleared` for it; Go back and Escape send nothing and write
 * nothing. The same modal pattern as Bring my own's notice (`SendNotice`): the rest of the page is inert while it is open, focus moves
 * to its heading as it opens and stays inside it, and a screen reader hears its heading and body. No motion.
 */
export function TriageNotice({
  store,
  triage,
  provider,
  onCleared,
  onBack,
  estimate: showEstimate = true,
  latest,
}: {
  store: Pick<Store, 'saveTriage'>;
  triage: Triage;
  /** The provider the document will go to: the one named here is the one the clearance names. */
  provider: Provider;
  onCleared: (c: Cleared, saved: Triage) => void;
  onBack: () => void;
  /**
   * Whether to count the calls working through the whole document takes. False before a resumed depth session (DepthGate), which is one
   * issue's session, not the document's.
   */
  estimate?: boolean;
  /** The triage as it stands when Send is pressed, read afresh, for the consent to be recorded on. Absent: `triage` as given. */
  latest?: () => Promise<Triage>;
}) {
  const ids = { heading: useId(), body: useId() };
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // One answer per notice: a second press of either button does nothing while the first is settling.
  const answered = useRef(false);
  const open = useRef(true);
  useLayoutEffect(() => {
    open.current = true;
    const own = overlayRef.current;
    const made = Array.from(document.body.children).filter((el) => el !== own && !el.hasAttribute('inert'));
    for (const el of made) el.setAttribute('inert', '');
    headingRef.current?.focus({ preventScroll: true });
    return () => {
      open.current = false;
      for (const el of made) el.removeAttribute('inert');
    };
  }, []);
  const onFocusOut = (e: FocusEvent) => {
    if (dialogRef.current?.contains(e.relatedTarget as Node | null)) return;
    setTimeout(() => {
      if (!open.current || answered.current) return;
      if (!dialogRef.current?.contains(document.activeElement)) headingRef.current?.focus({ preventScroll: true });
    }, 0);
  };
  const onPress = (e: MouseEvent) => {
    if (!(e.target as Element).closest('button')) e.preventDefault();
  };

  /**
   * The only place the app makes a `Cleared` from the notice: Send's. The consent is written to the triage first, and the clearance
   * names this triage and the provider and model the notice named; one that could not be written makes none, and nothing is sent.
   */
  const clear = async () => {
    if (answered.current) return;
    answered.current = true;
    let saved: Triage;
    try {
      saved = withConsent(latest ? await latest() : triage, provider, Date.now());
      await store.saveTriage(saved);
    } catch (e) {
      console.warn('Could not save that the notice was accepted; nothing was sent.', e);
      answered.current = false;
      return;
    }
    const cleared = { triageId: saved.id, provider: provider.id, model: provider.model } as Cleared;
    if (open.current) onCleared(cleared, saved);
  };
  const back = () => {
    if (answered.current) return;
    answered.current = true;
    onBack();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      back();
      return;
    }
    if (e.key !== 'Tab') return;
    const first = sendRef.current;
    const last = backRef.current;
    const at = document.activeElement;
    if (!e.shiftKey && at === last) {
      e.preventDefault();
      first?.focus();
    } else if (e.shiftKey && (at === first || at === headingRef.current)) {
      e.preventDefault();
      last?.focus();
    }
  };

  const name = PROVIDER_NAME[provider.id];
  const estimate = showEstimate ? callsEstimate(triage) : null;
  return createPortal(
    <div ref={overlayRef} onMouseDown={onPress} className="fixed inset-0 z-10 flex items-center justify-center px-4" style={{ fontFamily: 'var(--font-ui)' }}>
      <div
        ref={dialogRef}
        onBlur={onFocusOut}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ids.heading}
        aria-describedby={ids.body}
        onKeyDown={onKey}
        className="w-full max-w-lg rounded p-6"
        style={{ border: '2px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
      >
        <h2 ref={headingRef} id={ids.heading} tabIndex={-1} className={`mb-3 text-xl font-semibold ${FOCUS}`}>
          {NOTICE_HEADING}
        </h2>
        <div id={ids.body} className="mb-5">
          {triage.consent !== null && <p className="mb-3">{RESUME_NOTICE_LINE}</p>}
          <p className="mb-3">{UPLOAD_LEGAL.notice(name, provider.model)}</p>
          <p className={estimate !== null ? 'mb-3' : ''}>{DOCUMENT_DESTINATION(name, provider.model)}</p>
          {estimate !== null && <p>{CALLS_ESTIMATE(estimate.low, estimate.high, name)}</p>}
        </div>
        <div className="flex flex-wrap gap-3">
          <button ref={sendRef} type="button" onClick={() => void clear()} className={PRIMARY_CLASS} style={PRIMARY}>
            {OWN_SEND_CONFIRM}
          </button>
          <button ref={backRef} type="button" onClick={back} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
            {OWN_SEND_BACK}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
