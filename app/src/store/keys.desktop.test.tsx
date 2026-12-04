// The key in the Mac app (M4 Task 2): setup hands the typed key to the native side, which holds it in memory while it is checked
// (key_pending_set); only a check that passed puts it in the Keychain (key_commit). The page never holds it. The web's in-memory key
// is keys.test.ts's, unchanged. The Mac's side is Tauri's IPC, mocked as the native side behaves (native_fetch.rs, keychain.rs): a
// map stands for the Keychain, another for the pending keys, and native_fetch answers from fixtures with whichever key the request
// asks for. No provider is called.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import App from '@/App';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { NATIVE_KEY_PLACEHOLDER } from '@/platform/desktop';
import { OLLAMA_START, ollamaHelp, type SetupDeps } from '@/provider/current';
import type { CallResult, ModelInfo } from '@/provider/types';
import { testContent } from '@/test-content';
import { KEY_MAC_LINE, KEY_MAC_MISSING, KEY_MAC_READ_FAILED, KEY_MAC_SAVE_FAILED, KEY_MAC_SETUP_LINE } from '@/ui/copy-batch-9';
import { ProviderSetup } from '@/ui/firstrun/ProviderSetup';
import { openStore, type Store } from './db';
import { dropPendingKey, forgetKeys, getKey, hasStoredKey, holdPendingKey, keepKey, openStoredKey, rememberKey, SEALED_KEY_ITEM, setKey } from './keys';
import { sealKey } from './vault';

const SECRET = 'sk-ant-api03-SECRET-0123456789';
const SAVED = 'sk-ant-api03-the-saved-key';
/** A key whose check fails: the fixture lists models for it, and answers 401 to the check's message. */
const WRONG = 'sk-ant-api03-a-wrong-key';
/** A key the native side refuses to hold (key_pending_set rejects). */
const NOT_HELD = 'sk-ant-api03-not-held';
const MODEL = 'claude-x';
const KEY_AGAIN = 'Enter your Anthropic key again to continue. It is kept in memory only.';
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true } as const;

type Req = { id: number; url: string; method: string; headers: [string, string][]; body: string | null; pendingKey?: boolean };
let store: Store;
/** The Keychain: provider to key. */
let keychain: Map<string, string>;
/** The native side's pending keys (memory). */
let pending: Map<string, string>;
/** The Keychain refuses (denied or locked) every read and write while this is set. Pending keys are memory, and never refused. */
let keychainRefuses: boolean;
/** key_delete alone refuses while this is set. */
let deleteRefuses: boolean;
/** How long key_pending_set takes to land, by key (0: at once). */
let pendingSetDelay: (key: string) => number;
let calls: Array<{ cmd: string; args: Record<string, unknown> }>;
/** native_fetch requests, with the key the native side sent (for the test to read; the page never sees it). */
let sent: Array<Req & { key?: string }>;

const REFUSED = 'keychain-refused: the Keychain did not give access to the key';
const MISSING = 'keychain-missing: no key is saved for this provider';
const bytes = (o: unknown) => [...new TextEncoder().encode(JSON.stringify(o))];
function answer(r: Req, key: string | undefined): { status: number; body: unknown } {
  if (r.url === 'https://api.anthropic.com/v1/messages' && key === WRONG) return { status: 401, body: { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } } };
  if (r.url === `https://api.anthropic.com/v1/models/${MODEL}`) return { status: 200, body: { type: 'model', id: MODEL, display_name: 'Claude X', created_at: '2026-01-01T00:00:00Z' } };
  if (r.url.startsWith('https://api.anthropic.com/v1/models')) {
    return { status: 200, body: { data: [{ type: 'model', id: MODEL, display_name: 'Claude X', created_at: '2026-01-01T00:00:00Z' }], has_more: false, first_id: MODEL, last_id: MODEL } };
  }
  if (r.url === 'https://api.anthropic.com/v1/messages') {
    return { status: 200, body: { id: 'm', type: 'message', role: 'assistant', model: MODEL, stop_reason: 'end_turn', stop_sequence: null, content: [{ type: 'text', text: '{"ready":true}' }], usage: { input_tokens: 1, output_tokens: 1 } } };
  }
  if (r.url === 'http://localhost:11434/api/tags' && ollamaUp) return { status: 200, body: { models: [{ name: 'gemma:2b' }] } };
  if (r.url === 'http://localhost:11434/api/chat' && ollamaUp) return { status: 200, body: { message: { content: '{"ready":true}' }, done: true, done_reason: 'stop' } };
  throw new Error(`no fixture for ${r.url}`);
}
let ollamaUp: boolean;

