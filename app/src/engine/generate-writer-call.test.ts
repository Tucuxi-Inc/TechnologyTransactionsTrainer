// What the writer of a "do less" scenario is told (Task 40): the point's reason rests on the circumstance the named fact tells, the
// situation's writer is told the call, and the brief and the message carry nothing of any tagged circumstance. Made-up statements on
// the test content only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { CONTEXT_POLES } from '@/content/context-poles';
import type { Context, Dimension } from '@/content/context-poles';
import type { DepthProse } from '@/content/depth';
import type { Content } from '@/content/load';
import type { PointDepth, QuestionWord } from '@/content/schema';
import { CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { habitCard, stubContent } from '@/engine/fixtures/stub-cards';
import {
  colleagueFor, CONTEXT_KEYS, generateScenario, LESS_KEYS, pointPrompt, situationFindings, situationFrom, situationPrompt,
} from '@/engine/generate';
import type { Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { ECHO_RUN } from '@/engine/generate-checks';
import { decidingFact, NOT_CARRIED } from '@/engine/generate-shape';
import type { GeneratePlan, Target } from '@/engine/picker';
import { REASON } from '@/engine/picker';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import pin from '@/engine/fixtures/situation-before-context.json';
import pointPin from '@/engine/fixtures/point-before-depth.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const fixturePoints = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const clone = <T,>(x: T): T => structuredClone(x);
const ID = 'g-157';
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

const ORCHARD = 'zq42orchard'; // concede, sign, leverage ours_weak
const FERRY = 'zq41ferry'; // lightly, no tag
const HOLD = 'zq90hold';
const ESCALATE = 'zq91escalate';
const EXTRA: Record<string, DepthProse> = {
  [HOLD]: { when: 'The made-up buyer will reopen every term if this one moves', instead: 'hold_firm', insteadSays: 'Keeps the clause as drafted', givesUp: 'A quicker close', noteForLater: 'Watch whether the buyer asks again' },
  [ESCALATE]: { when: 'The made-up exposure is larger than counsel may accept alone', instead: 'escalate', insteadSays: 'Names it to the finance lead', givesUp: 'Some speed', noteForLater: 'Record who decided' },
};
const withExtra: Content = { ...content, depthProse: (id: string) => EXTRA[id] ?? content.depthProse!(id) };
const proseAs = (id: string, instead: 'trade' | 'accept' | 'sign' | 'do_not_raise', c: Content = withExtra): Content => ({ ...c, depthProse: (x: string) => (x === id ? { ...c.depthProse!(x)!, instead } : c.depthProse!(x)) });
const proseOf = (id: string) => withExtra.depthProse!(id)!;

const base = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
type Depth = NonNullable<Target['depth']>;
const orchard: Depth = { level: 'concede', statement: ORCHARD, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const ferry: Depth = { level: 'lightly', statement: FERRY, tags: [], call: 'model', detail: 'model', placed: false };
const kiln: Depth = { level: 'go_ahead', statement: 'zq43kiln', tags: [{ dimension: 'time', pole: 'short' }], call: 'expert', detail: 'expert', placed: false };
const weir: Depth = { level: 'defer', statement: 'zq47weir', tags: [{ dimension: 'time', pole: 'short' }], call: 'expert', detail: 'confirmed', placed: false, detailReworded: true };
const hold: Depth = { level: 'hold', statement: HOLD, tags: [], call: 'expert', detail: 'expert', placed: false };
const escalate: Depth = { level: 'escalate', statement: ESCALATE, tags: [], call: 'expert', detail: 'model', placed: false };
const KINDS: [PointDepth['level'], Depth, number][] = [['concede', orchard, 1], ['go_ahead', kiln, 1], ['lightly', ferry, 1], ['defer', weir, 0], ['hold', hold, 1], ['escalate', escalate, 1]];

function lessPlan(depth: Depth | undefined, level: GeneratePlan['level'] = 'supported', extra: Partial<GeneratePlan> = {}, at = 1): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === at && depth ? { ...t, depth } : { ...t }));
  return { ...base, level, targets, context: CONTEXT, ...extra };
}
const tagOf = (d: Dimension) => ({ dimension: d, pole: CONTEXT_POLES[d][0] }) as Depth['tags'][number];

