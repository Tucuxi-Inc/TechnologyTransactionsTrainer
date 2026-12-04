import { afterEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { SHORTEN_TEXT_CAP, ShortenReplySchema } from '@/engine/shorten';
import { createOllamaProvider, isRemoteModel, listOllamaModels, OLLAMA_HEADROOM } from './ollama';
import { MODEL_CALL_TIMEOUT_MS } from './types';

interface Call {
  url: string;
  init: RequestInit;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

/** A fake fetch that records calls and answers from a queue (the last answer repeats). */
function fakeFetch(...answers: (Response | Error | ((c: Call) => Response | Promise<Response>))[]) {
  const calls: Call[] = [];
  const impl = (async (url: unknown, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a instanceof Error) throw a;
    return typeof a === 'function' ? a(call) : a.clone();
  }) as typeof fetch;
  return { calls, impl };
}

/** A streaming response whose chunks arrive exactly as given. */
function streamOf(chunks: string[], status = 200): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
  return new Response(body, { status });
}

const body = (c: Call) => JSON.parse(String(c.init.body));
const chat = (content: string) => json({ message: { role: 'assistant', content }, done: true });
const ready = z.object({ ready: z.literal(true) });
const sreq = { purpose: 'model_check' as const, system: 'sys', user: 'usr', schema: ready, maxTokens: 64 };
const treq = { purpose: 'acknowledge' as const, system: 'sys', user: 'usr', maxTokens: 100 };

afterEach(() => vi.useRealTimers());

