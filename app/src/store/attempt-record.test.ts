// The development record of each attempt at writing a scenario. Each test names the property it holds.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { generateScenario, type Attempt, type SituationReply, type WrittenPoint } from '@/engine/generate';
import { REASON, type GeneratePlan } from '@/engine/picker';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { testContent } from '@/test-content';
import { DEV_ATTEMPTS_PREFIX, devAttemptRecord, forcedPickOf, noteForcedPick, startAttemptRecord, type AttemptRecord, type ForcedPick } from './attempt-record';
import { openStore, type Store } from './db';

const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('../engine/fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('../engine/fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const content = testContent();
const ID = 'g-157';
const PLAN: GeneratePlan = {
  source: 'generate',
  level: 'guided',
  kind: 'routine',
  targets: [
    { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh },
    { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
    { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fits },
  ],
  industry: 'logistics platform',
  dealType: 'API integration partnership',
  topics: ['liability-caps'],
  contrastWith: null,
  lenses: ['stakes', 'assumptions', 'adversary'],
  anchor: 'who-else-is-affected',
};
const good = (): ScriptEntry[] => [
  { purpose: 'generate_scenario', reply },
  ...points.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r })),
];

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => vi.unstubAllGlobals());

const records = async () => (await store.devRecords(DEV_ATTEMPTS_PREFIX)).map((r) => ({ key: r.key, value: r.value as AttemptRecord }));

