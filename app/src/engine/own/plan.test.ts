// The plan of a learner's own scenario: one model call writes a question and a label per point; the device assembles
// the scenario from the cards and the reading and checks it before anything may be stored. Every provider is scripted.
import { loadContent } from '@/content/load';
import type { Content } from '@/content/load';
import { ScenarioSchema } from '@/content/schema';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { draftNotePrompt } from '@/engine/prompts';
import { FEEDBACK_HEAD } from '@/engine/generate';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { PLACEHOLDER_TEXT, asConfirmed } from '@/engine/own/own-test-kit';
import type { Confirmed } from '@/engine/own/confirmed';
import { OWN_RULES, type Reading } from '@/engine/own/read';
import type { Target } from '@/engine/picker';
import { LENS_LINE, LENSES, type Lens } from '@/engine/variety';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider, StructuredRequest } from '@/provider/types';
import { OTHER_SCRIPT_PROBLEM } from '@/engine/script-check';
import { rawTestContent, testContent } from '@/test-content';
import {
  assembleOwn, drawLenses, OWN_REVEAL_LEAD, ownPlanPrompt, ownPlanSchemaFor, ownProblems, planOwn, PLAN_OWN_MAX_TOKENS,
  type OwnPlan,
} from './plan';

const content = testContent();
const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const TYPED =
  'Our customer wants to end the services agreement early because the vendor missed two delivery dates. ' +
  'The sales lead asks whether we can let them out without a fee before the quarter closes.';
/** The text as typed, confirmed through the notice: what is sent and stored. */
const TEXT: Confirmed = asConfirmed(TYPED);

const READ: Reading = {
  thin: false,
  title: 'A customer wants out early',
  restated: 'A customer wants to end its services agreement early after missed delivery dates. The sales lead asks about letting them out without a fee.',
  stated: ['The vendor missed two delivery dates.', 'The sales lead wants an answer before the quarter closes.'],
  counsel: [{ word: 'what', question: 'What does the agreement say about ending early?', why: 'It sets what a fee-free exit gives up.' }],
  audience: 'business colleague',
  sizing: { stakes: 2, complexity: 2, reversibility: 2, time: 2 },
  hypothetical: 'The customer has already found a new vendor.',
  cards: [{ id: 'who-else-is-affected', why: 'Others live with an early exit.' }],
  topic: null,
};
const TARGETS: Target[] = [
  { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: 'Others live with an early exit.' },
  { habit: 'why-now', criterion: 'what-date-is-for', reason: 'The quarter is pushing the answer.' },
  { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: 'A fee-free exit could be conditional.' },
];
const LENSES_3: Lens[] = ['stakes', 'evidence', 'audience'];
const GOOD: OwnPlan = {
  p1: { question: 'Who will deal with the fallout once this customer is let out early?', label: 'Named those who live with the exit' },
  p2: { question: 'What is the quarter close tied to for the sales lead?', label: 'Asked what the deadline depends on' },
  p3: { question: 'What would have to be true to let the customer out without a fee?', label: 'Offered a conditional exit' },
};
const A = { text: TEXT, read: READ, targets: TARGETS, lenses: LENSES_3, id: 'own-1', level: 'guided' as const };
const plan = (reply: unknown): ScriptEntry => ({ purpose: 'plan_own', reply });
const statementOf = (c: Content, t: Target) => c.habit(t.habit).criteria.find((x) => x.id === t.criterion)!.statement;
const assembled = (p: OwnPlan = GOOD) => assembleOwn({ ...A, plan: p, model: 'scripted', content });
/** GOOD with one point's fields replaced. */
const withPoint = (key: 'p1' | 'p2' | 'p3', over: Partial<OwnPlan[string]>): OwnPlan => ({ ...GOOD, [key]: { ...GOOD[key], ...over } });
/** A provider whose structured requests are recorded whole, maxTokens among them. */
function recording(script: ScriptEntry[]) {
  const p = new ScriptedProvider(script);
  const requests: StructuredRequest<unknown>[] = [];
  const structured = p.structured.bind(p);
  p.structured = ((r: StructuredRequest<unknown>) => {
    requests.push(r);
    return structured(r as never);
  }) as never;
  return { p, requests };
}

