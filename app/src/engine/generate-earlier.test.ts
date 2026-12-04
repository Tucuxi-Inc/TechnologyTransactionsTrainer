// A look-alike as the earlier situation written again with one circumstance changed: the cast the device keeps, the earlier text given
// whole to the writer, what the copy checks do on such a plan, the room it needs, and the learner's own scenarios kept out of it.
// Test content and made-up names only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { roomOf, SLOTS, CHARS_PER_TOKEN } from '@/engine/budget';
import { CONTEXT_SAYS } from '@/engine/context';
import { habitCard, stubContent } from '@/engine/fixtures/stub-cards';
import { ownScenario } from '@/engine/own/own-test-kit';
import {
  assembleScenario, CAST_RULE_KEYS, colleagueFor, CONTEXT_KEYS, CONTRAST_QUESTION, FEEDBACK_HEAD, generatedProblems, generateScenario, LOOK_ALIKE_KEYS, planAsWritten, REASK_HEAD, SHOWN_LEAD,
  SITUATION_KEYS, situationFindings, situationFrom, situationGave, situationPrompt, withKey,
} from '@/engine/generate';
import type { Attempt, SituationReply, WrittenPoint } from '@/engine/generate';
import {
  anchorLine, ECHO_RUN, FACT_RUN, sentencesOf, SPEAKS_OF_EARLIER_FORM, SPEAKS_OF_LEARNER_FORM, UNCHANGED_BRIEF_FORM, UNCHANGED_FACT_FORM,
} from '@/engine/generate-checks';
import { contrastPoint, decidingFact } from '@/engine/generate-shape';
import { castOf } from '@/engine/look-alike';
import type { GeneratePlan, Target } from '@/engine/picker';
import { REASON } from '@/engine/picker';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import pin from '@/engine/fixtures/situation-before-context.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
/** The scripted points; the second (why-now, the "do less" target of the look-alike's plan) with a reveal that is the reason alone, at most 300 characters. */
const points = (only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[]).map((p, i) => (i !== 1 ? p : {
  ...p,
  reveal: "The 15th is tied to Ingrid's plan to announce the partnership at a trade show on the 18th, so it deserves little weight against unlimited liability here.",
}));
const clone = <T,>(x: T): T => structuredClone(x);
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

