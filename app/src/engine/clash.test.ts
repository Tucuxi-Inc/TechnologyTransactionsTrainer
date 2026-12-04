// Task 69: the clash check after the situation. One call per scenario whose plan has a "do less" point, after the situation passed its
// checks and before it is handed over; `rewrite` asks for ONE rewrite through the situation's own re-ask, with the clash line sent whole.
// Every test runs on a scripted provider (no model, no network). Test content and made-up statements only.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { testContent } from '@/test-content';
import { startAttemptRecord, type AttemptRecord } from '@/store/attempt-record';
import type { Provider, StructuredRequest } from '@/provider/types';
import type { Context } from '@/content/context-poles';
import type { Scenario } from '@/content/schema';
import { assemble, roomOf } from '@/engine/budget';
import {
  FEEDBACK_HEAD, FEEDBACK_LINE_MAX, GENERATE_TIMEOUT_MS, generateScenario, planAsWritten, REASK_HEAD, reaskText, shownSituation, SHOWN_LEAD, SITUATION_MAX_TOKENS,
  situationWithoutMadeUp,
} from '@/engine/generate';
import { SituationSchema } from '@/engine/generate-shape';
import type { Attempt, ClashReport, GenerateOptions, Situation, SituationDraft, SituationReply, WrittenPoint } from '@/engine/generate';
import type { GeneratePlan, Target } from '@/engine/picker';
import {
  CLASH_LINE, CLASH_MAX_TOKENS, CLASH_ON, CLASH_PURPOSE, CLASH_SYSTEM, CLASH_SYSTEM_ROOM, CLASH_TIMEOUT_MS, CLASH_USER_ROOM, ClashSchema, clashCheck, clashFinding, clashUser,
} from '@/engine/clash';
import { situationText } from '@/engine/review';
import { anchorLine } from '@/engine/generate-checks';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry, ScriptedCall } from '@/provider/scripted';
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
const ID = 'g-157';
const ORIGINAL = situationReply as unknown as SituationReply;
/** A rewrite every situation check passes: one fact's text changed. */
const REWRITTEN: SituationReply = { ...clone(ORIGINAL), facts: { ...clone(ORIGINAL.facts), where: { ...clone(ORIGINAL.facts.where), text: 'The draft names New York law and New York courts, Larkspur\'s usual choice.' } } };
/** A rewrite a situation check refuses: its brief uses a word the situation's rules refuse. */
const REFUSED: SituationReply = { ...clone(ORIGINAL), brief: `${ORIGINAL.brief} Signing as it stands would be wrong.` };
/** A clash of more than 200 characters, so the line would be cut under the cap. */
const CLASH = 'The brief says Tidewell runs its own cooling units and the API only suggests routes, so the exposure the statement concedes is small, while the ask says the partner wants unlimited liability for spoiled cargo; the statement assumes our leverage is weak, and nothing here says so.';
const PASS = { verdict: 'pass', clash: '', where: '' };
const REWRITE = { verdict: 'rewrite', clash: CLASH, where: 'fact:what' };

/** The writing's script: the fit call where due, the situation, `check` (the clash check's replies and the rewrite's), then the points and the review. */
function script(at: number | null, check: ScriptEntry[]): ScriptEntry[] {
  const points = clone(fixturePoints as unknown as WrittenPoint[]);
  return [
    ...(at === null ? [] : [{ purpose: 'fit' as const, reply: { deal_type: base.dealType, topic: 'Liability caps' } }]),
    { purpose: 'generate_scenario', reply: ORIGINAL },
    ...check,
    ...points.map((x, i): ScriptEntry => ({ purpose: 'generate_point', reply: i === at ? { ...x, reveal: REASON_HERE } : x })),
    { purpose: 'review_reveal', reply: { keep: true } },
  ];
}
/** The "do less" point's reason as written (within its cap; the names the situation holds). */
const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";

interface Run { scenario: Scenario | null; message?: string; report: ClashReport | null; calls: ScriptedCall[]; situation: Situation | null; draft: SituationDraft | null; events: string[]; attempts: Attempt[]; reqs: StructuredRequest<unknown>[] }

