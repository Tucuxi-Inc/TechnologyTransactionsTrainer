// The development record of a played session's model calls (src/dev/call-record.ts). Each test names the property it holds.
// Every provider is scripted; the words in the prompts, replies and answers are made up.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { z } from 'zod';
import { submitDraft } from '@/engine/advise';
import { openPoint, submitAnswer } from '@/engine/analyse';
import { startSession, toAnalyse } from '@/engine/session';
import { structuredWithRetry } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, Provider, StructuredRequest, TextRequest } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { testContent } from '@/test-content';
import { CALL_RECORD_MARKER, DEV_CALLS_PREFIX, watchProvider, type CallRecord } from './call-record';

const content = testContent();
const s = content.scenario('friday-signature');
let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A clock that moves 7 ms each time it is read. */
const clock = (from = 1000) => {
  let t = from - 7;
  return () => (t += 7);
};
const records = async () => (await store.devRecords(DEV_CALLS_PREFIX)).map((r) => ({ key: r.key, value: r.value as CallRecord }));
const watch = (p: Provider, sessionId = 'sess') => watchProvider({ store, provider: p, sessionId, now: clock() });

const miss = (): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [false, false, false].map(() => ({ shown: false, quote: '' })), gap: 'misconception', touched: [], placement: 'novice' },
});
const unbackedRead = (quote: string): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [{ shown: true, quote }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'novice' },
});
const note = (text: string): ScriptEntry => ({ purpose: 'draft_note', reply: { note: text } });
const req: StructuredRequest<{ verdict: string }> = { purpose: 'read_answer', system: 'sys', user: 'usr', schema: z.object({ verdict: z.string() }), maxTokens: 100 };