function onMac() {
  mockIPC((cmd, raw) => {
    const args = raw as Record<string, unknown>;
    calls.push({ cmd, args });
    const provider = args.provider as string;
    switch (cmd) {
      case 'key_pending_set': {
        if (args.key === NOT_HELD) throw REFUSED;
        // The native side lands the key when the call reaches it; a slow one (pendingSetDelay) lands later.
        const ms = pendingSetDelay(args.key as string);
        if (ms === 0) return void pending.set(provider, args.key as string);
        return new Promise<null>((res) =>
          setTimeout(() => {
            pending.set(provider, args.key as string);
            res(null);
          }, ms),
        );
      }
      case 'key_pending_clear':
        return void pending.delete(provider);
      case 'key_commit': {
        const k = pending.get(provider);
        if (k === undefined) throw MISSING;
        if (keychainRefuses) throw REFUSED;
        keychain.set(provider, k);
        pending.delete(provider);
        return null;
      }
      case 'key_present':
        if (keychainRefuses) throw REFUSED;
        return keychain.has(provider);
      case 'key_delete':
        if (keychainRefuses || deleteRefuses) throw REFUSED;
        return void keychain.delete(provider);
      case 'native_cancel':
        return null;
      case 'native_fetch': {
        const req = args.req as Req;
        let key: string | undefined;
        if (req.url.startsWith('https://api.anthropic.com/')) {
          if (req.pendingKey) key = pending.get('anthropic');
          else if (keychainRefuses) throw REFUSED;
          else key = keychain.get('anthropic');
          if (key === undefined) throw MISSING;
        }
        sent.push({ ...req, key });
        const a = answer(req, key);
        const ch = args.onChunk as { id: number };
        const internals = (window as unknown as { __TAURI_INTERNALS__: { runCallback(id: number, d: unknown): void } }).__TAURI_INTERNALS__;
        setTimeout(() => internals.runCallback(ch.id, { message: [0, ...bytes(a.body)], index: 0 }), 1);
        setTimeout(() => internals.runCallback(ch.id, { message: [1], index: 1 }), 2);
        return { status: a.status, headers: [['content-type', 'application/json']] };
      }
    }
    throw new Error(`unexpected command ${cmd}`);
  });
}

/** Everywhere the page could keep something: memory (keys.ts), both browser storages, IndexedDB (the export), and cookies. */
async function everywhere(): Promise<string> {
  const exported = JSON.stringify(await store.exportAll());
  return JSON.stringify({ memory: getKey('anthropic'), local: { ...localStorage }, session: { ...sessionStorage }, exported, cookie: document.cookie });
}

const fakeDeps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [{ id: MODEL, name: 'Claude X' }] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

