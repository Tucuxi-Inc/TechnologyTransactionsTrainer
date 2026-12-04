// A test helper: the inputs of the plans recorded in contrast-before-flip.json, made by the picker as it stood before a look-alike
// could turn one fact of the earlier situation (Task 9, Review Focus 2): the frozen test content (with its depth index), holding an
// earlier written scenario with no context, on which the habit was practiced once. Imported by tests only.
import type { Content } from '@/content/load';
import type { Level, Scenario } from '@/content/schema';
import type { HabitRecord } from '@/engine/progress';
import { testContent } from '@/test-content';

export const EARLIER_ID = 'g-earlier';

/**
 * A recorded plan and a plan made now, each read apart from where its "do less" point is shown (Task 63: that place is drawn, last of the
 * picker's draws, after these plans were recorded): the "do less" targets first, the others in their order, and no `lessPlace`. A plan with
 * no "do less" target, or no plan, is as it is. Lenses go by place and are not moved: a caller reads them apart.
 */
export function unplaced<P>(p: P): P {
  const plan = p as { targets?: { depth?: unknown }[]; lessPlace?: unknown } | null;
  if (plan === null || typeof plan !== 'object' || !Array.isArray(plan.targets)) return p;
  const { lessPlace: _place, ...rest } = plan;
  const targets = [...plan.targets.filter((t) => t.depth !== undefined), ...plan.targets.filter((t) => t.depth === undefined)];
  return { ...rest, targets } as P;
}

/** The rng calls a plan made now makes beyond the recorded ones: the place of its "do less" point (Task 63), where it has one. */
export const placeCalls = (p: unknown): number =>
  ((p as { targets?: { depth?: unknown }[] } | null)?.targets ?? []).some((t) => t.depth !== undefined) ? 1 : 0;

/** The earlier scenario: a written copy of a frozen seed, with no context. */
export function earlierWithoutContext(content: Content = testContent()): Scenario {
  const seed = structuredClone(content.scenario('friday-signature'));
  return { ...seed, id: EARLIER_ID, source: 'generated', reviewed: false, generator_model: 'scripted' };
}

export interface ContrastCase {
  name: string;
  fn: 'next' | 'lookAlike';
  level: Level;
  /** The habit practiced once on the earlier scenario: the anchor. */
  habit: string;
  finished: string[];
  seed: number;
}

/** The content the cases are picked from: the frozen test content holding the earlier scenario. */
export function contrastContent(): Content {
  const content = testContent();
  return content.withScenarios([earlierWithoutContext(content)]);
}

/** The learner's map: the anchor practiced once in full on the earlier scenario, every other habit met. */
export function contrastHistory(content: Content, habit: string): HabitRecord[] {
  return content.teachable().map((c, i) => c.id === habit
    ? { habit: c.id, state: 'practised', evidence: [{ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, outcome: 'unaided', help: [], quote: '' }] }
    : { habit: c.id, state: 'met', evidence: [{ sessionId: `s-${i}`, scenarioId: 'uptime-promise', at: i, outcome: 'shown', help: ['nudge', 'smaller'], quote: '' }] });
}

const LEVELS: Level[] = ['guided', 'supported', 'independent'];
const HABITS = ['why-now', 'offer-a-yes-if', 'who-else-is-affected'];

/** Every recorded case, in a fixed order. */
export function contrastCases(): ContrastCase[] {
  const out: ContrastCase[] = [];
  for (let s = 0; s < 18; s++) {
    const level = LEVELS[s % 3];
    const habit = HABITS[Math.floor(s / 3) % HABITS.length];
    const finished = s % 2 === 0 ? [EARLIER_ID] : ['friday-signature', EARLIER_ID];
    out.push({ name: `next ${s}`, fn: 'next', level, habit, finished, seed: 900 + s });
    out.push({ name: `look-alike ${s}`, fn: 'lookAlike', level, habit, finished, seed: 1100 + s });
  }
  return out;
}