describe('the scenario', () => {
  test("an own scenario's every point has one specific, the card's criterion word for word, and no press", () => {
    const s = assembled();
    expect(ScenarioSchema.safeParse(s).success).toBe(true);
    expect(s.points).toHaveLength(TARGETS.length);
    s.points.forEach((p, i) => {
      expect(p.notices).toHaveLength(1);
      expect(p.notices[0].text).toBe(statementOf(content, TARGETS[i]));
      expect(p.notices[0].label).toBe(GOOD[`p${i + 1}`].label);
      expect(p.question).toBe(GOOD[`p${i + 1}`].question);
      expect(p.reveal).toBe(OWN_REVEAL_LEAD);
      expect(p.press).toBeUndefined();
      expect('press' in p).toBe(false);
    });
    expect(s).toMatchObject({
      id: 'own-1', source: 'own', reviewed: false, generator_model: 'scripted', title: READ.title, sizing: READ.sizing, level: 'guided',
      kind: 'routine', ask: { name: '', role: '', text: '' }, brief: '', suggestions: [], facts: [], topics: [],
      advise: { audience: READ.audience, good_points: [] },
      variant: { changed_fact: READ.hypothetical, still_holds: false, why: '' },
      own: { text: TEXT, restated: READ.restated, stated: READ.stated, counsel: READ.counsel, hypothetical: READ.hypothetical },
    });
    expect(s.sample).toBeUndefined();
    expect(content.check(s)).toEqual([]);
    expect(ownProblems(s, content, V)).toEqual([]);
  });

  test('the model cannot set the habit, the target, the specific\'s text or the reveal', async () => {
    const meddling: Record<string, unknown> = Object.fromEntries(Object.entries(GOOD).map(([k, v]) => [k, {
      ...v, habit: 'offer-a-yes-if', target: 'an-actionable-condition', text: 'Whatever the model says the point is.',
      notices: [{ label: 'X', text: 'Y' }], reveal: 'The model says the answer is yes.', press: { notice: 1, question: 'Q?', tell: 'T' },
    }]));
    meddling.p9 = { question: 'An extra point?', label: 'Extra' };
    const parsed = ownPlanSchemaFor(3).parse(meddling);
    expect(parsed).toEqual(GOOD);
    const { p } = recording([plan(meddling)]);
    const r = await planOwn(p, content, A, V);
    if (!r.ok) throw new Error(r.message);
    expect(r.value.points.map((x) => [x.habit, x.target])).toEqual(TARGETS.map((t) => [t.habit, t.criterion]));
    expect(r.value.points.map((x) => x.notices)).toEqual(TARGETS.map((t, i) => [{ label: GOOD[`p${i + 1}`].label, text: statementOf(content, t) }]));
    expect(r.value.points.every((x) => x.reveal === OWN_REVEAL_LEAD && x.press === undefined)).toBe(true);
    expect(JSON.stringify(r.value)).not.toMatch(/Whatever the model says|The model says the answer|An extra point/);
  });

  test('the stored text is the text as typed, names and all, as the notice sent it', () => {
    const typed = `${TYPED} Priya Raman is their counsel.`;
    const s = assembleOwn({ ...A, text: asConfirmed(typed), plan: GOOD, model: 'scripted', content });
    expect(s.own!.text).toBe(typed);
    expect(ScenarioSchema.safeParse(s).success).toBe(true);
  });

  test('a reading that names no topic plans a scenario with no topic, as before', async () => {
    expect(READ.topic).toBeNull();
    expect(assembled().topics).toEqual([]);
    // A reading that names a topic card: the scenario borrows it, it passes the loader's checks, and the plan's prompt
    // sends nothing of it.
    const topic = content.topics()[0].id;
    const withTopic = { ...A, read: { ...READ, topic } };
    const s = assembleOwn({ ...withTopic, plan: GOOD, model: 'scripted', content });
    expect(s.topics).toEqual([topic]);
    expect(content.check(s)).toEqual([]);
    expect(ownPlanPrompt(withTopic.read, TARGETS, LENSES_3, content)).toEqual(ownPlanPrompt(READ, TARGETS, LENSES_3, content));
    const { p } = recording([plan(GOOD)]);
    const r = await planOwn(p, content, withTopic, V);
    expect(r.ok && r.value.topics).toEqual([topic]);
  });

  test('lenses are drawn one per point and never repeat', () => {
    let seed = 0.37;
    const rng = () => (seed = (seed * 9301 + 0.49297) % 1);
    for (let n = 1; n <= LENSES.length; n++) {
      const drawn = drawLenses(n, rng);
      expect(drawn).toHaveLength(n);
      expect(new Set(drawn).size).toBe(n);
    }
  });
});

