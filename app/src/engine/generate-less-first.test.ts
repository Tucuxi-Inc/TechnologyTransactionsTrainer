// Task 60, as Task 63 left it: the "do less" point is shown in its place, and since Task 63 every point is written in the order shown (Task 60
// wrote the "do less" point first); a point shown before it is told nothing of it and says nothing of it. The order of the requests, what is
// stored and where, what a refusal names, and the phrase check on a before-shown point (on since Task 59; its same-words companion is gone).
// Test content and made-up plans only; no model is called. The line the "do less" point is given of the earlier reveals: generate-less-earlier.test.ts.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import { CONTRAST_QUESTION, generateScenario, OTHER_POINT_KEYS, pointPrompt, WrittenPointSchema } from '@/engine/generate';
import type { Attempt, Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import * as checks from '@/engine/generate-checks';
import { ANOTHER_POINT_PHRASES, BEFORE_SHOWN_CHECKS_ON, beforeShownFindings, pointFindings, sayingAnotherPoint } from '@/engine/generate-checks';
import type { GeneratePlan, Target } from '@/engine/picker';
import type { Provider, StructuredRequest } from '@/provider/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import { BudgetError } from '@/engine/budget';
import { ORCHESTRATION } from '@/config/thresholds';
import { colleagueFor, decidingFact, situationFrom } from '@/engine/generate-shape';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import pin from '@/engine/fixtures/point-before-depth.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const fixturePoints = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const ID = 'g-157';
const base = situationPin.plans.guided as GeneratePlan; // targets: Who else is affected, Why now, Offer a yes-if
const NAMES = ['Who else is affected', 'Why now', 'Offer a yes-if'];
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
type Depth = NonNullable<Target['depth']>;
const depthOf = (level: Depth['level'], statement: string, extra: Partial<Depth> = {}): Depth => ({ level, statement, tags: [], call: 'expert', detail: 'expert', placed: false, ...extra }) as Depth;
const orchard = depthOf('concede', 'zq42orchard', { tags: [{ dimension: 'leverage', pole: 'ours_weak' }] });
const lantern = depthOf('lightly', 'zq44lantern', { call: 'model', detail: 'model' });
const ORCHARD_CALL = 'Signs the cooperative form as it stands';
const LANTERN_CALL = 'Offers one condition on the lantern order and lets the smaller asks pass';
const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";
const situation = pin.situation as unknown as Situation;
/** A question the device refuses on a "do less" point: it hints at how far to take the point. */
const HINTING = 'Why the 15th, and is it worth the trouble?';

const AFTER = (habit: string, call: string) => `An earlier point of this session settled "${habit}" with this call, and the learner has worked through it: ${call}. Do not reopen it, rebuild what it left out or argue for more; where your point touches it, build on it.`;
/** The two lines a point shown BEFORE the "do less" point was once told, both removed (Task 54's boundary, Task 60's first line): in no prompt now. */
const OLD_BEFORE_HEAD = 'Another point of this session works on "';
const RETIRED_BEFORE_HEAD = 'Another point of this session, which the learner has not met yet, settles "';
const HEAD_AFTER = 'An earlier point of this session settled "';

function lessPlan(at: Record<number, Depth>, extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (at[i] === undefined ? { ...t } : { ...t, depth: at[i] }));
  return { ...base, level: 'guided', targets, context: CONTEXT, ...extra };
}

/** The fixture's point for a habit, the "do less" ones with the reason as the reveal. */
const pointOf = (habit: string, plan: GeneratePlan): WrittenPoint => {
  const at = NAMES.indexOf(habit);
  return plan.targets[at].depth === undefined ? fixturePoints[at] : { ...fixturePoints[at], reveal: REASON_HERE };
};

interface Sent { habit: string; user: string; system: string }
/**
 * A provider that answers each request by what it is for: the fit call and the situation as fixed, and a point by the habit its card names.
 * `replies` replaces what a habit's point answers (each time it is asked, the next, the last repeated). Keeps every point request, in the order sent.
 */
function answering(plan: GeneratePlan, replies: Record<string, unknown[]> = {}, situationReply: unknown = reply): { p: Provider; sent: Sent[] } {
  const sent: Sent[] = [];
  const asked: Record<string, number> = {};
  const p: Provider = {
    id: 'scripted', model: 'scripted', listModels: async () => ({ ok: true, value: [] }), text: async () => ({ ok: false, reason: 'provider', message: 'no text' }),
    structured: async <T,>(r: StructuredRequest<T>) => {
      let value: unknown;
      if (r.purpose === 'fit') value = { deal_type: base.dealType, topic: 'Liability caps' };
      else if (r.purpose === 'generate_scenario') value = situationReply;
      // The review pass after the points (Task 68) keeps the reveal: it is no point request.
      else if (r.purpose === 'review_reveal') value = { keep: true };
      // The clash check after the situation (Task 69) passes it: it is no point request.
      else if (r.purpose === 'clash_check') value = { verdict: 'pass', clash: '', where: '' };
      else {
        const habit = NAMES.find((n) => r.system.includes(`Habit: ${n}`))!;
        sent.push({ habit, user: r.user, system: r.system });
        const list = replies[habit];
        const n = (asked[habit] = (asked[habit] ?? 0) + 1);
        value = list === undefined ? pointOf(habit, plan) : list[Math.min(n, list.length) - 1];
      }
      const parsed = r.schema.safeParse(value);
      return parsed.success ? { ok: true as const, value: parsed.data as T } : { ok: false as const, reason: 'unusable' as const, message: 'does not match' };
    },
  };
  return { p, sent };
}
const pointPart = (user: string) => user.slice(user.lastIndexOf('\nPOINT\n') + '\nPOINT\n'.length);
const told = (user: string) => pointPart(user).split('\n').filter((l) => l.startsWith(RETIRED_BEFORE_HEAD) || l.startsWith(HEAD_AFTER) || l.startsWith(OLD_BEFORE_HEAD));

