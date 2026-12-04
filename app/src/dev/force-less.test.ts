// The development switch that asks Home for a "do less" point (src/dev/force-less.ts). Made-up cards and made-up depth statements:
// none is a card or a statement of the real set. Each test names the property it holds.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { DepthEntry, DepthIndex, DepthLevel, Instead, Tag, CallFrom } from '@/content/depth';
import { loadContent } from '@/content/load';
import type { Content } from '@/content/load';
import type { Level } from '@/content/schema';
import { habitCard, seeded, stubRaw } from '@/engine/fixtures/stub-cards';
import { fullPracticed, lessDue } from '@/engine/less';
import * as picker from '@/engine/picker';
import type { GeneratePlan, Plan } from '@/engine/picker';
import type { Evidence, HabitRecord } from '@/engine/progress';
import { anchorChoice, planAsWritten } from '@/engine/generate';
import { forcedPickOf } from '@/store/attempt-record';
import { askedLess, companionAnchors, FORCE_LESS_MARKER, FORCE_TRIES, forcedPick, planShape } from './force-less';
import { seededDraws } from './force-less';

vi.mock('@/engine/picker', async (original) => {
  const real = await original<typeof import('@/engine/picker')>();
  return { ...real, pickNext: vi.fn(real.pickNext) };
});