const COMPANY = 'Larkspur Routing';
const OTHER = 'Tidewell Cold Chain';
const NEW_ID = 'g-9';
const EARLIER_ID = 'g-157';
/** The earlier scenario's colleague; the look-alike's id picks another one, so that keeping the earlier one is a choice of the device. */
const earlierColleague = colleagueFor(EARLIER_ID);
const ORCHARD = 'zq42orchard';
const orchard: Target['depth'] = { level: 'concede', statement: ORCHARD, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const EARLIER_CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'even', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const FLIP = { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const;
const base = pin.plans.guided as GeneratePlan;

/** A reply as a model would write it now: the fixture, with the company's name the brief holds. */
const replyWith = (over: Partial<SituationReply> = {}): SituationReply => ({ ...clone(reply), company: COMPANY, ...over });

/** What the earlier scenario's reply says otherwise than the fixture: the brief's date and the "why" fact's. */
const EARLIER_TEXT: Partial<SituationReply> = {
  brief: reply.brief.replace('by the 15th', 'by the 14th'),
  facts: { ...clone(reply.facts), why: { ...reply.facts.why, text: reply.facts.why.text.replace('on the 18th', 'on the 19th') } },
};

/** The earlier scenario as this app writes one now: from the fixture's reply, recording its cast, industry and deal type. */
function earlierWritten(over: Partial<Scenario> = {}): Scenario {
  // The earlier text is the fixture's with one date said another way (the same length): a look-alike's default reply is then not the earlier
  // brief or the earlier "why" fact unchanged, which the device refuses (`unchangedFindings`).
  const s = situationFrom(replyWith(EARLIER_TEXT), earlierColleague, base.dealType).situation;
  const written = assembleScenario(s, points, base, EARLIER_ID, 'm', content);
  return { ...written, id: 'g-earlier', context: { ...EARLIER_CONTEXT }, ...over };
}
const earlier = earlierWritten();
const held = content.withScenarios([earlier]);

/** The look-alike's plan as the picker makes it: the anchor first, its "do less" point on the statement the flip makes true. */
function flipPlan(level: GeneratePlan['level'] = 'guided', extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const [who, why, offer] = base.targets;
  return {
    ...base, level, kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', targets: [{ ...why, depth: orchard }, { ...who }, { ...offer }],
    lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...EARLIER_CONTEXT, [FLIP.dimension]: FLIP.to }, flip: { ...FLIP }, ...extra,
  };
}
const good = (r: SituationReply = replyWith()): ScriptEntry[] => [
  { purpose: 'generate_scenario', reply: r },
  ...[points[1], points[0], points[2]].map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
];
const situationOf = (r: SituationReply, plan: GeneratePlan, c: Content = held) => {
  const cast = castOf(plan, c);
  return situationFrom(r, cast?.colleague ?? colleagueFor(NEW_ID), plan.dealType, decidingFact(plan), cast ? { dealType: cast.dealType, otherSide: cast.otherSide } : undefined).situation;
};
/** What the device finds in a reply, as the situation step runs it: told what the writer was given (`situationGave`). */
const findings = (r: SituationReply, plan: GeneratePlan, c: Content = held) => situationFindings(situationOf(r, plan, c), plan, c, NEW_ID, situationGave(plan, c, NEW_ID)).map((f) => f.problem);

describe("a look-alike's cast is the earlier scenario's", () => {
  test("the colleague and the other side of a look-alike are the earlier scenario's, not a fresh choice", async () => {
    expect(colleagueFor(NEW_ID)).not.toEqual(earlierColleague);
    const plan = flipPlan();
    const { user } = situationPrompt(plan, held, NEW_ID);
    expect(user).toContain(`The colleague who asks is ${earlierColleague.name}, ${earlierColleague.role}, a business colleague at that company.`);
    expect(user).not.toContain(`The colleague who asks is ${colleagueFor(NEW_ID).name},`);
    const out = await generateScenario(new ScriptedProvider(good()), plan, held, NEW_ID);
    if (!out.ok) throw new Error(out.message);
    const s = out.value.scenario;
    expect([s.ask.name, s.ask.role]).toEqual([earlierColleague.name, earlierColleague.role]);
    expect([s.company, s.other_side]).toEqual([COMPANY, OTHER]);
  });

  test("the title's deal and other side are the earlier scenario's", async () => {
    // The plan's deal type is not the earlier scenario's, so only the cast can give the title its deal type.
    const out = await generateScenario(new ScriptedProvider(good()), flipPlan('guided', { dealType: 'Data processing agreement' }), held, NEW_ID);
    if (!out.ok) throw new Error(out.message);
    // The earlier scenario's title with the second look's ending (the lead's mark, title C), so the two rows do not read the same.
    expect(earlier.title).toBe(`API integration partnership: ${OTHER}`);
    expect(out.value.scenario.title).toBe(`${earlier.title}, a second look`);
    expect(out.value.scenario.deal_type).toBe('Data processing agreement');
  });

  test("a look-alike of a look-alike is also \"a second look\", once: its title is made from the cast, never from the earlier title", async () => {
    const first = await generateScenario(new ScriptedProvider(good()), flipPlan(), held, NEW_ID);
    if (!first.ok) throw new Error(first.message);
    const second = first.value.scenario;
    expect(second.title).toBe(`API integration partnership: ${OTHER}, a second look`);
    const both = content.withScenarios([earlier, { ...second, context: { ...EARLIER_CONTEXT, [FLIP.dimension]: FLIP.to } }]);
    const back: GeneratePlan = {
      ...flipPlan(), contrastWith: second.id, context: { ...EARLIER_CONTEXT }, flip: { dimension: FLIP.dimension, from: FLIP.to, to: FLIP.from },
      targets: flipPlan().targets.map((t) => ({ ...t, depth: undefined })),
    };
    expect(castOf(back, both)).not.toBeNull();
    const kept = situationFrom(replyWith(), colleagueFor('g-10'), back.dealType, null, { dealType: castOf(back, both)!.dealType, otherSide: castOf(back, both)!.otherSide }).situation;
    expect(kept.title).toBe(`API integration partnership: ${OTHER}, a second look`);
    expect(count(kept.title, 'a second look')).toBe(1);
    // Through the whole step, stored as the scenario is (review: the step must not build on the earlier title either).
    const third = await generateScenario(new ScriptedProvider(good(replyWith(EARLIER_TEXT))), back, both, 'g-10');
    if (!third.ok) throw new Error(third.message);
    expect(third.value.scenario.title).toBe(`API integration partnership: ${OTHER}, a second look`);
    expect(count(third.value.scenario.title, 'a second look')).toBe(1);
  });

  test("a look-alike whose other side the brief does not hold takes the colleague's form, with the second look's ending", () => {
    const cast = castOf(flipPlan(), held)!;
    const r = replyWith({ brief: reply.brief.split(OTHER).join('the other company') });
    const kept = situationFrom(r, cast.colleague, base.dealType, null, { dealType: cast.dealType, otherSide: cast.otherSide });
    expect(kept.form).toBe('colleague');
    expect(kept.situation.title).toBe(`API integration partnership: ${earlierColleague.name}'s question, a second look`);
  });

  test("a look-alike records the model that wrote its earlier scenario; a scenario with no earlier one, or an earlier one no model wrote, records none", async () => {
    const out = await generateScenario(new ScriptedProvider(good()), flipPlan(), held, NEW_ID);
    if (!out.ok) throw new Error(out.message);
    expect(earlier.generator_model).toBe('m');
    expect(out.value.scenario).toMatchObject({ generator_model: 'scripted', earlier_model: 'm' });
    // (A contrast pair with no cast is in generate.test.ts, beside the contrast pair's own test.) An earlier scenario with no model recorded (reviewed, or stored before the field) gives none.
    const unrecorded = content.withScenarios([{ ...earlier, generator_model: undefined }]);
    const none = await generateScenario(new ScriptedProvider(good()), flipPlan(), unrecorded, NEW_ID);
    if (!none.ok) throw new Error(none.message);
    expect('earlier_model' in none.value.scenario).toBe(false);
  });

  test("the title is made from the cast's deal type and other side, whatever the plan and the reply say", () => {
    const another = 'Brindlemoor Logistics';
    const r = replyWith({ counterparty: another, brief: `${reply.brief} ${another} is a neighbor of ${OTHER}.` });
    const cast = castOf(flipPlan(), held)!;
    // Without a cast the title takes the plan's deal type and the reply's other side; with one, the earlier scenario's, as the device keeps them.
    expect(situationFrom(r, cast.colleague, 'Data processing agreement').situation.title).toBe(`Data processing agreement: ${another}`);
    const kept = situationFrom(r, cast.colleague, 'Data processing agreement', null, { dealType: cast.dealType, otherSide: cast.otherSide }).situation;
    expect(kept.title).toBe(`API integration partnership: ${OTHER}, a second look`);
    expect(kept.title).toBe(`${earlier.title}, a second look`);
  });

  test('a reply that names another company, other side or colleague is refused and asked again', async () => {
    const wrongCompany = replyWith({ company: 'Harrowgate Freight', brief: `${reply.brief} Harrowgate Freight is the company's old name.` });
    const wrongOther = replyWith({ counterparty: 'Brindlemoor Logistics', brief: reply.brief.replace(OTHER, 'Brindlemoor Logistics') });
    const noCompany = replyWith({ company: '' });
    const otherColleague = colleagueFor('g-12').name === earlierColleague.name ? colleagueFor('g-13') : colleagueFor('g-12');
    const wrongColleague = replyWith({ brief: `${reply.brief} ${otherColleague.name} is also in the room.` });
    for (const [what, bad, path] of [['company', wrongCompany, 'company'], ['other side', wrongOther, 'counterparty'], ['no company', noCompany, 'company'], ['colleague', wrongColleague, 'brief']] as const) {
      const attempts: Attempt[] = [];
      const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...good()]);
      const out = await generateScenario(p, flipPlan(), held, NEW_ID, { onAttempt: (a) => attempts.push(a) });
      expect(out.ok ? [] : out.message, what).toEqual([]);
      const first = attempts.filter((a) => a.step === 'situation');
      expect(first[0].ok, what).toBe(false);
      expect(first[0].problems.some((x) => x.startsWith(`${path}: `)), `${what}: ${first[0].problems.join(' | ')}`).toBe(true);
      expect(first[1].ok, what).toBe(true);
      // Asked again with what was wrong, and the earlier reply not shown: the told-only form.
      expect(p.calls[1].user).toContain(FEEDBACK_HEAD);
      expect(p.calls[1].user).not.toContain(SHOWN_LEAD);
      if (path !== 'brief') expect(first[0].problems.every((x) => x.startsWith('company: ') || x.startsWith('counterparty: '))).toBe(true);
    }
  });

  test("the refusals the runner counts a look-alike's cast by, and the every-plan company refusal it counts apart, have the forms it counts by", () => {
    // The same forms as scripts/ttt-suite/src/controller.ts (CAST_REFUSAL_FORMS, COMPANY_NOT_IN_BRIEF_FORM): the runner cannot import this.
    const forms = {
      company: /^company: is ".*"; the earlier situation's company is ".*"$/,
      other: /^counterparty: is not ".*", the earlier situation's other side, standing in the brief$/,
      colleague: /^brief: names a different colleague \(/,
      notInBrief: /^company: ".*" does not stand in the brief as written$/,
    };
    const plan = flipPlan();
    const otherColleague = colleagueFor('g-12').name === earlierColleague.name ? colleagueFor('g-13') : colleagueFor('g-12');
    const wrongOther = replyWith({ counterparty: 'Brindlemoor Logistics', brief: reply.brief.replace(OTHER, 'Brindlemoor Logistics') });
    // The earlier company in the key, and the brief says it another way: only the every-plan refusal.
    const missing = replyWith({ brief: reply.brief.split(COMPANY).join('the company') });
    for (const [form, r] of [
      ['company', replyWith({ company: 'Harrowgate Freight', brief: `${reply.brief} Harrowgate Freight is the company's old name.` })], ['other', wrongOther],
      ['colleague', replyWith({ brief: `${reply.brief} ${otherColleague.name} is also in the room.` })], ['notInBrief', missing],
    ] as const) {
      const lines = findings(r, plan);
      expect(lines.filter((l) => forms[form].test(l)).length, `${form}: ${lines.join(' | ')}`).toBeGreaterThan(0);
      // Each real refusal has one form of the four, and the every-plan one is not a cast refusal.
      if (form === 'notInBrief') expect(lines.filter((l) => forms.company.test(l) || forms.other.test(l) || forms.colleague.test(l))).toEqual([]);
    }
  });

  test('the refusal that the brief does not hold the company\'s name tells the writer to write it exactly as the brief does, ending included', () => {
    const lines = situationFindings(situationOf(replyWith({ company: 'Larkspur Routing Inc.' }), flipPlan()), flipPlan(), held, NEW_ID).filter((f) => f.path === 'company' && f.problem.includes('does not stand in the brief'));
    expect(lines.length).toBe(1);
    expect(lines[0].says).toBe('is not in the brief as written; write "company" exactly as the brief names the company, word for word, with an ending such as "Inc." only if the brief has it');
  });

  test('names are compared as fixed strings after the usual tidying: spacing does not matter, case and spelling do', () => {
    const plan = flipPlan();
    expect(findings(replyWith({ company: `  Larkspur   Routing ` }), plan).filter((x) => x.startsWith('company'))).toEqual([]);
    expect(findings(replyWith({ company: 'larkspur routing' }), plan).some((x) => x.startsWith('company: '))).toBe(true);
    expect(findings(replyWith({ company: 'Larkspur Routing Inc' }), plan).some((x) => x.startsWith('company: '))).toBe(true);
    expect(findings(replyWith({ counterparty: 'Tidewell Cold Chains' }), plan).some((x) => x.startsWith('counterparty: '))).toBe(true);
    expect(findings(replyWith(), plan)).toEqual([]);
  });

  test('a company the brief does not hold as written is refused on every plan; a reply with no company is not refused where there is no cast', () => {
    const { flip: _f, ...unflipped } = flipPlan();
    const plain: GeneratePlan = { ...unflipped, kind: 'breaks_usual', contrastWith: null };
    const problems = (r: SituationReply) => situationFindings(situationFrom(r, earlierColleague, plain.dealType).situation, plain, content, NEW_ID).map((f) => f.problem);
    expect(problems(replyWith()).filter((x) => x.startsWith('company'))).toEqual([]);
    expect(problems(replyWith({ company: 'Quillon Freight' })).some((x) => x.startsWith('company: '))).toBe(true);
    expect(problems(replyWith({ company: 'larkspur routing' })).some((x) => x.startsWith('company: '))).toBe(true);
    expect(problems(replyWith({ company: '' }))).toEqual([]);
    const { company: _c, ...noKey } = replyWith();
    expect(problems(noKey as SituationReply)).toEqual([]);
  });

  test('an earlier scenario that records no company or no other side gives the contrast block made before, and a fresh colleague', () => {
    // A name of white space only records no name: the one rule the picker's flip condition shares (`recordsCast`).
    for (const hidden of [{ company: undefined }, { other_side: undefined }, { deal_type: undefined }, { company: ' \n ' }, { other_side: '\t' }, { deal_type: '  ' }]) {
      const c = content.withScenarios([{ ...earlier, ...hidden }]);
      const plan = flipPlan();
      expect(castOf(plan, c)).toBeNull();
      const { user } = situationPrompt(plan, c, NEW_ID);
      expect(user).toContain('Earlier scenario, which this one should resemble at first:');
      expect(user).not.toContain(LOOK_ALIKE_KEYS.head);
      expect(user).toContain(`The colleague who asks is ${colleagueFor(NEW_ID).name},`);
    }
  });
});