describe('a development build keeps a record', () => {
  test('a kept scenario leaves its plan, every attempt in order and the kept habits', async () => {
    const p = new ScriptedProvider(good());
    const rec = startAttemptRecord({ dev: true, store, provider: p, plan: PLAN, scenarioId: ID, now: () => 1000 });
    const seen: Attempt[] = [];
    const r = await generateScenario(p, PLAN, content, ID, { onAttempt: (a) => (seen.push(a), rec.onAttempt(a)) });
    await rec.finish(r);
    const [one, ...rest] = await records();
    expect(rest).toEqual([]);
    expect(one.key).toBe(`${DEV_ATTEMPTS_PREFIX}${ID}:1000`);
    expect(one.value).toEqual({
      scenarioId: ID,
      startedAt: 1000,
      provider: 'scripted',
      model: p.model,
      plan: { level: 'guided', kind: 'routine', dealType: PLAN.dealType, industry: PLAN.industry, anchor: PLAN.anchor, habits: PLAN.targets.map((t) => t.habit) },
      attempts: seen,
      outcome: { kind: 'kept', habits: PLAN.targets.map((t) => t.habit), dropped: [], repairs: [] },
    });
    expect(seen.map((a) => [a.step, a.n])).toEqual([['situation', undefined], ['point', 1], ['point', 2], ['point', 3]]);
  });

  test('a plan picked by the development switch carries what was done in its record: the statement asked for, the history, the seed and the draws; a plan not forced carries none', async () => {
    const forced: ForcedPick = { statement: 'zq-made-up', known: true, history: 'practice', seed: 4, tries: 104, gave: true, anchor: 'zq-made-up-habit', notCarried: null, passedOver: null, shape: 'companion', caseKind: 'breaks_usual' };
    const plan: GeneratePlan = { ...PLAN };
    noteForcedPick(plan, forced);
    expect(forcedPickOf(plan)).toEqual(forced);
    // The note is the plan object's own: a copy of it, or another plan, has none.
    expect(forcedPickOf({ ...plan })).toBeUndefined();
    expect(forcedPickOf(PLAN)).toBeUndefined();
    const p = new ScriptedProvider(good());
    for (const [id, which] of [['forced', plan], ['plain', PLAN]] as const) {
      const rec = startAttemptRecord({ dev: true, store, provider: p, plan: which, scenarioId: id, now: () => 3 });
      await rec.finish({ ok: false, reason: 'unusable', message: 'x' });
    }
    const [a, b] = (await records()).map((r) => r.value.plan);
    const [plain, withNote] = a.forced === undefined ? [a, b] : [b, a];
    expect(withNote.forced).toEqual(forced);
    expect(plain).not.toHaveProperty('forced');
    // Nothing but the note's own fields, and no statement's words.
    expect(Object.keys(withNote.forced ?? {}).sort()).toEqual(['anchor', 'caseKind', 'gave', 'history', 'known', 'notCarried', 'passedOver', 'seed', 'shape', 'statement', 'tries']);
  });

  test("the development record's plan holds the context, the flip, the \"do less\" target and its statement id, and which target asks; no statement's words", async () => {
    const context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' } as const;
    const statement = 'zq42orchard';
    const basis = 'zq45bridge';
    const plan: GeneratePlan = {
      ...PLAN,
      context,
      flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' },
      targets: [
        { ...PLAN.targets[0], ask: { basis: { statement: basis, call: 'expert', placed: false } } },
        { ...PLAN.targets[1], depth: { level: 'concede', statement, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false } },
        PLAN.targets[2],
      ],
    };
    const rec = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan, scenarioId: ID, now: () => 3 });
    rec.onAttempt({ step: 'situation', ms: 1, ok: true, problems: [] });
    await rec.finish({ ok: false, reason: 'unusable', message: 'x' });
    const [one] = await records();
    expect(one.value.plan).toEqual({
      level: 'guided', kind: 'routine', dealType: PLAN.dealType, industry: PLAN.industry, anchor: PLAN.anchor, habits: PLAN.targets.map((t) => t.habit),
      context,
      flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' },
      less: { target: 1, habit: 'why-now', level: 'concede', statement },
      ask: { target: 0, habit: 'who-else-is-affected' },
    });
    // No statement's words: neither the chosen statement's nor the basis's, and the basis's id is not kept either.
    const kept = JSON.stringify(one.value);
    for (const id of [statement, basis]) {
      const prose = content.depthProse!(id)!;
      expect(kept).not.toContain(prose.when);
    }
    expect(kept).not.toContain(basis);
  });

  test('every flag an attempt carries is kept, and the dropped points and the device repairs are in a kept outcome', async () => {
    const flagged: Attempt = {
      step: 'point', n: 2, ms: 12, ok: false, reason: 'unusable', problems: ['one', 'two'],
      stem: true, trimmed: true, failed: ['a plain line'], shown: true, resent: true, title: 'colleague', madeUp: true,
    };
    const rec = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: ID, now: () => 5 });
    rec.onAttempt(flagged);
    const written = {
      scenario: {} as never,
      targets: [PLAN.targets[0], PLAN.targets[2]],
      dropped: [{ target: PLAN.targets[1], problems: ['The question gives the answer.'] }],
      fallbacks: [{ point: 1, habit: 'offer-a-yes-if', failed: ['x'], how: 'stem' as const }],
      anchor: null,
      places: [0, 2],
    };
    await rec.finish({ ok: true, value: written });
    const [one] = await records();
    expect(one.value.attempts).toEqual([flagged]);
    expect(one.value.outcome).toEqual({
      kind: 'kept',
      habits: ['who-else-is-affected', 'offer-a-yes-if'],
      dropped: [{ habit: 'why-now', problems: ['The question gives the answer.'] }],
      repairs: written.fallbacks,
    });
  });

  test('the counts of a shortening are kept on the attempt, and a mended reply\'s texts are in no record (Task 45)', async () => {
    const MARK = 'SHORTENEDMARKERLARCH';
    const p = new ScriptedProvider([
      ...good().slice(0, 1),
      { purpose: 'generate_point', reply: { ...points[0], reveal: `${MARK} ${points[0].reveal} ${'zqxv '.repeat(130)}`.slice(0, 960) } },
      { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: points[0].reveal }] } },
      ...good().slice(2),
    ]);
    const rec = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: ID, now: () => 5 });
    const r = await generateScenario(p, PLAN, content, ID, { onAttempt: rec.onAttempt });
    expect(r.ok).toBe(true);
    await rec.finish(r.ok ? { ok: true, value: r.value } : r);
    const [one] = await records();
    const first = one.value.attempts.find((a) => a.step === 'point')!;
    expect(first.shortened).toMatchObject({ calls: 1, failed: 0, within: 1 });
    expect(Object.values(first.shortened!).every((v) => typeof v === 'number' || typeof v === 'boolean')).toBe(true);
    expect(JSON.stringify(one.value)).not.toContain(MARK);
  });

  test('a call that fails is recorded with its reason and its text', async () => {
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
    const rec = startAttemptRecord({ dev: true, store, provider: p, plan: PLAN, scenarioId: ID });
    rec.onAttempt({ step: 'situation', ms: 1, ok: false, reason: 'refused', problems: [] });
    await rec.finish({ ok: false, reason: 'refused', message: 'The provider declined.' });
    const [one] = await records();
    expect(one.value.outcome).toEqual({ kind: 'not_kept', reason: 'refused', message: 'The provider declined.' });
    expect(one.value.attempts).toHaveLength(1);
  });

  test('a cancelled call is recorded as cancelled, and one the screen stopped itself says so', async () => {
    const a = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: 'a' });
    a.onAttempt({ step: 'situation', ms: 1, ok: true, problems: [] });
    await a.finish({ ok: false, reason: 'cancelled', message: 'the call was cancelled' });
    const b = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: 'b' });
    b.onAttempt({ step: 'situation', ms: 1, ok: true, problems: [] });
    b.handedOver();
    await b.finish({ ok: false, reason: 'cancelled', message: 'the call was cancelled' });
    const got = Object.fromEntries((await records()).map((r) => [r.value.scenarioId, r.value.outcome]));
    expect(got).toEqual({ a: { kind: 'cancelled' }, b: { kind: 'cancelled', handedOver: true } });
  });

  test('a call cancelled before any attempt writes nothing; one cancelled after an attempt still writes its record', async () => {
    const none = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: 'none' });
    await none.finish({ ok: false, reason: 'cancelled', message: 'the call was cancelled' });
    expect(await records()).toEqual([]);
    // The attempt the cancel itself ended (what an abort in flight reports) is not one that came back either.
    const self = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: 'self' });
    self.onAttempt({ step: 'point', n: 1, ms: 1, ok: false, reason: 'cancelled', problems: [] });
    await self.finish({ ok: false, reason: 'cancelled', message: 'the call was cancelled' });
    expect(await records()).toEqual([]);
    const one = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: 'one' });
    one.onAttempt({ step: 'situation', ms: 1, ok: true, problems: [] });
    await one.finish({ ok: false, reason: 'cancelled', message: 'the call was cancelled' });
    const got = await records();
    expect(got).toHaveLength(1);
    expect(got[0].value).toMatchObject({ scenarioId: 'one', outcome: { kind: 'cancelled' } });
    expect(got[0].value.attempts).toHaveLength(1);
  });

  test('a failure with no attempt is still recorded', async () => {
    const rec = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: ID });
    await rec.finish({ ok: false, reason: 'unusable', message: 'x' });
    expect(await records()).toHaveLength(1);
  });

  test('a retry for the same scenario makes a second record and never overwrites the first', async () => {
    for (const reason of ['timeout', 'network'] as const) {
      // The clock stands still: the keys must still differ.
      const rec = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: ID, now: () => 7 });
      await rec.finish({ ok: false, reason, message: reason });
    }
    const got = await records();
    expect(got).toHaveLength(2);
    expect(new Set(got.map((r) => r.key)).size).toBe(2);
    expect(got.map((r) => r.value.outcome)).toEqual([
      { kind: 'not_kept', reason: 'timeout', message: 'timeout' },
      { kind: 'not_kept', reason: 'network', message: 'network' },
    ]);
  });
});