describe('the order of writing: the order shown, the plan\'s, wherever the "do less" point is (Task 63; Task 60 wrote it first)', () => {
  test.each([
    [{ 0: orchard }, NAMES],
    [{ 1: orchard }, NAMES],
    [{ 2: lantern }, NAMES],
  ] as const)('%j', async (at, order) => {
    const plan = lessPlan(at as Record<number, Depth>);
    const { p, sent } = answering(plan);
    const out = await generateScenario(p, plan, content, ID);
    expect(out.ok, out.ok ? '' : out.message).toBe(true);
    expect(sent.map((s) => s.habit)).toEqual(order);
  });

  test('a plan with two or more "do less" points (not a plan the picker makes) is refused before any request: no fit, situation or point call (Task 63 review, R1-a)', async () => {
    for (const at of [{ 1: orchard, 2: lantern }, { 0: lantern, 1: orchard, 2: lantern }] as Record<number, Depth>[]) {
      const plan = lessPlan(at);
      let requests = 0;
      const { p } = answering(plan);
      const counted: Provider = { ...p, structured: (r) => (requests++, p.structured(r)), text: (r) => (requests++, p.text(r)) };
      const out = await generateScenario(counted, plan, content, ID);
      expect(out).toMatchObject({ ok: false, reason: 'unusable' });
      expect(!out.ok && out.message).toContain(`it has ${Object.keys(at).length} "do less" targets; a scenario holds at most 1 points where less is the call`);
      expect(requests).toBe(0);
    }
  });

  test('a plan with no "do less" target is written in the plan\'s order, and each request is the pinned one byte for byte', async () => {
    const plan: GeneratePlan = { ...base, level: 'guided' };
    const { p, sent } = answering(plan);
    const out = await generateScenario(p, plan, content, ID);
    expect(out.ok).toBe(true);
    expect(sent.map((s) => s.habit)).toEqual(NAMES);
    sent.forEach((s, i) => expect({ system: s.system, user: s.user }, `point ${i}`).toEqual((pin.prompts as Record<string, unknown>)[`guided|${i}`]));
  });

  test('the stored scenario is in the plan\'s order, each point on its own target, and the "do less" point is stored where the plan has it', async () => {
    for (const at of [{ 0: orchard }, { 1: orchard }, { 2: lantern }] as Record<number, Depth>[]) {
      const plan = lessPlan(at);
      const { p } = answering(plan);
      const out = await generateScenario(p, plan, content, ID);
      expect(out.ok).toBe(true);
      if (!out.ok) continue;
      const tag = JSON.stringify(Object.keys(at));
      expect(out.value.scenario.points.map((x) => x.habit), tag).toEqual(plan.targets.map((t) => t.habit));
      expect(out.value.scenario.points.map((x) => x.question), tag).toEqual(NAMES.map((n) => pointOf(n, plan).question));
      expect(out.value.scenario.points.flatMap((x, i) => (x.depth ? [i] : [])), tag).toEqual(Object.keys(at).map(Number));
      expect(out.value.targets, tag).toEqual(plan.targets);
      expect(out.value.places, tag).toEqual([0, 1, 2]);
    }
  });

  test('every attempt names the plan\'s place of its point (`n`), which is its place in the order of writing', async () => {
    for (const at of [0, 1, 2]) {
      const plan = lessPlan({ [at]: at === 2 ? lantern : orchard });
      const { p } = answering(plan);
      const attempts: Attempt[] = [];
      await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
      expect(attempts.filter((a) => a.step === 'point').map((a) => a.n), `at ${at}`).toEqual([1, 2, 3]);
    }
  });
});

