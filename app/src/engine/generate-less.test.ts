// A point where an experienced counsel does less than the whole habit, written from the statement the plan's target names:
// what the writer is told, what the device refuses, what is stored, and the room it takes. Test content and made-up plans only.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import type { DepthProse } from '@/content/depth';
import type { Content } from '@/content/load';
import { PointDepthSchema } from '@/content/schema';
import type { PointDepth } from '@/content/schema';
import { CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { habitCard, stubContent } from '@/engine/fixtures/stub-cards';
import {
  assembleScenario, feedback, FEEDBACK_HEAD, generatedProblems, generateScenario, LESS_KEYS, lessEarlierLine, pointFindings, pointPrompt, POINT_KEYS, REASK_HEAD, SHOWN_LEAD,
  THIRD_BY_KIND, WrittenPointSchema,
} from '@/engine/generate';
import { withoutCriterion } from '@/engine/fixtures/without-criterion';
import { inWritingOrder } from '@/engine/fixtures/writing-order';
import { situationPrompt } from '@/engine/generate';
import * as generateModule from '@/engine/generate';
import type { Attempt, Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { LESS_REVEAL_MAX, TIPS_SAYS } from '@/engine/generate-checks';
import { decidingFact } from '@/engine/generate-shape';
import { depthBlockOf, tipsTheCall } from '@/engine/less-point';
import { wordsOf } from '@/engine/shorten';
import type { GeneratePlan, Target } from '@/engine/picker';
import { REASON } from '@/engine/picker';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import type { Provider, StructuredRequest } from '@/provider/types';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import pin from '@/engine/fixtures/point-before-depth.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const fixturePoints = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const clone = <T,>(x: T): T => structuredClone(x);
const ID = 'g-157';
/** The clash check's reply that passes the situation (Task 69): asked once after the situation on a plan with a "do less" point. */
const CLASH_PASS: ScriptEntry = { purpose: 'clash_check', reply: { verdict: 'pass', clash: '', where: '' } };
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

/** Made-up statements of the test content's orchestration file. */
const ORCHARD = 'zq42orchard'; // why-now, concede (sign), the expert's
const KILN = 'zq43kiln'; // why-now, go ahead (proceed), the expert's
const FERRY = 'zq41ferry'; // why-now, lightly, a model's
const WEIR = 'zq47weir'; // who-else-is-affected, defer, the expert's call with a model's detail he reworded and confirmed
const KITE = 'zq46kite'; // offer-a-yes-if, lightly, a model's he reworded and confirmed
const BRIDGE = 'zq45bridge'; // who-else-is-affected, in full
const proseOf = (id: string) => content.depthProse!(id)!;

/** Two made-up statements for the kinds the test file has none of, served beside the file's own. */
const HOLD = 'zq90hold';
const ESCALATE = 'zq91escalate';
const EXTRA: Record<string, DepthProse> = {
  [HOLD]: { when: 'The made-up buyer will reopen every term if this one moves', instead: 'hold_firm', insteadSays: 'Keeps the clause as drafted', givesUp: 'A quicker close', noteForLater: 'Watch whether the buyer asks again' },
  [ESCALATE]: { when: 'The made-up exposure is larger than counsel may accept alone', instead: 'escalate', insteadSays: 'Names it to the finance lead', givesUp: 'Some speed', noteForLater: 'Record who decided' },
};
const withExtra: Content = { ...content, depthProse: (id: string) => EXTRA[id] ?? content.depthProse!(id) };
/** The same content with one statement's move changed, to the moves of a statement that keeps something or that does not. */
const proseAs = (id: string, instead: 'trade' | 'accept' | 'sign' | 'do_not_raise'): Content => ({ ...withExtra, depthProse: (x: string) => (x === id ? { ...withExtra.depthProse!(x)!, instead } : withExtra.depthProse!(x)) });

const base = situationPin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };

type Depth = NonNullable<Target['depth']>;
const orchard: Depth = { level: 'concede', statement: ORCHARD, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const kiln: Depth = { level: 'go_ahead', statement: KILN, tags: [{ dimension: 'time', pole: 'short' }], call: 'expert', detail: 'expert', placed: false };
const ferry: Depth = { level: 'lightly', statement: FERRY, tags: [], call: 'model', detail: 'model', placed: false };
const weir: Depth = { level: 'defer', statement: WEIR, tags: [{ dimension: 'time', pole: 'short' }], call: 'expert', detail: 'confirmed', placed: false, detailReworded: true };
const kite: Depth = { level: 'lightly', statement: KITE, tags: [{ dimension: 'stakes', pole: 'low' }], call: 'confirmed', detail: 'confirmed', placed: true, reworded: true };
const hold: Depth = { level: 'hold', statement: HOLD, tags: [], call: 'expert', detail: 'expert', placed: false };
const escalate: Depth = { level: 'escalate', statement: ESCALATE, tags: [], call: 'expert', detail: 'model', placed: false };
/** One "do less" target of each kind, on why-now (the plan's second target) unless its statement is another habit's. */
const KINDS: [PointDepth['level'], Depth, number][] = [['concede', orchard, 1], ['go_ahead', kiln, 1], ['lightly', ferry, 1], ['defer', weir, 0], ['hold', hold, 1], ['escalate', escalate, 1]];

/** The base plan with a context, target `at` carrying `depth`, at `level`. */
function lessPlan(depth: Depth | undefined, at = 1, level: GeneratePlan['level'] = 'guided', extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === at && depth ? { ...t, depth } : { ...t }));
  return { ...base, level, targets, context: CONTEXT, ...extra };
}
const situation = pin.situation as unknown as Situation;
const earlierFor = (i: number) => fixturePoints.slice(0, i).map((p) => p.question);
const promptFor = (plan: GeneratePlan, i: number, c: Content = withExtra) => pointPrompt({ plan, content: c, situation, index: i, earlier: earlierFor(i) });

/** The fixture's points, with the one at `at` written as a "do less" point's: three notices and a reveal that is the reason here. */
const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";
function scripted(at = 1): WrittenPoint[] {
  return fixturePoints.map((p, i) => (i === at ? { ...p, reveal: REASON_HERE } : p));
}
/** The fit call a plan with a statement that does less is first asked: the answer is the plan's own drawn deal type and topic, so the plan stands. */
const fitDrawn = (): ScriptEntry => ({ purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } });
// The script is in the order of writing, the plan's own (Task 63).
const good = (at = 1, r: unknown = reply): ScriptEntry[] => [fitDrawn(), { purpose: 'generate_scenario', reply: r }, ...inWritingOrder(lessPlan(orchard, at), scripted(at)).map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x }))];

/** A provider that keeps each structured request it is sent. */
function capturing(script: ScriptEntry[]): { p: Provider; reqs: StructuredRequest<unknown>[] } {
  const s = new ScriptedProvider(script);
  const reqs: StructuredRequest<unknown>[] = [];
  const p: Provider = {
    id: s.id, model: s.model, listModels: () => s.listModels(), text: (r) => s.text(r),
    structured: <T,>(r: StructuredRequest<T>) => (reqs.push(r as StructuredRequest<unknown>), s.structured(r)),
  };
  return { p, reqs };
}

