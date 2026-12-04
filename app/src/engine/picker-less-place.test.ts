// Task 63 (ruling R-BL): the "do less" point's place is drawn uniformly among all the session's places, the first included, by one rng call
// made last of the plan's draws; the other points keep their order relative to each other; a flipped look-alike's first point keeps its place.
// Made-up stub cards with a depth index on every card; no model is called.
import { describe, expect, test } from 'vitest';
import type { DepthIndex, DepthProseByHabit } from '@/content/depth';
import { loadContent } from '@/content/load';
import type { Level } from '@/content/schema';
import { seeded, stubCards, stubRaw } from '@/engine/fixtures/stub-cards';
import { lessPlaced, orderChain, pickNext } from '@/engine/picker';
import type { GeneratePlan, Target } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';

/** A content of `n` stub cards, each with one "lightly" statement and no tags (so any context holds it); `order`: the lead's closing habits. */
function lessContent(n: number, order?: { closes_with?: string | null; other_side?: string | null }) {
  const raw = stubRaw(stubCards(n, 7), order);
  const index: Record<string, unknown> = {};
  const prose: Record<string, unknown> = {};
  for (const h of loadContent(raw).teachable()) {
    index[h.id] = [{ id: `d-${h.id}`, level: 'lightly', tags: [], call: 'expert', detail: 'expert', placed: false }];
    prose[h.id] = { [`d-${h.id}`]: { when: 'a made-up circumstance', does: 'does a made-up lesser thing' } };
  }
  return loadContent(raw, { depth: index as DepthIndex, depthProse: prose as DepthProseByHabit });
}
type Made = ReturnType<typeof lessContent>;
const history = (content: Made): HabitRecord[] => content.teachable().map((c, i) => ({ habit: c.id, state: 'practised', evidence: [{ sessionId: `s${i}`, scenarioId: `g${i}`, at: i, outcome: 'unaided', help: [], quote: '' }] })) as HabitRecord[];

/** The plan for a seed, with every value the rng gave, in order; `last`: a value put in place of the last one drawn. */
function planOf(content: Made, level: Level, seed: number, last?: number): { plan: GeneratePlan | null; values: number[] } {
  const r = seeded(seed);
  const values: number[] = [];
  const first = pickNext({ content, level, habits: history(content), finished: [], rng: () => { const v = r(); values.push(v); return v; } }, false);
  if (last === undefined || first?.source !== 'generate') return { plan: first?.source === 'generate' ? first : null, values };
  let i = 0;
  const again = pickNext({ content, level, habits: history(content), finished: [], rng: () => (i < values.length - 1 ? values[i++] : (i++, last)) }, false);
  return { plan: again?.source === 'generate' ? again : null, values };
}
const lessAt = (p: GeneratePlan) => p.targets.findIndex((t) => t.depth !== undefined);
const t = (habit: string, depth = false): Target => ({ habit, criterion: 'c1', reason: 'r', ...(depth ? { depth: { level: 'lightly', statement: `d-${habit}`, tags: [], call: 'expert', detail: 'expert', placed: false } } : {}) });