async function run(at: number | null, check: ScriptEntry[], opts: GenerateOptions = {}, wrap?: (p: Provider) => Provider): Promise<Run> {
  const calls: ScriptedCall[] = [];
  const reqs: StructuredRequest<unknown>[] = [];
  const events: string[] = [];
  const attempts: Attempt[] = [];
  let report: ClashReport | null = null;
  let situation: Situation | null = null;
  let draft: SituationDraft | null = null;
  const s = new ScriptedProvider(script(at, check), { onCall: (c) => (calls.push(c), events.push(`call:${c.purpose}`)) });
  const seen: Provider = { id: s.id, model: s.model, listModels: () => s.listModels(), text: (q) => s.text(q), structured: (q) => (reqs.push(q as StructuredRequest<unknown>), s.structured(q)) };
  const out = await generateScenario(wrap ? wrap(seen) : seen, at === null ? base : lessPlan(at), content, ID, {
    // The check is off by default (R-CD); these tests are of the check, so each run turns it on unless a test says otherwise.
    clash: true,
    ...opts,
    onAttempt: (a) => attempts.push(a),
    onClash: (r) => ((report = r), events.push('onClash')),
    onSituation: (d, x) => ((draft = d), (situation = x), events.push('onSituation')),
  });
  return { scenario: out.ok ? out.value.scenario : null, ...(out.ok ? {} : { message: out.message }), report, calls, situation, draft, events, attempts, reqs };
}

const bytes = (x: unknown) => JSON.stringify(x);
const purposes = (r: Run) => r.calls.map((c) => c.purpose);
/** The writing with the check switched off: what every refused or failed check must give back, byte for byte. */
const unchecked = async (at = 1) => run(at, [], { clash: false });
/** The rewrite's calls: every situation call after the first. */
const rewriteCalls = (r: Run) => r.calls.filter((c) => c.purpose === 'generate_scenario').slice(1);

