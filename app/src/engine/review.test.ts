// Task 68: the review pass after all points. One call per scenario whose "do less" point has a point shown before it, after every point and
// the whole scenario's check; it may give that point a new reveal and nothing else. Every test runs on a scripted provider (no model, no
// network). Test content and made-up statements only.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { testContent } from '@/test-content';
import { startAttemptRecord, type AttemptRecord } from '@/store/attempt-record';
import type { Provider } from '@/provider/types';
import type { Context } from '@/content/context-poles';
import type { Scenario } from '@/content/schema';
import { GENERATE_TIMEOUT_MS, generateScenario, planAsWritten } from '@/engine/generate';
import type { GenerateOptions, ReviewReport, Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { withFit } from '@/engine/fit';
import type { FitReport } from '@/engine/fit';
import type { GeneratePlan, Target } from '@/engine/picker';
import { LESS_REVEAL_MAX } from '@/engine/generate-checks';
import {
  applyReply, guard, REVIEW_MAX_TOKENS, REVIEW_PURPOSE, REVIEW_SYSTEM, REVIEW_SYSTEM_ROOM, REVIEW_TIMEOUT_MS, REVIEW_USER_ROOM, reviewPass, reviewUser,
} from '@/engine/review';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry, ScriptedCall } from '@/provider/scripted';
import { SHORTEN_HEADING } from '@/engine/shorten';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import fixturePoints from '@/engine/fixtures/generated-points.guided.json';
import situationReply from '@/engine/fixtures/generated-situation.guided.json';