/** Every question word the app can name as the deciding fact: `FACT_FOR` and the untagged rule (`untaggedFact`) never name "where". */
const WORDS_ASKED: QuestionWord[] = ['what', 'when', 'why', 'how', 'who'];
const situation = pointPin.situation as unknown as Situation;
const named = (word: QuestionWord): Situation => ({ ...situation, deciding: word });
const promptFor = (plan: GeneratePlan, i: number, s: Situation, c: Content = withExtra) => pointPrompt({ plan, content: c, situation: s, index: i, earlier: [] });
/** The rules of a "do less" point's role, one to a line. */
const rulesOf = (system: string) => system.split('Rules:\n')[1].split('\n\n')[0].split('\n');

const SECOND_TODAY = '"second" is the reason: what in this situation makes that the call.';
const secondAbout = (word: string) => `"second" is the reason: how what the ${word} fact tells makes that the call.`;
const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

/** The longest card the schema allows and a statement of each kind with every field at its cap (the room test of generate-less.test.ts). */
function longest() {
  const huge = (n: number) => `${'long words here '.repeat(Math.ceil(n / 16))}`.slice(0, n);
  const c = habitCard({ id: 'big', words: ['alpha', 'beta'] });
  const card = {
    ...c, name: huge(400), one_line: huge(3000), when_to_use: [huge(3000)],
    question_stems: { who: Array.from({ length: 5 }, () => `${huge(899)}?`), what: Array.from({ length: 5 }, () => `${huge(899)}?`) },
    criteria: c.criteria.map((x) => ({ ...x, statement: huge(3000), nudge: huge(3000), smaller_steps: [huge(3000), huge(3000)] })),
  };
  const stub = stubContent([card]);
  const at = (n: number, ch: string) => `${ch.repeat(n - 1)}.`;
  const words: Record<string, DepthProse> = {
    lightly: { when: at(240, 'w'), does: at(240, 'd') },
    ...Object.fromEntries((['concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const).map((k) => [k, {
      when: at(240, 'w'), instead: ({ concede: 'sign', go_ahead: 'proceed', defer: 'defer', hold: 'hold_firm', escalate: 'escalate' } as const)[k],
      insteadSays: at(80, 's'), givesUp: at(240, 'g'), noteForLater: at(240, 'n'),
    }])),
  };
  const c2: Content = { ...stub, depthProse: (id: string) => words[id] ?? null };
  const fact = { question: huge(200), text: huge(300), matters: true, why: huge(300), who_knows: huge(120) };
  const s: Situation = { ...clone(situation), title: huge(120), ask: { name: huge(60), role: huge(80), text: huge(440) }, brief: huge(900), facts: { who: fact, what: fact, when: fact, where: fact, why: fact, how: fact } };
  const planFor = (kind: PointDepth['level']): GeneratePlan => ({
    ...base, topics: [], lenses: ['stakes'], anchor: 'big', context: CONTEXT,
    targets: [{ habit: 'big', criterion: 'c1', reason: REASON.fits, depth: { level: kind, statement: kind, tags: [], call: 'expert', detail: 'expert', placed: false } }],
  });
  return { c2, s, planFor };
}

