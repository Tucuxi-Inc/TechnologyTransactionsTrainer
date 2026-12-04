import './zod-config';
import '@testing-library/jest-dom/vitest';
import { beforeEach } from 'vitest';
import { forgetReflectTyped } from '@/ui/session/reflectTyped';

// Reflect's held reply is module state that lives through a run: each test starts with none held.
beforeEach(() => forgetReflectTyped());

// No test may reach a real provider. A `fetch` to one rejects, naming the host; any other `fetch` behaves as it did.
// It is installed on the global itself, so a test's own `vi.stubGlobal('fetch', …)` replaces it and
// `vi.unstubAllGlobals()` puts this guard back, not the real `fetch`.
const PROVIDER_HOSTS = new Set(['localhost:11434', '127.0.0.1:11434', 'api.anthropic.com']);
const realFetch = globalThis.fetch;
const hostOf = (input: RequestInfo | URL): string | null => {
  try {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(url).host;
  } catch {
    return null;
  }
};
if (typeof realFetch === 'function') {
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const host = hostOf(input);
    if (host !== null && PROVIDER_HOSTS.has(host)) {
      return Promise.reject(new Error(`A test tried to reach a real provider (${host}). Inject the scripted provider instead.`));
    }
    return realFetch(input, init);
  }) as typeof fetch;
}
