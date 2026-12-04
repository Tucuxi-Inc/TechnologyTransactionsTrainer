// A reply refused for a text over its limit, and for nothing else, is mended by a call that shortens those texts and nothing else
// (Task 45): the fit call, the situation and a point take the same road. The model is shown only its own over-long texts, each with its
// field's name, its limit and how much shorter it must be; what it returns is put in place whole or not at all, and the whole reply is
// then checked as any reply is. Two shortening calls at most for one refused reply; then the fresh ask of Task 44. A session's calls
// are untouched. Test content only; every text is made up.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { testContent } from '@/test-content';
import { generateScenario, lengthReask, SHORTER_BANDS, shorterPhrase, shorterSentence, shownPoint, REASK_HEAD, SHOWN_LEAD, FEEDBACK_HEAD } from '@/engine/generate';
import type { Attempt, SituationReply, WrittenPoint } from '@/engine/generate';
import { roomOf } from '@/engine/budget';
import {
  MAX_SHORTENINGS, SHORTEN_HEADING, SHORTEN_INSTRUCTIONS, SHORTEN_MAX_TOKENS, SHORTEN_ROLE, SHORTEN_SHAPE, SHORTEN_TEXT_CAP, shortenPrompt,
  ShortenReplySchema, TARGET_SIXTHS, targetOf, wordsOf,
} from '@/engine/shorten';
import type { GeneratePlan } from '@/engine/picker';
import { watchProvider } from '@/dev/call-record';
import { openPoint, submitAnswer } from '@/engine/analyse';
import { startSession, toAnalyse } from '@/engine/session';
import { submitDraft } from '@/engine/advise';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import pin from '@/engine/fixtures/situation-before-context.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const clone = <T,>(x: T): T => structuredClone(x);
const ID = 'g-157';
const plan = pin.plans.guided as GeneratePlan;
const good = (): ScriptEntry[] => [{ purpose: 'generate_scenario', reply }, ...points.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r }))];
/** A text of exactly `n` characters with single spaces (so the schema's tidy leaves its length alone). */
const plain = (n: number): string => 'zqxv '.repeat(Math.ceil(n / 5)).slice(0, n).replace(/ $/, 'x');
const shorten = (...texts: { field: string; text: string }[]): ScriptEntry => ({ purpose: 'shorten', reply: { texts } });
const block = (field: string, limit: number, length: number, target: number, words: number, text: string) =>
  `- field: ${field}. Limit: ${limit} characters. This is ${length}. Write it in at most ${target} characters (about ${words} words).\n${text}`;
const asked = (...blocks: string[]) => [SHORTEN_HEADING, ...blocks].join('\n');
const purposes = (p: ScriptedProvider) => p.calls.map((c) => c.purpose);
const bad = (patch: Partial<WrittenPoint>): WrittenPoint => ({ ...clone(points[0]), ...patch });
const O = points[0];
/** The text with made-up words after it, `n` characters in all. */
const pad = (original: string, n: number): string => `${original} ${plain(n - original.length - 1)}`;
const run = (p: ScriptedProvider, attempts: Attempt[] = [], what: GeneratePlan = plan) => generateScenario(p, what, content, ID, { onAttempt: (a) => attempts.push(a) });
const pointAttempts = (a: Attempt[]) => a.filter((x) => x.step === 'point');