describe('a point done in full is what it was', () => {
  test('the prompt for a point done in full is what it was', async () => {
    // Pinned from the code before this task, for the plan with no context and for each target without depth of a plan that has one.
    for (let i = 0; i < 3; i++) {
      expect(promptFor(base, i), `base ${i}`).toEqual((pin.prompts as Record<string, unknown>)[`guided|${i}`]);
      // The other points of a plan with a "do less" target: a point shown before it is the pin itself (Task 60: told nothing of it); a point shown after it
      // is the pin with one line more (Task 54), the call's. The exact line is pinned in generate-level-pin.test.ts; here, the pin is what is left with it taken off.
      if (i !== 1) {
        const got = promptFor(lessPlan(orchard), i);
        const lines = got.user.split('\n').filter((l) => l.startsWith('Another point of this session') || l.startsWith('An earlier point of this session settled "'));
        if (i < 1) {
          expect(lines, `less plan ${i}`).toHaveLength(0);
          expect(got, `less plan ${i}`).toEqual((pin.prompts as Record<string, unknown>)[`guided|${i}`]);
          continue;
        }
        expect(lines, `less plan ${i}`).toHaveLength(1);
        expect(lines[0].startsWith('An earlier point'), `less plan ${i}`).toBe(true);
        expect({ system: got.system, user: got.user.split('\n').filter((l) => l !== lines[0]).join('\n') }, `less plan ${i}`).toEqual((pin.prompts as Record<string, unknown>)[`guided|${i}`]);
      }
    }
    expect(z.toJSONSchema(WrittenPointSchema)).toEqual(pin.schema);
    // The calls send the same text: a plan with no "do less" target.
    const { p, reqs } = capturing([{ purpose: 'generate_scenario', reply }, ...fixturePoints.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x }))]);
    const out = await generateScenario(p, base, content, ID);
    expect(out.ok).toBe(true);
    for (let i = 0; i < 3; i++) expect({ system: reqs[i + 1].system, user: reqs[i + 1].user }).toEqual((pin.prompts as Record<string, unknown>)[`guided|${i}`]);
    // None of the new words is in any of them.
    for (const v of Object.values(pin.prompts)) for (const [k, said] of Object.entries(LESS_KEYS)) if (k !== 'when' && k !== 'call') expect(`${v.system}\n${v.user}`, k).not.toContain(said);
  });

  test('no point prompt lends a slot any room: a "do less" card no longer needs the answer slot\'s', () => {
    // The card slot's own cap is the room, for a "do less" point as for a point in full (Round 3: the loan is removed).
    expect(Object.keys(generateModule)).not.toContain('pointLoans');
  });
});

describe('the prompt for a "do less" point', () => {
  test('the prompt for a "do less" point gives the call as decided and holds no other statement', () => {
    const { system, user } = promptFor(lessPlan(orchard), 1);
    const o = proseOf(ORCHARD);
    const block = [LESS_KEYS.decidedNot, `${LESS_KEYS.when}${o.when}`, `${LESS_KEYS.call}${o.insteadSays}`, `${LESS_KEYS.givesUp}${o.givesUp}`, `${LESS_KEYS.noteForLater}${o.noteForLater}`].join('\n');
    // After the card as it is, but for the criterion's line and the misses block (Tasks 50), set apart: a blank line, its own head, then the block (I-1).
    const whole = pin.prompts['guided|1'].system.split('\n\n').slice(1).join('\n\n').split('\n').filter((l) => !l.startsWith('This point practices:')).join('\n');
    // The card's own stems, as a point in full is shown them (Task 59).
    const card = whole.slice(0, whole.indexOf('\nWhat the mentor will say later'));
    expect(system).toContain(`${card}\n\n${LESS_KEYS.blockHead}\n${block}`);
    expect(system.endsWith(block)).toBe(true);
    expect(user).toBe(pin.prompts['guided|1'].user);
    // A content whose prose answers for every id with its own words: only the chosen statement's are in the prompt.
    const told = (id: string): DepthProse => ({ when: `Zebu ${id} words`, instead: 'sign', insteadSays: `Gnu ${id} says`, givesUp: `Ibex ${id} gives`, noteForLater: `Oryx ${id} notes`, does: `Yak ${id} does` });
    const answering: Content = { ...content, depthProse: told };
    const plan = lessPlan(orchard);
    plan.targets[0] = { ...plan.targets[0], ask: { basis: { statement: BRIDGE, call: 'expert', placed: false } } };
    const all = Object.values(promptFor(plan, 1, answering)).join('\n');
    for (const word of ['Zebu', 'Gnu', 'Ibex', 'Oryx']) expect(count(all, word), word).toBe(1);
    expect(all).not.toContain('Yak');
    // The chosen statement's own words here carry its id; no other id is in the prompt.
    for (const id of [BRIDGE, FERRY, KILN, WEIR, KITE]) expect(all, id).not.toContain(id);
    // On the test content's own prose: none of any other statement's words.
    const real = Object.values(promptFor(plan, 1, content)).join('\n');
    for (const habit of Object.values(content.depth())) {
      for (const e of habit) {
        if (e.id === ORCHARD) continue;
        const p = proseOf(e.id);
        for (const text of [p.when, p.does, p.insteadSays, p.givesUp, p.noteForLater]) if (text) expect(real, e.id).not.toContain(text);
      }
    }
  });

  test('each kind is told its call, the field its third names, and the rules for such a point', () => {
    for (const [kind, depth, at] of KINDS) {
      const { system, user } = promptFor(lessPlan(depth, at), at);
      const p = withExtra.depthProse!(depth.statement)!;
      expect(system, kind).toContain(`\n${kind === 'lightly' ? LESS_KEYS.decided : LESS_KEYS.decidedNot}\n${LESS_KEYS.when}${p.when}\n${LESS_KEYS.call}${kind === 'lightly' ? p.does : p.insteadSays}`);
      const has = (k: keyof typeof LESS_KEYS) => system.includes(LESS_KEYS[k]);
      expect([has('givesUp'), has('noteForLater'), has('accepted'), has('bringsBack')], kind).toEqual([kind === 'concede', kind === 'concede', kind === 'go_ahead', kind === 'defer']);
      if (kind === 'go_ahead') expect(system).toContain(`${LESS_KEYS.accepted}${p.givesUp}`);
      if (kind === 'defer') expect(system).toContain(`${LESS_KEYS.bringsBack}${p.noteForLater}`);
      // The rules: rule 1 is a point in full's, with the ruled line after it (Tasks 53 and 59); 6 to 8 the call, the reason and the kind's third; the label rule stays as 9.
      const rules = system.split('Rules:\n')[1].split('\n\n')[0].split('\n');
      expect(rules, kind).toHaveLength(11);
      expect(rules[0].endsWith(` ${LESS_KEYS.question}`), kind).toBe(true);
      expect(rules[0], kind).toContain(POINT_KEYS.leadIn);
      // Rule 6's last sentence: as it was where something is kept; where the call is not to do the habit at all, the call's words are not forbidden (generate-not-at-all.test.ts).
      expect(rules.slice(5, 8), kind).toEqual([`6. ${kind === 'lightly' ? `${LESS_KEYS.keeps} ${LESS_KEYS.keyOwn}` : `${LESS_KEYS.key} ${LESS_KEYS.keyOwnShort}`}`, `7. ${LESS_KEYS.second}`, `8. "third" is ${THIRD_BY_KIND[kind]}, in this situation. ${LESS_KEYS.required}`]);
      const today = pin.prompts['guided|0'].system.split('Rules:\n')[1].split('\n\n')[0].split('\n');
      expect(rules[8], kind).toBe(`9. ${today[7].slice(3)}`);
      expect(rules[9], kind).toBe(`10. ${LESS_KEYS.reveal}`);
      expect(rules[10], kind).toBe(`11. ${today[9].slice(4)}`);
      expect(rules.slice(1, 5), kind).toEqual(today.slice(1, 5));
      // The shape: "third" is not said to be optional, and the reveal is at most 300.
      expect(system, kind).not.toContain('"third" may be left out');
      expect(system, kind).toContain(`"reveal": "<at most ${LESS_REVEAL_MAX} characters>" }`);
      expect(system, kind).not.toContain('<at most 900 characters>');
      for (const key of Object.values(POINT_KEYS).filter((k) => k !== POINT_KEYS.earlier && k !== POINT_KEYS.key && k !== POINT_KEYS.further && k !== POINT_KEYS.reveal && k !== POINT_KEYS.written && k !== POINT_KEYS.misses)) expect(`${system}\n${user}`, `${kind} ${key}`).toContain(key);
      // The look-alike's written question is on its first point only (generate-context.test.ts).
      expect(`${system}\n${user}`, kind).not.toContain(POINT_KEYS.written);
    }
    expect(THIRD_BY_KIND).toEqual({
      lightly: 'what is given up, or what to watch for later', concede: 'what is given up, or what to watch for later', go_ahead: 'what is accepted by not doing it',
      defer: 'what would bring it back', hold: 'what would change that decision', escalate: 'who owns the risk and what they need to decide',
    });
  });

  /** Rule 6 of the prompt, and the whole prompt, for a target. */
  const ruleSix = (c: Content, depth: Depth, at = 1) => {
    const { system, user } = promptFor(lessPlan(depth, at), at, c);
    return { rule6: system.split('Rules:\n')[1].split('\n\n')[0].split('\n')[5], all: `${system}\n${user}` };
  };
  const KEEPING: [string, Content, Depth, number][] = [
    ['a model\'s lightly', withExtra, ferry, 1], ['a confirmed lightly', withExtra, kite, 0],
    ['trade', proseAs(ORCHARD, 'trade'), orchard, 1], ['accept with the mark', proseAs(ORCHARD, 'accept'), { ...orchard, keepsAnAsk: true }, 1],
  ];
  const NOT_KEEPING: [string, Content, Depth, number][] = [
    ['sign', withExtra, orchard, 1], ['sign, marked', proseAs(ORCHARD, 'sign'), { ...orchard, keepsAnAsk: true }, 1],
    ['do_not_raise', proseAs(ORCHARD, 'do_not_raise'), orchard, 1], ['do_not_raise, marked', proseAs(ORCHARD, 'do_not_raise'), { ...orchard, keepsAnAsk: true }, 1],
    ['accept, no mark', proseAs(ORCHARD, 'accept'), orchard, 1],
    ...KINDS.filter(([k]) => k !== 'concede' && k !== 'lightly').map(([k, d, at]): [string, Content, Depth, number] => [k, withExtra, d, at]),
  ];

  test('on a statement that keeps something rule 6 says what is still done and not the general line', () => {
    expect(LESS_KEYS.keeps).toBe('"key" names what is still done here, in this situation\'s own terms.');
    for (const [name, c, depth, at] of KEEPING) {
      const { rule6, all } = ruleSix(c, depth, at);
      expect(rule6, name).toBe(`6. ${LESS_KEYS.keeps} ${LESS_KEYS.keyOwn}`);
      expect(count(all, LESS_KEYS.keeps), name).toBe(1);
      expect(all, name).not.toContain(LESS_KEYS.key);
    }
  });

  test('on any other "do less" statement rule 6 says the call, and no longer forbids the call\'s words', () => {
    for (const [name, c, depth, at] of NOT_KEEPING) {
      const { rule6, all } = ruleSix(c, depth, at);
      expect(rule6, name).toBe(`6. ${LESS_KEYS.key} ${LESS_KEYS.keyOwnShort}`);
      expect(all, name).not.toContain(LESS_KEYS.keeps);
      expect(all, name).not.toContain(LESS_KEYS.keyOwn);
    }
    // A point done in full is never told it.
    expect(promptFor(base, 1).system).not.toContain(LESS_KEYS.keeps);
  });

  test('a statement whose words the content does not hold, or whose words lack what its kind needs, cannot be written, and no call is made', async () => {
    const lacking: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { when: proseOf(ORCHARD).when } : content.depthProse!(id)) };
    const none: Content = { ...content, depthProse: (id: string) => (id === BRIDGE ? null : content.depthProse!(id)) };
    const withBasis = lessPlan(orchard);
    withBasis.targets[0] = { ...withBasis.targets[0], ask: { basis: { statement: BRIDGE, call: 'expert', placed: false } } };
    for (const [c, plan, id] of [[lacking, lessPlan(orchard), ORCHARD], [none, withBasis, BRIDGE]] as const) {
      const sp = new ScriptedProvider(good());
      const out = await generateScenario(sp, plan, c, ID);
      expect(!out.ok && out.reason, id).toBe('unusable');
      expect(!out.ok && out.message, id).toContain(id);
      expect(sp.calls, id).toEqual([]);
    }
    // A target whose kind is not the kind of its statement's move (concede on a statement that goes ahead): refused, with no
    // call, naming the statement and the first problem (M-4).
    const sp0 = new ScriptedProvider(good());
    const wrongKind = await generateScenario(sp0, lessPlan({ ...orchard, statement: KILN }), content, ID);
    expect(!wrongKind.ok && wrongKind.reason).toBe('unusable');
    expect(!wrongKind.ok && wrongKind.message).toContain(KILN);
    expect(!wrongKind.ok && wrongKind.message).toMatch(/instead: "proceed" is not a move of a point of kind "concede"/);
    expect(sp0.calls).toEqual([]);
    // A "do less" target with no context: nothing to store it with, so no call.
    const sp = new ScriptedProvider(good());
    const out = await generateScenario(sp, { ...lessPlan(orchard), context: undefined }, content, ID);
    expect(!out.ok && out.message).toMatch(/"do less" target and no context/);
    expect(sp.calls).toEqual([]);
  });
});

