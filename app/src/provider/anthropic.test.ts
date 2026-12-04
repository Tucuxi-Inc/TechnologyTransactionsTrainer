import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIUserAbortError,
  AuthenticationError,
  InternalServerError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import { z } from 'zod';
import { SHORTEN_TEXT_CAP, ShortenReplySchema } from '@/engine/shorten';
import { structuredWithRetry } from './retry';
import {
  ANTHROPIC_MAX_RETRIES,
  ANTHROPIC_THINKING_HEADROOM,
  MODEL_LOOKUP_TIMEOUT_MS,
  anthropicClient,
  createAnthropicProvider,
  modelCheck,
  type AnthropicLike,
  type CallOptions,
  type ModelObjectLike,
} from './anthropic';
import { MODEL_CALL_TIMEOUT_MS } from './types';

const KEY = 'sk-ant-secret-key-123';

type Reply = {
  stop_reason: string | null;
  content: { type: string; text?: string }[];
};

function makeFake(opts: {
  models?: { id: string; display_name: string; max_input_tokens?: number | null; max_tokens?: number | null }[];
  createReply?: Reply;
  streamReply?: Reply;
  /** Replies in turn to messages.create; the last one repeats. Overrides createReply. */
  createReplies?: Reply[];
  deltas?: string[];
  throws?: unknown;
  /** What models.retrieve answers; an Error is thrown. Default: an object with no capabilities. */
  model?: ModelObjectLike | Error;
}) {
  const rec: {
    createArgs?: Record<string, any>;
    streamArgs?: Record<string, any>;
    createAll: Record<string, any>[];
    createOptions?: CallOptions;
    streamOptions?: CallOptions;
    retrieveOptions?: CallOptions;
    calls: number;
    retrieves: number;
  } = { calls: 0, retrieves: 0, createAll: [] };
  const client: AnthropicLike = {
    models: {
      list() {
        return (async function* () {
          if (opts.throws) throw opts.throws;
          for (const m of opts.models ?? []) yield m;
        })();
      },
      async retrieve(_id, _params, options) {
        rec.retrieves++;
        rec.retrieveOptions = options;
        if (opts.model instanceof Error) throw opts.model;
        return opts.model ?? { max_tokens: null, capabilities: null };
      },
    },
    messages: {
      async create(params, options) {
        rec.createArgs = params;
        rec.createAll.push(params);
        rec.createOptions = options;
        rec.calls++;
        if (opts.throws) throw opts.throws;
        if (opts.createReplies) return opts.createReplies[Math.min(rec.calls - 1, opts.createReplies.length - 1)];
        return opts.createReply!;
      },
      stream(params, options) {
        rec.streamArgs = params;
        rec.streamOptions = options;
        const listeners: ((d: string, s: string) => void)[] = [];
        return {
          on(_e, l) {
            listeners.push(l);
            return this;
          },
          async finalMessage() {
            if (opts.throws) throw opts.throws;
            let snap = '';
            for (const d of opts.deltas ?? []) {
              snap += d;
              listeners.forEach((l) => l(d, snap));
            }
            return opts.streamReply!;
          },
        };
      },
    },
  };
  return { client, rec };
}

const schema = z.object({ answer: z.number() });
const sreq = { purpose: 'read_answer' as const, system: 'sys', user: 'usr', schema, maxTokens: 100 };
const ok = (parsed: unknown): Reply => ({
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify(parsed) }],
});
const prov = (client: AnthropicLike) =>
  createAnthropicProvider({ apiKey: KEY, model: 'claude-opus-5-5', client });
const hdr = new Headers();