async function typeLoadAndChoose(user: ReturnType<typeof userEvent.setup>, key: string) {
  await user.type(screen.getByLabelText('Anthropic API key'), key);
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  await user.click(await screen.findByRole('radio', { name: /Claude X/ }));
}

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  // The page has no network on the Mac: its own fetch is never used.
  vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('the page called fetch'); }));
  store = await openStore();
  keychain = new Map();
  pending = new Map();
  keychainRefuses = false;
  deleteRefuses = false;
  pendingSetDelay = () => 0;
  ollamaUp = false;
  calls = [];
  sent = [];
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(async () => {
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
  await forgetKeys();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('on the Mac the key is never held by the page: keys.ts has no copy and every store is empty after saving it', async () => {
  onMac();
  const done = vi.fn();
  const user = userEvent.setup();
  // The real setup calls, on the Mac.
  render(<ProviderSetup store={store} onDone={done} />);
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  // M123 under the key field; not the web's memory line, and not Settings' M101.
  expect(screen.getByText(KEY_MAC_SETUP_LINE)).toBeInTheDocument();
  expect(screen.queryByText(KEY_MAC_LINE)).toBeNull();
  expect(screen.queryByText('Kept in memory only; gone when you close this tab.')).toBeNull();
  await typeLoadAndChoose(user, SECRET);
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(done).toHaveBeenCalled());

  // The key is in the Keychain, and was sent natively, but in no request the page made.
  expect(keychain.get('anthropic')).toBe(SECRET);
  expect(sent.length).toBeGreaterThanOrEqual(2);
  for (const r of sent) {
    expect(r.key).toBe(SECRET);
    const { key: _native, ...asThePageSentIt } = r;
    expect(JSON.stringify(asThePageSentIt)).not.toContain(SECRET);
    // The only credential the page sends is the placeholder (the SDK's `Authorization: Bearer`), which the native side replaces.
    const creds = r.headers.filter(([k]) => ['x-api-key', 'authorization'].includes(k.toLowerCase())).map(([, v]) => v.replace(/^Bearer /, ''));
    expect(creds).toEqual([NATIVE_KEY_PLACEHOLDER]);
  }
  // And it is nowhere the page keeps anything.
  expect(await store.getSettings()).toMatchObject({ provider: 'anthropic', model: MODEL });
  expect(getKey('anthropic')).toBeNull();
  expect(await everywhere()).not.toContain(SECRET);

  // keys.ts on the Mac: keeping a key commits the pending one and does not send the key again; setKey (the web's) is refused.
  pending.set('anthropic', 'sk-ant-pending');
  calls = [];
  await keepKey('anthropic', 'sk-ant-not-sent');
  expect(keychain.get('anthropic')).toBe('sk-ant-pending');
  expect(JSON.stringify(calls)).not.toContain('sk-ant-not-sent');
  expect(() => setKey('anthropic', 'sk-ant-third')).toThrow();
  expect(getKey('anthropic')).toBeNull();

  // Erasing everything forgets the key: the Keychain item is deleted.
  await store.eraseAll();
  expect(keychain.has('anthropic')).toBe(false);
  expect(calls.some((c) => c.cmd === 'key_delete' && c.args.provider === 'anthropic')).toBe(true);
});

test('the pending key is never written to the Keychain until Test and save succeeds', async () => {
  onMac();
  const done = vi.fn();
  const user = userEvent.setup();
  render(<ProviderSetup store={store} onDone={done} />);
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await typeLoadAndChoose(user, SECRET);
  // Loaded with it, natively, as setup's pending key: the Keychain has nothing yet.
  expect(sent.every((r) => r.pendingKey === true && r.key === SECRET)).toBe(true);
  expect(pending.get('anthropic')).toBe(SECRET);
  expect(keychain.size).toBe(0);
  expect(calls.some((c) => c.cmd === 'key_commit')).toBe(false);

  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(done).toHaveBeenCalled());
  // The check went with the pending key, and only after it passed was the key committed, once.
  const check = calls.findIndex((c) => c.cmd === 'native_fetch' && (c.args.req as Req).url.endsWith('/v1/messages'));
  const commit = calls.findIndex((c) => c.cmd === 'key_commit');
  expect(check).toBeGreaterThanOrEqual(0);
  expect(commit).toBeGreaterThan(check);
  expect(calls.filter((c) => c.cmd === 'key_commit')).toHaveLength(1);
  expect(keychain.get('anthropic')).toBe(SECRET);
  expect(pending.size).toBe(0);
});

test('pending-key calls land in the order they were made: a slow hold of an earlier key never lands after a later one', async () => {
  onMac();
  // The first key typed is slow to reach the native side; the learner has already changed it and pressed Test and save.
  pendingSetDelay = (k) => (k === WRONG ? 40 : 0);
  const earlier = holdPendingKey('anthropic', WRONG);
  await holdPendingKey('anthropic', SECRET);
  // The check takes a while; whatever was on its way has landed by the time it is done and the key is committed.
  await earlier;
  // The key held, and the key saved, are the later one: the key the learner sees.
  expect(pending.get('anthropic')).toBe(SECRET);
  await keepKey('anthropic', SECRET);
  expect(keychain.get('anthropic')).toBe(SECRET);

  // A drop made after a slow hold (choosing Ollama while a key is on its way) leaves no pending key behind.
  pendingSetDelay = () => 40;
  const onItsWay = holdPendingKey('anthropic', WRONG);
  await dropPendingKey('anthropic');
  await onItsWay;
  expect(pending.has('anthropic')).toBe(false);

  // A hold the native side refuses does not stop the ones after it.
  pendingSetDelay = () => 0;
  const refusing = holdPendingKey('anthropic', NOT_HELD);
  await holdPendingKey('anthropic', SAVED);
  await expect(refusing).rejects.toBe(REFUSED);
  expect(pending.get('anthropic')).toBe(SAVED);
});