describe('lessPlaced: the one draw, by itself', () => {
  test('every place is reached, the first and the last included; the others keep their order; the place recorded is where the point is', () => {
    const targets = [t('a'), t('b', true), t('c'), t('d')];
    const seen = new Set<number>();
    for (let k = 0; k < 400; k++) {
      const draw = k / 400;
      const { targets: out, place } = lessPlaced(targets, draw, false);
      expect(out.filter((x) => x.depth === undefined).map((x) => x.habit)).toEqual(['a', 'c', 'd']);
      expect(out).toHaveLength(4);
      expect(place).toEqual({ at: out.findIndex((x) => x.depth !== undefined), draw, among: 4 });
      expect(place!.at).toBe(Math.floor(draw * 4));
      seen.add(place!.at);
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
    // At the ends of the range.
    expect(lessPlaced(targets, 0, false).place!.at).toBe(0);
    expect(lessPlaced(targets, 0.9999999, false).place!.at).toBe(3);
  });

  test('a flipped look-alike: its first point keeps its place; a "do less" point elsewhere is drawn among the places after it; on the first point itself the value is set aside', () => {
    const elsewhere = [t('anchor'), t('b'), t('c', true), t('d')];
    const seen = new Set<number>();
    for (let k = 0; k < 300; k++) {
      const { targets: out, place } = lessPlaced(elsewhere, k / 300, true);
      expect(out[0].habit).toBe('anchor');
      expect(out.filter((x) => x.depth === undefined).map((x) => x.habit)).toEqual(['anchor', 'b', 'd']);
      expect(place!.among).toBe(3);
      seen.add(place!.at);
    }
    expect([...seen].sort()).toEqual([1, 2, 3]);
    const onFirst = [t('anchor', true), t('b'), t('c')];
    for (const draw of [0, 0.5, 0.99]) expect(lessPlaced(onFirst, draw, true)).toEqual({ targets: onFirst, place: { at: 0, draw, among: 0 } });
  });

  test('a plan with no "do less" point is as it was, with no place', () => {
    const plain = [t('a'), t('b'), t('c')];
    expect(lessPlaced(plain, 0.4, false)).toEqual({ targets: plain, place: null });
  });
});

describe('through the picker (Task 63)', () => {
  const content = lessContent(40);
  const LEVELS: Level[] = ['guided', 'supported', 'independent'];

  test('the place is drawn over all places, first included, at three, four and six points: the last rng value, recorded on the plan', () => {
    const byN = new Map<number, Map<number, number>>();
    for (const level of LEVELS) {
      for (let s = 0; s < 300; s++) {
        const { plan, values } = planOf(content, level, s);
        if (plan === null || lessAt(plan) < 0) continue;
        const n = plan.targets.length;
        // The one call, last of all: the value that set the place is the last the rng gave, and the place is that value's share of the places.
        expect(plan.lessPlace, `${level} ${s}`).toEqual({ at: lessAt(plan), draw: values.at(-1), among: n });
        expect(lessAt(plan)).toBe(Math.floor(values.at(-1)! * n));
        const places = byN.get(n) ?? new Map<number, number>();
        places.set(lessAt(plan), (places.get(lessAt(plan)) ?? 0) + 1);
        byN.set(n, places);
      }
    }
    expect([...byN.keys()].sort()).toEqual([3, 4, 6]);
    for (const [n, places] of byN) expect([...places.keys()].sort(), `${n} points`).toEqual(Array.from({ length: n }, (_, i) => i));
  });

  test('the draw moves the "do less" point alone: with another value in its place, the other points keep their order and the rest of the plan is the same', () => {
    let compared = 0;
    for (const level of LEVELS) {
      for (let s = 0; s < 60; s++) {
        const { plan } = planOf(content, level, s);
        if (plan === null || lessAt(plan) < 0) continue;
        const others = (p: GeneratePlan) => p.targets.filter((x) => x.depth === undefined);
        for (const last of [0, 0.5, 0.9999]) {
          const moved = planOf(content, level, s, last).plan!;
          expect(lessAt(moved)).toBe(Math.floor(last * plan.targets.length));
          expect(others(moved)).toEqual(others(plan));
          const rest = (p: GeneratePlan) => ({ ...p, targets: undefined, lenses: undefined, lessPlace: undefined });
          expect(rest(moved)).toEqual(rest(plan));
          compared++;
        }
        // The others are in the chain's own order, as orderChain gives it.
        expect(orderChain(others(plan), content)).toEqual(others(plan));
      }
    }
    expect(compared).toBeGreaterThan(30);
  });

  test('the draw stands against a closing place: a "do less" point is shown after the closing habit in some plans, and the closing habit is then not last', () => {
    const ids = loadContent(stubRaw(stubCards(40, 7))).teachable().map((c) => c.id);
    const closing = lessContent(40, { closes_with: ids[5] });
    let afterClosing = 0;
    for (let s = 0; s < 300; s++) {
      const { plan } = planOf(closing, 'independent', s);
      if (plan === null || lessAt(plan) < 0) continue;
      const close = plan.targets.findIndex((x) => x.habit === ids[5]);
      if (close >= 0 && lessAt(plan) > close) afterClosing++;
    }
    expect(afterClosing).toBeGreaterThan(0);
  });

  test('a plan with no "do less" point makes no place draw and records none', () => {
    const none = loadContent(stubRaw(stubCards(40, 7)));
    for (let s = 0; s < 20; s++) {
      const r = seeded(s);
      const plan = pickNext({ content: none, level: 'supported', habits: [], finished: [], rng: r }, false);
      expect(plan?.source === 'generate' && plan.lessPlace).toBeFalsy();
    }
  });
});
