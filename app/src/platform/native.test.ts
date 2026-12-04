// The provider calls in the Mac app (M4 Task 2). The page has no network there: its Anthropic SDK and its Ollama calls go through
// nativeFetch to the app's native_fetch command, which adds the key from the Keychain (desktop/src-tauri/src/native_fetch.rs, whose
// own tests hold the native side). Here the Mac's side is Tauri's IPC, mocked: native_fetch answers from fixtures, sending the
// body in frames on the channel as the Rust side does (0 + bytes, then 1). No provider is called.
import { mockIPC } from '@tauri-apps/api/mocks';
import { createAnthropicProvider } from '@/provider/anthropic';
import { createOllamaProvider, listOllamaModels } from '@/provider/ollama';
import type { FailReason } from '@/provider/types';
import { KEY_MAC_MISSING, KEY_MAC_READ_FAILED } from '@/ui/copy-batch-9';
import { failMessage } from '@/ui/failures';
import { isDesktop, NATIVE_KEY_PLACEHOLDER, nativeFetch } from './desktop';

type Req = { id: number; url: string; method: string; headers: [string, string][]; body: string | null };
type Route = { status?: number; headers?: Record<string, string>; pieces: Uint8Array[]; endless?: boolean };

const enc = new TextEncoder();
/** Cut `bytes` into pieces of `size` (the last shorter): boundaries fall inside events and lines, as a network's do. */
function cut(text: string, size: number): Uint8Array[] {
  const b = enc.encode(text);
  const out: Uint8Array[] = [];
  for (let i = 0; i < b.length; i += size) out.push(b.slice(i, i + size));
  return out;
}

const MODEL = 'claude-x';
const MODEL_INFO = JSON.stringify({ type: 'model', id: MODEL, display_name: 'Claude X', created_at: '2026-01-01T00:00:00Z', max_tokens: 64000 });
const MODELS_PAGE = JSON.stringify({ data: [JSON.parse(MODEL_INFO)], has_more: false, first_id: MODEL, last_id: MODEL });
const DELTAS = ['The ', 'clause ', 'holds, ', 'for now.'];
const SSE = [
  ['message_start', { type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: MODEL, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } } }],
  ['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }],
  ...DELTAS.map((t) => ['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } }]),
  ['content_block_stop', { type: 'content_block_stop', index: 0 }],
  ['message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 9 } }],
  ['message_stop', { type: 'message_stop' }],
]
  .map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`)
  .join('');
const STRUCTURED = JSON.stringify({
  id: 'msg_2', type: 'message', role: 'assistant', model: MODEL, stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: '{"ready":true}' }], usage: { input_tokens: 5, output_tokens: 5 },
});
const NDJSON = [...DELTAS.map((t) => ({ message: { content: t }, done: false })), { message: { content: '' }, done: true, done_reason: 'stop' }]
  .map((j) => JSON.stringify(j) + '\n')
  .join('');
const TAGS = JSON.stringify({ models: [{ name: 'gemma:2b', size: 2e9, details: { parameter_size: '2B' } }] });
const OLLAMA_STRUCTURED = JSON.stringify({ message: { content: '{"ready":true}' }, done: true, done_reason: 'stop' });

/** The fixtures, by address: what a provider would answer. */
function route(url: string): Route {
  const json = { 'content-type': 'application/json' };
  if (url === `https://api.anthropic.com/v1/models/${MODEL}`) return { headers: json, pieces: cut(MODEL_INFO, 50) };
  if (url.startsWith('https://api.anthropic.com/v1/models')) return { headers: json, pieces: cut(MODELS_PAGE, 50) };
  if (url === 'https://api.anthropic.com/v1/messages') return { headers: { 'content-type': 'text/event-stream' }, pieces: cut(SSE, 37) };
  if (url === 'http://localhost:11434/api/tags') return { headers: json, pieces: cut(TAGS, 40) };
  if (url === 'http://localhost:11434/api/chat') return { headers: { 'content-type': 'application/x-ndjson' }, pieces: cut(NDJSON, 23) };
  throw new Error(`no fixture for ${url}`);
}

let sent: Req[];
let cancelled: number[];
/** The Mac's side: native_fetch answers its head, then sends the body's frames one by one, each on its own turn. */
function onMac(answer: (req: Req) => Route = (r) => route(r.url)) {
  mockIPC((cmd, args) => {
    const a = args as { req: Req; onChunk: { id: number }; id: number };
    if (cmd === 'native_cancel') {
      cancelled.push(a.id);
      return null;
    }
    if (cmd !== 'native_fetch') throw new Error(`unexpected command ${cmd}`);
    sent.push(a.req);
    const r = answer(a.req);
    const frames = [...r.pieces.map((p) => [0, ...p])];
    if (!r.endless) frames.push([1]);
    const internals = (window as unknown as { __TAURI_INTERNALS__: { runCallback(id: number, data: unknown): void } }).__TAURI_INTERNALS__;
    frames.forEach((f, index) => setTimeout(() => internals.runCallback(a.onChunk.id, { message: f, index }), 5 * (index + 1)));
    return { status: r.status ?? 200, headers: Object.entries(r.headers ?? {}) };
  });
}

/** The web's side: the page's own fetch, answering from the same fixtures in the same pieces. */
function onWeb() {
  const f = vi.fn(async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    const r = route(url);
    const pieces = [...r.pieces];
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        const p = pieces.shift();
        if (p) c.enqueue(p);
        else c.close();
      },
    });
    return new Response(body, { status: r.status ?? 200, headers: r.headers });
  });
  vi.stubGlobal('fetch', f);
  return f;
}

