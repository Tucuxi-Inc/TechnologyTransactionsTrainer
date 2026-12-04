import type { ThemeName } from '@/store/db';

export function applyTheme(name: ThemeName): void {
  document.documentElement.setAttribute('data-theme', name);
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/** The system's own setting: dark gives Lamplight, anything else (or no way to ask) gives Dawn. */
export function systemLook(): ThemeName {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'dawn';
  return window.matchMedia(DARK_QUERY).matches ? 'lamplight' : 'dawn';
}

/**
 * The look in effect: the learner's stored choice when there is one, otherwise the system's. The one place this is
 * decided; the shell and the darker-look offer both ask it.
 */
export function lookInEffect(choice: ThemeName | null, system: ThemeName = systemLook()): ThemeName {
  return choice ?? system;
}

/**
 * Calls `onChange` with the system's look whenever it changes; returns what stops the listening. A browser whose media
 * query list has only the older `addListener` is listened to through that; one with neither, or with no `matchMedia`,
 * is followed by nothing, and the app still opens.
 */
export function followSystem(onChange: (look: ThemeName) => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const query = window.matchMedia(DARK_QUERY);
  const listener = () => onChange(systemLook());
  if (typeof query.addEventListener === 'function') {
    query.addEventListener('change', listener);
    return () => query.removeEventListener('change', listener);
  }
  if (typeof query.addListener === 'function') {
    query.addListener(listener);
    return () => query.removeListener?.(listener);
  }
  return () => {};
}