describe('the writer is given the earlier situation whole and told what stays and what changes', () => {
  const said = (d: 'leverage', p: string) => (CONTEXT_SAYS[d] as Record<string, string>)[p];

  test('the writer of a look-alike is given the earlier brief, message and facts and told what stays and what changes', () => {
    const plan = flipPlan('guided');
    const { user, system } = situationPrompt(plan, held, NEW_ID);
    // The earlier text, whole: brief, the colleague's message, each fact's question and text.
    expect(user).toContain(LOOK_ALIKE_KEYS.head);
    expect(user).toContain(earlier.brief);
    expect(user).toContain(earlier.ask.text);
    for (const f of earlier.facts) {
      expect(user).toContain(f.text);
      expect(user).toContain(earlier.suggestions.find((s) => s.fact === f.id)!.text);
    }
    // What stays: the same matter, the same names, kept exactly.
    expect(user).toContain(`${LOOK_ALIKE_KEYS.same}. ${LOOK_ALIKE_KEYS.names}: "company" is "${COMPANY}", "counterparty" is "${OTHER}", and the colleague is ${earlierColleague.name}, ${earlierColleague.role}.`);
    // What changes: the one circumstance, the earlier one's sentences, and nothing else.
    expect(user).toContain(`${LOOK_ALIKE_KEYS.differs}: ${said('leverage', 'ours_weak')}`);
    expect(user).toContain(`${LOOK_ALIKE_KEYS.changes}. The earlier circumstance was: ${said('leverage', 'even')}`);
    // Where it is told: in the brief at Guided.
    expect(user).toContain(LOOK_ALIKE_KEYS.inBrief);
    expect(system).not.toContain(LOOK_ALIKE_KEYS.head);
  });

  test('the writer is told to change every sentence that told the earlier circumstance and nothing else', () => {
    for (const level of ['guided', 'supported', 'independent'] as const) {
      const plan = flipPlan(level);
      const { user } = situationPrompt(plan, held, NEW_ID);
      const word = decidingFact(plan);
      // Told by the fact the app named at a level that says so, and by the brief at the first: two forms, one each.
      if (word === null) {
        expect(count(user, LOOK_ALIKE_KEYS.changes), level).toBe(1);
        expect(user).toContain(`${LOOK_ALIKE_KEYS.changes}. The earlier circumstance was: ${said('leverage', 'even')}`);
        expect(user).toContain(LOOK_ALIKE_KEYS.inBrief);
        expect(user).not.toContain(LOOK_ALIKE_KEYS.leftOut.split('{word}')[0]);
      } else {
        expect(user, level).not.toContain(LOOK_ALIKE_KEYS.changes);
        expect(count(user, withKey(LOOK_ALIKE_KEYS.leftOut, word)), level).toBe(1);
        // Only the named fact tells the new circumstance: nothing is told to be changed to fit it.
        expect(user, level).not.toContain('changed to fit');
        expect(user).toContain(`The earlier circumstance was: ${said('leverage', 'even')}`);
        expect(user).toContain(withKey(LOOK_ALIKE_KEYS.byFact, word));
        expect(user).not.toContain(LOOK_ALIKE_KEYS.inBrief);
      }
      // The block is told after what it tells about, before the rules.
      const told = user.indexOf(word === null ? LOOK_ALIKE_KEYS.changes : withKey(LOOK_ALIKE_KEYS.leftOut, word));
      expect(told).toBeGreaterThan(user.indexOf(LOOK_ALIKE_KEYS.head));
      expect(told).toBeLessThan(user.indexOf('Rules:'));
    }
  });

  test('no prompt tells the writer both to say nothing of the circumstance in the brief and to change the brief to fit the new one', () => {
    for (const level of ['guided', 'supported', 'independent'] as const) {
      const { user } = situationPrompt(flipPlan(level), held, NEW_ID);
      const lines = user.split('\n');
      const silent = lines.filter((l) => l.includes('say nothing of'));
      const changing = lines.filter((l) => l.includes('changed to fit the new one'));
      // The brief path changes the earlier text to fit; the fact path changes none of it, and leaves out whatever told the earlier circumstance.
      if (decidingFact(flipPlan(level)) === null) expect(changing.length, level).toBeGreaterThan(0);
      else expect(changing, level).toEqual([]);
      // A line that has the brief or the message say nothing of it is not the line that changes them, and no line does both.
      for (const l of [...silent, ...changing]) expect(silent.includes(l) && changing.includes(l) && /brief|message/.test(l), `${level}: ${l}`).toBe(false);
      // Where the brief and the message are told to say nothing of it, no line tells them to be changed to fit it.
      if (silent.length > 0) for (const l of changing) expect(/\b(brief|message)\b/.test(l), `${level}: ${l}`).toBe(false);
    }
  });

  describe("the prompt of a look-alike does not contradict itself", () => {
    const at = (level: 'guided' | 'supported') => situationPrompt(flipPlan(level), held, NEW_ID).user;
    const whatIfLead = LOOK_ALIKE_KEYS.whatIf;
    const earlierLead = 'The earlier circumstance was: ';
    const asked = 'said in one sentence as it would now be true of this situation: ';

    test('the rules say the company, the other side and the colleague are the earlier situation\'s, and tell no one to make them up', () => {
      for (const level of ['guided', 'supported'] as const) {
        const user = at(level);
        const rules = user.slice(user.indexOf('Rules:'));
        for (const makeUp of [SITUATION_KEYS.frame, SITUATION_KEYS.counterparty, SITUATION_KEYS.invented]) expect(user, `${level}: ${makeUp}`).not.toContain(makeUp);
        expect(rules).toContain(CAST_RULE_KEYS.frame.replace('{company}', `"${COMPANY}"`));
        expect(rules).toContain(CAST_RULE_KEYS.other.replace('{other}', `"${OTHER}"`));
        expect(rules).toContain(CAST_RULE_KEYS.colleague.replace('{name}', earlierColleague.name).replace('{role}', earlierColleague.role));
        expect(rules).toContain(CAST_RULE_KEYS.invented);
        // Every other rule is the rule of any plan.
        for (const kept of [SITUATION_KEYS.we, SITUATION_KEYS.first, SITUATION_KEYS.companyName, SITUATION_KEYS.counterpartyName, SITUATION_KEYS.vendors, SITUATION_KEYS.namesAsReal, SITUATION_KEYS.noReasons]) expect(rules, kept).toContain(kept);
      }
    });

    test("the what-if of the reply's variant is put after the block, introduced as the end of the session's, and the earlier circumstance appears only under its two labels", () => {
      for (const level of ['guided', 'supported'] as const) {
        const user = at(level);
        const from = said('leverage', 'even');
        expect(count(user, whatIfLead), level).toBe(1);
        expect(user).toContain(`${whatIfLead}: "changed_fact" is ${asked}${from} "still_holds" is false.`);
        // Not the old line, which called the earlier circumstance "would now be true" in the middle of the context lines.
        expect(user).not.toContain(CONTEXT_KEYS.changedTo);
        // After the block and its told lines, before the rules; never between the block and its told lines.
        const head = user.indexOf(LOOK_ALIKE_KEYS.head);
        const word = decidingFact(flipPlan(level));
        const lastTold = word === null ? user.indexOf(LOOK_ALIKE_KEYS.inBrief) : user.indexOf(withKey(LOOK_ALIKE_KEYS.byFact, word));
        expect(user.indexOf(whatIfLead), level).toBeGreaterThan(Math.max(head, lastTold));
        expect(user.indexOf(whatIfLead), level).toBeLessThan(user.indexOf('Rules:'));
        // The sentence for the earlier pole: said twice, once as the earlier circumstance and once as the what-if, and nowhere else.
        let at0 = user.indexOf(from);
        let n = 0;
        while (at0 !== -1) {
          n++;
          const before = user.slice(0, at0);
          expect(before.endsWith(earlierLead) || before.endsWith(`${whatIfLead}: "changed_fact" is ${asked}`), `${level}: unlabelled at ${at0}`).toBe(true);
          at0 = user.indexOf(from, at0 + 1);
        }
        expect(n, level).toBe(2);
        // The new circumstance is said as what is different now, and in no other line of the told block.
        expect(user).toContain(`${LOOK_ALIKE_KEYS.differs}: ${said('leverage', 'ours_weak')}`);
      }
    });

    test('a plan with no cast keeps its rules and its changed-fact line where they were', () => {
      const { flip: _f, ...unflipped } = flipPlan();
      const noCast = held.withScenarios([{ ...earlier, company: undefined }]);
      const cases: [GeneratePlan, Content][] = [[unflipped, held], [flipPlan(), noCast]];
      for (const [plan, c] of cases) {
        const user = situationPrompt(plan, c, NEW_ID).user;
        for (const makeUp of [SITUATION_KEYS.frame, SITUATION_KEYS.counterparty, SITUATION_KEYS.invented]) expect(user).toContain(makeUp);
        expect(user).not.toContain(CAST_RULE_KEYS.invented);
        expect(user).not.toContain(whatIfLead);
        if (plan.flip) {
          expect(user).toContain(`${CONTEXT_KEYS.changedTo}: ${said('leverage', 'even')} "still_holds" is false.`);
          expect(user.indexOf(CONTEXT_KEYS.changedTo)).toBeLessThan(user.indexOf('Rules:'));
        }
      }
    });
  });

  test('a plan with no cast is told none of it', () => {
    const { flip: _f, ...unflipped } = flipPlan();
    for (const plan of [unflipped, flipPlan('guided', { contrastWith: 'friday-signature' })]) {
      const { user } = situationPrompt(plan, held.withScenarios([]), NEW_ID);
      for (const key of [LOOK_ALIKE_KEYS.head, LOOK_ALIKE_KEYS.same, LOOK_ALIKE_KEYS.changes]) expect(user).not.toContain(key);
    }
  });
});

