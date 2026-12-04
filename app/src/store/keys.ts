// API keys. On the web they live in memory only and are never written to any storage. In the Mac app the page holds no key at all:
// setup hands the typed key to the native side, which holds it in memory while setup checks it (holdPendingKey), and only a check
// that passed moves it into the Keychain (keepKey). The native side adds the key to each provider call (platform/desktop.ts).
// On the web only, a learner may choose Remember on this device (M4 Task 4b): the key is then also stored in this browser, sealed
// under a passphrase they choose (vault.ts), and never in the clear. The Mac never offers it and never reads or writes it.
import { isDesktop, keyCommit, keyDelete, keyPendingClear, keyPendingSet, keyPresent } from '@/platform/desktop';
import { openKey, sealKey, type SealedKey } from './vault';

type KeyedProvider = 'anthropic';

const keys = new Map<KeyedProvider, string>();

/** The one localStorage item that holds the sealed key (web only). Nothing else of the key is ever written to storage. */
export const SEALED_KEY_ITEM = 'ttt-sealed-key';
/** The shortest passphrase Remember on this device takes (M125). */
export const PASSPHRASE_MIN = 8;
/**
 * Whether the stored sealed key is known to hold the key in memory: true once this tab has sealed or opened it, false again as soon
 * as the key in memory changes. No second copy of the key is kept for this.
 */
let storedMatches = false;

/** Characters, not UTF-16 units: an accented letter or an emoji counts once. */
export const passphraseLength = (p: string): number => [...p.normalize('NFC')].length;

/** The web's in-memory key. In the Mac app it refuses: the page never holds a key there. */
export function setKey(provider: KeyedProvider, key: string): void {
  if (isDesktop()) throw new Error('setKey: in the Mac app the key is kept in the Keychain, not by the page');
  if (keys.get(provider) !== key) storedMatches = false;
  keys.set(provider, key);
}

/** The web's in-memory key, or null. Always null in the Mac app. */
export function getKey(provider: KeyedProvider): string | null {
  return keys.get(provider) ?? null;
}

/**
 * Mac only: the pending key's calls (hold, drop, commit), one after another in the order they were made. Each is sent only once the
 * one before it has landed, so a slow hold of an earlier key can never land after a later hold, a drop or a commit, and whoever
 * awaits a call knows every call made before it has landed too. A call that fails does not stop the ones after it.
 */
let pendingCalls: Promise<unknown> = Promise.resolve();
function inOrder<T>(call: () => Promise<T>): Promise<T> {
  const p = pendingCalls.then(call);
  pendingCalls = p.catch(() => {});
  return p;
}

/**
 * Setup, Mac only: hand the typed key to the native side for setup's calls. The Keychain and the saved key are not touched. On the
 * web it does nothing: there setup's calls are given the typed key directly.
 */
export async function holdPendingKey(provider: KeyedProvider, key: string): Promise<void> {
  if (isDesktop()) await inOrder(() => keyPendingSet(provider, key));
}

/** Setup, Mac only: drop the pending key (leaving setup, another provider, a failed check). The saved key stays. Never rejects. */
export async function dropPendingKey(provider: KeyedProvider): Promise<void> {
  if (isDesktop()) await inOrder(() => keyPendingClear(provider)).catch(() => {});
}

/**
 * Keep the key of a check that passed: in memory on the web; in the Mac app the pending key (the one just checked, held natively)
 * becomes the saved one in the Keychain, and `key` is not sent again. In the Mac app it rejects when the Keychain refuses, and then
 * nothing is changed: the saved key stays, and the key is kept nowhere else.
 */
export async function keepKey(provider: KeyedProvider, key: string): Promise<void> {
  if (isDesktop()) return inOrder(() => keyCommit(provider));
  setKey(provider, key);
  // A stored key this tab cannot vouch for is not left to be opened later in place of the key just kept.
  if (hasStoredKey() && !storedMatches) forgetStoredKey();
}

/** Web only: whether this browser holds a sealed key. Always false in the Mac app, and false when storage cannot be read. */
export function hasStoredKey(): boolean {
  if (isDesktop()) return false;
  try {
    return localStorage.getItem(SEALED_KEY_ITEM) !== null;
  } catch {
    return false;
  }
}

/**
 * Web only, Remember on this device: store the key now in memory, sealed under `passphrase`, in place of any stored before. Rejects
 * when there is no key in memory, the passphrase is shorter than PASSPHRASE_MIN characters, or storage refuses; then nothing new is
 * sealed or stored. Refused in the Mac app. (Settings also asks for the passphrase twice; that check is the screen's.)
 */
export async function rememberKey(provider: KeyedProvider, passphrase: string): Promise<void> {
  if (isDesktop()) throw new Error('rememberKey: in the Mac app the key is kept in the Keychain');
  const key = getKey(provider);
  if (!key) throw new Error('rememberKey: no key in memory to remember');
  if (passphraseLength(passphrase) < PASSPHRASE_MIN) throw new Error(`rememberKey: a passphrase of at least ${PASSPHRASE_MIN} characters is needed`);
  const sealed = await sealKey(key, passphrase);
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(sealed));
  // Matches only if the key in memory did not change while it was sealed.
  storedMatches = getKey(provider) === key;
}

/**
 * Web only: open the stored key with `passphrase` and hold it in memory for this tab. One attempt per call, never repeated: false
 * when the passphrase does not open it, or when nothing is stored, and then memory and the stored key are as they were. Refused in
 * the Mac app.
 */
export async function openStoredKey(provider: KeyedProvider, passphrase: string): Promise<boolean> {
  if (isDesktop()) throw new Error('openStoredKey: in the Mac app the key is kept in the Keychain');
  let sealed: SealedKey;
  try {
    const raw = localStorage.getItem(SEALED_KEY_ITEM);
    if (raw === null) return false;
    sealed = JSON.parse(raw) as SealedKey;
  } catch {
    return false;
  }
  const key = await openKey(sealed, passphrase);
  if (key === null) return false;
  keys.set(provider, key);
  storedMatches = true;
  return true;
}

/**
 * Web only: remove the stored key from this browser. The key in memory stays for this tab. Throws when storage refuses (or cannot
 * be reached), so a caller never says it is gone when it may not be. Nothing to do in the Mac app.
 */
export function forgetStoredKey(): void {
  if (isDesktop()) return;
  storedMatches = false;
  localStorage.removeItem(SEALED_KEY_ITEM);
}

/**
 * Whether a key is ready for `provider`: 'ready', 'missing', or (Mac only) 'unreadable' when the Keychain refused (denied or
 * locked). Either of the last two means asking for the key again.
 */
export async function keyState(provider: KeyedProvider): Promise<'ready' | 'missing' | 'unreadable'> {
  if (!isDesktop()) return getKey(provider) ? 'ready' : 'missing';
  try {
    return (await keyPresent(provider)) ? 'ready' : 'missing';
  } catch {
    return 'unreadable';
  }
}

/**
 * Forget every key: on the web the memory and the stored sealed key (rejecting if storage refuses the removal); in the Mac app the
 * memory and the Keychain's item, which it resolves once removed.
 */
export function forgetKeys(): Promise<void> {
  keys.clear();
  if (isDesktop()) return keyDelete('anthropic');
  try {
    forgetStoredKey();
  } catch (e) {
    return Promise.reject(e);
  }
  return Promise.resolve();
}