describe("a \"do less\" point's reason notice rests on the circumstance the named fact tells", () => {
  test('on a "do less" point with a named fact the writer is told the reason rests on what that fact tells, and the prompt fits its cap', () => {
    for (const [kind, depth, at] of KINDS) {
      for (const word of WORDS_ASKED) {
        const { system } = promptFor(lessPlan(depth, 'supported', {}, at), at, named(word));
        const rules = rulesOf(system);
        expect(rules, `${kind} ${word}`).toHaveLength(11);
        expect(rules[6], `${kind} ${word}`).toBe(`7. ${secondAbout(word)}`);
        expect(system, `${kind} ${word}`).not.toContain(SECOND_TODAY);
        // The other rules are what they were.
        const today = rulesOf(promptFor(lessPlan(depth, 'supported', {}, at), at, situation).system);
        expect(rules.filter((_, i) => i !== 6 && i !== 5), `${kind} ${word}`).toEqual(today.filter((_, i) => i !== 6 && i !== 5));
        // Rule 6 differs in its last sentence only: a role with a named fact is longer by rule 7's words, and may not have room for the longer form (Task 47).
        const first = (r: string) => r.slice(0, r.indexOf(' Do not repeat'));
        expect(first(rules[5]), `${kind} ${word}`).toBe(first(today[5]));
      }
    }
    // At the longest card and every field at its cap, for every kind and each of the five words the app can name.
    const { c2, s, planFor } = longest();
    const sizes: string[] = [];
    const kindsOf: [string, Content, (p: GeneratePlan) => GeneratePlan][] = [
      ...(['lightly', 'concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const).map((k): [string, Content, (p: GeneratePlan) => GeneratePlan] => [k, c2, (p) => p]),
      ...(['trade', 'accept'] as const).map((instead): [string, Content, (p: GeneratePlan) => GeneratePlan] => [
        `${instead} (keeps something)`, { ...c2, depthProse: (id: string) => (id === 'concede' ? { ...c2.depthProse!(id)!, instead } : c2.depthProse!(id)) },
        (p) => (instead === 'accept' ? { ...p, targets: [{ ...p.targets[0], depth: { ...p.targets[0].depth!, keepsAnAsk: true as const } }] } : p),
      ]),
    ];
    for (const [label, c, adjust] of kindsOf) {
      const kind = label.startsWith('trade') || label.startsWith('accept') ? 'concede' : (label as PointDepth['level']);
      for (const word of WORDS_ASKED) {
        const pp = pointPrompt({ plan: adjust(planFor(kind)), content: c, situation: { ...s, deciding: word }, index: 0, earlier: [] });
        const role = pp.system.slice(0, pp.system.indexOf('\n\nHabit: '));
        expect(role, `${label} ${word}`).toContain(secondAbout(word));
        expect(role.length, `${label} ${word}`).toBeLessThanOrEqual(capOf('role'));
        if (word === 'what' || word === 'when') sizes.push(`${label}/${word}: ${role.length}`);
      }
    }
    console.info(`the "do less" point prompt's role with the new rule 7 (cap ${capOf('role')}): ${sizes.join('; ')}`);
  });

  test('with no named fact the line is what it was', async () => {
    for (const [kind, depth, at] of KINDS) {
      const rules = rulesOf(promptFor(lessPlan(depth, 'supported', {}, at), at, situation).system);
      expect(rules[6], kind).toBe(`7. ${SECOND_TODAY}`);
    }
    expect(LESS_KEYS.second).toBe(SECOND_TODAY);
    // Through the whole run: the fact path names a fact and the point's writer is told it; the brief path (the Guided level, or a situation
    // written after the fall-back) names none and the writer is told what it always was.
    const points = fixturePoints.map((p, i) => (i === 1 ? { ...p, reveal: "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here." } : p));
    const script = (): ScriptEntry[] => [
      { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } }, { purpose: 'generate_scenario', reply },
      // In the plan's order (Task 63): the "do less" point is the plan's second, and the second point asked for.
      ...points.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
    ];
    const second = async (plan: GeneratePlan) => {
      const sp = new ScriptedProvider(script());
      const out = await generateScenario(sp, plan, withExtra, ID);
      expect(out.ok).toBe(true);
      return rulesOf(sp.calls.filter((c) => c.purpose === 'generate_point')[1].system)[6];
    };
    const fact = lessPlan(orchard, 'supported');
    expect(decidingFact(fact)).toBe('why');
    expect(await second(fact)).toBe(`7. ${secondAbout('why')}`);
    expect(await second(lessPlan(orchard, 'guided'))).toBe(`7. ${SECOND_TODAY}`);
    expect(await second(lessPlan(orchard, 'supported', { decidingIn: 'brief' }))).toBe(`7. ${SECOND_TODAY}`);
  });
});

describe('the situation\'s writer is told the call', () => {
  const END = " The good points, each fact's reason and the changed fact's reason agree with it. The brief and the colleague's message do not state it.";
  // The call is said to be about the habit it is for, by the card's name (Task 47), where the role has room for it.
  const HABIT = withExtra.habit(base.targets[1].habit).name;
  const lineOf = (call: string, keepsNothing: boolean, named = true) => `At the point this situation is built for, counsel's call${named ? ` about the habit "${HABIT}"` : ''} is: ${call}.${keepsNothing ? ' Nothing is asked for.' : ''}${END}`;
  // The call is told in the role (the system text's first part); nothing of it is in the scenario slot.
  const userOf = (plan: GeneratePlan, c: Content = withExtra) => situationPrompt(plan, c, ID).system;
  const roleOf = (plan: GeneratePlan, c: Content = withExtra) => situationPrompt(plan, c, ID).system.split('\n\n')[0];
  const MARK = "At the point this situation is built for, counsel's call";

  test('the situation\'s writer is told the call, with "nothing is asked for" only where the statement keeps nothing, and a plan with no "do less" point is told nothing', () => {
    const o = proseOf(ORCHARD);
    // Keeps nothing: sign and do_not_raise (and a marked sign), on either path.
    for (const [label, c] of [['sign', withExtra], ['do_not_raise', proseAs(ORCHARD, 'do_not_raise')], ['accept, unmarked', proseAs(ORCHARD, 'accept')]] as const) {
      for (const level of ['supported', 'guided'] as const) {
        const user = userOf(lessPlan(orchard, level), c);
        expect(count(user, MARK), `${label} ${level}`).toBe(1);
        expect(roleOf(lessPlan(orchard, level), c), `${label} ${level}`).toContain(lineOf(o.insteadSays!, true));
        expect(situationPrompt(lessPlan(orchard, level), c, ID).user, `${label} ${level}`).not.toContain(MARK);
      }
    }
    // Keeps something: trade, accept with the file's mark, and every lightly: no such sentence, the rest the same.
    for (const [label, c, depth, call] of [
      ['trade', proseAs(ORCHARD, 'trade'), orchard, o.insteadSays!],
      ['accept, marked', proseAs(ORCHARD, 'accept'), { ...orchard, keepsAnAsk: true as const }, o.insteadSays!],
      ['lightly', withExtra, ferry, proseOf(FERRY).does!],
    ] as const) {
      const user = userOf(lessPlan(depth), c);
      expect(user, label).toContain(lineOf(call, false));
      expect(user, label).not.toContain('Nothing is asked for.');
    }
    // After the deciding fact's line, which the role says where a fact is named, and last in the role.
    const supported = roleOf(lessPlan(orchard));
    expect(supported.indexOf(MARK)).toBeGreaterThan(supported.indexOf('the app marks it as the one that matters most'));
    expect(supported.endsWith(lineOf(o.insteadSays!, true))).toBe(true);
    // No other plan is told: no "do less" target, with a context or without, and a flip alone.
    for (const plan of [lessPlan(undefined), base, lessPlan(undefined, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } })]) {
      const t = situationPrompt(plan, withExtra, ID);
      expect(`${t.system}\n${t.user}`).not.toContain(MARK);
      expect(`${t.system}\n${t.user}`).not.toContain('Nothing is asked for');
    }
    // The call is cut as the prompt cuts a statement's text (`fit`, with the usual mark), at 160 characters, for every kind of call.
    const longCall = `Signs the cooperative form ${'as it stands '.repeat(20)}and nothing else`;
    const longer: Content = { ...withExtra, depthProse: (id: string) => (id === ORCHARD ? { ...o, insteadSays: longCall } : withExtra.depthProse!(id)) };
    const cutUser = userOf(lessPlan(orchard), longer);
    const told = /counsel's call about the habit ".*?" is: (.*?)\. Nothing is asked for\./.exec(cutUser)![1];
    expect(told.length).toBeLessThan(longCall.length);
    expect(told.length).toBeLessThanOrEqual(160);
    expect(told.endsWith('…')).toBe(true);
    expect(longCall.startsWith(told.slice(0, -1).trimEnd())).toBe(true);
  });

  test('"Nothing is asked for." is told to the situation\'s writer for sign, do_not_raise and an accept that keeps nothing', () => {
    for (const [label, c] of [['sign', withExtra], ['do_not_raise', proseAs(ORCHARD, 'do_not_raise')], ['accept, unmarked', proseAs(ORCHARD, 'accept')]] as const) {
      for (const level of ['supported', 'guided'] as const) {
        expect(roleOf(lessPlan(orchard, level), c), `${label} ${level}`).toContain(' Nothing is asked for. The good points');
      }
    }
  });

  test('it is not told for trade, a marked accept, lightly, go_ahead, defer, hold or escalate', () => {
    const cases: [string, Content, Depth, number][] = [
      ['trade', proseAs(ORCHARD, 'trade'), orchard, 1],
      ['accept, marked', proseAs(ORCHARD, 'accept'), { ...orchard, keepsAnAsk: true }, 1],
      ['lightly', withExtra, ferry, 1],
      ...KINDS.filter(([k]) => ['go_ahead', 'defer', 'hold', 'escalate'].includes(k)).map(([k, d, at]): [string, Content, Depth, number] => [k, withExtra, d, at]),
    ];
    for (const [label, c, depth, at] of cases) {
      for (const level of ['supported', 'guided'] as const) {
        const role = roleOf(lessPlan(depth, level, {}, at), c);
        expect(role, `${label} ${level}`).toContain(`counsel's call about the habit "${c.habit(lessPlan(depth, level, {}, at).targets[at].habit).name}" is: `);
        expect(role, `${label} ${level}`).not.toContain('Nothing is asked for');
      }
    }
  });

  test('a call whose last character is a full stop is not given two', () => {
    const o = proseOf(ORCHARD);
    const c: Content = { ...withExtra, depthProse: (id: string) => (id === ORCHARD ? { ...o, insteadSays: 'Signs the cooperative form as it stands.' } : withExtra.depthProse!(id)) };
    const user = userOf(lessPlan(orchard), c);
    expect(user).toContain(`counsel's call about the habit "${HABIT}" is: Signs the cooperative form as it stands. Nothing is asked for.`);
    expect(user).not.toContain('stands..');
  });

  test('the budget: the situation prompt fits at the longest statement words, the longest call and three rows, on every path', () => {
    const at = (n: number, ch: string) => `${ch.repeat(n - 1)}.`;
    const ALL: Dimension[] = ['leverage', 'watching', 'relationship'];
    const long: Content = { ...withExtra, depthProse: (id: string) => (id === ORCHARD ? { when: at(240, 'w'), instead: 'sign', insteadSays: at(200, 's'), does: at(240, 'd'), givesUp: at(240, 'g'), noteForLater: at(240, 'n') } : withExtra.depthProse!(id)) };
    const sizes: string[] = [];
    // The plain path (Guided), the deciding path, the fall-back to the brief; a "lightly" call too (its words are cut the same).
    for (const [label, level, extra, kind] of [
      ['plain', 'guided', {}, 'concede'], ['deciding', 'supported', {}, 'concede'], ['fall-back', 'supported', { decidingIn: 'brief' as const }, 'concede'], ['deciding, lightly', 'supported', {}, 'lightly'],
    ] as const) {
      const plan = lessPlan({ ...orchard, level: kind, tags: ALL.map(tagOf) }, level, extra);
      const t = situationPrompt(plan, long, ID);
      const role = t.system.split('\n\n')[0];
      // Cut to 160 characters: 159 and the mark.
      const call = `${(kind === 'lightly' ? 'd' : 's').repeat(159)}…`;
      // The habit's name is in the line where the role has room for it, and only there (Task 47).
      const addsName = ` about the habit "${HABIT}"`.length;
      const named = role.includes(lineOf(call, kind !== 'lightly'));
      if (named) expect(role.length, label).toBeLessThanOrEqual(capOf('role'));
      else {
        expect(role, label).toContain(lineOf(call, kind !== 'lightly', false));
        expect(role.length + addsName, label).toBeGreaterThan(capOf('role'));
      }
      expect(role.length, label).toBeLessThanOrEqual(capOf('role'));
      sizes.push(`${label}: role ${role.length} (${named ? 'habit named' : 'habit left out'}, ${addsName} more with it), scenario ${t.user.length - 'SCENARIO\n'.length}`);
      if (level === 'supported' && Object.keys(extra).length === 0 && kind === 'concede') for (const d of ALL) expect(t.user).toContain(NOT_CARRIED[d]);
    }
    console.info(`the situation prompt, longest statement and call, three rows (role cap ${capOf('role')}, scenario room ${roomOf('scenario', ['point'])}): ${sizes.join('; ')}`);
  });
});