describe("a look-alike's reply is exempt from the copy checks only for the earlier scenario's own text", () => {
  const statementWords = () => content.depthProse!(ORCHARD)!.when.split(/\s+/).slice(0, ECHO_RUN).join(' ');
  const plan = flipPlan('guided');
  // A look-alike that keeps its cast is given no line (Task 43), so the line the no-cast plan is given stands for "the description" here.
  const line = () => anchorLine(plan, held.withScenarios([{ ...earlier, company: undefined }]), NEW_ID)!;
  const lineWords = () => line().split(/\s+/).slice(0, ECHO_RUN).join(' ');
  const echoes = (problems: string[]) => problems.filter((x) => x.includes('repeats the description it was given'));
  /** A held content whose earlier scenario also says `text` in its brief. */
  const earlierSaying = (text: string, over: Partial<Scenario> = {}) => content.withScenarios([{ ...earlier, brief: `${earlier.brief} ${text}.`, ...over }]);

  test("a look-alike's brief is not refused for holding the earlier brief's sentences, and any other plan's is refused as before", () => {
    for (const words of [statementWords(), lineWords()]) {
      const r = replyWith({ brief: `${reply.brief} ${words}.` });
      // Refused on a plan with no cast (the earlier scenario records no company), and on a cast plan whose earlier text does not hold it.
      expect(echoes(findings(r, plan, content.withScenarios([{ ...earlier, company: undefined }]))), words).not.toEqual([]);
      // On a cast plan whose earlier text does not hold it: refused for the statement's words; the line's words are not, the writer was given no line.
      if (words === lineWords()) expect(echoes(findings(r, plan)), words).toEqual([]);
      else expect(echoes(findings(r, plan)), words).not.toEqual([]);
      // Not refused where the earlier scenario's own brief holds those words, message and facts alike.
      expect(echoes(findings(r, plan, earlierSaying(words))), words).toEqual([]);
      expect(echoes(findings(replyWith({ ask: { text: `${reply.ask.text} ${words}.` } }, ), plan, content.withScenarios([{ ...earlier, ask: { ...earlier.ask, text: `${earlier.ask.text} ${words}.` } }]))), words).toEqual([]);
      const withFact = { ...earlier, facts: earlier.facts.map((f, i) => (i === 0 ? { ...f, text: `${f.text} ${words}.` } : f)) };
      expect(echoes(findings(r, plan, content.withScenarios([withFact]))), words).toEqual([]);
    }
  });

  test("a look-alike's reply that repeats the statement's words or an instruction is refused as on any plan", () => {
    const elsewhere = 'The orchard buyer would never agree to carry that risk alone.';
    // Words of the statement that the earlier text does not hold: refused, though the earlier scenario holds other sentences.
    const r = replyWith({ brief: `${reply.brief} ${statementWords()}.` });
    expect(echoes(findings(r, plan, earlierSaying(elsewhere)))).not.toEqual([]);
    // An instruction of the prompt, in the brief: refused though the earlier brief says it too (no exemption reaches it).
    const told = replyWith({ brief: `${reply.brief} You should ask about the date.` });
    const c = earlierSaying('You should ask about the date');
    expect(findings(told, plan, c).some((x) => x.startsWith('brief: tells the reader what to do'))).toBe(true);
    // The fact the app named: five words of it in the brief are refused, unless the earlier text holds them.
    const supported = flipPlan('supported');
    const word = decidingFact(supported)!;
    const fact = replyWith().facts[word as keyof SituationReply['facts']].text;
    const run = fact.split(/\s+/).slice(0, FACT_RUN + 1).join(' ');
    const holds = (r: SituationReply, c: Content) => findings(r, supported, c).some((x) => x.includes(`words in a row with the ${word} fact`));
    const leaking = replyWith({ brief: `${reply.brief} ${run}.` });
    // An earlier scenario whose own facts do not hold the run (they are other words), so only its brief can.
    const apart = (over: Partial<Scenario>) => content.withScenarios([{ ...earlier, facts: earlier.facts.map((f) => ({ ...f, text: `Nothing of ${f.word} is said here at all.` })), ...over }]);
    expect(holds(leaking, apart({}))).toBe(true);
    expect(holds(leaking, apart({ brief: `${earlier.brief} ${run}.` }))).toBe(false);
    expect(holds(leaking, apart({ company: undefined, brief: `${earlier.brief} ${run}.` }))).toBe(true);
  });

  test('nothing is refused for how alike the two are, but the text that is to tell the new circumstance: a reply that repeats every other earlier sentence is kept', () => {
    // The earlier text, word for word, with the company and the other side kept: the device judges nothing of likeness, except that the
    // brief, which tells the circumstance at this level, is not the earlier brief unchanged (`unchangedFindings`).
    const r = replyWith({ ask: { text: earlier.ask.text }, facts: Object.fromEntries(earlier.facts.map((f) => [f.word, { ...reply.facts[f.word as 'who'], text: f.text }])) as SituationReply['facts'] });
    expect(findings(r, plan)).toEqual([]);
    expect(findings({ ...r, brief: earlier.brief }, plan)).toEqual(['brief: the brief is the earlier one unchanged']);
  });
});

describe('the earlier text of a learner own scenario is never given', () => {
  const own = (): Scenario => ({
    ...ownScenario(),
    id: 'g-earlier', title: 'Zorblax quillfeather wombat', brief: 'Zorblax quillfeather wombat harrowgate brindlemoor pellucid saffron tamarind.',
    company: COMPANY, other_side: OTHER, deal_type: earlier.deal_type, industry: earlier.industry, context: { ...EARLIER_CONTEXT },
  });

  test("no part of an own scenario's text is in the prompt of a look-alike", () => {
    const o = own();
    expect(o.source).toBe('own');
    const c = content.withScenarios([o]);
    const plan = flipPlan();
    expect(castOf(plan, c)).toBeNull();
    const written = planAsWritten(plan, c);
    expect([written.kind, written.contrastWith, 'flip' in written]).toEqual(['breaks_usual', null, false]);
    const { system, user } = situationPrompt(plan, c, NEW_ID);
    const sent = `${system}\n${user}`;
    const fields = [o.title, o.brief, o.ask.text, o.ask.name, o.ask.role, ...o.facts.map((f) => f.text), ...o.suggestions.map((s) => s.text), ...(o.own ? [o.own.text, o.own.restated, ...o.own.stated] : [])];
    for (const f of fields.filter((x) => x.length >= 8)) expect(sent, f).not.toContain(f);
    // Every six-word run of the learner's words, wherever it would be.
    const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const runs = new Set(fields.flatMap((t) => words(t).flatMap((_, i, w) => (i + 6 <= w.length ? [w.slice(i, i + 6).join(' ')] : []))));
    const haystack = words(sent);
    const found = haystack.flatMap((_, i) => (i + 6 <= haystack.length ? [haystack.slice(i, i + 6).join(' ')] : [])).filter((r) => runs.has(r));
    expect(found).toEqual([]);
    expect(sent).not.toContain(LOOK_ALIKE_KEYS.head);
    expect(sent).not.toContain('Earlier scenario, which this one should resemble at first:');
  });
});