describe("the prompt is the replay's, byte for byte", () => {
  test('the system prompt, the purpose, the reply room and the reply schema', () => {
    expect(CLASH_SYSTEM).toBe(
      'You read a short work situation for a technology transactions counsel, and a statement about one habit of an experienced counsel: when it applies, less than the full work is done, and the statement says what is done instead and what is given up.\nDecide whether the statement\'s case holds in this situation as written.\nReply in JSON with three fields:\n- verdict: "pass" if nothing in the situation makes the statement\'s case false or only partly true; "rewrite" if something does.\n- clash: for "rewrite", one sentence naming what in the situation makes the case false or only partly true; for "pass", an empty string.\n- where: for "rewrite", where that is: "anchor", "brief", "ask", "fact:<word>" with the fact\'s word (who, what, when, where, why or how), or "statement" if the statement itself does not fit this deal; for "pass", an empty string.',
    );
    expect(CLASH_PURPOSE).toBe('clash_check');
    expect(CLASH_MAX_TOKENS).toBe(300);
    expect(Object.keys(ClashSchema.shape)).toEqual(['verdict', 'clash', 'where']);
    expect(ClashSchema.safeParse({ verdict: 'rewrite', clash: 'x'.repeat(600), where: 'y'.repeat(80) }).success).toBe(true);
    expect(ClashSchema.safeParse({ verdict: 'rewrite', clash: 'x'.repeat(601), where: '' }).success).toBe(false);
    expect(ClashSchema.safeParse({ verdict: 'rewrite', clash: '', where: 'y'.repeat(81) }).success).toBe(false);
    expect(ClashSchema.safeParse({ verdict: 'maybe', clash: '', where: '' }).success).toBe(false);
  });

  test('the user message: the anchor line, the ask, the brief, the facts with marks and whys, a blank line, then the statement; nothing else of the depth', () => {
    const sc = {
      ask: { name: 'Pat', role: 'Head of Sales', text: 'Can we sign?' },
      brief: 'A made-up brief.',
      facts: [{ word: 'who', matters: 'yes', text: 'Fact one.', why: 'Why one.' }, { word: 'what', matters: 'most', text: 'Fact two.', why: 'Why two.' }],
    } as unknown as Scenario;
    // A depth with every field the stored point holds, and a field it never holds (a note), which is not read.
    const depth = { level: 'concede', when: 'W.', instead: 'sign', insteadSays: 'Signs.', givesUp: 'G.', noteForLater: 'N.', statement: 'zq', call: 'expert', detail: 'expert', note: 'Zq a note that is never sent.' } as never;
    const lines = [
      'Ask, from Pat (Head of Sales): Can we sign?',
      'Brief: A made-up brief.',
      'Facts:',
      '- who (matters: yes): Fact one. Why: Why one.',
      '- what (matters: most): Fact two. Why: Why two.',
      '',
      'Statement:',
      'Kind: concede',
      'When: W.',
      'Instead (sign): Signs.',
      'Gives up: G.',
      'Note for later: N.',
    ];
    expect(clashUser(sc, 'An anchor line.', depth)).toBe(['Anchor (the line the situation was written from): An anchor line.', ...lines].join('\n'));
    // No anchor line: none is written.
    expect(clashUser(sc, null, depth)).toBe(lines.join('\n'));
    expect(clashUser(sc, null, depth)).not.toContain('never sent');
  });

  test('the call the app makes sends that prompt, on the draft as it would be handed over, with the plan\'s statement and anchor line', async () => {
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: PASS }]);
    const call = r.calls.find((c) => c.purpose === CLASH_PURPOSE)!;
    expect(call.system).toBe(CLASH_SYSTEM);
    const sc = r.scenario!;
    // The statement as the stored "do less" point holds it; the anchor line the situation prompt was given (the runner records the same).
    const line = anchorLine(planAsWritten(lessPlan(1), content), content, ID);
    expect(line).not.toBeNull();
    expect(call.user).toBe(clashUser(r.draft!, line, sc.points[1].depth!));
    expect(call.user.startsWith(`Anchor (the line the situation was written from): ${line}\nAsk, from `)).toBe(true);
    const req = r.reqs.find((x) => x.purpose === CLASH_PURPOSE)!;
    expect(req.maxTokens).toBe(CLASH_MAX_TOKENS);
    expect(req.timeoutMs).toBe(CLASH_TIMEOUT_MS);
  });
});