const content = testContent();
const clone = <T,>(x: T): T => structuredClone(x);
const base = situationPin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const concede: NonNullable<Target['depth']> = { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
/** The guided plan with its point at `at` a "do less" point. */
const lessPlan = (at: number): GeneratePlan => ({ ...base, level: 'guided', context: CONTEXT, targets: base.targets.map((t, i) => (i === at ? { ...t, depth: concede } : { ...t })) });
/** The fixture's own id: the colleague's name the fixture situation uses follows from it. */
const ID = 'g-157';
/** The "do less" point's reason as written (within its cap; the names the situation holds). */
const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";
/** A new reason that answers the point before it, within the cap and holding no name the situation lacks. */
const NEW_REASON = "The claims desk and finance still get their say before signing; the 15th only serves Ingrid's trade show, so the date is not worth more than the deal here.";
/** A new reason within the cap that relies on a company the situation does not mention (the name check refuses it). */
const NAMED = "The 15th only serves Ingrid's trade show, and Quillfeather Labs already signed the same term, so the date is not worth more than the deal here.";
/** Text that takes a reveal past the cap and brings in nothing else. */
const PAST_CAP = ' The claims desk and finance still get their say before signing, which is the work the earlier point asked for.'.repeat(2);

/** The whole writing's script, the "do less" point at `at`, then `review` (the review's replies, the shortening's among them). */
function script(at: number | null, review: ScriptEntry[] = []): ScriptEntry[] {
  const points = clone(fixturePoints as unknown as WrittenPoint[]);
  return [
    ...(at === null ? [] : [{ purpose: 'fit' as const, reply: { deal_type: base.dealType, topic: 'Liability caps' } }]),
    { purpose: 'generate_scenario', reply: situationReply as unknown as SituationReply },
    // The clash check after the situation (Task 69) passes it, on a plan with a "do less" point.
    ...(at === null ? [] : [{ purpose: 'clash_check' as const, reply: { verdict: 'pass', clash: '', where: '' } }]),
    ...points.map((x, i): ScriptEntry => ({ purpose: 'generate_point', reply: i === at ? { ...x, reveal: REASON_HERE } : x })),
    ...review,
  ];
}

interface Run { scenario: Scenario; report: ReviewReport | null; calls: ScriptedCall[]; situation: Situation; fit: FitReport | null }

async function run(at: number | null, review: ScriptEntry[] = [], opts: GenerateOptions = {}): Promise<Run> {
  const calls: ScriptedCall[] = [];
  let report: ReviewReport | null = null;
  let situation: Situation | null = null;
  let fit: FitReport | null = null;
  const plan = at === null ? base : lessPlan(at);
  const out = await generateScenario(new ScriptedProvider(script(at, review), { onCall: (c) => calls.push(c) }), plan, content, ID, {
    clash: true, ...opts, onReview: (r) => (report = r), onSituation: (_d, s) => (situation = s), onFit: (f) => (fit = f),
  });
  if (!out.ok) throw new Error(out.message);
  return { scenario: out.value.scenario, report, calls, situation: situation!, fit };
}

const reviewCalls = (r: Run) => r.calls.filter((c) => c.purpose === REVIEW_PURPOSE);
const bytes = (s: Scenario) => JSON.stringify(s);
/** The scenario as written with the review switched off: what every refusal must give back, byte for byte. */
const unreviewed = async (at: number) => (await run(at, [], { review: false })).scenario;
/**
 * A scenario without what its points and good points rely on: read from the texts after the pass (Task 20), so a new reveal may change
 * its own point's, which is no field the pass wrote. The guard is asked about what the pass wrote.
 */
const unrelied = (s: Scenario): Scenario => {
  const { relies: _advise, ...advise } = s.advise;
  return { ...s, points: s.points.map(({ relies: _point, ...p }) => p), advise };
};

describe('the prompt is the replay\'s, byte for byte', () => {
  test('the system prompt, the purpose and the reply room', () => {
    expect(REVIEW_SYSTEM).toBe(
      'You review one training session for a technology transactions counsel after it was written. The session is a situation and its points, shown to the learner one after another in the order given.\nOne point is the "do less" point: its statement says that here less than the full work on its habit is the call. Its reveal gives the reason in this context.\nDecide whether that reveal should be rewritten so that it answers what a point shown before it said or did, where the two would otherwise read as disagreeing, or as repeating or putting off work without saying so.\nIf the reveal can stand, reply {"keep": true}. If it should be rewritten, reply {"reveal": "<the new reveal>"}. The new reveal is held to these bounds:\n- It may answer only points shown before the "do less" point. It does not mention or draw on any point shown after it.\n- It adds no fact, name, figure or date the situation does not hold.\n- It keeps the statement\'s call: it still gives the reason why less is right here.\n- It is at most 300 characters, one or two sentences, the reason in this context only, and does not use the words "Here an experienced counsel would": the app adds its own opening.\nChange nothing else.',
    );
    expect(REVIEW_SYSTEM.length).toBe(1190);
    expect(REVIEW_PURPOSE).toBe('review_reveal');
    expect(REVIEW_MAX_TOKENS).toBe(400);
  });

  test('the user message: the ask, the brief, the facts, then each point in order, labelled before, the "do less" point with its statement, after', () => {
    const notice = (label: string, text: string) => ({ label, text });
    const sc = {
      ask: { name: 'Pat', role: 'Head of Sales', text: 'Can we sign?' },
      brief: 'A made-up brief.',
      facts: [{ word: 'who', matters: 'yes', text: 'Fact one.', why: 'Why one.' }, { word: 'what', matters: 'most', text: 'Fact two.', why: 'Why two.' }],
      points: [
        { question: 'Q1?', notices: [notice('L1', 'T1'), notice('L2', 'T2')], reveal: 'R1.' },
        { question: 'Q2?', notices: [notice('L3', 'T3')], reveal: 'R2.', depth: { level: 'concede', when: 'W.', instead: 'sign', insteadSays: 'Signs.', givesUp: 'G.', noteForLater: 'N.', statement: 'zq', call: 'expert' } },
        { question: 'Q3?', notices: [notice('L4', 'T4')], reveal: 'R3.' },
      ],
    } as unknown as Scenario;
    expect(reviewUser(sc, 1)).toBe([
      'Ask, from Pat (Head of Sales): Can we sign?',
      'Brief: A made-up brief.',
      'Facts:',
      '- who (matters: yes): Fact one. Why: Why one.',
      '- what (matters: most): Fact two. Why: Why two.',
      '',
      'Points, in the order shown:',
      '',
      'Point 1: shown before the "do less" point',
      'Question: Q1?',
      'Notices:',
      '- L1: T1',
      '- L2: T2',
      'Reveal: R1.',
      '',
      'Point 2: the "do less" point',
      'Statement:',
      'Kind: concede',
      'When: W.',
      'Instead (sign): Signs.',
      'Gives up: G.',
      'Note for later: N.',
      'Question: Q2?',
      'Notices:',
      '- L3: T3',
      'Reveal (the text you may replace): R2.',
      '',
      'Point 3: shown after the "do less" point',
      'Question: Q3?',
      'Notices:',
      '- L4: T4',
      'Reveal: R3.',
    ].join('\n'));
  });

  test('the call the app makes sends that prompt, on the scenario as written, after every point', async () => {
    const r = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { keep: true } }]);
    expect(r.calls.map((c) => c.purpose)).toEqual(['fit', 'generate_scenario', 'clash_check', 'generate_point', 'generate_point', 'generate_point', REVIEW_PURPOSE]);
    const [call] = reviewCalls(r);
    expect(call.system).toBe(REVIEW_SYSTEM);
    expect(call.user).toBe(reviewUser(r.scenario, 1));
    // The points in the order shown, each with its label, and the "do less" point's reveal marked as the text that may be replaced.
    const at = (s: string) => call.user.indexOf(s);
    expect(at('Point 1: shown before the "do less" point')).toBeGreaterThan(0);
    expect(at('Point 2: the "do less" point')).toBeGreaterThan(at('Point 1: shown before the "do less" point'));
    expect(at('Point 3: shown after the "do less" point')).toBeGreaterThan(at('Point 2: the "do less" point'));
    expect(call.user).toContain(`Reveal (the text you may replace): ${REASON_HERE}`);
    expect(call.user).toContain(`Question: ${r.scenario.points[0].question}`);
    expect(call.user).toContain(`Reveal: ${r.scenario.points[2].reveal}`);
  });
});