describe('anthropic provider', () => {
  test('listModels returns id and the provider’s display name', async () => {
    const { client } = makeFake({ models: [{ id: 'claude-opus-5-5', display_name: 'Claude Opus 5.5' }] });
    const r = await prov(client).listModels();
    expect(r).toEqual({ ok: true, value: [{ id: 'claude-opus-5-5', name: 'Claude Opus 5.5' }] });
  });

  test('listModels carries the context window and output limit the API reported', async () => {
    const { client } = makeFake({
      models: [
        { id: 'a', display_name: 'A', max_input_tokens: 1000000, max_tokens: 128000 },
        { id: 'b', display_name: 'B', max_input_tokens: 200000, max_tokens: null },
        { id: 'c', display_name: 'C', max_input_tokens: null, max_tokens: 64000 },
      ],
    });
    const r = await prov(client).listModels();
    expect(r.ok && r.value.map((m) => m.detail)).toEqual([
      'Context 1,000,000 tokens, output up to 128,000',
      'Context 200,000 tokens',
      'Output up to 64,000',
    ]);
  });

  test('a zero context window or output cap is not a count and is left out', async () => {
    const { client } = makeFake({
      models: [
        { id: 'a', display_name: 'A', max_input_tokens: 0, max_tokens: 64000 },
        { id: 'b', display_name: 'B', max_input_tokens: 200000, max_tokens: 0 },
        { id: 'c', display_name: 'C', max_input_tokens: 0, max_tokens: 0 },
      ],
    });
    const r = await prov(client).listModels();
    expect(r.ok && r.value.map((m) => m.detail)).toEqual(['Output up to 64,000', 'Context 200,000 tokens', undefined]);
  });

  test('a model object with neither field has no detail', async () => {
    const { client } = makeFake({
      models: [
        { id: 'a', display_name: 'A' },
        { id: 'b', display_name: 'B', max_input_tokens: null, max_tokens: null },
      ],
    });
    const r = await prov(client).listModels();
    expect(r.ok && r.value.every((m) => !('detail' in m))).toBe(true);
  });

  test('listModels maps a failure to a reason', async () => {
    const { client } = makeFake({ throws: new AuthenticationError(401, {}, 'nope', hdr) });
    const r = await prov(client).listModels();
    expect(r.ok === false && r.reason).toBe('auth');
  });

  test('structured uses messages.create with output_config.format and returns the parsed value', async () => {
    const { client, rec } = makeFake({ createReply: ok({ answer: 4 }) });
    const r = await prov(client).structured(sreq);
    expect(r).toEqual({ ok: true, value: { answer: 4 } });
    expect(rec.createArgs!.output_config.format).toBeDefined();
    expect(rec.createArgs!.model).toBe('claude-opus-5-5');
    expect(rec.createArgs!.max_tokens).toBe(100 + ANTHROPIC_THINKING_HEADROOM);
    expect(rec.createArgs!.system).toBe('sys');
    expect(rec.createArgs!.messages).toEqual([{ role: 'user', content: 'usr' }]);
  });

  test('no sampling or thinking parameters are sent', async () => {
    const { client, rec } = makeFake({
      createReply: ok({ answer: 1 }),
      streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] },
    });
    const p = prov(client);
    await p.structured(sreq);
    await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    for (const args of [rec.createArgs!, rec.streamArgs!]) {
      for (const k of ['temperature', 'top_p', 'top_k', 'thinking', 'tools', 'fallbacks']) {
        expect(k in args).toBe(false);
      }
    }
    expect(Object.keys(rec.createArgs!).sort()).toEqual(
      ['max_tokens', 'messages', 'model', 'output_config', 'system'],
    );
    expect(Object.keys(rec.streamArgs!).sort()).toEqual(['max_tokens', 'messages', 'model', 'system']);
  });

  test('non-JSON text with a normal stop reason is unusable', async () => {
    const { client } = makeFake({
      createReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Sure, here you go' }] },
    });
    const r = await prov(client).structured(sreq);
    expect(r.ok === false && r.reason).toBe('unusable');
  });

  test('a reply cut off at max_tokens is truncated, not unusable', async () => {
    const { client } = makeFake({
      createReply: { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"answer": ' }] },
    });
    const r = await prov(client).structured(sreq);
    expect(r.ok === false && r.reason).toBe('truncated');
  });

  test('a text reply cut off at max_tokens is truncated', async () => {
    const { client } = makeFake({ streamReply: { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'You have' }] } });
    const r = await prov(client).text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    expect(r.ok === false && r.reason).toBe('truncated');
  });

  test('a reply with no text block is unusable', async () => {
    const { client } = makeFake({ createReply: { stop_reason: 'end_turn', content: [] } });
    const r = await prov(client).structured(sreq);
    expect(r.ok === false && r.reason).toBe('unusable');
  });

  test('JSON that fails our own schema is unusable', async () => {
    const { client } = makeFake({ createReply: ok({ answer: 'four' }) });
    const r = await prov(client).structured(sreq);
    expect(r.ok === false && r.reason).toBe('unusable');
  });

  test('a refusal whose content is non-JSON text is refused, and is asked only once', async () => {
    const { client, rec } = makeFake({
      createReply: { stop_reason: 'refusal', content: [{ type: 'text', text: 'I cannot help with that.' }] },
    });
    const r = await structuredWithRetry(prov(client), sreq);
    expect(r.ok === false && r.reason).toBe('refused');
    expect(rec.calls).toBe(1);
  });

  test('a refusal with empty content is refused', async () => {
    const { client } = makeFake({ createReply: { stop_reason: 'refusal', content: [] } });
    const r = await prov(client).structured(sreq);
    expect(r.ok === false && r.reason).toBe('refused');
  });

  test('a refusal is decided without reading content', async () => {
    const reply = { stop_reason: 'refusal' } as unknown as Reply;
    Object.defineProperty(reply, 'content', {
      get() {
        throw new Error('content was read on a refusal');
      },
    });
    const { client } = makeFake({ createReply: reply });
    const r = await prov(client).structured(sreq);
    expect(r.ok === false && r.reason).toBe('refused');
  });

  test('a refusal on a text call is refused', async () => {
    const { client } = makeFake({
      streamReply: { stop_reason: 'refusal', content: [{ type: 'text', text: 'partial' }] },
    });
    const r = await prov(client).text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    expect(r.ok === false && r.reason).toBe('refused');
  });

  test.each([
    ['AuthenticationError', () => new AuthenticationError(401, {}, 'bad', hdr), 'auth'],
    ['RateLimitError', () => new RateLimitError(429, {}, 'slow', hdr), 'rate_limit'],
    ['APIConnectionError', () => new APIConnectionError({ message: 'down' }), 'network'],
    ['InternalServerError', () => new InternalServerError(500, {}, 'boom', hdr), 'provider'],
  ])('%s maps to %s', async (_n, make, reason) => {
    const { client } = makeFake({ throws: make() });
    const p = prov(client);
    const a = await p.structured(sreq);
    expect(a.ok === false && a.reason).toBe(reason);
    const b = await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    expect(b.ok === false && b.reason).toBe(reason);
  });

  test('text streams deltas to onText and resolves with the whole text', async () => {
    const { client } = makeFake({
      deltas: ['Hel', 'lo ', 'there'],
      streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Hello there' }] },
    });
    const seen: string[] = [];
    const r = await prov(client).text({
      purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10, onText: (d) => seen.push(d),
    });
    expect(seen).toEqual(['Hel', 'lo ', 'there']);
    expect(r).toEqual({ ok: true, value: 'Hello there' });
  });

  test('a timeout is reported as timeout, and a cancelled call as cancelled', async () => {
    for (const [err, reason] of [
      [new APIConnectionTimeoutError(), 'timeout'],
      [new APIUserAbortError(), 'cancelled'],
    ] as const) {
      const { client } = makeFake({ throws: err });
      const p = prov(client);
      expect(await p.structured(sreq)).toMatchObject({ ok: false, reason });
      expect(await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 })).toMatchObject({ ok: false, reason });
    }
  });

  test('a call whose signal was aborted is cancelled whatever the SDK threw', async () => {
    const ctrl = new AbortController();
    ctrl.abort();
    const { client } = makeFake({ throws: new APIConnectionError({ message: 'down' }) });
    expect(await prov(client).structured({ ...sreq, signal: ctrl.signal })).toMatchObject({ ok: false, reason: 'cancelled' });
  });

  test('every call hands the SDK the timeout and a signal of its own', async () => {
    const { client, rec } = makeFake({
      createReply: ok({ answer: 1 }),
      streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] },
    });
    const ctrl = new AbortController();
    const p = prov(client);
    await p.structured({ ...sreq, signal: ctrl.signal });
    await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10, signal: ctrl.signal });
    for (const options of [rec.createOptions!, rec.streamOptions!]) {
      expect(options.timeout).toBe(MODEL_CALL_TIMEOUT_MS);
      expect(options.signal).toBeInstanceOf(AbortSignal);
      // Its own, so the clock can abort the request without touching the caller's signal.
      expect(options.signal).not.toBe(ctrl.signal);
      // A call that answered leaves its signal alone.
      expect(options.signal!.aborted).toBe(false);
    }
    expect(rec.retrieveOptions!.timeout).toBe(MODEL_LOOKUP_TIMEOUT_MS);
    expect(rec.retrieveOptions!.signal).toBeInstanceOf(AbortSignal);
    expect(MODEL_CALL_TIMEOUT_MS).toBe(120_000);
    expect(MODEL_LOOKUP_TIMEOUT_MS).toBe(15_000);
  });

  test('the real client is built with one retry, not the SDK default of two', () => {
    const real = anthropicClient('sk-test-not-a-real-key') as unknown as { maxRetries: number };
    expect(ANTHROPIC_MAX_RETRIES).toBe(1);
    expect(real.maxRetries).toBe(1);
  });

  test('max_tokens is the engine\'s reply size plus the thinking headroom, on both kinds of call', async () => {
    const { client, rec } = makeFake({
      createReply: ok({ answer: 1 }),
      streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] },
    });
    const p = prov(client);
    await p.structured({ ...sreq, maxTokens: 300 });
    await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 200 });
    expect(ANTHROPIC_THINKING_HEADROOM).toBe(6_000);
    expect(rec.createArgs!.max_tokens).toBe(6_300);
    expect(rec.streamArgs!.max_tokens).toBe(6_200);
  });

  test('max_tokens never exceeds what the model reports it accepts', async () => {
    const { client, rec } = makeFake({ createReply: ok({ answer: 1 }), model: { max_tokens: 4_096, capabilities: null } });
    await prov(client).structured({ ...sreq, maxTokens: 300 });
    expect(rec.createArgs!.max_tokens).toBe(4_096);
  });

  test('a truncated reply is asked for once more with double the headroom, and then reported', async () => {
    const cut: Reply = { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"an' }] };
    const { client, rec } = makeFake({ createReplies: [cut, cut, cut] });
    const r = await structuredWithRetry(prov(client), { ...sreq, maxTokens: 300 });
    expect(r).toMatchObject({ ok: false, reason: 'truncated' });
    expect(rec.calls).toBe(2);
    expect(rec.createAll.map((a) => a.max_tokens)).toEqual([300 + ANTHROPIC_THINKING_HEADROOM, 300 + 2 * ANTHROPIC_THINKING_HEADROOM]);
  });

  test('a truncated reply that comes back whole on the re-ask is used', async () => {
    const cut: Reply = { stop_reason: 'max_tokens', content: [{ type: 'text', text: '{"an' }] };
    const { client } = makeFake({ createReplies: [cut, ok({ answer: 7 })] });
    expect(await structuredWithRetry(prov(client), sreq)).toEqual({ ok: true, value: { answer: 7 } });
  });

  const EFFORT: ModelObjectLike = {
    max_tokens: 128_000,
    capabilities: { effort: { supported: true, low: { supported: true } } },
  };

  test('low effort is sent when the model object says the model supports it, merged with the format', async () => {
    const { client, rec } = makeFake({
      createReply: ok({ answer: 1 }),
      streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] },
      model: EFFORT,
    });
    const p = prov(client);
    await p.structured(sreq);
    await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    expect(rec.createArgs!.output_config.effort).toBe('low');
    expect(rec.createArgs!.output_config.format).toBeDefined();
    expect(Object.keys(rec.createArgs!.output_config).sort()).toEqual(['effort', 'format']);
    expect(rec.streamArgs!.output_config).toEqual({ effort: 'low' });
    expect(Object.keys(rec.createArgs!).sort()).toEqual(['max_tokens', 'messages', 'model', 'output_config', 'system']);
    expect(Object.keys(rec.streamArgs!).sort()).toEqual(['max_tokens', 'messages', 'model', 'output_config', 'system']);
  });

  test.each<[string, ModelObjectLike | Error]>([
    ['the model object cannot be fetched', new APIConnectionError({ message: 'down' })],
    ['the model has no capabilities field', { max_tokens: 64_000 }],
    ['capabilities is null', { max_tokens: 64_000, capabilities: null }],
    ['effort is not supported', { capabilities: { effort: { supported: false, low: { supported: false } } } }],
    ['low effort is not supported', { capabilities: { effort: { supported: true, low: { supported: false } } } }],
  ])('no effort is sent when %s', async (_n, model) => {
    const { client, rec } = makeFake({
      createReply: ok({ answer: 1 }),
      streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] },
      model,
    });
    const p = prov(client);
    expect(await p.structured(sreq)).toEqual({ ok: true, value: { answer: 1 } });
    await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    expect(Object.keys(rec.createArgs!.output_config)).toEqual(['format']);
    expect('output_config' in rec.streamArgs!).toBe(false);
    expect(rec.createArgs!.max_tokens).toBe(100 + ANTHROPIC_THINKING_HEADROOM);
  });

  test('the model object is fetched once per provider', async () => {
    const { client, rec } = makeFake({
      createReply: ok({ answer: 1 }),
      streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] },
      model: EFFORT,
    });
    const p = prov(client);
    await Promise.all([p.structured(sreq), p.structured(sreq)]);
    await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    expect(rec.retrieves).toBe(1);
  });

  test('the key never appears in a result or an error message', async () => {
    const leaky = [
      new AuthenticationError(401, {}, `invalid x-api-key: ${KEY}`, hdr),
      new RateLimitError(429, {}, `key ${KEY} limited`, hdr),
      new APIConnectionError({ message: `fetch failed for ${KEY}` }),
      new InternalServerError(500, {}, `oops ${KEY}`, hdr),
    ];
    for (const e of leaky) {
      const { client } = makeFake({ throws: e });
      const p = prov(client);
      const results = [
        await p.structured(sreq),
        await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 }),
        await p.listModels(),
      ];
      for (const r of results) {
        expect(r.ok).toBe(false);
        expect(JSON.stringify(r)).not.toContain(KEY);
        expect(JSON.stringify(r)).not.toContain('sk-ant');
      }
    }
  });
});