describe('the words told to the model', () => {
  test('the instructions and the shape are exactly the ones agreed', () => {
    expect(SHORTEN_INSTRUCTIONS).toBe(
      "Some texts of a reply you wrote for a training scenario are longer than they may be. Shorten those texts and nothing else. Keep each text's meaning, and keep its facts, names and figures: cut words; do not write something new and do not add anything. Each text below is given with its field's name, its limit, its length now and the length to write it in.",
    );
    expect(SHORTEN_SHAPE).toBe(
      'Reply with JSON only, in exactly this shape: { "texts": [ { "field": "<the field\'s name, exactly as given below>", "text": "<the shorter text>" } ] }, with one entry for each text below, in the same order, and no other entry.',
    );
    expect(SHORTEN_ROLE).toBe(`${SHORTEN_INSTRUCTIONS}\n\n${SHORTEN_SHAPE}`);
    expect(SHORTEN_HEADING).toBe('TEXTS TO SHORTEN');
  });

  test('the target is five sixths of the limit down to a multiple of 10, and the words are the characters over 6.5 down to a multiple of 5, at least 5', () => {
    for (const [limit, target] of [[900, 750], [600, 500], [300, 250], [200, 160], [80, 60], [440, 360], [120, 100]] as const) expect(targetOf(limit)).toBe(target);
    for (const [chars, words] of [[750, 115], [500, 75], [250, 35], [160, 20], [60, 5], [900, 135], [600, 90], [300, 45], [200, 30], [10, 5]] as const) expect(wordsOf(chars)).toBe(words);
    expect(TARGET_SIXTHS).toBe(5);
  });

  test('the block names the target in characters and words, from the limit alone, and the fraction phrases stay for the fresh re-ask', () => {
    for (const [length, limit, line] of [
      [946, 900, 'This is 946. Write it in at most 750 characters (about 115 words).'],
      [95, 80, 'This is 95. Write it in at most 60 characters (about 5 words).'],
      [260, 200, 'This is 260. Write it in at most 160 characters (about 20 words).'],
    ] as const) {
      const item = shortenPrompt([{ path: 'reveal', field: 'the reveal', limit, length, text: 'x' }]);
      expect(item.user).toBe(`${SHORTEN_HEADING}\n- field: the reveal. Limit: ${limit} characters. ${line}\nx`);
    }
    // The fresh re-ask after a length refusal still says a fraction.
    expect(shorterSentence(946, 900)).toBe('Write it about a tenth shorter.');
    expect(shorterPhrase(1190, 900)).toBe('about a third shorter');
    expect(SHORTER_BANDS.length).toBe(5);
  });

  test('a mended text is accepted at the real limit, not at the target', async () => {
    const run1 = async (text: string) => {
      const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ reveal: pad(O.reveal, 946) }) }, shorten({ field: 'the reveal', text }), ...good().slice(1)]);
      const attempts: Attempt[] = [];
      await run(p, attempts);
      return pointAttempts(attempts)[0].shortened;
    };
    // exactly at the limit; over the target (750) and under the limit
    expect(await run1(plain(900))).toMatchObject({ within: 1 });
    expect(await run1(plain(800))).toMatchObject({ within: 1 });
    // over the limit: still too long
    expect(await run1(plain(901))).not.toHaveProperty('within', 1);
  });

  test('the reply shape holds a generous cap only, never the field limits', () => {
    expect(ShortenReplySchema.safeParse({ texts: [{ field: 'the reveal', text: 'a'.repeat(SHORTEN_TEXT_CAP) }] }).success).toBe(true);
    expect(ShortenReplySchema.safeParse({ texts: [{ field: 'the reveal', text: 'a'.repeat(SHORTEN_TEXT_CAP + 1) }] }).success).toBe(false);
    expect(SHORTEN_TEXT_CAP).toBeGreaterThan(900);
    for (const bad of [{}, { texts: 'x' }, { texts: [{ field: 'f' }] }, { texts: [{ text: 't' }] }, { texts: [] }]) expect(ShortenReplySchema.safeParse(bad).success).toBe(false);
    expect(z.toJSONSchema(ShortenReplySchema)).toBeTruthy();
    expect(SHORTEN_MAX_TOKENS).toBeGreaterThan(0);
  });
});

describe('a reply refused for length alone is mended by a shortening call and kept, with no fresh ask', () => {
  test('a point: one shortening call, the mended reply is kept, and the point is not asked for again', async () => {
    const long = bad({ reveal: pad(O.reveal, 946) });
    const shorter = O.reveal;
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: long }, shorten({ field: 'the reveal', text: shorter }), ...good().slice(2)]);
    const r = await run(p, attempts);
    expect(r.ok).toBe(true);
    // The point was asked once: no fresh ask followed.
    expect(purposes(p).filter((x) => x === 'generate_point')).toHaveLength(points.length);
    expect(purposes(p).filter((x) => x === 'shorten')).toHaveLength(1);
    if (r.ok) expect(r.value.scenario.points[0].reveal).toBe(shorter);
    const first = pointAttempts(attempts)[0];
    expect(first).toMatchObject({ ok: true, shortened: { calls: 1, failed: 0, within: 1 } });
    expect(first).not.toHaveProperty('afterLength');
    expect(first.shortened).not.toHaveProperty('fell');
  });

  test('the situation, a point and the fit call take the same road', async () => {
    // the situation
    const sAttempts: Attempt[] = [];
    const sp = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { ...clone(reply), ask: { text: pad(reply.ask.text, 460) } } }, shorten({ field: "the ask's text", text: reply.ask.text }), ...good().slice(1)]);
    expect((await run(sp, sAttempts)).ok).toBe(true);
    expect(purposes(sp).filter((x) => x === 'generate_scenario')).toHaveLength(1);
    expect(sAttempts.filter((x) => x.step === 'situation')[0]).toMatchObject({ ok: true, shortened: { calls: 1, within: 1 } });
    // the fit call
    const fitPlan = fitDuePlan();
    const fAttempts: Attempt[] = [];
    const fp = new ScriptedProvider([{ purpose: 'fit', reply: { deal_type: plain(260), topic: 'x' } }, shorten({ field: "the reply's deal_type", text: 'data licensing deal' }), ...good()]);
    await run(fp, fAttempts, fitPlan);
    // The mended reply stood for the call's reply (it is then checked against the lists, and its topic is not on one: the device's own re-ask).
    expect(purposes(fp).filter((x) => x === 'shorten')).toHaveLength(1);
    expect(fAttempts.filter((x) => x.step === 'fit')[0]).toMatchObject({ shortened: { calls: 1, within: 1 } });
    expect(fAttempts.filter((x) => x.step === 'fit')[0]).not.toHaveProperty('reason');
    expect(fAttempts.filter((x) => x.step === 'fit')[0].shortened).not.toHaveProperty('fell');
    // The topic that is off its list was the original reply's own fault: the mended reply is checked once, and the attempt holds that fault.
    expect(fAttempts.filter((x) => x.step === 'fit')[0].problems.length).toBeGreaterThan(0);
    expect(fp.calls.filter((c) => c.purpose === 'shorten')[0].user).toBe(asked(block("the reply's deal_type", 200, 260, 160, 20,plain(260))));
    // a point: above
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