describe('when it runs', () => {
  test('a "do less" point with a point before it: one review call; at place 2 too', async () => {
    for (const at of [1, 2]) {
      const r = await run(at, [{ purpose: REVIEW_PURPOSE, reply: { keep: true } }]);
      expect(reviewCalls(r), String(at)).toHaveLength(1);
      expect(r.report).toMatchObject({ ran: true, outcome: 'kept', point: at, calls: 1, reasked: false });
    }
  });

  test('the "do less" point shown first: no call, skipped "none before"', async () => {
    const r = await run(0);
    expect(reviewCalls(r)).toHaveLength(0);
    expect(r.report).toEqual({ ran: false, outcome: 'skipped', why: 'none before', point: 0, reasked: false, ms: 0, calls: 0 });
  });

  test('no "do less" point: no call, skipped "no do-less point"', async () => {
    const r = await run(null);
    expect(reviewCalls(r)).toHaveLength(0);
    expect(r.report).toEqual({ ran: false, outcome: 'skipped', why: 'no do-less point', reasked: false, ms: 0, calls: 0 });
  });

  test('switched off (the runner\'s TTT_REVIEW=off): no call, skipped "switched off"; on by default', async () => {
    const off = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }], { review: false });
    expect(reviewCalls(off)).toHaveLength(0);
    expect(off.report).toEqual({ ran: false, outcome: 'skipped', why: 'switched off', reasked: false, ms: 0, calls: 0 });
    const on = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }]);
    expect(reviewCalls(on)).toHaveLength(1);
  });
});