describe('what a point is told of the "do less" point, by where it is shown (Task 60)', () => {
  test('a point shown before it is told nothing of it, in every request of a run; a point shown after it holds the AFTER line exact; the "do less" point itself none', async () => {
    for (const [at, habit, call] of [[{ 1: orchard }, 'Why now', ORCHARD_CALL], [{ 2: lantern }, 'Offer a yes-if', LANTERN_CALL]] as const) {
      const plan = lessPlan(at as Record<number, Depth>);
      const { p, sent } = answering(plan);
      await generateScenario(p, plan, content, ID);
      const lessAt = NAMES.indexOf(habit);
      for (const s of sent) {
        const i = NAMES.indexOf(s.habit);
        // Neither earlier BEFORE line (Task 54's boundary, Task 60's first line) is in any prompt; nor is the call's word anywhere in a point shown before it.
        expect(`${s.system}\n${s.user}`, s.habit).not.toContain(OLD_BEFORE_HEAD);
        expect(`${s.system}\n${s.user}`, s.habit).not.toContain(RETIRED_BEFORE_HEAD);
        if (i < lessAt) {
          expect(told(s.user), s.habit).toEqual([]);
          expect(`${s.system}\n${s.user}`, s.habit).not.toContain(call);
        } else if (i > lessAt) expect(told(s.user), s.habit).toEqual([AFTER(habit, call)]);
        else expect(told(s.user), s.habit).toEqual([]);
      }
    }
  });

  test('a point shown before the "do less" point is, byte for byte, the point in full of the same plan with no "do less" point, at every level and place', () => {
    // Only what it is shown as already asked can differ, and with the same questions given it does not: system and user text are equal whole.
    for (const level of ['guided', 'supported', 'independent'] as const) {
      for (const at of [1, 2]) {
        const depth = at === 1 ? orchard : lantern;
        const withLess = { ...lessPlan({ [at]: depth }), level };
        const without: GeneratePlan = { ...withLess, targets: withLess.targets.map(({ depth: _d, ...t }) => t) };
        for (let i = 0; i < at; i++) {
          for (const earlier of [[], ['Why this date?', 'Who else is affected?'].slice(0, i)]) {
            expect(pointPrompt({ plan: withLess, content, situation, index: i, earlier }), `${level} less at ${at} point ${i}`).toEqual(pointPrompt({ plan: without, content, situation, index: i, earlier }));
          }
        }
      }
    }
  });

  test('the call is cut at a word in the AFTER line; a statement with no call is told no line; the habit\'s name is as the card shows it', () => {
    const plan = lessPlan({ 1: orchard });
    const noCall = { ...content, depthProse: (id: string) => (id === orchard.statement ? { when: 'When.', instead: 'sign' as const, insteadSays: '  ', givesUp: 'g', noteForLater: 'n' } : content.depthProse!(id)) };
    for (const i of [0, 2]) expect(told(pointPrompt({ plan, content: noCall, situation, index: i, earlier: [] }).user), `point ${i}`).toEqual([]);
    const words = Array.from({ length: 30 }, () => 'wordsss').join(' ');
    const long = { ...content, depthProse: (id: string) => (id === orchard.statement ? { when: 'When.', instead: 'sign' as const, insteadSays: words, givesUp: 'g', noteForLater: 'n' } : content.depthProse!(id)) };
    const cut = Array.from({ length: 20 }, () => 'wordsss').join(' ');
    expect(told(pointPrompt({ plan, content: long, situation, index: 0, earlier: [] }).user)).toEqual([]);
    expect(told(pointPrompt({ plan, content: long, situation, index: 2, earlier: [] }).user)).toEqual([AFTER('Why now', cut)]);
  });

  test('two "do less" points: a point is told the AFTER line of each one shown before it, in the plan\'s order, and nothing of one shown after it', () => {
    const plan = lessPlan({ 0: orchard, 2: lantern });
    expect(told(pointPrompt({ plan, content, situation, index: 1, earlier: [] }).user)).toEqual([AFTER('Who else is affected', ORCHARD_CALL)]);
    expect(told(pointPrompt({ plan, content, situation, index: 0, earlier: [] }).user)).toEqual([]);
    expect(told(pointPrompt({ plan, content, situation, index: 2, earlier: [] }).user)).toEqual([AFTER('Who else is affected', ORCHARD_CALL)]);
  });

  test('OTHER_POINT_KEYS holds the AFTER line alone, with {habit} and {call}: there is no template for a point shown before', () => {
    expect(Object.keys(OTHER_POINT_KEYS)).toEqual(['after']);
    expect(OTHER_POINT_KEYS.after).toContain('{habit}');
    expect(OTHER_POINT_KEYS.after).toContain('{call}');
  });
});

describe('what each point\'s writer is shown of the others\' texts (Task 60)', () => {
  const asked = (user: string) => (user.split('\n').slice(user.split('\n').findIndex((l) => l.startsWith('Questions already asked at earlier points')) + 1)).filter((l) => l.startsWith('- '));

  test('each point is shown the questions of the points shown before it, in the plan\'s order; the "do less" point, written in its place, is shown the question of the point before it', async () => {
    const plan = lessPlan({ 1: orchard });
    const { p, sent } = answering(plan);
    await generateScenario(p, plan, content, ID);
    const byHabit = (h: string) => sent.find((s) => s.habit === h)!;
    // point 0 is written first: it is shown no question, and never the "do less" point's
    expect(pointPart(byHabit('Who else is affected').user)).not.toContain('Questions already asked at earlier points');
    expect(byHabit('Who else is affected').user).not.toContain(fixturePoints[1].question);
    // the "do less" point is written second, after point 0: it is shown point 0's question
    expect(asked(byHabit('Why now').user).map((l) => l.slice(2))).toEqual([fixturePoints[0].question]);
    // point 2 is shown after both and both are written: it is shown both questions, in the plan's order
    expect(asked(byHabit('Offer a yes-if').user).map((l) => l.slice(2))).toEqual([fixturePoints[0].question, fixturePoints[1].question]);
  });

  test('a point shown before the "do less" point is never shown its question, notices or reveal', async () => {
    const plan = lessPlan({ 2: lantern });
    const { p, sent } = answering(plan);
    await generateScenario(p, plan, content, ID);
    const less = pointOf('Offer a yes-if', plan);
    for (const s of sent.filter((x) => x.habit !== 'Offer a yes-if')) {
      for (const text of [less.question, less.reveal, less.key.text, less.second.text, less.key.label]) expect(`${s.system}\n${s.user}`, s.habit).not.toContain(text);
    }
  });
});