test('a failed check in Change provider leaves the saved key as it was', async () => {
  keychain.set('anthropic', SAVED);
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: MODEL });
  onMac();
  const cancel = vi.fn();
  const user = userEvent.setup();
  // Change provider opens setup with a way back.
  const view = render(<ProviderSetup store={store} onDone={vi.fn()} onCancel={cancel} />);
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await typeLoadAndChoose(user, WRONG);
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  // Anthropic rejects the key (the check's 401): setup says so, and nothing is saved.
  expect(await screen.findByText('That key was rejected by Anthropic. Check it and try again.')).toBeInTheDocument();
  expect(keychain.get('anthropic')).toBe(SAVED);
  expect(calls.some((c) => c.cmd === 'key_commit')).toBe(false);
  await waitFor(() => expect(pending.size).toBe(0));
  // Leaving setup keeps it so.
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  view.unmount();
  expect(cancel).toHaveBeenCalled();
  expect(keychain.get('anthropic')).toBe(SAVED);
  expect(pending.size).toBe(0);
  expect(await everywhere()).not.toContain(WRONG);
});

test('choosing Ollama after typing an Anthropic key saves no Anthropic key', async () => {
  ollamaUp = true;
  onMac();
  const done = vi.fn();
  const user = userEvent.setup();
  render(<ProviderSetup store={store} onDone={done} />);
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await typeLoadAndChoose(user, SECRET);
  expect(pending.get('anthropic')).toBe(SECRET);
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /gemma:2b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(done).toHaveBeenCalled());
  expect(await store.getSettings()).toMatchObject({ provider: 'ollama', model: 'gemma:2b' });
  expect(keychain.has('anthropic')).toBe(false);
  expect(pending.size).toBe(0);
  expect(calls.some((c) => c.cmd === 'key_commit')).toBe(false);
  expect(await everywhere()).not.toContain(SECRET);
});

test('a developer key is never used in the Mac app, so none can reach the Keychain', async () => {
  onMac();
  const user = userEvent.setup();
  render(<ProviderSetup store={store} onDone={vi.fn()} devKey="sk-ant-dev-from-env-local" />);
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  // Nothing typed: on the web the developer's key would stand in; on the Mac there is no key, so there is nothing to load.
  expect(screen.getByRole('button', { name: 'Load models' })).toBeDisabled();
  expect(screen.queryByText(/Development: using the key from \.env\.local/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  expect(JSON.stringify(calls)).not.toContain('sk-ant-dev-from-env-local');
});

test('on the Mac, Ollama not answering says to start it and nothing about OLLAMA_ORIGINS; the web says what it always did', async () => {
  // The native call to Ollama's tag list fails (Ollama is not running): native_fetch has no fixture for it and rejects.
  onMac();
  const user = userEvent.setup();
  const mac = render(<ProviderSetup store={store} onDone={vi.fn()} />);
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await waitFor(() => expect(calls.map((c) => (c.args.req as Req | undefined)?.url)).toContain('http://localhost:11434/api/tags'));
  await waitFor(() => expect(document.body.textContent).toContain(OLLAMA_START));
  expect(document.body.textContent).not.toContain('OLLAMA_ORIGINS');
  expect(document.body.textContent).not.toContain('this page');
  expect(screen.getByText(OLLAMA_START)).toBeInTheDocument();
  mac.unmount();

  // The web's sentence, character for character.
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  expect(ollamaHelp('http://example.test')).toBe(
    "Ollama isn't answering this page. Start Ollama on this computer. If this page isn't running on localhost, allow it by setting OLLAMA_ORIGINS=http://example.test and restarting Ollama.",
  );
});

test('a refused Keychain delete makes Erase all report failure, and every other store is still emptied', async () => {
  keychain.set('anthropic', SAVED);
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: MODEL });
  deleteRefuses = true;
  onMac();
  await expect(store.eraseAll()).rejects.toBeDefined();
  // The stores were emptied all the same; only the Keychain's item could not be removed, and Erase all said so.
  const after = await store.getSettings();
  expect(after.provider ?? null).toBeNull();
  expect(after.model ?? null).toBeNull();
  expect(after.termsAccepted ?? null).toBeNull();
  expect((await store.exportAll()).sessions).toEqual([]);
  expect(keychain.get('anthropic')).toBe(SAVED);
});

