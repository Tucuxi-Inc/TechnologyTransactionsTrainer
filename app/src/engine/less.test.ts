import { describe, expect, test } from 'vitest';
import { ORCHESTRATION } from '@/config/thresholds';
import type { CallFrom, DepthEntry, DepthIndex, DepthLevel, Instead, PointKind, Tag } from '@/content/depth';
import { loadContent } from '@/content/load';
import type { Content } from '@/content/load';
import { POINT_CAPS } from '@/content/schema';
import type { Level } from '@/content/schema';
import { habitCard, seeded, stubRaw } from '@/engine/fixtures/stub-cards';
import { CONTEXT_POLES } from '@/content/context-poles';
import type { Context } from '@/content/context-poles';
import { contradictsFull, holds } from '@/engine/context';
import { chooseLess, flipOf, fullPracticed, LESS_KINDS, lessDue, metLess, metStatements } from '@/engine/less';
import type { Candidate, Met } from '@/engine/less';
import { kindOf, usable } from '@/content/depth';
import { pickLookAlike, pickNext } from '@/engine/picker';
import type { GeneratePlan, PickInput, Plan } from '@/engine/picker';
import type { Evidence, HabitRecord } from '@/engine/progress';
import { LENSES } from '@/engine/variety';
import { testContent } from '@/test-content';

// Made-up cards and made-up depth statements: none is a card or a statement of the real set.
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
};
const contentWith = (depth: DepthIndex): Content => loadContent(stubRaw(CARDS), { depth });
const content = contentWith(DEPTH);

const ev = (over: Partial<Evidence> = {}): Evidence => ({ sessionId: 's', scenarioId: 'g-old', at: 1, outcome: 'unaided', help: [], quote: '', ...over });
/** A point on the habit practiced in full, once. */
const inFull = (habit: string, at = 1): HabitRecord => ({ habit, state: 'practised', evidence: [ev({ sessionId: `s-${habit}`, scenarioId: `g-${habit}`, at })] });
/** A point on the habit where less was the call, closed: the learner has met one. */
const lessMet = (habit: string, at = 2): HabitRecord => ({ habit, state: 'practised', evidence: [ev({ sessionId: `l-${habit}`, scenarioId: `gl-${habit}`, at, depth: 'concede', call: true })] });
const input = (over: Partial<PickInput> = {}): PickInput => ({ content, level: 'supported', habits: [], finished: [], rng: seeded(1), ...over });
const lessTargets = (p: Plan | null) => (p?.targets ?? []).filter((t) => t.depth !== undefined);
const LEVELS: Level[] = ['guided', 'supported', 'independent'];

describe('who is eligible', () => {
  test('a habit is eligible only after a practiced point on it in full', () => {
    expect(fullPracticed(undefined)).toBe(false);
    expect(fullPracticed({ habit: 'aa-one', state: 'met', evidence: [ev({ outcome: 'shown', help: ['nudge', 'smaller'] })] })).toBe(false);
    expect(fullPracticed({ habit: 'aa-one', state: 'met', evidence: [ev({ outcome: 'with_help', help: ['nudge', 'smaller'] })] })).toBe(false);
    expect(fullPracticed({ habit: 'aa-one', state: 'met', evidence: [ev({ outcome: null })] })).toBe(false);
    expect(fullPracticed(inFull('aa-one'))).toBe(true);
    expect(fullPracticed({ habit: 'aa-one', state: 'practised', evidence: [ev({ outcome: 'with_help', help: ['nudge'] })] })).toBe(true);
    // In the picker: forced, the only "do less" point is on the one habit practiced in full; with none, there is none.
    const met = (habit: string): HabitRecord => ({ habit, state: 'met', evidence: [ev({ sessionId: `m-${habit}`, outcome: 'shown', help: ['nudge', 'smaller'] })] });
    let seen = 0;
    for (let s = 0; s < 60; s++) {
      const habits = [met('aa-one'), met('bb-two'), met('cc-three'), inFull('dd-four')];
      const p = pickNext(input({ habits, finished: ['a', 'b'], rng: seeded(s) }));
      const less = lessTargets(p);
      expect(less.map((t) => t.habit).filter((h) => h !== 'dd-four')).toEqual([]);
      seen += less.length;
      expect(lessTargets(pickNext(input({ habits: habits.slice(0, 3), finished: ['a', 'b'], rng: seeded(s) })))).toEqual([]);
    }
    expect(seen).toBeGreaterThan(30);
  });

  test('evidence from a "do less" point does not make it eligible', () => {
    const r: HabitRecord = { habit: 'aa-one', state: 'practised', evidence: [ev({ depth: 'lightly', call: true }), ev({ depth: 'concede', sessionId: 's2', scenarioId: 'g2' })] };
    expect(fullPracticed(r)).toBe(false);
    expect(fullPracticed({ ...r, evidence: [...r.evidence, ev({ sessionId: 's3', scenarioId: 'g3' })] })).toBe(true);
    for (let s = 0; s < 40; s++) expect(lessTargets(pickNext(input({ habits: [r], finished: ['a', 'b'], rng: seeded(s) })))).toEqual([]);
  });
});