describe('what the shortening call sends', () => {
  test('the over-long texts, their fields, limits, lengths and fractions, and nothing else of the reply or the situation', async () => {
    const MARK = 'OTHERFIELDMARKER';
    const long = bad({ reveal: `${plain(941)} tail`, key: { label: plain(95), text: `${MARK} first text` }, question: `${MARK} ${points[0].question}` });
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: long }, shorten({ field: "the first notice's label", text: 'short label' }, { field: 'the reveal', text: plain(800) }), ...good().slice(1)]);
    expect((await run(p)).ok).toBe(true);
    const call = p.calls.find((c) => c.purpose === 'shorten')!;
    expect(call.system).toBe(SHORTEN_ROLE);
    // Each block: the field's name as fieldName gives it, the limit, the length as the schema checked it, the fraction; then the text as written.
    expect(call.user).toBe(asked(
      block("the first notice's label", 80, 95, 60, 5, plain(95)),
      block('the reveal', 900, 946, 750, 115, `${plain(941)} tail`),
    ));
    // Nothing else: not the other fields of the reply, not the situation, not the card.
    expect(call.user).not.toContain(MARK);
    expect(call.user).not.toContain(points[0].key.text);
    expect(call.user).not.toContain(reply.brief.slice(0, 40));
    expect(call.system).not.toContain(reply.brief.slice(0, 40));
    expect(call.system).not.toContain('RECENT CONVERSATION');
    expect(call.user).not.toContain('SCENARIO');
  });

  test('the text is sent as the model wrote it, and the length told is the one the schema checked', async () => {
    // Runs of white space: written 905 characters, checked (tidied) 899, within its limit. Over the limit tidied: 910 written, 903 checked.
    const written = `${plain(500)}   ${plain(403)}`;
    expect(written.length).toBe(906);
    const tidied = written.replace(/\s+/g, ' ').trim();
    expect(tidied.length).toBe(904);
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ reveal: written }) }, shorten({ field: 'the reveal', text: plain(800) }), ...good().slice(1)]);
    await run(p);
    const call = p.calls.find((c) => c.purpose === 'shorten')!;
    expect(call.user).toBe(asked(block('the reveal', 900, 904, 750, 115,written)));
  });
});