describe('order-sensitive places in the writer (Task 60 fix round 1)', () => {
  test('the waiting screen\'s count is the questions begun, never the plan\'s place: it goes 1, 2, 3 though the "do less" point is the third', async () => {
    const plan = lessPlan({ 2: lantern });
    const { p } = answering(plan);
    const seen: string[] = [];
    await generateScenario(p, plan, content, ID, { onProgress: (a) => void (a.step === 'point' && seen.push(`${a.n} of ${a.of}`)) });
    expect(seen).toEqual(['1 of 3', '2 of 3', '3 of 3']);
  });

  /** A look-alike (the earlier seed held) whose anchor, why-now, is first and asks the device's question, and whose second point does less. */
  const lookAlike = (): GeneratePlan => {
    const [who, why, offer] = base.targets;
    return {
      ...base, level: 'supported', kind: 'contrast_pair', contrastWith: 'friday-signature', anchor: 'why-now', targets: [{ ...why }, { ...who, depth: orchard }, { ...offer }],
      lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...CONTEXT, leverage: 'even' }, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' },
    };
  };

  test('a look-alike\'s first point, written first, before the "do less" point, keeps the device\'s question and its findings exempt, at its own plan index', async () => {
    const plan = lookAlike();
    // A fact that holds words the device's own question uses ("worked", "through"), which the ask and brief do not: a rule on a question would refuse it
    // (it hands over part of a fact), and the device's own question is exempt from every such rule.
    const facty = structuredClone(reply) as SituationReply;
    facty.facts.who.text = `${facty.facts.who.text} Nobody has worked through anything like this, and no approach to it has changed.`;
    const { p, sent } = answering(plan, {
      'Why now': [fixturePoints[1]], 'Who else is affected': [{ ...fixturePoints[0], reveal: REASON_HERE }], 'Offer a yes-if': [fixturePoints[2]],
    }, facty);
    const attempts: Attempt[] = [];
    const out = await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok, out.ok ? '' : out.message).toBe(true);
    expect(sent.map((s) => s.habit)).toEqual(['Why now', 'Who else is affected', 'Offer a yes-if']);
    expect(out.ok && out.value.scenario.points[0].question).toBe(CONTRAST_QUESTION);
    expect(attempts.filter((a) => a.step === 'point' && a.n === 1).map((a) => a.problems)).toEqual([[]]);
  });

  test('a notice text refused as a repeat and offered again under a new label is refused at the plan\'s index of its point', async () => {
    // The "do less" point, the plan's last, written last (Task 63), repeats a label of the first point, then offers the same text under a new one.
    const plan = lessPlan({ 2: lantern });
    const less = pointOf('Offer a yes-if', plan);
    const text = 'The buyer will read the claims desk and finance as one owner, which is a new thing to say here.';
    const repeats: WrittenPoint = { ...less, second: { label: fixturePoints[0].second.label, text } };
    const again: WrittenPoint = { ...less, second: { label: 'Saw who really owns the call', text } };
    const { p } = answering(plan, { 'Offer a yes-if': [repeats, again, less] });
    const attempts: Attempt[] = [];
    await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    const last = attempts.filter((a) => a.step === 'point' && a.n === 3);
    expect(last[0].problems.some((x) => x.startsWith('points.2.notices.1.label: repeats'))).toBe(true);
    expect(last[1].problems.some((x) => x.startsWith('points.2.notices.1: ') || x.startsWith('points.2.notices.1.text: keeps the text of a notice refused as a repeat'))).toBe(true);
  });

  /** The calls of a purpose made on a scripted provider. */
  const pointCalls = (sp: ScriptedProvider) => sp.calls.filter((c) => c.purpose === 'generate_point').length;
  const bad = { purpose: 'generate_point', reply: { nonsense: true } } as ScriptEntry;
  const good = (r: unknown): ScriptEntry => ({ purpose: 'generate_point', reply: r });

  test('the anchor\'s point given up stops the writing only where no kept point and no target still to be written is on its habit: told from the plan\'s later targets AND from the targets still to be written', async () => {
    const [who, why] = base.targets;
    // (1) [anchor habit, anchor habit, other]: the first is kept, the second (the anchor's habit again) is given up; a point KEPT is on the anchor's habit,
    // so the third is still written. The plan's later targets (the earlier rule) and the targets still to be written (the next) would both stop here.
    const twice: GeneratePlan = { ...base, anchor: who.habit, targets: [{ ...who }, { ...who }, { ...why }] };
    const a = new ScriptedProvider([{ purpose: 'generate_scenario', reply }, good(fixturePoints[0]), bad, bad, bad, good(fixturePoints[1])]);
    await generateScenario(a, twice, content, ID);
    expect(pointCalls(a)).toBe(5);
    // (2) the anchor's own point given up first, with nothing kept yet, and a "do less" point on the anchor's habit still to be written (the plan's
    // last): the writing goes on, and both later points are asked for. The plan's later targets alone, and the targets still to be written alone,
    // each see it; the points kept alone would stop here.
    const lessOnAnchor: GeneratePlan = { ...base, context: CONTEXT, anchor: who.habit, targets: [{ ...who }, { ...why }, { ...who, depth: orchard }] };
    const b = new ScriptedProvider([{ purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } }, { purpose: 'generate_scenario', reply }, bad, bad, bad, good(fixturePoints[1]), good({ ...fixturePoints[0], reveal: REASON_HERE })]);
    await generateScenario(b, lessOnAnchor, content, ID);
    expect(pointCalls(b)).toBe(5);
    // (3) neither: the anchor's point given up with nothing kept or to come on its habit stops the writing at once.
    const c = new ScriptedProvider([{ purpose: 'generate_scenario', reply }, bad, bad, bad, good(fixturePoints[1]), good(fixturePoints[2])]);
    await generateScenario(c, { ...base, anchor: who.habit }, content, ID);
    expect(pointCalls(c)).toBe(3);
  });

  test('the checks on a point count the targets still to be written (stand-ins): a "do less" point shown first is held to the reading prompt it will have in the whole scenario', async () => {
    const plan = lessPlan({ 0: lantern });
    const scaled = (f: number): WrittenPoint => {
      const n = Math.floor(300 * f);
      const text = (c: string) => c.repeat(n - 1).concat('.');
      const less = pointOf('Who else is affected', plan);
      return { ...less, question: `${'q'.repeat(Math.min(n, 299))}?`, key: { ...less.key, text: text('k') }, second: { ...less.second, text: text('s') }, third: { ...less.third!, text: text('t') } };
    };
    const DOES_NOT_FIT = /the reading prompt does not fit/;
    const hits: number[] = [];
    for (let f = 0.85; f <= 1.0001; f += 0.0025) {
      const point = scaled(f);
      const { p } = answering(plan, { 'Who else is affected': [point] });
      let seen: Situation | null = null;
      const attempts: Attempt[] = [];
      await generateScenario(p, plan, content, ID, { onSituation: (_d, s) => (seen = s), onAttempt: (a) => attempts.push(a) });
      const first = attempts.find((a) => a.step === 'point' && a.n === 1);
      if (first === undefined || !first.problems.some((x) => DOES_NOT_FIT.test(x))) continue;
      // Refused at its step, with the stand-ins for the two points after it; with none it would have been accepted.
      const bare = pointFindings({ point, target: 0, situation: seen!, plan, content, kept: [], pending: [] }).some((x) => DOES_NOT_FIT.test(x.problem));
      if (!bare) hits.push(f);
    }
    expect(hits.length, 'a size where the stand-ins alone make the reading prompt not fit').toBeGreaterThan(0);
  });

  test('a writing already cancelled resolves as cancelled, not with the budget\'s error, though the plan\'s prompts do not fit', async () => {
    const [who, why, offer] = base.targets;
    const name = (id: string) => `${id} ${'n'.repeat(80)}`.slice(0, 80);
    const wide = {
      ...content,
      habit: (id: string) => ({ ...content.habit(id), name: name(id) }),
      depthProse: (id: string) => (id === lantern.statement ? { ...content.depthProse!(id)!, does: `${'d'.repeat(159)}.` } : content.depthProse!(id)),
    } as typeof content;
    const plan: GeneratePlan = {
      ...base, level: 'supported', context: CONTEXT, lenses: ['stakes', 'stakes', 'stakes', 'stakes', 'stakes'],
      targets: [{ ...who, depth: lantern }, { ...why, depth: lantern }, { ...offer, depth: lantern }, { ...who, depth: lantern }, { ...why }],
    };
    const handed = situationFrom(reply, colleagueFor(ID), plan.dealType, decidingFact(plan)).situation;
    const ctrl = new AbortController();
    ctrl.abort();
    const sp = new ScriptedProvider([]);
    // A plan with four "do less" points is refused for that before anything else (Task 63 review, R1-a); with no plan the picker makes can a
    // prompt fail its budget, so the count's limit is raised for this test alone, to reach the budget's check.
    const was = ORCHESTRATION.lessPerSession;
    (ORCHESTRATION as { lessPerSession: number }).lessPerSession = 10;
    try {
      // Not aborted, the same plan is refused with the budget's error (the preflight test); aborted, it is cancelled.
      await expect(generateScenario(sp, plan, wide, ID, { situation: handed })).rejects.toBeInstanceOf(BudgetError);
      expect(await generateScenario(sp, plan, wide, ID, { situation: handed, signal: ctrl.signal })).toMatchObject({ ok: false, reason: 'cancelled' });
    } finally {
      (ORCHESTRATION as { lessPerSession: number }).lessPerSession = was;
    }
    expect(sp.calls).toHaveLength(0);
  });

  test('the anchor\'s point given up stops the writing where no target still to be written is on its habit: nothing more is asked for', async () => {
    const plan: GeneratePlan = { ...base, level: 'guided' };
    const { p, sent } = answering(plan, { 'Why now': [fixturePoints[1]], 'Who else is affected': [{ nonsense: true }], 'Offer a yes-if': [fixturePoints[2]] });
    const out = await generateScenario(p, { ...plan, anchor: 'who-else-is-affected' }, content, ID);
    expect(out.ok).toBe(false);
    expect(sent.map((s) => s.habit)).toEqual(['Who else is affected', 'Who else is affected', 'Who else is affected']);
  });
});