describe('when a "do less" point is due', () => {
  test('the look-alike is forced until one has been met, and not after', () => {
    // An rng above every level's rate: only the forcing can make the point due.
    const high = () => 0.99;
    for (const level of LEVELS) {
      const before = pickLookAlike(input({ level, habits: [inFull('aa-one')], rng: high })) as GeneratePlan;
      expect(before.anchor).toBe('aa-one');
      expect(lessTargets(before).map((t) => t.habit)).toEqual(['aa-one']);
      const after = pickLookAlike(input({ level, habits: [inFull('aa-one'), lessMet('hh-eight')], rng: high })) as GeneratePlan;
      expect(after.anchor).toBe('aa-one');
      expect(lessTargets(after)).toEqual([]);
      // The plain next session with the same rng is not forced either.
      expect(lessTargets(pickNext(input({ level, habits: [inFull('aa-one')], rng: high })))).toEqual([]);
    }
    expect(metLess([inFull('aa-one')])).toBe(false);
    expect(metLess([inFull('aa-one'), lessMet('hh-eight')])).toBe(true);
  });

  test('a learner who was shown the reveal on such a point has met one', () => {
    // Evidence is written when a session finishes, when every point of it has closed: a "do less" point counts once it closed,
    // however it ended: credited, shown the reveal, or moved past after the mentor could not assess (no outcome).
    for (const outcome of ['unaided', 'with_help', 'shown', null] as const) {
      const closed: HabitRecord = { habit: 'hh-eight', state: 'met', evidence: [ev({ outcome, help: outcome === 'shown' ? ['nudge', 'smaller'] : [], depth: 'concede' })] };
      expect(metLess([inFull('aa-one'), closed]), String(outcome)).toBe(true);
      // So the third session is the level's rate, and the look-alike is not forced: never one every session.
      const high = () => 0.99;
      expect(lessTargets(pickNext(input({ habits: [inFull('aa-one'), closed], finished: ['a', 'b'], rng: high }))), String(outcome)).toEqual([]);
      expect(lessTargets(pickLookAlike(input({ habits: [inFull('aa-one'), closed], rng: high }))), String(outcome)).toEqual([]);
    }
    // Evidence of a point done in full, whatever its outcome, is not such a point.
    for (const outcome of ['unaided', 'shown', null] as const) expect(metLess([{ habit: 'aa-one', state: 'met', evidence: [ev({ outcome })] }])).toBe(false);
  });

  test('from the third session a learner who has not met one gets one', () => {
    const high = () => 0.99;
    const habits = [inFull('aa-one')];
    expect(ORCHESTRATION.firstContrastFrom).toBe(3);
    expect(lessTargets(pickNext(input({ habits, finished: [], rng: high })))).toEqual([]);
    expect(lessTargets(pickNext(input({ habits, finished: ['a'], rng: high })))).toEqual([]);
    expect(lessTargets(pickNext(input({ habits, finished: ['a', 'b'], rng: high }))).map((t) => t.habit)).toEqual(['aa-one']);
    expect(lessTargets(pickNext(input({ habits, finished: ['a', 'b', 'c'], rng: high }))).map((t) => t.habit)).toEqual(['aa-one']);
    // Once one has been met, the third session is the level's rate again.
    expect(lessTargets(pickNext(input({ habits: [...habits, lessMet('hh-eight')], finished: ['a', 'b'], rng: high })))).toEqual([]);
    for (const [finished, force, met, want] of [[2, false, false, true], [1, false, false, false], [0, true, true, true], [5, false, true, false]] as const) {
      const calls = { n: 0 };
      const got = lessDue({ level: 'guided', habits: met ? [lessMet('hh-eight')] : [], finished: Array(finished).fill('x'), force, rng: () => (calls.n++, 0.99) });
      expect([got, calls.n]).toEqual([want, 1]);
    }
  });

  test.each(LEVELS)('over two thousand plans at %s the share with a "do less" point is within three points of the rate', (level) => {
    // A learner who has met one, with four habits practiced in full that have usable statements.
    const habits = [inFull('aa-one', 1), inFull('bb-two', 2), inFull('cc-three', 3), inFull('dd-four', 4), lessMet('hh-eight', 5)];
    let withLess = 0;
    for (let s = 0; s < 2000; s++) if (lessTargets(pickNext(input({ level, habits, finished: ['a', 'b', 'c'], rng: seeded(10_000 + s) }))).length > 0) withLess++;
    expect(Math.abs(withLess / 2000 - ORCHESTRATION.lessRate[level])).toBeLessThan(0.03);
  });

  test('no plan has two', () => {
    // Every habit eligible and the point always due: the anchor and every companion could each carry one.
    const habits = [inFull('aa-one', 1), inFull('bb-two', 2), inFull('cc-three', 3), inFull('dd-four', 4)];
    const counts = new Map<number, number>();
    for (let s = 0; s < 300; s++) {
      for (const p of [
        pickNext(input({ level: LEVELS[s % 3], habits, finished: ['a', 'b'], rng: seeded(s) })),
        pickLookAlike(input({ level: LEVELS[s % 3], habits, rng: seeded(s) })),
      ]) {
        const n = lessTargets(p).length;
        counts.set(n, (counts.get(n) ?? 0) + 1);
      }
    }
    expect([...counts.keys()].sort()).toEqual([1]);
    expect(ORCHESTRATION.lessPerSession).toBe(1);
  });
});

describe('which statement', () => {
  const sweep = Array.from({ length: 50 }, (_, i) => i / 50);
  /** The statements the draw takes on one habit's statements, as the picker gives them to it (`usable`), nothing met. */
  const chosen = (entries: readonly DepthEntry[]) => new Set(sweep.map((r) => chooseLess(usable(entries).map((e) => ({ habit: 'h', entry: e })), new Map(), r)?.entry.id ?? null));

  test('the expert\'s statement is taken before a model\'s, and a model\'s concede never', () => {
    // His statement beside a model's of the same kind: only his is ever taken. (A model's "lightly" beside his concede is of
    // another kind, and is in the draw for its kind: Task 29.)
    expect(chosen([...DEPTH['bb-two'], entry('zq2his', 'lightly', 'expert')])).toEqual(new Set(['zq2sign', 'zq2his']));
    expect(chosen(DEPTH['bb-two'])).toEqual(new Set(['zq2sign', 'zq2light']));
    expect(chosen(DEPTH['aa-one'])).toEqual(new Set(['zq1light']));
    // A model's concede is never taken, even with nothing of his: the model's "lightly" is.
    expect(chosen(DEPTH['dd-four'])).toEqual(new Set(['zq4light']));
    expect(chosen([DEPTH['dd-four'][1]])).toEqual(new Set([null]));
    // Two of his: both are drawn.
    expect(chosen([...DEPTH['bb-two'], entry('zq2more', 'lightly', 'confirmed')])).toEqual(new Set(['zq2sign', 'zq2more']));
    // In the picker: forced on dd-four alone, the point is always the model's "lightly", never its concede.
    for (let s = 0; s < 40; s++) {
      const p = pickNext(input({ habits: [inFull('dd-four')], finished: ['a', 'b'], rng: seeded(s) }));
      expect(lessTargets(p).map((t) => [t.habit, t.depth!.statement, t.depth!.level])).toEqual([['dd-four', 'zq4light', 'lightly']]);
    }
  });

  test('a confirmed model\'s concede is taken', () => {
    // The same fixture, the concede confirmed by the expert: it is now his, usable, and in the draw for its kind (the model's
    // "lightly" is the only one of its own kind, and is in the draw for that one).
    const confirmed: DepthIndex = { ...DEPTH, 'dd-four': [DEPTH['dd-four'][0], { ...DEPTH['dd-four'][1], call: 'confirmed', detail: 'confirmed' }] };
    expect(chosen(confirmed['dd-four'])).toEqual(new Set(['zq4sign', 'zq4light']));
    const c = contentWith(confirmed);
    const got = new Set<string>();
    for (let s = 0; s < 40; s++) {
      const p = pickNext(input({ content: c, habits: [inFull('dd-four')], finished: ['a', 'b'], rng: seeded(s) }));
      const [less] = lessTargets(p);
      got.add(JSON.stringify([less.habit, less.depth!.statement, less.depth!.level, less.depth!.call]));
    }
    expect(got).toEqual(new Set([JSON.stringify(['dd-four', 'zq4sign', 'concede', 'confirmed']), JSON.stringify(['dd-four', 'zq4light', 'lightly', 'model'])]));
  });

  test('a point on a statement of his whose move is to proceed is of the kind "go ahead"', () => {
    for (let s = 0; s < 20; s++) {
      const p = pickNext(input({ habits: [inFull('cc-three')], finished: ['a', 'b'], rng: seeded(s) }));
      expect(lessTargets(p).map((t) => [t.habit, t.depth!.statement, t.depth!.level])).toEqual([['cc-three', 'zq3proceed', 'go_ahead']]);
    }
  });

  test('with nobody eligible the plan has none', () => {
    // Forced (the third session, none met) and nobody practiced in full with a usable statement: no point, and nothing else
    // changes: the plan is the one the same rng gives when it is not forced.
    const habits = [inFull('ee-five'), inFull('ff-six'), { habit: 'aa-one', state: 'met' as const, evidence: [ev({ sessionId: 'm', outcome: 'shown', help: ['nudge' as const, 'smaller' as const] })] }];
    for (let s = 0; s < 60; s++) {
      const level = LEVELS[s % 3];
      const forced = pickNext(input({ level, habits, finished: ['a', 'b'], rng: seeded(s) }));
      expect(lessTargets(forced)).toEqual([]);
      expect(forced).toEqual(pickNext(input({ level, habits, finished: [], rng: seeded(s) })));
      const look = pickLookAlike(input({ level, habits, rng: seeded(s) }));
      expect(lessTargets(look)).toEqual([]);
    }
  });
});

