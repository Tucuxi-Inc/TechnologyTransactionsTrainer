// Task 62 (R-BJ). The situation writer is told what a fact marked as not mattering means, in one line given by the design session, the same
// words on every plan (an ordinary one, a "do less" one, one that names the deciding fact). The prompt never held a sentence that defined the
// "no" mark, so nothing was replaced; the line is a rule of the situation's rules (the role has no room for it). Test content and made-up words only.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import type { PointDepth } from '@/content/schema';
import { CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { generateScenario, NOT_MATTERING, pointPrompt, situationPrompt } from '@/engine/generate';
import type { Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import type { GeneratePlan, Target } from '@/engine/picker';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import pin from '@/engine/fixtures/situation-before-context.json';
import pointPin from '@/engine/fixtures/point-before-depth.json';

const content = testContent();
const ID = 'g-157';
const base = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
type Depth = NonNullable<Target['depth']>;
const concede: Depth = { level: 'concede' as PointDepth['level'], statement: 'zq42orchard', tags: [], call: 'expert', detail: 'expert', placed: false };
const lessPlan: GeneratePlan = { ...base, level: 'guided', context: CONTEXT, targets: base.targets.map((t, i) => (i === 1 ? { ...t, depth: concede } : { ...t })) };
const decidingPlan: GeneratePlan = { ...base, level: 'independent', context: CONTEXT, flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' } };

/** The line given by the design session, character for character (written here by hand, not taken from the code under test). */
const LINE = 'A fact that supports or explains what counsel should do here is never marked as not mattering.';
const count = (text: string, part: string) => text.split(part).length - 1;

describe('the situation writer is told what "not mattering" means (R-BJ)', () => {
  test('the code holds the line as given', () => {
    expect(NOT_MATTERING).toBe(LINE);
  });

  test.each([['an ordinary plan', base], ['a "do less" plan', lessPlan], ['a plan that names the deciding fact', decidingPlan]] as const)('%s: the line is in the prompt exactly once, as a rule of the situation', (_n, p) => {
    const { system, user } = situationPrompt(p, content, ID);
    expect(count(user, `\n- ${LINE}\n`)).toBe(1);
    expect(count(`${system}\n\n${user}`, LINE)).toBe(1);
    // The role says none of it: it has no room.
    expect(system).not.toContain(LINE);
  });

  test('it is the same text, in the same place, on an ordinary plan and on a "do less" plan', () => {
    expect(base.targets.some((t) => t.depth)).toBe(false);
    expect(lessPlan.targets.some((t) => t.depth)).toBe(true);
    const ruleOf = (user: string) => user.slice(user.indexOf('\n- One fact per question word'), user.indexOf('\n- The right approach depends'));
    expect(ruleOf(situationPrompt(lessPlan, content, ID).user)).toBe(ruleOf(situationPrompt(base, content, ID).user));
    expect(ruleOf(situationPrompt(base, content, ID).user)).toContain(`\n- ${LINE}`);
  });

  test('only the situation prompt carries it: no point prompt, and no prompt of a whole generation but the situation writer\'s, does', async () => {
    const reply = Object.values(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' }))[0] as SituationReply;
    const written = Object.values(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' }))[0] as WrittenPoint[];
    const situation = pointPin.situation as unknown as Situation;
    for (const p of [base, lessPlan]) {
      for (let i = 0; i < p.targets.length; i++) {
        const { system, user } = pointPrompt({ plan: p, content, situation, index: i, earlier: [] });
        expect(`${system}\n${user}`, `point ${i}`).not.toContain(LINE);
      }
      const provider = new ScriptedProvider([{ purpose: 'generate_scenario', reply }, ...written.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r }))]);
      // Whether the scripted replies are kept does not matter here: every call made, a re-ask or a shortening included, is read.
      await generateScenario(provider, p, content, ID);
      const calls = provider.calls.filter((c) => c.purpose !== 'generate_scenario');
      expect(calls.length).toBeGreaterThan(0);
      for (const c of calls) expect(`${c.system}\n${c.user}`, c.purpose).not.toContain(LINE);
      expect(provider.calls.filter((c) => c.purpose === 'generate_scenario').every((c) => c.user.includes(LINE))).toBe(true);
    }
  });

  test('every prompt is within its room', () => {
    for (const p of [base, lessPlan, decidingPlan]) {
      const { system, user } = situationPrompt(p, content, ID);
      expect(system.split('\n\n')[0].length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
      expect(user.slice('SCENARIO\n'.length).length).toBeLessThanOrEqual(roomOf('scenario', ['point']));
    }
  });
});