describe('when it runs', () => {
  test('a plan with a "do less" point: one check, after the situation and its checks, before onSituation and before any point', async () => {
    for (const at of [0, 1, 2]) {
      const r = await run(at, [{ purpose: CLASH_PURPOSE, reply: PASS }]);
      expect(purposes(r).filter((p) => p === CLASH_PURPOSE), String(at)).toHaveLength(1);
      expect(r.events.indexOf(`call:${CLASH_PURPOSE}`)).toBe(r.events.indexOf('call:generate_scenario') + 1);
      expect(r.events.indexOf('onClash')).toBeLessThan(r.events.indexOf('onSituation'));
      expect(r.events.indexOf('onSituation')).toBeLessThan(r.events.indexOf('call:generate_point'));
      expect(r.report).toMatchObject({ ran: true, outcome: 'passed', verdict: 'pass', rewritten: false, callsCheck: 1, callsRewrite: 0, calls: 1 });
    }
  });

  test('no "do less" point: no call, skipped "no do-less point"', async () => {
    const r = await run(null, []);
    expect(purposes(r)).not.toContain(CLASH_PURPOSE);
    expect(r.report).toEqual({ ran: false, outcome: 'skipped', why: 'no do-less point', rewritten: false, msCheck: 0, msRewrite: 0, callsCheck: 0, callsRewrite: 0, calls: 0 });
  });

  test("off by default (R-CD): with no option given, no clash_check call and the situation is byte for byte the check switched off", async () => {
    expect(CLASH_ON).toBe(false);
    const off = await unchecked();
    const byDefault = await run(1, [], { clash: undefined });
    expect(purposes(byDefault)).not.toContain(CLASH_PURPOSE);
    expect(byDefault.report).toMatchObject({ ran: false, outcome: 'skipped', why: 'switched off', calls: 0 });
    expect(bytes(byDefault.situation)).toBe(bytes(off.situation));
    expect(bytes(byDefault.draft)).toBe(bytes(off.draft));
    expect(bytes(byDefault.scenario)).toBe(bytes(off.scenario));
    expect(byDefault.calls.map((c) => c.purpose)).toEqual(off.calls.map((c) => c.purpose));
  });

  test("switched off (the runner's TTT_CLASH=off): no call, skipped \"switched off\"; on only when asked", async () => {
    const off = await unchecked();
    expect(purposes(off)).not.toContain(CLASH_PURPOSE);
    expect(off.report).toMatchObject({ ran: false, outcome: 'skipped', why: 'switched off', calls: 0 });
    const on = await run(1, [{ purpose: CLASH_PURPOSE, reply: PASS }], { clash: true });
    expect(purposes(on)).toContain(CLASH_PURPOSE);
  });

  test('never after the learner has the situation: a situation handed back is written on with no check, and no report', async () => {
    const first = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: REWRITTEN }]);
    expect(first.report?.outcome).toBe('rewritten');
    // The session screen's writing of the points: the situation handed over, passed back.
    const calls: ScriptedCall[] = [];
    let report: ClashReport | null = null;
    const points = clone(fixturePoints as unknown as WrittenPoint[]).map((x, i): ScriptEntry => ({ purpose: 'generate_point', reply: i === 1 ? { ...x, reveal: REASON_HERE } : x }));
    const out = await generateScenario(new ScriptedProvider([...points, { purpose: 'review_reveal', reply: { keep: true } }], { onCall: (c) => calls.push(c) }), lessPlan(1), content, ID, {
      clash: true, situation: first.situation!, onClash: (x) => (report = x),
    });
    expect(out.ok).toBe(true);
    expect(calls.map((c) => c.purpose)).not.toContain(CLASH_PURPOSE);
    expect(calls.map((c) => c.purpose)).not.toContain('generate_scenario');
    expect(report).toBeNull();
    // The rewritten situation carried through to the points, and is the one the scenario holds.
    expect(out.ok && out.value.scenario.facts.find((f) => f.word === 'where')!.text).toBe(REWRITTEN.facts.where.text);
    expect(out.ok && bytes(out.value.scenario)).toBe(bytes(first.scenario));
  });
});

