// Calls counted per session, the plain estimate, and prompt size pinned against the learner's history (Task 17). Every provider here
// is scripted or a fake that answers by purpose; no model is called.
import { catalogOf } from '@/content/catalog';
import type { Content } from '@/content/load';
import { POINT_CAPS, type Level, type Scenario } from '@/content/schema';
import { submitDraft, toReflect } from '@/engine/advise';
import { nextPoint, openPoint, pressHelp, submitAnswer } from '@/engine/analyse';
import { addCalls, CALL_TERMS, counted, ESTIMATE_LINE, estimateCalls, estimateLine, TEACH_BACK_CALLS, termPurposes, totalCalls, type CallCounts } from '@/engine/calls';
import { generateScenario, type Written } from '@/engine/generate';
import { pickNext, type GeneratePlan, type Target } from '@/engine/picker';
import { applySession, type HabitRecord } from '@/engine/progress';
import { tellSession } from '@/engine/readback';
import { answerVariant, finish } from '@/engine/reflect';
import { askLate, askOwnQuestion, FRAME_CAP, startSession, toAnalyse, type SessionState } from '@/engine/session';
import { MAX_REASKS, MAX_TRUNCATION_REASKS, structuredWithRetry } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider, Purpose, ReAskReason, StructuredRequest, TextRequest } from '@/provider/types';
import { testContent } from '@/test-content';
import { z } from 'zod';
import { ACKS, at, freshStore, HIT, MISS, mount, read, saved, send, ack as ackEntry } from '@/ui/session/session-test-kit';
import { screen } from '@testing-library/react';

const content = testContent();
/** The catalog with no reviewed scenario, so the picker writes at every level, as it does where a level has none. */
const catalog = { ...catalogOf(content), seeds: () => [] };
const LEVELS: Level[] = ['guided', 'supported', 'independent'];

