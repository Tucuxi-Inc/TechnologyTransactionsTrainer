// A reply refused for a text over its limit, and for nothing else, is shown back to the model that wrote it (Task 44): the writing
// calls (the fit call, the situation, a point) ask again as they do after a refusal by the device's own checks, with the reply as
// shown, the head that says to keep everything else, and the length lines of Task 37. Where the reply does not fit the prompt's room
// the re-ask is the lines alone, and the attempt says so. A session's calls are asked again as before. Test content only; every
// text is made up.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { roomOf } from '@/engine/budget';
import {
  FEEDBACK_HEAD, generateScenario, lengthFeedback, lengthReask, REASK_HEAD, SHOWN_LEAD, shownPoint, shownSituation,
} from '@/engine/generate';
import type { Attempt, SituationReply, WrittenPoint } from '@/engine/generate';
import { SITUATION_LIMITS } from '@/engine/generate-shape';
import type { GeneratePlan } from '@/engine/picker';
import { openPoint, submitAnswer } from '@/engine/analyse';
import { startSession, toAnalyse } from '@/engine/session';
import { submitDraft } from '@/engine/advise';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import type { CallResult, Provider, StructuredRequest } from '@/provider/types';
import pin from '@/engine/fixtures/situation-before-context.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const clone = <T,>(x: T): T => structuredClone(x);
const ID = 'g-157';
const plan = pin.plans.guided as GeneratePlan;
const LINE = (field: string, length: number, limit: number, last: string) => `- ${field}: this was ${length} characters; the limit is ${limit}. ${last}`;
const good = (): ScriptEntry[] => [{ purpose: 'generate_scenario', reply }, ...points.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r }))];
/** A text of exactly `n` characters with single spaces (so the schema's tidy leaves its length alone). */
const plain = (n: number): string => 'zqxv '.repeat(Math.ceil(n / 5)).slice(0, n).replace(/ $/, 'x');
/** The re-ask that shows a reply: the first ask, then the conversation slot as `reaskText` fills it. */
const showing = (first: string, shown: string, ...lines: string[]) => [first, '', 'RECENT CONVERSATION', SHOWN_LEAD, shown, REASK_HEAD, ...lines].join('\n');
/** The re-ask that does not: the feedback lines alone, under their head. */
const alone = (first: string, ...lines: string[]) => [first, '', 'RECENT CONVERSATION', FEEDBACK_HEAD, ...lines].join('\n');
const POINT_ROOM = roomOf('conversation');
/**
 * (Task 45) A reply refused for length alone is first mended by a shortening call. These pins are of the fresh ask that follows when the
 * shortening did not mend it, so the shortening call here fails (its own tests are in generate-shorten.test.ts), and the asks counted
 * are the writing calls' own.
 */
const NO_SHORTENING: ScriptEntry[] = [{ purpose: 'shorten', reply: { fail: 'unusable' } }, { purpose: 'shorten', reply: { fail: 'unusable' } }];
const asks = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose !== 'shorten');