describe('model list', () => {
  const tags = {
    models: [
      { name: 'qwen3:14b', details: { family: 'qwen3' } },
      { name: 'nomic-embed-text:latest', details: { family: 'nomic-bert' } },
      { name: 'all-minilm:latest', details: { family: 'bert' } },
      { name: 'bge-m3:latest', details: { family: 'xlm-roberta' } },
      { name: 'someencoder:latest', details: { family: 'bert' } },
      { name: 'glm-5.3-flash:cloud' },
      { name: 'gemini-3-pro-preview:latest', remote_host: 'https://ollama.com' },
    ],
  };

  test('lists chat models, drops embedding models, and flags cloud models', async () => {
    const fake = fakeFetch(json(tags));
    const r = await listOllamaModels(fake.impl);
    expect(r).toEqual({
      ok: true,
      value: [
        { id: 'qwen3:14b', name: 'qwen3:14b', remote: false },
        { id: 'glm-5.3-flash:cloud', name: 'glm-5.3-flash:cloud', remote: true },
        { id: 'gemini-3-pro-preview:latest', name: 'gemini-3-pro-preview:latest', remote: true },
      ],
    });
    expect(fake.calls[0].url).toBe('http://localhost:11434/api/tags');
  });

  test('a local model shows parameter size, quantization and size on disk', async () => {
    const r = await listOllamaModels(
      fakeFetch(
        json({
          models: [
            { name: 'a:12b', size: 10_049_000_000, details: { parameter_size: '12.2B', quantization_level: 'Q4_K_M' } },
            { name: 'b:7b', size: 4_000_000_000, details: { parameter_size: '7B' } },
          ],
        }),
      ).impl,
    );
    expect(r.ok && r.value.map((m) => m.detail)).toEqual(['12.2B parameters, Q4_K_M, 10.0 GB', '7B parameters, 4.0 GB']);
  });

  test('a cloud model shows only what its entry reports, and no size on disk', async () => {
    const r = await listOllamaModels(
      fakeFetch(
        json({
          models: [
            { name: 'x:cloud', remote_host: 'https://ollama.com', size: 323, details: { parameter_size: '594B', quantization_level: 'NVFP4' } },
            { name: 'y:cloud', size: 0, details: { parameter_size: '', quantization_level: '' } },
          ],
        }),
      ).impl,
    );
    expect(r.ok && r.value.map((m) => m.detail)).toEqual(['594B parameters, NVFP4', undefined]);
    expect(JSON.stringify(r)).not.toContain('GB');
  });

  test('a local size that rounds to 0.0 GB is left out, and the rest of the detail still shows', async () => {
    const d = { parameter_size: '1B', quantization_level: 'Q8_0' };
    const r = await listOllamaModels(
      fakeFetch(
        json({
          models: [
            { name: 'tiny:1b', size: 40_000_000, details: d },
            { name: 'zero:1b', size: 0, details: d },
            { name: 'none:1b', details: d },
          ],
        }),
      ).impl,
    );
    expect(r.ok && r.value.map((m) => m.detail)).toEqual(Array(3).fill('1B parameters, Q8_0'));
    expect(JSON.stringify(r)).not.toContain('GB');
  });

  test('an entry with no details has no detail', async () => {
    const r = await listOllamaModels(fakeFetch(json({ models: [{ name: 'p:1' }, { name: 'q:2', size: 0, details: {} }] })).impl);
    expect(r.ok && r.value.every((m) => !('detail' in m))).toBe(true);
  });

  test('isRemoteModel: remote_host, -cloud and :cloud names', () => {
    expect(isRemoteModel({ name: 'a:latest', remote_host: 'https://ollama.com' })).toBe(true);
    expect(isRemoteModel({ name: 'a-cloud' })).toBe(true);
    expect(isRemoteModel({ name: 'a:cloud' })).toBe(true);
    expect(isRemoteModel({ name: 'qwen3:14b' })).toBe(false);
  });

  test('a list that times out after 2.5 seconds is a network failure', async () => {
    vi.useFakeTimers();
    const fake = fakeFetch(
      (c) =>
        new Promise<Response>((_, reject) => {
          (c.init.signal as AbortSignal).addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const p = listOllamaModels(fake.impl);
    await vi.advanceTimersByTimeAsync(2499);
    let settled = false;
    void p.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    const r = await p;
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('network');
  });

  test('a list fetch that rejects is a network failure; an error status is not a model list', async () => {
    const a = await listOllamaModels(fakeFetch(new TypeError('Failed to fetch')).impl);
    expect(a).toMatchObject({ ok: false, reason: 'network' });
    const b = await listOllamaModels(fakeFetch(json({ error: 'x' }, 500)).impl);
    expect(b).toMatchObject({ ok: false, reason: 'provider' });
  });

  test('the provider lists through the same function', async () => {
    const fake = fakeFetch(json(tags));
    const p = createOllamaProvider({ model: 'qwen3:14b', fetchImpl: fake.impl });
    expect(p.id).toBe('ollama');
    const r = await p.listModels();
    expect(r.ok && r.value.map((m) => m.id)).toEqual(['qwen3:14b', 'glm-5.3-flash:cloud', 'gemini-3-pro-preview:latest']);
  });
});

describe('requests', () => {
  test('every request goes to this computer', async () => {
    const fake = fakeFetch(json({ models: [] }), chat('{"ready":true}'), streamOf(['{"message":{"content":"hi"},"done":true}\n']));
    const p = createOllamaProvider({ model: 'm', fetchImpl: fake.impl });
    await p.listModels();
    await p.structured(sreq);
    await p.text(treq);
    expect(fake.calls).toHaveLength(3);
    for (const c of fake.calls) expect(c.url.startsWith('http://localhost:11434/')).toBe(true);
  });
});

describe('structured', () => {
  test('sends a JSON Schema as format, stream false, think false, and returns the validated value', async () => {
    const fake = fakeFetch(chat('{"ready":true}'));
    const p = createOllamaProvider({ model: 'qwen3:14b', fetchImpl: fake.impl });
    const r = await p.structured(sreq);
    expect(r).toEqual({ ok: true, value: { ready: true } });
    const b = body(fake.calls[0]);
    expect(fake.calls[0].url).toBe('http://localhost:11434/api/chat');
    expect(fake.calls[0].init.method).toBe('POST');
    expect(b.model).toBe('qwen3:14b');
    expect(b.stream).toBe(false);
    expect(b.think).toBe(false);
    expect(b.format.type).toBe('object');
    expect(b.format.properties.ready).toBeDefined();
    expect(b.options.num_predict).toBe(64 + OLLAMA_HEADROOM);
    expect(OLLAMA_HEADROOM).toBe(1_024);
    expect(b.messages).toEqual([
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'usr' },
    ]);
  });

  test.each([
    ['not json', 'x'],
    ['wrong shape', '{"other":1}'],
    ['empty', ''],
  ])('%s content is unusable', async (_n, content) => {
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(chat(content)).impl }).structured(sreq);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('a leading think block is removed before parsing', async () => {
    const f = fakeFetch(chat('<think>hmm {"ready":false}\nmore</think>\n{"ready":true}'));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: f.impl }).structured(sreq);
    expect(r).toEqual({ ok: true, value: { ready: true } });
  });

  test('if the server rejects think, the request is repeated once without it', async () => {
    const fake = fakeFetch(json({ error: '"m" does not support thinking' }, 400), chat('{"ready":true}'));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).structured(sreq);
    expect(r).toEqual({ ok: true, value: { ready: true } });
    expect(fake.calls).toHaveLength(2);
    expect('think' in body(fake.calls[0])).toBe(true);
    expect('think' in body(fake.calls[1])).toBe(false);
    expect(body(fake.calls[1]).format).toEqual(body(fake.calls[0]).format);
  });

  test('if the retry without think also fails, that second failure is returned and nothing loops', async () => {
    const fake = fakeFetch(json({ error: 'think not supported' }, 400), json({ error: 'boom' }, 500));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).structured(sreq);
    expect(r).toMatchObject({ ok: false, reason: 'provider' });
    expect(fake.calls).toHaveLength(2);
  });

  test.each([
    ['empty', ''],
    ['unparseable', '{"rea'],
  ])('%s content cut off by num_predict is truncated', async (_n, content) => {
    const res = json({ message: { role: 'assistant', content }, done: true, done_reason: 'length' });
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(res).impl }).structured(sreq);
    expect(r).toMatchObject({ ok: false, reason: 'truncated' });
  });

  test('well-formed content that does not fit the schema is unusable even when cut off', async () => {
    const res = json({ message: { role: 'assistant', content: '{"other":1}' }, done: true, done_reason: 'length' });
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(res).impl }).structured(sreq);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('an error that does not mention think is not retried', async () => {
    const fake = fakeFetch(json({ error: 'bad request' }, 400));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).structured(sreq);
    expect(r).toMatchObject({ ok: false, reason: 'provider' });
    expect(fake.calls).toHaveLength(1);
  });
});

