// Task 47: a call not to do the habit at all is told to the writers as that, and the reveal is given an aim beside its limit. What the point's
// writer is told for each kind, what the situation's writer is told the call is about, and the two lengths. Made-up statements and cards
// only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import type { DepthProse } from '@/content/depth';
import type { Content } from '@/content/load';
import type { PointDepth, QuestionWord } from '@/content/schema';
import { CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { habitCard, stubContent } from '@/engine/fixtures/stub-cards';
import { LESS_KEYS, pointPrompt, situationPrompt } from '@/engine/generate';
import type { Situation } from '@/engine/generate';
import { SITUATION_LIMITS } from '@/engine/generate-shape';
import type { GeneratePlan, Target } from '@/engine/picker';
import { REASON } from '@/engine/picker';
import { targetOf, wordsOf } from '@/engine/shorten';
import pin from '@/engine/fixtures/situation-before-context.json';
import pointPin from '@/engine/fixtures/point-before-depth.json';

const content = testContent();
const ID = 'g-157';
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

const ORCHARD = 'zq42orchard'; // why-now, concede (sign)
const FERRY = 'zq41ferry'; // why-now, lightly
const KILN = 'zq43kiln'; // why-now, go ahead
const WEIR = 'zq47weir'; // who-else-is-affected, defer
const HOLD = 'zq90hold';
const ESCALATE = 'zq91escalate';
const EXTRA: Record<string, DepthProse> = {
  [HOLD]: { when: 'The made-up buyer will reopen every term if this one moves', instead: 'hold_firm', insteadSays: 'Keeps the clause as drafted', givesUp: 'A quicker close', noteForLater: 'Watch whether the buyer asks again' },
  [ESCALATE]: { when: 'The made-up exposure is larger than counsel may accept alone', instead: 'escalate', insteadSays: 'Names it to the finance lead', givesUp: 'Some speed', noteForLater: 'Record who decided' },
};
const withExtra: Content = { ...content, depthProse: (id: string) => EXTRA[id] ?? content.depthProse!(id) };
const proseAs = (id: string, instead: 'trade' | 'accept' | 'sign' | 'do_not_raise'): Content => ({ ...withExtra, depthProse: (x: string) => (x === id ? { ...withExtra.depthProse!(x)!, instead } : withExtra.depthProse!(x)) });

const base = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
type Depth = NonNullable<Target['depth']>;
const depthOf = (level: PointDepth['level'], statement: string, extra: Partial<Depth> = {}): Depth => ({ level, statement, tags: [], call: 'expert', detail: 'expert', placed: false, ...extra });
const orchard = depthOf('concede', ORCHARD);
const ferry = depthOf('lightly', FERRY, { call: 'model', detail: 'model' });
const kiln = depthOf('go_ahead', KILN);
const weir = depthOf('defer', WEIR);
const hold = depthOf('hold', HOLD);
const escalate = depthOf('escalate', ESCALATE);

function lessPlan(depth: Depth, at = 1, level: GeneratePlan['level'] = 'guided'): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === at ? { ...t, depth } : { ...t }));
  return { ...base, level, targets, context: CONTEXT };
}
const situation = pointPin.situation as unknown as Situation;
const promptFor = (plan: GeneratePlan, at: number, c: Content, s: Situation = situation) => pointPrompt({ plan, content: c, situation: s, index: at, earlier: [] });
const rule6 = (system: string) => system.split('Rules:\n')[1].split('\n\n')[0].split('\n')[5];

// The words as they stood before this task, and as the brief gives them.
const DECIDED_BEFORE = 'At this point an experienced counsel does less than the whole habit. That is decided; do not argue it or soften it.';
const OWN_BEFORE = 'Do not repeat the words of "When" or "The call" above: say the call in this situation\'s terms.';
const DECIDED_NOT = 'At this point an experienced counsel does not do this habit at all. That is decided; do not argue it or soften it. "key", "second" and the reveal propose nothing this habit would add: they say what counsel does as the deal stands.';
const OWN_SHORT = 'Do not repeat the words of "When" above: say the call in this situation\'s terms.';
// Task 49: the rule's first sentence for a call not to do the habit at all, and as it stood.
const KEY_NOT = '"key" is the call, as a sentence about this situation: what counsel does here with this habit left undone.';
const KEY_BEFORE = '"key" is the call, as a sentence about this situation: what counsel does here in place of the whole habit.';