describe('what happens to the reply', () => {
  test('keep: the scenario is byte for byte the one written with the review off', async () => {
    const r = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { keep: true } }]);
    expect(bytes(r.scenario)).toBe(bytes(await unreviewed(1)));
    expect(r.report?.outcome).toBe('kept');
  });

  test('a new reveal that passes every check: only that reveal differs', async () => {
    const before = await unreviewed(1);
    const r = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }]);
    expect(r.report).toMatchObject({ ran: true, outcome: 'rewritten', reasked: false, oldReveal: REASON_HERE, newReveal: NEW_REASON, problems: [] });
    expect(r.scenario.points[1].reveal).toBe(NEW_REASON);
    expect(guard(unrelied(before), unrelied(r.scenario), 1)).toEqual({ ok: true, byteEqual: true, paths: ['points.1.reveal'] });
    const back = unrelied(r.scenario);
    expect(bytes({ ...back, points: back.points.map((p, i) => (i === 1 ? { ...p, reveal: REASON_HERE } : p)) })).toBe(bytes(unrelied(before)));
  });

  test('a reply that touches anything besides the reveal is refused by the guard; the scenario as written stands', async () => {
    const before = await unreviewed(1);
    for (const extra of [{ question: 'What would you change?' }, { notices: [] }, { habit: 'other' }]) {
      const r = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON, ...extra } }]);
      expect(r.report, JSON.stringify(extra)).toMatchObject({ outcome: 'refused', why: 'guard', extraKeys: Object.keys(extra) });
      expect(r.report?.guard?.ok).toBe(false);
      expect(bytes(r.scenario)).toBe(bytes(before));
    }
  });

  test('a reveal that fails another check (a name the situation lacks) is refused with its problems; the scenario stands', async () => {
    const before = await unreviewed(1);
    const r = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: NAMED } }]);
    expect(r.report).toMatchObject({ outcome: 'refused', why: 'checks', reasked: false });
    expect(r.report?.problems?.length).toBeGreaterThan(0);
    expect(r.report?.problems?.every((p) => p.startsWith('points.1.reveal'))).toBe(true);
    expect(r.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(0);
    expect(bytes(r.scenario)).toBe(bytes(before));
  });

  test('a reveal over 300 characters: one shortening re-ask, then the checks again; within the cap it is put in place', async () => {
    const long = `${NEW_REASON} ${'The claims desk and finance still get their say before signing, which is the work the earlier point asked for.'.repeat(2)}`;
    expect(long.length).toBeGreaterThan(LESS_REVEAL_MAX);
    const r = await run(1, [
      { purpose: REVIEW_PURPOSE, reply: { reveal: long } },
      { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: NEW_REASON }] } },
    ]);
    const shorten = r.calls.filter((c) => c.purpose === 'shorten');
    expect(shorten).toHaveLength(1);
    // The shortening call as over-long point texts get it: the field, its limit (the "do less" cap), its length now, and the text.
    expect(shorten[0].user).toContain(`${SHORTEN_HEADING}\n- field: the reveal. Limit: ${LESS_REVEAL_MAX} characters. This is ${long.length}.`);
    expect(shorten[0].user).toContain(long);
    expect(r.report).toMatchObject({ outcome: 'rewritten', reasked: true, newReveal: NEW_REASON, calls: 2, shortened: { calls: 1, failed: 0, within: 1 } });
    expect(r.scenario.points[1].reveal).toBe(NEW_REASON);
    expect(guard(unrelied(await unreviewed(1)), unrelied(r.scenario), 1).ok).toBe(true);
  });

  test('over 300 and the shortening fails: the scenario as written stands, refused for length after shortening', async () => {
    const before = await unreviewed(1);
    const long = `${NEW_REASON} ${'The claims desk and finance still get their say before signing, which is the work the earlier point asked for.'.repeat(2)}`;
    const r = await run(1, [
      { purpose: REVIEW_PURPOSE, reply: { reveal: long } },
      // Both shortening calls give it back still too long.
      { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: long }] } },
      { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: long }] } },
    ]);
    expect(r.report).toMatchObject({ outcome: 'refused', why: 'length, after shortening', reasked: true, shortened: { calls: 2, fell: true } });
    expect(bytes(r.scenario)).toBe(bytes(before));
  });

  test('over 300 and shortened into a reveal another check refuses: the scenario stands, recorded with the problems', async () => {
    const before = await unreviewed(1);
    const long = `${NEW_REASON}${PAST_CAP}`;
    const r = await run(1, [
      { purpose: REVIEW_PURPOSE, reply: { reveal: long } },
      { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: NAMED }] } },
    ]);
    expect(r.report).toMatchObject({ outcome: 'refused', why: 'length, after shortening', reasked: true, newReveal: NAMED });
    expect(r.report?.problems?.length).toBeGreaterThan(0);
    expect(bytes(r.scenario)).toBe(bytes(before));
  });

  test('over 300 together with another fault: no shortening; refused by the checks', async () => {
    const before = await unreviewed(1);
    const long = `${NAMED}${PAST_CAP}`;
    const r = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: long } }]);
    expect(r.report).toMatchObject({ outcome: 'refused', why: 'checks', reasked: false });
    expect(r.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(0);
    expect(bytes(r.scenario)).toBe(bytes(before));
  });

  test('a failed call, unusable replies, and an unclear reply: the scenario as written stands, each recorded', async () => {
    const before = await unreviewed(1);
    const failed = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { fail: 'network' } }]);
    expect(failed.report).toMatchObject({ ran: true, outcome: 'refused', why: 'call failed (network)', calls: 1 });
    expect(bytes(failed.scenario)).toBe(bytes(before));
    // An unusable reply is asked for again as every structured call's is (structuredWithRetry): three calls, then it stands.
    const bad = { purpose: REVIEW_PURPOSE, reply: { reveal: 7 } } as ScriptEntry;
    const unusable = await run(1, [bad, bad, bad]);
    expect(unusable.report).toMatchObject({ outcome: 'refused', why: 'call failed (unusable)', calls: 3 });
    expect(bytes(unusable.scenario)).toBe(bytes(before));
    for (const reply of [{}, { keep: false }, { keep: true, reveal: NEW_REASON }]) {
      const unclear = await run(1, [{ purpose: REVIEW_PURPOSE, reply }]);
      expect(unclear.report, JSON.stringify(reply)).toMatchObject({ outcome: 'refused', why: 'unclear reply' });
      expect(bytes(unclear.scenario)).toBe(bytes(before));
    }
  });

  test('a writing cancelled during the review is cancelled, never kept', async () => {
    const controller = new AbortController();
    const out = await generateScenario(
      new ScriptedProvider(script(1, [{ purpose: REVIEW_PURPOSE, reply: { hang: true } }]), { onCall: (c) => c.purpose === REVIEW_PURPOSE && queueMicrotask(() => controller.abort()) }),
      lessPlan(1), content, ID, { signal: controller.signal },
    );
    expect(out).toMatchObject({ ok: false, reason: 'cancelled' });
  });
});