describe('text', () => {
  const line = (s: string) => JSON.stringify({ message: { role: 'assistant', content: s }, done: false }) + '\n';

  test('sends stream true, no schema, and streams each piece', async () => {
    const fake = fakeFetch(streamOf([line('Hel'), line('lo'), '{"done":true}\n']));
    const seen: string[] = [];
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text({ ...treq, onText: (d) => seen.push(d) });
    expect(r).toEqual({ ok: true, value: 'Hello' });
    expect(seen).toEqual(['Hel', 'lo']);
    const b = body(fake.calls[0]);
    expect(b.stream).toBe(true);
    expect(b.format).toBeUndefined();
    expect(b.options.num_predict).toBe(100 + OLLAMA_HEADROOM);
  });

  const thinkLine = (s: string) => JSON.stringify({ message: { role: 'assistant', content: '', thinking: s }, done: false }) + '\n';

  test('sends think false and stream true', async () => {
    const fake = fakeFetch(streamOf([line('ok')]));
    await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text(treq);
    expect(body(fake.calls[0]).think).toBe(false);
    expect(body(fake.calls[0]).stream).toBe(true);
  });

  test('if the server rejects think, the text request is repeated once without it and the reply arrives', async () => {
    const fake = fakeFetch(json({ error: '"m" does not support thinking' }, 400), streamOf([line('fine')]));
    const seen: string[] = [];
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text({ ...treq, onText: (d) => seen.push(d) });
    expect(r).toEqual({ ok: true, value: 'fine' });
    expect(seen).toEqual(['fine']);
    expect(fake.calls).toHaveLength(2);
    expect('think' in body(fake.calls[0])).toBe(true);
    expect('think' in body(fake.calls[1])).toBe(false);
  });

  test('if the text retry also fails, that failure is returned and nothing loops', async () => {
    const fake = fakeFetch(json({ error: 'think unsupported' }, 400), json({ error: 'boom' }, 500));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text(treq);
    expect(r).toMatchObject({ ok: false, reason: 'provider' });
    expect(fake.calls).toHaveLength(2);
  });

  test('a stream cut off by num_predict with only thinking text is truncated and shows nothing', async () => {
    const seen: string[] = [];
    const fake = fakeFetch(streamOf([thinkLine('pondering'), thinkLine('more'), '{"done":true,"done_reason":"length"}\n']));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text({ ...treq, onText: (d) => seen.push(d) });
    expect(r).toMatchObject({ ok: false, reason: 'truncated' });
    expect(seen).toEqual([]);
  });

  test('a stream with only thinking text that was not cut off is unusable', async () => {
    const fake = fakeFetch(streamOf([thinkLine('pondering'), '{"done":true,"done_reason":"stop"}\n']));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text(treq);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('a text reply cut off by num_predict that has content is kept', async () => {
    const fake = fakeFetch(streamOf([line('You have it'), '{"done":true,"done_reason":"length"}\n']));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text(treq);
    expect(r).toEqual({ ok: true, value: 'You have it' });
  });

  test('a stream with both thinking and content yields only the content', async () => {
    const seen: string[] = [];
    const fake = fakeFetch(streamOf([thinkLine('pondering'), line('Hel'), thinkLine('again'), line('lo')]));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text({ ...treq, onText: (d) => seen.push(d) });
    expect(r).toEqual({ ok: true, value: 'Hello' });
    expect(seen).toEqual(['Hel', 'lo']);
  });

  test('a leading think block split across chunks is dropped and the rest streams', async () => {
    const seen: string[] = [];
    const fake = fakeFetch(streamOf([line('<th'), line('ink>plan '), line('here</thi'), line('nk>\n\nHel'), line('lo')]));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text({ ...treq, onText: (d) => seen.push(d) });
    expect(r).toEqual({ ok: true, value: 'Hello' });
    expect(seen.join('')).toBe('Hello');
    expect(seen.join('')).not.toMatch(/think|plan/);
  });

  test('text that merely starts like a think tag is kept; an unclosed think block is unusable', async () => {
    const a = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(streamOf([line('<th')])).impl }).text(treq);
    expect(a).toEqual({ ok: true, value: '<th' });
    const b = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(streamOf([line('<think>never ends')])).impl }).text(treq);
    expect(b).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('reassembles a line split across two reads', async () => {
    const full = line('Hello world');
    const cut = Math.floor(full.length / 2);
    const fake = fakeFetch(streamOf([full.slice(0, cut), full.slice(cut) + line('!')]));
    const seen: string[] = [];
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text({ ...treq, onText: (d) => seen.push(d) });
    expect(r).toEqual({ ok: true, value: 'Hello world!' });
    expect(seen).toEqual(['Hello world', '!']);
  });

  test('a final line with no trailing newline is still read', async () => {
    const last = JSON.stringify({ message: { content: 'end' }, done: true });
    const fake = fakeFetch(streamOf([line('the '), last]));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text(treq);
    expect(r).toEqual({ ok: true, value: 'the end' });
  });

  test('a multi-byte character split across reads survives', async () => {
    const bytes = new TextEncoder().encode(line('café'));
    const at = bytes.indexOf(0xc3) + 1;
    const body2 = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(bytes.slice(0, at));
        c.enqueue(bytes.slice(at));
        c.close();
      },
    });
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(new Response(body2)).impl }).text(treq);
    expect(r).toEqual({ ok: true, value: 'café' });
  });

  test('an empty stream is unusable', async () => {
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(streamOf(['{"done":true}\n'])).impl }).text(treq);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('a stream whose status is an error is a failure and no text is delivered', async () => {
    const seen: string[] = [];
    const resp = streamOf([JSON.stringify({ error: 'model not found' })], 404);
    const r = await createOllamaProvider({ model: 'gone:1b', fetchImpl: fakeFetch(resp).impl }).text({ ...treq, onText: (d) => seen.push(d) });
    expect(r).toMatchObject({ ok: false, reason: 'provider' });
    expect(seen).toEqual([]);
  });

  test('an error line inside the stream is a provider failure', async () => {
    const fake = fakeFetch(streamOf([line('a'), '{"error":"out of memory"}\n']));
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fake.impl }).text(treq);
    expect(r).toMatchObject({ ok: false, reason: 'provider' });
  });
});

