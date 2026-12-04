// Task 54: the other points of a session with a "do less" point are told its call, as settled (the points after it); since Task 60 a point before it is
// told the call too, as one the learner has not met (Task 54's boundary line is gone; its tests are moved to the new line).
// The line about the named fact (Task 51) is in no prompt. Test content and made-up plans only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import type { DepthProse } from '@/content/depth';
import type { Content } from '@/content/load';
import type { PointDepth } from '@/content/schema';
import { BudgetError, CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { generateScenario } from '@/engine/generate';
import { colleagueFor, decidingFact, situationFrom } from '@/engine/generate-shape';
import type { SituationReply } from '@/engine/generate';
import type { Provider } from '@/provider/types';
import { habitCard, stubContent } from '@/engine/fixtures/stub-cards';
import { CONTRAST_QUESTION, LESS_KEYS, pointPrompt } from '@/engine/generate';
import type { Situation, WrittenPoint } from '@/engine/generate';
import { situationPath } from '@/engine/generate-shape';
import type { GeneratePlan, Target } from '@/engine/picker';
import { pickLookAlike, REASON } from '@/engine/picker';
import { allContexts } from '@/engine/context';
import { EARLIER_ID, earlierWithoutContext } from '@/engine/fixtures/contrast-before-flip';
import { seeded } from '@/engine/fixtures/stub-cards';
import type { HabitRecord } from '@/engine/progress';
import pin from '@/engine/fixtures/situation-before-context.json';
import pointPin from '@/engine/fixtures/point-before-depth.json';
import oldOutput from '@/engine/fixtures/point-after-rule-1-hashes.json';
import { createHash } from 'node:crypto';

const content = testContent();
const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

const ORCHARD = 'zq42orchard'; // on "Why now": concede (sign); asks nothing of the other side
const FERRY = 'zq41ferry'; // on "Why now": lightly
const LANTERN = 'zq44lantern'; // on "Offer a yes-if": lightly
const handedReply = Object.values(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' }))[0] as SituationReply;
const fixturePoints = Object.values(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' }))[0] as WrittenPoint[];
const base = pin.plans.guided as GeneratePlan; // targets: Who else is affected, Why now, Offer a yes-if
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
type Depth = NonNullable<Target['depth']>;
const depthOf = (level: PointDepth['level'], statement: string, extra: Partial<Depth> = {}): Depth => ({ level, statement, tags: [], call: 'expert', detail: 'expert', placed: false, ...extra });
const orchard = depthOf('concede', ORCHARD, { tags: [{ dimension: 'leverage', pole: 'ours_weak' }] });
const ferry = depthOf('lightly', FERRY, { call: 'model', detail: 'model' });
const lantern = depthOf('lightly', LANTERN, { call: 'model', detail: 'model' });

/** Targets by index get a depth (the plan's level and context set); the rest are as the base plan has them. */
function lessPlan(at: Record<number, Depth>, level: GeneratePlan['level'] = 'guided', extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (at[i] === undefined ? { ...t } : { ...t, depth: at[i] }));
  return { ...base, level, targets, context: CONTEXT, ...extra };
}
const situation = pointPin.situation as unknown as Situation;
const promptFor = (plan: GeneratePlan, at: number, c: Content = content, s: Situation = situation) => pointPrompt({ plan, content: c, situation: s, index: at, earlier: [] });

/** A look-alike (the plan's first point asks what is different) with no "do less" target: the same plan, as the tree before Task 54 was also given it. */
function lookAlikeWithNoLess(level: GeneratePlan['level']): GeneratePlan {
  const [who, why, offer] = base.targets;
  return {
    ...base, level, kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', targets: [{ ...why }, { ...who }, { ...offer }],
    lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...CONTEXT, leverage: 'even' }, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' },
  };
}

/** The AFTER line, by hand from the brief, verbatim. A point shown before the "do less" point is told nothing (Task 60); Task 54's boundary line and Task 60's first line are in no prompt. */
const AFTER = (habit: string, call: string) => `An earlier point of this session settled "${habit}" with this call, and the learner has worked through it: ${call}. Do not reopen it, rebuild what it left out or argue for more; where your point touches it, build on it.`;
const NAMED_FACT = 'Another point of this session turns on what the';
const WHY = 'Why now';
const OFFER = 'Offer a yes-if';
const ORCHARD_CALL = 'Signs the cooperative form as it stands';
const FERRY_CALL = 'Asks one question about the morning crossing and leaves the rest of the timing alone';
const LANTERN_CALL = 'Offers one condition on the lantern order and lets the smaller asks pass';
const HEAD_BEFORE = 'Another point of this session, which the learner has not met yet, settles "';
const HEAD_AFTER = 'An earlier point of this session settled "';
const LEVELS = ['guided', 'supported', 'independent'] as const;
/** What a point's own part of the prompt holds, from its heading on. */
const pointPart = (user: string) => user.slice(user.lastIndexOf('\nPOINT\n') + '\nPOINT\n'.length);
const linesOf = (user: string) => pointPart(user).split('\n').filter((l) => l.startsWith(HEAD_BEFORE) || l.startsWith(HEAD_AFTER));

describe('a point before the "do less" point is told nothing of it (Task 60), and a point after it the call as settled (Task 54)', () => {
  test('a point before holds no line and none of the call\'s words; at every level its point part is the angle alone', () => {
    for (const level of LEVELS) {
      for (const [depth, call] of [[orchard, ORCHARD_CALL], [ferry, FERRY_CALL]] as const) {
        const plan = lessPlan({ 1: depth }, level);
        const { system, user } = promptFor(plan, 0);
        const tag = `${level} ${depth.statement}`;
        expect(linesOf(user), tag).toEqual([]);
        expect(pointPart(user), tag).toMatch(/^Angle for the question: [^\n]*\.$/);
        expect(`${system}\n${user}`, tag).not.toContain(call);
        expect(`${system}\n${user}`, tag).not.toContain(HEAD_BEFORE);
      }
    }
  });

  test('a point after holds the AFTER line exact, with the call\'s words as the app holds them for that target, at every level; before the questions already asked', () => {
    for (const level of LEVELS) {
      for (const [depth, call] of [[orchard, ORCHARD_CALL], [ferry, FERRY_CALL]] as const) {
        const plan = lessPlan({ 0: depth }, level);
        // the habit on target 0 is "Who else is affected"; its statement's words are read by the statement's id alone
        const { user } = promptFor(plan, 2);
        const tag = `${level} ${depth.statement}`;
        expect(linesOf(user), tag).toEqual([AFTER('Who else is affected', call)]);
        expect(pointPart(user).endsWith(AFTER('Who else is affected', call)), tag).toBe(true);
      }
      const plan = lessPlan({ 1: orchard }, level);
      const asked = pointPrompt({ plan, content, situation, index: 2, earlier: ['Why this date?', 'Who else is affected?'] }).user;
      expect(asked, level).toContain(`.\n${AFTER(WHY, ORCHARD_CALL)}\nQuestions already asked at earlier points; `);
      const before = pointPrompt({ plan, content, situation, index: 0, earlier: [] }).user;
      expect(linesOf(before), level).toEqual([]);
    }
  });

  test('the "Nothing is asked for." of the old line and the named-fact line are in no prompt, on any path or level', () => {
    for (const level of LEVELS) {
      for (const depth of [orchard, ferry]) {
        for (const decidingIn of [undefined, 'brief' as const]) {
          const plan = lessPlan({ 1: depth }, level, decidingIn === undefined ? {} : { decidingIn });
          for (const i of [0, 1, 2]) {
            const { system, user } = promptFor(plan, i);
            expect(`${system}\n${user}`, `${level} ${depth.statement} ${i}`).not.toContain(NAMED_FACT);
            expect(`${system}\n${user}`, `${level} ${depth.statement} ${i}`).not.toContain('Nothing is asked for.');
            expect(`${system}\n${user}`, `${level} ${depth.statement} ${i}`).not.toContain('which the learner has to find out by asking');
          }
        }
      }
    }
    // The fact path (a named fact withheld before) says nothing of it now.
    const plan = lessPlan({ 1: orchard }, 'supported');
    expect(situationPath(plan)).toBe('fact');
    expect(promptFor(plan, 0).user).not.toContain(NAMED_FACT);
  });

  test('the position decides the line: the point at the "do less" point\'s own place is told neither; the point before is told nothing, the point after the call', () => {
    const plan = lessPlan({ 1: orchard }, 'supported');
    expect(linesOf(promptFor(plan, 1).user)).toEqual([]);
    expect(linesOf(promptFor(plan, 0).user)).toEqual([]);
    expect(linesOf(promptFor(plan, 2).user)[0].startsWith(HEAD_AFTER)).toBe(true);
    // Moved first (the runner's TTT_LESS_FIRST puts it there): every other point is after it.
    const first: GeneratePlan = { ...plan, targets: [plan.targets[1], plan.targets[0], plan.targets[2]], lenses: [plan.lenses[1], plan.lenses[0], plan.lenses[2]] };
    expect(linesOf(promptFor(first, 0).user)).toEqual([]);
    for (const i of [1, 2]) expect(linesOf(promptFor(first, i).user), `point ${i}`).toEqual([AFTER(WHY, ORCHARD_CALL)]);
    // A different habit and statement, its own words: the call is read from the target's own statement.
    const lant = lessPlan({ 2: lantern }, 'supported');
    const lantFirst: GeneratePlan = { ...lant, targets: [lant.targets[2], lant.targets[0], lant.targets[1]], lenses: [lant.lenses[2], lant.lenses[0], lant.lenses[1]] };
    for (const i of [1, 2]) expect(linesOf(promptFor(lantFirst, i).user), `point ${i}`).toEqual([AFTER(OFFER, LANTERN_CALL)]);
    // Moved last: every other point is before it, and is told nothing.
    const last: GeneratePlan = { ...plan, targets: [plan.targets[0], plan.targets[2], plan.targets[1]], lenses: [plan.lenses[0], plan.lenses[2], plan.lenses[1]] };
    for (const i of [0, 1, 2]) expect(linesOf(promptFor(last, i).user), `point ${i}`).toEqual([]);
  });

  test('the habit\'s name is the one the point\'s own card shows: cut to 80 characters, as `Habit:` is', () => {
    const c = habitCard({ id: 'big', words: ['alpha', 'beta'] });
    const long = 'N'.repeat(200);
    const c2: Content = { ...stubContent([{ ...c, name: long }]), depthProse: () => ({ when: 'When.', does: 'Does the small thing.' }) };
    const plan: GeneratePlan = {
      ...base, topics: [], lenses: ['stakes', 'stakes', 'stakes'], anchor: 'big', context: CONTEXT, level: 'guided',
      targets: [0, 1, 2].map((i) => ({ habit: 'big', criterion: 'c1', reason: REASON.fits, ...(i === 1 ? { depth: depthOf('lightly', 'any') } : {}) })),
    };
    const name = `${'N'.repeat(79)}…`;
    const first = pointPrompt({ plan, content: c2, situation, index: 0, earlier: [] });
    expect(linesOf(first.user)).toEqual([]);
    expect(first.system).toContain(`Habit: ${name}`);
    expect(linesOf(pointPrompt({ plan, content: c2, situation, index: 2, earlier: [] }).user)).toEqual([AFTER(name, 'Does the small thing')]);
  });

  test('a "do less" statement whose words hold no call is told no line', () => {
    const c2: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { when: 'When.', instead: 'sign' as const, insteadSays: '  ', givesUp: 'g', noteForLater: 'n' } : content.depthProse!(id)) };
    const plan = lessPlan({ 1: orchard }, 'supported');
    expect(linesOf(promptFor(plan, 2, c2).user)).toEqual([]);
    expect(linesOf(promptFor(plan, 0, c2).user)).toEqual([]);
  });

  test('two "do less" points: each other point holds the AFTER line of each one shown before it, in the plan\'s order, and nothing of one shown after it', () => {
    for (const level of LEVELS) {
      const plan = lessPlan({ 1: orchard, 2: lantern }, level);
      // point 0 is before both: told nothing
      expect(linesOf(promptFor(plan, 0).user), level).toEqual([]);
      // point 1 is a "do less" point itself: it is after nothing, and is told nothing of the one after it
      expect(linesOf(promptFor(plan, 1).user), level).toEqual([]);
      // point 2 is a "do less" point: after the first
      expect(linesOf(promptFor(plan, 2).user), level).toEqual([AFTER(WHY, ORCHARD_CALL)]);
      // and a plain point between two, and after two
      const middle = lessPlan({ 0: ferry, 2: lantern }, level);
      expect(linesOf(promptFor(middle, 1).user), level).toEqual([AFTER('Who else is affected', FERRY_CALL)]);
      const after = lessPlan({ 0: ferry, 1: orchard }, level);
      expect(linesOf(promptFor(after, 2).user), level).toEqual([AFTER('Who else is affected', FERRY_CALL), AFTER(WHY, ORCHARD_CALL)]);
    }
  });

  test('the call\'s words in the AFTER line never end inside a word: a call over the cut is cut at a word, with no ellipsis', () => {
    const words = Array.from({ length: 30 }, () => 'wordsss').join(' '); // 239 characters; a space at 159, none at 160
    const c2: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { when: 'When.', instead: 'sign' as const, insteadSays: words, givesUp: 'g', noteForLater: 'n' } : content.depthProse!(id)) };
    const plan = lessPlan({ 1: orchard }, 'supported');
    const cut = Array.from({ length: 20 }, () => 'wordsss').join(' ');
    expect(cut.length).toBe(159);
    expect(linesOf(promptFor(plan, 2, c2).user)).toEqual([AFTER(WHY, cut)]);
    // A call inside the cut is told whole (a trailing stop dropped).
    const inside = 'a'.repeat(100);
    const c5: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { when: 'When.', instead: 'sign' as const, insteadSays: `${inside}.`, givesUp: 'g', noteForLater: 'n' } : content.depthProse!(id)) };
    expect(linesOf(promptFor(plan, 2, c5).user)).toEqual([AFTER(WHY, inside)]);
    // The word that ends at the 160th character, with a space as the 161st, is kept whole: a cut one character short would drop it.
    const exact = `bb ${'a'.repeat(157)}`;
    expect(exact.length).toBe(160);
    const c3: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { when: 'When.', instead: 'sign' as const, insteadSays: `${exact} tail`, givesUp: 'g', noteForLater: 'n' } : content.depthProse!(id)) };
    expect(linesOf(promptFor(plan, 2, c3).user)).toEqual([AFTER(WHY, exact)]);
    // A single word longer than the cut has no space to cut at: it is cut at the limit (as the earlier call's is).
    const c4: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { when: 'When.', instead: 'sign' as const, insteadSays: 'b'.repeat(200), givesUp: 'g', noteForLater: 'n' } : content.depthProse!(id)) };
    expect(linesOf(promptFor(plan, 2, c4).user)).toEqual([AFTER(WHY, 'b'.repeat(160))]);
  });

  describe('a look-alike the picker makes, whose anchor point is the "do less" point', () => {
    const ANCHOR = 'why-now';
    const RECORDED = { industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain' } as const;
    const onceOn = (): HabitRecord[] => [{ habit: ANCHOR, state: 'practised', evidence: [{ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, outcome: 'unaided', help: [], quote: '' }] }];
    /** The picker's own look-alike plans after an earlier scenario in each context: those whose flip makes a "do less" statement true on the anchor. */
    function turned(): GeneratePlan[] {
      const out: GeneratePlan[] = [];
      allContexts().forEach((base, i) => {
        const held = content.withScenarios([{ ...earlierWithoutContext(content), context: base, ...RECORDED }]);
        const p = pickLookAlike({ content: held, level: LEVELS[i % 3], habits: onceOn(), finished: ['friday-signature', 'uptime-promise', EARLIER_ID], rng: seeded(i) }) as GeneratePlan;
        if (p.flip !== undefined && p.targets[0]?.depth !== undefined) out.push(p);
      });
      return out;
    }

    test('point 0 (the "do less" point itself) has neither line; points 1 and 2 hold the AFTER line exact, with the call\'s words', () => {
      const plans = turned();
      expect(plans.length).toBeGreaterThan(20);
      let levels = new Set<string>();
      for (const plan of plans) {
        levels.add(plan.level);
        const depth = plan.targets[0].depth!;
        const prose = content.depthProse!(depth.statement)!;
        const words = (depth.level === 'lightly' ? prose.does : prose.insteadSays)!.trim();
        expect(words.length, 'the test content\'s calls are within the cut').toBeLessThanOrEqual(160);
        const name = content.habit(plan.targets[0].habit).name;
        const tag = `${plan.level} ${depth.statement}`;
        expect(linesOf(promptFor(plan, 0).user), tag).toEqual([]);
        for (const i of [1, 2]) expect(linesOf(promptFor(plan, i).user), `${tag} point ${i}`).toEqual([AFTER(name, words.replace(/\.$/, ''))]);
      }
      expect(levels.size, 'all three levels').toBe(3);
    });

    test('the same look-alike with no "do less" target has no line at any point', () => {
      for (const plan of turned().slice(0, 40)) {
        const none: GeneratePlan = { ...plan, targets: plan.targets.map(({ depth: _d, ...t }) => t) };
        for (const i of [0, 1, 2]) expect(linesOf(promptFor(none, i).user), `${plan.level} point ${i}`).toEqual([]);
      }
    });
  });

  test('no line is in the "do less" point\'s own prompt when it is the only one; its system text and card are as they were', () => {
    for (const level of LEVELS) {
      const plan = lessPlan({ 1: orchard }, level);
      const less = promptFor(plan, 1);
      expect(`${less.system}\n${less.user}`, level).not.toContain(HEAD_BEFORE);
      expect(`${less.system}\n${less.user}`, level).not.toContain(HEAD_AFTER);
      expect(less.system, level).toContain(LESS_KEYS.blockHead);
    }
  });

  test('the "do less" point\'s own prompt, and every point of a look-alike with no "do less" target, are what they were before Task 54 (the look-alike points: byte for byte; the "do less" point: a regression pin of Task 59\'s own build, whose changes from the old pin are the card\'s stems in place of the device\'s four and rule 1 as a point in full has it), at every level', () => {
    // The level does not enter a point's prompt: the three levels hash to the same bytes (4 distinct hashes of 12), one check made three times.
    const old = oldOutput.hashes as Record<string, string>;
    const hash = (p: { system: string; user: string }) => createHash('sha256').update(JSON.stringify([p.system, p.user])).digest('hex');
    for (const level of LEVELS) {
      expect(hash(promptFor(lessPlan({ 1: orchard }, level), 1)), `own ${level}`).toBe(old[`own|${level}`]);
      for (const i of [0, 1, 2]) expect(hash(promptFor(lookAlikeWithNoLess(level), i)), `look-alike ${level} ${i}`).toBe(old[`look-alike|${level}|${i}`]);
    }
    expect(Object.keys(oldOutput.hashes)).toHaveLength(12);
  });

  test('a plan with no "do less" target is told no line, and is byte for byte the pin, at every level', () => {
    for (let i = 0; i < 3; i++) {
      for (const level of LEVELS) {
        const prompt = (plan: GeneratePlan) => pointPrompt({ plan, content, situation, index: i, earlier: fixturePoints.slice(0, i).map((p) => p.question) });
        expect(prompt({ ...base, level }), `base ${level} ${i}`).toEqual((pointPin.prompts as Record<string, unknown>)[`guided|${i}`]);
        const { user, system } = prompt({ ...base, context: CONTEXT, level });
        expect(`${system}${user}`, `context ${level} ${i}`).not.toContain(HEAD_BEFORE);
        expect(`${system}${user}`, `context ${level} ${i}`).not.toContain(HEAD_AFTER);
      }
    }
  });

  test('a plan with no context is told no line (none exists in production: a "do less" target is picked with its context)', () => {
    const plan = { ...lessPlan({ 1: orchard }, 'supported'), context: undefined };
    for (const i of [0, 2]) expect(linesOf(promptFor(plan, i).user)).toEqual([]);
  });

  test('a look-alike with no "do less" target on any point: no point is told a line, and each is byte for byte what it is without the lines', () => {
    const [who, why, offer] = base.targets;
    const plan: GeneratePlan = {
      ...base, level: 'supported', kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', targets: [{ ...why }, { ...who }, { ...offer }],
      lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...CONTEXT, leverage: 'even' }, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' },
    };
    for (const i of [0, 1, 2]) {
      const { system, user } = promptFor(plan, i);
      expect(`${system}${user}`, `point ${i}`).not.toContain(HEAD_BEFORE);
      expect(`${system}${user}`, `point ${i}`).not.toContain(HEAD_AFTER);
      expect(`${system}${user}`, `point ${i}`).not.toContain(NAMED_FACT);
      // Without the plan's context and flip nothing else in the plan differs for these points' own lines.
      expect(linesOf(user)).toEqual([]);
    }
    expect(promptFor(plan, 0).user).toContain(CONTRAST_QUESTION);
  });

  test('a look-alike that has a "do less" point on another point: its first point is told nothing, the point after it the call', () => {
    const [who, why, offer] = base.targets;
    const plan: GeneratePlan = {
      ...base, level: 'supported', kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', targets: [{ ...why }, { ...who, depth: orchard }, { ...offer }],
      lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...CONTEXT, leverage: 'even' }, flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' },
    };
    expect(linesOf(promptFor(plan, 0).user)).toEqual([]);
    expect(promptFor(plan, 0).user).toContain(CONTRAST_QUESTION);
    expect(linesOf(promptFor(plan, 2).user)).toEqual([AFTER('Who else is affected', ORCHARD_CALL)]);
    expect(linesOf(promptFor(plan, 1).user)).toEqual([]);
  });
});