/** On the Mac the page's own fetch must never be used. */
function pageFetchForbidden() {
  const f = vi.fn(async () => {
    throw new Error('the page called fetch');
  });
  vi.stubGlobal('fetch', f);
  return f;
}

beforeEach(() => {
  sent = [];
  cancelled = [];
});
afterEach(() => {
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function readAll(res: Response): Promise<Uint8Array[]> {
  const out: Uint8Array[] = [];
  const r = res.body!.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) return out;
    out.push(value);
  }
}

const textReq = (onText: (t: string) => void, signal?: AbortSignal) => ({
  purpose: 'reflect_narrative' as const,
  system: 's',
  user: 'u',
  maxTokens: 100,
  onText,
  signal,
});

test('a streamed reply through nativeFetch arrives in the same pieces as on the web', async () => {
  // The body itself: the same bytes, cut in the same places, in the same order.
  onWeb();
  const web = await readAll(await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', body: '{}' }));
  vi.unstubAllGlobals();
  onMac();
  pageFetchForbidden();
  expect(isDesktop()).toBe(true);
  const res = await nativeFetch('https://api.anthropic.com/v1/messages', { method: 'POST', body: '{}' });
  expect(res.status).toBe(200);
  expect(res.headers.get('content-type')).toBe('text/event-stream');
  const mac = await readAll(res);
  expect(mac.map((p) => [...p])).toEqual(web.map((p) => [...p]));
  expect(mac.length).toBeGreaterThan(5);

  // And what the learner sees: the mentor's streamed text, piece by piece, from Anthropic and from Ollama.
  const run = async () => {
    const a: string[] = [];
    const o: string[] = [];
    const ra = await createAnthropicProvider({ apiKey: 'sk-web-key', model: MODEL }).text(textReq((t) => a.push(t)));
    const ro = await createOllamaProvider({ model: 'gemma:2b' }).text(textReq((t) => o.push(t)));
    return { a, o, ra, ro };
  };
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  vi.unstubAllGlobals();
  onWeb();
  const onTheWeb = await run();
  vi.unstubAllGlobals();
  onMac();
  pageFetchForbidden();
  const onTheMac = await run();
  expect(onTheWeb.a).toEqual(DELTAS);
  expect(onTheWeb.o).toEqual(DELTAS);
  expect(onTheMac).toEqual(onTheWeb);
  expect(onTheMac.ra).toEqual({ ok: true, value: DELTAS.join('') });
});

test('the Anthropic and Ollama providers on the Mac call nativeFetch only', async () => {
  onMac((r) => {
    if (r.url === 'https://api.anthropic.com/v1/messages' && r.body?.includes('"stream":true') !== true) {
      return { headers: { 'content-type': 'application/json' }, pieces: cut(STRUCTURED, 30) };
    }
    if (r.url === 'http://localhost:11434/api/chat' && r.body?.includes('"stream":false')) {
      return { headers: { 'content-type': 'application/json' }, pieces: cut(OLLAMA_STRUCTURED, 30) };
    }
    return route(r.url);
  });
  const pageFetch = pageFetchForbidden();
  const schema = (await import('zod')).z.object({ ready: (await import('zod')).z.literal(true) });
  const sreq = { purpose: 'model_check' as const, system: 's', user: 'u', schema, maxTokens: 64 };

  // A key handed to the provider on the Mac is not the one sent: the page's requests carry only the placeholder.
  const anthropic = createAnthropicProvider({ apiKey: 'sk-ant-must-not-travel', model: MODEL });
  expect(await anthropic.listModels()).toEqual({ ok: true, value: [{ id: MODEL, name: 'Claude X', detail: 'Output up to 64,000' }] });
  expect(await anthropic.structured(sreq)).toEqual({ ok: true, value: { ready: true } });
  expect((await anthropic.text(textReq(() => {}))).ok).toBe(true);
  const ollama = createOllamaProvider({ model: 'gemma:2b' });
  expect((await listOllamaModels()).ok).toBe(true);
  expect((await ollama.listModels()).ok).toBe(true);
  expect(await ollama.structured(sreq)).toEqual({ ok: true, value: { ready: true } });
  expect((await ollama.text(textReq(() => {}))).ok).toBe(true);

  expect(pageFetch).not.toHaveBeenCalled();
  const hosts = new Set(sent.map((r) => new URL(r.url).origin));
  expect([...hosts].sort()).toEqual(['http://localhost:11434', 'https://api.anthropic.com']);
  expect(sent.filter((r) => r.url.startsWith('https://api.anthropic.com/')).length).toBeGreaterThanOrEqual(4);
  for (const r of sent) {
    // The SDK sends its key as `Authorization: Bearer`; the native side drops it, and any x-api-key, and sets the Keychain's.
    const creds = r.headers.filter(([k]) => ['x-api-key', 'authorization'].includes(k.toLowerCase())).map(([, v]) => v.replace(/^Bearer /, ''));
    if (r.url.startsWith('https://api.anthropic.com/')) expect(creds, JSON.stringify(r)).toEqual([NATIVE_KEY_PLACEHOLDER]);
    else expect(creds).toEqual([]);
    expect(JSON.stringify(r)).not.toContain('sk-ant-must-not-travel');
  }
  // Every request had its own id.
  expect(new Set(sent.map((r) => r.id)).size).toBe(sent.length);
});

test('stopping a streamed reply on the Mac cancels its native request', async () => {
  onMac((r) => (r.url.endsWith('/v1/messages') ? { headers: { 'content-type': 'text/event-stream' }, pieces: cut(SSE.slice(0, SSE.indexOf('content_block_stop') - 7), 37), endless: true } : route(r.url)));
  pageFetchForbidden();
  const stop = new AbortController();
  const got: string[] = [];
  const reply = createAnthropicProvider({ apiKey: '', model: MODEL }).text(
    textReq((t) => {
      got.push(t);
      if (got.length === 2) stop.abort();
    }, stop.signal),
  );
  expect(await reply).toMatchObject({ ok: false, reason: 'cancelled' });
  const streamed = sent.find((r) => r.url.endsWith('/v1/messages'))!;
  await vi.waitFor(() => expect(cancelled).toContain(streamed.id));

  // The same for Ollama, whose reader is cancelled as well as its signal aborted.
  onMac((r) => (r.url.endsWith('/api/chat') ? { pieces: cut(NDJSON.split('\n').slice(0, 3).join('\n') + '\n', 23), endless: true } : route(r.url)));
  const halt = new AbortController();
  const o: string[] = [];
  const oreply = createOllamaProvider({ model: 'gemma:2b' }).text(
    textReq((t) => {
      o.push(t);
      if (o.length === 2) halt.abort();
    }, halt.signal),
  );
  expect(await oreply).toMatchObject({ ok: false, reason: 'cancelled' });
  const chat = sent.find((r) => r.url.endsWith('/api/chat'))!;
  await vi.waitFor(() => expect(cancelled).toContain(chat.id));

  // A call stopped before it is sent never reaches the Mac.
  const before = sent.length;
  const done = new AbortController();
  done.abort();
  await expect(nativeFetch('http://localhost:11434/api/tags', { signal: done.signal })).rejects.toMatchObject({ name: 'AbortError' });
  expect(sent.length).toBe(before);
});

test('nativeFetch refuses to run outside the Mac app, and never falls back to the page fetch', async () => {
  const pageFetch = pageFetchForbidden();
  expect(isDesktop()).toBe(false);
  await expect(nativeFetch('https://api.anthropic.com/v1/models')).rejects.toThrow();
  expect(pageFetch).not.toHaveBeenCalled();
});

test("a native error reaches the page as a failed fetch, in the Mac side's own words", async () => {
  mockIPC((cmd) => {
    if (cmd === 'native_fetch') throw 'keychain-refused: the Keychain did not give access to the key';
    return null;
  });
  pageFetchForbidden();
  const e = await nativeFetch('https://api.anthropic.com/v1/models').catch((x: unknown) => x);
  expect(e).toBeInstanceOf(TypeError);
  expect(String((e as Error).message)).toContain('keychain-refused');
  // Through the provider it is a plain failure, never a crash.
  expect((await createAnthropicProvider({ apiKey: '', model: MODEL }).listModels()).ok).toBe(false);
});

test.each([
  ['keychain-missing: no key is saved for this provider', 'key_missing', KEY_MAC_MISSING],
  ['keychain-refused: the Keychain did not give access to the key', 'key_unreadable', KEY_MAC_READ_FAILED],
] as const)('a Keychain failure during a call is said as the Keychain line, never as a network failure (%s)', async (native, reason, line) => {
  mockIPC((cmd) => {
    if (cmd === 'native_fetch') throw native;
    return null;
  });
  pageFetchForbidden();
  const r = await createAnthropicProvider({ apiKey: '', model: MODEL }).text(textReq(() => {}));
  expect(r).toMatchObject({ ok: false, reason });
  // In setup and in a session alike: M122 or M102, and never "Could not reach Anthropic".
  for (const where of ['setup', 'frame', 'analyse', 'home'] as const) {
    const said = failMessage('anthropic', (r as { reason: FailReason }).reason, where);
    expect(said).toBe(line);
    expect(said).not.toMatch(/reach|network|connection/i);
  }
});

test.each([
  ['keychain-missing: no key is saved for this provider', 'key_missing'],
  ['keychain-refused: the Keychain did not give access to the key', 'key_unreadable'],
] as const)('a Keychain failure is not retried: one call asks the Keychain once (%s)', async (native, reason) => {
  const urls: string[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== 'native_fetch') return null;
    urls.push((args as { req: { url: string } }).req.url);
    throw native;
  });
  pageFetchForbidden();
  const r = await createAnthropicProvider({ apiKey: '', model: MODEL }).listModels();
  expect(r).toMatchObject({ ok: false, reason });
  expect(urls).toEqual(['https://api.anthropic.com/v1/models']);
});