describe("the pass's own time limit, and what it records (Task 68 review)", () => {
  afterEach(() => vi.useRealTimers());

  test('a review call that never returns: at 45 s, not before, the scenario as written is handed back, recorded "timed out", not asked again', async () => {
    const before = await unreviewed(1);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let settled = false;
    const pending = run(1, [{ purpose: REVIEW_PURPOSE, reply: { hang: true } }, { purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }]).then((r) => ((settled = true), r));
    await vi.advanceTimersByTimeAsync(REVIEW_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const r = await pending;
    expect(REVIEW_TIMEOUT_MS).toBe(45_000);
    expect(r.report).toMatchObject({ ran: true, outcome: 'refused', why: 'timed out', point: 1, oldReveal: REASON_HERE, calls: 1, reasked: false });
    expect(reviewCalls(r)).toHaveLength(1);
    expect(bytes(r.scenario)).toBe(bytes(before));
  });

  test('a shortening call that never returns: at 45 s the scenario as written stands, recorded "timed out"', async () => {
    const before = await unreviewed(1);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const pending = run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: `${NEW_REASON}${PAST_CAP}` } }, { purpose: 'shorten', reply: { hang: true } }]);
    await vi.advanceTimersByTimeAsync(REVIEW_TIMEOUT_MS);
    const r = await pending;
    expect(r.report).toMatchObject({ outcome: 'refused', why: 'timed out', reasked: true, calls: 2 });
    expect(bytes(r.scenario)).toBe(bytes(before));
  });

  test('no timer of the pass is left behind, after a review that succeeds and after one that fails', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const ok = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }]);
    expect(ok.report).toMatchObject({ outcome: 'rewritten' });
    expect(vi.getTimerCount()).toBe(0);
    const failed = await run(1, [{ purpose: REVIEW_PURPOSE, reply: { fail: 'network' } }]);
    expect(failed.report).toMatchObject({ outcome: 'refused', why: 'call failed (network)' });
    expect(vi.getTimerCount()).toBe(0);
  });

  test("every call of the pass is sent with the pass's own limit, never the writing's", async () => {
    const limits: { purpose: string; timeoutMs?: number }[] = [];
    const s = new ScriptedProvider(script(1, [
      { purpose: REVIEW_PURPOSE, reply: { reveal: `${NEW_REASON}${PAST_CAP}` } },
      { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: NEW_REASON }] } },
    ]));
    const p: Provider = { id: s.id, model: s.model, listModels: () => s.listModels(), text: (q) => s.text(q), structured: (q) => (limits.push({ purpose: q.purpose, timeoutMs: q.timeoutMs }), s.structured(q)) };
    const out = await generateScenario(p, lessPlan(1), content, ID);
    expect(out.ok).toBe(true);
    const review = limits.slice(limits.findIndex((x) => x.purpose === REVIEW_PURPOSE));
    expect(review.map((x) => x.purpose)).toEqual([REVIEW_PURPOSE, 'shorten']);
    for (const x of review) expect(x.timeoutMs, x.purpose).toBe(REVIEW_TIMEOUT_MS);
    expect(limits.filter((x) => x.purpose === 'generate_point').every((x) => x.timeoutMs === GENERATE_TIMEOUT_MS)).toBe(true);
  });

  test("the dev recorder is told why a review call was asked again (onReask passed through)", async () => {
    const told: string[] = [];
    const s = new ScriptedProvider(script(1, [
      { purpose: REVIEW_PURPOSE, reply: { reveal: 7 } }, { purpose: REVIEW_PURPOSE, reply: { reveal: 7 } }, { purpose: REVIEW_PURPOSE, reply: { keep: true } },
    ]));
    let reviewing = false;
    const p: Provider = {
      id: s.id, model: s.model, listModels: () => s.listModels(), text: (q) => s.text(q),
      structured: (q) => ((reviewing = q.purpose === REVIEW_PURPOSE), s.structured(q)),
      onReask: (why) => void (reviewing && told.push(why)),
    };
    const out = await generateScenario(p, lessPlan(1), content, ID);
    expect(out.ok).toBe(true);
    expect(told).toEqual(['unusable reply', 'unusable reply']);
  });

  test('a provider that throws during the review: the scenario stands; the record keeps the point, the reveal before and the calls made', async () => {
    const before = await unreviewed(1);
    const s = new ScriptedProvider(script(1, [{ purpose: REVIEW_PURPOSE, reply: { keep: true } }]));
    const p: Provider = {
      id: s.id, model: s.model, listModels: () => s.listModels(), text: (q) => s.text(q),
      structured: async (q) => { if (q.purpose === REVIEW_PURPOSE) throw new Error('made-up provider fault'); return s.structured(q); },
    };
    let report: ReviewReport | null = null;
    const out = await generateScenario(p, lessPlan(1), content, ID, { onReview: (x) => (report = x) });
    expect(out.ok && bytes(out.value.scenario)).toBe(bytes(before));
    expect(report).toMatchObject({ ran: true, outcome: 'refused', why: 'call failed (threw)', point: 1, oldReveal: REASON_HERE, calls: 1, problems: ['made-up provider fault'] });
  });

  test("the app's dev attempt record keeps the review, without the reveals' texts", async () => {
    const put: unknown[] = [];
    const s = new ScriptedProvider(script(1, [{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }]));
    const rec = startAttemptRecord({ dev: true, store: { putDevRecord: async (_k, v) => void put.push(v) }, provider: s, plan: lessPlan(1), scenarioId: ID });
    const out = await generateScenario(s, lessPlan(1), content, ID, { onAttempt: rec.onAttempt, onReview: rec.onReview });
    await rec.finish(out);
    const record = put[0] as AttemptRecord;
    expect(record.review).toMatchObject({ ran: true, outcome: 'rewritten', point: 1, calls: 1, reasked: false });
    expect(Object.keys(record.review!)).not.toContain('oldReveal');
    expect(Object.keys(record.review!)).not.toContain('newReveal');
    expect(JSON.stringify(record)).not.toContain(NEW_REASON);
  });
});

