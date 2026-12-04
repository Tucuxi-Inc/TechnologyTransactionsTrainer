import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { forgetStoredKey, openStoredKey } from '@/store/keys';
import { CHOICE_NOT_SAVED } from '@/ui/copy-batch-1';
import { FORGET_STORED_KEY, PASSPHRASE_FAILED, PASSPHRASE_LABEL } from '@/ui/copy-batch-9';
import { FOCUS } from '@/ui/focus';

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };
const BUTTON = `rounded px-4 py-2 ${FOCUS}`;

/**
 * Web only (M4 Task 4b): open the key stored on this device with its passphrase, asked for once (M109) with the existing Continue.
 * One press is one attempt, never repeated by itself. A passphrase that does not open it says M110, and Forget the stored key (M111)
 * is offered: from the first, with `forgetAtOnce`, else once a passphrase has not opened it. The passphrase is cleared from the
 * screen when the key opens or is forgotten, and goes with the component when it closes. Used by the passphrase step a new tab
 * opens on (App) and by Settings.
 */
export function OpenStoredKey({
  onOpened,
  onForgotten,
  forgetAtOnce = false,
  children,
}: {
  /** The key is in memory now, for this tab. */
  onOpened: () => void;
  /** The stored key was removed from this browser. */
  onForgotten: () => void;
  forgetAtOnce?: boolean;
  /** Further buttons beside Continue (the step's Cancel). */
  children?: ReactNode;
}) {
  const [passphrase, setPassphrase] = useState('');
  const [failed, setFailed] = useState(false);
  const [alert, setAlert] = useState('');
  const busy = useRef(false);
  const mounted = useRef(true);
  const passId = useId();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const open = async () => {
    if (busy.current || !passphrase) return;
    busy.current = true;
    setAlert('');
    const opened = await openStoredKey('anthropic', passphrase).catch(() => false);
    busy.current = false;
    if (!mounted.current) return;
    if (!opened) {
      setFailed(true);
      setAlert(PASSPHRASE_FAILED);
      return;
    }
    setPassphrase('');
    onOpened();
  };
  const forget = () => {
    try {
      forgetStoredKey();
    } catch (e) {
      console.warn('Could not forget the stored key.', e);
      setAlert(CHOICE_NOT_SAVED);
      return;
    }
    setPassphrase('');
    onForgotten();
  };

  return (
    <>
      <form
        className="mb-3 flex flex-wrap items-end gap-2 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          void open();
        }}
      >
        <span className="flex flex-col gap-1">
          <label htmlFor={passId}>{PASSPHRASE_LABEL}</label>
          <input
            id={passId}
            type="password"
            autoComplete="current-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            className={`rounded px-2 py-1 ${FOCUS}`}
            style={{ border: '1px solid var(--line)', background: 'var(--sheet)', color: 'inherit' }}
          />
        </span>
        <button type="submit" className={BUTTON} style={QUIET}>
          Continue
        </button>
        {(forgetAtOnce || failed) && (
          <button type="button" onClick={forget} className={BUTTON} style={QUIET}>
            {FORGET_STORED_KEY}
          </button>
        )}
        {children}
      </form>
      <div className="mt-2 text-sm">
        <p role="alert">{alert}</p>
      </div>
    </>
  );
}
