import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { ScriptedProvider } from './scripted';
import { MAX_REASKS, MAX_TRUNCATION_REASKS, structuredWithRetry } from './retry';
import type { FailReason, StructuredRequest } from './types';

const schema = z.object({ verdict: z.string() });
const req: StructuredRequest<{ verdict: string }> = {
  purpose: 'read_answer',
  system: 's',
  user: 'u',
  schema,
  maxTokens: 100,
};
const bad = { purpose: 'read_answer' as const, reply: { nope: 1 } };
const good = { purpose: 'read_answer' as const, reply: { verdict: 'ok' } };

describe('structuredWithRetry', () => {
  test('an unusable reply is asked for again, twice at most, then reported', async () => {
    const p = new ScriptedProvider([bad, bad, bad, good]);
    const r = await structuredWithRetry(p, req);
    // The scripted provider's unusable result carries the schema's issues, as a real provider's does (a missing key here).
    expect(r).toEqual({ ok: false, reason: 'unusable', message: expect.any(String), issues: [{ path: 'verdict', code: 'invalid_type' }] });
    expect(p.calls).toHaveLength(1 + MAX_REASKS);
    expect(p.calls).toHaveLength(3);
  });

  test('the retry wrapper hands a length-alone refusal to reviseUnusable with its parsed reply, and returns the last one unchanged', async () => {
    const long = { purpose: 'read_answer' as const, reply: { verdict: 'far too long a verdict' } };
    const limited: StructuredRequest<{ verdict: string }> = { ...req, schema: z.object({ verdict: z.string().max(5) }) };
    const p = new ScriptedProvider([long, long, long]);
    const seen: unknown[] = [];
    const r = await structuredWithRetry(p, limited, undefined, undefined, (ask, failure) => {
      seen.push(failure.refusedForLength);
      return ask;
    });
    expect(seen).toEqual([{ verdict: 'far too long a verdict' }, { verdict: 'far too long a verdict' }]);
    expect(r).toMatchObject({ ok: false, reason: 'unusable', refusedForLength: { verdict: 'far too long a verdict' } });
    // And a refusal that is not for length alone carries none, as a scripted reply is read as a real one is.
    const q = new ScriptedProvider([bad]);
    const other = await q.structured(req);
    expect(other.ok === false && 'refusedForLength' in other).toBe(false);
  });

  test('a usable reply on the third try is returned', async () => {
    const p = new ScriptedProvider([bad, bad, good]);
    const r = await structuredWithRetry(p, req);
    expect(r).toEqual({ ok: true, value: { verdict: 'ok' } });
    expect(p.calls).toHaveLength(3);
  });

  const cut = { purpose: 'read_answer' as const, reply: { fail: 'truncated' } };

  test('a truncated reply is asked for once more, marked so the provider can give it more room', async () => {
    const p = new ScriptedProvider([cut, good]);
    expect(await structuredWithRetry(p, req)).toEqual({ ok: true, value: { verdict: 'ok' } });
    expect(MAX_TRUNCATION_REASKS).toBe(1);
    expect(p.calls.map((c) => c.afterTruncation)).toEqual([undefined, true]);
  });

  test('a second truncated reply is reported as truncated, and nothing loops', async () => {
    const p = new ScriptedProvider([cut, cut, cut, good]);
    const r = await structuredWithRetry(p, req);
    expect(r).toMatchObject({ ok: false, reason: 'truncated' });
    expect(p.calls).toHaveLength(2);
  });

  test('unusable and truncated replies each keep to their own limit', async () => {
    const p = new ScriptedProvider([bad, cut, bad, cut, bad, good]);
    const r = await structuredWithRetry(p, req);
    // 1 ask + 2 unusable re-asks + 1 truncated re-ask; the second truncated reply ends it.
    expect(r).toMatchObject({ ok: false, reason: 'truncated' });
    expect(p.calls).toHaveLength(4);
  });

  test('a cancelled call is not asked again', async () => {
    const ctrl = new AbortController();
    const p = new ScriptedProvider([{ purpose: 'read_answer', reply: { hang: true } }, good]);
    const pending = structuredWithRetry(p, { ...req, signal: ctrl.signal });
    ctrl.abort();
    expect(await pending).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(p.calls).toHaveLength(1);
  });

  test.each<FailReason>(['auth', 'rate_limit', 'network', 'refused', 'timeout', 'provider'])(
    '%s is not retried',
    async (reason) => {
      const p = new ScriptedProvider([
        { purpose: 'read_answer', reply: { fail: reason } },
        good,
      ]);
      const r = await structuredWithRetry(p, req);
      expect(r).toMatchObject({ ok: false, reason });
      expect(p.calls).toHaveLength(1);
    },
  );

  test('a value the caller asks to re-ask is asked again within MAX_REASKS, shared with unusable replies, then returned as it is', async () => {
    const no = { purpose: 'read_answer' as const, reply: { verdict: 'no' } };
    const reask = (v: { verdict: string }) => v.verdict === 'no';
    // Re-asked twice, then the third value is returned for the caller to judge.
    const p1 = new ScriptedProvider([no, no, no, good]);
    expect(await structuredWithRetry(p1, req, reask)).toEqual({ ok: true, value: { verdict: 'no' } });
    expect(p1.calls).toHaveLength(1 + MAX_REASKS);
    // A good value on a re-ask ends it.
    const p2 = new ScriptedProvider([no, good, no]);
    expect(await structuredWithRetry(p2, req, reask)).toEqual({ ok: true, value: { verdict: 'ok' } });
    expect(p2.calls).toHaveLength(2);
    // An unusable reply and a re-asked value draw on the same two re-asks.
    const p3 = new ScriptedProvider([bad, no, no, good]);
    expect(await structuredWithRetry(p3, req, reask)).toEqual({ ok: true, value: { verdict: 'no' } });
    expect(p3.calls).toHaveLength(3);
    const p4 = new ScriptedProvider([no, bad, bad, good]);
    expect(await structuredWithRetry(p4, req, reask)).toMatchObject({ ok: false, reason: 'unusable' });
    expect(p4.calls).toHaveLength(3);
    // Without the predicate every usable value is final.
    const p5 = new ScriptedProvider([no, good]);
    expect(await structuredWithRetry(p5, req)).toEqual({ ok: true, value: { verdict: 'no' } });
    expect(p5.calls).toHaveLength(1);
  });

  test('with revise, a value asked for again is asked for with the revised request; without it, with the same request; the count is unchanged', async () => {
    const no = { purpose: 'read_answer' as const, reply: { verdict: 'no' } };
    const reask = (v: { verdict: string }) => v.verdict === 'no';
    const revise = (r: StructuredRequest<{ verdict: string }>, v: { verdict: string }) => ({ ...r, user: `${r.user} (last: ${v.verdict})` });
    // Revised from the request as first given, each time; the re-asks stay at MAX_REASKS.
    const p1 = new ScriptedProvider([no, no, no, good]);
    expect(await structuredWithRetry(p1, req, reask, revise)).toEqual({ ok: true, value: { verdict: 'no' } });
    expect(p1.calls.map((c) => c.user)).toEqual(['u', 'u (last: no)', 'u (last: no)']);
    expect(p1.calls).toHaveLength(1 + MAX_REASKS);
    // Without revise, the same request is asked again.
    const p2 = new ScriptedProvider([no, no, no, good]);
    await structuredWithRetry(p2, req, reask);
    expect(p2.calls.map((c) => c.user)).toEqual(['u', 'u', 'u']);
    // A reply that does not parse after a revised ask is asked for with the revised request.
    const p3 = new ScriptedProvider([no, bad, good]);
    expect(await structuredWithRetry(p3, req, reask, revise)).toEqual({ ok: true, value: { verdict: 'ok' } });
    expect(p3.calls.map((c) => c.user)).toEqual(['u', 'u (last: no)', 'u (last: no)']);
    // Revise is used only for a value the caller asked to re-ask.
    let revised = 0;
    const p4 = new ScriptedProvider([bad, good]);
    await structuredWithRetry(p4, req, reask, (r) => (revised++, r));
    expect(revised).toBe(0);
    expect(p4.calls.map((c) => c.user)).toEqual(['u', 'u']);
  });

  test('a revised ask after a truncated one keeps afterTruncation, and carries the revision', async () => {
    const no = { purpose: 'read_answer' as const, reply: { verdict: 'no' } };
    const reask = (v: { verdict: string }) => v.verdict === 'no';
    const revise = (r: StructuredRequest<{ verdict: string }>, v: { verdict: string }) => ({ ...r, user: `${r.user} (last: ${v.verdict})` });
    const p = new ScriptedProvider([cut, no, good]);
    expect(await structuredWithRetry(p, req, reask, revise)).toEqual({ ok: true, value: { verdict: 'ok' } });
    expect(p.calls.map((c) => [c.user, c.afterTruncation])).toEqual([['u', undefined], ['u', true], ['u (last: no)', true]]);
    // With no truncation before it, a revised ask is not marked.
    const q = new ScriptedProvider([no, good]);
    await structuredWithRetry(q, req, reask, revise);
    expect(q.calls.map((c) => [c.user, c.afterTruncation])).toEqual([['u', undefined], ['u (last: no)', undefined]]);
  });

  test('no default value is ever produced', async () => {
    const r = await structuredWithRetry(new ScriptedProvider([bad, bad, bad]), req);
    expect(r.ok).toBe(false);
    expect('value' in r).toBe(false);
  });
});