describe('the byte guard', () => {
  test('mutated: another reveal, a notice, the question, the brief, the depth, key order, an added point: each refused', async () => {
    const before = await unreviewed(1);
    const at = (s: Scenario, i: number, f: (p: Scenario['points'][number]) => Scenario['points'][number]) => ({ ...s, points: s.points.map((p, j) => (j === i ? f(p) : p)) });
    const withNew = at(before, 1, (p) => ({ ...p, reveal: NEW_REASON }));
    expect(guard(before, withNew, 1).ok).toBe(true);
    const mutants: [string, Scenario][] = [
      ['another reveal', at(withNew, 0, (p) => ({ ...p, reveal: `${p.reveal} ` }))],
      ['a notice', at(withNew, 1, (p) => ({ ...p, notices: p.notices.map((n, j) => (j === 0 ? { ...n, text: `${n.text}!` } : n)) }))],
      ['the question', at(withNew, 1, (p) => ({ ...p, question: `${p.question} ` }))],
      ['the brief', { ...withNew, brief: `${withNew.brief} ` }],
      ['the depth', at(withNew, 1, (p) => ({ ...p, depth: { ...p.depth!, when: `${p.depth!.when} ` } }))],
      ['key order', at(withNew, 1, (p) => { const { question, ...rest } = p; return { ...rest, question } as typeof p; })],
      ['an added point', { ...withNew, points: [...withNew.points, withNew.points[0]] }],
      // Bytes equal once the reveal is put back, but the reveal is no longer a text: only the path check sees it.
      ['the reveal made an object', at(before, 1, (p) => ({ ...p, reveal: { text: NEW_REASON } as unknown as string }))],
    ];
    for (const [name, m] of mutants) expect(guard(before, m, 1).ok, name).toBe(false);
  });

  test('the pass itself, with the way a reply is put on the scenario mutated to touch another field: refused by the guard', async () => {
    const plain = await run(1, [], { review: false });
    // What the writing checked the scenario against, rebuilt: the plan as written with the fit's choice, the situation, the points.
    let plan = planAsWritten(lessPlan(1), content);
    const chose = plain.fit?.chose;
    if (chose) plan = withFit(plan, { dealType: chose.deal_type, ...(chose.topic === undefined ? {} : { topic: chose.topic }) });
    const points = plain.scenario.points.map((p): WrittenPoint => {
      const [key, second, third] = p.notices;
      return { question: p.question, key, second, ...(third ? { third } : {}), reveal: p.reveal } as WrittenPoint;
    });
    const args = (p: ScriptedProvider) => ({
      p, scenario: plain.scenario, call: { signal: undefined }, describe: () => null,
      content, plan, situation: plain.situation, points, gave: null,
    });
    const reply: ScriptEntry[] = [{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }];
    const clean = await reviewPass(args(new ScriptedProvider(reply)));
    expect('report' in clean && clean.report).toMatchObject({ outcome: 'rewritten' });
    const mutated = await reviewPass({
      ...args(new ScriptedProvider(reply)),
      apply: (s, k, r) => { const a = applyReply(s, k, r); return { ...a, brief: `${a.brief} ` }; },
    });
    expect('report' in mutated && mutated.report).toMatchObject({ outcome: 'refused', why: 'guard' });
    expect('scenario' in mutated && bytes(mutated.scenario)).toBe(bytes(plain.scenario));
    // The guard is held again after a shortening: a reveal put in place with another field touched only once shortened is refused too.
    const long = `${NEW_REASON}${PAST_CAP}`;
    const describe = (issues: readonly { length?: number }[], r: unknown) => [{ path: 'reveal', field: 'the reveal', limit: LESS_REVEAL_MAX, length: issues[0].length!, text: (r as { reveal: string }).reveal }];
    const shortened = await reviewPass({
      ...args(new ScriptedProvider([{ purpose: REVIEW_PURPOSE, reply: { reveal: long } }, { purpose: 'shorten', reply: { texts: [{ field: 'the reveal', text: NEW_REASON }] } }])),
      describe,
      apply: (s, k, r) => { const a = applyReply(s, k, r); return r.reveal === NEW_REASON ? { ...a, brief: `${a.brief} ` } : a; },
    });
    expect('report' in shortened && shortened.report).toMatchObject({ outcome: 'refused', why: 'guard', reasked: true });
    expect('scenario' in shortened && bytes(shortened.scenario)).toBe(bytes(plain.scenario));
  });
});

describe('room', () => {
  test('the prompt fits its room for the largest scenario these tests build (system 1,190 of 2,400; user 5,247 of 13,800), and a user text past its room is skipped, never sent cut', async () => {
    const r = await run(2, [{ purpose: REVIEW_PURPOSE, reply: { keep: true } }]);
    const [call] = reviewCalls(r);
    expect(call.system.length).toBeLessThanOrEqual(REVIEW_SYSTEM_ROOM);
    expect(call.user.length).toBeLessThanOrEqual(REVIEW_USER_ROOM);
    // A user text past its room: no call, the scenario stands.
    const huge = { ...r.scenario, brief: 'b'.repeat(REVIEW_USER_ROOM) };
    const p = new ScriptedProvider([{ purpose: REVIEW_PURPOSE, reply: { reveal: NEW_REASON } }]);
    const skipped = await reviewPass({ p, scenario: huge, call: { signal: undefined }, describe: () => null, content, plan: base, situation: r.situation, points: [], gave: null });
    expect('report' in skipped && skipped.report).toMatchObject({ ran: false, outcome: 'skipped', why: 'over its room', calls: 0 });
    expect(p.calls).toHaveLength(0);
  });
});