/** A fetch that never answers until its signal aborts, then rejects as fetch does. */
function hangingFetch() {
  const calls: Call[] = [];
  const impl = ((url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
    });
  }) as typeof fetch;
  return { calls, impl };
}

/** A streaming reply that sends one piece and then never another, and ignores any signal. */
function stalledStream(): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(enc.encode(JSON.stringify({ message: { content: 'Hel' }, done: false }) + '\n'));
    },
  });
  return new Response(body);
}

describe('timeouts and cancellation', () => {
  test('every request carries an abort signal', async () => {
    const fake = fakeFetch(chat('{"ready":true}'), streamOf(['{"message":{"content":"hi"},"done":true}\n']));
    const p = createOllamaProvider({ model: 'm', fetchImpl: fake.impl });
    await p.structured(sreq);
    await p.text(treq);
    for (const c of fake.calls) expect(c.init.signal).toBeInstanceOf(AbortSignal);
  });

  test.each(['structured', 'text'] as const)('a %s call that never answers times out after 120 seconds', async (kind) => {
    vi.useFakeTimers();
    const p = createOllamaProvider({ model: 'm', fetchImpl: hangingFetch().impl });
    const pending = kind === 'structured' ? p.structured(sreq) : p.text(treq);
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS - 1);
    let settled = false;
    void pending.then(() => (settled = true));
    await Promise.resolve();
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await pending).toMatchObject({ ok: false, reason: 'timeout' });
  });

  test('a structured call given its own limit outlives the default and times out at its own', async () => {
    vi.useFakeTimers();
    const p = createOllamaProvider({ model: 'm', fetchImpl: hangingFetch().impl });
    const seen: { answer?: unknown } = {};
    void p.structured({ ...sreq, timeoutMs: 300_000 }).then((r) => (seen.answer = r));
    await vi.advanceTimersByTimeAsync(121_000);
    expect(seen.answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(300_000 - 121_000 - 1);
    expect(seen.answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'timeout' });
    // A call without one still ends at the default limit.
    const plain: { answer?: unknown } = {};
    void p.structured(sreq).then((r) => (plain.answer = r));
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS);
    expect(plain.answer).toMatchObject({ ok: false, reason: 'timeout' });
  });

  test.each(['structured', 'text'] as const)('aborting the caller\'s signal cancels a %s call', async (kind) => {
    const fake = hangingFetch();
    const p = createOllamaProvider({ model: 'm', fetchImpl: fake.impl });
    const ctrl = new AbortController();
    const pending = kind === 'structured' ? p.structured({ ...sreq, signal: ctrl.signal }) : p.text({ ...treq, signal: ctrl.signal });
    ctrl.abort();
    expect(await pending).toMatchObject({ ok: false, reason: 'cancelled' });
    expect((fake.calls[0].init.signal as AbortSignal).aborted).toBe(true);
  });

  test('a stream that stalls part way is cancelled by the signal, and by the timeout', async () => {
    const ctrl = new AbortController();
    const a = createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(stalledStream()).impl }).text({ ...treq, signal: ctrl.signal });
    await new Promise((r) => setTimeout(r, 0));
    ctrl.abort();
    expect(await a).toMatchObject({ ok: false, reason: 'cancelled' });

    vi.useFakeTimers();
    const b = createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(stalledStream()).impl }).text(treq);
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS);
    expect(await b).toMatchObject({ ok: false, reason: 'timeout' });
  });

  test('a signal already aborted cancels without waiting', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const p = createOllamaProvider({ model: 'm', fetchImpl: hangingFetch().impl });
    expect(await p.structured({ ...sreq, signal: ctrl.signal })).toMatchObject({ ok: false, reason: 'cancelled' });
  });
});