describe('a brief or a message that states the call is refused', () => {
  const o = proseOf(ORCHARD);
  const colleague = colleagueFor(ID);
  const situationOf = (r: SituationReply, word: QuestionWord | null) => situationFrom(r, colleague, base.dealType, word).situation;
  const SAYS = 'states the call; show the situation and leave the call to the learner';
  const refusals = (s: Situation, plan: GeneratePlan, c: Content = withExtra) => situationFindings(s, plan, c, ID).filter((f) => f.says === SAYS);
  const words = o.insteadSays!.split(/\s+/);
  const copied = words.slice(0, ECHO_RUN).join(' ');

  test('a brief or a message that repeats the call\'s words is refused', () => {
    for (const level of ['guided', 'supported'] as const) {
      const plan = lessPlan(orchard, level);
      const s = situationOf(clone(reply), level === 'supported' ? 'why' : null);
      expect(refusals(s, plan), `${level} untouched`).toEqual([]);
      const forBrief = { ...s, brief: `${s.brief} ${copied}.` };
      const forAsk = { ...s, ask: { ...s.ask, text: `${s.ask.text} ${copied}.` } };
      expect(refusals(forBrief, plan).map((f) => f.path), level).toEqual(['brief']);
      expect(refusals(forAsk, plan).map((f) => f.path), level).toEqual(['ask.text']);
      // The line told to the model carries no words of the call.
      expect(refusals(forBrief, plan)[0].says).toBe(SAYS);
      expect(refusals(forBrief, plan)[0].problem).toContain('states the call');
      // Five words in a row are not an echo; a paraphrase passes.
      expect(refusals({ ...s, brief: `${s.brief} ${words.slice(0, ECHO_RUN - 1).join(' ')}.` }, plan), level).toEqual([]);
      expect(refusals({ ...s, brief: `${s.brief} Ingrid will sign the cooperative's own paper, whatever it holds.` }, plan), level).toEqual([]);
    }
    // A plan with no "do less" point never refuses on a call, whatever the text holds.
    const none = lessPlan(undefined, 'supported');
    const s = situationOf(clone(reply), null);
    expect(refusals({ ...s, brief: `${s.brief} ${copied}.` }, none)).toEqual([]);
    // The call of a "lightly" statement is its `does`, the same way.
    const ferryWords = proseOf(FERRY).does!.split(/\s+/).slice(0, ECHO_RUN).join(' ');
    expect(refusals({ ...s, brief: `${s.brief} ${ferryWords}.` }, lessPlan(ferry, 'guided'))).toHaveLength(1);
  });

  test('only the words the writer was given count: a call cut in the prompt is held to its cut', () => {
    const longCall = 'Signs the cooperative form as it stands today, whatever the cooperative asks of us this season, and moves on to the next matter that is open; it will not be raised again with them before the renewal next year comes round';
    const c: Content = { ...withExtra, depthProse: (id: string) => (id === ORCHARD ? { ...o, insteadSays: longCall } : withExtra.depthProse!(id)) };
    const plan = lessPlan(orchard, 'guided');
    const s = situationOf(clone(reply), null);
    const tail = longCall.split(/\s+/).slice(-ECHO_RUN).join(' ');
    expect(refusals({ ...s, brief: `${s.brief} ${tail}.` }, plan, c)).toEqual([]);
    expect(refusals({ ...s, brief: `${s.brief} ${longCall.split(/\s+/).slice(0, ECHO_RUN).join(' ')}.` }, plan, c)).toHaveLength(1);
  });
});

