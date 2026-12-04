// A point that is not a "do less" point is written from the same prompt at every level, byte for byte, as before Task 53. The prompts pinned
// here were produced by the code before it (the tree at its parent commit, run in a scratch folder), at the supported and independent levels,
// as `point-before-depth.json` pins the guided level: a point in full of a plan with no "do less" point, and a point in full of a plan that has one.
// A prompt does not depend on the level. The `less-plan` prompts of the old record held the named-fact line at the supported and independent
// levels (Task 51); Task 54 took that line out and gave each point of such a plan the boundary line (before the "do less" point) or the call's
// line (after it) at every level (the level does not enter a point's prompt, so the three levels hash to the same bytes: they are one check
// made three times, not three checks): `point-less-plan-lines.json` held the point part as Task 54 left it, and is kept as it was. Task 60 took the
// boundary line out: its `|0` entries still hold that removed line and are read by no test. A point before the "do less" point is told nothing of it
// (Task 60's first line, `point-less-plan-lines-task-60.json`, was tried and ruled out; that file is read by no test either): the live point part
// before it is `point-less-plan-point-0-told-nothing.json`'s, and point 2's is still `point-less-plan-lines.json`'s.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import { pointPrompt } from '@/engine/generate';
import type { Situation } from '@/engine/generate';
import type { GeneratePlan } from '@/engine/picker';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import pin from '@/engine/fixtures/point-before-depth.json';
import levels from '@/engine/fixtures/point-before-less-question.json';
import lines from '@/engine/fixtures/point-less-plan-lines.json';
import toldNothing from '@/engine/fixtures/point-less-plan-point-0-told-nothing.json';
import fixturePoints from '@/engine/fixtures/generated-points.guided.json';

const content = testContent();
const base = situationPin.plans.guided as GeneratePlan;
const situation = pin.situation as unknown as Situation;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const orchard = { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false } as const;
const earlierFor = (i: number) => (fixturePoints as { question: string }[]).slice(0, i).map((p) => p.question);
const prompts = pin.prompts as Record<string, { system: string; user: string }>;
const fixed = (levels as { prompts: Record<string, { user: string }> }).prompts;
const LEVELS = ['guided', 'supported', 'independent'] as const;
const promptOf = (plan: GeneratePlan, i: number) => pointPrompt({ plan, content, situation, index: i, earlier: earlierFor(i) });
const lessPlanAt = (level: (typeof LEVELS)[number]): GeneratePlan =>
  ({ ...base, level, context: CONTEXT, targets: base.targets.map((t, i) => (i === 1 ? { ...t, depth: orchard } : { ...t })) }) as GeneratePlan;

describe('a point that is not a "do less" point is what it was, at every level', () => {
  test('each point in full of a plan with no "do less" point is the guided pin, at all three levels', () => {
    for (const level of LEVELS) {
      for (let i = 0; i < base.targets.length; i++) {
        const got = promptOf({ ...base, level }, i);
        expect(got, `${level} point ${i}`).toEqual(prompts[`guided|${i}`]);
      }
    }
  });

  test('each point in full of a plan that has a "do less" point is what it was but for the call\'s line after that point (Task 54); a point before it is told nothing (Task 60)', () => {
    const HEAD = '\nPOINT\n';
    const section = (user: string) => user.slice(user.lastIndexOf(HEAD) + HEAD.length);
    const before = (user: string) => user.slice(0, user.lastIndexOf(HEAD) + HEAD.length);
    for (const level of LEVELS) {
      for (const i of [0, 2]) {
        const got = promptOf(lessPlanAt(level), i);
        expect(got.system, `${level} point ${i}`).toBe(prompts[`guided|${i}`].system);
        // Everything before the point's own part is as it was, at each level; the point's part is the new fixture's.
        const was = level === 'guided' ? prompts[`guided|${i}`].user : fixed[`${level}|less-plan|${i}`].user;
        expect(before(got.user), `${level} point ${i}`).toBe(before(was));
        // LIVE fixtures: point 0 (before the "do less" point) is told nothing, `point-less-plan-point-0-told-nothing.json`; point 2 (after it) is still
        // Task 54's `point-less-plan-lines.json`. NOT read for point 0 by any test: that file's own `|0` entries (Task 54's boundary line) and
        // `point-less-plan-lines-task-60.json` (Task 60's first line, ruled out); both are kept as they were.
        const wanted = i === 0 ? toldNothing.points[`${level}|0` as keyof typeof toldNothing.points] : lines.points[`${level}|${i}` as keyof typeof lines.points];
        expect(section(got.user), `${level} point ${i}`).toBe(wanted);
        expect(got.user, `${level} point ${i}`).not.toContain('Another point of this session');
        // The old record, kept: its point part held the named-fact line at the other levels, and that line is in no prompt now.
        expect(got.user, `${level} point ${i}`).not.toContain('turns on what the');
      }
    }
  });
});