describe('what a played session leaves in the development record', () => {
  test('a reading asked again for a quote not found is recorded with that reason', async () => {
    const w = watch(new ScriptedProvider([unbackedRead('words never typed anywhere'), miss(), { purpose: 'follow_up', reply: 'What countries is the vendor in?' }]));
    const open = openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
    await submitAnswer(open, content, 'It is fine to sign.', w.provider, 5);
    await w.done();
    const [one, ...rest] = await records();
    expect(rest).toEqual([]);
    expect(one.value.calls.slice(0, 2)).toEqual([
      { purpose: 'read_answer', ms: 7, ok: true },
      { purpose: 'read_answer', ms: 7, ok: true, reAsk: 'quote not found' },
    ]);
    // The call after those was not asked again.
    expect(one.value.calls[2]).toEqual({ purpose: 'follow_up', ms: 7, ok: true });
  });

  test('an Advise note refused for a verdict is recorded as a re-ask with that reason', async () => {
    const w = watch(new ScriptedProvider([note('This is strong. You led with the answer.'), note('It names who signs and what it costs.')]));
    await submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, 'my draft', w.provider, 10);
    await w.done();
    const [one] = await records();
    expect(one.value.calls).toEqual([
      { purpose: 'draft_note', ms: 7, ok: true },
      { purpose: 'draft_note', ms: 7, ok: true, reAsk: 'verdict' },
    ]);
  });

  test('an unusable reply is recorded with the provider\'s reason and its issues, and no text', async () => {
    const bad: ScriptEntry = { purpose: 'read_answer', reply: { nope: 'SECRETWORDONE' } };
    const cut: ScriptEntry = { purpose: 'read_answer', reply: { fail: 'truncated' } };
    const w = watch(new ScriptedProvider([bad, cut, { purpose: 'read_answer', reply: { verdict: 'fine' } }]));
    await structuredWithRetry(w.provider, req);
    await w.done();
    const [one] = await records();
    expect(one.value.calls).toEqual([
      { purpose: 'read_answer', ms: 7, ok: false, reason: 'unusable', issues: [{ path: 'verdict', code: 'invalid_type' }] },
      { purpose: 'read_answer', ms: 7, ok: false, reason: 'truncated', reAsk: 'unusable reply' },
      { purpose: 'read_answer', ms: 7, ok: true, reAsk: 'cut off' },
    ]);
  });

  test('the record holds no word of a prompt, a reply or a learner\'s answer', async () => {
    const LEARNER = 'LEARNERMARKERQUILL';
    const REPLY = 'REPLYMARKERBRAMBLE';
    const PROMPT = 'PROMPTMARKERTHISTLE';
    const inner = new ScriptedProvider([
      note(`This is strong. ${REPLY} one.`),
      note(`Specific work. ${REPLY} two.`),
      { purpose: 'read_answer', reply: { verdict: REPLY, extra: REPLY } },
      { purpose: 'read_answer', reply: { fail: 'timeout' } },
    ]);
    const w = watch(inner);
    await submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, `${LEARNER} my draft`, w.provider, 10);
    // A request whose own prompt carries a marker, answered by a schema-failing reply and then a failure.
    const withPrompt: StructuredRequest<{ verdict: string }> = { ...req, system: `${PROMPT} system`, user: `${PROMPT} user ${LEARNER}`, schema: z.object({ verdict: z.string().max(3) }) };
    const r1 = await w.provider.structured(withPrompt);
    const r2 = await w.provider.text({ purpose: 'acknowledge', system: PROMPT, user: LEARNER, maxTokens: 10 });
    await w.done();
    const raw = JSON.stringify((await records())[0].value);
    for (const word of [LEARNER, REPLY, PROMPT, 'sys', 'usr']) expect(raw).not.toContain(word);
    // The messages a provider gives for a failure are text of its own too, and are not kept.
    for (const r of [r1, r2]) if (!r.ok) expect(raw).not.toContain(r.message);
    // And the calls were made: the record is not empty for want of anything to say.
    expect(JSON.parse(raw).calls.length).toBe(4);
    expect(inner.calls.some((c) => c.user.includes(LEARNER))).toBe(true);
  });

  test('the schema\'s issues keep their path, code, limit and length, and nothing else', async () => {
    const long: ScriptEntry = { purpose: 'read_answer', reply: { verdict: 'LONGREPLYMARKER'.repeat(3) } };
    const w = watch(new ScriptedProvider([long]));
    await w.provider.structured({ ...req, schema: z.object({ verdict: z.string().max(5) }) });
    await w.done();
    const call = (await records())[0].value.calls[0];
    expect(call.ok).toBe(false);
    for (const issue of call.issues ?? []) expect(Object.keys(issue).every((k) => ['path', 'code', 'maximum', 'length'].includes(k))).toBe(true);
    expect(JSON.stringify(call)).not.toContain('LONGREPLYMARKER');
  });

  test('a reply refused for length alone passes through the wrapper whole, and its text is in no record of calls', async () => {
    const TEXT = 'LENGTHREPLYMARKERQUILL';
    const long: ScriptEntry = { purpose: 'read_answer', reply: { verdict: `${TEXT} ${TEXT} ${TEXT}` } };
    const inner = new ScriptedProvider([long]);
    const w = watch(inner);
    const r = await w.provider.structured({ ...req, schema: z.object({ verdict: z.string().max(5) }) });
    await w.done();
    // The caller gets the parsed reply on the result, as the provider made it (the record is not what carries it).
    expect(r).toMatchObject({ ok: false, reason: 'unusable', refusedForLength: { verdict: `${TEXT} ${TEXT} ${TEXT}` } });
    const raw = JSON.stringify((await records())[0].value);
    expect(raw).not.toContain(TEXT);
    expect(raw).toContain('too_big');
    expect(raw).not.toContain('refusedForLength');
  });

  test('a call that throws is recorded as failed, and the throw goes on to the caller', async () => {
    const boom: Provider = {
      id: 'scripted',
      model: 'm',
      listModels: async () => ({ ok: true, value: [] }),
      structured: async () => {
        throw new Error('THROWNMARKER');
      },
      text: async () => ({ ok: true, value: 'x' }),
    };
    const w = watch(boom);
    await expect(w.provider.structured(req)).rejects.toThrow('THROWNMARKER');
    await w.done();
    const raw = JSON.stringify((await records())[0].value);
    expect(JSON.parse(raw).calls).toEqual([{ purpose: 'read_answer', ms: 7, ok: false, reason: 'provider' }]);
    expect(raw).not.toContain('THROWNMARKER');
  });

  test('a re-ask is attached to the call made after it, once, and only a word of the closed list is kept', async () => {
    const w = watch(new ScriptedProvider([{ purpose: 'read_answer', reply: { verdict: 'a' } }, { purpose: 'read_answer', reply: { verdict: 'b' } }, { purpose: 'read_answer', reply: { verdict: 'c' } }]));
    w.provider.onReask?.('verdict');
    await w.provider.structured(req);
    await w.provider.structured(req);
    w.provider.onReask?.('A SENTENCE THAT QUOTES A REPLY' as never);
    await w.provider.structured(req);
    await w.done();
    const calls = (await records())[0].value.calls;
    expect(calls.map((c) => c.reAsk)).toEqual(['verdict', undefined, 'refused reply']);
  });

  test('the wrapper is the provider it wraps: its id, model and replies are the same, and it forwards the text and its stream', async () => {
    const inner = new ScriptedProvider([{ purpose: 'acknowledge', reply: 'Well put.' }]);
    const w = watch(inner);
    expect(w.provider.id).toBe(inner.id);
    expect(w.provider.model).toBe(inner.model);
    expect(await w.provider.listModels()).toEqual(await inner.listModels());
    const r: CallResult<string> = await w.provider.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 } satisfies TextRequest);
    expect(r).toEqual({ ok: true, value: 'Well put.' });
    expect(inner.calls).toHaveLength(1);
  });
});