describe('a refusal names the plan\'s index (Task 60)', () => {
  test('a refused point names its own place in the plan, in its attempt and in its problems', async () => {
    const plan = lessPlan({ 2: lantern });
    // the "do less" point (plan index 2) is written last; its question hints at how far to go, so it is refused once, then right
    const hint = { ...pointOf('Offer a yes-if', plan), question: HINTING };
    const { p } = answering(plan, { 'Offer a yes-if': [hint, pointOf('Offer a yes-if', plan)] });
    const attempts: Attempt[] = [];
    const out = await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok).toBe(true);
    const refused = attempts.filter((a) => a.step === 'point' && a.problems.length > 0);
    expect(refused.length).toBeGreaterThan(0);
    for (const a of refused) {
      expect(a.n).toBe(3);
      for (const problem of a.problems) expect(problem.startsWith('points.2'), problem).toBe(true);
    }
  });

  test('a point shown first, written after the "do less" point, is compared with it: the same question is a repeat, named at the plan\'s index 0', () => {
    const plan = lessPlan({ 2: lantern });
    const less = pointOf('Offer a yes-if', plan);
    const again = { ...fixturePoints[0], question: less.question };
    const found = pointFindings({ point: again, target: 0, situation, plan, content, kept: [{ target: 2, point: less }], pending: [1] });
    expect(found.map((f) => f.problem)).toContain('points.0.question: repeats an earlier point\'s question');
    // and the same point against a "do less" point that does not repeat it is clean on its question
    expect(pointFindings({ point: fixturePoints[0], target: 0, situation, plan, content, kept: [{ target: 2, point: less }], pending: [1] }).filter((f) => f.path.endsWith('.question'))).toEqual([]);
  });

  test('a label of the written point that repeats a label of the point written before it names that point at the plan\'s index', () => {
    const plan = lessPlan({ 2: lantern });
    const less = pointOf('Offer a yes-if', plan);
    const again: WrittenPoint = { ...fixturePoints[0], second: { label: less.second.label, text: 'A quite different thing is said here about the other side.' } };
    const found = pointFindings({ point: again, target: 0, situation, plan, content, kept: [{ target: 2, point: less }], pending: [1] });
    const repeat = found.find((f) => /a label of point/.test(f.problem));
    expect(repeat?.problem.startsWith('points.0.notices.1.label: repeats'), repeat?.problem).toBe(true);
    expect(repeat?.problem).toMatch(/a label of point 3;/);
  });

  test('a plan with no "do less" point and every point kept names the same paths as before', () => {
    const plan: GeneratePlan = { ...base };
    const found = pointFindings({ point: { ...fixturePoints[1], question: fixturePoints[0].question }, target: 1, situation, plan, content, kept: [{ target: 0, point: fixturePoints[0] }] });
    expect(found.map((f) => f.problem)).toContain('points.1.question: repeats an earlier point\'s question');
  });
});