describe('the stems a "do less" point offers (I-2)', () => {
  const TIPPING = 'What would we concede if the date held?';
  const why = content.habit('why-now');
  /** The test content with one more stem on why-now, which holds a phrase that tips the call. */
  const tipping: Content = { ...content, habit: (id: string) => (id === 'why-now' ? { ...why, question_stems: { ...why.question_stems, what: [...(why.question_stems.what ?? []), TIPPING] } } : content.habit(id)) };

  test('a "do less" point is shown every stem of its card, a stem that would tip the call too (Task 59: unfiltered, as a point in full is)', () => {
    expect(tipsTheCall(TIPPING)).toBe(true);
    const less = promptFor(lessPlan(orchard), 1, tipping).system;
    const full = promptFor(base, 1, tipping).system;
    expect(full).toContain(`- ${TIPPING}`);
    expect(less).toContain(`- ${TIPPING}`);
    for (const stem of [...(why.question_stems.why ?? []), ...(why.question_stems.what ?? []), ...(why.question_stems.when ?? [])]) {
      expect(less, stem).toContain(`- ${stem}`);
      expect(full, stem).toContain(`- ${stem}`);
    }
  });

  test('the fallback never keeps a stem that would tip the call, though it is a stem the point was shown: the rule refuses it', async () => {
    // Each reply's question is the tipping stem behind a premise: trimmed, it is still a tip; the stem it means is offered but refused by the rule on a question that hints.
    const asked = { ...scripted()[1], question: `Since Ingrid set the 15th for the trade show, ${TIPPING.charAt(0).toLowerCase()}${TIPPING.slice(1)}` };
    const attempts: { stem?: true; trimmed?: true; problems: string[] }[] = [];
    const sp = new ScriptedProvider([
      fitDrawn(),
      { purpose: 'generate_scenario', reply },
      // In the plan's order (Task 63): the first point, then three refusals of the "do less" point; the point after it is never asked for.
      { purpose: 'generate_point', reply: fixturePoints[0] },
      { purpose: 'generate_point', reply: asked },
      { purpose: 'generate_point', reply: asked },
      { purpose: 'generate_point', reply: { ...asked, question: TIPPING } },
      { purpose: 'generate_point', reply: fixturePoints[2] },
    ]);
    const out = await generateScenario(sp, lessPlan(orchard), tipping, ID, { onAttempt: (a) => attempts.push(a) });
    // Never put right with a stem or a trim that keeps the tip: the point is dropped, so the scenario is not kept.
    expect(attempts.filter((a) => a.stem || a.trimmed).every((a) => a.problems.some((x) => x.includes('hints at how far')))).toBe(true);
    expect(attempts.some((a) => a.stem === true)).toBe(false);
    expect(out.ok).toBe(false);
    expect(!out.ok && out.message).toContain('"do less" point on "why-now"');
    // On a point done in full the same card's stem stays a candidate, and nothing about tipping refuses it.
    const full = await generateScenario(new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      ...fixturePoints.map((x, i): ScriptEntry => ({ purpose: 'generate_point', reply: i === 1 ? { ...x, question: TIPPING } : x })),
    ]), base, tipping, ID);
    expect(full.ok && full.value.scenario.points[1].question).toBe(TIPPING);
  });
});