test('a store that cannot be emptied still has its Keychain item removed, and Erase all reports failure', async () => {
  keychain.set('anthropic', SAVED);
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: MODEL });
  onMac();
  // The browser's store refuses the erase (every new transaction throws).
  const proto = (globalThis as unknown as { IDBDatabase: { prototype: { transaction: unknown } } }).IDBDatabase.prototype;
  vi.spyOn(proto as { transaction: () => never }, 'transaction').mockImplementation(() => {
    throw new DOMException('The store would not be written.', 'UnknownError');
  });
  await expect(store.eraseAll()).rejects.toBeDefined();
  expect(calls.some((c) => c.cmd === 'key_delete')).toBe(true);
  expect(keychain.has('anthropic')).toBe(false);
});

test.each(['refused', 'missing'] as const)(
  'a refused or missing Keychain item asks for the key again and stores it nowhere else (%s)',
  async (why) => {
    await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: MODEL });
    if (why === 'refused') {
      keychain.set('anthropic', SECRET);
      keychainRefuses = true;
    }
    onMac();
    const user = userEvent.setup();
    render(<App store={store} catalog={catalogOf(testContent())} deps={fakeDeps()} />);

    // The app says what happened (M102: the Keychain would not give it; M122: there is none) and opens setup with the saved model,
    // the key field ready. It does not crash, and it does not say the web's "kept in memory".
    const said = why === 'refused' ? KEY_MAC_READ_FAILED : KEY_MAC_MISSING;
    const notSaid = why === 'refused' ? KEY_MAC_MISSING : KEY_MAC_READ_FAILED;
    expect(await screen.findByText(said)).toBeInTheDocument();
    expect(screen.queryByText(notSaid)).toBeNull();
    expect(screen.queryByText(KEY_AGAIN)).toBeNull();
    expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Anthropic API key')).toHaveFocus());
    expect(calls.some((c) => c.cmd === 'key_present')).toBe(true);
    expect(sent).toEqual([]);

    await typeLoadAndChoose(user, 'sk-ant-typed-again');
    await user.click(screen.getByRole('button', { name: 'Test and save' }));

    if (why === 'refused') {
      // The Keychain still says no to the commit: M121, setup stays, and the key is kept nowhere else instead.
      expect(await screen.findByText(KEY_MAC_SAVE_FAILED)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
      expect(keychain.get('anthropic')).toBe(SECRET);
      expect(getKey('anthropic')).toBeNull();
      const all = await everywhere();
      expect(all).not.toContain('sk-ant-typed-again');
      expect(all).not.toContain(SECRET);
      // Once the Keychain answers, Try again keeps it there.
      keychainRefuses = false;
      await user.click(screen.getByRole('button', { name: 'Try again' }));
    }
    await waitFor(() => expect(keychain.get('anthropic')).toBe('sk-ant-typed-again'));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Choose what powers the mentor' })).toBeNull());
    expect(getKey('anthropic')).toBeNull();
    expect(await everywhere()).not.toContain('sk-ant-typed-again');
  },
);

// The web's Remember on this device (M4 Task 4b) has no place on the Mac, where the key is in the Keychain: a sealed key in the
// webview's storage is not seen, and remembering or opening one is refused without a call to the native side.
test('on the Mac nothing is remembered in the browser: a stored sealed key is not seen, and remembering or opening one is refused', async () => {
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(await sealKey(SECRET, 'a passphrase')));
  onMac();
  expect(hasStoredKey()).toBe(false);
  await expect(rememberKey('anthropic', 'a passphrase')).rejects.toThrow();
  await expect(openStoredKey('anthropic', 'a passphrase')).rejects.toThrow();
  expect(getKey('anthropic')).toBeNull();
  expect(calls).toEqual([]);
  // Forgetting on the Mac is the Keychain's delete, as before; the webview's storage is not touched.
  await forgetKeys();
  expect(calls.map((c) => c.cmd)).toEqual(['key_delete']);
  expect(localStorage.getItem(SEALED_KEY_ITEM)).not.toBeNull();
});

test('on the Mac, Remember is refused by its own guard even with a key in memory: nothing is sealed or stored', async () => {
  // A key forced into the page's memory before the Mac's side appears (it can never get there on the Mac itself), so only the guard
  // of rememberKey stands between it and the webview's storage.
  setKey('anthropic', SECRET);
  onMac();
  const encrypt = vi.spyOn(globalThis.crypto.subtle, 'encrypt');
  await expect(rememberKey('anthropic', 'a long passphrase')).rejects.toThrow(/Keychain/);
  expect(encrypt).not.toHaveBeenCalled();
  expect(localStorage.getItem(SEALED_KEY_ITEM)).toBeNull();
  expect(localStorage.length).toBe(0);
  expect(calls).toEqual([]);
});