describe('a returned text still too long gets one more shortening call, then the fresh ask in Task 44\'s form', () => {
  test('the second call is on the mended reply, and is kept when it succeeds', async () => {
    const p = new ScriptedProvider([
      good()[0], { purpose: 'generate_point', reply: bad({ reveal: pad(O.reveal, 1300), key: { ...points[0].key, label: pad(O.key.label, 95) } }) },
      shorten({ field: "the first notice's label", text: O.key.label }, { field: 'the reveal', text: pad(O.reveal, 930) }),
      shorten({ field: 'the reveal', text: O.reveal }),
      ...good().slice(2),
    ]);
    const attempts: Attempt[] = [];
    const r = await run(p, attempts);
    expect(r.ok).toBe(true);
    const shortenings = p.calls.filter((c) => c.purpose === 'shorten');
    expect(shortenings).toHaveLength(2);
    // The second call names only what is still too long, with its length as it then stands.
    expect(shortenings[1].user).toBe(asked(block('the reveal', 900, 930, 750, 115,pad(O.reveal, 930))));
    expect(pointAttempts(attempts)[0]).toMatchObject({ ok: true, shortened: { calls: 2, within: 2, failed: 0 } });
    expect(purposes(p).filter((x) => x === 'generate_point')).toHaveLength(points.length);
  });

  test('after the second shortening call a reply still too long is asked for again, shown back where it fits', async () => {
    const p = new ScriptedProvider([
      good()[0], { purpose: 'generate_point', reply: bad({ reveal: plain(1300) }) },
      shorten({ field: 'the reveal', text: plain(1000) }),
      shorten({ field: 'the reveal', text: plain(930) }),
      ...good().slice(1),
    ]);
    const attempts: Attempt[] = [];
    expect((await run(p, attempts)).ok).toBe(true);
    // Never a third shortening call for the one refused reply.
    expect(p.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(MAX_SHORTENINGS);
    expect(MAX_SHORTENINGS).toBe(2);
    const writes = p.calls.filter((c) => c.purpose === 'generate_point');
    // The fresh ask: the reply as it then stood (the second mending) shown back, with the lines for its length.
    const fresh = writes[1];
    expect(fresh.user).toContain(SHOWN_LEAD);
    expect(fresh.user).toContain(REASK_HEAD);
    expect(fresh.user).toContain(plain(930));
    expect(fresh.user).toContain('- the reveal: this was 930 characters; the limit is 900. Write it about a tenth shorter.');
    const a = pointAttempts(attempts);
    expect(a[0]).toMatchObject({ ok: false, reason: 'unusable', shortened: { calls: 2, failed: 0, fell: true } });
    expect(a[0].shortened).not.toHaveProperty('within');
    expect(a[1]).toMatchObject({ afterLength: true, shown: true });
  });

  test('where the reply as it stands does not fit the room the fresh ask is the lines alone', async () => {
    const p = new ScriptedProvider([
      good()[0], { purpose: 'generate_point', reply: bad({ reveal: plain(3000) }) },
      shorten({ field: 'the reveal', text: plain(2000) }),
      shorten({ field: 'the reveal', text: plain(1990) }),
      ...good().slice(1),
    ]);
    const attempts: Attempt[] = [];
    expect((await run(p, attempts)).ok).toBe(true);
    const fresh = p.calls.filter((c) => c.purpose === 'generate_point')[1];
    expect(fresh.user).toContain(FEEDBACK_HEAD);
    expect(fresh.user).not.toContain(SHOWN_LEAD);
    expect(fresh.user).not.toContain(plain(60));
    expect(pointAttempts(attempts)[1]).toMatchObject({ afterLength: true });
    expect(pointAttempts(attempts)[1]).not.toHaveProperty('shown');
  });
});

describe('a shortening that is not whole is not used in part', () => {
  const twoLong = () => bad({ reveal: pad(O.reveal, 946), key: { ...points[0].key, label: pad(O.key.label, 95) } });
  const mended = () => shorten({ field: "the first notice's label", text: O.key.label }, { field: 'the reveal', text: O.reveal });
  /** Replies, each in the shape, that are not what was asked for. */
  const wrong: Record<string, ReturnType<typeof shorten>> = {
    'a field that was not asked for': shorten({ field: "the first notice's label", text: 'short label' }, { field: 'the question', text: 'Who at Larkspur?' }),
    'a text missing': shorten({ field: "the first notice's label", text: 'short label' }),
    'a text twice': shorten({ field: "the first notice's label", text: 'short label' }, { field: "the first notice's label", text: 'short label' }),
    'the order not the order asked': shorten({ field: 'the reveal', text: plain(800) }, { field: "the first notice's label", text: 'short label' }),
    'an extra entry': shorten({ field: "the first notice's label", text: 'short label' }, { field: 'the reveal', text: plain(800) }, { field: 'the question', text: 'Who?' }),
  };

  for (const [name, entry] of Object.entries(wrong)) {
    test(`${name}: none of it is used, the shortening counts as failed, and the original is what is asked for again`, async () => {
      const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: twoLong() }, entry, entry, ...good().slice(1)]);
      const attempts: Attempt[] = [];
      expect((await run(p, attempts)).ok).toBe(true);
      expect(p.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(2);
      const a = pointAttempts(attempts)[0];
      expect(a).toMatchObject({ ok: false, reason: 'unusable', shortened: { calls: 2, failed: 2, fell: true } });
      // The fresh ask shows the reply as the model wrote it: the part of the shortening that was right (the label) is not in it.
      const fresh = p.calls.filter((c) => c.purpose === 'generate_point')[1];
      expect(fresh.user).toContain(twoLong().reveal);
      expect(fresh.user).toContain(twoLong().key.label);
      expect(fresh.user).not.toContain('short label');
      expect(fresh.user).not.toContain('Who at Larkspur?');
    });
  }

  test('a reply not in the call\'s shape is a failed shortening, and a second call is made on the original', async () => {
    const notShaped: ScriptEntry = { purpose: 'shorten', reply: { texts: 'no' } };
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: twoLong() }, notShaped, mended(), ...good().slice(2)]);
    const attempts: Attempt[] = [];
    expect((await run(p, attempts)).ok).toBe(true);
    expect(pointAttempts(attempts)[0]).toMatchObject({ ok: true, shortened: { calls: 2, failed: 1, within: 2 } });
    // A shortening call is one request: the reply not in the shape was not sent again, the second call is the second round.
    expect(p.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(2);
  });

  test('a cut-off shortening reply counts as failed, and the second call is sent saying so (afterTruncation)', async () => {
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: twoLong() }, { purpose: 'shorten', reply: { fail: 'truncated' } }, mended(), ...good().slice(2)]);
    const attempts: Attempt[] = [];
    expect((await run(p, attempts)).ok).toBe(true);
    const sh = p.calls.filter((c) => c.purpose === 'shorten');
    expect(sh).toHaveLength(2);
    expect(sh[0].afterTruncation).toBeUndefined();
    expect(sh[1].afterTruncation).toBe(true);
    expect(pointAttempts(attempts)[0]).toMatchObject({ shortened: { calls: 2, failed: 1, within: 2 } });
  });

  test('a text returned above the old cap is found still too long by the ordinary check, not counted as a failed shortening', async () => {
    const p = new ScriptedProvider([
      good()[0], { purpose: 'generate_point', reply: bad({ reveal: plain(3000) }) },
      shorten({ field: 'the reveal', text: plain(2100) }), shorten({ field: 'the reveal', text: plain(1500) }), ...good().slice(1),
    ]);
    const attempts: Attempt[] = [];
    expect((await run(p, attempts)).ok).toBe(true);
    expect(pointAttempts(attempts)[0]).toMatchObject({ shortened: { calls: 2, failed: 0, fell: true } });
    expect(p.calls.filter((c) => c.purpose === 'shorten')[1].user).toBe(asked(block('the reveal', 900, 2100, 750, 115,plain(2100))));
  });

  test('a failed first shortening and a good second one on the original reply mends it', async () => {
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: twoLong() }, wrong['a text missing'], mended(), ...good().slice(2)]);
    const attempts: Attempt[] = [];
    const r = await run(p, attempts);
    expect(r.ok).toBe(true);
    // The second call was asked about both texts again: the first shortening put nothing in place.
    expect(p.calls.filter((c) => c.purpose === 'shorten')[1].user).toBe(asked(
      block("the first notice's label", 80, 95, 60, 5, twoLong().key.label),
      block('the reveal', 900, 946, 750, 115, twoLong().reveal),
    ));
    expect(pointAttempts(attempts)[0]).toMatchObject({ shortened: { calls: 2, failed: 1, within: 2 } });
  });

  test("a shortening call that fails for a provider's reason stands as the writing call's own failure, with that reason", async () => {
    for (const reason of ['network', 'auth', 'provider'] as const) {
      const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: twoLong() }, { purpose: 'shorten', reply: { fail: reason } }, ...good().slice(1)]);
      const attempts: Attempt[] = [];
      const r = await run(p, attempts);
      // Not "could not be used": the reason the provider gave, and no second shortening call.
      expect(r).toMatchObject({ ok: false, reason });
      expect(p.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(1);
      expect(pointAttempts(attempts)[0]).toMatchObject({ ok: false, reason, shortened: { calls: 1, failed: 1 } });
    }
  });

  test('a shortening reply refused only for a text over the cap carries no reply text onward', async () => {
    const MARK = 'CAPMARKERHEMLOCK';
    const huge = `${MARK} ${plain(SHORTEN_TEXT_CAP)}`;
    const inner = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: twoLong() }, shorten({ field: "the first notice's label", text: huge }, { field: 'the reveal', text: huge }), mended(), ...good().slice(2)]);
    const written: unknown[] = [];
    const { provider, done } = watchProvider({ store: { putDevRecord: async (_k: string, v: unknown) => void written.push(v) }, provider: inner, sessionId: 's' });
    const attempts: Attempt[] = [];
    const r = await generateScenario(provider, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    await done();
    expect(r.ok).toBe(true);
    expect(JSON.stringify([r, attempts, written])).not.toContain(MARK);
    expect(pointAttempts(attempts)[0]).toMatchObject({ shortened: { calls: 2, failed: 1, within: 2 } });
  });

  test("shortenReply returns a failed call's result without the parsed reply it was handed", async () => {
    const MARK = 'DIRECTMARKERYEW';
    const { shortenReply } = await import('@/engine/shorten');
    const provider = {
      id: 'scripted' as const, model: 'm', listModels: async () => ({ ok: true as const, value: [] }), text: async () => ({ ok: true as const, value: '' }),
      structured: async () => ({ ok: false as const, reason: 'network' as const, message: 'x', refusedForLength: { texts: [{ field: 'f', text: MARK }] } }),
    };
    const first = { ok: false as const, reason: 'unusable' as const, message: 'u', issues: [{ path: 'reveal', code: 'too_big', maximum: 900, length: 946 }], refusedForLength: { reveal: pad(O.reveal, 946) } };
    const out = await shortenReply(provider, { schema: z.object({}) as never }, first, (issues, reply) => [{ path: 'reveal', field: 'the reveal', limit: 900, length: issues[0].length!, text: (reply as { reveal: string }).reveal }]);
    expect(out.result).toMatchObject({ ok: false, reason: 'network' });
    expect(JSON.stringify(out)).not.toContain(MARK);
    expect('refusedForLength' in out.result).toBe(false);
  });

  test('one unusable shortening reply makes exactly one request for that round (counted at the provider)', async () => {
    const calls: string[] = [];
    const inner = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: twoLong() }, { purpose: 'shorten', reply: { texts: 'no' } }, { purpose: 'shorten', reply: { texts: 'no' } }, ...good().slice(1)]);
    const counting = { ...inner, id: inner.id, model: inner.model, listModels: () => inner.listModels(), text: (r: never) => inner.text(r), structured: <T,>(r: Parameters<typeof inner.structured<T>>[0]) => { calls.push(r.purpose); return inner.structured(r); } };
    expect((await generateScenario(counting, plan, content, ID)).ok).toBe(true);
    // Two shortening rounds, each one request, though both replies were unusable.
    expect(calls.filter((x) => x === 'shorten')).toHaveLength(2);
  });
});