describe('ScriptedProvider', () => {
  test('lists one model and records calls', async () => {
    const p = new ScriptedProvider([{ purpose: 'acknowledge', reply: 'Noted.' }]);
    expect(await p.listModels()).toEqual({ ok: true, value: [{ id: 'scripted', name: 'Scripted' }] });
    const seen: string[] = [];
    const r = await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10, onText: (d) => seen.push(d) });
    expect(r).toEqual({ ok: true, value: 'Noted.' });
    expect(seen).toEqual(['Noted.']);
    expect(p.calls).toEqual([{ purpose: 'acknowledge', system: 's', user: 'u' }]);
  });

  test('an exhausted script returns a provider failure instead of throwing', async () => {
    const p = new ScriptedProvider([]);
    const r = await p.structured(req);
    expect(r).toEqual({ ok: false, reason: 'provider', message: 'script exhausted for read_answer' });
    expect(p.calls).toHaveLength(1);
  });

  test('replies are consumed in order per purpose', async () => {
    const p = new ScriptedProvider([
      { purpose: 'read_answer', reply: { verdict: 'a' } },
      { purpose: 'match_fact', reply: { verdict: 'm' } },
      { purpose: 'read_answer', reply: { verdict: 'b' } },
    ]);
    const m = await p.structured({ ...req, purpose: 'match_fact' });
    const a = await p.structured(req);
    const b = await p.structured(req);
    expect([m, a, b]).toEqual([
      { ok: true, value: { verdict: 'm' } },
      { ok: true, value: { verdict: 'a' } },
      { ok: true, value: { verdict: 'b' } },
    ]);
  });
});