describe('the development switch', () => {
  test('in a build that is not a development build nothing is written', async () => {
    const put = vi.spyOn(store, 'putDevRecord');
    const rec = startAttemptRecord({ dev: false, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: ID });
    rec.onAttempt({ step: 'situation', ms: 1, ok: true, problems: [] });
    await rec.finish({ ok: false, reason: 'timeout', message: 'x' });
    expect(put).not.toHaveBeenCalled();
    expect(await store.devRecords('')).toEqual([]);
  });
});

describe('a failed write', () => {
  test('is swallowed: finish resolves, and nothing is thrown', async () => {
    vi.spyOn(store, 'putDevRecord').mockRejectedValue(new Error('quota'));
    const rec = startAttemptRecord({ dev: true, store, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: ID });
    await expect(rec.finish({ ok: false, reason: 'timeout', message: 'x' })).resolves.toBeUndefined();
  });

  test('is swallowed when the store has no such method at all', async () => {
    const rec = startAttemptRecord({ dev: true, store: {} as never, provider: { id: 'ollama', model: 'm' }, plan: PLAN, scenarioId: ID });
    await expect(rec.finish({ ok: false, reason: 'timeout', message: 'x' })).resolves.toBeUndefined();
  });
});

describe('the record never holds a key', () => {
  // Invented, and kept short on purpose: shaped enough like a key for the record's rule to take it out, and nothing a scanner or a reader could take for a live one.
  const KEY = 'sk-ant-invented-not-a-key';
  test('a key the provider holds does not reach it, and a key-shaped string in a reply or message is taken out', async () => {
    const holding = { id: 'anthropic', model: 'claude-x', apiKey: KEY, headers: { 'x-api-key': KEY } } as unknown as Provider;
    const rec = startAttemptRecord({ dev: true, store, provider: holding, plan: PLAN, scenarioId: ID });
    rec.onAttempt({ step: 'situation', ms: 1, ok: false, reason: 'unusable', problems: [`The reply quotes ${KEY} in its brief.`] });
    await rec.finish({ ok: false, reason: 'auth', message: `Rejected: ${KEY}` });
    const [one] = await records();
    const text = JSON.stringify(one);
    expect(text).not.toContain(KEY);
    expect(text).not.toContain('invented-not-a-key');
    expect(one.value.provider).toBe('anthropic');
    expect(one.value.model).toBe('claude-x');
    expect(Object.keys(one.value).sort()).toEqual(['attempts', 'model', 'outcome', 'plan', 'provider', 'scenarioId', 'startedAt']);
  });
});