describe('the mended reply is checked by every rule', () => {
  test('a mended text that fails another rule of the schema is refused as any reply is', async () => {
    // The shortened reveal comes back empty: the schema's own rule, not a length.
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ reveal: pad(O.reveal, 946) }) }, shorten({ field: 'the reveal', text: '   ' }), ...good().slice(1)]);
    expect((await run(p, attempts)).ok).toBe(true);
    const a = pointAttempts(attempts);
    expect(a[0]).toMatchObject({ ok: false, reason: 'unusable', shortened: { calls: 1, within: 1 } });
    expect(a[0].shortened).not.toHaveProperty('fell');
    // The attempt is of the schema's refusal, as for a fresh reply with that fault: the provider's sentence, then the field and the rule
    // (path and code only, no text of the reply).
    expect(a[0].problems).toEqual([expect.any(String), 'reveal: too_small']);
    expect(a[0].problems.join('\n')).not.toContain('   ');
    // No second shortening call: the reply is no longer refused for length alone; it is asked for again as any such reply is.
    expect(p.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(1);
    expect(a[1]).not.toHaveProperty('afterLength');
  });

  test('a mended text that passes the schema and fails a device check is asked for again as a reply with that fault is', async () => {
    // A question over its limit; the shortened question holds two question marks: the device's rule on a question.
    const attempts: Attempt[] = [];
    const q = `${points[0].question} ${plain(300)}`;
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ question: q }) }, shorten({ field: 'the question', text: 'Why the 15th? What is it tied to?' }), ...good().slice(1)]);
    expect((await run(p, attempts)).ok).toBe(true);
    const a = pointAttempts(attempts);
    expect(a[0]).toMatchObject({ ok: false, shortened: { calls: 1, within: 1 } });
    expect(a[0].problems.join('\n')).toContain('holds 2 question marks');
    // The re-ask shows the mended reply, as a reply refused by a device check is shown, and carries the device's line.
    const fresh = p.calls.filter((c) => c.purpose === 'generate_point')[1];
    expect(fresh.user).toContain('Why the 15th? What is it tied to?');
    expect(fresh.user).toContain('holds 2 question marks');
    expect(p.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(1);
  });
});