/** A small seeded generator, so a failure names the draw that made it. */
function rngOf(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The written scenario's replies of the end-to-end script, without their gates: the situation and one reply per point.
const scripts = import.meta.glob('../../e2e/scripts/written-session.json', { eager: true, import: 'default' }) as Record<string, ScriptEntry[]>;
const writing: ScriptEntry[] = Object.values(scripts)[0]
  .filter((e) => e.purpose === 'generate_scenario' || e.purpose === 'generate_point')
  .map((e) => ({ purpose: e.purpose, reply: e.reply }));

/** What the fake reader says of the next answer: the notices shown (by index), quoted with `quote`, or a press reply supplied. */
type Said = { shows: number[]; quote: string };

/**
 * A mentor that answers each session call by its purpose, as a model that always gives a usable reply would: the reading the test
 * queues (its entry count is the one the call's own schema takes), a short acknowledgement, a follow-up, a note, a narrative. Writing
 * calls (the fit call and the review pass among them) are answered from the script given. It keeps the size of every prompt it was
 * sent (system and user together), in order, by purpose.
 */
const WRITING_PURPOSES: Purpose[] = ['generate_scenario', 'generate_point', 'fit', 'review_reveal', 'clash_check', 'shorten'];
class Mentor implements Provider {
  readonly id = 'scripted' as const;
  readonly model = 'scripted';
  readonly reads: Said[] = [];
  /** `purpose:size` for every call, in the order made. */
  readonly sizes: string[] = [];
  private gen: ScriptedProvider;
  constructor(script: ScriptEntry[] = writing) {
    this.gen = new ScriptedProvider(script);
  }
  get largest(): number {
    return Math.max(0, ...this.sizes.map((x) => Number(x.split(':')[1])));
  }
  private seen(r: { purpose: Purpose; system: string; user: string }) {
    this.sizes.push(`${r.purpose}:${r.system.length + r.user.length}`);
  }
  async listModels(): Promise<CallResult<ModelInfo[]>> {
    return { ok: true, value: [] };
  }
  async structured<T>(r: StructuredRequest<T>): Promise<CallResult<T>> {
    this.seen(r);
    if (WRITING_PURPOSES.includes(r.purpose)) return this.gen.structured(r);
    const ok = (value: unknown): CallResult<T> => {
      const parsed = r.schema.safeParse(value);
      if (!parsed.success) throw new Error(`the fake mentor's ${r.purpose} reply does not fit its schema`);
      return { ok: true, value: parsed.data };
    };
    switch (r.purpose) {
      case 'match_fact':
        return ok({ fact: null });
      case 'draft_note':
        return ok({ note: 'Your reply gives the colleague a condition to take back today.' });
      case 'variant':
        return ok({ note: 'With that change the exposure is larger, so the condition needs more care.' });
      case 'read_answer': {
        const said = this.reads.shift();
        if (!said) throw new Error('no reading queued');
        // A reply to a press: supplied, in the reply's own words.
        const press = r.schema.safeParse({ supplies: said.shows.length > 0, quote: said.quote });
        if (press.success) return { ok: true, value: press.data };
        // A reading: one entry per notice and per extra entry, as many as the schema takes.
        for (let n = 1; n <= 12; n++) {
          const v = { specifics: Array.from({ length: n }, (_, i) => ({ shown: said.shows.includes(i), quote: said.shows.includes(i) ? said.quote : '' })), gap: said.shows.includes(0) ? 'none' : 'missing_idea', touched: [], placement: 'expert' };
          const p = r.schema.safeParse(v);
          if (p.success) return { ok: true, value: p.data };
        }
        throw new Error('no reading shape fits');
      }
      default:
        throw new Error(`the fake mentor has no reply for ${r.purpose}`);
    }
  }
  async text(r: TextRequest): Promise<CallResult<string>> {
    this.seen(r);
    const say: Partial<Record<Purpose, string>> = {
      acknowledge: ACKS[0],
      follow_up: 'Who would carry this once the deal is signed?',
      reflect_narrative: 'Your answers were strongest on who lives with the deal after signing.',
    };
    const t = say[r.purpose];
    if (t === undefined) throw new Error(`the fake mentor has no text for ${r.purpose}`);
    return { ok: true, value: t };
  }
}

/** The first `n` words of a text: the quote the fake reader gives, which the app finds in the learner's own words. */
const words = (text: string, n = 4) => text.split(/\s+/).slice(0, n).join(' ');

/** A plan the picker draws at this level on this history, for the seed; with `plain`, the first with no "do less" point and no neutral question. */
function planFor(level: Level, habits: HabitRecord[] = [], finished: string[] = [], seed = 1, plain = false): GeneratePlan {
  for (let s = seed; s < seed + 400; s++) {
    const plan = pickNext({ content: catalog, level, habits, finished, rng: rngOf(s) });
    if (plan?.source !== 'generate') continue;
    if (plain && plan.targets.some((t) => t.depth !== undefined || t.ask !== undefined)) continue;
    return plan;
  }
  throw new Error(`no plan at ${level}`);
}

/** The scenario written for the plan through `p`, and the content that holds it. */
async function written(p: Provider, plan: GeneratePlan, id: string): Promise<{ s: Scenario; held: Content; targets: Target[] }> {
  const r: CallResult<Written> = await generateScenario(p, plan, content, id);
  if (!r.ok) throw new Error(`the plan could not be written: ${r.message}`);
  return { s: r.value.scenario, held: content.withScenarios([r.value.scenario]), targets: r.value.targets };
}

/**
 * A whole session at its heaviest: Frame's cap of own questions, the later question, on every point two answers that miss (each with its
 * worded follow-up), then one that is credited without the pressed notice, then a reply to the press or the neutral question, where the
 * point has one; two drafts (the second a revision), the narrative and the reply to the changed fact.
 */
async function heaviest(p: Provider, mentor: Mentor, s: Scenario, held: Content, level: Level, targets?: Target[], misses = 2): Promise<SessionState> {
  let st = startSession(s, level, 1, `heavy-${s.id}`, targets);
  for (let q = 0; q < FRAME_CAP[level]; q++) st = (await askOwnQuestion(st, s, `Own question number ${q} for the colleague?`, p, 2)).state;
  st = openPoint(toAnalyse(st, 3), held, 4);
  st = (await askLate(st, s, 'And one more question for the colleague now?', p, 5)).state;
  for (let i = 0; i < s.points.length; i++) {
    for (const miss of Array.from({ length: misses }, (_, k) => `Miss ${k + 1} on point ${i} says little`)) {
      mentor.reads.push({ shows: [], quote: '' });
      st = (await submitAnswer(st, held, miss, p, 6)).state;
    }
    const credit = `Credited answer on point ${i} names the key`;
    mentor.reads.push({ shows: [0], quote: words(credit) });
    st = (await submitAnswer(st, held, credit, p, 7)).state;
    if (!st.points[i].done) {
      const reply = `Further reply on point ${i} adds the second`;
      mentor.reads.push({ shows: [1], quote: words(reply) });
      st = (await submitAnswer(st, held, reply, p, 8)).state;
    }
    expect(st.points[i].done, `point ${i} closes`).toBe(true);
    st = nextPoint(st, held, 9);
  }
  st = (await submitDraft(st, s, 'Short answer: yes, if the cap is a stated number.', p, 10)).state;
  st = (await submitDraft(st, s, 'Short answer: yes, if the cap is a stated, higher number agreed today.', p, 11)).state;
  st = toReflect(st, 12);
  st = (await tellSession(st, held, p, 13)).state;
  st = finish((await answerVariant(st, s, 'With that change I would hold the cap where it is.', p, 14)).state, 15);
  expect(st.stage).toBe('done');
  return st;
}

/** A plain session: one own question in Frame, every point credited at the first answer, one draft, the narrative and the changed fact. */
async function plainSession(p: Provider, mentor: Mentor, s: Scenario, held: Content, level: Level, targets?: Target[]): Promise<SessionState> {
  let st = startSession(s, level, 1, `plain-${s.id}`, targets);
  st = (await askOwnQuestion(st, s, 'Who else has to keep this promise?', p, 2)).state;
  st = openPoint(toAnalyse(st, 3), held, 4);
  for (let i = 0; i < s.points.length; i++) {
    const answer = `Plain answer on point ${i} names the key`;
    // The key, and the pressed notice where the point has one, so no press follows.
    mentor.reads.push({ shows: [0, ...(s.points[i].press ? [s.points[i].press!.notice] : [])], quote: words(answer) });
    st = (await submitAnswer(st, held, answer, p, 5)).state;
    expect(st.points[i].done, `point ${i} closes at the first answer`).toBe(true);
    st = nextPoint(st, held, 6);
  }
  st = toReflect((await submitDraft(st, s, 'Short answer: yes, if the cap is a stated number.', p, 7)).state, 8);
  st = (await tellSession(st, held, p, 9)).state;
  st = finish((await answerVariant(st, s, 'With that change I would hold the cap where it is.', p, 10)).state, 11);
  expect(st.stage).toBe('done');
  return st;
}

/** A provider counted into `into`. */
const tallied = (p: Provider) => {
  const into: CallCounts = {};
  return { p: counted(p, (purpose) => (into[purpose] = (into[purpose] ?? 0) + 1)), into };
};

/**
 * `n` finished sessions and their habit records, folded in one by one as the app folds them: each on the reviewed Friday scenario with
 * every point shown, and, in a history of more than one, the first the first-run sample (which the map never counts). The picker
 * targets a card's criteria in turn by how much evidence the habit has (`criterionFor`), and the test cards have two criteria each: with
 * the sample among them, a hundred sessions leave each habit an odd count, as one does, so the same criteria are drawn and the prompts
 * are compared like for like. Everything else that grows with the history grows: the finished list, and each habit's evidence.
 */
function history(n: number): { habits: HabitRecord[]; finished: string[] } {
  let habits: HabitRecord[] = [];
  const finished: string[] = [];
  for (let k = 0; k < n; k++) {
    const s = content.scenario(n > 1 && k === 0 ? 'uptime-promise' : 'friday-signature');
    let st = openPoint(toAnalyse(startSession(s, 'guided', k, `past-${k}`), k), content, k);
    for (let i = 0; i < s.points.length; i++) st = nextPoint(pressHelp(st, content, 'show', k), content, k);
    st = finish(toReflect(st, k), k);
    habits = applySession(habits, st, s);
    finished.push(s.id);
  }
  return { habits, finished };
}

/** What a plan chose, for comparing two histories like for like. */
const chosenOf = (plan: GeneratePlan) => plan.targets.map((t) => [t.habit, t.criterion, t.depth?.statement ?? null, t.ask === undefined]);

/** The writing and the heaviest session on `plan`: every prompt's size, in order, by purpose. */
async function sizesOn(plan: GeneratePlan, script: ScriptEntry[] = writing): Promise<Mentor> {
  const mentor = new Mentor(script);
  const { s, held, targets } = await written(mentor, plan, 'g-history');
  await heaviest(mentor, mentor, s, held, plan.level, targets);
  return mentor;
}

test('the largest prompt of a session is the same size after 1 session and after 100', async () => {
  const run = async (n: number) => {
    const { habits, finished } = history(n);
    expect(finished).toHaveLength(n);
    expect(habits.map((h) => h.evidence.length)).toEqual(habits.map(() => (n === 1 ? 1 : n - 1)));
    const plan = planFor('guided', habits, finished, 3);
    return { mentor: await sizesOn(plan), chosen: chosenOf(plan) };
  };
  const one = await run(1);
  const hundred = await run(100);
  // The same habits are chosen on both histories, so any difference is the history's own.
  expect(hundred.chosen).toEqual(one.chosen);
  expect(one.mentor.largest).toBeGreaterThan(0);
  expect(hundred.mentor.largest).toBe(one.mentor.largest);
  // Not the largest alone: every prompt of the writing and the session, call by call.
  expect(one.mentor.sizes.length).toBeGreaterThan(20);
  expect(hundred.mentor.sizes).toEqual(one.mentor.sizes);
}, 30_000);

// The second written script: a situation that names the deciding fact, and points that cover a "do less" point (e2e-scripts.test.ts).
const second = import.meta.glob('../../e2e/scripts/written-second.json', { eager: true, import: 'default' }) as Record<string, ScriptEntry[]>;
const secondWriting: ScriptEntry[] = Object.values(second)[0]
  .filter((e) => e.purpose === 'generate_scenario' || e.purpose === 'generate_point')
  .map((e) => ({ purpose: e.purpose, reply: e.reply }));

/**
 * The map after `n` finished sessions with `practised` practised in full on the same written scenario each time and the other habits
 * shown, records as the app keeps them; in a history of more than one, the first finished session is the first-run sample (no evidence),
 * so each habit's count is odd, as after one, and the criteria drawn are the same (see `history`).
 */
function practisedHistory(n: number, practised: string): { habits: HabitRecord[]; finished: string[] } {
  const k = n === 1 ? 1 : n - 1;
  const habits: HabitRecord[] = ['who-else-is-affected', 'why-now', 'offer-a-yes-if'].map((habit) => ({
    habit,
    state: habit === practised ? 'practised' : 'met',
    evidence: Array.from({ length: k }, (_, i) => ({ sessionId: `past-${i}`, scenarioId: 'g-first', at: i + 1, outcome: habit === practised ? 'unaided' : 'shown', help: [], quote: '' })),
  }));
  return { habits, finished: [...(n === 1 ? [] : ['uptime-promise']), ...Array.from({ length: k }, () => 'g-first')] };
}

test('on a plan with a "do less" point, every prompt (the fit call and the review pass among them) is the same size after 1 session and after 100', async () => {
  // A seed on which, after one session, the picker gives a "do less" point with a point before it, so the fit call and the review
  // pass are both made; after a hundred, the same plan.
  let found: { one: GeneratePlan; hundred: GeneratePlan } | null = null;
  for (let seed = 1; seed <= 400 && found === null; seed++) {
    for (const practised of ['who-else-is-affected', 'why-now', 'offer-a-yes-if']) {
      const a = practisedHistory(1, practised);
      const b = practisedHistory(100, practised);
      const one = pickNext({ content: catalog, level: 'supported', habits: a.habits, finished: a.finished, rng: rngOf(seed) });
      const hundred = pickNext({ content: catalog, level: 'supported', habits: b.habits, finished: b.finished, rng: rngOf(seed) });
      if (one?.source !== 'generate' || hundred?.source !== 'generate') continue;
      const at = one.targets.findIndex((t) => t.depth !== undefined);
      if (at < 1 || one.flip !== undefined || JSON.stringify(chosenOf(one)) !== JSON.stringify(chosenOf(hundred))) continue;
      found = { one, hundred };
      break;
    }
  }
  expect(found, 'a seed gives the same "do less" plan on both histories').not.toBeNull();
  const script = (plan: GeneratePlan): ScriptEntry[] => [
    { purpose: 'fit', reply: { deal_type: plan.dealType, topic: content.topics().find((t) => t.id === plan.topics[0])?.name ?? '' } },
    ...secondWriting,
    { purpose: 'review_reveal', reply: { keep: true } },
  ];
  const one = await sizesOn(found!.one, script(found!.one));
  const hundred = await sizesOn(found!.hundred, script(found!.hundred));
  // The heaviest session on a plan with its "do less" point: the kinds of call are exactly those the terms name for that shape, and it
  // stays within the most.
  const purposes = new Set(one.sizes.map((x) => x.split(':')[0]));
  expect(purposes).toEqual(termPurposes(true));
  expect(one.sizes.length).toBeLessThanOrEqual(estimateCalls('supported').most);
  expect(hundred.largest).toBe(one.largest);
  expect(hundred.sizes).toEqual(one.sizes);
}, 30_000);

describe('the estimate', () => {
  test('the estimate is 15 and 39, 18 and 50, 24 and 71', () => {
    // From the build's call structure (CALL_TERMS), re-asks left out: typical 3P + 6 (one worded press, review M7) and most 10P + F + 6
    // (a fourth reading where the key's free re-ask comes first, review I1), the larger of a plan with every point in full and one with
    // its one "do less" point.
    expect(LEVELS.map(estimateCalls)).toEqual([{ typical: 15, most: 39 }, { typical: 18, most: 50 }, { typical: 24, most: 71 }]);
    for (const level of LEVELS) {
      const P = POINT_CAPS[level];
      expect(estimateCalls(level)).toEqual({ typical: 3 * P + 6, most: 10 * P + FRAME_CAP[level] + 6 });
    }
  });

  test('a teach-back is at most 2 calls and their re-asks, and is not part of a session\'s estimate', () => {
    expect(TEACH_BACK_CALLS).toEqual({ calls: 2, most: 2 * (1 + MAX_REASKS + MAX_TRUNCATION_REASKS), purposes: ['teachback_question', 'teachback_read'] });
    const terms = Object.values(CALL_TERMS).flatMap((g) => Object.values(g).flatMap((t) => [...t.purposes]));
    for (const purpose of TEACH_BACK_CALLS.purposes) {
      expect(terms).not.toContain(purpose);
      expect(termPurposes(true).has(purpose)).toBe(false);
    }
  });

  test('each term is the one the build has: a point in full at most 9 calls, the "do less" point 6, and the fit call and review only with it', () => {
    const most = (t: Record<string, { most: number | string }>) => Object.values(t).reduce((n, x) => n + (typeof x.most === 'number' ? x.most : 0), 0);
    expect(most(CALL_TERMS.point)).toBe(9);
    expect(CALL_TERMS.point.readings.most).toBe(4);
    expect(CALL_TERMS.session.pressed).toMatchObject({ typical: 1, most: 0 });
    expect(most(CALL_TERMS.lessPoint)).toBe(6);
    expect(most(CALL_TERMS.lessOnly)).toBe(2);
    expect(CALL_TERMS.writing.clash.most).toBe(0);
    expect(CALL_TERMS.session.draftNotes.most).toBe(2);
    expect('follow_up' in Object.fromEntries(Object.values(CALL_TERMS.lessPoint).flatMap((t) => t.purposes.map((x) => [x, 1])))).toBe(false);
  });

  test.each(LEVELS)('a plain session makes no more than the typical number (%s)', async (level) => {
    const mentor = new Mentor();
    const { p, into } = tallied(mentor);
    const { s, held, targets } = await written(p, planFor(level, [], [], 1, true), `g-plain-${level}`);
    await plainSession(p, mentor, s, held, level, targets);
    expect(into.generate_point).toBe(s.points.length);
    expect(totalCalls(into)).toBeLessThanOrEqual(estimateCalls(level).typical);
    // Every kind of call made is one the terms name: a new kind fails here until it is given a term.
    expect(new Set(Object.keys(into))).toEqual(new Set([...termPurposes(false)].filter((x) => x !== 'follow_up')));
  });

  /**
   * Each kind of call of a session on `s` against the estimate's own terms: none makes more than its term allows, and the kinds made
   * are exactly those the terms name for the session's shape (`expected`: the purposes of this session; a reviewed scenario is not written).
   */
  const withinTerms = (into: CallCounts, s: Scenario, level: Level, expected: Set<Purpose>) => {
    expect(new Set(Object.keys(into))).toEqual(expected);
    for (const x of Object.keys(into)) expect(termPurposes(true).has(x as Purpose), x).toBe(true);
    const { writing, point, session } = CALL_TERMS;
    const P = s.points.length;
    expect(into.generate_point ?? 0).toBeLessThanOrEqual(P * writing.perPoint.most);
    expect(into.generate_scenario ?? 0).toBeLessThanOrEqual(writing.situation.most);
    expect(into.read_answer ?? 0).toBeLessThanOrEqual(P * (point.readings.most + point.further.most / 2));
    expect(into.follow_up ?? 0).toBeLessThanOrEqual(P * point.followUps.most);
    expect(into.acknowledge ?? 0).toBeLessThanOrEqual(P * (point.acknowledgement.most + point.further.most / 2));
    expect(into.match_fact ?? 0).toBeLessThanOrEqual(FRAME_CAP[level] + session.later.most);
    expect(into.draft_note ?? 0).toBeLessThanOrEqual(session.draftNotes.most);
    expect(into.variant ?? 0).toBeLessThanOrEqual(session.changedFact.most);
    expect(into.reflect_narrative ?? 0).toBeLessThanOrEqual(session.narrative.most);
  };

  test('a session with every follow-up, a press on every point that has one, a later question and a revision stays within the most the estimate gives', async () => {
    // A written scenario (its writing counted) at each level, with the neutral question where the picker drew one.
    for (const level of LEVELS) {
      const mentor = new Mentor();
      const { p, into } = tallied(mentor);
      const plan = planFor(level, [], [], 1);
      // The premise of the purposes asserted below (`termPurposes(false)`): this plan has no "do less" point, so no fit call or review.
      expect(plan.targets.some((t) => t.depth !== undefined), `${level}: the heaviest-session plan (seed 1) has no "do less" point`).toBe(false);
      const { s, held, targets } = await written(p, plan, `g-heavy-${level}`);
      const st = await heaviest(p, mentor, s, held, level, targets);
      // The heaviest path, pinned: every point takes both worded follow-ups. The facts a point relies on that the learner had not got
      // are handed over with them and take none (ruling R-T20-2), so this stays the true maximum even where facts are handed over.
      expect(st.points.some((x) => (x.gave?.length ?? 0) > 0), `${level}: the heaviest session hands facts over`).toBe(true);
      expect(st.points.every((x) => x.followUps === 2 && x.factGiven === undefined), level).toBe(true);
      expect(into.follow_up, level).toBe(2 * s.points.length);
      expect(into.match_fact, level).toBe(FRAME_CAP[level] + 1);
      expect(into.draft_note, level).toBe(2);
      withinTerms(into, s, level, termPurposes(false));
      expect(totalCalls(into), level).toBeLessThanOrEqual(estimateCalls(level).most);
      // Heavier than a plain session.
      expect(totalCalls(into), level).toBeGreaterThan(estimateCalls(level).typical);
    }
    // The reviewed Friday scenario, whose points have presses: every press is asked and answered.
    const friday = content.scenario('friday-signature');
    expect(friday.points.some((x) => x.press)).toBe(true);
    const mentor = new Mentor();
    const { p, into } = tallied(mentor);
    const st = await heaviest(p, mentor, friday, content, 'guided');
    expect(st.points.filter((x) => x.pressed).length).toBe(friday.points.filter((x) => x.press).length);
    withinTerms(into, friday, 'guided', new Set([...termPurposes(false)].filter((x) => !x.startsWith('generate_'))));
    expect(totalCalls(into)).toBeLessThanOrEqual(estimateCalls('guided').most);
  });

  test('the heaviest path through the key\'s free re-ask: every point read four times, then its further question, within the most (review I1)', async () => {
    let furthest = 0;
    for (const level of LEVELS) {
      const mentor = new Mentor();
      const { p, into } = tallied(mentor);
      const plan = planFor(level, [], [], 1);
      const w = await written(p, plan, `g-keydue-${level}`);
      // Every point's key rests on a fact of its own that nobody asks for, and nothing else of the point does: each point's first miss is
      // the free re-ask, which hands that fact over, so the next point's key still lacks its own.
      expect(w.s.facts.length).toBeGreaterThanOrEqual(w.s.points.length);
      const s: Scenario = {
        ...w.s,
        points: w.s.points.map((x, i) => ({ ...x, relies: [w.s.facts[i].id], notices: x.notices.map((n, j) => ({ ...n, relies: j === 0 ? [w.s.facts[i].id] : [] })) })),
      };
      expect(content.withScenarios([s]).check(s)).toEqual([]);
      const held = content.withScenarios([s]);
      const st = await heaviest(p, mentor, s, held, level, w.targets, 3);
      // Each point: the free re-ask, then two misses with their worded follow-ups, then the credit; and the further question where it has one.
      expect(st.points.every((x, i) => x.followUps === 2 && x.gave?.[0] === s.facts[i].id), level).toBe(true);
      const further = st.points.filter((x) => x.pressed === true || x.asked === true).length;
      expect(into.read_answer, level).toBe(4 * s.points.length + further);
      expect(into.follow_up, level).toBe(2 * s.points.length);
      withinTerms(into, s, level, termPurposes(false));
      expect(totalCalls(into), level).toBeLessThanOrEqual(estimateCalls(level).most);
      // More readings than the old term of three a point allowed.
      expect(into.read_answer!, level).toBeGreaterThan(3 * s.points.length + further);
      furthest = Math.max(furthest, further);
    }
    // At least one point took all nine of a point's calls: four readings, two follow-ups, the credit, and the further reading and reply.
    expect(furthest).toBeGreaterThan(0);
  });

  test('the estimate sentence shows no price and no currency sign', () => {
    for (const level of LEVELS) {
      const line = estimateLine(level);
      const { typical, most } = estimateCalls(level);
      expect(line).toBe(ESTIMATE_LINE.replace('{typical}', String(typical)).replace('{most}', String(most)));
      expect(line).not.toMatch(/\p{Sc}/u);
      // The only numbers in it are the two counts: no amount, rate or price.
      expect(line.match(/\d+(?:[.,]\d+)?/g)).toEqual([String(typical), String(most)]);
      expect(line).not.toMatch(/\b(cost|costs|dollars?|cents?|per call|per token|tokens?)\b/i);
    }
  });
});

describe('counted', () => {
  /** A provider whose calls answer as given, and that records what it was asked. */
  function base(over: Partial<Provider> = {}): Provider & { asked: Purpose[] } {
    const asked: Purpose[] = [];
    return {
      id: 'ollama',
      model: 'm-1',
      asked,
      listModels: async () => ({ ok: true, value: [] }),
      structured: async <T,>(r: StructuredRequest<T>) => {
        asked.push(r.purpose);
        return { ok: true, value: { ok: 1 } as T };
      },
      text: async (r: TextRequest) => {
        asked.push(r.purpose);
        return { ok: true, value: 'text' };
      },
      ...over,
    };
  }
  const req = (purpose: Purpose): StructuredRequest<unknown> => ({ purpose, system: 's', user: 'u', schema: z.unknown(), maxTokens: 10 });

  test('every structured and text call is reported once, by its purpose, and listing models is not a call', async () => {
    const inner = base();
    const told: Purpose[] = [];
    const p = counted(inner, (x) => told.push(x));
    expect(p.id).toBe('ollama');
    expect(p.model).toBe('m-1');
    await p.structured(req('read_answer'));
    await p.text({ purpose: 'acknowledge', system: 's', user: 'u', maxTokens: 10 });
    await p.structured(req('generate_point'));
    await p.listModels();
    expect(told).toEqual(['read_answer', 'acknowledge', 'generate_point']);
    expect(told).toEqual(inner.asked);
  });

  test('a call is reported as it is made: one that never answers, and one that fails, are counted', async () => {
    const told: Purpose[] = [];
    const p = counted(base({ structured: () => new Promise(() => {}), text: async () => ({ ok: false, reason: 'network', message: 'x' }) }), (x) => told.push(x));
    void p.structured(req('variant'));
    expect(told).toEqual(['variant']);
    expect(await p.text({ purpose: 'follow_up', system: 's', user: 'u', maxTokens: 10 })).toMatchObject({ ok: false, reason: 'network' });
    expect(told).toEqual(['variant', 'follow_up']);
  });

  test('a re-ask is a call: an unusable reply asked for again is counted twice', async () => {
    let n = 0;
    const told: Purpose[] = [];
    const p = counted(base({ structured: async <T,>() => (n++ === 0 ? { ok: false, reason: 'unusable', message: 'x' } : { ok: true, value: {} as T }) as CallResult<T> }), (x) => told.push(x));
    const r = await structuredWithRetry(p, req('draft_note'));
    expect(r.ok).toBe(true);
    expect(told).toEqual(['draft_note', 'draft_note']);
  });

  test('a reporter that throws changes nothing about the call', async () => {
    const inner = base();
    const p = counted(inner, () => {
      throw new Error('counter broke');
    });
    expect(await p.structured(req('match_fact'))).toEqual({ ok: true, value: { ok: 1 } });
    expect(inner.asked).toEqual(['match_fact']);
  });

  test("the development recorder's onReask is passed on where the provider has one, and not made up where it has none", () => {
    const why: ReAskReason[] = [];
    expect(counted(base({ onReask: (r) => why.push(r) }), () => {}).onReask).toBeTypeOf('function');
    counted(base({ onReask: (r) => why.push(r) }), () => {}).onReask!('cut off');
    expect(why).toEqual(['cut off']);
    expect('onReask' in counted(base(), () => {})).toBe(false);
  });

  test('counts add purpose by purpose, and nothing added to nothing is nothing', () => {
    expect(addCalls({ read_answer: 2 }, { read_answer: 1, acknowledge: 1 })).toEqual({ read_answer: 3, acknowledge: 1 });
    expect(addCalls(undefined, {})).toBeUndefined();
    expect(totalCalls({ read_answer: 3, acknowledge: 1 })).toBe(4);
  });
});

describe('the count on the stored session', () => {
  beforeEach(async () => {
    await freshStore();
  });

  test('every call is counted once, re-asks included, and the count is on the stored session', async () => {
    // Point 1: an unusable reading, asked again, then a credit; point 2: a miss whose worded follow-up has no reply (a failed call).
    const script: ScriptEntry[] = [
      { purpose: 'read_answer', reply: { nonsense: true } },
      read(HIT, 'Support takes the first call and finance pays.', ['who-else-is-affected']),
      ackEntry(ACKS[0]),
      read(MISS, 'We could just say no.'),
    ];
    const first = await mount(at('analyse'), script);
    await send(first.user, 'Support takes the first call and finance pays.');
    await screen.findByRole('button', { name: 'Next' });
    await first.user.click(screen.getByRole('button', { name: 'Next' }));
    await send(first.user, 'We could just say no.');
    await vi.waitFor(async () => expect((await saved()).points[1].followUps).toBe(1));
    const made = (calls: { purpose: Purpose }[]) => calls.reduce<CallCounts>((c, x) => ({ ...c, [x.purpose]: (c[x.purpose] ?? 0) + 1 }), {});
    expect(made(first.provider.calls)).toEqual({ read_answer: 3, acknowledge: 1, follow_up: 1 });
    await vi.waitFor(async () => expect((await saved()).calls).toEqual(made(first.provider.calls)));
    first.view.unmount();

    // A second visit adds its own calls to those stored, and counts none twice.
    const second = await mount(await saved(), [read(MISS, 'Still not sure what to say.')]);
    await send(second.user, 'Still not sure what to say.');
    await vi.waitFor(async () => expect((await saved()).points[1].followUps).toBe(2));
    await vi.waitFor(async () => expect((await saved()).calls).toEqual({ read_answer: 4, acknowledge: 1, follow_up: 2 }));
    expect(second.provider.calls.map((c) => c.purpose)).toEqual(['read_answer', 'follow_up']);
  });
});