describe('a reply refused only for length is shown back', () => {
  test('a point refused for a text over its limit is shown back in its re-ask, with the lines that name each field', async () => {
    const bad: WrittenPoint = { ...clone(points[0]), reveal: plain(946), key: { ...points[0].key, label: plain(95) } };
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...NO_SHORTENING, ...good().slice(1)]);
    expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
    const [, first, second] = asks(p);
    expect(second.user).toBe(showing(first.user, shownPoint(bad),
      LINE("the first notice's label", 95, 80, 'Write it about a quarter shorter.'), LINE('the reveal', 946, 900, 'Write it about a tenth shorter.')));
    expect(second.system).toBe(first.system);
    // The reply and the lines fit the room, so the attempt says it showed the reply, and that it came after a refusal for length.
    expect(shownPoint(bad).length).toBeLessThan(POINT_ROOM);
    const point = attempts.filter((a) => a.step === 'point');
    expect(point[0]).toMatchObject({ ok: false, reason: 'unusable' });
    expect(point[1]).toMatchObject({ shown: true, afterLength: true });
    expect(point[0]).not.toHaveProperty('shown');
    expect(point[0]).not.toHaveProperty('afterLength');
  });

  test('a situation refused for a text over its limit is shown back in its re-ask', async () => {
    const bad = { ...clone(reply), ask: { text: plain(460) } };
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...NO_SHORTENING, ...good()]);
    expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
    const [first, second] = asks(p);
    expect(second.user).toBe(showing(first.user, shownSituation(bad), LINE("the ask's text", 460, SITUATION_LIMITS.ask, 'Write it about a tenth shorter.')));
    expect(attempts.filter((a) => a.step === 'situation')[1]).toMatchObject({ shown: true, afterLength: true });
  });

  test('a fit reply refused for a value over its limit is shown back in its re-ask', async () => {
    const fitPlan = fitDuePlan();
    const p = new ScriptedProvider([{ purpose: 'fit', reply: { deal_type: plain(260), topic: 'x' } }, ...NO_SHORTENING, { purpose: 'fit', reply: { deal_type: 'data licensing deal', topic: 'x' } }, ...good()]);
    const attempts: Attempt[] = [];
    await generateScenario(p, fitPlan, content, ID, { onAttempt: (a) => attempts.push(a) });
    const fits = p.calls.filter((c) => c.purpose === 'fit');
    expect(fits.length).toBeGreaterThanOrEqual(2);
    expect(fits[1].user).toBe([fits[0].user, '', 'RECENT CONVERSATION', SHOWN_LEAD, JSON.stringify({ deal_type: plain(260), topic: 'x' }), REASK_HEAD,
      LINE("the reply's deal_type", 260, 200, 'Write it about a third shorter.')].join('\n'));
    expect(attempts.filter((a) => a.step === 'fit')[1]).toMatchObject({ shown: true, afterLength: true });
  });
});

/** A plan that is due a fit call: one point that does less, with a context. */
function fitDuePlan(): GeneratePlan {
  return {
    ...plan,
    level: 'supported',
    context: { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' },
    targets: plan.targets.map((t, i) => (i === 1
      ? { ...t, depth: { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false } as NonNullable<GeneratePlan['targets'][number]['depth']> }
      : { ...t })),
  };
}

describe('a reply that is not refused for length alone is not shown back', () => {
  test('a reply refused for a missing key, or for a length and a missing key, is asked for again as before', async () => {
    const lacking = (() => { const { reveal: _gone, ...rest } = clone(points[0]); return rest; })();
    for (const bad of [lacking, { ...lacking, key: { ...points[0].key, label: plain(95) } }]) {
      const attempts: Attempt[] = [];
      const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...good().slice(1)]);
      expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
      const [, first, second] = p.calls;
      expect(second.user).not.toContain(SHOWN_LEAD);
      expect(second.user).not.toContain(REASK_HEAD);
      // Today's re-ask: nothing where there is no length to name (the ask again unchanged), the length lines alone where there is.
      const named = 'key' in bad && bad.key.label.length === 95;
      expect(second.user).toBe(named ? alone(first.user, LINE("the first notice's label", 95, 80, 'Write it about a quarter shorter.')) : first.user);
      for (const a of attempts.filter((x) => x.step === 'point')) expect(a).not.toHaveProperty('shown');
    }
  });

  test('a wrong kind beside a length is not shown back', async () => {
    const bad = { ...clone(points[0]), reveal: plain(946), key: { label: 7, text: 'x' } };
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...good().slice(1)]);
    await generateScenario(p, plan, content, ID);
    expect(p.calls[2].user).not.toContain(SHOWN_LEAD);
    expect(p.calls[2].user).not.toContain(plain(946));
  });

  test('a list with too many items, which is a length of another kind, is not shown back', async () => {
    const bad = { ...clone(reply), advise: { ...reply.advise, good_points: Array.from({ length: 12 }, () => 'a good point') } };
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...good()]);
    await generateScenario(p, plan, content, ID);
    expect(p.calls[1].user).not.toContain(SHOWN_LEAD);
    expect(p.calls[1].user).toBe(p.calls[0].user);
  });

  /** A provider whose structured replies are the results given, in order; every other call a scripted one. */
  const giving = (results: CallResult<never>[], inner: Provider): { provider: Provider; asked: StructuredRequest<unknown>[] } => {
    const asked: StructuredRequest<unknown>[] = [];
    let n = 0;
    return {
      asked,
      provider: {
        ...inner, id: inner.id, model: inner.model,
        listModels: () => inner.listModels(), text: (r) => inner.text(r),
        structured: async <T,>(r: StructuredRequest<T>) => {
          if (r.purpose !== 'generate_point') return inner.structured(r);
          asked.push(r as StructuredRequest<unknown>);
          return n < results.length ? (results[n++] as CallResult<T>) : inner.structured(r);
        },
      },
    };
  };

  test('a reply that did not parse is not shown back', async () => {
    const unusable: CallResult<never> = { ok: false, reason: 'unusable', message: 'The model replied, but not in a form this app could use.' };
    const { provider, asked } = giving([unusable], new ScriptedProvider([good()[0], ...good().slice(1)]));
    await generateScenario(provider, plan, content, ID);
    expect(asked[1].user).toBe(asked[0].user);
    expect(asked[1].user).not.toContain(SHOWN_LEAD);
  });

  test('a refusal that names lengths but carries no reply is not shown back, and the lines stand alone', async () => {
    // A provider that gave the issues and not the reply (for instance a reply that was fenced and left): nothing is made up to show.
    const issues = [{ path: 'reveal', code: 'too_big', maximum: 900, length: 946 }];
    const unusable: CallResult<never> = { ok: false, reason: 'unusable', message: 'x', issues };
    const { provider, asked } = giving([unusable], new ScriptedProvider(good()));
    await generateScenario(provider, plan, content, ID);
    expect(asked[1].user).toBe(alone(asked[0].user, LINE('the reveal', 946, 900, 'Write it about a tenth shorter.')));
  });
});