describe('errors', () => {
  test.each([
    [401, 'auth'],
    [403, 'auth'],
    [404, 'provider'],
    [500, 'provider'],
  ])('status %i maps to %s', async (status, reason) => {
    const f = () => fakeFetch(json({ error: 'nope' }, status)).impl;
    expect(await createOllamaProvider({ model: 'm', fetchImpl: f() }).structured(sreq)).toMatchObject({ ok: false, reason });
    expect(await createOllamaProvider({ model: 'm', fetchImpl: f() }).text(treq)).toMatchObject({ ok: false, reason });
  });

  test('a 401 message says cloud models need Ollama to be signed in', async () => {
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(json({ error: 'x' }, 401)).impl }).structured(sreq);
    expect(!r.ok && r.message).toMatch(/cloud models/i);
    expect(!r.ok && r.message).toMatch(/signed in/i);
  });

  test('a 404 message names the model', async () => {
    const r = await createOllamaProvider({ model: 'gone:1b', fetchImpl: fakeFetch(json({ error: 'x' }, 404)).impl }).structured(sreq);
    expect(!r.ok && r.message).toContain('gone:1b');
  });

  test('the server error text is not passed on to the learner', async () => {
    const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(json({ error: 'SECRET-DETAIL' }, 500)).impl }).structured(sreq);
    expect(!r.ok && r.message).not.toContain('SECRET-DETAIL');
  });

  test('a fetch that rejects is a network failure', async () => {
    const p = createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(new TypeError('Failed to fetch')).impl });
    expect(await p.structured(sreq)).toMatchObject({ ok: false, reason: 'network' });
    expect(await p.text(treq)).toMatchObject({ ok: false, reason: 'network' });
  });
});

