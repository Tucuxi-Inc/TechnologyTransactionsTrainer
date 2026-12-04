import { isDesktop } from '@/platform/desktop';
import { getKey, setKey } from './keys';

/** Set by vite.config.ts: the developer's key under `npm run dev`, and '' in every build and test. */
declare const __TTT_DEV_ANTHROPIC_KEY__: string;

/** The developer's key this run was compiled with: '' in every build and every test run. */
export function compiledDevKey(): string {
  return __TTT_DEV_ANTHROPIC_KEY__;
}

/**
 * For development only. Puts the key from the developer's `.env.local` in memory at start-up, so
 * a reload does not ask for it again. It is held exactly as a typed key is: in memory, never in
 * browser storage. Returns whether it seeded one. A key already in memory is left alone.
 */
export function seedDevKey(key: string = __TTT_DEV_ANTHROPIC_KEY__): boolean {
  // Never in the Mac app (`tauri dev`): the page holds no key there, and a developer's key is not moved into the Keychain.
  if (isDesktop()) return false;
  if (!key || getKey('anthropic')) return false;
  setKey('anthropic', key);
  return true;
}