describe('where the reply does not fit the room', () => {
  test('the re-ask is the lines alone and the attempt says so', async () => {
    // A reveal three times its limit: the reply as shown is longer than the conversation slot.
    const bad: WrittenPoint = { ...clone(points[0]), reveal: plain(3000) };
    expect(shownPoint(bad).length).toBeGreaterThan(POINT_ROOM);
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...NO_SHORTENING, ...good().slice(1)]);
    expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
    const [, first, second] = asks(p);
    expect(second.user).toBe(alone(first.user, LINE('the reveal', 3000, 900, 'Write it less than half as long.')));
    expect(second.user).not.toContain(plain(3000).slice(0, 40));
    const point = attempts.filter((a) => a.step === 'point');
    expect(point[1]).toMatchObject({ afterLength: true });
    expect(point[1]).not.toHaveProperty('shown');
  });

  test('the whole fits the room at its limit and not one character over', () => {
    const issues = [{ path: 'reveal', code: 'too_big', maximum: 900, length: 946 }];
    const failure = { ok: false as const, reason: 'unusable' as const, message: 'x', issues, refusedForLength: { any: 'thing' } };
    const lines = [LINE('the reveal', 946, 900, 'Write it about a tenth shorter.')];
    const fixed = [SHOWN_LEAD, REASK_HEAD, ...lines].join('\n').length + 1;
    const room = 2400;
    const exact = 'a'.repeat(room - fixed);
    const at = lengthReask('point', failure, () => exact, room);
    expect(at).toEqual({ text: [SHOWN_LEAD, exact, REASK_HEAD, ...lines].join('\n'), shown: true });
    expect(at!.text.length).toBe(room);
    const over = lengthReask('point', failure, () => `${exact}a`, room);
    expect(over).toEqual({ text: [FEEDBACK_HEAD, ...lines].join('\n'), shown: false });
  });

  test('the lines are what they are today where the reply cannot be shown, cut to the room as before', () => {
    const issues = Array.from({ length: 3 }, (_, i) => ({ path: 'brief', code: 'too_big', maximum: 900, length: 1000 + i }));
    const failure = { ok: false as const, reason: 'unusable' as const, message: 'x', issues, refusedForLength: {} };
    const out = lengthReask('situation', failure, () => 'a'.repeat(5000), 280);
    expect(out!.shown).toBe(false);
    expect(out!.text.length).toBeLessThanOrEqual(280);
    expect(out!.text.startsWith(FEEDBACK_HEAD)).toBe(true);
    // Fewer lines than the three named: the last ones went to fit the room, as before.
    expect(out!.text.split('\n').length).toBeLessThan(4);
    expect(out!.text).toBe(lengthFeedback('situation', issues, 280));
  });

  test('a way of showing that throws shows nothing and the lines stand alone', () => {
    const failure = { ok: false as const, reason: 'unusable' as const, message: 'x', issues: [{ path: 'reveal', code: 'too_big', maximum: 900, length: 946 }], refusedForLength: {} };
    const out = lengthReask('point', failure, () => { throw new Error('a field is missing'); }, 2400);
    expect(out).toEqual({ text: [FEEDBACK_HEAD, LINE('the reveal', 946, 900, 'Write it about a tenth shorter.')].join('\n'), shown: false });
  });
});