describe('what happens to the verdict', () => {
  test('pass: the situation, the draft and the scenario are byte for byte those written with the check off', async () => {
    const off = await unchecked();
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: PASS }]);
    expect(bytes(r.situation)).toBe(bytes(off.situation));
    expect(bytes(r.draft)).toBe(bytes(off.draft));
    expect(bytes(r.scenario)).toBe(bytes(off.scenario));
    expect(rewriteCalls(r)).toHaveLength(0);
  });

  test('rewrite: ONE situation re-ask, built as the replay built it, the clash line whole (over 200 characters)', async () => {
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: REWRITTEN }]);
    const again = rewriteCalls(r);
    expect(again).toHaveLength(1);
    const line = `- the reply: the situation makes the statement's case false or only partly true: ${CLASH}`;
    expect(line.length).toBeGreaterThan(FEEDBACK_LINE_MAX);
    expect(again[0].user.split('\n')).toContain(line);
    expect(r.report).toMatchObject({ line, outcome: 'rewritten', rewritten: true, verdict: 'rewrite', clash: CLASH, where: 'fact:what', formOk: true, callsCheck: 1, callsRewrite: 1, calls: 2 });
    // Script C's request, rebuilt as it built it: the first situation ask's system; its scenario slot read back from its user text, with
    // the re-ask in the conversation slot (the prompt's loan and the conversation's), the kept reply shown back only where the whole fits.
    const [first] = r.calls.filter((c) => c.purpose === 'generate_scenario');
    expect(first.user.startsWith('SCENARIO\n')).toBe(true);
    const scenario = first.user.slice('SCENARIO\n'.length);
    const shows = ['answer'] as const;
    const room = roomOf('conversation', shows);
    // The kept reply as the step kept it: parsed, then read as every reply is (situationWithoutMadeUp).
    const whole = [SHOWN_LEAD, shownSituation(situationWithoutMadeUp(SituationSchema.parse(ORIGINAL) as SituationReply)), REASK_HEAD, line].join('\n');
    const text = whole.length <= room ? whole : [FEEDBACK_HEAD, line].join('\n');
    const replay = assemble({ scenario, conversation: text }, { lend: [{ to: 'scenario', from: ['point'] }, { to: 'conversation', from: shows }] });
    expect(again[0].system).toBe(first.system);
    expect(again[0].user).toBe(replay.user);
    expect(r.report!.shown).toBe(whole.length <= room);
    const req = r.reqs.filter((x) => x.purpose === 'generate_scenario')[1];
    expect(req.maxTokens).toBe(SITUATION_MAX_TOKENS);
    // The rewrite is a situation call: the writing's limit, not the check's.
    expect(req.timeoutMs).toBe(GENERATE_TIMEOUT_MS);
  });

  test("rewrite where the whole re-ask does not fit its room (the real sessions' case): the line alone under its head, Script C's `whole` mode", async () => {
    // A clash near its 600-character cap takes the kept reply shown back, the heads and the line past the conversation slot's room.
    const long = `${CLASH} ${'The ask and the brief both say the partner wants it signed now. '.repeat(5)}`.slice(0, 590).trim();
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: { ...REWRITE, clash: long } }, { purpose: 'generate_scenario', reply: REWRITTEN }]);
    const line = `- the reply: the situation makes the statement's case false or only partly true: ${long}`;
    const room = roomOf('conversation', ['answer']);
    const shown = shownSituation(situationWithoutMadeUp(SituationSchema.parse(ORIGINAL) as SituationReply));
    expect([SHOWN_LEAD, shown, REASK_HEAD, line].join('\n').length).toBeGreaterThan(room);
    const [first, again] = r.calls.filter((c) => c.purpose === 'generate_scenario');
    const scenario = first.user.slice('SCENARIO\n'.length);
    const replay = assemble({ scenario, conversation: [FEEDBACK_HEAD, line].join('\n') }, { lend: [{ to: 'scenario', from: ['point'] }, { to: 'conversation', from: ['answer'] }] });
    expect(again.user).toBe(replay.user);
    expect(again.user).not.toContain(SHOWN_LEAD);
    expect(r.report).toMatchObject({ outcome: 'rewritten', shown: false, line });
  });

  test('rewrite kept: the rewritten situation is handed over and used for the points; recorded with the situation before and after', async () => {
    const off = await unchecked();
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: REWRITTEN }]);
    expect(r.situation!.facts.where.text).toBe(REWRITTEN.facts.where.text);
    expect(r.scenario!.facts.find((f) => f.word === 'where')!.text).toBe(REWRITTEN.facts.where.text);
    // Only that fact differs from the situation the check was given.
    const { facts: a, ...restA } = r.situation!;
    const { facts: b, ...restB } = off.situation!;
    expect(bytes(restA)).toBe(bytes(restB));
    expect(bytes({ ...a, where: null })).toBe(bytes({ ...b, where: null }));
    // No second check of the rewritten situation (ruling R-CC, as the replay).
    expect(purposes(r).filter((p) => p === CLASH_PURPOSE)).toHaveLength(1);
    // Each point's prompt was written against the rewritten situation.
    for (const c of r.calls.filter((x) => x.purpose === 'generate_point')) expect(c.user).toContain('New York law');
    expect(r.report!.situationBefore).toBe(situationText(off.draft as Scenario));
    expect(r.report!.situationAfter).toBe(situationText(r.draft as Scenario));
    expect(r.report!.situationAfter).not.toBe(r.report!.situationBefore);
    // Its call is a situation attempt marked clash.
    const marked = r.attempts.filter((x) => x.clash);
    expect(marked).toEqual([expect.objectContaining({ step: 'situation', ok: true, clash: true })]);
  });

  test('rewrite refused by a situation check: not asked again; the original situation and the planned "do less" point stand, byte for byte', async () => {
    const off = await unchecked();
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: REFUSED }, { purpose: 'generate_scenario', reply: REWRITTEN }]);
    expect(rewriteCalls(r)).toHaveLength(1);
    expect(purposes(r).filter((p) => p === CLASH_PURPOSE)).toHaveLength(1);
    expect(r.report).toMatchObject({ ran: true, outcome: 'refused', why: 'checks', rewritten: false, callsRewrite: 1 });
    expect(r.report!.problems!.length).toBeGreaterThan(0);
    expect(r.report!.situationAfter).toContain('would be wrong');
    expect(bytes(r.situation)).toBe(bytes(off.situation));
    expect(bytes(r.scenario)).toBe(bytes(off.scenario));
    // The "do less" point is written as planned, with its depth.
    expect(r.scenario!.points[1].depth?.statement).toBe('zq42orchard');
    expect(r.attempts.filter((x) => x.clash)).toEqual([expect.objectContaining({ step: 'situation', ok: false, clash: true })]);
  });

  test('rewrite unusable: the usual re-asks of an unusable reply (three calls, each the same ask), then the original stands, recorded failed', async () => {
    const off = await unchecked();
    const bad = { purpose: 'generate_scenario', reply: { brief: 7 } } as ScriptEntry;
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, bad, bad, bad]);
    const again = rewriteCalls(r);
    expect(again).toHaveLength(3);
    expect(new Set(again.map((c) => c.user)).size).toBe(1);
    expect(r.report).toMatchObject({ outcome: 'failed', why: 'rewrite failed (unusable)', rewritten: false, callsRewrite: 3 });
    expect(bytes(r.scenario)).toBe(bytes(off.scenario));
    expect(r.calls.filter((c) => c.purpose === 'shorten')).toHaveLength(0);
  });

  test('rewrite call failed: the original stands, recorded failed', async () => {
    const off = await unchecked();
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: { fail: 'network' } }]);
    expect(r.report).toMatchObject({ outcome: 'failed', why: 'rewrite failed (network)', rewritten: false });
    expect(bytes(r.scenario)).toBe(bytes(off.scenario));
  });

  test('rewrite call timed out, or the provider threw on it: the original situation and plan stand, each recorded', async () => {
    const off = await unchecked();
    const timed = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: { fail: 'timeout' } }]);
    expect(timed.report).toMatchObject({ outcome: 'failed', why: 'rewrite timed out', rewritten: false, callsRewrite: 1 });
    expect(bytes(timed.situation)).toBe(bytes(off.situation));
    expect(bytes(timed.scenario)).toBe(bytes(off.scenario));
    let situations = 0;
    const threw = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }], {}, (p) => ({
      ...p, structured: async (q) => { if (q.purpose === 'generate_scenario' && situations++ > 0) throw new Error('made-up fault in the rewrite'); return p.structured(q); },
    }));
    expect(threw.report).toMatchObject({ outcome: 'failed', why: 'rewrite failed (threw)', rewritten: false, problems: ['made-up fault in the rewrite'] });
    expect(bytes(threw.situation)).toBe(bytes(off.situation));
    expect(bytes(threw.scenario)).toBe(bytes(off.scenario));
    expect(threw.scenario!.points[1].depth?.statement).toBe('zq42orchard');
  });

  test('the learner leaving during the rewrite: cancelled; nothing is handed over and no point is asked for', async () => {
    const controller = new AbortController();
    const purposesSeen: string[] = [];
    let handed = false;
    let situations = 0;
    const out = await generateScenario(
      new ScriptedProvider(script(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: { hang: true } }]), {
        onCall: (c) => { purposesSeen.push(c.purpose); if (c.purpose === 'generate_scenario' && situations++ > 0) queueMicrotask(() => controller.abort()); },
      }),
      lessPlan(1), content, ID, { clash: true, signal: controller.signal, onSituation: () => (handed = true) },
    );
    expect(out).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(handed).toBe(false);
    expect(purposesSeen).toEqual(['fit', 'generate_scenario', CLASH_PURPOSE, 'generate_scenario']);
  });

  test('the check call failed, unusable, or a rewrite naming no clash: the original stands, the "do less" point stays, each recorded', async () => {
    const off = await unchecked();
    const failed = await run(1, [{ purpose: CLASH_PURPOSE, reply: { fail: 'network' } }]);
    expect(failed.report).toMatchObject({ ran: true, outcome: 'failed', why: 'call failed (network)', callsCheck: 1, rewritten: false });
    expect(bytes(failed.scenario)).toBe(bytes(off.scenario));
    const bad = { purpose: CLASH_PURPOSE, reply: { verdict: 'maybe' } } as ScriptEntry;
    const unusable = await run(1, [bad, bad, bad]);
    expect(unusable.report).toMatchObject({ outcome: 'failed', why: 'call failed (unusable)', callsCheck: 3 });
    expect(bytes(unusable.scenario)).toBe(bytes(off.scenario));
    const unclear = await run(1, [{ purpose: CLASH_PURPOSE, reply: { verdict: 'rewrite', clash: '  ', where: 'brief' } }]);
    expect(unclear.report).toMatchObject({ outcome: 'failed', why: 'unclear reply', formOk: false, callsRewrite: 0 });
    expect(rewriteCalls(unclear)).toHaveLength(0);
    expect(bytes(unclear.scenario)).toBe(bytes(off.scenario));
    for (const x of [failed, unusable, unclear]) expect(x.scenario!.points.some((p) => p.depth?.statement === 'zq42orchard')).toBe(true);
  });

  test('a provider that throws during the check: the original stands, recorded failed', async () => {
    const off = await unchecked();
    const r = await run(1, [], {}, (p) => ({ ...p, structured: async (q) => { if (q.purpose === CLASH_PURPOSE) throw new Error('made-up provider fault'); return p.structured(q); } }));
    expect(r.report).toMatchObject({ outcome: 'failed', why: 'call failed (threw)', problems: ['made-up provider fault'] });
    expect(bytes(r.scenario)).toBe(bytes(off.scenario));
  });

  test('a writing cancelled during the check is cancelled; nothing is handed over', async () => {
    const controller = new AbortController();
    let handed = false;
    const out = await generateScenario(
      new ScriptedProvider(script(1, [{ purpose: CLASH_PURPOSE, reply: { hang: true } }]), { onCall: (c) => c.purpose === CLASH_PURPOSE && queueMicrotask(() => controller.abort()) }),
      lessPlan(1), content, ID, { clash: true, signal: controller.signal, onSituation: () => (handed = true) },
    );
    expect(out).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(handed).toBe(false);
  });
});