describe('the look-alike turns one fact of the earlier situation', () => {
  const EARLIER: Context = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'one_off', watching: 'in_line' };

  test('a statement that differs from the earlier context in one fact is a flip, one that differs in two is not', () => {
    const one = entry('zq9one', 'lightly', 'expert', [tag('leverage', 'ours_weak'), tag('stakes', 'low')]);
    const two = entry('zq9two', 'none', 'expert', [tag('time', 'short'), tag('resources', 'scarce')], 'sign');
    const none = entry('zq9none', 'lightly', 'expert', [tag('stakes', 'low')]);
    const untagged = entry('zq9bare', 'lightly', 'expert');
    expect(flipOf([one], EARLIER, 'full')).toEqual({ entry: one, flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' } });
    // Two facts would change: not one situation with one fact turned.
    expect(flipOf([two], EARLIER, 'full')).toBeNull();
    // None would change (already true of the earlier situation), or the statement turns on no fact: no flip either.
    expect(flipOf([none], EARLIER, 'full')).toBeNull();
    expect(flipOf([untagged], EARLIER, 'full')).toBeNull();
    expect(flipOf([two, none, untagged, one], EARLIER, 'full')?.entry).toBe(one);
    // A dimension of three values turns from one value to another, here to the one the statement names.
    const outlier = entry('zq9watch', 'lightly', 'expert', [tag('watching', 'outlier')]);
    expect(flipOf([outlier], EARLIER, 'full')?.flip).toEqual({ dimension: 'watching', from: 'in_line', to: 'outlier' });
    // Only a statement a point may be made of: a model's concede never; his before a model's when both are a flip.
    const modelConcede = entry('zq9mc', 'none', 'model', [tag('leverage', 'ours_weak')], 'sign');
    expect(flipOf([modelConcede], EARLIER, 'full')).toBeNull();
    const modelLight = entry('zq9ml', 'lightly', 'model', [tag('time', 'short')]);
    expect(flipOf([modelLight, outlier], EARLIER, 'full')?.entry).toBe(outlier);
    expect(flipOf([modelLight], EARLIER, 'full')?.entry).toBe(modelLight);
    // Every flip found differs from the earlier context in exactly one dimension, to the statement's pole, and the statement holds there.
    for (const e of [one, outlier, modelLight]) {
      const f = flipOf([e], EARLIER, 'full')!;
      const after = { ...EARLIER, [f.flip.dimension]: f.flip.to } as Context;
      expect(Object.keys(EARLIER).filter((d) => after[d as keyof Context] !== EARLIER[d as keyof Context])).toEqual([f.flip.dimension]);
      expect(holds(e.tags, after)).toBe(true);
      expect(holds(e.tags, EARLIER)).toBe(false);
    }
  });

  test('of two flips, both the expert\'s, the first in the index is taken', () => {
    const first = entry('zq9a', 'lightly', 'expert', [tag('time', 'short')]);
    const second = entry('zq9b', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign');
    expect(flipOf([first, second], EARLIER, 'full')).toEqual({ entry: first, flip: { dimension: 'time', from: 'ample', to: 'short' } });
    expect(flipOf([second, first], EARLIER, 'full')).toEqual({ entry: second, flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' } });
    // A confirmed one is his as well: the index's order still decides.
    const confirmed = { ...entry('zq9c', 'lightly', 'confirmed', [tag('stakes', 'high')]) };
    expect(flipOf([confirmed, first], EARLIER, 'full')?.entry).toBe(confirmed);
  });

  test('a flip that would make an outranking statement true is not taken', () => {
    // A model's "lightly" on a short time; the flip would make time short.
    const light = entry('zq9ml', 'lightly', 'model', [tag('time', 'short')]);
    // His "in full" on a short time outranks it (his over a model's) and would be true after the flip: not taken.
    const full = entry('zq9full', 'full', 'expert', [tag('time', 'short')]);
    expect(flipOf([light], EARLIER, 'full')).not.toBeNull();
    expect(flipOf([full, light], EARLIER, 'full')).toBeNull();
    // An outranking statement that would not be true after the flip turns nothing away.
    const elsewhere = entry('zq9else', 'full', 'expert', [tag('time', 'short'), tag('resources', 'scarce')]);
    expect(flipOf([elsewhere, light], EARLIER, 'full')?.entry).toBe(light);
    // One that is true of the earlier situation and stays true after it is turned away too: what counts is the situation after.
    const already = entry('zq9already', 'full', 'expert', [tag('leverage', 'even')]);
    expect(flipOf([already, light], EARLIER, 'full')).toBeNull();
    // Among his own, more tags outrank fewer: his "in full" on two facts that would both hold turns away his "lightly" on one.
    const hisLight = entry('zq9hl', 'lightly', 'expert', [tag('time', 'short')]);
    expect(flipOf([entry('zq9f2', 'full', 'expert', [tag('time', 'short'), tag('stakes', 'low')]), hisLight], EARLIER, 'full')).toBeNull();
    expect(flipOf([entry('zq9f1', 'full', 'expert', [tag('stakes', 'low')]), hisLight], EARLIER, 'full')?.entry).toBe(hisLight);
    // As the context's own rule reads it: a statement of the same level does not outrank the one chosen.
    // (His "lightly" on two facts already true of the earlier situation is no flip itself, and stays true after.)
    expect(flipOf([entry('zq9l2', 'lightly', 'expert', [tag('leverage', 'even'), tag('stakes', 'low')]), hisLight], EARLIER, 'full')?.entry).toBe(hisLight);
    // The next statement is tried when one is turned away.
    expect(flipOf([full, light, hisLight], EARLIER, 'full')?.entry).toBe(hisLight);
    expect(flipOf([full, light, entry('zq9w', 'lightly', 'model', [tag('watching', 'outlier')])], EARLIER, 'full')?.entry?.id).toBe('zq9w');
  });

  test('after a point done less, the flip turns its fact back and the habit is done in full', () => {
    const conceded = entry('zq9sign', 'none', 'expert', [tag('leverage', 'ours_weak'), tag('time', 'short')], 'sign');
    const earlier: Context = { ...EARLIER, leverage: 'ours_weak', time: 'short' };
    // Its first tag is turned back, as the changed fact of that earlier session was (leverage to even), and no statement is chosen.
    expect(flipOf([conceded], earlier, { statement: 'zq9sign' })).toEqual({ entry: null, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' } });
    const short = entry('zq9short', 'lightly', 'expert', [tag('time', 'short')]);
    expect(flipOf([short, conceded], earlier, { statement: 'zq9short' })).toEqual({ entry: null, flip: { dimension: 'time', from: 'short', to: 'ample' } });
    const watched = entry('zq9out', 'lightly', 'expert', [tag('watching', 'outlier')]);
    expect(flipOf([watched], { ...EARLIER, watching: 'outlier' }, { statement: 'zq9out' })?.flip).toEqual({ dimension: 'watching', from: 'outlier', to: 'in_line' });
    // A statement with no tag turns on no fact; one the index no longer holds, or one the earlier situation did not make true, gives none.
    expect(flipOf([entry('zq9bare', 'lightly', 'expert')], earlier, { statement: 'zq9bare' })).toBeNull();
    expect(flipOf([conceded], earlier, { statement: 'zq9gone' })).toBeNull();
    expect(flipOf([conceded], EARLIER, { statement: 'zq9sign' })).toBeNull();
  });

  test('after a point done less, a flip whose turned context makes another "do less" statement true is not taken', () => {
    const conceded = entry('zq9sign', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign');
    const earlier: Context = { ...EARLIER, leverage: 'ours_weak', time: 'short' };
    // Turning leverage to even leaves a "lightly" of his on a short time true: the habit would be pressed in full against it.
    for (const call of ['expert', 'confirmed'] as const) {
      const other = entry('zq9short', 'lightly', call, [tag('time', 'short')]);
      expect(flipOf([conceded, other], earlier, { statement: 'zq9sign' }), call).toBeNull();
    }
    // As with a statement of his that is not done at all (a go ahead on a short time).
    expect(flipOf([conceded, entry('zq9go', 'none', 'expert', [tag('time', 'short')], 'proceed')], earlier, { statement: 'zq9sign' })).toBeNull();
    // A model's statement does not count (next test), nor one in full, nor one the turned context leaves untrue.
    expect(flipOf([conceded, entry('zq9mc', 'none', 'model', [tag('time', 'short')], 'sign')], earlier, { statement: 'zq9sign' })?.flip.dimension).toBe('leverage');
    expect(flipOf([conceded, entry('zq9full', 'full', 'expert', [tag('time', 'short')])], earlier, { statement: 'zq9sign' })?.flip.dimension).toBe('leverage');
    expect(flipOf([conceded, entry('zq9amp', 'lightly', 'expert', [tag('time', 'ample')])], earlier, { statement: 'zq9sign' })?.flip.dimension).toBe('leverage');
  });

  test('the next tag is tried, and taken when its turned context is clear', () => {
    const conceded = entry('zq9sign', 'none', 'expert', [tag('leverage', 'ours_weak'), tag('stakes', 'low')], 'sign');
    // Turning leverage (to even) would make this one true; turning stakes (to high) leaves leverage weak, and it untrue.
    const onEven = entry('zq9even', 'lightly', 'expert', [tag('leverage', 'even')]);
    const earlier: Context = { ...EARLIER, leverage: 'ours_weak', stakes: 'low' };
    expect(flipOf([conceded], earlier, { statement: 'zq9sign' })?.flip).toEqual({ dimension: 'leverage', from: 'ours_weak', to: 'even' });
    expect(flipOf([conceded, onEven], earlier, { statement: 'zq9sign' })).toEqual({ entry: null, flip: { dimension: 'stakes', from: 'low', to: 'high' } });
    // Both clash: none.
    const onHigh = entry('zq9high', 'lightly', 'confirmed', [tag('stakes', 'high')]);
    expect(flipOf([conceded, onEven, onHigh], earlier, { statement: 'zq9sign' })).toBeNull();
  });

  test('a model\'s "do less" statement true in the turned context does not stop the flip, as it does not count against a first context', () => {
    const conceded = entry('zq9sign', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign');
    const earlier: Context = { ...EARLIER, leverage: 'ours_weak', time: 'short' };
    const after: Context = { ...earlier, leverage: 'even' };
    for (const model of [entry('zq9ml', 'lightly', 'model', [tag('time', 'short')]), entry('zq9mc', 'none', 'model', [tag('time', 'short')], 'sign')]) {
      // The first context's own rule: a habit pressed in full here has no breach from it.
      expect(contradictsFull([conceded, model], after), model.id).toBe(false);
      expect(flipOf([conceded, model], earlier, { statement: 'zq9sign' }), model.id).toEqual({ entry: null, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' } });
    }
    // His, and the rule says so, and the flip is not taken.
    const his = entry('zq9hl', 'lightly', 'expert', [tag('time', 'short')]);
    expect(contradictsFull([conceded, his], after)).toBe(true);
    expect(flipOf([conceded, his], earlier, { statement: 'zq9sign' })).toBeNull();
  });
});

describe('the look-alike after a point done less turns the fact to the circumstance a statement of the habit names', () => {
  const EARLIER: Context = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'ample', leverage: 'ours_weak', resources: 'ample', relationship: 'one_off', watching: 'in_line' };
  const conceded = entry('zq8sign', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign');
  const was = { statement: 'zq8sign' };
  const flipTo = (to: string) => ({ entry: null, flip: { dimension: 'leverage', from: 'ours_weak', to } });

  test('weak leverage turns to strong where an in-full statement of his names the stronger hand, and to even where none does', () => {
    expect(flipOf([conceded], EARLIER, was)).toEqual(flipTo('even'));
    for (const call of ['expert', 'confirmed'] as const) {
      expect(flipOf([conceded, entry('zq8full', 'full', call, [tag('leverage', 'ours_strong')])], EARLIER, was), call).toEqual(flipTo('ours_strong'));
    }
    // Not where the statement's other tag does not hold in the earlier situation, nor one that is not in full.
    expect(flipOf([conceded, entry('zq8far', 'full', 'expert', [tag('leverage', 'ours_strong'), tag('stakes', 'high')])], EARLIER, was)).toEqual(flipTo('even'));
    expect(flipOf([conceded, entry('zq8lt', 'lightly', 'expert', [tag('leverage', 'ours_strong')])], EARLIER, was)).toEqual(flipTo('even'));
    // The same for who is watching: from in line, to the pole a statement in full names, else to the outlier.
    const watched = entry('zq8out', 'lightly', 'expert', [tag('watching', 'in_line')]);
    expect(flipOf([watched], EARLIER, { statement: 'zq8out' })?.flip).toEqual({ dimension: 'watching', from: 'in_line', to: 'outlier' });
    expect(flipOf([watched, entry('zq8un', 'full', 'expert', [tag('watching', 'unwatched')])], EARLIER, { statement: 'zq8out' })?.flip).toEqual({ dimension: 'watching', from: 'in_line', to: 'unwatched' });
  });

  test('a model\'s in-full statement is used only when none of his names a pole', () => {
    const modelStrong = entry('zq8m', 'full', 'model', [tag('leverage', 'ours_strong')]);
    expect(flipOf([conceded, modelStrong], EARLIER, was)).toEqual(flipTo('ours_strong'));
    // His names another pole: his is used, whatever the order.
    const hisEven = entry('zq8h', 'full', 'expert', [tag('leverage', 'even')]);
    expect(flipOf([conceded, modelStrong, hisEven], EARLIER, was)).toEqual(flipTo('even'));
    expect(flipOf([conceded, hisEven, modelStrong], EARLIER, was)).toEqual(flipTo('even'));
    // His, but turned away by its other tag: the model's is used.
    const hisFar = entry('zq8f', 'full', 'expert', [tag('leverage', 'even'), tag('time', 'short')]);
    expect(flipOf([conceded, hisFar, modelStrong], EARLIER, was)).toEqual(flipTo('ours_strong'));
  });

  test('the pole a statement names is tried first, and the pole turned gives it when that one would contradict a habit pressed in full', () => {
    const named = entry('zq8s', 'full', 'expert', [tag('leverage', 'ours_strong')]);
    // His statement doing less is true once leverage is strong, not once it is even: the named pole is turned away, the middle is taken.
    const clash = entry('zq8c', 'lightly', 'expert', [tag('leverage', 'ours_strong')]);
    const after = { ...EARLIER, leverage: 'ours_strong' } as Context;
    expect(contradictsFull([conceded, named, clash], after)).toBe(true);
    expect(flipOf([conceded, named, clash], EARLIER, was)).toEqual(flipTo('even'));
    // Both poles clash: the next tag is tried, then none.
    const clashEven = entry('zq8e', 'lightly', 'expert', [tag('leverage', 'even')]);
    expect(flipOf([conceded, named, clash, clashEven], EARLIER, was)).toBeNull();
  });

  test('a two-pole fact turns as before: the other pole, in every two-pole dimension, with in-full statements of every kind about', () => {
    const twoPole = (Object.keys(CONTEXT_POLES) as (keyof typeof CONTEXT_POLES)[]).filter((d) => CONTEXT_POLES[d].length === 2);
    expect(twoPole.length).toBe(6);
    for (const d of twoPole) {
      for (const pole of CONTEXT_POLES[d] as readonly string[]) {
        const other = (CONTEXT_POLES[d] as readonly string[]).find((p) => p !== pole)!;
        const base = { ...EARLIER, [d]: pole } as Context;
        const statement = entry('zq8two', 'lightly', 'expert', [tag(d, pole)]);
        const noise = [entry('zq8n1', 'full', 'expert', [tag(d, other)]), entry('zq8n2', 'full', 'model', [tag(d, other)]), entry('zq8n3', 'full', 'expert', [tag(d, pole)])];
        // No statement in full turns a two-pole fact anywhere but the other pole, so the same flip as with none.
        for (const entries of [[statement], [statement, ...noise], [...noise, statement]]) {
          expect(flipOf(entries, base, { statement: 'zq8two' }), `${d} ${pole}`).toEqual({ entry: null, flip: { dimension: d, from: pole, to: other } });
        }
      }
    }
  });
});

describe('the companions of a flipped look-alike', () => {
  // aa-one practiced once in full on an earlier written scenario whose context has a short time nowhere: its "lightly" of his on a
  // short time is the flip (time turned to short), every fact fixed. In that context cc-three's go ahead of his (time short) is
  // true: pressed in full there, the context contradicts it. bb-two and dd-four have only a model's statement true there.
  const BASE: Context = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'ample', leverage: 'even', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' };
  const FIXED: Context = { ...BASE, time: 'short' };
  const seed = testContent().scenario('friday-signature');
  /** The stub content with `depth`, holding the earlier written scenario (in `context`, recording its industry and deal type; none: as before contexts) with its point on aa-one. */
  const heldOn = (depth: DepthIndex, context: Context | undefined) =>
    contentWith(depth).withScenarios([{ ...structuredClone(seed), id: 'g-old', source: 'generated', reviewed: false, ...(context ? { context, industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain' } : {}), points: [{ ...structuredClone(seed.points[0]), habit: 'aa-one', target: 'c1' }] }]);
  const once: HabitRecord[] = [{ habit: 'aa-one', state: 'practised', evidence: [ev({ sessionId: 's-old', scenarioId: 'g-old', at: 1 })] }];
  // The third session of a learner who has not met a "do less" point: one is due (the forced first contrast), so the flip is taken.
  const plan = (content: Content, s: number, rng: () => number = seeded(s)) => pickNext(input({ content, level: LEVELS[s % 3], habits: once, finished: ['a', 'b'], rng })) as GeneratePlan;
  const companions = (p: GeneratePlan) => p.targets.filter((t) => t.habit !== p.anchor).map((t) => t.habit);
  const SEEDS = 150;

  test('in a flipped plan a companion with a statement of his true in the fixed context is passed over when another candidate is clear', () => {
    const content = heldOn(DEPTH, BASE);
    expect(contradictsFull(DEPTH['cc-three'], FIXED)).toBe(true);
    for (let s = 0; s < SEEDS; s++) {
      const p = plan(content, s);
      expect(p.flip).toEqual({ dimension: 'time', from: 'ample', to: 'short' });
      expect(p.context).toEqual(FIXED);
      expect(companions(p), String(s)).not.toContain('cc-three');
    }
    // Without the flip (the earlier scenario held with no context), cc-three is drawn as often as before.
    const plain = heldOn(DEPTH, undefined);
    expect(Array.from({ length: SEEDS }, (_, s) => companions(plan(plain, s))).filter((c) => c.includes('cc-three')).length).toBeGreaterThan(SEEDS / 3);
  });

  test('when no candidate is clear the plan still has its companions', () => {
    const all: DepthIndex = { 'aa-one': DEPTH['aa-one'], ...Object.fromEntries(IDS.slice(1).map((id) => [id, [entry(`zq${id}`, 'lightly', 'expert', [tag('time', 'short')])]])) };
    const content = heldOn(all, BASE);
    for (let s = 0; s < 60; s++) {
      const p = plan(content, s);
      expect(p.flip).toBeDefined();
      // Every companion is in breach: tolerated, as the solver tolerates its fewest, and the plan is as full as the level allows.
      expect(p.targets.length, String(s)).toBe(POINT_CAPS[p.level]);
      for (const h of companions(p)) expect(contradictsFull(all[h], p.context!)).toBe(true);
    }
  });

  test("a model's statement true there does not pass a companion over", () => {
    // dd-four's only statement true in the fixed context is a model's (stakes low): drawn. Made his, it is passed over.
    expect(holds(DEPTH['dd-four'][0].tags, FIXED)).toBe(true);
    const drawn = (depth: DepthIndex) => Array.from({ length: SEEDS }, (_, s) => companions(plan(heldOn(depth, BASE), s))).filter((c) => c.includes('dd-four')).length;
    expect(drawn(DEPTH)).toBeGreaterThan(SEEDS / 3);
    const his: DepthIndex = { ...DEPTH, 'dd-four': [{ ...DEPTH['dd-four'][0], call: 'expert', detail: 'expert' }, DEPTH['dd-four'][1]] };
    expect(drawn(his)).toBe(0);
    // bb-two, with a model's "lightly" true there and his concede not: drawn.
    expect(Array.from({ length: SEEDS }, (_, s) => companions(plan(heldOn(DEPTH, BASE), s))).filter((c) => c.includes('bb-two')).length).toBeGreaterThan(0);
  });

  test('the number of rng calls of a flipped plan is what the head comment says, with and without a narrowing', () => {
    const all: DepthIndex = { 'aa-one': DEPTH['aa-one'], ...Object.fromEntries(IDS.slice(1).map((id) => [id, [entry(`zq${id}`, 'lightly', 'expert', [tag('time', 'short')])]])) };
    const { 'cc-three': _breach, ...clear } = DEPTH;
    // Narrowed (cc-three passed over), not narrowed (nobody in breach), and the fallback (everybody in breach).
    for (const depth of [DEPTH, clear, all]) {
      for (let s = 0; s < 30; s++) {
        const r = seeded(s);
        let calls = 0;
        const p = plan(heldOn(depth, BASE), s, () => (calls++, r()));
        expect(p.flip).toBeDefined();
        // The tie shuffle; no topic (none in this content); the three; one per companion (the anchor holds the "do less" point, so
        // every companion is drawn); no kind (practiced once); industry and deal type; the lens shuffle; the context; the "do less"
        // point's place, last (Task 63; the point is the look-alike's first and keeps its place: the value is set aside).
        expect(p.topics).toEqual([]);
        expect(calls).toBe(1 + 3 + (p.targets.length - 1) + 2 + (LENSES.length - 1) + 1 + 1);
      }
    }
  });

  test('a plan without a flip draws the companions it drew before', () => {
    // The earlier situation already holds aa-one's statements (a short time): no flip, and the plan, its companions and its rng
    // calls are those made when the earlier scenario has no context. (The recorded fixtures, which pass untouched, say the same.)
    const already: Context = { ...BASE, time: 'short' };
    expect(flipOf(DEPTH['aa-one'], already, 'full')).toBeNull();
    let withBreach = 0;
    for (let s = 0; s < SEEDS; s++) {
      const runs = [heldOn(DEPTH, already), heldOn(DEPTH, undefined)].map((c) => {
        const r = seeded(s);
        let calls = 0;
        return { p: plan(c, s, () => (calls++, r())), calls: () => calls };
      });
      expect(runs[0].p.flip).toBeUndefined();
      expect(runs[0].p).toEqual(runs[1].p);
      expect(runs[0].calls()).toBe(runs[1].calls());
      if (companions(runs[0].p).some((h) => contradictsFull(DEPTH[h] ?? [], runs[0].p.context!))) withBreach++;
    }
    // Not narrowed: a companion the solver's context breaches is still drawn in some.
    expect(withBreach).toBeGreaterThan(0);
  });
});

// The statement first (Task 29): among every eligible statement, a kind the learner has not met first, his before a model's, and
// the habit follows the statement. Made-up statements only.
describe('the statement is chosen first, among those the learner has not met', () => {
  const cand = (habit: string, e: DepthEntry): Candidate => ({ habit, entry: e });
  const L1 = cand('aa-one', entry('zq7l1', 'lightly', 'expert', [tag('time', 'short')]));
  const L2 = cand('bb-two', entry('zq7l2', 'lightly', 'confirmed', [tag('stakes', 'low')]));
  const LM = cand('bb-two', entry('zq7lm', 'lightly', 'model', [tag('resources', 'scarce')]));
  const C1 = cand('cc-three', entry('zq7c1', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign'));
  const G1 = cand('cc-three', entry('zq7g1', 'none', 'expert', [tag('time', 'short')], 'proceed'));
  const D1 = cand('dd-four', entry('zq7d1', 'none', 'expert', [tag('relationship', 'one_off')], 'defer'));
  const met = (...ids: [string, number][]): Met => new Map(ids.map(([id, at]) => [id, { at, kind: 'lightly' as const }]));
  /** Every statement chosen over an even grid of draws. */
  const GRID = Array.from({ length: 1200 }, (_, i) => (i + 0.5) / 1200);
  const drawn = (pool: Candidate[], m: Met) => GRID.map((r) => chooseLess(pool, m, r)?.entry.id ?? null);

  test('a kind whose statements the learner has all met is not drawn while another kind has one unmet', () => {
    const pool = [L1, L2, C1, G1];
    // Both "lightly" met: only the concede and the go ahead, each half the grid.
    const got = drawn(pool, met(['zq7l1', 1], ['zq7l2', 2]));
    expect(new Set(got)).toEqual(new Set(['zq7c1', 'zq7g1']));
    // The concede met as well: only the go ahead, though the met "lightly" are many.
    expect(new Set(drawn(pool, met(['zq7l1', 1], ['zq7l2', 2], ['zq7c1', 3])))).toEqual(new Set(['zq7g1']));
    // Nothing met: every kind is in the draw, and each kind takes a third of the grid however many statements it has.
    const none = drawn(pool, new Map());
    const byKind = new Map<string, number>();
    for (const id of none) {
      const k = kindOf(pool.find((c) => c.entry.id === id)!.entry)!;
      byKind.set(k, (byKind.get(k) ?? 0) + 1);
    }
    expect(Object.fromEntries(byKind)).toEqual({ lightly: 400, concede: 400, go_ahead: 400 });
  });

  test('his unmet statement before a model\'s unmet one within a kind', () => {
    // His "lightly" unmet beside a model's: the model's is never drawn.
    expect(new Set(drawn([L1, LM, C1], new Map()))).toEqual(new Set(['zq7l1', 'zq7c1']));
    // His met: the model's unmet one keeps the kind in the draw, for its share.
    const got = drawn([L1, LM, C1], met(['zq7l1', 1]));
    expect(new Set(got)).toEqual(new Set(['zq7lm', 'zq7c1']));
    expect(got.filter((id) => id === 'zq7lm').length).toBe(600);
    // Confirmed is his too.
    expect(new Set(drawn([LM, L2], new Map()))).toEqual(new Set(['zq7l2']));
  });

  test('when all are met the least recently met is drawn, by statement', () => {
    const pool = [L1, L2, C1, G1, D1];
    // Four "lightly"-free statements and two "lightly": the oldest meeting wins, whatever its kind, and whatever the draw.
    const m = met(['zq7l1', 9], ['zq7l2', 2], ['zq7c1', 5], ['zq7g1', 4], ['zq7d1', 7]);
    expect(new Set(drawn(pool, m))).toEqual(new Set(['zq7l2']));
    // When last: the latest meeting of a statement is the one that counts (metStatements keeps the latest).
    expect(new Set(drawn(pool, new Map([...m, ['zq7l2', { at: 8, kind: 'lightly' as const }]])))).toEqual(new Set(['zq7g1']));
    // Ties: the index order of the candidates (habit, then statement).
    expect(new Set(drawn(pool, met(['zq7l1', 3], ['zq7l2', 3], ['zq7c1', 3], ['zq7g1', 3], ['zq7d1', 3])))).toEqual(new Set(['zq7l1']));
    expect(chooseLess([], new Map(), 0.5)).toBeNull();
  });

  test('one value draws the kind evenly, then the statement evenly within it', () => {
    // Kinds with one, two and five unmet statements of his: each kind a third of the grid, each statement its kind's share,
    // to within one draw.
    const pool = [
      cand('aa-one', entry('zq7a', 'lightly', 'expert')),
      ...['b', 'c'].map((x) => cand('bb-two', entry(`zq7${x}`, 'none', 'expert', [], 'sign'))),
      ...['d', 'e', 'f', 'g', 'h'].map((x) => cand('cc-three', entry(`zq7${x}`, 'none', 'expert', [], 'proceed'))),
    ];
    const N = 3000;
    const counts = new Map<string, number>();
    for (let i = 0; i < N; i++) {
      const id = chooseLess(pool, new Map(), (i + 0.5) / N)!.entry.id;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    const share = { zq7a: 1000, zq7b: 500, zq7c: 500, zq7d: 200, zq7e: 200, zq7f: 200, zq7g: 200, zq7h: 200 };
    for (const [id, want] of Object.entries(share)) expect(Math.abs((counts.get(id) ?? 0) - want), id).toBeLessThanOrEqual(1);
    // The extremes of the draw stay in range.
    expect(chooseLess(pool, new Map(), 0)!.entry.id).toBe('zq7a');
    expect(chooseLess(pool, new Map(), 1 - Number.EPSILON)!.entry.id).toBe('zq7h');
    // The kinds are taken in the one order the app knows.
    expect(LESS_KINDS).toEqual(['lightly', 'concede', 'go_ahead', 'defer', 'hold', 'escalate']);
  });

  test('evidence stored without an id counts as not met', () => {
    // A point that did less, stored before the id was written: its kind, no id.
    const before: HabitRecord = { habit: 'cc-three', state: 'practised', evidence: [ev({ depth: 'concede', call: true })] };
    expect(metStatements([before]).size).toBe(0);
    // So the concede is still in the draw.
    expect(new Set(drawn([C1, G1], metStatements([before])))).toEqual(new Set(['zq7c1', 'zq7g1']));
    // With the id: met, at the latest evidence that has it.
    const after: HabitRecord = { habit: 'cc-three', state: 'practised', evidence: [ev({ depth: 'concede', statement: 'zq7c1', at: 4 }), ev({ sessionId: 's2', depth: 'concede', statement: 'zq7c1', at: 9 })] };
    expect([...metStatements([before, after])]).toEqual([['zq7c1', { at: 9, kind: 'concede', n: 2 }]]);
    expect(new Set(drawn([C1, G1], metStatements([after])))).toEqual(new Set(['zq7g1']));
  });

  test('the turned fact takes a candidate of a kind not yet met before a "lightly" already met', () => {
    const EARLIER: Context = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'one_off', watching: 'in_line' };
    const light = entry('zq7fl', 'lightly', 'expert', [tag('time', 'short')]);
    const sign = entry('zq7fs', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign');
    const modelSign = entry('zq7fm', 'lightly', 'model', [tag('watching', 'outlier')]);
    // Nothing met: as before, the first of his in the index.
    expect(flipOf([light, sign], EARLIER, 'full')?.entry).toBe(light);
    expect(flipOf([light, sign], EARLIER, 'full', new Map())?.entry).toBe(light);
    // Its "lightly" met (here, or another "lightly" elsewhere): the concede, whose kind the learner has not met, is taken.
    expect(flipOf([light, sign], EARLIER, 'full', met(['zq7fl', 1]))?.entry).toBe(sign);
    expect(flipOf([light, sign], EARLIER, 'full', met(['zq7other', 1]))?.entry).toBe(sign);
    // A kind met, but this statement not: before one met.
    const light2 = entry('zq7fl2', 'lightly', 'expert', [tag('stakes', 'high')]);
    expect(flipOf([light, light2], EARLIER, 'full', met(['zq7fl', 1]))?.entry).toBe(light2);
    // Within a tier, his before a model's.
    expect(flipOf([modelSign, light], EARLIER, 'full', new Map([['zq7fs', { at: 1, kind: 'concede' as const }]]))?.entry).toBe(light);
    // Every candidate met: the least recently met.
    expect(flipOf([light, sign], EARLIER, 'full', new Map([['zq7fl', { at: 5, kind: 'lightly' as const }], ['zq7fs', { at: 2, kind: 'concede' as const }]]))?.entry).toBe(sign);
    expect(flipOf([light, sign], EARLIER, 'full', new Map([['zq7fl', { at: 1, kind: 'lightly' as const }], ['zq7fs', { at: 2, kind: 'concede' as const }]]))?.entry).toBe(light);
  });

  describe('among the statements not yet met, the kind the learner has met fewest times comes first', () => {
    const EARLIER: Context = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'one_off', watching: 'in_line' };
    const light = entry('zq4l', 'lightly', 'expert', [tag('time', 'short')]);
    const sign = entry('zq4s', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign');
    const modelLight = entry('zq4ml', 'lightly', 'model', [tag('watching', 'outlier')]);
    const go = entry('zq4g', 'none', 'expert', [tag('stakes', 'high')], 'proceed');
    /** What was met, by kind: `n` points on that many statements the index here does not hold. */
    const metKinds = (counts: Partial<Record<PointKind, number>>, extra: [string, { at: number; kind: PointKind }][] = []): Met => new Map([
      ...Object.entries(counts).flatMap(([kind, n]) => Array.from({ length: n as number }, (_, i): [string, { at: number; kind: PointKind }] => [`zq4m-${kind}-${i}`, { at: i + 1, kind: kind as PointKind }])),
      ...extra,
    ]);
    const take = (entries: DepthEntry[], m: Met) => flipOf(entries, EARLIER, 'full', m)?.entry?.id;

    test('a learner who has met one concession and five "lightly" is offered a concession before a sixth "lightly" when both are candidates', () => {
      const m = metKinds({ concede: 1, lightly: 5 });
      expect(take([light, sign], m)).toBe('zq4s');
      expect(take([sign, light], m)).toBe('zq4s');
    });

    test('a point met again counts again: the kind\'s count is points, not statements', () => {
      // One "lightly" statement met five times, one concede met once, read from the habit records as the picker reads them.
      const rec = (statement: string, depth: PointKind, n: number): HabitRecord => ({ habit: 'cc-three', state: 'practised', evidence: Array.from({ length: n }, (_, i) => ev({ sessionId: `${statement}${i}`, depth, statement, at: i + 1 })) });
      const m = metStatements([rec('zq4old', 'lightly', 5), rec('zq4oldc', 'concede', 1)]);
      expect(take([light, sign], m)).toBe('zq4s');
      // Two concessions against one "lightly": now "lightly" is the fewer.
      expect(take([sign, light], metStatements([rec('zq4old', 'lightly', 1), rec('zq4oldc', 'concede', 2)]))).toBe('zq4l');
    });

    test('with equal counts the expert\'s comes before a model\'s, then index order', () => {
      const m = metKinds({ concede: 2, lightly: 2, go_ahead: 2 });
      // A model's "lightly" first in the index, his concede after: his is taken.
      expect(take([modelLight, sign], m)).toBe('zq4s');
      // Both his: the index order, either way round.
      expect(take([light, sign, go], m)).toBe('zq4l');
      expect(take([go, sign, light], m)).toBe('zq4g');
      // A kind with fewer meetings still comes before his of a kind with more, whoever's it is.
      expect(take([sign, modelLight], metKinds({ concede: 2, lightly: 1 }))).toBe('zq4ml');
    });

    test('a kind never met still comes first', () => {
      const m = metKinds({ lightly: 5, go_ahead: 1 });
      expect(take([light, go, sign], m)).toBe('zq4s');
      expect(take([light, sign], new Map())).toBe('zq4l');
    });

    test('when every candidate has been met the least recently met is taken, as before', () => {
      // The counts would put the concede first (1 against 5); met, the oldest meeting decides.
      const m = metKinds({ concede: 0, lightly: 4 }, [['zq4l', { at: 3, kind: 'lightly' }], ['zq4s', { at: 7, kind: 'concede' }]]);
      expect(take([light, sign], m)).toBe('zq4l');
      expect(take([sign, light], new Map([...m, ['zq4l', { at: 9, kind: 'lightly' as const }]]))).toBe('zq4s');
    });

    test('the branch after a point done less is what it was', () => {
      const earlier: Context = { ...EARLIER, leverage: 'ours_weak' };
      const conceded = entry('zq4ds', 'none', 'expert', [tag('leverage', 'ours_weak')], 'sign');
      for (const m of [new Map(), metKinds({ concede: 3, lightly: 1 }), metKinds({ lightly: 9 })] as Met[]) {
        expect(flipOf([conceded], earlier, { statement: 'zq4ds' }, m)).toEqual(flipOf([conceded], earlier, { statement: 'zq4ds' }));
        expect(flipOf([conceded], earlier, { statement: 'zq4ds' }, m)).toEqual({ entry: null, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' } });
      }
    });
  });

  test('a due point draws a kind, then a statement of it, and the plan\'s habit is that statement\'s', () => {
    // Four habits practiced in full, aa-one the oldest (the anchor: a practised-once habit is taken in order), none met, the third
    // session: a point is due. In the draw: "lightly" (his zq1light; the models' zq2light and zq4light behind it), a concede
    // (zq2sign, on bb-two) and a go ahead (zq3proceed, on cc-three).
    const habits = [inFull('aa-one', 1), inFull('bb-two', 2), inFull('cc-three', 3), inFull('dd-four', 4)];
    const byKind = new Map<string, number>();
    const N = 600;
    for (let s = 0; s < N; s++) {
      const p = pickNext(input({ level: LEVELS[s % 3], habits, finished: ['a', 'b'], rng: seeded(s) })) as GeneratePlan;
      expect(p.anchor).toBe('aa-one');
      const [less] = lessTargets(p);
      expect(less, String(s)).toBeDefined();
      // The habit is the statement's: the statement is one of that habit's.
      const e = DEPTH[less.habit].find((x) => x.id === less.depth!.statement)!;
      expect(e, `${s} ${less.habit} ${less.depth!.statement}`).toBeDefined();
      expect(less.depth!.level).toBe(kindOf(e));
      // His "lightly" while it is unmet: the models' never.
      if (less.depth!.level === 'lightly') expect(less.depth!.statement).toBe('zq1light');
      byKind.set(less.depth!.level, (byKind.get(less.depth!.level) ?? 0) + 1);
    }
    // Each kind in the draw about a third of the plans.
    expect([...byKind.keys()].sort()).toEqual(['concede', 'go_ahead', 'lightly']);
    for (const [k, n] of byKind) expect(Math.abs(n / N - 1 / 3), k).toBeLessThan(0.06);
  });

  test('after a point done less the turn is the same whatever the learner has met', () => {
    // The branch variantOf calls: the met history never changes it.
    const EARLIER: Context = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'ample', relationship: 'one_off', watching: 'in_line' };
    const conceded = entry('zq7ds', 'none', 'expert', [tag('leverage', 'ours_weak'), tag('time', 'short')], 'sign');
    const short = entry('zq7dl', 'lightly', 'expert', [tag('stakes', 'low')]);
    for (const m of [new Map(), met(['zq7ds', 1]), met(['zq7dl', 1], ['zq7ds', 2])] as Met[]) {
      for (const was of [{ statement: 'zq7ds' }, { statement: 'zq7dl' }]) {
        expect(flipOf([conceded, short], EARLIER, was, m)).toEqual(flipOf([conceded, short], EARLIER, was));
      }
    }
  });
});
