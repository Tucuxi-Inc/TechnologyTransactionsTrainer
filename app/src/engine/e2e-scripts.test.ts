// The end-to-end scripts that write a scenario are replayed in a real browser against a plan the picker draws at random
// and a scenario id drawn at random. These run the real generator on each script for many such plans and ids, so a
// script the device's checks would refuse fails here, saying why, and not as a timeout in a browser.
import { catalogOf } from '@/content/catalog';
import type { Content } from '@/content/load';
import type { Level, Scenario } from '@/content/schema';
import { submitDraft, toReflect } from '@/engine/advise';
import { nextPoint, openPoint, pressHelp, submitAnswer } from '@/engine/analyse';
import { generateScenario, type Situation, type SituationReply, type WrittenPoint } from '@/engine/generate';
import { capPlacement } from '@/engine/ladder';
import { CONCEDE_LEAD, WORTH_PRESSING } from '@/engine/less-point';
import { pickLookAlike, pickNext, type GeneratePlan, type Target } from '@/engine/picker';
import { applySession, type HabitRecord } from '@/engine/progress';
import { tellSession } from '@/engine/readback';
import { answerVariant, finish } from '@/engine/reflect';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { ScriptGates, ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { testContent } from '@/test-content';
import { DRAW_FLOOR } from '../../e2e/draw-floor';
import { CALL_ANSWER, CONTRAST_QUESTION as SPEC_CONTRAST_QUESTION, FIRST_ANSWER, FIRST_DRAFT, FIRST_VARIANT, WHOLE_ANSWER, WHOLE_REPLY } from '../../e2e/less-point-words';
import { CONTRAST_QUESTION } from '@/engine/generate-shape';
import { writingOrder } from '@/engine/fixtures/writing-order';

const scripts = import.meta.glob('../../e2e/scripts/*.json', { eager: true, import: 'default' }) as Record<string, ScriptEntry[]>;
const script = (name: string) => scripts[`../../e2e/scripts/${name}.json`];
const content = testContent();
/** The catalog with no seed, so the picker writes at every level, as it does at a level with no reviewed scenario. */
const catalog = { ...catalogOf(content), seeds: () => [] };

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

/**
 * How many distinct plans 40 draws gave before the picker could add a point where less is the call or one that asks the neutral
 * question (measured on the picker at 454b3ac, by the same key): every call below still runs at least that many.
 */
const BEFORE = { guided: 12, supported: 12, afterFirst: 1 } as const;

/** What a script has replies for beyond a plan pressed in full throughout: a "do less" point, a point that asks the neutral question. */
interface Covers { less?: boolean; ask?: boolean }

/**
 * The distinct plans of 40 draws (the checks read the targets, their order, the kind and the anchor, not the industry). A plan
 * with a "do less" point is run only when the script `covers` one, and a plan with a point that asks the neutral question only
 * when it covers that; any other is left out, by that property, and said. When that leaves fewer than `atLeast`, more seeds are
 * drawn until it does not, so the filter can never empty the set unnoticed; a kind the script covers must be among the plans run.
 */
const plans = (atLeast: number, level: Level, habits: HabitRecord[] = [], finished: string[] = [], covers: Covers = {}): GeneratePlan[] => {
  const out = new Map<string, GeneratePlan>();
  let leftOut = 0;
  const less = (plan: GeneratePlan) => plan.targets.some((t) => t.depth !== undefined);
  const ask = (plan: GeneratePlan) => plan.targets.some((t) => t.ask !== undefined);
  for (let seed = 1; seed <= 40 || (out.size < atLeast && seed <= 1000); seed++) {
    const plan = pickNext({ content: catalog, level, habits, finished, rng: rngOf(seed) });
    if (plan?.source !== 'generate') continue;
    if ((less(plan) && !covers.less) || (ask(plan) && !covers.ask)) {
      leftOut++;
      continue;
    }
    out.set(JSON.stringify([plan.targets, plan.kind, plan.anchor, plan.topics]), plan);
  }
  const run = [...out.values()];
  console.info(`${level}${habits.length > 0 ? ' after a first session' : ''}: ${leftOut} plan(s) with a point the script has no replies for left out; ${out.size} run (${run.filter(less).length} with a "do less" point, ${run.filter(ask).length} asking the neutral question)`);
  expect(out.size, `${level}: at least as many plans as before`).toBeGreaterThanOrEqual(atLeast);
  return run;
};
/** The plans' kinds: how many have a "do less" point and how many ask the neutral question. */
const kindsOf = (drawn: GeneratePlan[]) => ({
  less: drawn.filter((p) => p.targets.some((t) => t.depth !== undefined)).length,
  ask: drawn.filter((p) => p.targets.some((t) => t.ask !== undefined)).length,
});

const ids = Array.from({ length: 8 }, (_, i) => `${(i * 0x9e3779b1 >>> 0).toString(16).padStart(8, '0')}-aaaa-4bbb-8ccc-${String(i).padStart(12, '0')}`);

describe('written-session.json', () => {
  const entries = script('written-session');
  const situation = entries.find((e) => e.purpose === 'generate_scenario')!.reply as SituationReply;
  const points = entries.filter((e) => e.purpose === 'generate_point').map((e) => e.reply as WrittenPoint);

  test.each(['guided', 'supported'] as const)('at %s, every plan the picker draws is written from it, with point 1 trimmed of its premise', async (level) => {
    // Its replies cover a point that asks the neutral question: what the writer is asked for there is a point's as at any other.
    const drawn = plans(BEFORE[level], level, [], [], { ask: true });
    expect(drawn.length).toBeGreaterThan(5);
    expect(kindsOf(drawn).ask, `${level}: plans asking the neutral question run`).toBeGreaterThan(0);
    for (const plan of drawn) {
      for (const id of ids) {
        const gates = new ScriptGates();
        gates.open('situation');
        gates.open('questions');
        const r = await generateScenario(new ScriptedProvider(entries, { gates }), plan, content, id);
        const where = `${level} ${plan.targets.map((t) => t.habit).join(',')} ${plan.kind} ${id}`;
        expect(r.ok ? [] : r.message, where).toEqual([]);
        if (!r.ok) continue;
        expect(r.value.dropped, where).toEqual([]);
        expect(r.value.fallbacks.map((f) => [f.point, f.how]), where).toEqual([[0, 'trimmed']]);
        expect(r.value.scenario.points[0].question).toBe('Who outside the deal team would have to keep this promise after signing?');
        expect(r.value.scenario.points.slice(1).map((p) => p.question)).toEqual(points.slice(1, plan.targets.length).map((p) => p.question));
        // The device's title: the plan's deal type and the other side's name the reply gave.
        expect(r.value.scenario.title).toBe(`${plan.dealType.charAt(0).toUpperCase()}${plan.dealType.slice(1)}: ${situation.counterparty}`);
      }
    }
    // Each run is the generator's full checks on a whole scenario: CPU work, not a wait.
  }, 30_000);

  test('the first point as written opens with a premise the device takes off', () => {
    expect(points[0].question.startsWith('Given the short timeline, ')).toBe(true);
  });
});

/** Gates all open: the unit runs do not hold anything. */
const open = () => {
  const gates = new ScriptGates();
  for (const g of ['situation', 'questions', 'situation-2', 'questions-2', 'reading', 'planning']) gates.open(g);
  return gates;
};
const without = (e: ScriptEntry) => ({ purpose: e.purpose, reply: e.reply });
const HABITS = ['who-else-is-affected', 'why-now', 'offer-a-yes-if'];
/** The map after a first written session: one habit answered (practised), the others shown (met), each in turn. */
const afterFirst = (practised: string): HabitRecord[] =>
  HABITS.map((habit) => ({
    habit,
    state: habit === practised ? 'practised' : 'met',
    evidence: [{ sessionId: 's1', scenarioId: 'g-first', at: 1, outcome: habit === practised ? 'unaided' : 'shown', help: [], quote: '' }],
  }));

describe('written-second.json', () => {
  const entries = script('written-second');
  const first = (entries.filter((e) => e.purpose === 'generate_point')[0].reply as WrittenPoint).question;

  test('after a first written session, every plan the picker draws is written from it, under a title of its own', async () => {
    const titles = new Set<string>();
    let distinct = 0;
    const kinds = { less: 0, ask: 0 };
    for (const practised of HABITS) {
      // A habit practised once anchors the next plan (no draw), so each map gives few distinct plans. That habit is practised
      // in full once, so it may be a "do less" point: the script covers one (its situation names the deciding fact, which a
      // "do less" plan at Supported asks for) and a point that asks the neutral question.
      const drawn = plans(BEFORE.afterFirst, 'supported', afterFirst(practised), ['g-first'], { less: true, ask: true });
      distinct += drawn.length;
      kinds.less += kindsOf(drawn).less;
      kinds.ask += kindsOf(drawn).ask;
      for (const plan of drawn) {
        for (const id of ids) {
          // A plan with a "do less" point is first asked for its deal type and topic (the end-to-end walks never reach one: they are pinned away
          // from it); the answer is the plan's own, so the script's situation and the title are the plan's as drawn.
          const fit: ScriptEntry = { purpose: 'fit', reply: { deal_type: plan.dealType, topic: content.topics().find((t) => t.id === plan.topics[0])?.name ?? '' } };
          const r = await generateScenario(new ScriptedProvider([fit, ...entries], { gates: open() }), plan, content, id);
          const where = `${practised} ${plan.targets.map((t) => t.habit).join(',')} ${plan.kind} ${id}`;
          expect(r.ok ? [] : r.message, where).toEqual([]);
          if (!r.ok) continue;
          expect(r.value.dropped, where).toEqual([]);
          expect(r.value.fallbacks, where).toEqual([]);
          // The script's first reply is the first point written: a "do less" point where the plan has one (Task 60), stored at its place in the plan.
          expect(r.value.scenario.points[writingOrder(plan)[0]].question).toBe(first);
          titles.add(r.value.scenario.title);
        }
      }
    }
    expect(distinct).toBeGreaterThanOrEqual(3);
    expect(kinds.less, 'plans with a "do less" point run').toBeGreaterThan(0);
    expect(kinds.ask, 'plans asking the neutral question run').toBeGreaterThan(0);
    expect([...titles].every((t) => t.endsWith(': Pellmont Dairy'))).toBe(true);
    expect((script('written-session')[0].reply as SituationReply).counterparty).not.toBe('Pellmont Dairy');
  }, 30_000);
});

describe('written-questions-fail.json', () => {
  const entries = script('written-questions-fail');

  test('its situation is the written session\'s, it passes, its first question fails for the network, and written again on that situation the questions are kept', async () => {
    expect(without(entries[0])).toEqual(without(script('written-session')[0]));
    for (const plan of plans(BEFORE.supported, 'supported').slice(0, 4)) {
      for (const id of ids.slice(0, 3)) {
        const p = new ScriptedProvider(entries, { gates: open() });
        let handed: Situation | null = null;
        const r = await generateScenario(p, plan, content, id, { onSituation: (_d, s) => void (handed = s) });
        expect(handed, `${id}: the situation passed`).not.toBeNull();
        expect(r).toMatchObject({ ok: false, reason: 'network' });
        // Try the questions again: the same provider, the situation passed back, no situation call.
        const again = await generateScenario(p, plan, content, id, { situation: handed! });
        expect(again.ok ? [] : again.message).toEqual([]);
        expect(p.calls.filter((c) => c.purpose === 'generate_scenario')).toHaveLength(1);
        if (again.ok) expect(again.value.fallbacks.map((f) => f.how)).toEqual(['trimmed']);
      }
    }
  }, 30_000);
});

describe('waits.json', () => {
  const entries = script('waits');

  test('its situation passes and its question fails for the network; its reading, plan and session replies are the own session\'s', async () => {
    expect(without(entries[0])).toEqual(without(script('written-session')[0]));
    for (const plan of plans(BEFORE.supported, 'supported').slice(0, 4)) {
      let handed = false;
      const r = await generateScenario(new ScriptedProvider(entries, { gates: open() }), plan, content, ids[0], { onSituation: () => void (handed = true) });
      expect(handed).toBe(true);
      expect(r).toMatchObject({ ok: false, reason: 'network' });
    }
    const own = script('own-session');
    expect(entries.filter((e) => !e.purpose.startsWith('generate_')).map(without)).toEqual(own.map(without));
    expect(entries.filter((e) => e.gate !== undefined).map((e) => [e.purpose, e.gate])).toEqual([
      ['generate_scenario', 'situation'], ['generate_point', 'questions'], ['read_own', 'reading'], ['plan_own', 'planning'],
    ]);
  });
});

describe('less-first.json, less-point-whole.json and less-point-call.json (e2e/less-point.spec.ts)', () => {
  // The spec's path, replayed through the engine with every draw where the spec's pin puts it ([DRAW_FLOOR, 1),
  // withoutLessOrAsk): a first written session at Supported, its second point answered and the others shown, then the look-alike
  // Home offers. What makes the spec certain is asserted here for many draw sequences: the first plan has no "do less" point and
  // asks no neutral question, its second point is why-now, the look-alike turns leverage to ours_weak and makes why-now a
  // conceded point on the expert's statement, and the two scripts close it as the spec expects.
  const first = script('less-first');
  const whole = script('less-point-whole');
  const call = script('less-point-call');
  const pinned = (seed: number) => {
    const r = rngOf(seed);
    return () => DRAW_FLOOR + r() * (1 - DRAW_FLOOR);
  };
  const generation = (entries: ScriptEntry[]) => entries.filter((e) => e.purpose.startsWith('generate_')).map(without);

  test('the first session writes the written session\'s scenario, with no gate, and its scripted session closes with why-now practised', () => {
    expect(generation(first)).toEqual(generation(script('written-session')));
    expect(first.some((e) => e.gate !== undefined)).toBe(false);
    // The two look-alike runs write the same scenario.
    expect(generation(whole)).toEqual(generation(call));
  });

  /** The first session as the spec plays it: point 1 shown, point 2 answered, point 3 shown, a draft, Reflect. */
  async function firstSession(seed: number): Promise<{ s1: Scenario; held: Content; habits: HabitRecord[]; plan: GeneratePlan }> {
    const rng = pinned(seed);
    const plan = pickNext({ content: catalog, level: 'supported', habits: [], finished: [], rng }) as GeneratePlan;
    const g = await generateScenario(new ScriptedProvider(first), plan, content, `g-first-${seed}`);
    if (!g.ok) throw new Error(`seed ${seed}: ${g.message}`);
    const s1 = g.value.scenario;
    const held = content.withScenarios([s1]);
    const p = new ScriptedProvider(first);
    let st = startSession(s1, 'supported', 1, `first-${seed}`, g.value.targets);
    st = openPoint(toAnalyse(st, 2), held, 3);
    st = nextPoint(pressHelp(st, held, 'show', 4), held, 5);
    st = (await submitAnswer(st, held, FIRST_ANSWER, p, 6)).state;
    st = nextPoint(st, held, 7);
    st = nextPoint(pressHelp(st, held, 'show', 8), held, 9);
    st = toReflect((await submitDraft(st, s1, FIRST_DRAFT, p, 10)).state, 11);
    st = (await tellSession(st, held, p, 12)).state;
    st = finish((await answerVariant(st, s1, FIRST_VARIANT, p, 13)).state, 14);
    expect(st.stage, `seed ${seed}`).toBe('done');
    expect(st.points.map((x) => x.outcome), `seed ${seed}`).toEqual(['shown', 'unaided', 'shown']);
    return { s1, held, habits: applySession([], st, s1), plan };
  }

  /** The look-alike's point 1 answered as the spec answers it, on the script given. */
  async function lookAlikePoint(s2: Scenario, held: Content, targets: Target[], entries: ScriptEntry[], answers: string[]): Promise<{ state: SessionState; p: ScriptedProvider }> {
    const p = new ScriptedProvider(entries);
    let st = openPoint(toAnalyse(startSession(s2, 'supported', 1, 'second', targets), 2), held, 3);
    for (const a of answers) {
      const r = await submitAnswer(st, held, a, p, 4);
      expect(r.couldNotAssess ?? r.failure ?? null).toBeNull();
      st = r.state;
    }
    return { state: st, p };
  }

  test('the spec\'s copy of the look-alike\'s first question is the app\'s constant', () => {
    expect(SPEC_CONTRAST_QUESTION).toBe(CONTRAST_QUESTION);
  });

  test('for sixty draw sequences under the spec\'s pin, the look-alike is the conceded point, and each run closes it as its script says', async () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      const { s1, held, habits, plan } = await firstSession(seed);
      expect(plan.targets.some((t) => t.depth !== undefined || t.ask !== undefined), `seed ${seed}: the first plan has neither`).toBe(false);
      expect(s1.points[1].habit, `seed ${seed}`).toBe('why-now');
      expect(habits.filter((h) => h.state === 'practised').map((h) => h.habit), `seed ${seed}`).toEqual(['why-now']);

      const look = pickLookAlike({ content: { ...catalogOf(held), seeds: () => [] }, level: 'supported', habits, finished: [s1.id], rng: pinned(1000 + seed) }) as GeneratePlan;
      expect(look.source).toBe('generate');
      expect(look.flip, `seed ${seed}`).toEqual({ dimension: 'leverage', from: s1.context!.leverage, to: 'ours_weak' });
      expect(look.targets[0], `seed ${seed}`).toMatchObject({ habit: 'why-now', depth: { level: 'concede', call: 'expert' } });
      expect(look.targets.some((t) => t.ask !== undefined), `seed ${seed}: no point asks the neutral question`).toBe(false);
      expect(look.targets.filter((t) => t.depth !== undefined)).toHaveLength(1);

      for (const [name, entries] of [['whole', whole], ['call', call]] as const) {
        const g = await generateScenario(new ScriptedProvider(entries), look, held, `g-look-${seed}`);
        expect(g.ok ? [] : g.message, `seed ${seed} ${name}`).toEqual([]);
        if (!g.ok) continue;
        expect(g.value.dropped, `seed ${seed} ${name}`).toEqual([]);
        expect(g.value.fallbacks, `seed ${seed} ${name}`).toEqual([]);
        const s2 = g.value.scenario;
        const both = held.withScenarios([s2]);
        expect(s2.points[0].depth?.level).toBe('concede');

        if (name === 'whole') {
          const { state, p } = await lookAlikePoint(s2, both, g.value.targets, entries, [WHOLE_ANSWER, WHOLE_REPLY]);
          const pt = state.points[0];
          // The whole habit, the colleague's fact (not asked for in Frame), the neutral question, then the reveal of the call.
          expect(pt).toMatchObject({ done: true, wholeOnly: true, wholeAsked: true, factGiven: true });
          expect(pt.turns.map((t) => t.kind ?? t.role)).toEqual(['question', 'learner', 'acknowledge', 'colleague', 'press', 'learner', 'tell']);
          expect(pt.turns[4].text).toBe(WORTH_PRESSING);
          expect(pt.turns[6].text.startsWith(`${CONCEDE_LEAD}\n`)).toBe(true);
          // The reading proposed Expert; the device caps the whole habit at Competent.
          expect(pt.read?.placement).toBe('expert');
          expect(capPlacement(pt, pt.read?.placement ?? null)).toBe('competent');
          expect(p.calls.map((c) => c.purpose).filter((x) => !x.startsWith('generate_'))).toEqual(['read_answer', 'acknowledge', 'read_answer']);
        } else {
          const { state } = await lookAlikePoint(s2, both, g.value.targets, entries, [CALL_ANSWER]);
          const pt = state.points[0];
          // The call, its reason and its third, found in the learner's words: the device places it Expert, whatever the reading proposed.
          expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
          expect(pt.wholeOnly).toBeUndefined();
          expect(pt.read?.found.every((f) => f !== null)).toBe(true);
          expect(capPlacement(pt, pt.read?.placement ?? null)).toBe('expert');
        }
      }
      seen.add(JSON.stringify(look.context));
    }
    // The pin leaves the other facts of the situation free: the scripts hold in more than one context.
    expect(seen.size).toBeGreaterThan(5);
  }, 60_000);
});