type Case = [string, Content, Depth, number];
/** Every "do less" target that keeps something of the habit: a lightly, a trade, an accept marked as keeping an ask. */
const KEEPING: Case[] = [
  ['lightly, a model\'s', withExtra, ferry, 1], ['trade', proseAs(ORCHARD, 'trade'), orchard, 1],
  ['accept, marked', proseAs(ORCHARD, 'accept'), { ...orchard, keepsAnAsk: true }, 1],
];
/** Every other: the call is not to do the habit at all. */
const NOT_AT_ALL: Case[] = [
  ['sign', withExtra, orchard, 1], ['do_not_raise', proseAs(ORCHARD, 'do_not_raise'), orchard, 1], ['accept, unmarked', proseAs(ORCHARD, 'accept'), orchard, 1],
  ['go_ahead', withExtra, kiln, 1], ['defer', withExtra, weir, 0], ['hold', withExtra, hold, 1], ['escalate', withExtra, escalate, 1],
];

describe('the words', () => {
  test('are the brief\'s, exactly', () => {
    expect(LESS_KEYS.decided).toBe(DECIDED_BEFORE);
    expect(LESS_KEYS.decidedNot).toBe(DECIDED_NOT);
    expect(LESS_KEYS.keyOwn).toBe(OWN_BEFORE);
    expect(LESS_KEYS.keyOwnShort).toBe(OWN_SHORT);
    expect(LESS_KEYS.key).toBe(KEY_NOT);
  });

  test('a call not to do the habit at all says counsel does it left undone; a statement that keeps something never says the old words', () => {
    for (const [name, c, depth, at] of NOT_AT_ALL) {
      const { system } = promptFor(lessPlan(depth, at), at, c);
      expect(rule6(system), name).toBe(`6. ${KEY_NOT} ${OWN_SHORT}`);
      expect(system, name).not.toContain(KEY_BEFORE);
      expect(system, name).not.toContain('in place of the whole habit');
    }
    for (const [name, c, depth, at] of KEEPING) {
      const { system } = promptFor(lessPlan(depth, at), at, c);
      expect(system, name).not.toContain('left undone');
      expect(system, name).not.toContain('in place of the whole habit');
    }
  });
});