test('a connection failure that is not the Keychain is still retried once, as on the web', async () => {
  const urls: string[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== 'native_fetch') return null;
    urls.push((args as { req: { url: string } }).req.url);
    throw 'the request failed';
  });
  pageFetchForbidden();
  const r = await createAnthropicProvider({ apiKey: '', model: MODEL }).listModels();
  expect(r).toMatchObject({ ok: false, reason: 'network' });
  expect(urls).toHaveLength(2);
});

test("an abort during nativeFetch's setup sends nothing, or cancels what was sent", async () => {
  // native_fetch never answers here, so every abort lands before the reply's head: before the request is sent, or after.
  mockIPC((cmd, args) => {
    const a = args as { req: Req; id: number };
    if (cmd === 'native_cancel') {
      cancelled.push(a.id);
      return null;
    }
    if (cmd === 'native_fetch') {
      sent.push(a.req);
      return new Promise(() => {});
    }
    return null;
  });
  pageFetchForbidden();
  // A body that is not a string is read before sending (an await), and the IPC module is loaded (another): abort at every point.
  // Waits before the abort: none, then microtasks one by one, then whole turns of the event loop (the module load), and a long one.
  const waits = [...Array.from({ length: 10 }, (_, n) => ({ micro: n, macro: 0 })), { micro: 0, macro: 1 }, { micro: 0, macro: 3 }, { micro: 0, macro: 20 }];
  for (const { micro, macro } of waits) {
    const ticks = `${micro} microtasks, ${macro} turns`;
    const before = sent.length;
    const stop = new AbortController();
    const call = nativeFetch('https://api.anthropic.com/v1/messages', { method: 'POST', body: new TextEncoder().encode('{}'), signal: stop.signal });
    for (let i = 0; i < micro; i++) await Promise.resolve();
    for (let i = 0; i < macro; i++) await new Promise((r) => setTimeout(r, 0));
    stop.abort();
    await expect(call).rejects.toMatchObject({ name: 'AbortError' });
    await new Promise((r) => setTimeout(r, 0));
    const mine = sent.slice(before);
    // Either nothing reached the Mac, or what did was cancelled there.
    expect(mine.length, `abort after ${ticks} ticks`).toBeLessThanOrEqual(1);
    if (mine.length === 1) expect(cancelled, `abort after ${ticks} ticks`).toContain(mine[0].id);
  }
  // The points were all reached: some aborts landed before sending, and at least one after.
  expect(sent.length).toBeGreaterThan(0);
  expect(sent.length).toBeLessThan(waits.length);
});