const tag = (dimension: string, pole: string) => ({ dimension, pole }) as Tag;
function entry(id: string, level: DepthLevel, call: CallFrom, tags: Tag[] = [], instead?: Instead): DepthEntry {
  return { id, level, ...(instead ? { instead } : {}), tags, call, detail: call, placed: false };
}
const WORDS = [
  ['amber', 'basket', 'candle'], ['desert', 'engine', 'falcon'], ['garden', 'hammer', 'island'], ['jacket', 'kettle', 'ladder'],
  ['marble', 'needle', 'orchard'], ['pebble', 'quarry', 'ribbon'], ['saddle', 'timber', 'valley'], ['wagon', 'yarrow', 'zephyr'],
];
const IDS = ['aa-one', 'bb-two', 'cc-three', 'dd-four', 'ee-five', 'ff-six', 'gg-seven', 'hh-eight'];
const CARDS = IDS.map((id, i) => habitCard({ id, words: WORDS[i] }));
const DEPTH: DepthIndex = {
  'aa-one': [entry('zq1full', 'full', 'expert', [tag('stakes', 'high')]), entry('zq1light', 'lightly', 'expert', [tag('time', 'short')]), entry('zq1sign', 'none', 'model', [tag('leverage', 'ours_weak')], 'sign')],
  'bb-two': [entry('zq2light', 'lightly', 'model', [tag('resources', 'scarce')]), entry('zq2sign', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign')],
  'cc-three': [entry('zq3proceed', 'none', 'expert', [tag('time', 'short')], 'proceed')],
  'dd-four': [entry('zq4light', 'lightly', 'model', [tag('stakes', 'low')]), entry('zq4sign', 'none', 'model', [tag('leverage', 'ours_weak')], 'sign')],
  // Its two tags are two poles of one fact: no context holds it, so the picker drops it on every draw.
  'ee-five': [entry('zq5never', 'lightly', 'expert', [tag('time', 'short'), tag('time', 'ample')])],
};
const content: Content = loadContent(stubRaw(CARDS), { depth: DEPTH });
const LEVELS: Level[] = ['guided', 'supported', 'independent'];

const ev = (habit: string): Evidence => ({ sessionId: `s-${habit}`, scenarioId: `g-${habit}`, at: 1, outcome: 'unaided', help: [], quote: '' });
/** A learner's record: the habit practiced in full, once. */
const inFull = (habit: string): HabitRecord => ({ habit, state: 'practised', evidence: [ev(habit)] });
/** A stored history that gives "do less" points on three habits (the learner has finished two sessions). */
const STORED: HabitRecord[] = [inFull('aa-one'), inFull('bb-two'), inFull('cc-three')];
const FINISHED = ['g-one', 'g-two'];
const less = (p: Plan | null) => (p?.source === 'generate' ? p.targets.find((t) => t.depth !== undefined) : undefined);
/** What the record says of the plan given: its "do less" point's shape and its kind of case. */
const givenOf = (p: Plan | null) => ({ shape: p?.source === 'generate' ? planShape(p, content) : null, caseKind: p?.source === 'generate' ? p.kind : null });
const ask = (search: string, over: Partial<Parameters<typeof forcedPick>[0]> = {}) =>
  forcedPick({ search, content, level: 'supported', habits: STORED, finished: FINISHED, rng: seeded(7), ...over });

afterEach(() => {
  vi.mocked(picker.pickNext).mockClear();
  vi.unstubAllGlobals();
});

describe('what the address asks', () => {
  test('without the switch the pick is what it was: nothing is asked, nothing is drawn', () => {
    for (const search of ['', '?', '?less', '?less=', '?less=1', '?less=true', '?less=Force', '?less=forced', '?less=force2', '?statement=zq1light', '?statement=zq1light&other=1', '?other=force']) {
      expect(askedLess(search), search).toBeNull();
      expect(ask(search), search).toBeNull();
    }
    expect(picker.pickNext).not.toHaveBeenCalled();
  });

  test('only less and statement are read: every other parameter is ignored', () => {
    const base = ask('?less=force');
    expect(base?.forced.gave).toBe(true);
    for (const search of ['?less=force&utm=1', '?a=b&less=force&c=d', '?less=force&level=guided&seed=9&tries=1&history=practice', '?statement=&less=force']) {
      const r = ask(search);
      expect(r?.plan, search).toEqual(base?.plan);
      expect(r?.forced, search).toEqual(base?.forced);
    }
    expect(askedLess('?less=force&statement=zq1light&x=1')).toEqual({ statement: 'zq1light' });
    expect(askedLess('?less=force')).toEqual({ statement: null });
    expect(askedLess('?less=force&statement=')).toEqual({ statement: null });
  });
});

describe('a plan with a "do less" point', () => {
  test.each(LEVELS)('with the switch the plan holds a "do less" point (%s)', (level) => {
    const r = ask('?less=force', { level });
    expect(r?.forced.gave).toBe(true);
    expect(r?.plan?.source).toBe('generate');
    const targets = (r?.plan as GeneratePlan).targets.filter((t) => t.depth !== undefined);
    expect(targets).toHaveLength(1);
    expect(targets[0].depth?.statement).toMatch(/^zq/);
  });

  test('it is the picker\'s own plan on the first seed in the fixed sequence that gives one, the same every time', () => {
    const r = ask('?less=force')!;
    const seed = r.forced.seed!;
    // Seed 1, 2, 3, ... through the app's own seeded generator; none before this one gave a "do less" point.
    const draw = (s: number) => picker.pickNext({ content, level: 'supported', habits: STORED, finished: FINISHED, rng: seeded(s) });
    expect(r.plan).toEqual(draw(seed));
    // Every seed before it gave no "do less" point, or gave one in the shape the switch never takes (on the anchor, with its own line).
    for (let s = 1; s < seed; s++) {
      const p = draw(s);
      if (less(p) !== undefined) expect(planShape(p as GeneratePlan, content), `seed ${s}`).toBe('anchor');
    }
    expect(r.forced).toMatchObject({ statement: null, known: true, history: 'stored', seed, tries: seed, gave: true });
    expect(r.forced.shape).not.toBe('anchor');
    // The same cards, level and history give the same plan, whatever rng the page holds.
    for (const rng of [seeded(1), seeded(2), Math.random]) expect(ask('?less=force', { rng })?.plan).toEqual(r.plan);
  });

  test('with a statement named the plan rests on that statement, exactly, and never in the shape where its habit is the anchor', () => {
    const reachable = ['zq1light', 'zq2sign', 'zq3proceed'];
    for (const id of reachable) {
      const r = ask(`?less=force&statement=${id}`)!;
      expect(less(r.plan)?.depth?.statement, id).toBe(id);
      expect(r.forced, id).toMatchObject({ statement: id, known: true, gave: true });
      expect(r.forced.shape, id).toBe(planShape(r.plan as GeneratePlan, content));
      expect(r.forced.shape, id).not.toBe('anchor');
    }
  });
});

describe('the stored history is taken only in a shape the picker gives a "do less" point', () => {
  test.each(LEVELS)('a stored history whose plan puts the statement on its anchor, with its own line, is passed over, and the record says so (%s)', (level) => {
    // aa-one is practised once in the stored history, and on these seeds the picker makes it the anchor and puts zq1light on it.
    const r = ask('?less=force&statement=zq1light', { level })!;
    expect(r.forced.passedOver, level).toMatchObject({ shape: 'anchor' });
    expect(r.forced.passedOver!.count).toBeGreaterThan(0);
    // The plan given is not in that shape: the "do less" habit is not the anchor, and the anchor line is not one of its lines.
    const plan = r.plan as GeneratePlan;
    expect(r.forced.gave).toBe(true);
    expect(less(plan)?.habit).toBe('aa-one');
    expect(plan.anchor).not.toBe('aa-one');
    const line = anchorChoice(planAsWritten(plan, content), content, 'g-x')?.line;
    expect(content.habit('aa-one').when_to_use.map((l) => l.trim())).not.toContain(line);
    expect(r.forced.shape).toBe('companion');
    expect(r.forced.caseKind).toBe(plan.kind);
  });

  test('the record always holds the shape and the kind of case of the plan given, the ordinary pick included', () => {
    const none = ask('?less=force', { habits: [], finished: [], rng: seeded(31) })!;
    expect(none.forced.gave).toBe(false);
    const p = none.plan!;
    expect(none.forced.shape).toBe(p.source === 'generate' ? planShape(p, content) : null);
    expect(none.forced.caseKind).toBe(p.source === 'generate' ? p.kind : null);
  });

  test('planShape: on a companion, on the anchor with its own line, or none', () => {
    const r = ask('?less=force&statement=zq2light', { habits: [], finished: [] })!;
    const plan = r.plan as GeneratePlan;
    expect(planShape(plan, content)).toBe('companion');
    const onAnchor = { ...plan, anchor: less(plan)!.habit };
    expect(planShape(onAnchor, content)).toBe('anchor');
    expect(planShape({ ...plan, targets: plan.targets.map(({ depth: _d, ...t }) => t) }, content)).toBeNull();
  });
});

describe('the picker is not bent', () => {
  /**
   * The practice history, made by hand from the rules the picker reads (the module's comments name each): the habit practised in full
   * twice, each time on a scenario of its own, and `anchor` practised in full once; every scenario finished, after the level's seeds.
   */
  const practice = (habit: string, level: Level, anchor: string) => {
    const one = (h: string, n: number, at: number): Evidence => ({ sessionId: `by-hand-${h}-${n}`, scenarioId: `by-hand-${h}-${n}`, at, outcome: 'unaided', help: [], quote: '' });
    const habits: HabitRecord[] = [
      { habit, state: 'repeated', evidence: [one(habit, 1, 1), one(habit, 2, 2)] },
      { habit: anchor, state: 'practised', evidence: [one(anchor, 1, 3)] },
    ];
    return { habits, finished: [...content.seeds(level).map((s) => s.id), ...habits.flatMap((r) => r.evidence.map((e) => e.scenarioId))] };
  };

  test('a plan the stored history cannot give is taken from the practice history, and the record says so', () => {
    // Stored: all three habits practiced, his statements before a model's: zq2light (a model's lightly) is never the picker's choice there.
    const stored = Array.from({ length: FORCE_TRIES }, (_, i) =>
      less(picker.pickNext({ content, level: 'supported', habits: STORED, finished: FINISHED, rng: seeded(i + 1) }))?.depth?.statement);
    expect(stored).not.toContain('zq2light');
    vi.mocked(picker.pickNext).mockClear();
    const r = ask('?less=force&statement=zq2light')!;
    expect(r.forced).toMatchObject({ statement: 'zq2light', known: true, history: 'practice', gave: true });
    expect(less(r.plan)?.depth?.statement).toBe('zq2light');
    // Tries are counted over both histories: every draw on the stored one, then the draws on the practice one up to the seed.
    expect(r.forced.tries).toBe(FORCE_TRIES + r.forced.seed!);
    expect(picker.pickNext).toHaveBeenCalledTimes(r.forced.tries);
    // The plan is the picker's, on a history made by hand from the rules, with the seed and the other habit taken.
    const h = practice('bb-two', 'supported', r.forced.anchor!);
    expect(r.plan).toEqual(picker.pickNext({ content, level: 'supported', habits: h.habits, finished: h.finished, rng: seeded(r.forced.seed!) }));
    // The history is one a learner could have: the habit practiced in full as often as the picker needs, and a "do less" point is due.
    expect(fullPracticed(h.habits[0])).toBe(true);
    expect(lessDue({ level: 'supported', habits: h.habits, finished: h.finished, force: false, rng: () => 0.99 })).toBe(true);
  });

  test('the practice history is made for the named habit and one other, found through the index from the statement, whatever the stored habits', () => {
    for (const [id, habit] of [['zq2light', 'bb-two'], ['zq4light', 'dd-four']] as const) {
      const r = ask(`?less=force&statement=${id}`, { habits: [], finished: [] })!;
      expect(r.forced, id).toMatchObject({ history: 'practice', gave: true });
      expect(r.forced.anchor, id).not.toBe(habit);
      const h = practice(habit, 'supported', r.forced.anchor!);
      expect(r.plan, id).toEqual(picker.pickNext({ content, level: 'supported', habits: h.habits, finished: h.finished, rng: seeded(r.forced.seed!) }));
      expect(less(r.plan)?.habit, id).toBe(habit);
    }
  });

  test('the stored history is never changed, and nothing is returned for the store to keep', () => {
    const habits = structuredClone(STORED);
    const finished = [...FINISHED];
    for (const search of ['?less=force', '?less=force&statement=zq2light']) {
      const r = ask(search, { habits, finished })!;
      expect(habits).toEqual(STORED);
      expect(finished).toEqual(FINISHED);
      expect(Object.keys(r).sort()).toEqual(['forced', 'plan']);
    }
  });

  test('while the card takes the habits practiced once, every pick on the stored history passes over them, as Home\'s does (review 2, M-4)', () => {
    vi.mocked(picker.pickNext).mockClear();
    const r = ask('?less=force', { habits: [], finished: [], rng: seeded(31), skipAgain: true })!;
    const calls = vi.mocked(picker.pickNext).mock.calls.map(([input]) => input);
    // FORCE_TRIES draws on the stored history, then the ordinary pick: each told to pass over them.
    expect(calls).toHaveLength(FORCE_TRIES + 1);
    for (const input of calls) expect(input.skipAgain).toBe(true);
    expect(r.plan).toEqual(picker.pickNext({ content, level: 'supported', habits: [], finished: [], rng: seeded(31), skipAgain: true }));
  });

  test('with no statement named only the stored history is tried; when it cannot give a point, the pick is the ordinary one and the record says so', () => {
    const r = ask('?less=force', { habits: [], finished: [], rng: seeded(31) })!;
    expect(r.forced).toEqual({ statement: null, known: true, history: null, seed: null, tries: FORCE_TRIES, gave: false, anchor: null, notCarried: null, passedOver: null, ...givenOf(r.plan) });
    expect(r.plan).toEqual(picker.pickNext({ content, level: 'supported', habits: [], finished: [], rng: seeded(31) }));
    expect(forcedPickOf(r.plan as object)).toEqual(r.forced);
  });
});

describe('the practice history carries the statement on a companion, under another habit\'s line, as the picker carries a drawn point', () => {
  const lines = (habit: string) => content.habit(habit).when_to_use.map((l) => l.trim());

  test.each(LEVELS)('for every statement a point may be made of, the "do less" habit is not the anchor, and the anchor line is not one of its lines (%s)', (level) => {
    let carried = 0;
    for (const [habit, entries] of Object.entries(DEPTH)) {
      for (const e of entries) {
        const r = ask(`?less=force&statement=${e.id}`, { level, habits: [], finished: [] })!;
        if (!r.forced.gave) continue;
        carried++;
        const plan = r.plan as GeneratePlan;
        expect(r.forced.history, e.id).toBe('practice');
        // The statement asked for, on its own habit.
        expect(less(plan), e.id).toMatchObject({ habit, depth: { statement: e.id } });
        // A companion: the anchor is the other habit of the history, never the "do less" habit.
        expect(plan.anchor, e.id).toBe(r.forced.anchor);
        expect(plan.anchor, e.id).not.toBe(habit);
        // The situation is built on the anchor's own line, which is none of the "do less" habit's.
        const line = anchorChoice(planAsWritten(plan, content), content, `g-${e.id}`)?.line;
        expect(line, e.id).toBeDefined();
        expect(lines(plan.anchor), e.id).toContain(line);
        expect(lines(habit), e.id).not.toContain(line);
      }
    }
    expect(carried).toBeGreaterThanOrEqual(4);
  });

  test('the other habit is chosen by the stated rule: never one whose statement the picker\'s draw would take before the one asked for', () => {
    // zq2light is a model's "lightly": aa-one holds one of his (zq1light), which the draw takes first, so aa-one is never the other habit.
    const got = companionAnchors(content, 'supported', 'bb-two', 'zq2light', 1);
    if ('refused' in got) throw new Error(got.refused);
    expect(got.anchors).not.toContain('aa-one');
    expect(got.anchors).not.toContain('bb-two');
    // Every other habit qualifies here but ee-five, which holds a "lightly" of his too.
    expect([...got.anchors].sort()).toEqual(IDS.filter((id) => !['aa-one', 'bb-two', 'ee-five'].includes(id)));
    // The same input gives the same order; the order is a draw of the seed among equals.
    expect(companionAnchors(content, 'supported', 'bb-two', 'zq2light', 1)).toEqual(got);
    // A statement of his: a habit with a statement of his of the same kind may be the other habit (the draw is even among his).
    const his = companionAnchors(content, 'supported', 'aa-one', 'zq1light', 1);
    if ('refused' in his) throw new Error(his.refused);
    expect(his.anchors).not.toContain('aa-one');
  });

  test('the other habits are in the order the picker gives its anchor candidates: the lead\'s named order, then expert before universal, then tier; the seed breaks only what is left tied', () => {
    // Made-up cards of each layer and tier, none with a statement; the forced habit holds one statement of his.
    const SPEC: [string, 'expert' | 'universal', 1 | 2 | 3][] = [
      ['pa-u3', 'universal', 3], ['pb-e3', 'expert', 3], ['pc-u1', 'universal', 1], ['pd-e2', 'expert', 2], ['pe-e1', 'expert', 1],
      ['pf-u2', 'universal', 2], ['pg-e1', 'expert', 1], ['ph-e2', 'expert', 2], ['pi-named', 'universal', 3], ['pz-less', 'expert', 2],
    ];
    const cards = SPEC.map(([id, layer, tier], i) => habitCard({ id, layer, tier, words: [`w${i}a`, `w${i}b`, `w${i}c`] }));
    const ordered = loadContent(stubRaw(cards, { habits: ['pi-named'] }), { depth: { 'pz-less': [entry('zq9light', 'lightly', 'expert', [tag('time', 'short')])] } });
    const key = (id: string) => { const [, layer, tier] = SPEC.find(([x]) => x === id)!; return `${layer === 'expert' ? 0 : 1}${tier}`; };
    for (const seed of [1, 2, 3, 77]) {
      const got = companionAnchors(ordered, 'independent', 'pz-less', 'zq9light', seed);
      if ('refused' in got) throw new Error(got.refused);
      expect(got.anchors[0], `seed ${seed}`).toBe('pi-named');
      const rest = got.anchors.slice(1);
      expect(rest.map(key), `seed ${seed}`).toEqual(rest.map(key).sort());
      expect(rest).toHaveLength(8);
    }
    // Ties (pe-e1 and pg-e1; pd-e2 and ph-e2) are broken by the seed: some seed orders each pair both ways.
    const firsts = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((s) => { const g = companionAnchors(ordered, 'independent', 'pz-less', 'zq9light', s); return 'anchors' in g ? g.anchors[1] : ''; }));
    expect([...firsts].sort()).toEqual(['pe-e1', 'pg-e1']);
  });

  test('when no draw on the made history gives the statement as a companion, nothing is given in the old shape: the switch gives the ordinary pick and says why', async () => {
    // Every draw on a made history answered with the plan of the old shape (the habit alone, practised once): a plan on the anchor.
    const real = (await vi.importActual<typeof import('@/engine/picker')>('@/engine/picker')).pickNext;
    vi.mocked(picker.pickNext).mockImplementation((input) => (input.habits.some((h) => h.state === 'repeated')
      ? real({ ...input, habits: [{ habit: 'bb-two', state: 'practised', evidence: [ev('bb-two')] }] })
      : real(input)));
    try {
      const r = ask('?less=force&statement=zq2light', { rng: seeded(9) })!;
      // Some of those draws did give zq2light on the anchor: they were all passed over.
      const oldShape = vi.mocked(picker.pickNext).mock.results.slice(FORCE_TRIES, 2 * FORCE_TRIES).map((x) => x.value as Plan)
        .filter((p) => less(p)?.depth?.statement === 'zq2light');
      expect(oldShape.length).toBeGreaterThan(0);
      for (const p of oldShape) expect(planShape(p as GeneratePlan, content)).toBe('anchor');
      expect(r.forced).toMatchObject({ statement: 'zq2light', gave: false, history: null, seed: null, anchor: null, tries: 2 * FORCE_TRIES });
      expect(r.forced.notCarried).toMatch(/did not carry bb-two\/zq2light as a companion in 100 draws/);
      // What Home then shows: the ordinary pick, as it would without the switch, and the record (and the console line) says why.
      expect(r.plan).toEqual(real({ content, level: 'supported', habits: STORED, finished: FINISHED, rng: seeded(9) }));
      expect(less(r.plan)?.depth?.statement).not.toBe('zq2light');
    } finally {
      vi.mocked(picker.pickNext).mockImplementation(((input: Parameters<typeof real>[0]) => real(input)) as typeof real);
    }
  });

  test('a statement on the habit that closes every plan of the level cannot be carried: refused by name, never drawn in the old shape', () => {
    const closing = loadContent(stubRaw(CARDS, { habits: [], closes_with: 'cc-three', other_side: null }), { depth: DEPTH });
    const r = forcedPick({ search: '?less=force&statement=zq3proceed', content: closing, level: 'supported', habits: [], finished: [], rng: seeded(3) })!;
    expect(r.forced).toMatchObject({ statement: 'zq3proceed', gave: false, history: null, anchor: null });
    expect(r.forced.notCarried).toMatch(/cc-three .*closes every plan/);
    // No draw was made on a history where the "do less" habit is the only one practised (the old shape).
    for (const [input] of vi.mocked(picker.pickNext).mock.calls) {
      expect(input.habits.length === 1 && input.habits[0].habit === 'cc-three').toBe(false);
    }
    // At a level whose plans have no closing habit, it is carried.
    const guided = forcedPick({ search: '?less=force&statement=zq3proceed', content: closing, level: 'guided', habits: [], finished: [], rng: seeded(3) })!;
    expect(guided.forced).toMatchObject({ gave: true, history: 'practice' });
    expect((guided.plan as GeneratePlan).anchor).not.toBe('cc-three');
  });
});

describe('the tries are bounded', () => {
  test.each(['zq1full', 'zq4sign'])('a statement the picker never makes a point of (%s): no practice history is made, and the pick is the ordinary one with the record saying so', (id) => {
    const r = ask(`?less=force&statement=${id}`, { rng: seeded(44) })!;
    expect(r.forced).toEqual({ statement: id, known: true, history: null, seed: null, tries: FORCE_TRIES, gave: false, anchor: null, notCarried: expect.stringMatching(/never made a "do less" point/), passedOver: null, ...givenOf(r.plan) });
    // FORCE_TRIES on the stored history, none on a practice history, and the one ordinary pick.
    expect(picker.pickNext).toHaveBeenCalledTimes(FORCE_TRIES + 1);
    expect(r.plan).toEqual(picker.pickNext({ content, level: 'supported', habits: STORED, finished: FINISHED, rng: seeded(44) }));
    expect(forcedPickOf(r.plan as object)).toEqual(r.forced);
  });

  test('a statement no context can hold: the draws on the practice history stop at FORCE_TRIES, and the record says it was not carried', () => {
    const r = ask('?less=force&statement=zq5never', { rng: seeded(44) })!;
    expect(r.forced).toEqual({ statement: 'zq5never', known: true, history: null, seed: null, tries: 2 * FORCE_TRIES, gave: false, anchor: null, notCarried: expect.stringMatching(/in 100 draws/), passedOver: null, ...givenOf(r.plan) });
    expect(picker.pickNext).toHaveBeenCalledTimes(2 * FORCE_TRIES + 1);
    // Every draw on a practice history was on the companion shape: two habits, the named one repeated.
    const practiceCalls = vi.mocked(picker.pickNext).mock.calls.slice(FORCE_TRIES, 2 * FORCE_TRIES).map(([input]) => input.habits);
    for (const habits of practiceCalls) {
      expect(habits.map((h) => h.state).sort()).toEqual(['practised', 'repeated']);
      expect(habits.find((h) => h.state === 'repeated')?.habit).toBe('ee-five');
    }
  });

  test('an id that is in no card\'s statements forces nothing: no draw, the ordinary pick, and the record says so', () => {
    const r = ask('?less=force&statement=zq9nothing', { rng: seeded(5) })!;
    expect(r.forced).toEqual({ statement: 'zq9nothing', known: false, history: null, seed: null, tries: 0, gave: false, anchor: null, notCarried: null, passedOver: null, ...givenOf(r.plan) });
    expect(picker.pickNext).toHaveBeenCalledTimes(1);
    expect(r.plan).toEqual(picker.pickNext({ content, level: 'supported', habits: STORED, finished: FINISHED, rng: seeded(5) }));
    // A statement named with no switch asks nothing at all.
    expect(ask('?statement=zq9nothing')).toBeNull();
  });

  test('the number of tries is stated and finite', () => {
    expect(Number.isInteger(FORCE_TRIES) && FORCE_TRIES > 0 && FORCE_TRIES <= 1000).toBe(true);
  });
});

describe('no model is called', () => {
  test('the redraw makes no request of any kind, and the module reaches no provider', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const search of ['?less=force', '?less=force&statement=zq2light', '?less=force&statement=zq1full', '?less=force&statement=zq9nothing']) ask(search);
    expect(fetch).not.toHaveBeenCalled();
    const source = readFileSync(join(__dirname, 'force-less.ts'), 'utf8');
    expect(source).not.toMatch(/from\s+['"]@\/provider|fetch\(|XMLHttpRequest|WebSocket|sendBeacon/);
  });
});

describe('the seeded draws are the app\'s own', () => {
  test('the same sequence as the generator the picker\'s tests use, for each seed', () => {
    for (const s of [1, 2, 3, 99, 4294967295]) {
      const mine = seededDraws(s);
      const theirs = seeded(s);
      expect(Array.from({ length: 50 }, () => mine())).toEqual(Array.from({ length: 50 }, () => theirs()));
    }
  });
});

test('the marker is in code that runs, so a bundler cannot drop it while keeping the rest: each pick says what it did, in the console, under the marker', () => {
  expect(FORCE_LESS_MARKER.length).toBeGreaterThan(12);
  const info = vi.spyOn(console, 'info').mockImplementation(() => {});
  try {
    const r = ask('?less=force&statement=zq1light')!;
    expect(info).toHaveBeenCalledTimes(1);
    expect(info.mock.calls[0][0]).toBe(`${FORCE_LESS_MARKER} the address asked for a "do less" point: ${JSON.stringify(r.forced)}`);
    // Nothing asked, nothing said.
    info.mockClear();
    ask('?other=1');
    expect(info).not.toHaveBeenCalled();
  } finally {
    info.mockRestore();
  }
});
