// The reply size a provider that bounds the wait by its output limit asks for (`replyTokens`), and Ollama's num_predict from it: the
// engine's expected size on the first ask, doubled on the one re-ask after a cut-off reply, never above the ceiling.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { createOllamaProvider, OLLAMA_HEADROOM } from './ollama';
import { structuredWithRetry } from './retry';
import { replyTokens } from './types';

const reply = (content: string, doneReason: string) =>
  new Response(JSON.stringify({ message: { role: 'assistant', content }, done: true, done_reason: doneReason }), { status: 200, headers: { 'content-type': 'application/json' } });

function fakeFetch(...answers: Response[]) {
  const bodies: { options: { num_predict: number } }[] = [];
  const impl = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return answers[Math.min(bodies.length - 1, answers.length - 1)].clone();
  }) as typeof fetch;
  return { bodies, impl };
}

const schema = z.object({ ready: z.boolean() });

describe('replyTokens', () => {
  test('the ceiling when no expected size is given; the expected size, doubled after a cut-off reply, never above the ceiling', () => {
    expect(replyTokens({ maxTokens: 1000 })).toBe(1000);
    expect(replyTokens({ maxTokens: 1000, afterTruncation: true })).toBe(1000);
    expect(replyTokens({ maxTokens: 1000, expectedTokens: 300 })).toBe(300);
    expect(replyTokens({ maxTokens: 1000, expectedTokens: 300, afterTruncation: true })).toBe(600);
    expect(replyTokens({ maxTokens: 1000, expectedTokens: 700, afterTruncation: true })).toBe(1000);
    expect(replyTokens({ maxTokens: 1000, expectedTokens: 2000 })).toBe(1000);
  }); // fails if the expected size is ignored, not doubled on the re-ask, or allowed past the ceiling

  test('Ollama: a runaway reply is cut off at the expected size and re-asked once with twice the room; a request without one is as it was', async () => {
    const f = fakeFetch(reply('{"ready": tr', 'length'), reply('{"ready":true}', 'stop'));
    const p = createOllamaProvider({ model: 'm', fetchImpl: f.impl });
    const r = await structuredWithRetry(p, { purpose: 'read_issues', system: 's', user: 'u', schema, maxTokens: 17_680, expectedTokens: 5_040 });
    expect(r).toEqual({ ok: true, value: { ready: true } });
    expect(f.bodies.map((b) => b.options.num_predict)).toEqual([5_040 + OLLAMA_HEADROOM, 10_080 + OLLAMA_HEADROOM]);
    // Cut off twice: the call fails as truncated after its one re-ask, as before.
    const g = fakeFetch(reply('{"ready": tr', 'length'));
    const q = await structuredWithRetry(createOllamaProvider({ model: 'm', fetchImpl: g.impl }), { purpose: 'read_issues', system: 's', user: 'u', schema, maxTokens: 17_680, expectedTokens: 5_040 });
    expect(q).toMatchObject({ ok: false, reason: 'truncated' });
    expect(g.bodies).toHaveLength(2);
    // No expected size: num_predict is the ceiling, as it always was.
    const h = fakeFetch(reply('{"ready":true}', 'stop'));
    await createOllamaProvider({ model: 'm', fetchImpl: h.impl }).structured({ purpose: 'read_issues', system: 's', user: 'u', schema, maxTokens: 64 });
    expect(h.bodies[0].options.num_predict).toBe(64 + OLLAMA_HEADROOM);
  }); // fails if Ollama sizes by the ceiling when an expected size is given, a cut-off reply is not re-asked, or the re-ask gets no more room
});