describe('the clash line, and every other line', () => {
  test('the clash line reaches the writer whole; every other feedback line keeps the 200-character cap', () => {
    const long = 'x'.repeat(400);
    const said = reaskText([clashFinding(CLASH), { path: 'brief', problem: 'brief: long', says: long }], 'a reply', 10);
    const lines = said!.text.split('\n').slice(1);
    expect(lines[0]).toBe(`- the reply: ${CLASH_LINE.replace('{clash}', CLASH)}`);
    expect(lines[0].length).toBeGreaterThan(FEEDBACK_LINE_MAX);
    expect(lines[1].length).toBe(FEEDBACK_LINE_MAX + 2);
    expect(CLASH_LINE).toBe("the situation makes the statement's case false or only partly true: {clash}");
    // The clash is trimmed, and a `$` in it is taken as written.
    expect(clashFinding('  a $& b  ').says).toBe("the situation makes the statement's case false or only partly true: a $& b");
  });
});

describe('time, calls and the limit', () => {
  afterEach(() => vi.useRealTimers());

  test('a check call that never returns: at 45 s, not before, the original stands, recorded "timed out", not asked again', async () => {
    const off = await unchecked();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let settled = false;
    const pending = run(1, [{ purpose: CLASH_PURPOSE, reply: { hang: true } }, { purpose: CLASH_PURPOSE, reply: REWRITE }]).then((r) => ((settled = true), r));
    await vi.advanceTimersByTimeAsync(CLASH_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const r = await pending;
    expect(CLASH_TIMEOUT_MS).toBe(45_000);
    expect(r.report).toMatchObject({ outcome: 'failed', why: 'timed out', callsCheck: 1 });
    expect(r.calls.filter((c) => c.purpose === CLASH_PURPOSE)).toHaveLength(1);
    expect(bytes(r.scenario)).toBe(bytes(off.scenario));
    expect(vi.getTimerCount()).toBe(0);
  });

  test('the time of the check and of the rewrite are each recorded', async () => {
    const slow = (p: Provider): Provider => ({ ...p, structured: async (q) => { if (q.purpose === CLASH_PURPOSE || q.purpose === 'generate_scenario') await new Promise((ok) => setTimeout(ok, 15)); return p.structured(q); } });
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: REWRITTEN }], {}, slow);
    expect(r.report!.msCheck).toBeGreaterThanOrEqual(14);
    expect(r.report!.msRewrite).toBeGreaterThanOrEqual(14);
    const passed = await run(1, [{ purpose: CLASH_PURPOSE, reply: PASS }], {}, slow);
    expect(passed.report!.msCheck).toBeGreaterThanOrEqual(14);
    expect(passed.report!.msRewrite).toBe(0);
  });
});