describe('the store', () => {
  test('keeps the records beside the settings without touching them, the export, or the scenarios; Erase everything clears them', async () => {
    await store.saveSettings({ theme: 'lamplight' });
    await store.putDevRecord(`${DEV_ATTEMPTS_PREFIX}x:1`, { a: 1 });
    expect((await store.getSettings()).theme).toBe('lamplight');
    expect(await store.exportAll()).not.toHaveProperty('devRecords');
    expect(JSON.stringify(await store.exportAll())).not.toContain(DEV_ATTEMPTS_PREFIX);
    expect(await store.allScenarios()).toEqual([]);
    expect(await store.devRecords(DEV_ATTEMPTS_PREFIX)).toEqual([{ key: `${DEV_ATTEMPTS_PREFIX}x:1`, value: { a: 1 } }]);
    await store.eraseAll();
    expect(await store.devRecords(DEV_ATTEMPTS_PREFIX)).toEqual([]);
  });

  test('importing a file replaces the settings store, so it removes the records', async () => {
    await store.putDevRecord(`${DEV_ATTEMPTS_PREFIX}x:1`, { a: 1 });
    await store.importAll(await store.exportAll());
    expect(await store.devRecords(DEV_ATTEMPTS_PREFIX)).toEqual([]);
  });
});

describe('the in-memory store', () => {
  let mem: Store;
  beforeEach(async () => {
    vi.stubGlobal('indexedDB', undefined);
    mem = await openStore();
  });

  test('keeps records by prefix, in key order, as copies', async () => {
    expect(mem.persistent).toBe(false);
    const value = { n: 1 };
    await mem.putDevRecord(`${DEV_ATTEMPTS_PREFIX}b:2`, value);
    await mem.putDevRecord(`${DEV_ATTEMPTS_PREFIX}a:1`, { n: 0 });
    await mem.putDevRecord('other:key', { n: 9 });
    value.n = 5;
    const got = await mem.devRecords(DEV_ATTEMPTS_PREFIX);
    expect(got).toEqual([{ key: `${DEV_ATTEMPTS_PREFIX}a:1`, value: { n: 0 } }, { key: `${DEV_ATTEMPTS_PREFIX}b:2`, value: { n: 1 } }]);
  });

  test('Erase everything and importing a file clear them', async () => {
    await mem.putDevRecord(`${DEV_ATTEMPTS_PREFIX}x:1`, { a: 1 });
    await mem.eraseAll();
    expect(await mem.devRecords('')).toEqual([]);
    await mem.putDevRecord(`${DEV_ATTEMPTS_PREFIX}x:2`, { a: 1 });
    await mem.importAll(await mem.exportAll());
    expect(await mem.devRecords('')).toEqual([]);
  });
});


describe('a production build stores it', () => {
  afterEach(() => vi.unstubAllEnvs());

  test('the field is on the stored scenario, and the development record, which a production build does not keep, is not where it lives', async () => {
    vi.stubEnv('DEV', false);
    const p = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: points[0] },
      ...Array.from({ length: 3 }, () => ({ purpose: 'generate_point' as const, reply: { ...points[1], question: '' } })),
      { purpose: 'generate_point', reply: points[2] },
    ]);
    const rec = devAttemptRecord({ store, provider: p, plan: PLAN, scenarioId: ID });
    const r = await generateScenario(p, PLAN, content, ID, { onAttempt: rec.onAttempt });
    await rec.finish(r);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await store.saveScenario(r.value.scenario);
    expect(await records()).toEqual([]);
    const kept = await store.getScenario<{ points: unknown[]; points_planned?: number }>(ID);
    expect(kept?.points_planned).toBe(3);
    expect(kept?.points).toHaveLength(2);
  });
});