describe('the prompt', () => {
  test('the plan prompt carries the own-scenario rules and never the learner\'s raw text beyond the restatement', () => {
    const { system, user } = ownPlanPrompt(READ, TARGETS, LENSES_3, content);
    const all = `${system}\n${user}`;
    expect(system).toContain(OWN_RULES);
    expect(user).toContain(READ.restated);
    for (const f of READ.stated) expect(user).toContain(f);
    expect(all).not.toContain(TEXT);
    // Not even a sentence of it: the restatement stands for the text.
    for (const sentence of TEXT.split(/(?<=\.)\s+/)) expect(all).not.toContain(sentence);
    TARGETS.forEach((t, i) => {
      const line = system.split('\n').find((l) => l.startsWith(`- p${i + 1}: `))!;
      expect(line).toContain(content.habit(t.habit).name);
      expect(line).toContain(statementOf(content, t));
      expect(line).toContain(LENS_LINE[LENSES_3[i]]);
    });
    // The point's other words are never sent: no nudge, no smaller step, no reasoning.
    for (const t of TARGETS) {
      const c = content.habit(t.habit).criteria.find((x) => x.id === t.criterion)!;
      for (const hidden of [c.nudge, ...c.smaller_steps, c.reasoning]) expect(all).not.toContain(hidden);
    }
  });

  test('the prompt shows no template: no question mark outside the restatement and the stated facts, and no placeholder', () => {
    const { system, user } = ownPlanPrompt({ ...READ, restated: `${READ.restated} Is it fair?`, stated: [...READ.stated, 'Was the vendor late?'] }, TARGETS, LENSES_3, content);
    let rest = `${system}\n${user}`.replace(`${READ.restated} Is it fair?`, '');
    for (const f of [...READ.stated, 'Was the vendor late?']) rest = rest.replace(f, '');
    expect(rest).not.toContain('?');
    expect(rest).not.toMatch(/<[^>]*>/);
    expect(rest).not.toContain('{ "');
  });

  test('the prompt fits its slots with six points and the longest reading the schema allows', () => {
    const six: Target[] = content.teachable().flatMap((c) => c.criteria.map((k) => ({ habit: c.id, criterion: k.id, reason: 'r' }))).slice(0, 6);
    const long: Reading = { ...READ, restated: 'w '.repeat(450).trim(), stated: Array.from({ length: 8 }, () => 'f '.repeat(150).trim()) };
    const { system, user } = ownPlanPrompt(long, six, [...LENSES], content);
    expect(system.length).toBeLessThanOrEqual((SLOTS.role + SLOTS.card) * CHARS_PER_TOKEN + 2);
    expect(user.length).toBeLessThanOrEqual(SLOTS.scenario * CHARS_PER_TOKEN + 20);
  });
});