describe('a "do less" point that cannot be written (Task 60)', () => {
  // Ruled: a scenario is not kept without its "do less" point, so once it is given up no further point is asked for (their calls would be thrown away).
  test('three refusals of the "do less" point leave the scenario unusable, naming the habit, and no point after it is asked for', async () => {
    const plan = lessPlan({ 1: orchard });
    const bad = { ...pointOf('Why now', plan), question: HINTING };
    const { p, sent } = answering(plan, { 'Why now': [bad] });
    const out = await generateScenario(p, plan, content, ID);
    expect(out.ok).toBe(false);
    expect(!out.ok && out.message).toContain('"do less" point on "why-now"');
    // Written in the plan's order (Task 63): the point before it, then the "do less" point three times, and nothing after.
    expect(sent.map((s) => s.habit)).toEqual(['Who else is affected', 'Why now', 'Why now', 'Why now']);
  });
});

describe('the phrase check on a before-shown point is ON (Task 59, ruled)', () => {
  const say = (question: string, over: Partial<WrittenPoint> = {}): WrittenPoint => ({ ...fixturePoints[0], question, ...over });

  test('it is on by default: the constant is true, and a before-shown point that says another point exists is refused at its plan index, and an after-shown or the "do less" point is not checked', async () => {
    expect(BEFORE_SHOWN_CHECKS_ON).toBe(true);
    const plan = lessPlan({ 1: orchard });
    const talky = say('Leaving aside why now, and the other point of this session, who else is affected here?');
    const { p } = answering(plan, { 'Who else is affected': [talky] });
    const attempts: Attempt[] = [];
    await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    const first = attempts.find((a) => a.step === 'point' && a.n === 1)!;
    expect(first.ok).toBe(false);
    expect(first.problems).toContain('points.0.question: says another point exists');
    // the same words on the point shown after the "do less" point, and on the "do less" point itself, are not refused
    for (const n of [2, 3]) expect(attempts.filter((a) => a.step === 'point' && a.n === n).every((a) => a.ok)).toBe(true);
    const talkyAfter: WrittenPoint = { ...fixturePoints[2], question: 'Leaving aside why now, and the other point of this session, what would you offer?' };
    const r2 = answering(plan, { 'Offer a yes-if': [talkyAfter] });
    const out = await generateScenario(r2.p, plan, content, ID);
    expect(out.ok).toBe(true);
    expect(out.ok && out.value.scenario.points[2].question).toBe(talkyAfter.question);
  });

  test('the option still switches it off, and a plan with no "do less" point is not checked by it', async () => {
    const plan = lessPlan({ 1: orchard });
    const talky = say('Leaving aside why now, and the other point of this session, who else is affected here?');
    const { p } = answering(plan, { 'Who else is affected': [talky] });
    const out = await generateScenario(p, plan, content, ID, { beforeShownChecks: false });
    expect(out.ok && out.value.scenario.points[0].question).toBe(talky.question);
    // No "do less" target: nothing is told, nothing is compared, and the same words are kept on every point.
    const plain: GeneratePlan = { ...base, context: undefined };
    const sentPlain = answering(plain, { 'Who else is affected': [talky] });
    const attempts: Attempt[] = [];
    const kept = await generateScenario(sentPlain.p, plain, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(kept.ok).toBe(true);
    expect(kept.ok && kept.value.scenario.points[0].question).toBe(talky.question);
    expect(attempts.filter((a) => a.step === 'point').every((a) => a.ok)).toBe(true);
  });

  test('(a) the phrases: a closed list, and "leaving aside" or "setting aside" followed by the habit\'s name or a word of the statement', () => {
    const habit = 'Why now';
    const call = ORCHARD_CALL;
    expect(sayingAnotherPoint('That is for another point of the session.', habit, call)).toBe('another point');
    expect(sayingAnotherPoint('Set against the other point, what is at risk?', habit, call)).toBe('the other point');
    expect(sayingAnotherPoint('Another conversation settles that.', habit, call)).toBe('Another conversation');
    expect(sayingAnotherPoint('A later point will weigh the date.', habit, call)).toBe('A later point');
    // "for later" alone is no phrase (Task 59, ruled): it is ordinary deal language.
    expect(sayingAnotherPoint('Leave the date for later, and ask who is affected.', habit, call)).toBeNull();
    expect(sayingAnotherPoint('The date is dealt with elsewhere in this session.', habit, call)).toBe('elsewhere in this session');
    expect(sayingAnotherPoint('Leaving aside why now, who is affected?', habit, call)).toBe('Leaving aside');
    expect(sayingAnotherPoint('Setting aside the cooperative form, who is affected?', habit, call)).toBe('Setting aside');
    expect(sayingAnotherPoint('Leaving aside the cooperative form, who is affected?', habit, call)).toBe('Leaving aside');
    // "leaving aside" about something else, or no phrase, is not a finding
    expect(sayingAnotherPoint('Leaving aside the weather, who is affected?', habit, call)).toBeNull();
    expect(sayingAnotherPoint('Who else is affected, and what else is at stake?', habit, call)).toBeNull();
    // "points" in the plural, or a point of the learner's, is no phrase
    expect(sayingAnotherPoint('What other points does the buyer have?', habit, call)).toBeNull();
  });

  test('a plan with no "do less" point: every phrase is kept, on every point, with no refusal at all', async () => {
    const plain: GeneratePlan = { ...base, context: undefined };
    for (const phrase of ANOTHER_POINT_PHRASES) {
      const talky = say(`Who else is affected here, and what does ${phrase} add?`);
      const sent = answering(plain, { 'Who else is affected': [talky] });
      const attempts: Attempt[] = [];
      const kept = await generateScenario(sent.p, plain, content, ID, { onAttempt: (a) => attempts.push(a) });
      expect(kept.ok && kept.value.scenario.points[0].question, phrase).toBe(talky.question);
      expect(attempts.every((a) => a.problems.length === 0), phrase).toBe(true);
    }
  });

  test('the idioms are not refused ("another point of view"); the phrases used as a plain reference are (Task 59 last round)', () => {
    const habit = 'Why now';
    for (const ok of [
      'What does another point of view add here?', 'Who is the other point of contact on the buyer\'s side?',
      'What changes at another point in the term?', 'Where does a later point in the negotiation matter?',
      'Is there another point on which the seller will move?', 'Is there a later point where the price opens up?', 'At the other point when the clock starts, who decides?',
    ]) expect(sayingAnotherPoint(ok, habit, ORCHARD_CALL), ok).toBeNull();
    for (const [bad, phrase] of [
      ['That is another point.', 'another point'], ['What is that for the other point?', 'the other point'], ['That is for another point', 'another point'],
      ['Leave it to a later point.', 'a later point'], ['Another point? Who is affected?', 'Another point'],
      // "of" or "in" followed, within two words, by the session or the conversation: the plainest use of the phrase.
      ['What does the other point of this session leave open?', 'the other point'], ['What is left for a later point in this session?', 'a later point'],
      ['That waits for another point in the conversation.', 'another point'], ['At another point of the session the date comes up.', 'another point'],
      ['Leave it to another point of the exercise.', 'another point'], ['That is for a later point in the scenario.', 'a later point'],
      ['Was it settled at the other point of the discussion?', 'the other point'], ['We turn to another point in that discussion.', 'another point'],
    ] as const) expect(sayingAnotherPoint(bad, habit, ORCHARD_CALL), bad).toBe(phrase);
    // Followed by "of", "in", "at", "on", "where" or "when" and anything else (further than two words from the session): an idiom, not refused.
    for (const ok of [
      'What does another point of view on the session add?', 'Who is the other point of contact for the conversation we had last week at the office?',
      'What changes at another point in the term of the session fee?',
    ]) expect(sayingAnotherPoint(ok, habit, ORCHARD_CALL), ok).toBeNull();
  });

  test('the line sent to the model quotes the phrase it found, by a literal', () => {
    const p = say('What does the other point of this session leave open?');
    expect(beforeShownFindings(p, 0, [{ habit: 'Why now', call: ORCHARD_CALL }]).map((x) => x.says))
      .toEqual(['says that another point exists ("the other point"): each point stands by itself, and nothing in it speaks of another point of this session']);
    const f =beforeShownFindings(say('Who is affected, given the other point?'), 0, [{ habit: 'Why now', call: ORCHARD_CALL }]);
    expect(f.map((x) => x.says)).toEqual(['says that another point exists ("the other point"): each point stands by itself, and nothing in it speaks of another point of this session']);
    const aside = beforeShownFindings(say('Leaving aside why now, who is affected?'), 0, [{ habit: 'Why now', call: ORCHARD_CALL }]);
    expect(aside.map((x) => x.says)).toEqual(['says that another point exists ("Leaving aside"): each point stands by itself, and nothing in it speaks of another point of this session']);
  });

  test('the "do less" point is not checked against itself, whatever its own words hold', async () => {
    const plan = lessPlan({ 1: orchard });
    const own = { ...pointOf('Why now', plan), reveal: `${REASON_HERE} Leaving aside why now, little else moves.` };
    const { p } = answering(plan, { 'Why now': [own] });
    const attempts: Attempt[] = [];
    const out = await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok, out.ok ? '' : out.message).toBe(true);
    expect(attempts.some((a) => a.problems.some((x) => x.includes('says another point exists')))).toBe(false);
    // The same words on the point shown before it are refused.
    const before = say('Leaving aside why now, who else is affected here?');
    const r2 = answering(plan, { 'Who else is affected': [before] });
    const att2: Attempt[] = [];
    await generateScenario(r2.p, plan, content, ID, { onAttempt: (a) => att2.push(a) });
    expect(att2.some((a) => a.problems.some((x) => x.includes('says another point exists')))).toBe(true);
  });

  test('each remaining phrase is refused, in a question, a label, a notice text or a reveal; the words of the call are no longer compared', () => {
    const told = [{ habit: 'Why now', call: ORCHARD_CALL }];
    expect(beforeShownFindings(fixturePoints[0], 0, told)).toEqual([]);
    for (const phrase of ANOTHER_POINT_PHRASES) {
      for (const [where, p] of [
        ['question', say(`Given ${phrase}, who else is affected here?`)],
        ['reveal', say(fixturePoints[0].question, { reveal: `That is dealt with in ${phrase}.` })],
        ['notices.0.label', say(fixturePoints[0].question, { key: { label: `Left it to ${phrase}`, text: fixturePoints[0].key.text } })],
        ['notices.0.text', say(fixturePoints[0].question, { key: { label: fixturePoints[0].key.label, text: `They would leave it to ${phrase}.` } })],
      ] as const) {
        expect(beforeShownFindings(p, 0, told).map((x) => x.path), `${phrase}: ${where}`).toEqual([`points.0.${where}`]);
      }
    }
    expect(ANOTHER_POINT_PHRASES).not.toContain('for later');
    // The words of the call, however many in a row, are not a finding: the same-words check is gone.
    for (const p of [
      say('Do you sign the cooperative form as it stands?'),
      say(fixturePoints[0].question, { reveal: 'Here the right thing is to sign the cooperative form as it stands today.' }),
    ]) expect(beforeShownFindings(p, 0, told)).toEqual([]);
    expect(Object.keys(checks)).not.toContain('SAYS_THE_CALL_BEFORE');
  });
});

describe('no line is told a point shown before the "do less" point', () => {
  test('a look-alike\'s first point is told nothing of it, and keeps the device\'s question', () => {
    const [who, why, offer] = base.targets;
    const plan: GeneratePlan = {
      ...base, level: 'supported', kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', targets: [{ ...why }, { ...who, depth: orchard }, { ...offer }],
      lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...CONTEXT, leverage: 'even' }, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' },
    };
    const user = pointPrompt({ plan, content, situation, index: 0, earlier: [] }).user;
    expect(told(user)).toEqual([]);
    expect(user).toContain(CONTRAST_QUESTION);
  });

  test('the schema of a written point is unchanged', () => {
    expect(z.toJSONSchema(WrittenPointSchema)).toEqual(pin.schema);
  });
});