describe('room: every part of a point in full holds its cap with the lines (Task 54)', () => {
  const huge = (n: number) => `${'long words here '.repeat(Math.ceil(n / 16))}`.slice(0, n);
  const at = (n: number, ch: string) => `${ch.repeat(n - 1)}.`;
  const KINDS = ['lightly', 'concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const;
  const MOVE = { concede: 'sign', go_ahead: 'proceed', defer: 'defer', hold: 'hold_firm', escalate: 'escalate' } as const;
  /**
   * The longest card the schema allows on a point in full, the call's words at the length the cards hold them or longer (cut by the app at CALL_MAX),
   * a situation at its longest. `name`: the habit name's length (the app cuts it at 80).
   */
  function longest(name: number, callWords: number) {
    const c = habitCard({ id: 'big', words: ['alpha', 'beta'] });
    const card = {
      ...c, name: huge(name), one_line: huge(3000), when_to_use: [huge(3000)],
      question_stems: { who: Array.from({ length: 5 }, () => `${huge(899)}?`), what: Array.from({ length: 5 }, () => `${huge(899)}?`) },
      criteria: c.criteria.map((x) => ({ ...x, statement: huge(3000), nudge: huge(3000), smaller_steps: [huge(3000), huge(3000)] })),
    };
    const words: Record<string, DepthProse> = {
      lightly: { when: at(240, 'w'), does: at(callWords, 'd') },
      ...Object.fromEntries(KINDS.filter((k) => k !== 'lightly').map((k) => [k, { when: at(240, 'w'), instead: MOVE[k as keyof typeof MOVE], insteadSays: at(Math.min(callWords, 200), 's'), givesUp: at(240, 'g'), noteForLater: at(240, 'n') }])),
    };
    const c2: Content = { ...stubContent([card]), depthProse: (id: string) => words[id] ?? null };
    const fact = { question: huge(200), text: huge(300), matters: true, why: huge(300), who_knows: huge(120) };
    const s: Situation = { ...structuredClone(situation), title: huge(120), ask: { name: huge(60), role: huge(80), text: huge(440) }, brief: huge(900), facts: { who: fact, what: fact, when: fact, where: fact, why: fact, how: fact } };
    const planFor = (kinds: (PointDepth['level'] | null)[], level: GeneratePlan['level']): GeneratePlan => ({
      ...base, topics: [], lenses: ['stakes', 'stakes', 'stakes'], anchor: 'big', context: CONTEXT, level,
      targets: kinds.map((kind) => ({ habit: 'big', criterion: 'c1', reason: REASON.fits, ...(kind === null ? {} : { depth: depthOf(kind, kind, { tags: [{ dimension: 'leverage', pole: 'ours_weak' }] }) }) })),
    });
    return { c2, s, planFor };
  }

  test('at every level and kind, with one and with two "do less" points, the longest name and call, no part is over its cap', () => {
    const rows: string[] = [];
    for (const [name, callWords, label] of [[80, 240, 'the app\'s own cuts'], [43, 185, 'the published cards\' longest']] as const) {
      const { c2, s, planFor } = longest(name, callWords);
      for (const level of LEVELS) {
        let worstPoint = 0;
        let worstFirst = 0;
        let worstBefore = 0;
        let worstAfter = 0;
        let worstAsked = 0;
        let worstTwo = 0;
        let worstCard = 0;
        let worstRole = 0;
        for (const kind of KINDS) {
          for (const kinds of [[null, kind, null], [null, kind, kind], [kind, null, kind]] as const) {
            const plan = planFor([...kinds], level);
            for (const i of [0, 1, 2]) {
              const asked = ['q'.repeat(300), 'r'.repeat(300)].slice(0, i);
              for (const earlier of [[] as string[], asked]) {
                const pp = pointPrompt({ plan, content: c2, situation: s, index: i, earlier });
                const role = pp.system.slice(0, pp.system.indexOf('\n\nHabit: '));
                const card = pp.system.slice(pp.system.indexOf('\n\nHabit: ') + 2);
                const point = pointPart(pp.user);
                const tag = `${label} ${level} ${kind} ${kinds.map((k) => k ?? '-').join(',')} point ${i}`;
                expect(role.length, tag).toBeLessThanOrEqual(capOf('role'));
                expect(card.length, tag).toBeLessThanOrEqual(capOf('card'));
                expect(point.length, tag).toBeLessThanOrEqual(capOf('point'));
                const told = linesOf(pp.user).length;
                // One line for each "do less" point shown before this point (Task 60: none is told of one shown after it).
                const others = kinds.filter((k, j) => k !== null && j < i).length;
                expect(told, tag).toBe(others);
                worstCard = Math.max(worstCard, card.length); worstRole = Math.max(worstRole, role.length);
                if (earlier.length === 0) {
                  if (told === 1) worstPoint = Math.max(worstPoint, point.length);
                  if (told === 2) worstTwo = Math.max(worstTwo, point.length);
                  if (told === 1 && i === 0) worstFirst = Math.max(worstFirst, point.length);
                  // A point shown before the "do less" point holds no line; the point shown after it holds the AFTER line.
                  if (told === 0) worstBefore = Math.max(worstBefore, point.length);
                  if (told === 1 && linesOf(pp.user)[0].startsWith(HEAD_AFTER)) worstAfter = Math.max(worstAfter, point.length);
                } else if (told > 0) worstAsked = Math.max(worstAsked, point.length);
              }
            }
          }
        }
        rows.push(`${label}, ${level}: point slot with one line at most ${worstPoint} (no line ${worstBefore}, after-shown ${worstAfter}), with two lines at most ${worstTwo}, with questions already asked at most ${worstAsked}, of ${capOf('point')}; card ${worstCard}/${capOf('card')}, role ${worstRole}/${capOf('role')}`);
      }
    }
    console.info(`Room (characters):\n${rows.join('\n')}`);
  });

  test('a look-alike\'s first point, whose slot holds the notices of the fact that differs, still fits with a line', () => {
    for (const [name, callWords, label] of [[80, 240, 'the app\'s own cuts'], [43, 185, 'the published cards\' longest']] as const) {
      const { c2, s, planFor } = longest(name, callWords);
      const [a, b, c] = planFor([null, 'concede', null], 'supported').targets;
      const plan: GeneratePlan = {
        ...planFor([null, 'concede', null], 'supported'), kind: 'contrast_pair', contrastWith: null, targets: [a, b, c],
        flip: { dimension: 'leverage', from: 'ours_weak', to: 'even' }, context: { ...CONTEXT, leverage: 'even' },
      };
      const pp = pointPrompt({ plan, content: c2, situation: s, index: 0, earlier: [] });
      const point = pointPart(pp.user);
      expect(point).toContain(CONTRAST_QUESTION);
      // Told nothing of the "do less" point after it (Task 60), however many there are: the slot is the notices' block alone.
      expect(linesOf(pp.user)).toHaveLength(0);
      expect(point.length).toBeLessThanOrEqual(capOf('point'));
      const two = planFor([null, 'concede', 'lightly'], 'supported');
      const planTwo: GeneratePlan = { ...two, kind: 'contrast_pair', contrastWith: null, flip: plan.flip, context: plan.context };
      const withTwo = pointPart(pointPrompt({ plan: planTwo, content: c2, situation: s, index: 0, earlier: [] }).user);
      expect(withTwo.length).toBeLessThanOrEqual(capOf('point'));
      console.info(`a look-alike's first point, ${label}: point slot ${point.length}/${capOf('point')}, with two "do less" points after it ${withTwo.length}/${capOf('point')}`);
    }
  });

  test('a point in full shown after four "do less" points (not a plan the picker makes) does not fit, and such a plan is refused before any call: for holding more than one "do less" point (Task 63 review, R1-a)', async () => {
    const ID = 'g-157';
    const [who, why, offer] = base.targets;
    const name = (id: string) => `${id} ${'n'.repeat(80)}`.slice(0, 80);
    const wide: Content = {
      ...content,
      habit: (id: string) => ({ ...content.habit(id), name: name(id) }),
      depthProse: (id: string) => (id === LANTERN ? { ...content.depthProse!(id)!, does: `${'d'.repeat(159)}.` } : content.depthProse!(id)),
    };
    const plan: GeneratePlan = {
      ...base, level: 'supported', context: CONTEXT, lenses: ['stakes', 'stakes', 'stakes', 'stakes', 'stakes'],
      targets: [{ ...who, depth: lantern }, { ...why, depth: lantern }, { ...offer, depth: lantern }, { ...who, depth: lantern }, { ...why }],
    };
    const handed = situationFrom(handedReply, colleagueFor(ID), plan.dealType, decidingFact(plan)).situation;
    // The first four points fit; the last, shown after four "do less" points, holds four lines and is over the point slot.
    for (const i of [0, 1, 2, 3]) expect(() => pointPrompt({ plan, content: wide, situation: handed, index: i, earlier: [] }), `point ${i}`).not.toThrow();
    expect(() => pointPrompt({ plan, content: wide, situation: handed, index: 4, earlier: [] })).toThrow(BudgetError);
    let sent = 0;
    const p = { id: 'scripted', model: 'm', listModels: async () => ({ ok: true, value: [] }), text: async () => ({ ok: false, reason: 'provider', message: 'no' }), structured: async () => { sent++; return { ok: false, reason: 'provider', message: 'no' }; } } as unknown as Provider;
    // The situation handed over, so that no call precedes it: nothing at all is sent. The plan is refused first for its four "do less"
    // points (a scenario holds one), before the budget's check of its prompts is reached.
    const out = await generateScenario(p, plan, wide, ID, { situation: handed });
    expect(out).toMatchObject({ ok: false, reason: 'unusable' });
    expect(!out.ok && out.message).toContain('it has 4 "do less" targets; a scenario holds at most 1 points where less is the call');
    expect(sent).toBe(0);
  });
});