describe("the device's checks", () => {
  const problemsOf = (p: OwnPlan, c: Content = content) => ownProblems(assembleOwn({ ...A, plan: p, model: 'scripted', content: c }), c, V);

  test('a label inside its own question, or in a line the mentor says later, is a problem', () => {
    expect(problemsOf(withPoint('p1', { question: 'Who will deal with this once we have named those who live with the exit?' })).join()).toMatch(/points\.0|"p1", "question"/);
    const nudge = content.habit('why-now').criteria.find((c) => c.id === 'what-date-is-for')!.nudge;
    expect(problemsOf(withPoint('p2', { label: nudge.split(' ').slice(0, 5).join(' ') })).join()).toMatch(/"p2", "label"/);
  });

  test.each([
    ['"wrong" in a question', withPoint('p1', { question: 'What would be wrong with letting them out early?' }), '"p1", "question"'],
    ['"incorrect" in a label', withPoint('p2', { label: 'Found the incorrect deadline' }), '"p2", "label"'],
    ['a rung\'s name in a question', withPoint('p1', { question: 'Would you put this answer at the Competent level, given who else is affected?' }), '"p1", "question"'],
    ['a rung\'s name in a label', withPoint('p2', { label: 'Showed it at the Expert level on the exit' }), '"p2", "label"'],
    ['a label ending in a question mark', withPoint('p3', { label: 'Offered a conditional exit?' }), '"p3", "label"'],
    ['a question with no question mark', withPoint('p1', { question: 'Name who will deal with the fallout.' }), '"p1", "question"'],
    ['a question with two question marks', withPoint('p1', { question: 'Who pays? Who deals with it?' }), '"p1", "question"'],
    ['an empty label', withPoint('p2', { label: '' }), '"p2", "label"'],
    ['the same question twice, in another case and spacing', withPoint('p2', { question: 'who will deal with the  fallout once this customer is let out early?' }), '"p2", "question"'],
  ])('%s is a problem', (_, p, path) => {
    expect(problemsOf(p).some((x) => x.startsWith(path))).toBe(true);
  });

  test.each([
    ['a name', 'Who at Northwind will deal with the fallout?', 'name'],
    ['a contact detail', 'Should we write to dana@globex.example about the fallout?', 'contact'],
    ['a number', 'Who deals with the 45 accounts left behind?', 'number'],
    ['a date', 'Who must know before Friday?', 'date'],
    ['a placeholder', 'What does Name B want from the exit?', 'placeholder'],
  ])('a question or label that brings in %s the sent text does not hold is a problem, said without quoting it', async (_, question, kind) => {
    const bad = withPoint('p1', { question });
    expect(problemsOf(bad).some((x) => x.startsWith('"p1", "question"'))).toBe(true);
    // The same in a label.
    const label = question.replace('?', '').split(' ').slice(0, 8).join(' ');
    if (kind !== 'number' || /\d/.test(label)) expect(problemsOf(withPoint('p1', { label })).some((x) => x.startsWith('"p1", "label"'))).toBe(true);
    // Asked again, the feedback names the field and quotes none of it.
    const { p, requests } = recording([plan(bad), plan(GOOD)]);
    expect((await planOwn(p, content, A, V)).ok).toBe(true);
    const again = requests[1].user;
    expect(again).toContain(FEEDBACK_HEAD);
    expect(again).toContain('"p1", "question"');
    for (const w of question.match(/[A-Z][a-z]+|\d+|\S+@\S+|Name B/g)!.filter((w) => !['Who', 'Should', 'What'].includes(w))) {
      expect(again.split(FEEDBACK_HEAD)[1]).not.toContain(w);
    }
  });

  test('what the sent text gives may be used: its names and its numbers', () => {
    const typed = `${TYPED} Priya Raman says 45 accounts move.`;
    const s = assembleOwn({ ...A, text: asConfirmed(typed), plan: withPoint('p1', { question: 'Who besides Priya Raman deals with the 45 accounts?' }), model: 'scripted', content });
    expect(ownProblems(s, content, V)).toEqual([]);
    // A name it does not give is still a problem.
    const other = assembleOwn({ ...A, text: asConfirmed(typed), plan: withPoint('p1', { question: 'Who besides Dana Okafor deals with the 45 accounts?' }), model: 'scripted', content });
    expect(ownProblems(other, content, V).some((x) => x.startsWith('"p1", "question"'))).toBe(true);
  });

  test('a text stored with placeholders (before the text was sent as written): those it holds may be used, others may not', () => {
    const s = assembleOwn({ ...A, text: asConfirmed(PLACEHOLDER_TEXT), plan: withPoint('p1', { question: 'Who besides Name A at Company A deals with the fallout?' }), model: 'scripted', content });
    expect(ownProblems(s, content, V)).toEqual([]);
    const other = assembleOwn({ ...A, text: asConfirmed(PLACEHOLDER_TEXT), plan: withPoint('p1', { question: 'Who besides Name B deals with the fallout?' }), model: 'scripted', content });
    expect(ownProblems(other, content, V).some((x) => x.startsWith('"p1", "question"'))).toBe(true);
  });

  test.each([
    ['the name of the habit it practices', 'Who else is affected if they leave early?'],
    ['the word "habit"', 'Which habit helps here?'],
    ['the word "skills"', 'What skills would you use to find who deals with the fallout?'],
  ])('a question that holds %s is a problem', (_, question) => {
    expect(problemsOf(withPoint('p1', { question })).some((x) => x.startsWith('"p1", "question"'))).toBe(true);
  });

  test('a prompt the session builds that would not fit is a problem the model is not told about', () => {
    const raw = rawTestContent();
    const card = raw.cards.find((c) => (c as { id: string }).id === 'who-else-is-affected') as { criteria: { id: string; statement: string }[] };
    card.criteria.find((c) => c.id === 'after-the-sale')!.statement = 'Names the teams who deal with the consequences. '.repeat(60);
    const big = loadContent(raw);
    const problems = problemsOf(GOOD, big);
    expect(problems.some((x) => /reading prompt does not fit/.test(x))).toBe(true);
  });
});