const TEXT_REQ = { purpose: 'acknowledge' as const, system: 's', user: 'u', maxTokens: 10 };

/**
 * A client whose named calls never answer. With `obeys`, a hung call rejects when its signal
 * aborts, as the SDK's does; without, it never settles at all, which is the case the provider's
 * own clock exists for.
 */
function hangingFake(hung: ('list' | 'retrieve' | 'create' | 'stream')[], obeys: boolean) {
  const { client, rec } = makeFake({
    models: [{ id: 'claude-x', display_name: 'Claude X' }],
    createReply: ok({ answer: 1 }),
    streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }] },
  });
  const stream: { delta?: (d: string) => void } = {};
  const never = (options?: CallOptions) =>
    new Promise<never>((_, reject) => {
      if (obeys) options?.signal?.addEventListener('abort', () => reject(new APIUserAbortError()), { once: true });
    });
  const wrapped: AnthropicLike = {
    models: {
      list(params, options) {
        if (!hung.includes('list')) return client.models.list(params, options);
        return (async function* () {
          await never(options);
        })();
      },
      retrieve(id, params, options) {
        if (!hung.includes('retrieve')) return client.models.retrieve(id, params, options);
        rec.retrieves++;
        rec.retrieveOptions = options;
        return never(options);
      },
    },
    messages: {
      create(params, options) {
        if (!hung.includes('create')) return client.messages.create(params, options);
        rec.createOptions = options;
        rec.calls++;
        return never(options);
      },
      stream(params, options) {
        if (!hung.includes('stream')) return client.messages.stream(params, options);
        rec.streamOptions = options;
        return {
          on(_e, l) {
            stream.delta = (d) => l(d, d);
            return this;
          },
          finalMessage: () => never(options),
        };
      },
    },
  };
  return { client: wrapped, rec, stream };
}