describe('room', () => {
  test('the prompt fits its room for the scenario these tests build; one past it is skipped, never sent cut', async () => {
    const r = await run(1, [{ purpose: CLASH_PURPOSE, reply: PASS }]);
    const call = r.calls.find((c) => c.purpose === CLASH_PURPOSE)!;
    expect(CLASH_SYSTEM.length).toBeLessThanOrEqual(CLASH_SYSTEM_ROOM);
    expect(call.user.length).toBeLessThanOrEqual(CLASH_USER_ROOM);
    expect([CLASH_SYSTEM_ROOM, CLASH_USER_ROOM]).toEqual([2400, 13800]);
    let called = 0;
    const p = { structured: async () => (called++, { ok: false, reason: 'provider', message: 'not to be called' }) } as unknown as Provider;
    const depth = r.scenario!.points[1].depth!;
    const at = (brief: string) => clashCheck<Situation>({ p, signal: undefined, on: true, draft: { ...r.draft!, brief }, anchorLine: null, depth, rewrite: async () => { throw new Error('no rewrite'); } });
    const fits = clashUser({ ...r.draft!, brief: '' }, null, depth).length;
    const over = await at('b'.repeat(CLASH_USER_ROOM - fits + 1));
    expect(over).toMatchObject({ rewritten: null, report: { ran: false, outcome: 'skipped', why: 'over its room', calls: 0 } });
    expect(called).toBe(0);
    // At its room exactly, it is sent.
    await at('b'.repeat(CLASH_USER_ROOM - fits));
    expect(called).toBe(1);
  });
});

describe("the app's dev attempt record", () => {
  test('keeps the check without the model\'s texts or the situation\'s', async () => {
    const put: unknown[] = [];
    const s = new ScriptedProvider(script(1, [{ purpose: CLASH_PURPOSE, reply: REWRITE }, { purpose: 'generate_scenario', reply: REWRITTEN }]));
    const rec = startAttemptRecord({ dev: true, store: { putDevRecord: async (_k, v) => void put.push(v) }, provider: s, plan: lessPlan(1), scenarioId: ID });
    const out = await generateScenario(s, lessPlan(1), content, ID, { clash: true, onAttempt: rec.onAttempt, onClash: rec.onClash });
    await rec.finish(out);
    const record = put[0] as AttemptRecord;
    expect(record.clash).toMatchObject({ ran: true, outcome: 'rewritten', rewritten: true, verdict: 'rewrite', callsCheck: 1, callsRewrite: 1 });
    for (const k of ['clash', 'where', 'line', 'situationBefore', 'situationAfter']) expect(Object.keys(record.clash!), k).not.toContain(k);
    expect(JSON.stringify(record)).not.toContain(CLASH.slice(0, 60));
    expect(JSON.stringify(record)).not.toContain('New York law');
  });
});