describe('what is shown is the model\'s own reply to that same call and nothing else', () => {
  test('the shown reply is that call\'s own: no other call\'s reply, no learner text, and the final failure carries none', async () => {
    const MARK1 = 'FIRSTPOINTMARKER';
    const MARK2 = 'SECONDPOINTMARKER';
    const bad1: WrittenPoint = { ...clone(points[0]), reveal: `${MARK1} ${plain(940)}` };
    const bad2: WrittenPoint = { ...clone(points[1]), reveal: `${MARK2} ${plain(940)}` };
    const p = new ScriptedProvider([good()[0], ...NO_SHORTENING, ...NO_SHORTENING, { purpose: 'generate_point', reply: bad1 }, { purpose: 'generate_point', reply: points[0] }, { purpose: 'generate_point', reply: bad2 }, { purpose: 'generate_point', reply: points[1] }, ...good().slice(3)]);
    expect((await generateScenario(p, plan, content, ID)).ok).toBe(true);
    const pointCalls = p.calls.filter((c) => c.purpose === 'generate_point');
    // call 1 is the first ask for point 1, call 2 its re-ask: it shows point 1's reply
    expect(pointCalls[1].user).toContain(MARK1);
    expect(pointCalls[1].user).not.toContain(MARK2);
    // the first ask for point 2 (call 3) carries nothing of the refused reply; its re-ask (call 4) shows point 2's own
    expect(pointCalls[2].user).not.toContain(MARK1);
    expect(pointCalls[3].user).toContain(MARK2);
    expect(pointCalls[3].user).not.toContain(MARK1);
    // the situation's calls carry neither
    for (const c of p.calls.filter((x) => x.purpose === 'generate_scenario')) expect(c.user).not.toContain('MARKER');
    // and what is shown is exactly the block told, nothing around it
    expect(bad1.reveal.length).toBe(957);
    expect(pointCalls[1].user).toBe(showing(pointCalls[0].user, shownPoint(bad1), LINE('the reveal', 957, 900, 'Write it about a fifth shorter.')));
    expect(p.calls.every((c) => !c.system.includes('MARKER'))).toBe(true);
  });

  test('a refusal that ends the writing hands back no parsed reply', async () => {
    const bad: WrittenPoint = { ...clone(points[0]), reveal: plain(946) };
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { ...clone(reply), ask: { text: plain(460) } } }, { purpose: 'generate_scenario', reply: { ...clone(reply), ask: { text: plain(461) } } }, { purpose: 'generate_scenario', reply: { ...clone(reply), ask: { text: plain(462) } } }, ...good(), { purpose: 'generate_point', reply: bad }]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain('refusedForLength');
    expect(JSON.stringify(r)).not.toContain(plain(460).slice(0, 30));
  });
});

describe("a session's calls are asked again as before", () => {
  const s = content.scenario('friday-signature');

  test('a note refused for length alone is asked for again with the same ask, and nothing of it is shown', async () => {
    const note = (text: string): ScriptEntry => ({ purpose: 'draft_note', reply: { note: text } });
    const p = new ScriptedProvider([note('LONGNOTEMARKER'.repeat(200)), note('LONGNOTEMARKER'.repeat(200)), note('LONGNOTEMARKER'.repeat(200))]);
    const r = await submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, 'my draft', p, 10);
    expect(r.couldNotAssess).toBe(true);
    expect(p.calls).toHaveLength(1 + MAX_REASKS);
    for (const c of p.calls) expect(c).toEqual(p.calls[0]);
    for (const c of p.calls) expect(c.user).not.toContain('LONGNOTEMARKER');
  });

  test("the reader's reply refused for length alone is asked for again with the same ask, and nothing of it is shown", async () => {
    const long = 'LONGQUOTEMARKER'.repeat(200);
    const bad: ScriptEntry = { purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: long }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'novice' } };
    const p = new ScriptedProvider([bad, bad, bad]);
    const open = openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
    await submitAnswer(open, content, 'It is fine to sign.', p, 5);
    const reads = p.calls.filter((c) => c.purpose === 'read_answer');
    expect(reads.length).toBeGreaterThanOrEqual(2);
    for (const c of reads) expect(c).toEqual(reads[0]);
    for (const c of reads) expect(c.user).not.toContain('LONGQUOTEMARKER');
  });
});