describe('a reply with any other fault gets no shortening call', () => {
  test('a length beside a missing key, a wrong kind, a list too long, or no length at all', async () => {
    const lacking = (() => { const { reveal: _gone, ...rest } = clone(points[0]); return rest; })();
    const cases = [
      { ...lacking, key: { ...points[0].key, label: plain(95) } },
      { ...clone(points[0]), reveal: plain(946), key: { label: 7, text: 'x' } },
      lacking,
    ];
    for (const badReply of cases) {
      const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: badReply }, ...good().slice(1)]);
      const attempts: Attempt[] = [];
      expect((await run(p, attempts)).ok).toBe(true);
      expect(purposes(p)).not.toContain('shorten');
      for (const a of pointAttempts(attempts)) expect(a).not.toHaveProperty('shortened');
    }
    // A list with too many items is a length of another kind.
    const tooMany = { ...clone(reply), advise: { ...reply.advise, good_points: Array.from({ length: 12 }, () => 'a good point') } };
    const q = new ScriptedProvider([{ purpose: 'generate_scenario', reply: tooMany }, ...good()]);
    await run(q);
    expect(purposes(q)).not.toContain('shorten');
  });

  test('a reply that did not parse gets none', async () => {
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: { fail: 'unusable' } }, ...good().slice(1)]);
    const attempts: Attempt[] = [];
    await run(p, attempts);
    expect(purposes(p)).not.toContain('shorten');
    // Nothing parsed, so no issue: the attempt holds the provider's sentence alone.
    expect(pointAttempts(attempts)[0]).toMatchObject({ ok: false, reason: 'unusable' });
    expect(pointAttempts(attempts)[0].problems).toHaveLength(1);
  });

  test("a fresh reply the schema refused says which field and which rule, by path and code, and quotes none of the reply", async () => {
    const MARK = 'SCHEMAMARKERWILLOW';
    // A point whose key label is a number holding a marked text elsewhere: the schema refuses the label's kind.
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: { ...clone(points[0]), reveal: `${O.reveal} ${MARK}`, key: { ...points[0].key, label: 7 } } }, ...good().slice(1)]);
    const attempts: Attempt[] = [];
    expect((await run(p, attempts)).ok).toBe(true);
    const first = pointAttempts(attempts)[0];
    expect(first).toMatchObject({ ok: false, reason: 'unusable' });
    expect(first).not.toHaveProperty('shortened');
    expect(first.problems).toEqual([expect.any(String), 'key.label: invalid_type']);
    expect(JSON.stringify(first)).not.toContain(MARK);
    // The fit call's attempt says the same of its own reply.
    const fAttempts: Attempt[] = [];
    await run(new ScriptedProvider([{ purpose: 'fit', reply: { deal_type: 7, topic: 'x' } }, ...good()]), fAttempts, fitDuePlan());
    expect(fAttempts.filter((x) => x.step === 'fit')[0].problems).toEqual([expect.any(String), 'deal_type: invalid_type']);
  });
});

describe("a session's calls are asked again as before", () => {
  const s = content.scenario('friday-signature');

  test('a note and the reader\'s reply refused for length alone get no shortening call', async () => {
    const note = (text: string): ScriptEntry => ({ purpose: 'draft_note', reply: { note: text } });
    const p = new ScriptedProvider([note('LONGNOTEMARKER'.repeat(200)), note('LONGNOTEMARKER'.repeat(200)), note('LONGNOTEMARKER'.repeat(200)), shorten({ field: 'x', text: 'y' })]);
    const r = await submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, 'my draft', p, 10);
    expect(r.couldNotAssess).toBe(true);
    expect(p.calls).toHaveLength(1 + MAX_REASKS);
    for (const c of p.calls) expect(c).toEqual(p.calls[0]);

    const long = 'LONGQUOTEMARKER'.repeat(200);
    const badRead: ScriptEntry = { purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: long }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'novice' } };
    const q = new ScriptedProvider([badRead, badRead, badRead, shorten({ field: 'x', text: 'y' })]);
    const open = openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
    await submitAnswer(open, content, 'It is fine to sign.', q, 5);
    expect(purposes(q)).not.toContain('shorten');
  });
});