describe('where it is kept', () => {
  test('the record is under its own keys and is not in the export', async () => {
    await store.saveSettings({ theme: 'lamplight' });
    const w = watchProvider({ store, provider: new ScriptedProvider([note('Specific work.')]), sessionId: 'sess-9', now: clock(5000) });
    await submitDraft({ ...startSession(s, 'guided', 1, 'sess-9'), stage: 'advise' }, s, 'my draft', w.provider, 10);
    await w.done();
    const [one, ...rest] = await records();
    expect(rest).toEqual([]);
    expect(one.key).toBe(`dev:calls:sess-9:5000`);
    expect(one.value).toMatchObject({ sessionId: 'sess-9', startedAt: 5000, provider: 'scripted', model: 'scripted' });
    expect(Object.keys(one.value).sort()).toEqual(['calls', 'model', 'provider', 'sessionId', 'startedAt']);
    expect((await store.getSettings()).theme).toBe('lamplight');
    expect(await store.exportAll()).not.toHaveProperty('devRecords');
    expect(JSON.stringify(await store.exportAll())).not.toContain('dev:calls:');
    expect(await store.devRecords('dev:attempts:')).toEqual([]);
    // Erase everything and Importing a file replace the whole settings store, so each takes these records too.
    await store.eraseAll();
    expect(await store.devRecords(DEV_CALLS_PREFIX)).toEqual([]);
  });

  test('importing a file removes the records too', async () => {
    await store.putDevRecord(`${DEV_CALLS_PREFIX}x:1`, { a: 1 });
    await store.importAll(await store.exportAll());
    expect(await store.devRecords(DEV_CALLS_PREFIX)).toEqual([]);
  });

  test('a reload is a new sitting with its own record, and a write that fails never touches the call', async () => {
    const a = watchProvider({ store, provider: new ScriptedProvider([note('one')]), sessionId: 'sess', now: clock(100) });
    await a.provider.structured({ ...req, purpose: 'draft_note', schema: z.object({ note: z.string() }) });
    const b = watchProvider({ store, provider: new ScriptedProvider([note('two')]), sessionId: 'sess', now: clock(900) });
    await b.provider.structured({ ...req, purpose: 'draft_note', schema: z.object({ note: z.string() }) });
    await Promise.all([a.done(), b.done()]);
    expect((await records()).map((r) => r.key)).toEqual(['dev:calls:sess:100', 'dev:calls:sess:900']);
    const failing = { ...store, putDevRecord: () => Promise.reject(new Error('disk full')) } as Store;
    const c = watchProvider({ store: failing, provider: new ScriptedProvider([note('three')]), sessionId: 'sess', now: clock() });
    const r = await c.provider.structured({ ...req, purpose: 'draft_note', schema: z.object({ note: z.string() }) });
    await c.done();
    expect(r).toEqual({ ok: true, value: { note: 'three' } });
  });

  test('its use is said once in the console, under its marker, so a bundler cannot keep the module without it', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    watch(new ScriptedProvider([]));
    expect(info).toHaveBeenCalledTimes(1);
    expect(String(info.mock.calls[0][0])).toContain(CALL_RECORD_MARKER);
  });
});