/** Holds what a call answered, once it has, so a test can ask whether it has answered yet. */
function watch<T>(call: Promise<T>): { answer?: T } {
  const seen: { answer?: T } = {};
  void call.then((v) => {
    seen.answer = v;
  });
  return seen;
}

describe('the limit on one Anthropic call', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  test.each([[true], [false]])(
    'a streamed reply that stalls is a timeout at the limit, and the request is aborted (SDK gives up: %s)',
    async (obeys) => {
      const { client, rec } = hangingFake(['stream'], obeys);
      const seen = watch(prov(client).text(TEXT_REQ));
      await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS - 1);
      expect(seen.answer).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(seen.answer).toMatchObject({ ok: false, reason: 'timeout' });
      expect(rec.streamOptions!.signal!.aborted).toBe(true);
    },
  );

  test.each([[true], [false]])(
    'a structured call that never answers is a timeout at the limit, with no second wait (SDK gives up: %s)',
    async (obeys) => {
      const { client, rec } = hangingFake(['create'], obeys);
      const seen = watch(prov(client).structured(sreq));
      await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS - 1);
      expect(seen.answer).toBeUndefined();
      await vi.advanceTimersByTimeAsync(1);
      expect(seen.answer).toMatchObject({ ok: false, reason: 'timeout' });
      expect(rec.createOptions!.signal!.aborted).toBe(true);
    },
  );

  test('a structured call given its own limit outlives the default and times out at its own', async () => {
    const { client, rec } = hangingFake(['create'], true);
    const seen = watch(prov(client).structured({ ...sreq, timeoutMs: 300_000 }));
    await vi.advanceTimersByTimeAsync(121_000);
    expect(seen.answer).toBeUndefined();
    expect(rec.createOptions!.timeout).toBe(300_000);
    await vi.advanceTimersByTimeAsync(300_000 - 121_000 - 1);
    expect(seen.answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'timeout' });
    // A call without one still ends at the default limit.
    const plain = watch(prov(hangingFake(['create'], true).client).structured(sreq));
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS);
    expect(plain.answer).toMatchObject({ ok: false, reason: 'timeout' });
  });

  test('a model lookup that never answers is given up on, and the call goes ahead without model facts', async () => {
    const { client, rec } = hangingFake(['retrieve'], false);
    const p = prov(client);
    const seen = watch(p.structured(sreq));
    await vi.advanceTimersByTimeAsync(MODEL_LOOKUP_TIMEOUT_MS - 1);
    expect(seen.answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.answer).toEqual({ ok: true, value: { answer: 1 } });
    expect(rec.createArgs!.max_tokens).toBe(100 + ANTHROPIC_THINKING_HEADROOM);
    expect(Object.keys(rec.createArgs!.output_config)).toEqual(['format']);
    expect(rec.retrieveOptions!.signal!.aborted).toBe(true);
    // The next call does not wait for the lookup again.
    expect(await p.structured(sreq)).toEqual({ ok: true, value: { answer: 1 } });
    expect(rec.retrieves).toBe(1);
  });

  test('the model lookup and the reply share the one limit', async () => {
    const { client } = hangingFake(['retrieve', 'create'], false);
    const seen = watch(prov(client).structured(sreq));
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS - 1);
    expect(seen.answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'timeout' });
  });

  test('leaving during a stalled stream is cancelled at once, and the request is aborted', async () => {
    const { client, rec } = hangingFake(['stream'], false);
    const ctrl = new AbortController();
    const seen = watch(prov(client).text({ ...TEXT_REQ, signal: ctrl.signal }));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(seen.answer).toBeUndefined();
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(rec.streamOptions!.signal!.aborted).toBe(true);
  });

  test('leaving while the model lookup is still out is cancelled at once, and nothing is sent', async () => {
    const { client, rec } = hangingFake(['retrieve'], false);
    const ctrl = new AbortController();
    const seen = watch(prov(client).structured({ ...sreq, signal: ctrl.signal }));
    await vi.advanceTimersByTimeAsync(1_000);
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'cancelled' });
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS);
    expect(rec.calls).toBe(0);
  });

  test('nothing reaches onText once the call has timed out', async () => {
    const { client, stream } = hangingFake(['stream'], false);
    const got: string[] = [];
    const seen = watch(prov(client).text({ ...TEXT_REQ, onText: (d) => got.push(d) }));
    await vi.advanceTimersByTimeAsync(0);
    stream.delta!('Hel');
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'timeout' });
    stream.delta!('lo');
    expect(got).toEqual(['Hel']);
  });

  test('a model list that never arrives is a timeout at the limit', async () => {
    const { client } = hangingFake(['list'], false);
    const seen = watch(prov(client).listModels());
    await vi.advanceTimersByTimeAsync(MODEL_CALL_TIMEOUT_MS - 1);
    expect(seen.answer).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'timeout' });
  });

  test('no clock is left running after a call, whether it answered, failed or was left', async () => {
    const good = hangingFake([], false);
    const p = prov(good.client);
    await p.listModels();
    await p.structured(sreq);
    await p.text(TEXT_REQ);
    expect(vi.getTimerCount()).toBe(0);

    const bad = makeFake({ throws: new APIConnectionError({ message: 'down' }) });
    const q = prov(bad.client);
    await q.listModels();
    await q.structured(sreq);
    await q.text(TEXT_REQ);
    expect(vi.getTimerCount()).toBe(0);

    const left = hangingFake(['retrieve', 'stream'], false);
    const ctrl = new AbortController();
    const seen = watch(prov(left.client).text({ ...TEXT_REQ, signal: ctrl.signal }));
    ctrl.abort();
    await vi.advanceTimersByTimeAsync(MODEL_LOOKUP_TIMEOUT_MS);
    expect(seen.answer).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('modelCheck', () => {
  test('passes on { ready: true } and reports unusable otherwise', async () => {
    const good = makeFake({ createReply: ok({ ready: true }) });
    expect(await modelCheck(prov(good.client))).toEqual({ ok: true, value: { ready: true } });
    expect(good.rec.createArgs!.max_tokens).toBe(64 + ANTHROPIC_THINKING_HEADROOM);

    for (const bad of [{ ready: false }, null, { other: 1 }]) {
      const f = makeFake({ createReply: ok(bad) });
      const r = await modelCheck(prov(f.client));
      expect(r.ok === false && r.reason).toBe('unusable');
    }
  });
});

describe('a reply wholly inside a code fence (the unwrap)', () => {
  const F = '```';
  const text = (t: string): Reply => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] });
  const wrapped = (inside: string) => `${F}json\n${inside}\n${F}`;
  const limited = z.object({ note: z.string().max(5) });
  const lreq = { ...sreq, schema: limited } as unknown as typeof sreq;
  const run = (t: string, req: typeof sreq = sreq) => prov(makeFake({ createReply: text(t) }).client).structured(req);

  test('a reply wholly inside one fence is read as its inside is, and the result says it was unwrapped', async () => {
    expect(await run(wrapped('{"answer":4}'))).toEqual({ ok: true, value: { answer: 4 }, unwrapped: true });
    expect(await run(`${F}\n{"answer":4}\n${F}`)).toEqual({ ok: true, value: { answer: 4 }, unwrapped: true });
  });

  test('where the reply is bare JSON the unwrapped mark is absent, and it is read exactly as before', async () => {
    const r = await run('{"answer":4}');
    expect(r).toEqual({ ok: true, value: { answer: 4 } });
    expect('unwrapped' in r).toBe(false);
  });

  test.each([
    ['prose before the fence', `Here:\n${wrapped('{"answer":4}')}`],
    ['prose after the fence', `${wrapped('{"answer":4}')}\nDone.`],
    ['a fence never closed', `${F}json\n{"answer":4}`],
    ['an object inside prose', 'Sure: {"answer":4} ok'],
  ])('%s round one valid object is read as that object, marked among and not unwrapped', async (_n, t) => {
    expect(await run(t)).toEqual({ ok: true, value: { answer: 4 }, among: true });
  });

  test('a stray closing brace inside the one fence is read, marked among and not unwrapped', async () => {
    expect(await run(wrapped('{"answer":4}\n}'))).toEqual({ ok: true, value: { answer: 4 }, among: true });
  });

  test('a reply that stopped at max_tokens, or because the context window was exceeded, is truncated whatever complete object it holds', async () => {
    // each would be read (one complete valid object with words round it, or bare) if it had stopped normally
    for (const t of ['Sure: {"answer":4} Done.', wrapped('{"answer":4}\n}'), '{"answer":4}']) {
      expect(await run(t), t).toMatchObject({ ok: true });
      for (const stop_reason of ['max_tokens', 'model_context_window_exceeded']) {
        const cut: Reply = { stop_reason, content: [{ type: 'text', text: t }] };
        expect(await prov(makeFake({ createReply: cut }).client).structured(sreq), `${stop_reason}: ${t}`).toMatchObject({ ok: false, reason: 'truncated' });
      }
    }
  });

  test('a reply is read from among words only where the API says the turn ended normally ("end_turn" or "stop_sequence")', async () => {
    const among = 'Sure: {"answer":4} Done.';
    for (const stop_reason of ['end_turn', 'stop_sequence']) {
      expect(await prov(makeFake({ createReply: { stop_reason, content: [{ type: 'text', text: among }] } }).client).structured(sreq), stop_reason).toEqual({ ok: true, value: { answer: 4 }, among: true });
    }
    for (const stop_reason of [null, undefined, 'pause_turn', 'tool_use', 'a_new_reason']) {
      const reply = { stop_reason, content: [{ type: 'text', text: among }] } as unknown as Reply;
      expect(await prov(makeFake({ createReply: reply }).client).structured(sreq), String(stop_reason)).toMatchObject({ ok: false, reason: 'unusable' });
      // a reply that parses as it stands is read whatever the stop reason
      const bare = { stop_reason, content: [{ type: 'text', text: '{"answer":4}' }] } as unknown as Reply;
      expect(await prov(makeFake({ createReply: bare }).client).structured(sreq), String(stop_reason)).toEqual({ ok: true, value: { answer: 4 } });
    }
  });

  test('a text call that stopped because the context window was exceeded is truncated, as one that stopped at max_tokens is', async () => {
    for (const stop_reason of ['max_tokens', 'model_context_window_exceeded']) {
      const { client } = makeFake({ streamReply: { stop_reason, content: [{ type: 'text', text: 'You have' }] } });
      expect(await prov(client).text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 }), stop_reason).toMatchObject({ ok: false, reason: 'truncated' });
    }
    const { client } = makeFake({ streamReply: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'You have it' }] } });
    expect(await prov(client).text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 })).toEqual({ ok: true, value: 'You have it' });
  });

  test.each([
    ['two blocks', `${wrapped('{"answer":4}')}\n${wrapped('{"answer":4}')}`],
    ['two objects in prose', 'Sure: {"answer":4} and {"answer":4}'],
    ['an object the schema refuses, in prose', 'Sure: {"answer":"four"} ok'],
    ['a fence holding prose', wrapped('no object here')],
    ['JSON that does not parse inside the fence', wrapped('{"answer":4,}')],
  ])('%s is refused as before', async (_n, t) => {
    expect(await run(t)).toEqual({ ok: false, reason: 'unusable', message: 'The model replied, but not in a form this app could use.' });
  });

  test('a text over its limit inside the fence is refused as a bare one is, with its issue and no reply text', async () => {
    const fenced = await run(wrapped('{"note":"far too long"}'), lreq);
    const bare = await run('{"note":"far too long"}', lreq);
    expect(fenced).toEqual(bare);
    expect(fenced).toMatchObject({ ok: false, reason: 'unusable', issues: [{ path: 'note', code: 'too_big', maximum: 5, length: 12 }] });
    // The issues and the message hold no text of the reply; the parsed reply rides apart, on the field made for it.
    expect(JSON.stringify([fenced.ok ? null : fenced.issues, fenced.ok ? null : fenced.message])).not.toContain('far too long');
  });

  test('the result carries the parsed reply only where the refusal was for length alone', async () => {
    const both = z.object({ note: z.string().max(5), kind: z.literal('x') });
    const breq = { ...sreq, schema: both } as unknown as typeof sreq;
    const long = { note: 'far too long', kind: 'x' };
    expect(await run(JSON.stringify(long), breq)).toMatchObject({ ok: false, reason: 'unusable', refusedForLength: long });
    expect(await run(wrapped(JSON.stringify(long)), breq)).toMatchObject({ ok: false, reason: 'unusable', refusedForLength: long });
    for (const bad of [{ note: 'ok' }, { note: 'ok', kind: 'y' }, { note: 'far too long' }, { note: 'far too long', kind: 'y' }]) {
      const r = await run(JSON.stringify(bad), breq);
      expect(r).toMatchObject({ ok: false, reason: 'unusable' });
      expect('refusedForLength' in r).toBe(false);
      // and no field of the whole result holds the reply's text
      expect(JSON.stringify(r)).not.toContain('far too long');
    }
    for (const t of ['x', `Here:\n${wrapped(JSON.stringify(long))}`, `${wrapped(JSON.stringify(long))}\nDone.`]) expect('refusedForLength' in (await run(t, breq))).toBe(false);
    expect('refusedForLength' in (await run(JSON.stringify({ note: 'ok', kind: 'x' }), breq))).toBe(false);
  });

  test('a shortening call is read as any structured call is: a fenced reply is taken, one not in its shape is refused', async () => {
    const sh = { purpose: 'shorten' as const, system: 's', user: 'u', schema: ShortenReplySchema, maxTokens: 100 } as unknown as typeof sreq;
    const texts = [{ field: 'the reveal', text: 'short' }];
    expect(await run(wrapped(JSON.stringify({ texts })), sh)).toEqual({ ok: true, value: { texts }, unwrapped: true });
    expect(await run(JSON.stringify({ texts: 'no' }), sh)).toMatchObject({ ok: false, reason: 'unusable', issues: [{ path: 'texts', code: 'invalid_type' }] });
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

  test('a refusal or a cut-off reply is decided before any fence is looked at', async () => {
    const refused = makeFake({ createReply: { stop_reason: 'refusal', content: [{ type: 'text', text: wrapped('{"answer":4}') }] } });
    expect(await prov(refused.client).structured(sreq)).toMatchObject({ ok: false, reason: 'refused' });
    const cut = makeFake({ createReply: { stop_reason: 'max_tokens', content: [{ type: 'text', text: wrapped('{"answer":4}') }] } });
    expect(await prov(cut.client).structured(sreq)).toMatchObject({ ok: false, reason: 'truncated' });
  });
});