describe('the prompt\'s room at the longest case', () => {
  // The nine longest texts a situation can hold over their limits, each at one and a half times the schema's cap for its field.
  const caps = (): { path: string; field: string; limit: number }[] => [
    { path: 'brief', field: 'the brief', limit: 900 },
    { path: 'company', field: "the reply's company", limit: 900 },
    { path: 'counterparty', field: "the reply's counterparty", limit: 900 },
    { path: 'variant.why', field: "the variant's why", limit: 600 },
    { path: 'ask.text', field: "the ask's text", limit: 440 },
    { path: 'facts.who.text', field: "the who fact's text", limit: 300 },
    { path: 'facts.who.why', field: "the who fact's why", limit: 300 },
    { path: 'facts.what.text', field: "the what fact's text", limit: 300 },
    { path: 'facts.what.why', field: "the what fact's why", limit: 300 },
  ];

  test('nine texts at one and a half times their caps, with their blocks and the role, fit the prompt', () => {
    const items = caps().map((c) => {
      const length = Math.round(c.limit * 1.5);
      return { ...c, length, text: plain(length) };
    });
    expect(items).toHaveLength(9);
    const out = shortenPrompt(items);
    const room = { system: roomOf('role'), user: roomOf('scenario', ['point', 'answer', 'conversation']) };
    // Measured (the numbers a report quotes): the system text 582 of 2,400; the user text 8,500 of 10,200 (the texts alone, under their heading,
    // 8,483). The scenario slot with the point and answer slots lent is 7,800: the longest case needs the conversation slot lent as well.
    // (Before Task 46's target line: 568 and 8,281.)
    expect([out.system.length, out.user.length]).toEqual([582, 8500]);
    expect(out.user.length - `${SHORTEN_HEADING}\n`.length).toBeGreaterThan(roomOf('scenario', ['point', 'answer']));
    expect(out.system).toBe(SHORTEN_ROLE);
    expect(out.system.length).toBeLessThanOrEqual(room.system);
    expect(out.user.length).toBeLessThanOrEqual(room.user);
    // Every text is whole in the prompt.
    for (const i of items) expect(out.user).toContain(i.text);
  });

  test('a prompt that does not fit is not sent: the reply is asked for again without a shortening call', async () => {
    // Twelve texts at more than twice their limits do not fit the prompt; no call is made, and the fresh ask follows.
    const huge = clone(reply);
    for (const w of ['who', 'what', 'when', 'where', 'why', 'how'] as const) {
      huge.facts[w] = { ...huge.facts[w], text: plain(850), why: plain(850) };
    }
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: huge }, ...good()]);
    expect((await run(p, attempts)).ok).toBe(true);
    expect(purposes(p)).not.toContain('shorten');
    expect(attempts[0]).toMatchObject({ step: 'situation', ok: false, reason: 'unusable', shortened: { calls: 0, failed: 0, fell: true } });
    expect(attempts[1]).toMatchObject({ afterLength: true });
  });
});

describe('where the texts go', () => {
  test('the development record of calls holds no text of a shortening call', async () => {
    const MARK = 'SHORTENMARKERQUILL';
    const long = bad({ reveal: pad(`${MARK} ${O.reveal}`, 940) });
    const inner = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: long }, shorten({ field: 'the reveal', text: O.reveal }), ...good().slice(2)]);
    const written: unknown[] = [];
    const { provider, done } = watchProvider({ store: { putDevRecord: async (_k: string, v: unknown) => void written.push(v) }, provider: inner, sessionId: 's' });
    expect((await generateScenario(provider, plan, content, ID)).ok).toBe(true);
    await done();
    const text = JSON.stringify(written);
    expect(text).toContain('"purpose":"shorten"');
    expect(text).not.toContain(MARK);
    expect(text).not.toContain('zqxv');
    // The call is there as a call: its purpose, its time and whether it succeeded, and nothing else.
    const last = written[written.length - 1] as { calls: Record<string, unknown>[] };
    const entry = last.calls.find((c) => c.purpose === 'shorten')!;
    expect(Object.keys(entry).sort()).toEqual(['ms', 'ok', 'purpose']);
  });

  test('the attempt record of the writing holds counts and booleans only, and no text', async () => {
    const MARK = 'ATTEMPTMARKERFERN';
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ reveal: pad(`${MARK} ${O.reveal}`, 940) }) }, shorten({ field: 'the reveal', text: O.reveal }), ...good().slice(2)]);
    await run(p, attempts);
    const a = pointAttempts(attempts)[0];
    expect(typeof a.shortened!.calls).toBe('number');
    for (const v of Object.values(a.shortened!)) expect(['number', 'boolean']).toContain(typeof v);
    expect(JSON.stringify(attempts)).not.toContain(MARK);
  });

  test('a refused reply and the mended one are on no result the writing returns', async () => {
    const MARK = 'RESULTMARKERMOSS';
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { ...clone(reply), ask: { text: pad(`${MARK} ${reply.ask.text}`, 460) } } }, shorten({ field: "the ask's text", text: reply.ask.text }), ...good().slice(1)]);
    const r = await run(p);
    expect(JSON.stringify(r)).not.toContain(MARK);
    expect(JSON.stringify(r)).not.toContain('refusedForLength');
  });
});

describe('length lines still stand where the shortening is not made', () => {
  test('lengthReask is what it was', () => {
    const failure = { ok: false as const, reason: 'unusable' as const, message: 'x', issues: [{ path: 'reveal', code: 'too_big', maximum: 900, length: 946 }], refusedForLength: {} };
    expect(lengthReask('point', failure, () => 'a', 2400)?.shown).toBe(true);
    expect(shownPoint(points[0]).length).toBeGreaterThan(0);
  });
});