describe('the rows of every tagged dimension are said', () => {
  const userOf = (plan: GeneratePlan) => situationPrompt(plan, withExtra, ID).user;
  const row = (d: Dimension) => NOT_CARRIED[d];
  const LEAD = CONTEXT_KEYS.notCarried;

  test('the rows of every tagged dimension are said, one, two and three tags', () => {
    const one = userOf(lessPlan({ ...orchard, tags: [tagOf('leverage')] }));
    expect(count(one, LEAD)).toBe(1);
    expect(one).toContain(`${LEAD}${row('leverage')}.`);
    const two = userOf(lessPlan({ ...orchard, tags: [tagOf('leverage'), tagOf('resources')] }));
    expect(count(two, LEAD)).toBe(1);
    expect(two).toContain(`${LEAD}${row('leverage')}; ${row('resources')}.`);
    const three = userOf(lessPlan({ ...orchard, tags: [tagOf('leverage'), tagOf('resources'), tagOf('reversibility')] }));
    expect(count(three, LEAD)).toBe(1);
    expect(three).toContain(`${LEAD}${row('leverage')}; ${row('resources')}; ${row('reversibility')}.`);
    expect(three).not.toContain(', and nothing of');
    // Every row is said once, whatever the order of the tags; a dimension that is not tagged is not said.
    for (const d of Object.keys(CONTEXT_POLES) as Dimension[]) {
      expect(count(three, row(d)), d).toBe(['leverage', 'resources', 'reversibility'].includes(d) ? 1 : 0);
    }
    // A flip's dimension is first, then the tags, each once; three at most.
    const flipped = userOf(lessPlan({ ...orchard, tags: [tagOf('leverage'), tagOf('resources')] }, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } }));
    expect(flipped).toContain(`${LEAD}${row('time')}; ${row('leverage')}; ${row('resources')}.`);
    const four = userOf(lessPlan({ ...orchard, tags: [tagOf('leverage'), tagOf('resources'), tagOf('stakes')] }, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } }));
    expect(four).toContain(`${LEAD}${row('time')}; ${row('leverage')}; ${row('resources')}.`);
    expect(four).not.toContain(row('stakes'));
    // A statement with no tag, and no flip, says none.
    expect(userOf(lessPlan(ferry))).not.toContain(LEAD);
  });

  test('a flip alone and a plan on the brief path say what they said', () => {
    const flipped = userOf(lessPlan(undefined, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } }));
    expect(flipped).toContain(`${LEAD}${row('time')}.`);
    expect(userOf(lessPlan(orchard, 'guided'))).not.toContain(LEAD);
    expect(userOf(lessPlan({ ...orchard, tags: [tagOf('leverage'), tagOf('resources')] }, 'supported', { decidingIn: 'brief' }))).not.toContain(LEAD);
  });
});