describe('the room of the situation prompt, at three sizes', () => {
  /** A sentence of exactly `n` characters, ending with a full stop and holding no other. */
  const sentence = (n: number, tag: string) => {
    let s = '';
    for (let i = 0; s.length < n; i++) s += `${s === '' ? '' : ' '}${tag}${i}`;
    let body = s.slice(0, n - 1);
    if (body.endsWith(' ')) body = `${body.slice(0, -1)}z`;
    // The app's sentence rule does not end a sentence after a single letter ("B."): the last word has more than one.
    if (/(^|\s)\S$/.test(body)) body = `${body.slice(0, -2)}zz`;
    return `${body}.`;
  };
  const sentences = (tag: string, ...lengths: number[]) => lengths.map((n, i) => sentence(n, `${tag}${i}x`)).join(' ');
  /** The first sentence of a text made of these sentences. */
  const first = (t: string) => sentencesOf(t)[0];
  /**
   * An earlier scenario with realistic sentences: the brief of five (895 characters), the message of two (440), each fact of two of
   * 150 and 149 (300) with a question of 200. `facts` replaces the facts' texts, by position.
   */
  const realistic = (facts: string[] = earlier.facts.map((f) => sentences(f.word[0], 150, 149)), over: Partial<Scenario> = {}): Scenario => ({
    ...earlier,
    brief: sentences('b', 180, 220, 200, 180, 111),
    ask: { ...earlier.ask, text: sentences('a', 200, 239) },
    facts: earlier.facts.map((f, i) => ({ ...f, text: facts[i] })),
    suggestions: earlier.suggestions.map((s) => ({ ...s, text: sentence(200, 'q') })),
    ...over,
  });
  const ROOM = roomOf('scenario', ['point', 'answer']);
  /** The numbers at each size (characters of the scenario text, of ROOM) and the steps of giving way taken; a change to either is a change of room. */
  const PIN = {
    // Task 43: a look-alike that keeps its cast is told no anchor line, so these moved by the room that sentence took (341 for the ordinary one).
    // Task 62 (R-BJ): the rule that says what "not mattering" means joined the situation's rules (97 characters), and the earlier text gave that room up.
    ordinary: 6605,
    longest: 7755, longestSteps: { questions: true, facts: true, brief: false, firstSentences: false }, longestTexts: [300, 300, 300, 150, 150, 150],
    // The line that says what the brief and the message must not carry joined the told lines of a look-alike on the 'fact' path and gave up
    // room (7720, 7670 and 7787); it is no longer told to a look-alike that keeps its cast (Task 36), so the room is what it was before it.
    composite: { most: 7800, least: 7707, steps: ['{"questions":true,"facts":true,"brief":false,"firstSentences":false}', '{"questions":true,"facts":true,"brief":true,"firstSentences":false}'] },
    briefCutSteps: { questions: true, facts: true, brief: true, firstSentences: false }, briefCut: 7692,
    firstSentencesCut: 7792,
  };
  const scenarioOf = (user: string) => user.slice('SCENARIO\n'.length);
  /** The text of each earlier fact as the prompt carries it, by question word. */
  const factTexts = (user: string): Record<string, string> => Object.fromEntries(['who', 'what', 'when', 'where', 'why', 'how'].map((w) => [w, new RegExp(`^- ${w}: (.*)$`, 'm').exec(user.slice(user.indexOf(LOOK_ALIKE_KEYS.head)))![1]]));
  const shownBrief = (user: string) => /^Earlier brief(?: \(its end is left out\))?: (.*)$/m.exec(user)![1];

  /**
   * What must hold at any size, said as properties: the prompt fits; the message is whole; each fact keeps its first sentence whole
   * wherever the last step (a first sentence cut at a word) did not apply, and a text is cut only at a sentence end then; the brief is
   * cut only where the six texts at their first sentences could not fit beside it whole, and at a sentence end, never below its first.
   */
  const holds = (user: string, gave: NonNullable<ReturnType<typeof situationGave>>, e: Scenario, label: string) => {
    const texts = factTexts(user);
    const n = scenarioOf(user).length;
    expect(n, label).toBeLessThanOrEqual(ROOM);
    expect(user, label).toContain(e.ask.text);
    for (const f of e.facts) {
      const shown = texts[f.word];
      if (gave.firstSentences) continue;
      expect(shown.startsWith(first(f.text)), `${label}: ${f.word} keeps its first sentence`).toBe(true);
      expect(f.text.startsWith(shown), `${label}: ${f.word} is cut at a sentence end `).toBe(true);
      expect(shown.endsWith('.'), `${label}: ${f.word} ends a sentence`).toBe(true);
    }
    const brief = shownBrief(user);
    if (!gave.brief) {
      expect(brief, label).toBe(e.brief);
      return;
    }
    // The brief was cut: at a sentence end, not below its first sentence, and only because the texts at their first sentences did not fit beside it whole.
    expect(e.brief.startsWith(brief), label).toBe(true);
    expect(brief.length, label).toBeLessThan(e.brief.length);
    expect(brief.length, label).toBeGreaterThanOrEqual(first(e.brief).length);
    expect(brief.endsWith('.'), label).toBe(true);
    const cutNote = ' (its end is left out)'.length;
    const withWholeBrief = n - Object.values(texts).reduce((t, x) => t + x.length, 0) - brief.length + e.brief.length - cutNote;
    const floors = e.facts.reduce((t, f) => t + first(f.text).length, 0);
    expect(withWholeBrief + floors, `${label}: the brief is cut only where the first sentences did not fit beside it whole`).toBeGreaterThan(ROOM);
  };

  /** The longest rest (the composite longest of the first report: the card's longest line, the longest statement, three dimensions, 4562 characters). */
  const longestRest = (e: Scenario) => {
    const card = { ...habitCard({ id: 'plain', words: ['alpha', 'beta'] }), when_to_use: [`${'Alpha deals near a deadline '.repeat(20)}END`] };
    const c: Content = { ...stubContent([card]).withScenarios([e]), depthProse: () => ({ when: `${'w'.repeat(239)}.` }) };
    const ctx: Context = { stakes: 'high', complexity: 'high', reversibility: 'hard', time: 'ample', leverage: 'ours_strong', resources: 'ample', relationship: 'ongoing', watching: 'outlier' };
    const tags = [{ dimension: 'complexity', pole: 'high' }, { dimension: 'relationship', pole: 'ongoing' }] as const;
    const plans = (['guided', 'supported'] as const).flatMap((level) => ([['even', 'ours_weak'], ['ours_weak', 'ours_strong']] as const).map(([from, to]): GeneratePlan => ({
      ...base, level, kind: 'contrast_pair', contrastWith: e.id, industry: 'cloud infrastructure provider', dealType: e.deal_type!, topics: [], lenses: ['depth'], anchor: 'plain',
      context: { ...ctx, leverage: to }, flip: { dimension: 'leverage', from, to },
      targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits, depth: { level: 'concede', statement: 'plain.x', tags: [...tags], call: 'expert', detail: 'expert', placed: false } }],
    })));
    return { c, plans, ids: Array.from({ length: 24 }, (_, i) => `g-${i}`) };
  };
  /** Every plan and id of the longest rest: the same prompt length, the same steps. */
  const acrossLongestRest = (e: Scenario, check: (user: string, gave: NonNullable<ReturnType<typeof situationGave>>, label: string) => void) => {
    const { c, plans, ids } = longestRest(e);
    const lengths = new Set<number>();
    const steps = new Set<string>();
    for (const plan of plans) {
      for (const id of ids) {
        const gave = situationGave(plan, c, id)!;
        const { system, user } = situationPrompt(plan, c, id);
        expect(system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN + SLOTS.card * CHARS_PER_TOKEN + 2);
        check(user, gave, `${plan.level} ${id}`);
        lengths.add(scenarioOf(user).length);
        steps.add(JSON.stringify(gave));
      }
    }
    return { most: Math.max(...lengths), least: Math.min(...lengths), steps: [...steps] };
  };

  test("an ordinary earlier text on an ordinary rest is given whole, the facts' questions included", () => {
    const plan = flipPlan('guided');
    const gave = situationGave(plan, held, NEW_ID);
    expect(gave).toEqual({ questions: false, facts: false, brief: false, firstSentences: false });
    const { user } = situationPrompt(plan, held, NEW_ID);
    expect(scenarioOf(user).length).toBe(PIN.ordinary);
    // Task 62: a look-alike that keeps its cast holds the "not mattering" rule once, whole.
    expect(user.split('A fact that supports or explains what counsel should do here is never marked as not mattering.').length - 1).toBe(1);
    for (const s of earlier.suggestions) expect(user).toContain(s.text);
  });

  test('the longest earlier text (900 / 440 / six facts of 300) on an ordinary rest: the questions go, then the texts share the room by whole sentences; the brief and the message are whole', () => {
    const longest = realistic();
    const c = content.withScenarios([longest]);
    const plan = flipPlan('guided');
    const gave = situationGave(plan, c, NEW_ID)!;
    const { user } = situationPrompt(plan, c, NEW_ID);
    holds(user, gave, longest, 'longest on ordinary');
    expect(gave).toEqual(PIN.longestSteps);
    expect(scenarioOf(user).length).toBe(PIN.longest);
    expect(user).toContain(longest.brief);
    for (const s of longest.suggestions) expect(user).not.toContain(s.text);
    expect(Object.values(factTexts(user)).map((t) => t.length)).toEqual(PIN.longestTexts);
  });

  test('the composite longest (the longest earlier text on the longest rest): every plan and id keeps each first sentence whole, and the numbers are pinned', () => {
    const longest = realistic(undefined, { ask: { name: 'Zed', role: 'Owner', text: sentences('a', 200, 239) } });
    const seen = acrossLongestRest(longest, (user, gave, label) => holds(user, gave, longest, label));
    expect({ most: seen.most, least: seen.least, steps: seen.steps }).toEqual(PIN.composite);
  });

  test("the exemption covers an earlier fact's question only when the question was given to the writer", () => {
    const plan = flipPlan('guided');
    const words = content.depthProse!(ORCHARD)!.when.split(/\s+/).slice(0, ECHO_RUN).join(' ');
    const r = replyWith({ brief: `${reply.brief} ${words}.` });
    const asking = (e: Scenario): Scenario => ({ ...e, suggestions: e.suggestions.map((s, i) => (i === 0 ? { ...s, text: `${words}?` } : s)) });
    const echoes = (c: Content) => findings(r, plan, c).filter((x) => x.includes('repeats the description it was given'));
    // Given (the whole earlier text fits): the words are the earlier text's own, and not refused.
    const given = content.withScenarios([asking(earlier)]);
    expect(situationGave(plan, given, NEW_ID)!.questions).toBe(false);
    expect(situationPrompt(plan, given, NEW_ID).user).toContain(`${words}?`);
    expect(echoes(given)).toEqual([]);
    // Dropped (the longest text does not fit whole): the writer never saw them, and they are refused as on any plan.
    const dropped = content.withScenarios([asking(realistic())]);
    expect(situationGave(plan, dropped, NEW_ID)!.questions).toBe(true);
    expect(situationPrompt(plan, dropped, NEW_ID).user).not.toContain(`${words}?`);
    expect(echoes(dropped)).not.toEqual([]);
  });

  test("the room is the scenario, point and answer slots' together, always on a look-alike that carries the earlier text, and needed by the longest", () => {
    expect(ROOM).toBe((SLOTS.scenario + SLOTS.point + SLOTS.answer) * CHARS_PER_TOKEN);
    const longest = realistic();
    const plan = flipPlan();
    // The earlier text is what the room is for: the longest one on an ordinary rest is past the room the point slot alone adds.
    const big = situationPrompt(plan, content.withScenarios([longest]), NEW_ID);
    expect(scenarioOf(big.user).length).toBeGreaterThan(roomOf('scenario', ['point']));
    // An ordinary one is lent the same room: one rule, not "when needed". The answer slot stays empty, so a re-ask shows nothing of it.
    expect(situationGave(plan, held, NEW_ID)).not.toBeNull();
  });

  test('a short fact beside five long ones: the room its text leaves is given to the others, and no text that was cut could have kept one more sentence', () => {
    // Texts of 40 and, for the others, 150 + 60 characters, in the longest rest's room.
    const facts = earlier.facts.map((f, i) => (i === 0 ? sentence(40, 's') : sentences(f.word[0], 150, 60)));
    // A look-alike that keeps its cast is told no anchor line (Task 43), which freed about 340 characters of the longest rest: the earlier
    // message here is that much longer, so the room is as tight as it was.
    const e = realistic(facts, { ask: { ...earlier.ask, text: sentences('a', 200, 239, 340) } });
    const seen = acrossLongestRest(e, (user, gave, label) => {
      holds(user, gave, e, label);
      expect(gave.firstSentences, label).toBe(false);
      const texts = factTexts(user);
      expect(texts[e.facts[0].word], label).toBe(facts[0]);
      const left = ROOM - scenarioOf(user).length;
      let cut = 0;
      for (const f of e.facts) {
        if (texts[f.word] === f.text) continue;
        cut++;
        // The next sentence of a cut text, and the space before it, did not fit the room left.
        expect(left, `${label}: ${f.word} could have kept another sentence`).toBeLessThan(f.text.length - texts[f.word].length);
      }
      expect(cut, label).toBeLessThanOrEqual(5);
    });
    expect(seen.steps.every((s) => JSON.parse(s).facts === true)).toBe(true);
  });

  test('a fact of one long sentence is kept whole beside facts of two, and the others are cut around it', () => {
    const facts = earlier.facts.map((f, i) => (i === 3 ? sentence(200, 'L') : sentences(f.word[0], 150, 149)));
    const e = realistic(facts);
    acrossLongestRest(e, (user, gave, label) => {
      holds(user, gave, e, label);
      expect(factTexts(user)[e.facts[3].word], label).toBe(facts[3]);
    });
  });

  test("a first sentence is found by the app's own sentence rule: a name with \"Inc.\", \"U.S.\", \"No. 3\" or \"Dr.\" is not where it ends", () => {
    const openings = [
      ['Tidewell Cold Chain, Inc. sent a notice on 3 March.', 'It names a cure period of ten days and says nothing of the cap or of the other terms it wants.'],
      ['The U.S. entity signs for the whole group and holds its own insurance against such claims.', 'Its parent does not sign.'],
      ['Under No. 3 of the order form, the supplier may suspend the service after notice of ten days.', 'Nothing else in it allows that.'],
      ['Dr. Okafor leads the team that owns the integration and answers to the head of engineering.', 'She is on leave in May.'],
    ];
    // The room is tight: two facts of long first sentences, a brief whose first sentence is long and names a company with "Inc.".
    const facts = earlier.facts.map((f, i) => (i < 4 ? openings[i].join(' ') : sentences(f.word[0], 250, 49)));
    // The rule itself, on these strings: none of the stops above ends a sentence.
    for (const [a, b] of openings) expect(sentencesOf(`${a} ${b}`)).toEqual([a, b]);
    const opening = `Larkspur Routing, Inc. sends a notice on 3 March ${sentence(280, 'o').slice(0, -1)} and the matter is open.`;
    const e = realistic(facts, { brief: `${opening} ${sentences('b', 300, 200)}` });
    expect(sentencesOf(e.brief)[0]).toBe(opening);
    acrossLongestRest(e, (user, gave, label) => {
      holds(user, gave, e, label);
      const texts = factTexts(user);
      for (let i = 0; i < 4; i++) expect(texts[e.facts[i].word].startsWith(openings[i][0]), `${label}: ${e.facts[i].word}`).toBe(true);
      expect(shownBrief(user).startsWith(sentencesOf(e.brief)[0]), label).toBe(true);
    });
  });

  test('only where even that does not fit are the longest first sentences cut first, and a shorter one stays whole', () => {
    const lengths = [250, 250, 250, 250, 40, 30];
    const facts = earlier.facts.map((f, i) => sentences(f.word[0], lengths[i], 49));
    // The earlier message is 340 characters longer than a reply holds, for the room the missing anchor line freed (Task 43).
    const e = realistic(facts, { brief: sentence(895, 'b'), ask: { ...earlier.ask, text: sentences('a', 200, 239, 340) } });
    acrossLongestRest(e, (user, gave, label) => {
      expect(gave.firstSentences, label).toBe(true);
      const texts = factTexts(user);
      e.facts.forEach((f, i) => {
        const t = texts[f.word];
        if (lengths[i] > 100) expect(t.endsWith('…'), `${label}: ${f.word} is cut`).toBe(true);
        else expect(t, `${label}: ${f.word} stays whole`).toBe(first(f.text));
      });
    });
  });

  test('a name made up by the writer in the cast is put into the rules as written: "$&" and "$1" are not read as replacements', () => {
    const e = earlierWritten({ company: 'Pay$&Co $1', other_side: 'A$1B $$', ask: { ...earlier.ask, name: 'Zed$&', role: 'Head $1' } });
    const user = situationPrompt(flipPlan(), held.withScenarios([e]), NEW_ID).user;
    const rules = user.slice(user.indexOf('Rules:'));
    expect(rules).toContain(CAST_RULE_KEYS.frame.replace('{company}', () => '"Pay$&Co $1"'));
    expect(rules).toContain(CAST_RULE_KEYS.other.replace('{other}', () => '"A$1B $$"'));
    expect(rules).toContain(CAST_RULE_KEYS.colleague.replace('{name}', () => 'Zed$&').replace('{role}', () => 'Head $1'));
  });

  test('only where the six first sentences do not fit beside the brief whole is the brief cut, at a sentence end and never below its first; the message and the told lines never are', () => {
    // A message far past what a reply may hold, so that the texts at their first sentences and the brief whole do not fit: the third step.
    const big = realistic(undefined, { ask: { ...earlier.ask, text: sentences('m', 550, 547) } });
    const c = content.withScenarios([big]);
    const plan = flipPlan('guided');
    const gave = situationGave(plan, c, NEW_ID)!;
    const { user } = situationPrompt(plan, c, NEW_ID);
    expect(gave).toEqual(PIN.briefCutSteps);
    holds(user, gave, big, 'message of 1098');
    expect(user).toContain(`${LOOK_ALIKE_KEYS.changes}. The earlier circumstance was: ${(CONTEXT_SAYS.leverage as Record<string, string>).even}`);
    expect(shownBrief(user).length).toBeGreaterThanOrEqual(first(big.brief).length);
    expect(scenarioOf(user).length).toBe(PIN.briefCut);
  });

  test('only where even that does not fit are first sentences cut at a word with the mark, the longest first; a brief of one sentence is not cut', () => {
    // First sentences of 250 characters, and a brief that is one sentence: the six first sentences cannot fit in the longest rest.
    const facts = earlier.facts.map((f) => sentences(f.word[0], 250, 49));
    const e = realistic(facts, { brief: sentence(895, 'b') });
    const seen = acrossLongestRest(e, (user, gave, label) => {
      expect(gave, label).toEqual({ questions: true, facts: true, brief: false, firstSentences: true });
      holds(user, gave, e, label);
      expect(shownBrief(user), label).toBe(e.brief);
      const lengths = Object.values(factTexts(user)).map((t) => t.length);
      // The longest were cut: all to the same most, and each cut text ends with the mark at a word; none was left past it.
      const most = Math.max(...lengths);
      for (const f of e.facts) {
        const t = factTexts(user)[f.word];
        expect(t.endsWith('…'), `${label}: ${f.word}`).toBe(true);
        expect(first(f.text).startsWith(t.slice(0, -1)), label).toBe(true);
        expect(t.length, label).toBeLessThanOrEqual(most);
      }
    });
    expect(seen.most).toBe(PIN.firstSentencesCut);
  });

  test('a prompt that cannot give the earlier text enough room, given what must never be cut, is refused as unusable with that reason and no call is made', async () => {
    const huge = { ...realistic(), ask: { ...earlier.ask, text: 'x'.repeat(9000) } };
    const p = new ScriptedProvider(good());
    const out = await generateScenario(p, flipPlan(), content.withScenarios([huge]), NEW_ID);
    if (out.ok) throw new Error('written');
    expect(out.reason).toBe('unusable');
    expect(out.message).toMatch(/^This plan could not be written: The earlier situation needs \d+ characters at the least; the room is \d+\.$/);
    expect(p.calls.length).toBe(0);
  });
});