describe('a shortening changes nothing the app later accepts or refuses', () => {
  /** The attempts of a run as the app judged them: what it accepted and refused, and why, in order (what the shortening itself counted is left out). */
  const verdicts = (attempts: Attempt[]) => attempts.map((a) => ({ step: a.step, n: a.n, ok: a.ok, reason: a.reason, problems: a.problems }));

  test("the point's later asks are accepted exactly as when no shortening happened (a long label that repeats an earlier point's, the shortened one does not)", async () => {
    // Point 2's second notice, as written, is over its limit and repeats point 1's key label; its question holds two question marks, so the
    // mended reply is refused and the point is asked for again with the clean point. The re-ask must be accepted.
    const repeating = 'Named the teams who carry it after signing, and tied the 15th to the trade show in the contract text';
    expect(repeating.length).toBeGreaterThan(80);
    const second: WrittenPoint = { ...clone(points[1]), question: 'Why the 15th? What is it tied to?', second: { ...points[1].second, label: repeating } };
    const withShortening: Attempt[] = [];
    const a = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: points[0] }, { purpose: 'generate_point', reply: second }, shorten({ field: "the second notice's label", text: points[1].second.label }), { purpose: 'generate_point', reply: points[1] }, { purpose: 'generate_point', reply: points[2] }]);
    expect((await run(a, withShortening)).ok).toBe(true);
    const pointTwo = withShortening.filter((x) => x.step === 'point' && x.n === 2);
    expect(pointTwo).toHaveLength(2);
    expect(pointTwo[0]).toMatchObject({ ok: false, shortened: { calls: 1, within: 1 } });
    expect(pointTwo[1]).toMatchObject({ ok: true });
  });

  test('the same sequence of accepted and refused attempts, with a shortening call before a kept reply and without one', async () => {
    // A point written too long and shortened, then a clean point; against the same point written within its limit. Every later verdict is the same.
    const shortRun: Attempt[] = [];
    const longRun: Attempt[] = [];
    const s = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ reveal: pad(O.reveal, 946) }) }, shorten({ field: 'the reveal', text: O.reveal }), ...good().slice(2)]);
    const l = new ScriptedProvider(good());
    expect((await run(s, shortRun)).ok).toBe(true);
    expect((await run(l, longRun)).ok).toBe(true);
    expect(verdicts(shortRun)).toEqual(verdicts(longRun));
  });
});

describe('the shortening call is given room, and its edges', () => {
  test('both rounds are given the room the longest reply needs', async () => {
    const seen: number[] = [];
    const inner = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ reveal: pad(O.reveal, 946) }) }, { purpose: 'shorten', reply: { fail: 'truncated' } }, shorten({ field: 'the reveal', text: O.reveal }), ...good().slice(2)]);
    const watching = {
      id: inner.id, model: inner.model, listModels: () => inner.listModels(), text: (r: never) => inner.text(r),
      structured: <T,>(r: Parameters<typeof inner.structured<T>>[0]) => {
        if (r.purpose === 'shorten') seen.push(r.maxTokens);
        return inner.structured(r);
      },
    };
    expect((await generateScenario(watching, plan, content, ID)).ok).toBe(true);
    expect(seen).toEqual([SHORTEN_MAX_TOKENS, SHORTEN_MAX_TOKENS]);
    expect(SHORTEN_MAX_TOKENS).toBe(3200);
  });

  test('a second round cut off makes no third request and falls to the fresh ask', async () => {
    const cut: ScriptEntry = { purpose: 'shorten', reply: { fail: 'truncated' } };
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad({ reveal: pad(O.reveal, 946) }) }, cut, cut, cut, ...good().slice(1)]);
    const attempts: Attempt[] = [];
    expect((await run(p, attempts)).ok).toBe(true);
    expect(p.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(2);
    expect(pointAttempts(attempts)[0]).toMatchObject({ ok: false, shortened: { calls: 2, failed: 2, fell: true } });
    expect(pointAttempts(attempts)[1]).toMatchObject({ afterLength: true });
  });

  test('a signal aborted before a round makes no request and is not a fall-through', async () => {
    const { shortenReply } = await import('@/engine/shorten');
    const seen: string[] = [];
    const provider = {
      id: 'scripted' as const, model: 'm', listModels: async () => ({ ok: true as const, value: [] }), text: async () => ({ ok: true as const, value: '' }),
      structured: async (r: { purpose: string }) => { seen.push(r.purpose); return { ok: false as const, reason: 'network' as const, message: 'x' }; },
    };
    const ctrl = new AbortController();
    ctrl.abort();
    const first = { ok: false as const, reason: 'unusable' as const, message: 'u', issues: [{ path: 'reveal', code: 'too_big', maximum: 900, length: 946 }], refusedForLength: { reveal: pad(O.reveal, 946) } };
    const out = await shortenReply(provider as never, { schema: z.object({}) as never, signal: ctrl.signal }, first, () => [{ path: 'reveal', field: 'the reveal', limit: 900, length: 946, text: 't' }]);
    expect(seen).toEqual([]);
    expect(out.result).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(out.report).not.toHaveProperty('fell');
    expect(out.report.calls).toBe(0);
  });
});