describe('only a re-ask that followed a length-alone refusal is counted as one', () => {
  const afterLengths = (attempts: Attempt[], step: Attempt['step']) => attempts.filter((a) => a.step === step).map((a) => a.afterLength === true);

  test('a re-ask after a length beside a missing key is not counted as a length re-ask', async () => {
    const lacking = (() => { const { reveal: _gone, ...rest } = clone(points[0]); return rest; })();
    const bad = { ...lacking, key: { ...points[0].key, label: plain(95) } };
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...good().slice(1)]);
    expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
    // The re-ask names the length alone (as before), and it is not a re-ask after a refusal for length alone.
    expect(p.calls[2].user).toContain(LINE("the first notice's label", 95, 80, 'Write it about a quarter shorter.'));
    expect(afterLengths(attempts, 'point').some(Boolean)).toBe(false);
  });

  test('an unchanged resend after a reply that did not parse is not counted', async () => {
    const bad: WrittenPoint = { ...clone(points[0]), reveal: plain(946) };
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...NO_SHORTENING, { purpose: 'generate_point', reply: { fail: 'unusable' } }, ...good().slice(1)]);
    expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
    const [, first, second, third] = asks(p);
    // The third ask is the second sent again, after a reply that did not parse: it is not a re-ask after a refusal for length.
    expect(third.user).toBe(second.user);
    expect(second.user).toContain(SHOWN_LEAD);
    expect(first.user).not.toBe(second.user);
    expect(afterLengths(attempts, 'point').slice(0, 3)).toEqual([false, true, false]);
  });

  test('a re-ask after a length-alone refusal is counted once, shown or not shown', async () => {
    for (const [reveal, shown] of [[plain(946), true], [plain(3000), false]] as const) {
      const bad: WrittenPoint = { ...clone(points[0]), reveal };
      const attempts: Attempt[] = [];
      const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...NO_SHORTENING, ...good().slice(1)]);
      expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
      expect(afterLengths(attempts, 'point').filter(Boolean)).toHaveLength(1);
      expect(attempts.filter((a) => a.step === 'point' && a.afterLength).map((a) => a.shown === true)).toEqual([shown]);
    }
  });

  test('a fit re-ask after a refusal for length beside another fault is not counted', async () => {
    const fitPlan = fitDuePlan();
    const p = new ScriptedProvider([{ purpose: 'fit', reply: { deal_type: plain(260), topic: 7 } }, { purpose: 'fit', reply: { deal_type: 'data licensing deal', topic: 'x' } }, ...good()]);
    const attempts: Attempt[] = [];
    await generateScenario(p, fitPlan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(attempts.filter((a) => a.step === 'fit').some((a) => a.afterLength)).toBe(false);
  });
});

describe("a session's failed call carries no refused reply", () => {
  test('the last failed result of a session call has no refusedForLength, and nothing of the refused text', async () => {
    const { structuredWithRetry } = await import('@/provider/retry');
    const { z } = await import('zod');
    const limited = z.object({ verdict: z.string().max(5) });
    const long = { purpose: 'read_answer' as const, reply: { verdict: 'LONGVERDICTMARKER' } };
    // A call that gives no way to ask again (every session call) returns its failure without the parsed reply.
    const p = new ScriptedProvider([long, long, long]);
    const r = await structuredWithRetry(p, { purpose: 'read_answer', system: 's', user: 'u', schema: limited, maxTokens: 100 });
    expect(r).toMatchObject({ ok: false, reason: 'unusable', issues: [{ path: 'verdict', code: 'too_big', maximum: 5 }] });
    expect('refusedForLength' in r).toBe(false);
    expect(JSON.stringify(r)).not.toContain('LONGVERDICTMARKER');
  });

  test('the retry wrapper strips the parsed reply from a failure it returns to a caller that has a reask check but no way to ask again with the reply', async () => {
    const long = 'LONGNOTEMARKER'.repeat(200);
    const p = new ScriptedProvider([1, 2, 3].map((): ScriptEntry => ({ purpose: 'draft_note', reply: { note: long } })));
    const { structuredWithRetry } = await import('@/provider/retry');
    const { z } = await import('zod');
    const r = await structuredWithRetry(p, { purpose: 'draft_note', system: 's', user: 'u', schema: z.object({ note: z.string().max(100) }), maxTokens: 100 }, () => false);
    expect(r.ok === false && 'refusedForLength' in r).toBe(false);
  });
});