describe('the call', () => {
  test('one call, purpose plan_own, with room for the points: 300 tokens and 200 for each', async () => {
    expect(PLAN_OWN_MAX_TOKENS(1)).toBe(500);
    expect(PLAN_OWN_MAX_TOKENS(6)).toBe(1500);
    const { p, requests } = recording([plan(GOOD)]);
    const r = await planOwn(p, content, A, V);
    expect(r.ok).toBe(true);
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ purpose: 'plan_own', maxTokens: 300 + 200 * 3 });
    const one = recording([plan({ p1: GOOD.p1 })]);
    expect((await planOwn(one.p, content, { ...A, targets: TARGETS.slice(0, 1), lenses: ['stakes'] }, V)).ok).toBe(true);
    expect(one.requests[0].maxTokens).toBe(500);
  });

  test('an own scenario passes the loader\'s checks before it is stored; a label inside its question is asked for again and then refused', async () => {
    const inside = withPoint('p3', { question: 'What would have to be true if you offered a conditional exit?' });
    expect(content.check(assembled(inside)).length).toBeGreaterThan(0);

    // Asked again with what was wrong, then accepted: the scenario returned passes the loader's checks.
    const fixed = recording([plan(inside), plan(GOOD)]);
    const ok = await planOwn(fixed.p, content, A, V);
    if (!ok.ok) throw new Error(ok.message);
    expect(content.check(ok.value)).toEqual([]);
    expect(fixed.requests).toHaveLength(2);
    expect(fixed.requests[1].user).toContain(FEEDBACK_HEAD);
    expect(fixed.requests[1].user).toContain('"p3", "question": holds the words of its own label');
    expect(fixed.requests[1].user.split(FEEDBACK_HEAD)[1]).not.toContain('conditional exit');

    // Still inside after every ask: refused, and nothing is returned to store.
    const stuck = recording(Array.from({ length: MAX_REASKS + 1 }, () => plan(inside)));
    const r = await planOwn(stuck.p, content, A, V);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('unusable');
    expect(stuck.requests).toHaveLength(MAX_REASKS + 1);
  });

  test('a reply that does not parse is asked for again, and a failed call is returned as it is', async () => {
    const parsed = recording([plan({ p1: GOOD.p1 }), plan(GOOD)]);
    expect((await planOwn(parsed.p, content, A, V)).ok).toBe(true);
    const refused = recording([plan({ fail: 'refused' })]);
    expect(await planOwn(refused.p, content, A, V)).toMatchObject({ ok: false, reason: 'refused' });
  });

  test('aborting the call ends it as cancelled', async () => {
    const ctrl = new AbortController();
    const { p } = recording([plan({ hang: true })]);
    const pending = planOwn(p, content, A, V, ctrl.signal);
    ctrl.abort();
    expect(await pending).toMatchObject({ ok: false, reason: 'cancelled' });
  });
});