describe('the point\'s writer, for a call not to do the habit at all', () => {
  test('each such kind is told the new line in place of the shared one, and rule 6 lets the call\'s words be used', () => {
    for (const [name, c, depth, at] of NOT_AT_ALL) {
      const { system } = promptFor(lessPlan(depth, at), at, c);
      expect(count(system, DECIDED_NOT), name).toBe(1);
      expect(system, name).not.toContain(DECIDED_BEFORE);
      expect(system, name).toContain(`\n${DECIDED_NOT}\n${LESS_KEYS.when}`);
      // The call's words are no longer forbidden; the one form, for every such kind.
      expect(rule6(system), name).toBe(`6. ${LESS_KEYS.key} ${OWN_SHORT}`);
      expect(system, name).not.toContain(OWN_BEFORE);
      // The block that follows the line is what it was: the same fields in the same order.
      expect(system.indexOf(DECIDED_NOT), name).toBeGreaterThan(system.indexOf(LESS_KEYS.blockHead));
    }
  });

  test('a statement that keeps something is byte for byte what it was', () => {
    for (const [name, c, depth, at] of KEEPING) {
      const { system } = promptFor(lessPlan(depth, at), at, c);
      expect(count(system, DECIDED_BEFORE), name).toBe(1);
      expect(system, name).toContain(`\n${DECIDED_BEFORE}\n${LESS_KEYS.when}`);
      expect(system, name).not.toContain(DECIDED_NOT);
      expect(rule6(system), name).toBe(`6. "key" names what is still done here, in this situation's own terms. ${OWN_BEFORE}`);
      expect(system, name).not.toContain(OWN_SHORT);
    }
  });

  test('a point done in full is told neither', () => {
    const { system, user } = promptFor(base, 1, withExtra);
    for (const said of [DECIDED_NOT, OWN_SHORT, DECIDED_BEFORE, OWN_BEFORE]) expect(`${system}\n${user}`).not.toContain(said);
  });

  test('the predicate is the existing one: the kind alone does not decide it', () => {
    // The same kind (concede) on either side of it, by the move and the file's mark.
    const sign = promptFor(lessPlan(orchard), 1, withExtra).system;
    const trade = promptFor(lessPlan(orchard), 1, proseAs(ORCHARD, 'trade')).system;
    expect(sign).toContain(DECIDED_NOT);
    expect(trade).toContain(DECIDED_BEFORE);
    // The mark counts only on an accept: a marked sign still keeps nothing.
    const marked = promptFor(lessPlan({ ...orchard, keepsAnAsk: true }), 1, withExtra).system;
    expect(marked).toContain(DECIDED_NOT);
  });

  /** The role with every field at its cap, for each kind and each fact word the app can name, as the room tests build it. */
  function longestRoles() {
    const huge = (n: number) => `${'long words here '.repeat(Math.ceil(n / 16))}`.slice(0, n);
    const c = habitCard({ id: 'big', words: ['alpha', 'beta'] });
    const card = { ...c, name: huge(400), one_line: huge(3000), criteria: c.criteria.map((x) => ({ ...x, statement: huge(3000), nudge: huge(3000), smaller_steps: [huge(3000), huge(3000)] })) };
    const at = (n: number, ch: string) => `${ch.repeat(n - 1)}.`;
    const words: Record<string, DepthProse> = {
      lightly: { when: at(240, 'w'), does: at(240, 'd') },
      ...Object.fromEntries((['concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const).map((k) => [k, {
        when: at(240, 'w'), instead: ({ concede: 'sign', go_ahead: 'proceed', defer: 'defer', hold: 'hold_firm', escalate: 'escalate' } as const)[k],
        insteadSays: at(80, 's'), givesUp: at(240, 'g'), noteForLater: at(240, 'n'),
      }])),
    };
    const c2: Content = { ...stubContent([card]), depthProse: (id: string) => words[id] ?? null };
    const planFor = (kind: PointDepth['level']): GeneratePlan => ({
      ...base, topics: [], lenses: ['stakes'], anchor: 'big', context: CONTEXT,
      targets: [{ habit: 'big', criterion: 'c1', reason: REASON.fits, depth: depthOf(kind, kind) }],
    });
    return { c2, planFor };
  }
  const WORDS_ASKED: (QuestionWord | undefined)[] = [undefined, 'what', 'when', 'why', 'how', 'who'];

  test('rule 6 is the one form for every not-at-all kind, at every level and whether or not a fact is named; no role is over', () => {
    const { c2, planFor } = longestRoles();
    const table: string[] = [];
    for (const kind of ['concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const) {
      for (const word of WORDS_ASKED) {
        const s: Situation = { ...situation, ...(word === undefined ? {} : { deciding: word }) };
        for (const level of ['guided', 'supported'] as const) {
          const { system } = promptFor({ ...planFor(kind), level }, 0, c2, s);
          const role = system.slice(0, system.indexOf('\n\nHabit: '));
          expect(role.length, `${kind} ${word} ${level}`).toBeLessThanOrEqual(capOf('role'));
          expect(rule6(system), `${kind} ${word} ${level}`).toBe(`6. ${LESS_KEYS.key} ${OWN_SHORT}`);
          expect(system.slice(role.length), `${kind} ${word} ${level}`).toContain(DECIDED_NOT);
          if (level === 'guided') table.push(`${kind}${word ? `+${word}` : ''}: ${role.length}`);
        }
      }
    }
    console.info(`the not-at-all roles (cap ${capOf('role')}): ${table.join('; ')}`);
    // The permission sentence is told nowhere.
    for (const [name, c, depth, at] of NOT_AT_ALL) expect(promptFor(lessPlan(depth, at), at, c).system, name).not.toContain('may be used');
  });

  test('the card at its longest still fits its room with the longer line', () => {
    const { c2, planFor } = longestRoles();
    for (const kind of ['concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const) {
      const { system } = promptFor(planFor(kind), 0, c2);
      const card = system.slice(system.indexOf('\n\nHabit: ') + 2);
      expect(card.length, kind).toBeLessThanOrEqual(capOf('card') + capOf('answer'));
    }
  });
});

describe('the situation\'s writer is told which habit the call is about', () => {
  const roleOf = (plan: GeneratePlan, c: Content = withExtra) => situationPrompt(plan, c, ID).system.split('\n\n')[0];
  const habitName = (plan: GeneratePlan, at: number) => withExtra.habit(plan.targets[at].habit).name;

  test('every kind of "do less" plan names the card, as the prompts write a card\'s name', () => {
    for (const [name, c, depth, at] of [...KEEPING, ...NOT_AT_ALL]) {
      const plan = lessPlan(depth, at);
      const role = roleOf(plan, c);
      expect(role, name).toContain(`At the point this situation is built for, counsel's call about the habit "${habitName(plan, at)}" is: `);
      expect(count(role, 'the habit "'), name).toBe(1);
    }
  });

  test('a plan with no "do less" point is told nothing of it, and its role is what it was', () => {
    for (const plan of [base, { ...base, context: CONTEXT }]) {
      const t = situationPrompt(plan, withExtra, ID);
      expect(`${t.system}\n${t.user}`).not.toContain("counsel's call");
      expect(`${t.system}\n${t.user}`).not.toContain('the habit "');
    }
  });

  test('the name is left out, and the line is what it was, where the role would not fit with it', () => {
    const huge = (n: number) => `${'long words here '.repeat(Math.ceil(n / 16))}`.slice(0, n);
    const at = (n: number, ch: string) => `${ch.repeat(n - 1)}.`;
    const c = habitCard({ id: 'big', words: ['alpha', 'beta'] });
    const long: Content = {
      ...stubContent([{ ...c, name: huge(400) }]),
      depthProse: () => ({ when: at(240, 'w'), instead: 'sign', insteadSays: at(200, 's'), does: at(240, 'd'), givesUp: at(240, 'g'), noteForLater: at(240, 'n') }),
    };
    const plan: GeneratePlan = { ...base, topics: [], anchor: 'big', level: 'supported', context: CONTEXT, targets: [{ habit: 'big', criterion: 'c1', reason: REASON.fits, depth: depthOf('concede', 'x') }], lenses: ['stakes'] };
    const role = roleOf(plan, long);
    expect(role.length).toBeLessThanOrEqual(capOf('role'));
    expect(role).not.toContain('the habit "');
    expect(role).toContain("counsel's call is: ");
    // The same plan with a short name: it fits and is named.
    const short: Content = { ...long, ...stubContent([{ ...c, name: 'A short made-up habit' }]), depthProse: long.depthProse };
    const named = roleOf(plan, short);
    expect(named.length).toBeLessThanOrEqual(capOf('role'));
    expect(named).toContain('counsel\'s call about the habit "A short made-up habit" is: ');
  });
});

describe('the lengths', () => {
  test('the reveal of a point done in full is told as an aim and a limit side by side, the aim computed', () => {
    expect(wordsOf(targetOf(900))).toBe(115);
    const { system } = promptFor(base, 0, withExtra);
    const role = system.slice(0, system.indexOf('\n\nHabit: '));
    expect(role).toContain('  "reveal": "<aim for about 115 words; never more than 900 characters>" }');
    expect(role).not.toContain('(about 135 words)');
  });

  test('a "do less" reveal is told what it was', () => {
    for (const [name, c, depth, at] of [...KEEPING, ...NOT_AT_ALL]) {
      const role = promptFor(lessPlan(depth, at), at, c).system;
      expect(role, name).toContain('  "reveal": "<at most 300 characters>" }');
      expect(role, name).not.toContain('aim for about');
    }
  });

  // Task 49: a fact's text, and its reason, are given an aim beside the limit, where the situation's role has room for it.
  const AIM = (_field: string, limit: number) => `aim for about ${wordsOf(targetOf(limit))} words; never more than ${limit} characters`;
  const OLD = (limit: number) => `at most ${limit} characters (about ${wordsOf(limit)} words)`;
  const FACT_BOTH = `"text": "<the fact, ${AIM('text', 300)}>", "matters": true | false, "why": "<why it matters here, or why it does not, ${AIM('why', 300)}>"`;
  const FACT_TEXT_ONLY = `"text": "<the fact, ${AIM('text', 300)}>", "matters": true | false, "why": "<why it matters here, or why it does not, ${OLD(300)}>"`;
  const FACT_NEITHER = `"text": "<the fact, ${OLD(300)}>", "matters": true | false, "why": "<why it matters here, or why it does not, ${OLD(300)}>"`;

  test('the aim is computed from the limit, and both are told side by side where the role has room', () => {
    expect(wordsOf(targetOf(300))).toBe(35);
    expect(FACT_BOTH).toContain('"text": "<the fact, aim for about 35 words; never more than 300 characters>"');
    for (const plan of [base, { ...base, context: CONTEXT }, lessPlan(orchard)]) {
      const { system } = situationPrompt(plan, withExtra, ID);
      expect(system).toContain(FACT_BOTH);
      expect(system.length).toBeLessThanOrEqual(capOf('role') + capOf('card'));
    }
    // Only these two fields; the others keep what they were.
    const L = SITUATION_LIMITS;
    const { system } = situationPrompt(base, withExtra, ID);
    expect(system).toContain(`"question": "<the question a counsel would ask to learn this fact, at most ${L.factQuestion} characters>"`);
    expect(system).toContain(`"who_knows": "<who would know it, ${OLD(L.whoKnows)}>"`);
    expect(system).toContain(`"brief": "<the situation, as the learner sees it, ${OLD(L.brief)}>"`);
    expect(system.match(/aim for about/g)).toHaveLength(2);
  });

  /** A "do less" plan with the longest call line and a habit name of the length given: the role sits at the edge of its room. */
  function nearTheEdge(n: number) {
    const huge = (k: number) => `${'long words here '.repeat(Math.ceil(k / 16))}`.slice(0, k).trim();
    const at = (k: number, ch: string) => `${ch.repeat(k - 1)}.`;
    const c = habitCard({ id: 'big', words: ['alpha', 'beta'] });
    const name = huge(n);
    const content: Content = {
      ...stubContent([{ ...c, name }]),
      depthProse: () => ({ when: at(240, 'w'), instead: 'sign', insteadSays: at(200, 's'), does: at(240, 'd'), givesUp: at(240, 'g'), noteForLater: at(240, 'n') }),
    };
    const plan: GeneratePlan = { ...base, topics: [], anchor: 'big', level: 'supported', context: CONTEXT, targets: [{ habit: 'big', criterion: 'c1', reason: REASON.fits, depth: depthOf('concede', 'x') }], lenses: ['stakes'] };
    return { content, plan, name };
  }

  test('the aim is given only where it leaves the habit\'s name in the call line wherever the name fit without it; every role is within its room', () => {
    const seen = new Set<string>();
    const rows: string[] = [];
    for (let n = 2; n <= 80; n += 1) {
      const { content, plan, name } = nearTheEdge(n);
      const role = situationPrompt(plan, content, ID).system.split('\n\n')[0];
      const aims = (role.match(/aim for about/g) ?? []).length;
      const named = role.includes(`about the habit "${name}"`);
      expect(role.length, `n=${n}`).toBeLessThanOrEqual(capOf('role'));
      // What this role would have been with no aim at all (each aim is 15 longer than the words it replaces), and what the same role is with the name.
      const noAim = role.length - 15 * aims;
      const nameLength = ` about the habit "${name}"`.length;
      const todayNamed = named ? noAim <= capOf('role') : noAim + nameLength <= capOf('role');
      expect(named, `n=${n}: the name stays where it fit before`).toBe(todayNamed);
      expect(role.includes(FACT_BOTH) ? 2 : role.includes(FACT_TEXT_ONLY) ? 1 : role.includes(FACT_NEITHER) ? 0 : -1, `n=${n}`).toBe(aims);
      seen.add(`${named ? 'named' : 'bare'}/${aims}`);
      if (n % 10 === 0 || n === 2) rows.push(`${n}: ${role.length} ${named ? 'named' : 'bare'} aims ${aims}`);
    }
    console.info(`the situation's role near its edge (cap ${capOf('role')}): ${rows.join('; ')}; seen ${[...seen].sort().join(', ')}`);
    // The sweep reaches every outcome, so the guards below are tried: all three forms with the name, and the name left out as before.
    for (const want of ['named/2', 'named/1', 'named/0']) expect(seen.has(want), want).toBe(true);
  });

  test('"who knows" a fact is told in words beside its characters', () => {
    const L = SITUATION_LIMITS;
    expect(wordsOf(L.whoKnows)).toBe(15);
    const { system } = situationPrompt(base, withExtra, ID);
    expect(system).toContain(`"who_knows": "<who would know it, at most ${L.whoKnows} characters (about ${wordsOf(L.whoKnows)} words)>"`);
    // The fact's text and reason are told as aims now (Task 49); the other four are told in words beside their characters.
    expect(system.match(/\(about \d+ words\)/g)).toHaveLength(4);
  });
});
