// The angle of a "do less" point, through the picker (Task 53): the plans the picker made before this change (picker-before-less-angle.json, from the code
// before it) are made again from the same seeds. The random-call count is the recorded one and one more (Task 63: the "do less" point's place, drawn last);
// every place that does not hold the "do less" point has the lens it had; the "do less"
// point has the lens it had unless that was "how far", in which case it has the first lens the shuffle left over, and at six points, which leave none,
// the lens its next point drew (so two points share an angle and "how far" is unused in that plan).
import { describe, expect, test } from 'vitest';
import type { DepthIndex, DepthProseByHabit } from '@/content/depth';
import { loadContent } from '@/content/load';
import type { Level } from '@/content/schema';
import { seeded, stubCards, stubRaw } from '@/engine/fixtures/stub-cards';
import before from '@/engine/fixtures/picker-before-less-angle.json';
import none from '@/engine/fixtures/picker-before-no-less.json';
import { createHash } from 'node:crypto';
import { pickNext } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';

/** A content of `n` stub cards, each with one "lightly" statement and no tags (so any context holds it). */
function lessContent(n: number) {
  const raw = stubRaw(stubCards(n, 7));
  const index: Record<string, unknown> = {};
  const prose: Record<string, unknown> = {};
  for (const h of loadContent(raw).teachable()) {
    index[h.id] = [{ id: `d-${h.id}`, level: 'lightly', tags: [], call: 'expert', detail: 'expert', placed: false }];
    prose[h.id] = { [`d-${h.id}`]: { when: 'a made-up circumstance', does: 'does a made-up lesser thing' } };
  }
  return loadContent(raw, { depth: index as DepthIndex, depthProse: prose as DepthProseByHabit });
}

const plans = (before as unknown as { plans: Record<string, [number, number, string]> }).plans;

describe('on content with a depth index, a plan with no "do less" point is what it was, byte for byte', () => {
  test('the plans and the random calls of picker-before-no-less.json are made again from the same seeds', () => {
    const wanted = (none as unknown as { plans: Record<string, [number, string]> }).plans;
    const contents = new Map<number, ReturnType<typeof lessContent>>();
    const bad: string[] = [];
    for (const [key, [calls, digest]] of Object.entries(wanted)) {
      const [cards, level, kind, , seed] = key.split('|');
      const content = contents.get(Number(cards)) ?? lessContent(Number(cards));
      contents.set(Number(cards), content);
      const all = (): HabitRecord[] => content.teachable().map((c, i) => ({ habit: c.id, state: 'practised', evidence: [{ sessionId: `s${i}`, scenarioId: `g${i}`, at: i, outcome: 'unaided', help: [], quote: '' }] })) as HabitRecord[];
      const habits = kind === 'none' ? [] : kind === 'once' ? all().slice(0, 2) : all();
      let made = 0;
      const r = seeded(Number(seed));
      const plan = pickNext({ content, level: level as Level, habits, finished: [], rng: () => (made++, r()) }, false);
      const got = plan === null ? 'none' : createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 16);
      if (made !== calls || got !== digest) bad.push(key);
    }
    expect(bad).toEqual([]);
    expect(Object.keys(wanted).length).toBeGreaterThan(150);
  });
});

describe('through the picker, the "do less" point is never given "how far", and nothing else about the plan moves', () => {
  const contents = new Map<number, ReturnType<typeof lessContent>>();
  const seen = { fromTail: 0, fromNext: 0, same: 0, byN: new Set<number>(), newLenses: new Set<string>() };

  test.each(Object.entries(plans))('%s', (key, [calls, , drawn]) => {
    const [cards, level, seed] = key.split('|');
    const content = contents.get(Number(cards)) ?? lessContent(Number(cards));
    contents.set(Number(cards), content);
    const history = (): HabitRecord[] => content.teachable().map((c, i) => ({ habit: c.id, state: 'practised', evidence: [{ sessionId: `s${i}`, scenarioId: `g${i}`, at: i, outcome: 'unaided', help: [], quote: '' }] })) as HabitRecord[];
    let made = 0;
    const r = seeded(Number(seed));
    const plan = pickNext({ content, level: level as Level, habits: history(), finished: [], rng: () => (made++, r()) }, false);
    if (plan?.source !== 'generate') throw new Error(`${key}: no written plan`);
    const shuffle = drawn.split(' ');
    const n = plan.targets.length;
    // The same plan: the same random calls and one more, last (Task 63: the "do less" point's place, drawn; the fixture's recorded place
    // is no longer where it is shown), and a lens for every point and no more. The lenses go by place, as they did.
    expect(made, `${key}: random calls`).toBe(calls + 1);
    const at = plan.targets.findIndex((t) => t.depth !== undefined);
    expect(plan.lessPlace?.at, `${key}: the "do less" point`).toBe(at);
    expect(plan.lenses, `${key}: one lens per target`).toHaveLength(n);
    const old = shuffle.slice(0, n);
    // Every point that is not "do less" has the lens it had, always.
    plan.lenses.forEach((l, i) => {
      if (i !== at) expect(l, `${key}: point ${i}`).toBe(old[i]);
    });
    // The "do less" point: its lens as it was, unless that was "how far".
    expect(plan.lenses[at], key).not.toBe('depth');
    if (old[at] !== 'depth') {
      expect(plan.lenses[at], key).toBe(old[at]);
      seen.same++;
    } else if (n < 6) {
      // The first lens the shuffle left over: the one a seeded draw of the angles that remain gives.
      expect(plan.lenses[at], key).toBe(shuffle[n]);
      expect(old, `${key}: the lens it took is no other point's`).not.toContain(plan.lenses[at]);
      seen.fromTail++;
      seen.newLenses.add(plan.lenses[at]);
    } else {
      // Six points use all six lenses: it takes the lens its next point drew.
      expect(n).toBe(6);
      expect(plan.lenses[at], key).toBe(old[(at + 1) % 6]);
      seen.fromNext++;
    }
    seen.byN.add(n);
  });

  test('the cases cover each way (the shuffle left a lens; it left none; "how far" was not drawn), at one, three, four and six points, and the substitute varies', () => {
    expect(seen.fromTail).toBeGreaterThan(20);
    // The recorded seeds were chosen when the point sat at its old place; with its place drawn (Task 63) fewer of them put "how far" on it at six
    // points. The six-point rule is pinned directly in generate-less-question.test.ts (lensesWithoutDepthOnLess); here it need only be reached.
    expect(seen.fromNext).toBeGreaterThanOrEqual(1);
    expect(seen.same).toBeGreaterThan(10);
    expect([...seen.byN].sort()).toEqual([1, 3, 4, 6]);
    expect(seen.newLenses.size).toBeGreaterThanOrEqual(4);
  });
});
