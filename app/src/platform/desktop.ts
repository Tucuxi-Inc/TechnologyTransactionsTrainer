// The one place the app asks whether it runs in the Mac app (desktop/, Tauri) and reaches the Mac's own services. In a browser
// nothing here talks to Tauri; in the Mac app the page reaches the Mac only through the app's own commands (desktop/src-tauri/src/
// main.rs), which use the opener and dialog plugins on the page's behalf. The page itself is given no plugin permission at all
// (desktop/src-tauri/capabilities/default.json) and no network (the policy in tauri.conf.json).
// The provider calls go the same way (M4 Task 2): `nativeFetch` hands each request to the app's native_fetch command, which reaches
// only the provider hosts and adds the key from the Keychain. The key's own calls (keySet, keyPresent, keyDelete) put it there,
// ask whether it is there, and remove it; none gives it back.

/** The releases page: the Mac app's only way to learn of a new version, opened only when the learner presses its link. */
export const RELEASES_URL = 'https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer/releases';

/**
 * The only addresses `openOutside` hands to the browser: the releases page and the Public Reasoning Mapper (the explainer's
 * link, MAPPER_URL in ui/explain/Story.tsx, which a test holds equal to this). desktop/src-tauri/src/allow.rs refuses
 * every other on the Mac's side as well.
 */
export const OUTSIDE_URLS: readonly string[] = [RELEASES_URL, 'https://github.com/Tucuxi-Inc/PublicReasoningMapper'];

/** True inside the Mac app's window (Tauri puts its internals on the window before the page's scripts run). */
export const isDesktop = (): boolean => typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** The app's own commands, loaded only in the Mac app. */
async function invoke<T>(command: string, args: Record<string, unknown>): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(command, args);
}

/**
 * Open `url` in the learner's browser. Only the addresses in OUTSIDE_URLS: any other is refused (the promise rejects and nothing
 * is opened). On the Mac through the app's `open_outside` command (the opener plugin); on the web with window.open.
 */
