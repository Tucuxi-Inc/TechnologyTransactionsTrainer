// What the brief and the colleague's message must not carry, told to the writer by the dimension a statement turns on (Task 29).
// Made-up statements on the test content only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { CONTEXT_POLES } from '@/content/context-poles';
import type { Context, Dimension } from '@/content/context-poles';
import type { Scenario } from '@/content/schema';
import { assembleScenario, colleagueFor, CONTEXT_KEYS, LOOK_ALIKE_KEYS, situationFrom, situationPrompt, withKey } from '@/engine/generate';
import type { SituationReply, WrittenPoint } from '@/engine/generate';
import { decidingFact, NOT_CARRIED } from '@/engine/generate-shape';
import { castOf } from '@/engine/look-alike';
import type { GeneratePlan, Target } from '@/engine/picker';
import pin from '@/engine/fixtures/situation-before-context.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const base = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const DIMS = Object.keys(CONTEXT_POLES) as Dimension[];
const orchard: NonNullable<Target['depth']> = { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const ferry: NonNullable<Target['depth']> = { level: 'lightly', statement: 'zq41ferry', tags: [], call: 'model', detail: 'model', placed: false };

function lessPlan(depth: Target['depth'] | undefined, level: GeneratePlan['level'] = 'supported', extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === 1 && depth ? { ...t, depth } : { ...t }));
  return { ...base, level, targets, context: CONTEXT, ...extra };
}
const tagOf = (d: Dimension) => ({ dimension: d, pole: CONTEXT_POLES[d][0] }) as NonNullable<Target['depth']>['tags'][number];
const userOf = (plan: GeneratePlan, c = content) => situationPrompt(plan, c, 'g-157').user;
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const lineFor = (d: Dimension) => `${CONTEXT_KEYS.notCarried}${NOT_CARRIED[d]}.`;

describe('what the brief and the colleague\'s message must not carry', () => {
  test('the table has the eight rows, in the words the design gave', () => {
    expect(NOT_CARRIED).toEqual({
      time: 'no date, deadline or word of urgency',
      resources: 'nothing of staffing, workload or budget',
      stakes: 'no amount and nothing of how much rides on this',
      complexity: 'nothing of how many parties or moving parts there are',
      reversibility: 'nothing of whether this could be changed or undone later',
      leverage: 'nothing of which side needs the deal more, or of other options either side has',
      relationship: 'nothing of whether the two have dealt before or will again',
      watching: 'nothing of who outside the deal is watching, or of what others do',
    });
    expect(Object.keys(NOT_CARRIED).sort()).toEqual([...DIMS].sort());
  });

  test('on the fact path the writer is told what the brief and the message must not carry, by the dimension the statement turns on', () => {
    for (const d of DIMS) {
      const plan = lessPlan({ ...orchard, tags: [tagOf(d)] });
      expect(decidingFact(plan)).not.toBeNull();
      const user = userOf(plan);
      expect(count(user, CONTEXT_KEYS.notCarried), d).toBe(1);
      expect(user, d).toContain(lineFor(d));
      // Near the line that names the fact: straight after the line that says the fact tells the circumstance in this deal's terms.
      const inDeal = withKey(CONTEXT_KEYS.inThisDeal, decidingFact(plan)!);
      expect(user, d).toContain(`${inDeal}\n${lineFor(d)}`);
    }
    // The first tag names the fact; every tagged dimension's row is said (Task 40), joined with semicolons.
    const two = lessPlan({ ...orchard, tags: [tagOf('time'), tagOf('stakes')] });
    expect(userOf(two)).toContain(`${CONTEXT_KEYS.notCarried}${NOT_CARRIED.time}; ${NOT_CARRIED.stakes}.`);
    // A flip's row first, then the statement's tag's.
    const flipped = lessPlan(orchard, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } });
    expect(userOf(flipped)).toContain(`${CONTEXT_KEYS.notCarried}${NOT_CARRIED.time}; ${NOT_CARRIED.leverage}.`);
  });

  test('a statement with no tag gets the general line only', () => {
    const plan = lessPlan(ferry);
    const word = decidingFact(plan)!;
    const user = userOf(plan);
    expect(user).not.toContain(CONTEXT_KEYS.notCarried);
    // The general line that exists today: the learner learns it only from the named fact, and the colleague does not say it.
    expect(user).toContain(withKey(CONTEXT_KEYS.onlyFromFact, word));
    expect(user).toMatch(/The colleague does not say (so|either) and the brief does not point (it|either) out/);
  });

  test('the brief path and a plan with no such point are what they were', () => {
    // The brief path (a level set to it) and a plan with no "do less" point and no flip carry no such line.
    expect(userOf(lessPlan(orchard, 'guided'))).not.toContain(CONTEXT_KEYS.notCarried);
    expect(userOf(lessPlan(undefined))).not.toContain(CONTEXT_KEYS.notCarried);
    expect(userOf(lessPlan(orchard, 'supported', { decidingIn: 'brief' }))).not.toContain(CONTEXT_KEYS.notCarried);
    const plain = situationPrompt(base, content, 'g-157');
    expect(`${plain.system}\n${plain.user}`).not.toContain(CONTEXT_KEYS.notCarried);
  });
});