describe('the device holds such a point to its rules', () => {
  const plan = lessPlan(orchard);
  const findingsOf = (point: WrittenPoint, p: GeneratePlan = plan, c: Content = content) => pointFindings({ point, target: 1, situation, plan: p, content: c, kept: [] });
  const written = scripted()[1];

  test('a written "do less" point whose reading prompt would not fit its point slot is refused at writing, with the entry for doing none of it counted', () => {
    // The point is the plan's second (target 1): a finding names the plan's index (Task 60), whatever points were kept before it.
    const DOES_NOT_FIT = /^points\.1: the reading prompt does not fit/;
    // The card's criterion is what the whole habit's entry says; at its longest (500 once cut) it leaves the point slot the least room.
    const wide = (c: Content): Content => ({ ...c, habit: (id: string) => { const h = c.habit(id); return { ...h, criteria: h.criteria.map((x) => ({ ...x, statement: `${'c'.repeat(499)}.` })) }; } });
    const refused = (base: Content, depth: Depth, third: number) => {
      const c = wide(base);
      const w = scripted()[1];
      const point: WrittenPoint = { ...w, question: `${'q'.repeat(198)}?`, key: { ...w.key, text: 'k'.repeat(200) }, second: { ...w.second, text: 's'.repeat(200) }, third: { ...w.third!, text: 't'.repeat(third) } };
      return pointFindings({ point, target: 1, situation, plan: lessPlan(depth), content: c, kept: [] }).some((f) => DOES_NOT_FIT.test(f.problem));
    };
    // The longest third notice that still fits, for a statement that keeps nothing (sign); the point slot's own room is what bounds it.
    let longest = 0;
    for (let n = 1; n <= 300; n++) if (!refused(withExtra, orchard, n)) longest = n;
    expect(longest, 'the point slot has room for a sign point at some length, and not at every length').toBeGreaterThan(0);
    expect(longest).toBeLessThan(300);
    // The same texts on a statement that keeps something (the entry is one more line of the point slot) are refused at that length, and not at one the entry's size shorter.
    for (const [name, c, depth] of [['trade', proseAs(ORCHARD, 'trade'), orchard], ['accept with the mark', proseAs(ORCHARD, 'accept'), { ...orchard, keepsAnAsk: true }]] as const) {
      expect(refused(c, depth, longest), name).toBe(true);
      expect(refused(c, depth, longest - 120), name).toBe(false);
    }
    expect(refused(proseAs(ORCHARD, 'accept'), orchard, longest), 'accept without the mark keeps no entry').toBe(false);
    // At the generator's own maxima (a 300-character question, notices of 300) the point is refused at writing, so it never reaches a learner.
    const w = scripted()[1];
    const maxima: WrittenPoint = { ...w, question: `${'q'.repeat(298)}?`, key: { ...w.key, text: 'k'.repeat(300) }, second: { ...w.second, text: 's'.repeat(300) }, third: { ...w.third!, text: 't'.repeat(300) } };
    const atMaxima = pointFindings({ point: maxima, target: 1, situation, plan: lessPlan(orchard), content: wide(withExtra), kept: [] });
    expect(atMaxima.some((f) => DOES_NOT_FIT.test(f.problem))).toBe(true);
  });

  test('a name found only in the criterion\'s text counts as shown on a point in full and not on a "do less" point (Task 50)', () => {
    const named = (where: 'statement' | 'nudge'): Content => ({ ...content, habit: (id: string) => { const h = content.habit(id); return { ...h, criteria: h.criteria.map((x) => ({ ...x, [where]: `${x[where]} Ask Zorblax first.` })) }; } });
    const point: WrittenPoint = { ...written, reveal: `${written.reveal.replace(/[.\s]+$/, '')}, as Zorblax would.` };
    const refusal = /relies on "Zorblax", which the situation does not mention/;
    for (const where of ['statement', 'nudge'] as const) {
      expect(findingsOf(point, plan, named(where)).some((f) => refusal.test(f.problem)), `less ${where}`).toBe(true);
      expect(findingsOf(point, base, named(where)).some((f) => refusal.test(f.problem)), `full ${where}`).toBe(false);
    }
    // A name the habit's own line shows is still shown on a "do less" point.
    const shownByLine: Content = { ...content, habit: (id: string) => ({ ...content.habit(id), one_line: `${content.habit(id).one_line} Ask Zorblax first.` }) };
    expect(findingsOf(point, plan, shownByLine).some((f) => refusal.test(f.problem))).toBe(false);
  });

  describe('the mentor\'s later lines (the criterion\'s nudge and smaller steps) are never said on a "do less" point (Round 3)', () => {
    const criterion = content.habit(base.targets[1].habit).criteria.find((c) => c.id === base.targets[1].criterion)!;
    const REPEATS = /^points\.1\.question: repeats a line the mentor says later/;
    const LABEL = /appears in a line the mentor says later/;
    const labelled = (label: string): WrittenPoint => ({ ...written, key: { ...written.key, label } });
    const label = criterion.nudge.split(' ').slice(1, 4).join(' ').toLowerCase();
    const problems = (point: WrittenPoint, p: GeneratePlan) => findingsOf(point, p).map((f) => f.problem);

    test('a question that repeats the criterion\'s nudge is accepted on a "do less" point and refused on a point in full', () => {
      const point = { ...written, question: criterion.nudge };
      expect(problems(point, plan).some((x) => REPEATS.test(x))).toBe(false);
      expect(problems(point, base).some((x) => REPEATS.test(x))).toBe(true);
    });

    test('a label that appears in the nudge or a smaller step is refused at the point on every kind, as the loader refuses it', () => {
      expect(label.length).toBeGreaterThan(5);
      const point = labelled(label);
      expect(findingsOf(point, plan).some((f) => LABEL.test(f.says ?? ''))).toBe(true);
      expect(findingsOf(point, base).some((f) => LABEL.test(f.says ?? ''))).toBe(true);
    });

    test('what the point check accepts on the mentor-line rules, the final gate accepts: and where it refuses, the gate refuses too', () => {
      const mentor = (list: string[]) => list.filter((x) => /says later|appears in .*'s (nudge|smaller step)/.test(x));
      for (const point of [{ ...written, question: criterion.nudge }, labelled(label), written]) {
        const atPoint = mentor(findingsOf(point, plan).map((f) => f.problem.replace(/^points\.\d+/, 'points.1')));
        const s = assembleScenario(situation, [fixturePoints[0], point, fixturePoints[2]], plan, ID, 'm', content);
        const atGate = mentor(generatedProblems(s, content, plan));
        // Nothing the gate refuses on these rules was accepted at the point.
        expect(atGate.length > 0 ? atPoint.length > 0 : true).toBe(true);
      }
      // The repeat of the nudge is accepted at the point and is not refused at the gate; a label in it is refused at both.
      const repeat = assembleScenario(situation, [fixturePoints[0], { ...written, question: criterion.nudge }, fixturePoints[2]], plan, ID, 'm', content);
      expect(generatedProblems(repeat, content, plan).some((x) => /says later/.test(x))).toBe(false);
      const lab = assembleScenario(situation, [fixturePoints[0], labelled(label), fixturePoints[2]], plan, ID, 'm', content);
      expect(generatedProblems(lab, content, plan).some((x) => /appears in .*'s (nudge|smaller step)/.test(x))).toBe(true);
    });

    test('a label in the question is still refused on a "do less" point', () => {
      const point = { ...written, question: `${written.question} ${written.key.label}` };
      expect(problems(point, plan).some((x) => /appears in its question/.test(x))).toBe(true);
    });
  });

  test('the scripted "do less" point passes every rule', () => {
    expect(findingsOf(written)).toEqual([]);
  });

  test('a reply with two notices is refused on such a point', () => {
    const { third: _gone, ...two } = written;
    const found = findingsOf(two);
    expect(found.map((f) => f.says)).toContain('is missing; on this point "third" is required');
    expect(feedback(found)).toContain('- the third notice: is missing; on this point "third" is required');
    // The same reply on a point done in full is not refused for it.
    expect(findingsOf(two, base).map((f) => f.says)).not.toContain('is missing; on this point "third" is required');
  });

  test('a question that hints at the call is refused and the line quotes nothing', () => {
    const forms = ['concede', 'conceding', 'escalated', 'held back', 'letting it go', 'went ahead without', 'worth the', 'as sent', 'push back at all', 'sign it as', 'leave it for later'];
    for (const phrase of forms) {
      const question = `Why the 15th, and would you ${phrase.toUpperCase()} on it?`;
      const found = findingsOf({ ...written, question }).filter((f) => f.path.endsWith('.question'));
      expect(found.map((f) => f.says), phrase).toContain(TIPS_SAYS);
      const told = feedback(found.filter((f) => f.says === TIPS_SAYS))!;
      expect(told.toLowerCase(), phrase).not.toContain(phrase);
      expect(told, phrase).not.toContain('15th');
      // On a point done in full the same question is not refused for it.
      expect(findingsOf({ ...written, question }, base).map((f) => f.says), phrase).not.toContain(TIPS_SAYS);
    }
    // The nouns are ordinary deal language: "concession" and "escalation" are not refused.
    for (const q of ['Why the 15th, and what concession would Tidewell want for it?', 'Why the 15th, and is there an escalation clause tied to it?']) {
      expect(findingsOf({ ...written, question: q }).map((f) => f.says), q).not.toContain(TIPS_SAYS);
    }
  });

  test('a reveal past 300 characters, or holding the app\'s own lead, is refused; on a point done in full neither is', () => {
    const long = { ...written, reveal: `${REASON_HERE} ${'The trade show matters to Ingrid. '.repeat(6)}`.trim() };
    expect(long.reveal.length).toBeGreaterThan(LESS_REVEAL_MAX);
    const said = findingsOf(long).map((f) => f.says);
    expect(said).toContain(`is longer than ${LESS_REVEAL_MAX} characters; on this point it is the reason in this context, in one or two sentences`);
    expect(findingsOf({ ...written, reveal: REASON_HERE.padEnd(LESS_REVEAL_MAX, '.') }).filter((f) => f.path.endsWith('.reveal'))).toEqual([]);
    const lead = { ...written, reveal: `here an experienced counsel would sign. ${REASON_HERE}` };
    const leadSaid = findingsOf(lead).filter((f) => f.path.endsWith('.reveal'));
    expect(leadSaid.map((f) => f.says)).toEqual(["holds the words the app's own opening sentence uses; write only the reason in this context, and the app adds the rest"]);
    expect(feedback(leadSaid)!.toLowerCase()).not.toContain('experienced counsel');
    for (const p of [long, lead]) expect(findingsOf(p, base).filter((f) => f.path.endsWith('.reveal'))).toEqual([]);
  });

  describe("a key notice that is the statement's own words alone", () => {
    const SAYS = "the first notice repeats the statement's own words; say the call as a sentence about this situation";
    /** The statement's words a key notice is held to: its "when", what is still done, and what is done instead. */
    const wordsOf = (depth: Depth) => {
      const p = withExtra.depthProse!(depth.statement)!;
      return [p.when, p.does, p.insteadSays].filter((x): x is string => x !== undefined);
    };
    const keyFindings = (depth: Depth, at: number, text: string, p: GeneratePlan = lessPlan(depth, at)) => {
      const point = { ...scripted(at)[at], key: { ...scripted(at)[at].key, text } };
      return pointFindings({ point, target: at, situation, plan: p, content: withExtra, kept: [] }).filter((f) => f.says === SAYS);
    };
    const own = 'Tidewell has said the 15th is Ingrid\'s own date, so the draft can go out as it stands.';

    test("a key notice of the statement's words alone is refused", () => {
      // The copy rule (it holds on every point that does less) covers every statement that keeps something: each lightly, trade, and accept with the mark.
      const cases: [string, Content, Depth, number][] = [
        ['lightly', withExtra, ferry, 1], ['trade', proseAs(ORCHARD, 'trade'), orchard, 1], ['accept with the mark', proseAs(ORCHARD, 'accept'), { ...orchard, keepsAnAsk: true }, 1],
      ];
      for (const [name, c, depth, at] of cases) {
        const p = c.depthProse!(depth.statement)!;
        const words = [p.when, p.does, p.insteadSays].filter((x): x is string => x !== undefined);
        const keyOf = (text: string) => {
          const point = { ...scripted(at)[at], key: { ...scripted(at)[at].key, text } };
          return pointFindings({ point, target: at, situation, plan: lessPlan(depth, at), content: c, kept: [] }).filter((f) => f.says === "the first notice repeats the statement's own words; say the call as a sentence about this situation");
        };
        for (const text of [...words, words.join(' ')]) expect(keyOf(text).map((f) => f.path), `${name}: ${text}`).toEqual([`points.${at}.notices.0.text`]);
        expect(keyOf(own), name).toEqual([]);
      }
    });

    test("a key notice of the statement's words alone is refused on every point that does less, and one about this situation is kept", () => {
      for (const [kind, depth, at] of KINDS) {
        expect(keyFindings(depth, at, own), `${kind} kept`).toEqual([]);
        const words = wordsOf(depth);
        // The "when" alone, what is still done or done instead alone, all of them together in another order, and each in other case.
        for (const text of [...words, words.join(' '), [...words].reverse().join(' '), words.join(' ').toUpperCase()]) {
          const found = keyFindings(depth, at, text);
          expect(found.map((f) => f.path), `${kind}: ${text}`).toEqual([`points.${at}.notices.0.text`]);
          // The form the runner counts these by (scripts/ttt-suite/src/controller.ts, KEY_NOTICE_COPY_FORM): the same pattern.
          expect(found[0].problem, kind).toMatch(/^points\.\d+\.notices\.0\.text: is the statement's own words alone; the first notice is the call as a sentence about this situation$/);
        }
        // One content word of this situation passes.
        expect(keyFindings(depth, at, `${words.join(' ')} Tidewell.`), `${kind} adds a name`).toEqual([]);
      }
      // The line as the model sees it.
      const found = pointFindings({ point: { ...written, key: { ...written.key, text: proseOf(ORCHARD).when } }, target: 1, situation, plan, content, kept: [] });
      expect(feedback(found)).toContain(`- the first notice's text: ${SAYS}`);
    });

    test('only the first notice is held to it, and a point pressed in full is not', () => {
      const words = proseOf(ORCHARD).when;
      const second = pointFindings({ point: { ...written, second: { ...written.second, text: words }, third: { ...written.third!, text: words } }, target: 1, situation, plan, content, kept: [] });
      expect(second.filter((f) => f.says === SAYS)).toEqual([]);
      // The same point on a plan with no "do less" target: the key notice repeating its statement's words is not refused for it.
      const full = { ...fixturePoints[1], key: { ...fixturePoints[1].key, text: words } };
      expect(pointFindings({ point: full, target: 1, situation, plan: base, content, kept: [] }).filter((f) => f.says === SAYS)).toEqual([]);
      expect(pointFindings({ point: full, target: 1, situation, plan: lessPlan(undefined), content, kept: [] }).filter((f) => f.says === SAYS)).toEqual([]);
      // A look-alike's target that is done in full beside a "do less" one on the same plan: the other target's point is not held to it either.
      expect(pointFindings({ point: { ...fixturePoints[0], key: { ...fixturePoints[0].key, text: words } }, target: 0, situation, plan, content, kept: [] }).filter((f) => f.says === SAYS)).toEqual([]);
    });

    test('the writer of the point is told the call is not the statement\'s words', () => {
      expect(LESS_KEYS.keyOwn).toBe('Do not repeat the words of "When" or "The call" above: say the call in this situation\'s terms.');
      // A statement that keeps something is told it as it was (a call not to do the habit at all is told the call's words may be used: generate-not-at-all.test.ts).
      const { system } = promptFor(lessPlan(ferry), 1);
      expect(system).toContain(`6. ${LESS_KEYS.keeps} ${LESS_KEYS.keyOwn}`);
      // A point done in full is not told it.
      const full = promptFor(base, 1);
      expect(`${full.system}\n${full.user}`).not.toContain(LESS_KEYS.keyOwn);
    });
  });

  test('the whole check holds the same rules', () => {
    const { third: _gone, ...two } = written;
    const s = assembleScenario(situation, [fixturePoints[0], { ...two, question: 'Why the 15th, and is it worth the trouble?' }, fixturePoints[2]], plan, ID, 'm', content);
    const problems = generatedProblems(s, content, plan);
    expect(problems.some((p) => p.startsWith('points.1.notices.2: is missing'))).toBe(true);
    expect(problems.some((p) => p.startsWith('points.1.question: hints at how far to take the point'))).toBe(true);
  });
});

describe('what is stored', () => {
  test('the stored point carries the statement\'s id, its text, the call and whose word each is', async () => {
    for (const [kind, depth, at] of KINDS) {
      for (const level of ['guided', 'supported'] as const) {
        const plan = lessPlan(depth, at, level);
        const out = await generateScenario(new ScriptedProvider(good(at, reply)), plan, withExtra, ID);
        expect(out.ok, `${kind} ${level} ${out.ok ? '' : out.message}`).toBe(true);
        if (!out.ok) continue;
        const stored = out.value.scenario.points[at].depth!;
        const p = withExtra.depthProse!(depth.statement)!;
        // The target's ids and whose word it is; the statement's own words; the deciding fact the app named where a fact tells it.
        const fact = decidingFact(plan);
        expect(fact === null, `${kind} ${level}`).toBe(level === 'guided');
        expect(stored, kind).toEqual(depthBlockOf(depth, p, fact === null ? undefined : `f-${fact}`));
        expect(stored.statement).toBe(depth.statement);
        expect(stored.when).toBe(p.when);
        expect([stored.call, stored.detail, stored.placed, stored.tags]).toEqual([depth.call, depth.detail, depth.placed, depth.tags]);
        expect(stored.level === 'lightly' ? stored.does : stored.insteadSays).toBe(stored.level === 'lightly' ? p.does : p.insteadSays);
        expect(PointDepthSchema.safeParse(stored).success).toBe(true);
        // Only that point carries a depth, and the reveal stored is the reason the reply gave.
        expect(out.value.scenario.points.filter((x) => x.depth !== undefined)).toHaveLength(1);
        expect(out.value.scenario.points[at].reveal).toBe(REASON_HERE);
      }
    }
    // Whose word, through the review's marks.
    const weirOut = await generateScenario(new ScriptedProvider(good(0)), lessPlan(weir, 0), content, ID);
    expect(weirOut.ok && weirOut.value.scenario.points[0].depth).toMatchObject({ call: 'expert', detail: 'confirmed', detailReworded: true });
    const kiteOut = await generateScenario(new ScriptedProvider(good(2)), lessPlan(kite, 2), content, ID);
    expect(kiteOut.ok && kiteOut.value.scenario.points[2].depth).toMatchObject({ call: 'confirmed', detail: 'confirmed', reworded: true, placed: true, does: proseOf(KITE).does });
  });

  test('nothing of the stored depth comes from the reply', async () => {
    // A reply whose every text names a different call and reason: the stored depth is the same.
    const p = scripted()[1];
    const odd: WrittenPoint = {
      ...p,
      key: { label: 'Signed the cooperative form as sent', text: 'Signs whatever the other side sent, with no change at all.' },
      second: { label: 'Gave the deadline as the reason', text: 'The deadline alone decides it here, whatever the leverage.' },
    };
    const plan = lessPlan(orchard);
    const s = assembleScenario(situation, [fixturePoints[0], odd, fixturePoints[2]], plan, ID, 'm', content);
    const t = assembleScenario(situation, [fixturePoints[0], p, fixturePoints[2]], plan, ID, 'm', content);
    expect(s.points[1].depth).toEqual(t.points[1].depth);
    expect(s.points[1].depth).toEqual(depthBlockOf(orchard, proseOf(ORCHARD)));
    // Without the content the words cannot be read: it throws, naming the statement.
    expect(() => assembleScenario(situation, scripted(), plan, ID, 'm')).toThrow(ORCHARD);
  });

  test('a target that asks the neutral question stores it, with its basis\'s words when it has one', () => {
    const plan = lessPlan(undefined);
    plan.targets[0] = { ...plan.targets[0], ask: { basis: { statement: BRIDGE, call: 'expert', placed: true } } };
    plan.targets[2] = { ...plan.targets[2] };
    const s = assembleScenario(situation, fixturePoints, plan, ID, 'm', content);
    expect(s.points[0].ask).toEqual({ basis: { statement: BRIDGE, when: proseOf(BRIDGE).when, call: 'expert', placed: true } });
    expect(s.points[0].depth).toBeUndefined();
    const bare = lessPlan(undefined);
    bare.targets[2] = { ...bare.targets[2], ask: {} };
    expect(assembleScenario(situation, fixturePoints, bare, ID, 'm', content).points[2].ask).toEqual({});
    expect(generatedProblems(s, content, plan)).toEqual([]);
    // A point with neither stores neither.
    for (const x of assembleScenario(situation, fixturePoints, base, ID, 'm').points) expect('ask' in x || 'depth' in x).toBe(false);
  });

  test('a scenario whose "do less" point was dropped is not kept', async () => {
    const { third: _gone, ...two } = scripted()[1];
    const sp = new ScriptedProvider([
      fitDrawn(),
      { purpose: 'generate_scenario', reply },
      CLASH_PASS,
      // In the plan's order (Task 63): the first point, then the "do less" point three times; the point after it is never asked for.
      { purpose: 'generate_point', reply: fixturePoints[0] },
      { purpose: 'generate_point', reply: two },
      { purpose: 'generate_point', reply: two },
      { purpose: 'generate_point', reply: two },
      { purpose: 'generate_point', reply: fixturePoints[2] },
    ]);
    const out = await generateScenario(sp, lessPlan(orchard), content, ID);
    expect(!out.ok && out.reason).toBe('unusable');
    expect(!out.ok && out.message).toContain('"do less" point on "why-now"');
    expect(!out.ok && out.message).toContain('points.1.notices.2: is missing');
    expect(sp.calls.filter((c) => c.purpose === 'generate_point')).toHaveLength(4);
    // Each re-ask was told the plain line (the fit call, the situation and the clash check (Task 69) come first).
    expect(sp.calls[5].user).toContain('the third notice: is missing; on this point "third" is required');
  });
});

describe('a point prompt says the reveal limit in words beside the characters (Task 46)', () => {
  const role = (system: string) => system.slice(0, system.indexOf('\n\nHabit: '));
  test('a point done in full says an aim and the limit for the reveal (Task 47: "aim for about 115 words; never more than 900 characters") and no other limit changes', () => {
    const r = role(promptFor(base, 0).system);
    expect(wordsOf(900)).toBe(135);
    expect(r).toContain('  "reveal": "<aim for about 115 words; never more than 900 characters>" }');
    // The other limits of the shape, as they were.
    expect(r).toContain('{ "question": "<the mentor\'s question, at most 300 characters>",');
    expect(r).toContain('N is { "label": "<at most 80 characters>", "text": "<at most 300 characters>" }.');
    expect(r.match(/\(about \d+ words\)/g)).toBeNull();
  });

  test('a "do less" point keeps its reveal limit as it was: the role has no room for the words at the longest statement', () => {
    for (const [kind, depth, at] of KINDS) {
      const r = role(promptFor(lessPlan(depth, at), at).system);
      expect(r, kind).toContain(`  "reveal": "<at most ${LESS_REVEAL_MAX} characters>" }`);
      expect(r, kind).toContain(`in one or two sentences, at most ${LESS_REVEAL_MAX} characters; the app adds the rest.`);
      expect(r, kind).not.toMatch(/\(about \d+ words\)/);
    }
  });
});

describe('room (ruling R-G)', () => {
  const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;
  const huge = (n: number) => `${'long words here '.repeat(Math.ceil(n / 16))}`.slice(0, n);
  /** The longest card the schema allows, the longest situation, and a statement of each kind with every field at its cap. */
  function longest() {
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
  const KIND_LIST = ['lightly', 'concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const;

  test('a "do less" point\'s prompt fits at the longest fields and the longest card, for every kind', () => {
    const { c2, s, planFor } = longest();
    const sizes: string[] = [];
    for (const kind of KIND_LIST) {
      const plan = planFor(kind);
      const pp = pointPrompt({ plan, content: c2, situation: s, index: 0, earlier: [] });
      const cardText = pp.system.slice(pp.system.indexOf('\n\nHabit: ') + 2);
      const role = pp.system.slice(0, pp.system.indexOf('\n\nHabit: '));
      expect(role.length, kind).toBeLessThanOrEqual(capOf('role'));
      // The card's own slot, with no loan: the misses are gone from a "do less" card, and every kind fits at its longest.
      expect(cardText.length, kind).toBeLessThanOrEqual(capOf('card'));
      // Whole: every field at its cap is there uncut, and the card's misses are kept.
      const w = c2.depthProse!(kind)!;
      const shown = [w.when, kind === 'lightly' ? w.does : w.insteadSays, ...(kind === 'concede' ? [w.givesUp, w.noteForLater] : kind === 'go_ahead' ? [w.givesUp] : kind === 'defer' ? [w.noteForLater] : [])];
      for (const f of shown) expect(cardText, kind).toContain(f!);
      expect(cardText, kind).not.toContain(POINT_KEYS.misses);
      expect(pp.user.length).toBeLessThanOrEqual(capOf('scenario') + capOf('point') + 'SCENARIO\n\n\nPOINT\n'.length);
      sizes.push(`${kind}: role ${role.length}, card ${cardText.length}`);
    }
    // A point that does not do less (no depth): its role at the longest card and situation, the reveal's limit stated once, at 900 (Task 46).
    {
      const withDepth = planFor('lightly');
      const { depth: _none, ...bare } = withDepth.targets[0];
      const pp = pointPrompt({ plan: { ...withDepth, targets: [bare] }, content: c2, situation: s, index: 0, earlier: [] });
      const role = pp.system.slice(0, pp.system.indexOf('\n\nHabit: '));
      expect(role.length, 'plain point').toBeLessThanOrEqual(capOf('role'));
      sizes.push(`plain point: role ${role.length}`);
    }
    // The other form of rule 6, said where the statement keeps something (a concede that trades, and one that accepts with the file's mark), is no longer.
    for (const [instead, extra] of [['trade', {}], ['accept', { keepsAnAsk: true as const }]] as const) {
      const keepsContent: Content = { ...c2, depthProse: (id: string) => (id === 'concede' ? { ...c2.depthProse!(id)!, instead } : c2.depthProse!(id)) };
      const plan = planFor('concede');
      plan.targets[0] = { ...plan.targets[0], depth: { ...plan.targets[0].depth!, ...extra } };
      const pp = pointPrompt({ plan, content: keepsContent, situation: s, index: 0, earlier: [] });
      const role = pp.system.slice(0, pp.system.indexOf('\n\nHabit: '));
      expect(role, instead).toContain(LESS_KEYS.keeps);
      expect(role, instead).not.toContain(LESS_KEYS.key);
      expect(role.length, instead).toBeLessThanOrEqual(capOf('role'));
      sizes.push(`${instead} (keeps something): role ${role.length}`);
    }
    // The longest card no longer holds the misses (Task 50) and fits the card slot's own cap: no loan is taken (the answer slot is not lent).
    const concede = pointPrompt({ plan: planFor('concede'), content: c2, situation: s, index: 0, earlier: [] }).system;
    expect(concede.slice(concede.indexOf('\n\nHabit: ') + 2).length).toBeLessThanOrEqual(capOf('card'));
    console.info(`the "do less" point prompt at its longest (card cap ${capOf('card')}, role cap ${capOf('role')}): ${sizes.join('; ')}`);
  });

  test('its re-ask fits, shown or not', async () => {
    const plan = lessPlan(orchard);
    // In the plan's order (Task 63): the "do less" point is written after the plan's first, and shown its question and its reveal.
    const sc = scripted();
    const first = pointPrompt({ plan, content, situation, index: 1, earlier: [sc[0].question], reveals: [sc[0].reveal] }).user;
    expect(first).toContain(lessEarlierLine([sc[0].reveal]));
    const { third: _gone, ...two } = sc[1];
    const small = new ScriptedProvider([
      fitDrawn(),
      { purpose: 'generate_scenario', reply },
      CLASH_PASS,
      { purpose: 'generate_point', reply: sc[0] },
      { purpose: 'generate_point', reply: two },
      ...sc.slice(1).map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
    ]);
    const out = await generateScenario(small, plan, content, ID, { clash: true });
    expect(out.ok).toBe(true);
    // (The first call is the fit call; the situation, the clash check (Task 69), the plan's first point, the "do less" point and its re-ask follow.)
    const again = small.calls[5];
    expect(again.user.startsWith(`${first}\n\nRECENT CONVERSATION\n${SHOWN_LEAD}\n`)).toBe(true);
    expect(again.user).toContain(REASK_HEAD);
    expect(again.user.length - first.length).toBeLessThanOrEqual(roomOf('conversation') + '\n\nRECENT CONVERSATION\n'.length);
    expect(again.system).toBe(small.calls[4].system);
    // A refused reply too large for the conversation slot is told what was wrong, and not shown.
    const n = (label: string) => ({ label: `${label} ${'x'.repeat(70)}`.slice(0, 80), text: huge(300) });
    const large: WrittenPoint = { question: `${huge(290)}?`, key: n('Saw one'), second: n('Saw two'), third: n('Saw three'), reveal: huge(900) };
    const big = new ScriptedProvider([
      fitDrawn(),
      { purpose: 'generate_scenario', reply },
      CLASH_PASS,
      { purpose: 'generate_point', reply: sc[0] },
      { purpose: 'generate_point', reply: large },
      ...sc.slice(1).map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
    ]);
    const out2 = await generateScenario(big, plan, content, ID, { clash: true });
    expect(out2.ok).toBe(true);
    expect(big.calls[5].user.startsWith(first)).toBe(true);
    const tail = big.calls[5].user.slice(first.length);
    expect(tail.startsWith(`\n\nRECENT CONVERSATION\n${FEEDBACK_HEAD}\n- `)).toBe(true);
    expect(tail).not.toContain(SHOWN_LEAD);
  });

  test('a point done in full is assembled exactly as before', async () => {
    // Its re-ask, too: the refused reply shown in the conversation slot's own room, on the prompt pinned before this task.
    // Refused: its first and second notices are the same.
    const bad = { ...fixturePoints[0], key: fixturePoints[0].second };
    const sp = new ScriptedProvider([
      { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: bad },
      ...fixturePoints.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
    ]);
    await generateScenario(sp, base, content, ID);
    expect({ system: sp.calls[1].system, user: sp.calls[1].user }).toEqual(pin.prompts['guided|0']);
    expect(sp.calls[2].system).toBe(pin.prompts['guided|0'].system);
    expect(sp.calls[2].user.startsWith(`${pin.prompts['guided|0'].user}\n\nRECENT CONVERSATION\n`)).toBe(true);
  });
});

describe('a "do less" point\'s writer is told the statement and the habit, and no criterion (Task 50)', () => {
  const PRACTICES = 'This point practices:';
  const criterionOf = (plan: GeneratePlan, i: number) => content.habit(plan.targets[i].habit).criteria.find((c) => c.id === plan.targets[i].criterion)!;
  /** A point done in full, as pinned before this task: the criterion line is the one line a "do less" point loses. */
  const full = pin.prompts['guided|1'] as { system: string; user: string };

  test.each(KINDS)('the prompt for a "%s" point does not hold the criterion\'s statement or its line, and holds the rest of the card', (_level, depth, at) => {
    const plan = lessPlan(depth, at);
    const criterion = criterionOf(plan, at);
    const { system } = promptFor(plan, at);
    expect(criterion.statement.length).toBeGreaterThan(20);
    expect(system).not.toContain(criterion.statement);
    expect(system).not.toContain(PRACTICES);
    const card = content.habit(plan.targets[at].habit);
    expect(system).toContain(`Habit: ${card.name}`);
    expect(system).toContain(`In one line: ${card.one_line}`);
    // Round 2: nor the mentor's later lines, which are the criterion's own (nudge, smaller steps), nor their head.
    expect(system).not.toContain(POINT_KEYS.misses);
    expect(system).not.toContain('What the mentor will say later');
    for (const m of [criterion.nudge, ...criterion.smaller_steps]) expect(system).not.toContain(m);
    expect(system).toContain(LESS_KEYS.blockHead);
  });

  test('the card of a "do less" point is the card of a point in full less the criterion line and the misses block', () => {
    const { system } = promptFor(lessPlan(orchard), 1);
    expect(full.system).toContain(PRACTICES);
    const card = full.system.split('\n\n').slice(1).join('\n\n');
    const rest = card.split('\n').filter((l) => !l.startsWith(PRACTICES)).join('\n');
    const at = rest.indexOf('\nWhat the mentor will say later');
    expect(at).toBeGreaterThan(0);
    // The card's name, line and stems are as they were (Task 59: its own stems, as a point in full is shown them).
    expect(system).toContain(rest.slice(0, at));
    expect(system).toContain(`${rest.slice(0, at)}\n\n${LESS_KEYS.blockHead}`);
  });

  test('the situation\'s writer is told the "do less" target\'s habit by name and no criterion; every other target\'s line is as it was', () => {
    const plan = lessPlan(orchard);
    const pinned = (situationPin.prompts as Record<string, { system: string }>)['guided|g-157'].system;
    const { system } = situationPrompt(plan, content, 'g-157');
    const lines = (s: string) => s.split('\n');
    const withoutLine = withoutCriterion;
    const bullets = (s: string) => lines(s).filter((l) => l.startsWith('- ') && /^- (Who else is affected|Why now|Offer a yes-if)/.test(l));
    const before = bullets(pinned);
    const after = bullets(system);
    expect(after.length).toBe(3);
    const t = content.habit(plan.targets[1].habit);
    const c = t.criteria.find((x) => x.id === plan.targets[1].criterion)!;
    expect(before[1]).toBe(`- ${t.name}: ${c.statement}`);
    expect(after[1]).toBe(`- ${t.name}`);
    expect(after[0]).toBe(before[0]);
    expect(after[2]).toBe(before[2]);
    expect(system).not.toContain(c.statement);
    // The habits' block is the pinned one, but for that line (the whole prompt is pinned in generate-context.test.ts).
    const block = (s: string) => lines(s).slice(lines(s).findIndex((l) => l.startsWith('The habits this scenario will practice')), lines(s).findIndex((l) => l.startsWith('The habits this scenario will practice')) + 4);
    expect(block(system)).toEqual(block(withoutLine(pinned)));
  });

  test('a plan with no "do less" target names every habit with its criterion\'s statement in the situation prompt', () => {
    const { system } = situationPrompt(lessPlan(undefined), content, 'g-157');
    for (const t of base.targets) {
      const h = content.habit(t.habit);
      expect(system).toContain(`- ${h.name}: ${h.criteria.find((x) => x.id === t.criterion)!.statement}`);
    }
  });

  test('a point in full still says what it practices, byte for byte as pinned, beside a "do less" target', () => {
    expect(promptFor(base, 1)).toEqual(full);
    expect(promptFor(lessPlan(orchard), 0).system).toContain(PRACTICES);
    expect(promptFor(lessPlan(orchard), 2).system).toContain(PRACTICES);
  });

  test('the plan still holds the criterion of a "do less" target', () => {
    expect(lessPlan(orchard).targets[1].criterion).toBe(base.targets[1].criterion);
  });
});

describe('a defer point is told to name what it puts off (Task 65, ruling R-BR item 4)', () => {
  /** The line, typed here by hand from the brief (the design session's words): the app's must be it, byte for byte. */
  const DEFER_LINE = 'Name the specific matter being put off, so it can be picked up later.';

  test('the line is the brief\'s, byte for byte', () => {
    expect(LESS_KEYS.deferNames).toBe(DEFER_LINE);
  });

  test.each(KINDS)('%s: the line is in the "do less" point\'s prompt once, on its first ask and its re-ask, only where its kind is defer; in no other prompt of the writing', async (kind, depth, at) => {
    const plan = lessPlan(depth, at);
    const sc = scripted(at);
    // The "do less" point's first reply lacks "third" (required on such a point), so it is asked again.
    const { third: _gone, ...two } = sc[at];
    const { p, reqs } = capturing([
      fitDrawn(), { purpose: 'generate_scenario', reply },
      ...sc.slice(0, at).map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
      { purpose: 'generate_point', reply: two },
      ...sc.slice(at).map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
    ]);
    await generateScenario(p, plan, withExtra, ID);
    const name = withExtra.habit(plan.targets[at].habit).name;
    const less = reqs.filter((r) => r.purpose === 'generate_point' && r.system.includes(`Habit: ${name}\n`));
    // The first ask and its re-ask (the re-ask carries the refused reply).
    expect(less.length, kind).toBeGreaterThanOrEqual(2);
    expect(less[0].user, kind).not.toContain('RECENT CONVERSATION');
    expect(less[1].user, kind).toContain('RECENT CONVERSATION');
    for (const r of less) {
      expect(count(`${r.system}\n${r.user}`, DEFER_LINE), kind).toBe(kind === 'defer' ? 1 : 0);
      // Where it is given: the defer kind's own lines of the card's block, after what would bring it back.
      if (kind === 'defer') expect(r.system, kind).toContain(`\n${LESS_KEYS.bringsBack}${proseOf(depth.statement).noteForLater}\n${DEFER_LINE}`);
    }
    // Every other request of the writing (the fit call, the situation, every point in full): never.
    const others = reqs.filter((r) => !less.includes(r));
    expect(others.length, kind).toBeGreaterThanOrEqual(3);
    for (const r of others) expect(`${r.system}\n${r.user}`, `${kind} ${r.purpose}`).not.toContain(DEFER_LINE);
  });

  test('a defer point after another point holds both lines, each once and each in its own part, on its first ask and on the re-ask after a reply refused for length (`lengthReask`)', async () => {
    // [why-now, who-else-is-affected (defer), offer-a-yes-if]: the defer point is second, so it is shown the first point's reveal.
    const [who, why, offer] = base.targets;
    const plan: GeneratePlan = { ...base, level: 'guided', context: CONTEXT, lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], targets: [{ ...why }, { ...who, depth: weir }, { ...offer }] };
    const lessReply: WrittenPoint = { ...fixturePoints[0], reveal: REASON_HERE };
    // A reply over the schema's reveal limit: refused for length alone; the shortening calls fail, so the point is asked again (`lengthReask`).
    const plain = (n: number): string => 'zqxv '.repeat(Math.ceil(n / 5)).slice(0, n).replace(/ $/, 'x');
    const long: WrittenPoint = { ...lessReply, reveal: plain(946) };
    const { p, reqs } = capturing([
      fitDrawn(), { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: fixturePoints[1] },
      { purpose: 'generate_point', reply: long },
      { purpose: 'shorten', reply: { fail: 'unusable' } }, { purpose: 'shorten', reply: { fail: 'unusable' } },
      { purpose: 'generate_point', reply: lessReply },
      { purpose: 'generate_point', reply: fixturePoints[2] },
    ]);
    const attempts: Attempt[] = [];
    const out = await generateScenario(p, plan, withExtra, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok, out.ok ? '' : out.message).toBe(true);
    const less = reqs.filter((r) => r.purpose === 'generate_point' && r.system.includes(`Habit: ${withExtra.habit(who.habit).name}\n`));
    expect(less).toHaveLength(2);
    // The second ask is the re-ask after the length refusal.
    expect(attempts.filter((a) => a.step === 'point' && a.n === 2)[1]).toMatchObject({ afterLength: true });
    expect(less[1].user).toContain('RECENT CONVERSATION');
    const line = lessEarlierLine([fixturePoints[1].reveal]);
    for (const [k, r] of less.entries()) {
      // The point part: after the POINT head, before any conversation slot.
      const from = r.user.lastIndexOf('\nPOINT\n') + '\nPOINT\n'.length;
      const to = r.user.indexOf('\n\nRECENT CONVERSATION');
      const point = r.user.slice(from, to < 0 ? undefined : to);
      expect(count(point, line), `ask ${k}`).toBe(1);
      expect(count(`${r.system}\n${r.user}`, line), `ask ${k}`).toBe(1);
      expect(count(r.system, DEFER_LINE), `ask ${k}`).toBe(1);
      expect(count(`${r.system}\n${r.user}`, DEFER_LINE), `ask ${k}`).toBe(1);
      expect(r.system, `ask ${k}`).toContain(`\n${LESS_KEYS.bringsBack}${proseOf(WEIR).noteForLater}\n${DEFER_LINE}`);
    }
  });

  test('a point in full is never given it, at any place, beside a defer point or in a plan with none', () => {
    for (let i = 0; i < 3; i++) {
      for (const plan of [base, lessPlan(undefined), lessPlan(weir, 0)]) {
        if (plan.targets[i].depth !== undefined) continue;
        const { system, user } = promptFor(plan, i);
        expect(`${system}\n${user}`, `${i}`).not.toContain(DEFER_LINE);
      }
    }
  });
});