export async function openOutside(url: string): Promise<void> {
  if (!OUTSIDE_URLS.includes(url)) throw new Error('openOutside: that address is not one the app opens');
  if (isDesktop()) {
    await invoke<void>('open_outside', { url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** The providers whose key the Mac app keeps in the Keychain. */
export type KeyedProvider = 'anthropic';

/**
 * What the page's Anthropic SDK is given as its key in the Mac app. It is not a key: the native side drops the x-api-key the page
 * sends and sets the learner's own from the Keychain.
 */
export const NATIVE_KEY_PLACEHOLDER = 'kept-in-the-keychain';

/**
 * Setup: hand the typed key to the native side, which holds it in memory for setup's calls (`setupFetch`). The Keychain is not
 * touched and the saved key stays. Mac only.
 */
export async function keyPendingSet(provider: KeyedProvider, key: string): Promise<void> {
  if (!isDesktop()) throw new Error('keyPendingSet: only in the Mac app');
  await invoke<void>('key_pending_set', { provider, key });
}

/** Setup: drop the pending key. The saved key stays. Mac only. */
export async function keyPendingClear(provider: KeyedProvider): Promise<void> {
  if (!isDesktop()) throw new Error('keyPendingClear: only in the Mac app');
  await invoke<void>('key_pending_clear', { provider });
}

/** Setup, after a check that passed: the pending key becomes the saved one, in the Keychain. Rejects when it refuses. Mac only. */
export async function keyCommit(provider: KeyedProvider): Promise<void> {
  if (!isDesktop()) throw new Error('keyCommit: only in the Mac app');
  await invoke<void>('key_commit', { provider });
}

/** Whether the Keychain has a key for `provider`. Rejects when the Keychain refuses (denied or locked). Mac only. */
export async function keyPresent(provider: KeyedProvider): Promise<boolean> {
  if (!isDesktop()) throw new Error('keyPresent: only in the Mac app');
  return invoke<boolean>('key_present', { provider });
}

/** Remove the key from the Keychain; none there is not an error. Mac only. */
export async function keyDelete(provider: KeyedProvider): Promise<void> {
  if (!isDesktop()) throw new Error('keyDelete: only in the Mac app');
  await invoke<void>('key_delete', { provider });
}

/** The frames native_fetch sends on its channel: DATA + bytes, END, or FAILED (the connection broke). */
const DATA = 0;
const END = 1;

/** Null-body statuses: a Response with one of these cannot carry a body. */
const NO_BODY = new Set([101, 103, 204, 205, 304]);

function abortError(): DOMException {
  return new DOMException('The request was cancelled.', 'AbortError');
}

/** A request id the native side has not seen from this page or an earlier load of it. */
function requestId(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0];
}

/** A native_fetch error the page tells apart: the Keychain has no key, or would not give it. Its message is the native sentence. */
export class KeychainError extends TypeError {
  readonly why: 'missing' | 'refused';
  constructor(why: 'missing' | 'refused', message: string) {
    super(message);
    this.why = why;
    this.name = 'KeychainError';
  }
}

function nativeError(e: unknown): TypeError {
  const said = typeof e === 'string' ? e : 'the request failed';
  if (said.startsWith('keychain-missing')) return new KeychainError('missing', `nativeFetch: ${said}`);
  if (said.startsWith('keychain-refused')) return new KeychainError('refused', `nativeFetch: ${said}`);
  return new TypeError(`nativeFetch: ${said}`);
}

/**
 * A `fetch` for the provider SDKs in the Mac app: the request is made by the app's native_fetch command, and its reply comes back
 * as a Response whose body streams as the native side receives it. Aborting the request's signal, or cancelling its body, ends the
 * request on the native side (native_cancel). Outside the Mac app it rejects: it never falls back to the page's own fetch.
 */
export function nativeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return send(input, init, false);
}

/** `nativeFetch` for setup's calls: the native side sends the pending key (keyPendingSet), not the Keychain's. */
export function setupFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return send(input, init, true);
}

async function send(input: RequestInfo | URL, init: RequestInit | undefined, pendingKey: boolean): Promise<Response> {
  if (!isDesktop()) throw new TypeError('nativeFetch: only in the Mac app');
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  if (signal?.aborted) throw abortError();
  const id = requestId();

  // The abort is watched from here, before anything is awaited: an abort event fires once, and one that lands while the body is
  // read or the IPC module loads must still stop the request. Until native_fetch is sent there is nothing to cancel natively.
  let sent = false;
  let finished = false;
  let control: ReadableStreamDefaultController<Uint8Array> | null = null;
  let rejectHead: ((e: unknown) => void) | null = null;
  let ipc: typeof import('@tauri-apps/api/core').invoke | null = null;
  const cancel = () => {
    if (finished) return;
    finished = true;
    if (sent && ipc) void ipc('native_cancel', { id }).catch(() => {});
  };
  const onAbort = () => {
    cancel();
    try {
      control?.error(abortError());
    } catch {
      // Already closed.
    }
    rejectHead?.(abortError());
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    const headers = [...new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).entries()];
    const rawBody = init?.body ?? (input instanceof Request && input.body ? await input.text() : null);
    const body = rawBody === null || rawBody === undefined ? null : typeof rawBody === 'string' ? rawBody : await new Response(rawBody).text();
    const core = await import('@tauri-apps/api/core');
    ipc = core.invoke;

    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        control = c;
      },
      cancel,
    });
    const onChunk = new core.Channel<number[] | ArrayBuffer>((message) => {
      if (finished || !control) return;
      const frame = new Uint8Array(message);
      if (frame[0] === DATA) {
        control.enqueue(frame.slice(1));
        return;
      }
      finished = true;
      if (frame[0] === END) control.close();
      else control.error(new TypeError('nativeFetch: the connection broke before the reply ended'));
    });

    const head = await new Promise<{ status: number; headers: [string, string][] }>((resolve, reject) => {
      rejectHead = reject;
      // Checked again just before sending: nothing goes to the Mac for a request already stopped.
      if (signal?.aborted || finished) return reject(abortError());
      sent = true;
      core
        .invoke<{ status: number; headers: [string, string][] }>('native_fetch', { req: { id, url, method, headers, body, pendingKey }, onChunk })
        .then(resolve, (e: unknown) => reject(nativeError(e)));
    });
    return new Response(NO_BODY.has(head.status) ? null : stream, { status: head.status, headers: head.headers });
  } catch (e) {
    finished = true;
    signal?.removeEventListener('abort', onAbort);
    throw signal?.aborted ? abortError() : e;
  }
}

/**
 * Offer `text` to the learner as a file named `name`. On the Mac a native Save As through the app's `save_file` command (the
 * dialog plugin), because the Mac app's window ignores a download link: resolves false when the learner dismissed it. On the web
 * a download link, pressed and removed: resolves true.
 */
export async function saveFile(name: string, text: string): Promise<boolean> {
  if (isDesktop()) return invoke<boolean>('save_file', { name, text });
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

/** The kinds of document `saveDocument` offers, and each one's type on the web. The Mac's filters are its own (main.rs). */
const DOCUMENT_TYPES: Record<'md' | 'docx', string> = {
  md: 'text/markdown',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

/**
 * Offer `bytes` (the issues list, draft triage) to the learner as a file named `name` of `kind`. On the Mac a native Save As
 * through the app's `save_document` command, which picks the filter from the kind: resolves false when the learner dismissed it.
 * On the web a download link, pressed and removed: resolves true. Any other kind rejects, and nothing is sent or offered.
 */
export async function saveDocument(name: string, kind: 'md' | 'docx', bytes: Uint8Array): Promise<boolean> {
  if (!Object.hasOwn(DOCUMENT_TYPES, kind)) throw new Error('saveDocument: not a kind of document the app saves');
  if (isDesktop()) return invoke<boolean>('save_document', { name, kind, bytes: Array.from(bytes) });
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: DOCUMENT_TYPES[kind] }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}