describe('a look-alike that changed nothing is refused, and no written text speaks of an earlier version or of the learner', () => {
  const said = (CONTEXT_SAYS.leverage as Record<string, string>)[FLIP.to];
  const earlierFact = (word: 'why') => earlier.facts.find((f) => f.word === word)!.text;
  const withFact = (word: 'why', text: string) => replyWith({ facts: { ...clone(reply.facts), [word]: { ...reply.facts[word], text } } });
  const named = (lines: string[], form: RegExp) => lines.filter((l) => form.test(l));

  test('a look-alike whose named fact is the earlier fact unchanged is refused and asked again, and one that differs is kept', async () => {
    const plan = flipPlan('supported');
    expect(decidingFact(plan)).toBe('why');
    const unchanged = withFact('why', earlierFact('why'));
    const found = situationFindings(situationOf(unchanged, plan), plan, held, NEW_ID, situationGave(plan, held, NEW_ID)).filter((f) => UNCHANGED_FACT_FORM.test(f.problem));
    expect(found.length).toBe(1);
    expect(found[0].path).toBe('facts.4.text');
    // The line told to the model: exact, ending with the sentence's own full stop and no other.
    expect(found[0].says).toBe(`the "why" fact is the earlier one unchanged; it now tells what is different: ${said}`);
    expect(found[0].says!.endsWith('..')).toBe(false);
    // After the usual tidying: white space does not make it another text.
    const spaced = withFact('why', `  ${earlierFact('why').replace(/ /g, '  ')}\n`);
    expect(named(findings(spaced, plan), UNCHANGED_FACT_FORM).length).toBe(1);
    // Equality is all it tests: one word changed is kept, and so is the default reply, which differs from the earlier text.
    const oneWord = withFact('why', earlierFact('why').replace('trade show', 'trade fair'));
    expect(named(findings(oneWord, plan), UNCHANGED_FACT_FORM)).toEqual([]);
    expect(findings(replyWith(), plan)).toEqual([]);
    // Asked again with what was wrong, then kept.
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: unchanged }, ...good()]);
    const out = await generateScenario(p, plan, held, NEW_ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok ? [] : out.message).toEqual([]);
    const first = attempts.filter((a) => a.step === 'situation');
    expect(first[0].ok).toBe(false);
    expect(first[0].problems.filter((x) => UNCHANGED_FACT_FORM.test(x)).length).toBe(1);
    expect(first[1].ok).toBe(true);
    expect(p.calls[1].user).toContain(FEEDBACK_HEAD);
    expect(p.calls[1].user).toContain(`- the why fact's text: the "why" fact is the earlier one unchanged; it now tells what is different: ${said}`);
    // The brief unchanged is not this plan's check: the fact tells the circumstance here.
    expect(named(findings(replyWith({ brief: earlier.brief }), plan), UNCHANGED_BRIEF_FORM)).toEqual([]);
  });

  test('at the first level a look-alike whose brief is the earlier brief unchanged is refused', async () => {
    const plan = flipPlan('guided');
    expect(decidingFact(plan)).toBeNull();
    const unchanged = replyWith({ brief: earlier.brief });
    const found = situationFindings(situationOf(unchanged, plan), plan, held, NEW_ID, situationGave(plan, held, NEW_ID)).filter((f) => UNCHANGED_BRIEF_FORM.test(f.problem));
    expect(found.length).toBe(1);
    expect(found[0].path).toBe('brief');
    expect(found[0].says).toBe(`the brief is the earlier one unchanged; it now tells what is different: ${said}`);
    expect(named(findings(replyWith({ brief: `  ${earlier.brief.replace(/ /g, '  ')} ` }), plan), UNCHANGED_BRIEF_FORM).length).toBe(1);
    expect(named(findings(replyWith({ brief: earlier.brief.replace('by the 14th', 'by the 20th') }), plan), UNCHANGED_BRIEF_FORM)).toEqual([]);
    // The fact is not this plan's check at the first level.
    expect(named(findings(withFact('why', earlierFact('why')), plan), UNCHANGED_FACT_FORM)).toEqual([]);
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: unchanged }, ...good()]);
    const out = await generateScenario(p, plan, held, NEW_ID);
    expect(out.ok ? [] : out.message).toEqual([]);
    expect(p.calls[1].user).toContain(`- the brief: the brief is the earlier one unchanged; it now tells what is different: ${said}`);
  });

  test('a look-alike with no cast is not held to it', () => {
    // With no cast the colleague is drawn afresh, so the unchanged brief names that colleague (the finding about a different colleague is not this test's).
    const swap = (t: string) => t.replaceAll(earlierColleague.name, colleagueFor(NEW_ID).name).replaceAll(earlierColleague.role, colleagueFor(NEW_ID).role);
    const unchangedAll = replyWith({ brief: swap(earlier.brief), facts: { ...clone(reply.facts), why: { ...reply.facts.why, text: earlierFact('why') } } });
    const noCast = held.withScenarios([{ ...earlier, brief: swap(earlier.brief), company: undefined }]);
    for (const level of ['guided', 'supported'] as const) {
      const plan = flipPlan(level);
      expect(castOf(plan, noCast)).toBeNull();
      const lines = situationFindings(situationOf(unchangedAll, plan, noCast), plan, noCast, NEW_ID).map((f) => f.problem);
      // The whole list is empty: a check that threw ("could not be checked") would be a finding too, and is not hidden by a filter.
      expect(lines, level).toEqual([]);
    }
    // And a plan with no flip at all.
    const { flip: _f, ...unflipped } = flipPlan('supported');
    const plain: GeneratePlan = { ...unflipped, kind: 'breaks_usual', contrastWith: null };
    const lines = situationFindings(situationFrom(unchangedAll, colleagueFor(NEW_ID), plain.dealType, decidingFact(plain)).situation, plain, held, NEW_ID).map((f) => f.problem);
    expect(lines).toEqual([]);
  });

  describe('a text that speaks of an earlier version, and one that speaks of the learner', () => {
    const SPEAKS = (path: string) => (l: string) => l.startsWith(`${path}: speaks of an earlier version of this situation; write it as the situation stands, with no word of an earlier one`);
    const ABOUT = (path: string) => (l: string) => l === `${path}: speaks about the learner; this is said to the learner`;
    /** A written look-alike, and what the device finds in it as a whole. */
    async function written(plan = flipPlan('supported')) {
      const out = await generateScenario(new ScriptedProvider(good()), plan, held, NEW_ID);
      if (!out.ok) throw new Error(out.message);
      return { plan, s: out.value.scenario, problems: (s: Scenario) => generatedProblems(s, held, plan, situationGave(plan, held, NEW_ID)) };
    }
    const setPoint = (s: Scenario, i: number, over: (p: Scenario['points'][number]) => Partial<Scenario['points'][number]>): Scenario => ({
      ...s, points: s.points.map((p, k) => (k === i ? { ...p, ...over(p) } : p)),
    });

    test('a text that speaks of the earlier version or the earlier situation is refused in each learner-visible field, and the fixed first question is not', async () => {
      const { plan, s, problems } = await written();
      expect(problems(s)).toEqual([]);
      const device = contrastPoint(plan);
      expect(s.points[device].question).toBe(CONTRAST_QUESTION);
      const hit = 'Like the earlier version of this deal, it matters.';
      const fieldsOf: [string, Scenario][] = [
        ['brief', { ...s, brief: `${s.brief} ${hit}` }],
        ['ask.text', { ...s, ask: { ...s.ask, text: `${s.ask.text} ${hit}` } }],
        ...s.facts.flatMap((_f, i): [string, Scenario][] => [
          [`facts.${i}.text`, { ...s, facts: s.facts.map((x, k) => (k === i ? { ...x, text: `${x.text} ${hit}` } : x)) }],
          [`facts.${i}.why`, { ...s, facts: s.facts.map((x, k) => (k === i ? { ...x, why: `${x.why} ${hit}` } : x)) }],
          [`suggestions.${i}.text`, { ...s, suggestions: s.suggestions.map((x, k) => (k === i ? { ...x, text: `${hit} ${x.text}` } : x)) }],
        ]),
        // The changed fact is read by the learner, so it is held to the rule too.
        ['variant.changed_fact', { ...s, variant: { ...s.variant!, changed_fact: `${s.variant!.changed_fact} ${hit}` } }],
        ['points.1.question', setPoint(s, 1, (p) => ({ question: `${hit} ${p.question}` }))],
        ['points.1.notices.0.label', setPoint(s, 1, (p) => ({ notices: p.notices.map((n, j) => (j === 0 ? { ...n, label: 'Saw the earlier situation again' } : n)) }))],
        ['points.1.notices.0.text', setPoint(s, 1, (p) => ({ notices: p.notices.map((n, j) => (j === 0 ? { ...n, text: `${n.text} ${hit}` } : n)) }))],
        ['points.1.reveal', setPoint(s, 1, (p) => ({ reveal: `${p.reveal} It matches the previous scenario.` }))],
      ];
      for (const [path, m] of fieldsOf) expect(problems(m).filter(SPEAKS(path)).length, path).toBe(1);
      // The fixed first question is the device's: whatever it says, no model chose it, and this rule does not judge it.
      const spoken = setPoint(s, device, () => ({ question: `${CONTRAST_QUESTION} The earlier version.` }));
      expect(problems(spoken).filter((l) => l.startsWith(`points.${device}.question: speaks of`))).toEqual([]);
      // Its other texts are a model's: a reveal of that point is held to it.
      expect(problems(setPoint(s, device, (p) => ({ reveal: `${p.reveal} The previous situation said so.` }))).filter(SPEAKS(`points.${device}.reveal`)).length).toBe(1);
    });

    test('the phrases are whole words, in any case, and a plan with no flip is held to them as well', async () => {
      const { plan, s, problems } = await written();
      const refused = (text: string) => problems({ ...s, brief: `${s.brief} ${text}` }).some(SPEAKS('brief'));
      for (const phrase of ['the earlier version', 'the earlier situation', 'the earlier scenario', 'the previous version', 'the previous situation', 'the previous scenario', 'look-alike', 'lookalike']) {
        expect(refused(`It is ${phrase}.`), phrase).toBe(true);
        expect(refused(`It is ${phrase.toUpperCase()}.`), phrase).toBe(true);
        expect(refused(`It is ${phrase}s.`), `${phrase}s`).toBe(false);
        expect(refused(`It is un${phrase}.`), `un${phrase}`).toBe(false);
      }
      expect(refused('It is the  earlier\nversion.')).toBe(true);
      // Phrases that are not on the list are not refused.
      for (const other of ['an earlier version', 'the earlier draft', 'the earlier clause', 'a look alike']) expect(refused(`It is ${other}.`), other).toBe(false);
      // A plan with no flip: the same rule, on the same fields.
      const { flip: _f, ...unflipped } = plan;
      const plain: GeneratePlan = { ...unflipped, kind: 'breaks_usual', contrastWith: null };
      expect(generatedProblems({ ...s, brief: `${s.brief} The look-alike was there.` }, content, plain).some(SPEAKS('brief'))).toBe(true);
      expect(generatedProblems(s, content, plain).some((l) => l.includes('speaks of an earlier version'))).toBe(false);
    });

    test('a reveal, a notice or a gloss that speaks of the learner is refused', async () => {
      const { s, problems } = await written();
      expect(problems(s).filter((l) => l.includes('speaks about the learner'))).toEqual([]);
      const cases: [string, Scenario][] = [
        ['points.1.reveal', setPoint(s, 1, (p) => ({ reveal: `${p.reveal} The learner needs to recognize the risk.` }))],
        ['points.1.notices.0.label', setPoint(s, 1, (p) => ({ notices: p.notices.map((n, j) => (j === 0 ? { ...n, label: 'Learner identified the risk' } : n)) }))],
        ['points.1.notices.1.label', setPoint(s, 1, (p) => ({ notices: p.notices.map((n, j) => (j === 1 ? { ...n, label: "Saw the learner's blind spot" } : n)) }))],
        ['points.1.notices.0.text', setPoint(s, 1, (p) => ({ notices: p.notices.map((n, j) => (j === 0 ? { ...n, text: 'Here each learner should see the cap.' } : n)) }))],
        ['facts.2.why', { ...s, facts: s.facts.map((x, k) => (k === 2 ? { ...x, why: 'This is what the learner must find.' } : x)) }],
        ['facts.0.why', { ...s, facts: s.facts.map((x, k) => (k === 0 ? { ...x, why: 'THE LEARNER needs it.' } : x)) }],
      ];
      for (const [path, m] of cases) expect(problems(m).filter(ABOUT(path)).length, path).toBe(1);
      // A notice's text that says "the learner" was refused already, by the older rule, in its own words: once, not twice.
      const older = problems(setPoint(s, 1, (p) => ({ notices: p.notices.map((n, j) => (j === 0 ? { ...n, text: 'Here the learner should see the cap.' } : n)) })));
      expect(older.filter((l) => l === 'points.1.notices.0.text: is about the learner; a notice states the specific in this situation').length).toBe(1);
      expect(older.filter(ABOUT('points.1.notices.0.text'))).toEqual([]);
      // The brief and the message are not what this rule reads.
      expect(problems({ ...s, brief: `${s.brief} The learner is told.` }).filter((l) => l.includes('speaks about the learner'))).toEqual([]);
      // A deal's own use of the word, where it is not "the learner" and not the first word, is not refused: a deal about a learning product.
      expect(problems(setPoint(s, 1, (p) => ({ reveal: `${p.reveal} The platform must support 50,000 concurrent learners.` }))).filter(ABOUT('points.1.reveal'))).toEqual([]);
      expect(problems({ ...s, facts: s.facts.map((x, k) => (k === 2 ? { ...x, why: 'It sets the 50,000 learner capacity the buyer needs.' } : x)) }).filter(ABOUT('facts.2.why'))).toEqual([]);
      // The four shapes of a deal's own use that the narrowed rule spares (invented words): a plural in a figure, a singular modifier after
      // a figure, a singular modifier after an adjective, and a plural in a notice's text.
      const spared: [string, Scenario][] = [
        ['points.1.reveal', setPoint(s, 1, (p) => ({ reveal: `${p.reveal} The seats are sold per 2,000 enrolled learners.` }))],
        ['points.1.reveal', setPoint(s, 1, (p) => ({ reveal: `${p.reveal} The plan prices a 1,200 learner seat.` }))],
        ['facts.2.why', { ...s, facts: s.facts.map((x, k) => (k === 2 ? { ...x, why: 'It fixes the monthly active learner limit.' } : x)) }],
        ['points.1.notices.0.text', setPoint(s, 1, (p) => ({ notices: p.notices.map((n, j) => (j === 0 ? { ...n, text: 'The term caps how many learners may log in at once.' } : n)) }))],
      ];
      for (const [path, m] of spared) expect(problems(m).filter(ABOUT(path)), path).toEqual([]);
    });

    test("a written point that speaks of the learner or an earlier version is asked again with the device's line", async () => {
      const plan = flipPlan('supported');
      const bad = { ...points[1], reveal: `The learner needs to see that the 15th is a date of Ingrid's, as in the earlier version.` };
      const attempts: Attempt[] = [];
      const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: replyWith() }, { purpose: 'generate_point', reply: bad }, ...good().slice(1)]);
      const out = await generateScenario(p, plan, held, NEW_ID, { onAttempt: (a) => attempts.push(a) });
      expect(out.ok ? [] : out.message).toEqual([]);
      const first = attempts.find((a) => a.step === 'point')!;
      expect(first.ok).toBe(false);
      expect(first.problems.some((l) => SPEAKS('points.0.reveal')(l))).toBe(true);
      expect(first.problems.some((l) => ABOUT('points.0.reveal')(l))).toBe(true);
      // The re-ask shows the refused reply and then the lines (REASK_HEAD), or the lines alone where it does not fit (FEEDBACK_HEAD).
      const again = p.calls.find((c, i) => i > 1 && (c.user.includes(REASK_HEAD) || c.user.includes(FEEDBACK_HEAD)))!;
      expect(again.user).toContain('- the reveal: speaks about the learner; this is said to the learner');
      expect(again.user).toContain('- the reveal: speaks of an earlier version of this situation; write it as the situation stands, with no word of an earlier one');
    });
  });

  test('the forms the runner counts these refusals by are the forms of the real refusals', async () => {
    const plan = flipPlan('supported');
    const lines = findings(withFact('why', earlierFact('why')), plan);
    expect(lines.filter((l) => UNCHANGED_FACT_FORM.test(l)).length).toBe(1);
    const guided = findings(replyWith({ brief: earlier.brief }), flipPlan('guided'));
    expect(guided.filter((l) => UNCHANGED_BRIEF_FORM.test(l)).length).toBe(1);
    // Each form holds for its refusal alone.
    expect(lines.some((l) => UNCHANGED_BRIEF_FORM.test(l) || SPEAKS_OF_EARLIER_FORM.test(l) || SPEAKS_OF_LEARNER_FORM.test(l))).toBe(false);
    expect(guided.some((l) => UNCHANGED_FACT_FORM.test(l) || SPEAKS_OF_EARLIER_FORM.test(l) || SPEAKS_OF_LEARNER_FORM.test(l))).toBe(false);
    const out = await generateScenario(new ScriptedProvider(good()), plan, held, NEW_ID);
    if (!out.ok) throw new Error(out.message);
    const s = out.value.scenario;
    const asked = generatedProblems({ ...s, brief: `${s.brief} The look-alike.`, points: s.points.map((p, i) => (i === 1 ? { ...p, reveal: `${p.reveal} The learner sees it.` } : p)) }, held, plan, situationGave(plan, held, NEW_ID));
    expect(asked.filter((l) => SPEAKS_OF_EARLIER_FORM.test(l)).length).toBe(1);
    expect(asked.filter((l) => SPEAKS_OF_LEARNER_FORM.test(l)).length).toBe(1);
  });
});