describe('on a look-alike that keeps its cast', () => {
  const COMPANY = 'Larkspur Routing';
  const EARLIER_ID = 'g-157';
  const earlierContext: Context = { ...CONTEXT, leverage: 'even' };
  const FLIP = { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const;
  const earlierScenario = (): Scenario => {
    const s = situationFrom({ ...structuredClone(reply), company: COMPANY }, colleagueFor(EARLIER_ID), base.dealType).situation;
    return { ...assembleScenario(s, points, base, EARLIER_ID, 'm', content), id: 'g-earlier', context: { ...earlierContext } };
  };
  const held = content.withScenarios([earlierScenario()]);
  const [who, why, offer] = base.targets;
  const plan: GeneratePlan = {
    ...base, level: 'supported', kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', targets: [{ ...why, depth: orchard }, { ...who }, { ...offer }],
    lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...earlierContext, [FLIP.dimension]: FLIP.to }, flip: { ...FLIP },
  };

  test('on a look-alike that keeps a cast the row by dimension is not in the prompt, and on a turned fact without a cast it is', () => {
    const user = situationPrompt(plan, held, 'g-9').user;
    const told = withKey(LOOK_ALIKE_KEYS.byFact, decidingFact(plan)!);
    // The writer is there told to keep every other sentence of the earlier text: a row that forbids a date or an amount would forbid one
    // the earlier text holds and the writer keeps. The lines that say what is left out cover the circumstance.
    for (const d of DIMS) expect(user, d).not.toContain(lineFor(d));
    expect(user).not.toContain(CONTEXT_KEYS.notCarried);
    expect(user).toContain(`${told}.\n`);
    expect(user).toContain(withKey(LOOK_ALIKE_KEYS.leftOut, decidingFact(plan)!));
    expect(user).toContain(LOOK_ALIKE_KEYS.head);
    expect(situationPrompt({ ...plan, level: 'guided' }, held, 'g-9').user).not.toContain(CONTEXT_KEYS.notCarried);
    // The same plan where the earlier scenario records no company, so that no cast is kept: the turned fact decides, and the row is said once.
    const noCast = held.withScenarios([{ ...earlierScenario(), company: undefined }]);
    const turned = situationPrompt(plan, noCast, 'g-9').user;
    expect(turned).not.toContain(LOOK_ALIKE_KEYS.head);
    expect(count(turned, CONTEXT_KEYS.notCarried)).toBe(1);
    expect(turned).toContain(lineFor('leverage'));
  });

  test('a look-alike with a turned fact and no cast, pressed in full, is told what the brief and the message must not carry', () => {
    // No point of the plan does less (none carries a statement): the turned fact alone decides, and the earlier scenario is not held whole.
    const targets = plan.targets.map(({ depth: _d, ...t }) => ({ ...t }));
    const pressed: GeneratePlan = { ...plan, targets };
    expect(pressed.targets.every((t) => t.depth === undefined)).toBe(true);
    const noCast = held.withScenarios([{ ...earlierScenario(), company: undefined }]);
    expect(castOf(pressed, noCast)).toBeNull();
    const user = situationPrompt(pressed, noCast, 'g-9').user;
    expect(decidingFact(pressed)).toBe('why');
    expect(count(user, CONTEXT_KEYS.notCarried)).toBe(1);
    expect(user).toContain(lineFor('leverage'));
    expect(user).not.toContain(LOOK_ALIKE_KEYS.head);
  });
});
