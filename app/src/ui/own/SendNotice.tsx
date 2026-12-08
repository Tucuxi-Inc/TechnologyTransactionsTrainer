import { useId, useLayoutEffect, useRef, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Confirmed } from '@/engine/own/confirmed';
import type { Cleared } from '@/engine/triage/consent';
import { OWN_SEND_BODY, OWN_SEND_HEADING } from '@/legal/provider-notice';
import type { Provider } from '@/provider/types';
import { FOCUS } from '@/ui/focus';
import { PRIMARY, PRIMARY_CLASS, QUIET } from '@/ui/session/parts';

/** The text confirmed through this notice (declared in the engine, which takes it): see `engine/own/confirmed.ts`. */
export type { Confirmed };

/**
 * The only way the app makes a `Confirmed`, private to this file so no other file can call it: the notice's Send is its
 * one caller. Tests make theirs with `asConfirmed` in a test kit (`engine/own/own-test-kit.ts`), which never ships.
 */
function confirm(text: string): Confirmed {
  return text as Confirmed;
}

/**
 * The second way to a `Confirmed`: the text of a depth session seeded from a triage, whose own notice the learner accepted
 * (a `Cleared`, which only that notice makes). It calls the private `confirm`; there is no second cast.
 */
export function confirmForTriage(_cleared: Cleared, text: string): Confirmed {
  return confirm(text);
}

// The lead's words, approved 2026-11-23, character for character, are written once in legal/provider-notice.ts.
export { OWN_SEND_BODY, OWN_SEND_HEADING };
export const OWN_SEND_CONFIRM = 'Send';
export const OWN_SEND_BACK = 'Go back';

/** Each provider by the name its own notice gives it. */
export const PROVIDER_NAME: Record<Provider['id'], string> = { anthropic: 'Anthropic', ollama: 'Ollama', scripted: 'the scripted test provider' };

/**
 * Shown every time the learner presses Send on the paste screen, never remembered. Send confirms, once however often it
 * is pressed, and hands on the text exactly as given; Go back and Escape send nothing. A modal dialog, drawn over the
 * whole page: while it is open every other part of the page (the header and its Change provider included) is inert;
 * focus moves onto its heading when it opens (so a key pressed as it opens sends nothing), Tab stays inside it, focus
 * that leaves it (a press on its text, a stray blur) is brought back, and a screen reader hears its heading and body.
 * No motion.
 */
export function SendNotice({
  provider,
  text,
  note,
  estimate,
  onSend,
  onBack,
}: {
  /** The provider the text will go to: the one named here is the one the owner sends to. */
  provider: Provider;
  /** The text as typed (cut at the limit): what Send confirms. */
  text: string;
  /**
   * A line read before the body, inside the notice (so a screen reader hears it with the body): why the notice shows again, for a
   * triage's question whose provider or model changed. Absent for Bring my own.
   */
  note?: string;
  /**
   * A line read after the body, inside the notice: how many calls working through a triage's typed question takes (Task 21's second
   * wave, QUESTION_CALLS_ESTIMATE). Absent for Bring my own and at the depth gate.
   */
  estimate?: string;
  onSend: (text: Confirmed) => void;
  onBack: () => void;
}) {
  const ids = { heading: useId(), body: useId() };
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sendRef = useRef<HTMLButtonElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  // One answer per notice: a second press of either button does nothing.
  const answered = useRef(false);
  const open = useRef(true);
  useLayoutEffect(() => {
    open.current = true;
    // Everything on the page but the notice takes no input and is hidden from a screen reader until it goes. Only what
    // this notice made inert is released.
    const own = overlayRef.current;
    const made = Array.from(document.body.children).filter((el) => el !== own && !el.hasAttribute('inert'));
    for (const el of made) el.setAttribute('inert', '');
    headingRef.current?.focus({ preventScroll: true });
    return () => {
      open.current = false;
      for (const el of made) el.removeAttribute('inert');
    };
  }, []);
  /** Focus that left the notice for nothing in it (the page body) comes back to its heading. */
  const onFocusOut = (e: FocusEvent) => {
    if (dialogRef.current?.contains(e.relatedTarget as Node | null)) return;
    setTimeout(() => {
      if (!open.current || answered.current) return;
      if (!dialogRef.current?.contains(document.activeElement)) headingRef.current?.focus({ preventScroll: true });
    }, 0);
  };
  /** A press anywhere on the notice but its buttons leaves focus where it is. */
  const onPress = (e: MouseEvent) => {
    if (!(e.target as Element).closest('button')) e.preventDefault();
  };

  const send = () => {
    if (answered.current) return;
    answered.current = true;
    onSend(confirm(text));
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
    // Focus stays in the notice: from the last button on to the first, and back from the first (or the heading) to the last.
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

  return createPortal(
    <div
      ref={overlayRef}
      onMouseDown={onPress}
      className="fixed inset-0 z-10 flex items-center justify-center px-4"
      style={{ fontFamily: 'var(--font-ui)' }}
    >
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
          {OWN_SEND_HEADING}
        </h2>
        {note === undefined && estimate === undefined ? (
          <p id={ids.body} className="mb-5">
            {OWN_SEND_BODY(PROVIDER_NAME[provider.id])}
          </p>
        ) : (
          <div id={ids.body} className="mb-5">
            {note !== undefined && <p className="mb-3">{note}</p>}
            <p className={estimate !== undefined ? 'mb-3' : ''}>{OWN_SEND_BODY(PROVIDER_NAME[provider.id])}</p>
            {estimate !== undefined && <p>{estimate}</p>}
          </div>
        )}
        <div className="flex flex-wrap gap-3">
          <button ref={sendRef} type="button" onClick={send} className={PRIMARY_CLASS} style={PRIMARY}>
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