describe('a reply wholly inside a code fence (the unwrap)', () => {
  const F = '```';
  const wrapped = (inside: string) => `${F}json\n${inside}\n${F}`;
  const limited = z.object({ note: z.string().max(5) });
  const lreq = { ...sreq, schema: limited };
  // A normal end is named by the daemon: `done_reason` "stop". Only then is a reply read from among words.
  const run = (content: string, req: typeof sreq | typeof lreq = sreq) =>
    createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(json({ message: { role: 'assistant', content }, done: true, done_reason: 'stop' })).impl }).structured(req as typeof sreq);

  test('a reply read from among words needs the daemon to say it ended normally: with no done_reason, a null one or an unknown one it is not read', async () => {
    // each would be read, as one complete valid object with words round it, if "stop" were said
    for (const content of ['Sure: {"ready":true} Done.', `Here:\n${wrapped('{"ready":true}')}`, wrapped('{"ready":true}\n}')]) {
      expect(await run(content), content).toMatchObject({ ok: true, among: true });
      for (const reason of [undefined, null, 'load', 'unload', 'tool_calls', '']) {
        const res = json({ message: { role: 'assistant', content }, done: true, ...(reason === undefined ? {} : { done_reason: reason }) });
        const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(res).impl }).structured(sreq);
        expect(r.ok, `${String(reason)}: ${content}`).toBe(false);
        expect(r, `${String(reason)}: ${content}`).toMatchObject({ ok: false, reason: 'unusable' });
      }
    }
    // a reply that parses as it stands is read whatever the reason
    for (const reason of [undefined, null, 'stop', 'length']) {
      const res = json({ message: { role: 'assistant', content: '{"ready":true}' }, done: true, ...(reason === undefined ? {} : { done_reason: reason }) });
      expect(await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(res).impl }).structured(sreq)).toEqual({ ok: true, value: { ready: true } });
    }
  });

  test('a reply wholly inside one fence is read as its inside is, and the result says it was unwrapped', async () => {
    expect(await run(wrapped('{"ready":true}'))).toEqual({ ok: true, value: { ready: true }, unwrapped: true });
    expect(await run(`${F}\n{"ready":true}\n${F}`)).toEqual({ ok: true, value: { ready: true }, unwrapped: true });
  });

  test('a think block before a fenced reply is taken off first, as before', async () => {
    expect(await run(`<think>x</think>\n${wrapped('{"ready":true}')}`)).toMatchObject({ ok: true, unwrapped: true });
  });

  test('where the reply is bare JSON the unwrapped mark is absent, and it is read exactly as before', async () => {
    const r = await run('{"ready":true}');
    expect(r).toEqual({ ok: true, value: { ready: true } });
    expect('unwrapped' in r).toBe(false);
  });

  test.each([
    ['prose before the fence', `Here:\n${wrapped('{"ready":true}')}`],
    ['prose after the fence', `${wrapped('{"ready":true}')}\nDone.`],
    ['a fence never closed', `${F}json\n{"ready":true}`],
    ['an object inside prose', 'Sure: {"ready":true} ok'],
  ])('%s round one valid object is read as that object, marked among and not unwrapped', async (_n, content) => {
    expect(await run(content)).toEqual({ ok: true, value: { ready: true }, among: true });
  });

  test('a stray closing brace inside the one fence is read, marked among and not unwrapped', async () => {
    expect(await run(wrapped('{"ready":true}\n}'))).toEqual({ ok: true, value: { ready: true }, among: true });
  });

  test('a reply cut off by num_predict is truncated whatever complete object it holds: nothing is read from among words', async () => {
    // each of these would be read, as one complete valid object with words round it, if the limit had not cut it off
    for (const content of ['Sure: {"ready":true} Done.', `Here:\n${wrapped('{"ready":true}')}`, `${wrapped('{"ready":true}\n}')}`]) {
      const whole = json({ message: { role: 'assistant', content }, done: true, done_reason: 'stop' });
      expect(await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(whole).impl }).structured(sreq), content).toMatchObject({ ok: true, among: true });
      const res = json({ message: { role: 'assistant', content }, done: true, done_reason: 'length' });
      const r = await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(res).impl }).structured(sreq);
      expect(r, content).toMatchObject({ ok: false, reason: 'truncated' });
    }
    // the same texts, not cut, are read where the rule takes them
    const whole = json({ message: { role: 'assistant', content: 'Sure: {"ready":true} Done.' }, done: true, done_reason: 'stop' });
    expect(await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(whole).impl }).structured(sreq)).toEqual({ ok: true, value: { ready: true }, among: true });
    // a cut reply that parses as it stands is read as before
    const bare = json({ message: { role: 'assistant', content: '{"ready":true}' }, done: true, done_reason: 'length' });
    expect(await createOllamaProvider({ model: 'm', fetchImpl: fakeFetch(bare).impl }).structured(sreq)).toEqual({ ok: true, value: { ready: true } });
  });

  test.each([
    ['two blocks', `${wrapped('{"ready":true}')}\n${wrapped('{"ready":true}')}`],
    ['two objects in prose', 'Sure: {"ready":true} and {"ready":true}'],
    ['an object the schema refuses, in prose', 'Sure: {"ready":"yes"} ok'],
    ['a fence holding prose', wrapped('no object here')],
    ['JSON that does not parse inside the fence', wrapped('{"ready":true,}')],
  ])('%s is refused as before', async (_n, content) => {
    expect(await run(content)).toEqual({ ok: false, reason: 'unusable', message: 'The model replied, but not in a form this app could use.' });
  });

  test('a text over its limit inside the fence is refused as a bare one is, with its issue and no reply text', async () => {
    const fenced = await run(wrapped('{"note":"far too long"}'), lreq);
    const bare = await run('{"note":"far too long"}', lreq);
    expect(fenced).toEqual(bare);
    expect(fenced).toMatchObject({ ok: false, reason: 'unusable', issues: [{ path: 'note', code: 'too_big', maximum: 5, length: 12 }] });
    // The issues and the message hold no text of the reply; the parsed reply rides apart, on the field made for it.
    expect(JSON.stringify([fenced.ok ? null : fenced.issues, fenced.ok ? null : fenced.message])).not.toContain('far too long');
  });

  test('a reply that is not JSON at all carries no issues', async () => {
    expect('issues' in (await run('x'))).toBe(false);
  });

  test('the result carries the parsed reply only where the refusal was for length alone', async () => {
    const both = z.object({ note: z.string().max(5), kind: z.literal('x') });
    const breq = { ...sreq, schema: both } as unknown as typeof sreq;
    const long = { note: 'far too long', kind: 'x' };
    expect(await run(JSON.stringify(long), breq)).toMatchObject({ ok: false, reason: 'unusable', refusedForLength: long });
    expect(await run(wrapped(JSON.stringify(long)), breq)).toMatchObject({ ok: false, reason: 'unusable', refusedForLength: long });
    // a missing key, a wrong kind, or either beside a length: nothing carried
    for (const bad of [{ note: 'ok' }, { note: 'ok', kind: 'y' }, { note: 'far too long' }, { note: 'far too long', kind: 'y' }]) {
      const r = await run(JSON.stringify(bad), breq);
      expect(r).toMatchObject({ ok: false, reason: 'unusable' });
      expect('refusedForLength' in r).toBe(false);
      // and no field of the whole result holds the reply's text
      expect(JSON.stringify(r)).not.toContain('far too long');
    }
    // not JSON; a fence the rule does not take; a reply that is not a refusal at all
    for (const t of ['x', `Here:\n${wrapped(JSON.stringify(long))}`, `${wrapped(JSON.stringify(long))}\nDone.`]) expect('refusedForLength' in (await run(t, breq))).toBe(false);
    expect('refusedForLength' in (await run(JSON.stringify({ note: 'ok', kind: 'x' }), breq))).toBe(false);
  });

  test('a shortening call is read as any structured call is: a fenced reply is taken, one not in its shape is refused', async () => {
    const sh = { purpose: 'shorten' as const, system: 's', user: 'u', schema: ShortenReplySchema, maxTokens: 100 } as unknown as typeof sreq;
    const texts = [{ field: 'the reveal', text: 'short' }];
    expect(await run(wrapped(JSON.stringify({ texts })), sh)).toEqual({ ok: true, value: { texts }, unwrapped: true });
    expect(await run(JSON.stringify({ texts: 'no' }), sh)).toMatchObject({ ok: false, reason: 'unusable', issues: [{ path: 'texts', code: 'invalid_type' }] });
    // a text past the generous cap only is a refusal for length, as any text over a limit is
    const past = await run(JSON.stringify({ texts: [{ field: 'f', text: 'a'.repeat(SHORTEN_TEXT_CAP + 1) }] }), sh);
    expect(past).toMatchObject({ ok: false, reason: 'unusable', issues: [{ path: 'texts.0.text', code: 'too_big', maximum: SHORTEN_TEXT_CAP }] });
  });

  test('the reply is nowhere in what the provider logs or throws', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    try {
      const r = await run('{"note":"SECRETLY far too long"}', lreq);
      expect(r).toMatchObject({ ok: false, reason: 'unusable', refusedForLength: { note: 'SECRETLY far too long' } });
      if (r.ok) throw new Error('unreachable');
      expect(r.message).not.toContain('SECRETLY');
      expect(JSON.stringify(spies.map((s) => s.mock.calls))).not.toContain('SECRETLY');
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});
