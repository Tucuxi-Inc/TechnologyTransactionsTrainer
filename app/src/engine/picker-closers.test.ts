// The two closing habits on the real bundled content (PRD 7.3, the lead's ruling of 2026-11-26): a chain of four or more closes
// with the order's closing habit, a chain of six or more holds the other side immediately before it, and neither counts toward
// the chain's one universal habit. The body (every target but those two) keeps the limit.
import { loadContent } from '@/content/load';
import { wholeSetRaw } from '@/content/whole-set';
import type { Content } from '@/content/load';
import { POINT_CAPS } from '@/content/schema';
import type { Level } from '@/content/schema';
import type { Evidence, HabitRecord } from '@/engine/progress';
import { seeded } from '@/engine/fixtures/stub-cards';
import { pickLookAlike, pickNext } from '@/engine/picker';
import type { Plan } from '@/engine/picker';

const raw = wholeSetRaw();
const whole = loadContent(raw);
const FINISHED = (raw.scenarios as { id: string }[]).map((s) => s.id);
const LEVELS = Object.keys(POINT_CAPS) as Level[];
const SEEDS = 60;

const ev = (over: Partial<Evidence>): Evidence => ({
  sessionId: 's1', scenarioId: 'x', at: 1, outcome: 'unaided', help: [], quote: '', ...over,
});

/** A seeded history over the content: nothing, met, practised once or repeated, per habit. */
function history(content: Content, rng: () => number, density: number): HabitRecord[] {
  const out: HabitRecord[] = [];
  for (const c of content.teachable()) {
    const r = rng();
    if (r > density) continue;
    const s = r / density;
    const state = s < 0.4 ? 'met' : s < 0.8 ? 'practised' : 'repeated';
    const n = state === 'repeated' ? 2 : 1;
    out.push({
      habit: c.id,
      state,
      evidence: Array.from({ length: n }, (_, i) =>
        ev({ sessionId: `h${Math.floor(rng() * 12)}`, scenarioId: `g${i}`, at: Math.floor(rng() * 100), outcome: state === 'met' ? 'shown' : 'unaided' }),
      ),
    });
  }
  return out;
}

/** Generated plans at a level over seeds and histories (none, sparse, dense), from pickNext and pickLookAlike. */
function plans(level: Level): Plan[] {
  const out: Plan[] = [];
  for (let s = 0; s < SEEDS; s++) {
    for (const density of [0, 0.3, 0.8]) {
      const habits = density === 0 ? [] : history(whole, seeded(7000 + s), density);
      for (const pick of [pickNext, pickLookAlike]) {
        const p = pick({ content: whole, level, habits, finished: FINISHED, rng: seeded(1000 + s) });
        if (p !== null && p.source === 'generate') out.push(p);
      }
    }
  }
  return out;
}

const byLevel = new Map(LEVELS.map((level) => [level, plans(level)]));
const { closesWith, otherSide } = whole.order();

test('the bundled order names both closing habits, both universal, and some level is large enough for each', () => {
  expect(closesWith).not.toBeNull();
  expect(otherSide).not.toBeNull();
  expect(whole.habit(closesWith!).layer).toBe('universal');
  expect(whole.habit(otherSide!).layer).toBe('universal');
  expect(LEVELS.some((l) => POINT_CAPS[l] >= 4)).toBe(true);
  expect(LEVELS.some((l) => POINT_CAPS[l] >= 6)).toBe(true);
});

describe.each(LEVELS)('at %s', (level) => {
  const size = POINT_CAPS[level];
  const ps = byLevel.get(level)!;

  test('the plans are generated and full', () => {
    expect(ps.length).toBeGreaterThanOrEqual(SEEDS);
    for (const p of ps) expect(p.targets).toHaveLength(size);
  });

  test.runIf(size >= 4)('a chain of four or more ends with the closing habit', () => {
    for (const p of ps) expect(p.targets[p.targets.length - 1].habit, JSON.stringify(p.targets)).toBe(closesWith);
  });

  test.runIf(size >= 6)('a chain of six or more holds the other side immediately before the closing habit', () => {
    for (const p of ps) {
      const n = p.targets.length;
      expect(p.targets[n - 2].habit, JSON.stringify(p.targets)).toBe(otherSide);
      expect(p.targets[n - 1].habit).toBe(closesWith);
    }
  });

  test('the body, every target but the closing habits that hold a slot at this size, holds at most one universal habit', () => {
    // A closing habit holds a slot only where the size gives one: the check at four or more, the other side at six or more.
    const slotted = new Set([size >= 4 ? closesWith : null, size >= 6 ? otherSide : null]);
    let sawUniversalBody = false;
    for (const p of ps) {
      const body = p.targets.filter((t) => !slotted.has(t.habit));
      const universal = body.filter((t) => whole.habit(t.habit).layer === 'universal').length;
      expect(universal, JSON.stringify(p.targets)).toBeLessThanOrEqual(1);
      if (universal === 1) sawUniversalBody = true;
    }
    // The limit is exercised: some body does hold its one universal habit.
    expect(sawUniversalBody).toBe(true);
  });
});
