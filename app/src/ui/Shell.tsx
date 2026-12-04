import { createContext, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Store, ThemeName } from '@/store/db';
import { applyTheme, followSystem, lookInEffect, systemLook } from '@/theme/theme';
import { FOCUS } from '@/ui/focus';

/** Lets a screen inside the shell switch the theme the header shows (the darker-look offer). */
export const ThemeChoice = createContext<((name: ThemeName) => void) | null>(null);
/** The look the header shows now, so Settings' Look radios show the same one (null outside a shell). */
export const ThemeNow = createContext<ThemeName | null>(null);

export function Shell({
  store,
  children,
  onHelp,
  onChangeProvider,
  onSettings,
  settingsDisabled = false,
  reread = 0,
  confirmChange,
}: {
  store: Store;
  children: ReactNode;
  /** Reopens the screen's coach marks. The "?" is shown only when given. */
  onHelp?: () => void;
  /** When given, the header carries a Change provider control. */
  onChangeProvider?: () => void;
  /** When given, the header carries a Settings button. */
  onSettings?: () => void;
  /**
   * The Settings button is shown but cannot be pressed (a session whose scenario is still being written: leaving would drop
   * it). Shown all the same, so the header keeps its shape when the button becomes usable.
   */
  settingsDisabled?: boolean;
  /**
   * Bumped when the stored settings were replaced underneath the shell (an import, an erase): the look is read again from
   * the store, and a choice made before then no longer stands.
   */
  reread?: number;
  /**
   * When given, Change provider is a two-step control (ruling F-1, like Delete on Home): the first press shows this
   * sentence in place with Change provider and Stay here, and only the second press leaves. Stay here or Escape returns
   * focus to the control and changes nothing.
   */
  confirmChange?: string;
}) {
  // Dawn first, as the page itself is. Once the settings have loaded, the look is the learner's stored choice or, with
  // none, the system's, and it keeps following the system while no choice is stored.
  const [choice, setChoice] = useState<ThemeName | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [system, setSystem] = useState<ThemeName>(systemLook);
  const chosen = useRef(false);

  const firstRead = useRef(reread);
  useEffect(() => {
    if (reread === firstRead.current) applyTheme('dawn');
    // Settings replaced underneath: what is stored now is the choice (or its absence), whatever was chosen before.
    else chosen.current = false;
    let live = true;
    store
      .getSettings()
      .then((s) => {
        // A late load must not overwrite a choice the learner has already made.
        if (!live) return;
        if (!chosen.current) setChoice(s.theme);
        setLoaded(true);
      })
      .catch((e: unknown) => console.warn('Could not read saved settings; staying in dawn.', e));
    return () => {
      live = false;
    };
  }, [store, reread]);

  // Listening stops once a choice is stored: a choice is not moved by the system.
  const hasChoice = choice !== null;
  useEffect(() => (hasChoice ? undefined : followSystem(setSystem)), [hasChoice]);

  const theme: ThemeName = choice ?? (loaded ? lookInEffect(null, system) : 'dawn');
  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // The two steps of Change provider, and where focus goes after one: never left resting on nothing.
  const [confirming, setConfirming] = useState(false);
  const [focusTo, setFocusTo] = useState<'stay' | 'change' | null>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  const stayRef = useRef<HTMLButtonElement>(null);
  /** The sentence of the second step, which both of its controls are described by (R4). */
  const confirmLineId = useId();
  const asking = confirming && confirmChange !== undefined && onChangeProvider !== undefined;
  // The question closes when it no longer applies (the draft began saving): focus, if it was on the question, goes back
  // to the control.
  useLayoutEffect(() => {
    if (!confirming || asking) return;
    setConfirming(false);
    const at = document.activeElement;
    if (changeRef.current && (!at || at === document.body || !at.isConnected)) changeRef.current.focus({ preventScroll: true });
  }, [confirming, asking]);
  useLayoutEffect(() => {
    if (!focusTo) return;
    (focusTo === 'stay' ? stayRef.current : changeRef.current)?.focus({ preventScroll: true });
    setFocusTo(null);
  }, [focusTo]);
  const pressChange = () => {
    if (confirmChange === undefined) return onChangeProvider?.();
    setConfirming(true);
    setFocusTo('stay');
  };
  const leave = () => {
    setConfirming(false);
    onChangeProvider?.();
  };
  const stay = () => {
    setConfirming(false);
    setFocusTo('change');
  };
  const onConfirmKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      stay();
    }
  };

  const next: ThemeName = theme === 'dawn' ? 'lamplight' : 'dawn';
  const choose = (name: ThemeName) => {
    chosen.current = true;
    setChoice(name);
    store
      .saveSettings({ theme: name })
      .catch((e: unknown) => console.warn('Could not save the theme; it will not persist.', e));
  };

  return (
    <div className="min-h-screen" style={{ background: 'var(--sheet)', color: 'var(--ink)' }}>
      <header
        className="px-4 py-3"
        style={{ background: 'var(--margin)', borderBottom: '1px solid var(--line)', fontFamily: 'var(--font-ui)' }}
      >
       {/* The controls wrap under the title on a narrow screen, so the header never runs off the side. */}
       <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-lg font-semibold">Technology Transactions Trainer</h1>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {onChangeProvider && !asking && (
            <button
              ref={changeRef}
              type="button"
              onClick={pressChange}
              className={`rounded px-3 py-1 ${FOCUS}`}
              style={{ border: '1px solid var(--line)', color: 'var(--accent)' }}
            >
              Change provider
            </button>
          )}
          <button
            type="button"
            onClick={() => choose(next)}
            className="rounded px-3 py-1"
            style={{ border: '1px solid var(--line)', color: 'var(--accent)' }}
          >
            {next === 'lamplight' ? 'Switch to Lamplight' : 'Switch to River at dawn'}
          </button>
          {onSettings && (
            <button
              type="button"
              onClick={onSettings}
              disabled={settingsDisabled}
              className={`rounded px-3 py-1 disabled:opacity-50 ${FOCUS}`}
              style={{ border: '1px solid var(--line)', color: 'var(--accent)' }}
            >
              Settings
            </button>
          )}
          {onHelp && (
            <button
              type="button"
              aria-label="Help"
              onClick={onHelp}
              className="rounded px-3 py-1"
              style={{ border: '1px solid var(--line)', color: 'var(--accent)' }}
            >
              ?
            </button>
          )}
        </div>
       </div>
        {asking && (
          <div className="mt-2 flex flex-col items-end gap-2 text-sm" onKeyDown={onConfirmKey}>
            <p id={confirmLineId}>{confirmChange}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={leave}
                aria-describedby={confirmLineId}
                className={`rounded px-3 py-1 font-semibold ${FOCUS}`}
                style={{ border: '1px solid var(--line)', color: 'var(--accent)' }}
              >
                Change provider
              </button>
              <button
                ref={stayRef}
                type="button"
                onClick={stay}
                aria-describedby={confirmLineId}
                className={`rounded px-3 py-1 ${FOCUS}`}
                style={{ border: '1px solid var(--line)', color: 'var(--accent)' }}
              >
                Stay here
              </button>
            </div>
          </div>
        )}
      </header>
      <main>
        <ThemeNow.Provider value={theme}>
          <ThemeChoice.Provider value={choose}>{children}</ThemeChoice.Provider>
        </ThemeNow.Provider>
      </main>
    </div>
  );
}
