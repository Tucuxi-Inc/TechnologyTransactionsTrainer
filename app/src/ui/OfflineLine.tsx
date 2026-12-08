import { createContext, useContext } from 'react';

/**
 * The offline line (TRIAGE_OFFLINE, M326) for the screen the learner is on: the empty string until a triage's code could not be fetched.
 * The app provides it; each screen that can open a triage keeps an `OfflineLine` where the learner is looking.
 */
export const OfflineContext = createContext('');

/**
 * A live region that is always mounted, empty until the line arrives, so a screen reader announces the text when it is put in. It
 * holds nothing focusable. `show` lets a screen with several of them (Home's rows, the map and its panel) fill only the right one.
 */
export function OfflineLine({ show = true, className = 'mt-2 text-sm' }: { show?: boolean; className?: string }) {
  const line = useContext(OfflineContext);
  const text = show ? line : '';
  return (
    <p aria-live="polite" data-offline-line="" className={text === '' ? undefined : className}>
      {text}
    </p>
  );
}