describe('a plan the cards cannot support', () => {
  /** The frozen content with one criterion statement too long for the reading prompt's slot. */
  const overflowing = () => {
    const raw = rawTestContent();
    const card = raw.cards.find((c) => (c as { id: string }).id === 'who-else-is-affected') as { criteria: { id: string; statement: string }[] };
    card.criteria.find((c) => c.id === 'after-the-sale')!.statement = 'Names the teams who deal with the consequences. '.repeat(60);
    return loadContent(raw);
  };

  test('a card whose statement overflows its slot stops after one call, as a failure no model can fix', async () => {
    const big = overflowing();
    const { p, requests } = recording([plan(GOOD), plan(GOOD), plan(GOOD)]);
    const r = await planOwn(p, big, A, V);
    expect(requests).toHaveLength(1);
    expect(r).toMatchObject({ ok: false, reason: 'unplannable' });
  });

  describe('a prompt that does not fit because of the model\'s own question (ruling T26-j)', () => {
    const LONG_Q = `${'Who in the business will carry the work and the cost that follow once this customer is let out early, '.repeat(3).slice(0, 298).trim()}?`;
    /** The frozen content with point 1's statement as long as can be with a 120-character question, and no longer. */
    const tight = () => {
      const raw = rawTestContent();
      const card = raw.cards.find((c) => (c as { id: string }).id === 'who-else-is-affected') as { criteria: { id: string; statement: string }[] };
      const crit = card.criteria.find((c) => c.id === 'after-the-sale')!;
      let n = 1500;
      for (; n > 0; n -= 5) {
        crit.statement = `${'Names the teams who deal with it. '.repeat(60).slice(0, n).trim()}.`;
        const c = loadContent(raw);
        const s = assembleOwn({ ...A, plan: withPoint('p1', { question: LONG_Q.slice(0, 119) + '?' }), model: 'scripted', content: c });
        if (!ownProblems(s, c, V).some((x) => /does not fit/.test(x))) return c;
      }
      throw new Error('no statement length fits');
    };

    test('a question that makes a prompt overflow, and would fit at 120 characters, is asked for in fewer words', async () => {
      const c = tight();
      const long = withPoint('p1', { question: LONG_Q });
      expect(LONG_Q.length).toBeGreaterThan(120);
      const problems = ownProblems(assembleOwn({ ...A, plan: long, model: 'scripted', content: c }), c, V);
      expect(problems.some((x) => x.startsWith('"p1", "question"') && /does not fit/.test(x))).toBe(true);
      const { p, requests } = recording([plan(long), plan(GOOD)]);
      const r = await planOwn(p, c, A, V);
      expect(r.ok).toBe(true);
      expect(requests).toHaveLength(2);
      const said = requests[1].user.split(FEEDBACK_HEAD)[1];
      expect(said).toContain('"p1", "question": the question for this point is too long; ask it in fewer words');
      expect(said).not.toContain(LONG_Q.slice(0, 40));
    });

    test('a prompt that would not fit even with a 120-character question stays a finding no model can act on', async () => {
      const raw = rawTestContent();
      const card = raw.cards.find((c) => (c as { id: string }).id === 'who-else-is-affected') as { criteria: { id: string; statement: string }[] };
      card.criteria.find((c) => c.id === 'after-the-sale')!.statement = 'Names the teams who deal with the consequences. '.repeat(60);
      const big = loadContent(raw);
      const { p, requests } = recording([plan(withPoint('p1', { question: LONG_Q })), plan(GOOD)]);
      expect(await planOwn(p, big, A, V)).toMatchObject({ ok: false, reason: 'unplannable' });
      expect(requests).toHaveLength(1);
    });
  });

  test('the fit check builds the prompts an own session sends after Analyze, not the seed\'s', () => {
    // The seed's draft-note prompt would overflow on these good points; the own one never reads them.
    const s = { ...assembled(), advise: { audience: 'client', good_points: Array.from({ length: 40 }, () => 'g'.repeat(200)) } };
    expect(() => draftNotePrompt(s, 'x', [])).toThrow();
    expect(ownProblems(s, content, V).filter((x) => /does not fit/.test(x))).toEqual([]);
  });

  test('a final reply that still mixes a finding the model can fix with one it cannot ends as unplannable, not unusable (B6)', async () => {
    const big = overflowing();
    const mixed = withPoint('p2', { question: 'What would be wrong with the quarter close?' });
    const { p, requests } = recording(Array.from({ length: MAX_REASKS + 1 }, () => plan(mixed)));
    const r = await planOwn(p, big, A, V);
    expect(requests).toHaveLength(MAX_REASKS + 1);
    expect(r).toMatchObject({ ok: false, reason: 'unplannable' });
  });

  test('an empty chain of targets is unplannable, with no call (B6)', async () => {
    const { p, requests } = recording([plan(GOOD)]);
    expect(await planOwn(p, content, { ...A, targets: [], lenses: [] }, V)).toMatchObject({ ok: false, reason: 'unplannable' });
    expect(requests).toEqual([]);
  });

  test('a mixed reply is asked for again with only the lines the model can act on', async () => {
    const big = overflowing();
    const mixed = withPoint('p2', { question: 'What would be wrong with the quarter close?' });
    const { p, requests } = recording([plan(mixed), plan(GOOD), plan(GOOD)]);
    const r = await planOwn(p, big, A, V);
    expect(requests).toHaveLength(2);
    const said = requests[1].user.split(FEEDBACK_HEAD)[1];
    expect(said).toContain('"p2", "question"');
    expect(said).not.toMatch(/fit|prompt|points\.0/);
    // Its second reply leaves only what no model can fix: it stops there.
    expect(r).toMatchObject({ ok: false, reason: 'unplannable' });
  });
});

describe('a letter from another script in the plan', () => {
  test('a question with one is asked for again once, told why, as "another script"; the clean plan is kept', async () => {
    const glued = withPoint('p2', { question: 'What is the quarter close tied to for the sales팀?' });
    const { p } = recording([plan(glued), plan(GOOD)]);
    const why: string[] = [];
    (p as Provider).onReask = (w) => void why.push(w);
    const r = await planOwn(p, content, A, V);
    expect(r.ok).toBe(true);
    expect(p.calls).toHaveLength(2);
    expect(why).toEqual(['another script']);
    expect(p.calls[1].user).toContain(OTHER_SCRIPT_PROBLEM);
  });

  test('a label quoting a run the learner typed passes; the same run in a plan for a text without it is refused', () => {
    const quoting = withPoint('p1', { label: 'Named 東京精密 among those who live with it' });
    const typed = asConfirmed(`${TYPED} The customer is 東京精密.`);
    expect(ownProblems(assembleOwn({ ...A, text: typed, plan: quoting, model: 'scripted', content }), content, V)).toEqual([]);
    expect(ownProblems(assembled(quoting), content, V)).toEqual([expect.stringContaining(OTHER_SCRIPT_PROBLEM)]);
  });
});
