// The situation written under a plan's context (orchestration by context): what the writer is told, what the device
// checks, and what the scenario stores. Test content and made-up plans only.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { testContent } from '@/test-content';
import { CONTEXT_POLES } from '@/content/context-poles';
import type { Context } from '@/content/context-poles';
import { ORCHESTRATION } from '@/config/thresholds';
import { depthEntriesOf } from '@/content/depth';
import type { DepthEntry } from '@/content/depth';
import type { Content } from '@/content/load';
import { flipOf } from '@/engine/less';
import type { QuestionWord, Scenario } from '@/content/schema';
import { CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { CONTEXT_SAYS, sizingOf } from '@/engine/context';
import { EARLIER_ID, earlierWithoutContext } from '@/engine/fixtures/contrast-before-flip';
import { habitCard, seeded, stubContent } from '@/engine/fixtures/stub-cards';
import { depthBlockOf } from '@/engine/less-point';
import {
  assembleScenario, colleagueFor, CONTEXT_KEYS, CONTRAST_QUESTION, decidingFactId, FEEDBACK_HEAD, feedback, generatedProblems, generateScenario, GivenSituationSchema, LESS_KEYS, LOOK_ALIKE_KEYS, planAsWritten,
  pointFindings, pointPrompt, POINT_KEYS, REASK_HEAD, SHOWN_LEAD, SITUATION_KEYS, situationFindings, situationFrom, situationProblems, situationPrompt, SituationSchema, situationWithoutMadeUp,
  shownSituation, variantOf, withKey,
} from '@/engine/generate';
import type { Attempt, Situation, SituationDraft, SituationReply, WrittenPoint } from '@/engine/generate';
import { ECHO_RUN, FACT_RUN, leadInTells, sharedContentWords, toldIn } from '@/engine/generate-checks';
import { decidingFact, untaggedFact, WORDS } from '@/engine/generate-shape';
import type { GeneratePlan, Target } from '@/engine/picker';
import { pickNext, REASON } from '@/engine/picker';
import { LENSES } from '@/engine/variety';
import type { HabitRecord } from '@/engine/progress';
import { suggestionsFor } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import type { Provider, StructuredRequest } from '@/provider/types';
import pin from '@/engine/fixtures/situation-before-context.json';
import { withoutCriterion } from '@/engine/fixtures/without-criterion';
import { beforeCompany, schemaBeforeCompany, systemBeforeCompany, systemWithoutCall, userBeforeCompany } from '@/engine/fixtures/company-key';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
/**
 * The scripted points; the second (why-now, the "do less" target of `lessPlan`) with a reveal that is the reason in this
 * context alone, at most 300 characters, as such a point's is (Task 5). Its question and notices are the fixture's.
 */
const points = (only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[]).map((p, i) => (i !== 1 ? p : {
  ...p,
  reveal: "The 15th is tied to Ingrid's plan to announce the partnership at a trade show on the 18th. Nothing in Tidewell's draft depends on it, and Tidewell's own date is September 1, so the 15th deserves little weight against unlimited liability.",
}));
const clone = <T,>(x: T): T => structuredClone(x);
/** The clash check's reply that passes the situation (Task 69): asked once after the situation on a plan with a "do less" point. */
const CLASH_PASS: ScriptEntry = { purpose: 'clash_check', reply: { verdict: 'pass', clash: '', where: '' } };
const ID = 'g-157';
const colleague = colleagueFor(ID);

/** Today's colleague sentence, after one line it was given. */
const TAIL_ONE = ' The colleague does not say so and the brief does not point it out: the colleague asks for what a business person in that position would ask for, and the message is about that situation as a whole, not about one clause or one legal topic.';
/** The colleague sentence once, after the second of two lines. */
const TAIL_BOTH = ' The colleague does not say either and the brief does not point either out: the colleague asks for what a business person in that position would ask for, and the message is about that situation as a whole, not about one clause or one legal topic.';
/** After the statement on the 'brief' path: the brief shows it, in plain circumstances only. */
const TAIL_BRIEF = ' The colleague does not say it, and the brief shows it only through plain circumstances, never as a conclusion.';
/**
 * A CONTEXT_KEYS phrase that names the fact the app chose, in every form it can take (one for each question word): a prompt that holds none
 * of them names no fact. Never the phrase with its slot unfilled, which no prompt holds.
 */
const keyForAny = (key: string) => WORDS.map((w) => withKey(key, w));
const holdsAny = (text: string, key: string) => keyForAny(key).some((k) => text.includes(k));

/** Made-up statements of the test content's orchestration file. */
const ORCHARD = 'zq42orchard'; // concede, leverage ours_weak
const FERRY = 'zq41ferry'; // lightly, no tags, a model's
const LANTERN = 'zq44lantern'; // lightly, resources scarce and time short
const BRIDGE = 'zq45bridge'; // in full
const whenOf = (id: string) => content.depthProse!(id)!.when;

const base = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const DIMS = Object.keys(CONTEXT) as (keyof Context)[];
const sayOf = (d: keyof Context, c: Context = CONTEXT) => (CONTEXT_SAYS[d] as Record<string, string>)[c[d]];

const orchard: Target['depth'] = { level: 'concede', statement: ORCHARD, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const ferry: Target['depth'] = { level: 'lightly', statement: FERRY, tags: [], call: 'model', detail: 'model', placed: false };
const lantern: Target['depth'] = {
  level: 'lightly', statement: LANTERN, tags: [{ dimension: 'resources', pole: 'scarce' }, { dimension: 'time', pole: 'short' }], call: 'expert', detail: 'expert', placed: false,
};

/** The base plan with a context, its second target (why-now) carrying `depth`, at `level`. */
function lessPlan(depth: Target['depth'] | undefined, level: GeneratePlan['level'] = 'guided', extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === 1 && depth ? { ...t, depth } : { ...t }));
  return { ...base, level, targets, context: CONTEXT, ...extra };
}

/** A provider that keeps each structured request it is sent, with its schema. */
function capturing(script: ScriptEntry[]): { p: Provider; s: ScriptedProvider; reqs: StructuredRequest<unknown>[] } {
  const s = new ScriptedProvider(script);
  const reqs: StructuredRequest<unknown>[] = [];
  const p: Provider = {
    id: s.id, model: s.model, listModels: () => s.listModels(), text: (r) => s.text(r),
    structured: <T,>(r: StructuredRequest<T>) => (reqs.push(r as StructuredRequest<unknown>), s.structured(r)),
  };
  return { p, s, reqs };
}
/** The fit call a plan with a statement that does less is first asked: the answer is the plan's own drawn deal type and topic, so the plan stands. */
const fitDrawn = (): ScriptEntry => ({ purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } });
/** The calls of one purpose, in order. */
const ofPurpose = <C extends { purpose: string },>(calls: C[], purpose: string): C[] => calls.filter((c) => c.purpose === purpose);
// The points are written in the plan's order (Task 63), the "do less" point (the plan's second) in its place.
const good = (r: unknown = reply): ScriptEntry[] => [fitDrawn(), { purpose: 'generate_scenario', reply: r }, ...points.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x }))];
/** The situation of a reply; `deciding`: the fact the app named for the plan (`decidingFact`), none by default. */
const situationOf = (r: SituationReply, deciding: QuestionWord | null = null) => situationFrom(r, colleague, base.dealType, deciding).situation;
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
/**
 * A refused reply (a fact pasted into its brief) whose shown form is longer than the answer slot's room with five lines of
 * feedback, and shorter than the point and answer slots' room together.
 */
function between(): SituationReply {
  const r = clone(reply);
  r.brief = `${r.brief} ${r.facts.why.text}`;
  // Grown one word at a time, across the advise's audience and the facts' whys, until past the answer slot's room.
  const fields: ['audience' | (typeof WORDS)[number], number][] = [['audience', 200], ...WORDS.map((w): [(typeof WORDS)[number], number] => [w, 300])];
  for (const [f, max] of fields) {
    while (shownSituation(r).length <= roomOf('conversation', ['answer']) + 100) {
      const now = f === 'audience' ? r.advise.audience : r.facts[f].why;
      if (now.length + 5 > max) break;
      if (f === 'audience') r.advise = { ...r.advise, audience: `${now} more` };
      else r.facts[f] = { ...r.facts[f], why: `${now} more` };
    }
  }
  const n = shownSituation(r).length;
  if (n <= roomOf('conversation', ['answer']) || n > roomOf('conversation', ['point', 'answer']) - 1200) throw new Error(`the reply is ${n} characters shown`);
  return r;
}

describe('a plan with no context is what it was', () => {
  test('the prompt, the schema and the checks of a plan with no context are byte for byte those of the code before contexts', async () => {
    for (const [key, want] of Object.entries(pin.prompts)) {
      const [name, id] = key.split('|');
      // The one key and the one rule the company's name added to every situation prompt are all that differs from the recorded prompt.
      expect(beforeCompany(situationPrompt((pin.plans as Record<string, GeneratePlan>)[name], content, id)), key).toEqual(want);
    }
    expect(schemaBeforeCompany(z.toJSONSchema(SituationSchema) as Record<string, unknown>)).toEqual(pin.schema);
    expect(Object.keys((z.toJSONSchema(SituationSchema) as { properties: object }).properties).slice(0, 2)).toEqual(['company', 'counterparty']);
    expect(z.toJSONSchema(GivenSituationSchema)).toEqual(pin.givenSchema);
    const s = situationOf(reply);
    expect(situationProblems(s, base, content, ID)).toEqual(pin.problems.good);
    expect(situationProblems({ ...s, brief: `${s.brief} ${s.facts.why.text}` }, base, content, ID)).toEqual(pin.problems.factInBrief);
    // Every written scenario now records its plan's industry and deal type (fix wave 3, X1): the rest is the scenario pinned before.
    expect(assembleScenario(s, [], base, ID, 'scripted')).toEqual({ ...pin.scenario, industry: base.industry, deal_type: base.dealType, other_side: reply.counterparty });
    // The anchor line's echo rule, in the brief and in the ask: the rows were made by the code before this round (462e5c5^).
    expect(situationProblems({ ...s, brief: pin.echo.brief }, base, content, ID)).toEqual(pin.problems.anchorEchoBrief);
    expect(situationProblems({ ...s, ask: { ...s.ask, text: pin.echo.ask } }, base, content, ID)).toEqual(pin.problems.anchorEchoAsk);
    expect(pin.problems.anchorEchoBrief).toHaveLength(1);
    // The call sends the same text with the first schema, and a re-ask is assembled as before (the point and answer slots lent to it).
    const { p, reqs } = capturing(good());
    const r = await generateScenario(p, base, content, ID);
    expect(r.ok).toBe(true);
    expect(reqs[0].schema).toBe(SituationSchema);
    expect(beforeCompany({ system: reqs[0].system, user: reqs[0].user })).toEqual(pin.prompts['guided|g-157']);
    expect(variantOf(base, [])).toBeNull();
    // Without a context, a target's depth or a flip changes nothing in the prompt: everything here is read under a context.
    expect(beforeCompany(situationPrompt({ ...lessPlan(orchard), context: undefined, flip: { dimension: 'stakes', from: 'low', to: 'high' } }, content, ID))).toEqual({ ...pin.prompts['guided|g-157'], system: withoutCriterion(pin.prompts['guided|g-157'].system) });
  });

  test('a plan with no context is assembled exactly as before: a re-ask shows a refused reply in the room of the point and answer slots', async () => {
    const bad = clone(reply);
    bad.brief = `${bad.brief} ${bad.facts.why.text}`;
    const p2 = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...good()]);
    await generateScenario(p2, base, content, ID);
    expect(userBeforeCompany(p2.calls[0].user)).toBe(pin.prompts['guided|g-157'].user);
    expect(userBeforeCompany(p2.calls[1].user).startsWith(`${pin.prompts['guided|g-157'].user}\n\nRECENT CONVERSATION\n${SHOWN_LEAD}\n`)).toBe(true);
    // A reply larger than the answer slot's room alone, and within the point and answer slots' room, is shown, as before.
    const large = between();
    const p3 = new ScriptedProvider([{ purpose: 'generate_scenario', reply: large }, ...good()]);
    await generateScenario(p3, base, content, ID);
    expect(p3.calls[1].user).toContain(SHOWN_LEAD);
    expect(p3.calls[1].user).toContain(shownSituation(situationWithoutMadeUp(SituationSchema.parse(large))));
  });
});

describe('the context is told to the writer', () => {
  test('the facts a chosen statement turns on are listed as shown, the rest as not contradicted, each once', () => {
    const plan = lessPlan(orchard, 'guided', { flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' } });
    const { system, user } = situationPrompt(plan, content, ID);
    const shownHead = `${CONTEXT_KEYS.context} and ${CONTEXT_KEYS.shown}:`;
    const restHead = `${CONTEXT_KEYS.notContradicted}:`;
    const block = [shownHead, `- ${sayOf('relationship')}`, `- ${sayOf('leverage')}`, restHead, ...DIMS.filter((d) => d !== 'relationship' && d !== 'leverage').map((d) => `- ${sayOf(d)}`)].join('\n');
    expect(user).toContain(block);
    // The changed fact (the flip turned back) is its own line, the one place another pole is said.
    const changed = `${CONTEXT_KEYS.changedTo}: ${CONTEXT_SAYS.relationship.one_off} "still_holds" is false.`;
    expect(count(user, changed)).toBe(1);
    const rest = user.replace(changed, '');
    for (const d of DIMS) {
      expect(count(rest, sayOf(d)), d).toBe(1);
      // No other pole of any dimension is said.
      for (const [pole, said] of Object.entries(CONTEXT_SAYS[d])) if (pole !== CONTEXT[d]) expect(rest, `${d} ${pole}`).not.toContain(said);
    }
    // In the scenario slot, after the colleague's line; the system text is today's, and the one line that tells the call at the "do less" point (Task 40).
    expect(user.indexOf(shownHead)).toBeGreaterThan(user.indexOf('The colleague who asks is '));
    expect(user.indexOf(shownHead)).toBeLessThan(user.indexOf('Rules:'));
    expect(systemBeforeCompany(systemWithoutCall(system))).toBe(withoutCriterion(pin.prompts['guided|g-157'].system));
  });

  test('a plan with a context and neither a flip nor a "do less" target lists all eight as not contradicted, and nothing else is added', () => {
    const plan = lessPlan(undefined);
    const { user } = situationPrompt(plan, content, ID);
    expect(user).toContain([`${CONTEXT_KEYS.notContradicted}:`, ...DIMS.map((d) => `- ${sayOf(d)}`)].join('\n'));
    for (const key of ['context', 'shown', 'statement', 'changedTo'] as const) expect(user, key).not.toContain(CONTEXT_KEYS[key]);
    for (const key of ['shownAsFact', 'onlyFromFact', 'deciding'] as const) expect(holdsAny(user, CONTEXT_KEYS[key]), key).toBe(false);
    // The anchor's sentence is today's, whole.
    expect(user).toContain(`"${TAIL_ONE}`);
    // And so at every level: nothing is shown, so the path is "brief".
    for (const level of ['supported', 'independent'] as const) expect(holdsAny(situationPrompt({ ...plan, level }, content, ID).user, CONTEXT_KEYS.shownAsFact)).toBe(false);
  });

  test('at most three are listed as shown, the flip first, each once', () => {
    const tags = [{ dimension: 'resources', pole: 'scarce' }, { dimension: 'time', pole: 'short' }, { dimension: 'watching', pole: 'unwatched' }] as const;
    const plan = lessPlan({ ...lantern, tags: [...tags] }, 'guided', { flip: { dimension: 'stakes', from: 'low', to: 'high' } });
    const { user } = situationPrompt(plan, content, ID);
    expect(user).toContain([`${CONTEXT_KEYS.context} and ${CONTEXT_KEYS.shown}:`, `- ${sayOf('stakes')}`, `- ${sayOf('resources')}`, `- ${sayOf('time')}`, `${CONTEXT_KEYS.notContradicted}:`].join('\n'));
    expect(user.indexOf(sayOf('watching'))).toBeGreaterThan(user.indexOf(CONTEXT_KEYS.notContradicted));
    // A flip on a dimension the statement also turns on is listed once.
    const same = situationPrompt(lessPlan(orchard, 'guided', { flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' } }), content, ID).user;
    expect(same).toContain([`${CONTEXT_KEYS.context} and ${CONTEXT_KEYS.shown}:`, `- ${sayOf('leverage')}`, `${CONTEXT_KEYS.notContradicted}:`].join('\n'));
    for (const d of DIMS) expect(count(same, sayOf(d)), d).toBe(1);
  });

  test('the statement of a "do less" point is given to build on, and no other statement of the data is in the prompt', () => {
    const plan = lessPlan(orchard);
    plan.targets[0] = { ...plan.targets[0], ask: { basis: { statement: BRIDGE, call: 'expert', placed: false } } };
    // A content whose prose answers for every id, each with its own words: only the chosen statement's may be in the prompt.
    const told = (id: string) => ({ when: `Zebu ${id} words`, does: `Yak ${id} does`, insteadSays: `Gnu ${id} says`, givesUp: `Ibex ${id} gives`, noteForLater: `Oryx ${id} notes` });
    const answering: Content = { ...content, depthProse: (id: string) => told(id) };
    const { system, user } = situationPrompt(plan, answering, ID);
    const all = `${system}\n${user}`;
    expect(user).toContain(`${CONTEXT_KEYS.statement}: "${told(ORCHARD).when}"`);
    for (const id of [BRIDGE, FERRY, LANTERN, 'zq43kiln', 'zq47weir']) expect(all, id).not.toContain(id);
    for (const word of ['Yak', 'Ibex', 'Oryx']) expect(all, word).not.toContain(word);
    // The call of the chosen statement alone is in the role (Task 40): once, and only that statement's.
    expect(count(system, `" is: Gnu ${ORCHARD} says.`)).toBe(1);
    expect(count(system, "counsel's call about the habit \"")).toBe(1);
    expect(count(all, 'Gnu')).toBe(1);
    expect(count(all, 'Zebu')).toBe(1);
    // On the test content's own prose: the chosen statement's words, and none of any other statement's.
    const real = `${Object.values(situationPrompt(plan, content, ID)).join('\n')}`;
    expect(real).toContain(`"${whenOf(ORCHARD)}"`);
    for (const habit of Object.values(content.depth())) {
      for (const e of habit) {
        if (e.id === ORCHARD) continue;
        const prose = content.depthProse!(e.id)!;
        for (const text of [prose.when, prose.does, prose.insteadSays, prose.givesUp, prose.noteForLater]) if (text) expect(real, e.id).not.toContain(text);
      }
    }
    // Its own "instead" words are in the role once, as the call (Task 40); what it gives up and what to note for later are not in the prompt.
    const own = content.depthProse!(ORCHARD)!;
    expect(count(real, own.insteadSays!)).toBe(1);
    for (const text of [own.givesUp, own.noteForLater]) expect(real).not.toContain(text!);
  });

  test("on the 'brief' path each line keeps its own tail, the statement's saying the brief shows it in plain circumstances; on the 'fact' path the colleague sentence is said once, worded for both", () => {
    const brief = situationPrompt(lessPlan(orchard), content, ID).user;
    // The anchor's line keeps today's sentence; the statement's says the brief shows it, never as a conclusion.
    expect(brief).toMatch(new RegExp(` Build the situation so that this is true of it: "[^"]+"${TAIL_ONE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\n`));
    expect(count(brief, TAIL_ONE)).toBe(1);
    expect(brief).toContain(`${CONTEXT_KEYS.statement}: "${whenOf(ORCHARD)}"${TAIL_BRIEF}\n`);
    expect(brief).not.toContain(TAIL_BOTH);
    // Never "does not point it out" after the statement on this path.
    expect(brief.slice(brief.indexOf(CONTEXT_KEYS.statement))).not.toContain('does not point');
    const fact = situationPrompt(lessPlan(orchard, 'supported'), content, ID).user;
    expect(count(fact, TAIL_BOTH)).toBe(1);
    expect(fact).not.toContain(TAIL_ONE);
    expect(fact).not.toContain(TAIL_BRIEF);
    expect(fact).toContain(`${CONTEXT_KEYS.statement}, ${withKey(CONTEXT_KEYS.onlyFromFact, 'why')}: "${whenOf(ORCHARD)}"${TAIL_BOTH}\n`);
    expect(fact).toMatch(/ Build the situation so that this is true of it: "[^"]+"\n/);
    // With no anchor line: on the 'fact' path the statement takes today's sentence alone; on the 'brief' path, its own.
    const card = { ...habitCard({ id: 'plain', words: ['alpha', 'beta'] }), when_to_use: ['   '] };
    const stub = stubContent([card]);
    const plain: Content = { ...stub, depthProse: () => ({ when: 'Alpha needs a plain yes before noon' }) };
    const one = (level: GeneratePlan['level']): GeneratePlan => ({
      ...base, level, targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits, depth: { ...orchard, statement: 'plain.x' } }], topics: [], lenses: ['depth'], anchor: 'plain', context: CONTEXT,
    });
    const told = situationPrompt(one('supported'), plain, ID).user;
    // The statement keeps the orchard's tag (leverage), which the table gives to the "why" fact.
    expect(told).toContain(`${CONTEXT_KEYS.statement}, ${withKey(CONTEXT_KEYS.onlyFromFact, 'why')}: "Alpha needs a plain yes before noon"${TAIL_ONE}\n`);
    expect(told).not.toContain(TAIL_BOTH);
    expect(count(told, 'The colleague does not say')).toBe(1);
    const shown = situationPrompt(one('guided'), plain, ID).user;
    expect(shown).toContain(`${CONTEXT_KEYS.statement}: "Alpha needs a plain yes before noon"${TAIL_BRIEF}\n`);
    expect(count(shown, 'The colleague does not say')).toBe(1);
  });

  test('a context plan\'s prompt carries each CONTEXT_KEYS value that applies to its path', () => {
    const brief = situationPrompt(lessPlan(orchard), content, ID);
    const fact = situationPrompt(lessPlan(orchard, 'supported'), content, ID);
    for (const key of ['context', 'shown', 'notContradicted', 'statement', 'changedTo'] as const) expect(brief.user, key).toContain(CONTEXT_KEYS[key]);
    for (const key of ['shownAsFact', 'onlyFromFact', 'deciding'] as const) expect(holdsAny(`${brief.system}\n${brief.user}`, CONTEXT_KEYS[key]), key).toBe(false);
    for (const key of ['context', 'notContradicted', 'statement', 'changedTo'] as const) expect(fact.user, key).toContain(CONTEXT_KEYS[key]);
    // The app chose the "why" fact for this statement (it turns on leverage), and the prompt says so where it names the fact.
    for (const key of ['shownAsFact', 'onlyFromFact'] as const) expect(fact.user, key).toContain(withKey(CONTEXT_KEYS[key], 'why'));
    expect(fact.system).toContain(withKey(CONTEXT_KEYS.deciding, 'why'));
    expect(`${fact.system}\n${fact.user}`).not.toContain(CONTEXT_KEYS.shown);
  });
});

describe('the scenario stores the context', () => {
  test("the scenario's sizing is the context's, whatever the reply said; the context and the flip are stored", async () => {
    const plan = lessPlan(orchard, 'guided', { flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' } });
    for (const sizing of [{ stakes: 0, complexity: 3, reversibility: 0, time: 0 }, { stakes: 3, complexity: 0, reversibility: 3, time: 3 }]) {
      const r = { ...clone(reply), sizing };
      const drafts: SituationDraft[] = [];
      const out = await generateScenario(new ScriptedProvider(good(r)), plan, content, ID, { onSituation: (d) => drafts.push(d) });
      expect(out.ok && out.value.scenario.sizing).toEqual(sizingOf(CONTEXT));
      expect(drafts[0].sizing).toEqual(sizingOf(CONTEXT));
      expect(out.ok && out.value.scenario.context).toEqual(CONTEXT);
      expect(out.ok && out.value.scenario.flipped).toEqual({ dimension: 'relationship', from: 'one_off', to: 'ongoing' });
      expect(out.ok && generatedProblems(out.value.scenario, content, { ...plan, targets: out.value.targets })).toEqual([]);
    }
    // Without a flip, none is stored.
    const out = await generateScenario(new ScriptedProvider(good()), lessPlan(orchard), content, ID);
    expect(out.ok && 'flipped' in out.value.scenario).toBe(false);
  });

  test('a session with a "do less" point is told its changed fact and stores that the earlier answer no longer holds', async () => {
    const plan = lessPlan(orchard);
    const { user } = situationPrompt(plan, content, ID);
    expect(user).toContain(`${CONTEXT_KEYS.changedTo}: ${CONTEXT_SAYS.leverage.even} "still_holds" is false.`);
    const r = clone(reply);
    r.variant.still_holds = true;
    const out = await generateScenario(new ScriptedProvider(good(r)), plan, content, ID);
    expect(out.ok && out.value.scenario.variant.still_holds).toBe(false);
    expect(assembleScenario(situationOf(r), [], plan, ID, 'm', content).variant.still_holds).toBe(false);
    // With no flip and no "do less" target, the variant is the model's, and no changed fact is given.
    const plain = lessPlan(undefined);
    expect(situationPrompt(plain, content, ID).user).not.toContain(CONTEXT_KEYS.changedTo);
    const kept = await generateScenario(new ScriptedProvider(good(r)), plain, content, ID);
    expect(kept.ok && kept.value.scenario.variant.still_holds).toBe(true);
  });

  test('a scenario whose "do less" point could not be written is not kept, and no further call is made', async () => {
    for (const flip of [undefined, { dimension: 'relationship', from: 'one_off', to: 'ongoing' } as const]) {
      const plan = lessPlan(orchard, 'guided', flip ? { flip } : {});
      const p = new ScriptedProvider([
        fitDrawn(),
        { purpose: 'generate_scenario', reply },
        // In the plan's order (Task 63): the first point, then the "do less" point, whose three refusals end the writing; the third
        // target is never asked for.
        { purpose: 'generate_point', reply: points[0] },
        { purpose: 'generate_point', reply: { nonsense: true } },
        { purpose: 'generate_point', reply: { fail: 'unusable' } },
        { purpose: 'generate_point', reply: { nonsense: true } },
        { purpose: 'generate_point', reply: points[2] },
      ]);
      const out = await generateScenario(p, plan, content, ID);
      expect(out.ok).toBe(false);
      expect(!out.ok && out.reason).toBe('unusable');
      expect(!out.ok && out.message).toContain('"why-now"');
      expect(!out.ok && out.message).toContain('reply did not match the expected shape');
      // The third target is never asked for.
      expect(p.calls.filter((c) => c.purpose === 'generate_point')).toHaveLength(4);
    }
    // A point with no depth that cannot be written is dropped as before, under a context too.
    const plan = lessPlan(orchard);
    const p = new ScriptedProvider([
      fitDrawn(),
      { purpose: 'generate_scenario', reply },
      // In the plan's order (Task 63): the first point, the "do less" point, then three refusals of the third.
      { purpose: 'generate_point', reply: points[0] },
      { purpose: 'generate_point', reply: points[1] },
      { purpose: 'generate_point', reply: { nonsense: true } },
      { purpose: 'generate_point', reply: { fail: 'unusable' } },
      { purpose: 'generate_point', reply: { nonsense: true } },
    ]);
    const kept = await generateScenario(p, plan, content, ID);
    expect(kept.ok && kept.value.targets.map((t) => t.habit)).toEqual([plan.targets[0].habit, plan.targets[1].habit]);
  });

  test('a plan with a flip and no context cannot be written, and no call is made; no flip is stored without a context', async () => {
    const plan: GeneratePlan = { ...base, flip: { dimension: 'stakes', from: 'low', to: 'high' } };
    const p = new ScriptedProvider(good());
    const out = await generateScenario(p, plan, content, ID);
    expect(!out.ok && out.reason).toBe('unusable');
    expect(!out.ok && out.message).toMatch(/flip/);
    expect(p.calls).toEqual([]);
    expect('flipped' in assembleScenario(situationOf(reply), [], plan, ID, 'm')).toBe(false);
  });

  test('the changed fact for who is watching turns to or from "outlier"', () => {
    const watching = (pole: 'unwatched' | 'in_line' | 'outlier') => lessPlan({ ...orchard, tags: [{ dimension: 'watching', pole }] });
    expect(variantOf(watching('unwatched'), [])).toEqual({ dimension: 'watching', to: 'outlier' });
    expect(variantOf(watching('in_line'), [])).toEqual({ dimension: 'watching', to: 'outlier' });
    expect(variantOf(watching('outlier'), [])).toEqual({ dimension: 'watching', to: 'in_line' });
    // A flip is turned back to wherever it came from.
    for (const from of ['unwatched', 'in_line', 'outlier'] as const) {
      const to = from === 'outlier' ? 'in_line' : 'outlier';
      expect(variantOf(lessPlan(undefined, 'guided', { flip: { dimension: 'watching', from, to } }), [])).toEqual({ dimension: 'watching', to: from });
    }
  });

  test('the changed fact of the first session and the flip of its look-alike name the same pole', () => {
    const e = (id: string, level: DepthEntry['level'], call: DepthEntry['call'], tags: DepthEntry['tags'], instead?: DepthEntry['instead']): DepthEntry =>
      ({ id, level, ...(instead ? { instead } : {}), tags, call, detail: call, placed: false });
    const conceded = e(ORCHARD, 'none', 'expert', [{ dimension: 'leverage', pole: 'ours_weak' }], 'sign');
    const strong = e('zq7strong', 'full', 'expert', [{ dimension: 'leverage', pole: 'ours_strong' }]);
    const modelEven = e('zq7even', 'full', 'model', [{ dimension: 'leverage', pole: 'even' }]);
    const far = e('zq7far', 'full', 'expert', [{ dimension: 'leverage', pole: 'ours_strong' }, { dimension: 'time', pole: 'ample' }]);
    const plan = lessPlan(orchard);
    const named = (r: { flip: { to: string } } | null) => r?.flip.to;
    for (const entries of [[conceded], [conceded, strong], [conceded, modelEven], [conceded, modelEven, strong], [conceded, far, modelEven], [conceded, far]]) {
      const changed = variantOf(plan, entries);
      expect(changed?.dimension).toBe('leverage');
      // The look-alike of that session turns the same fact, to the same pole.
      expect(changed?.to, entries.map((x) => x.id).join()).toBe(named(flipOf(entries, CONTEXT, { statement: ORCHARD })));
    }
    expect(variantOf(plan, [conceded, strong])?.to).toBe('ours_strong');
    expect(variantOf(plan, [conceded, modelEven])?.to).toBe('even');
    expect(variantOf(plan, [conceded, far, modelEven])?.to).toBe('even');
    expect(variantOf(plan, [conceded, modelEven, strong])?.to).toBe('ours_strong');
    // With no entries given, as before.
    expect(variantOf(plan, [])?.to).toBe('even');
    // A prompt tells the writer that pole as the changed fact.
    const habit = plan.targets[1].habit;
    const held = { ...content, depth: () => ({ ...content.depth(), [habit]: [conceded, strong] }) } as Content;
    expect(situationPrompt(plan, held, ID).user).toContain(`${CONTEXT_KEYS.changedTo}: ${CONTEXT_SAYS.leverage.ours_strong} "still_holds" is false.`);
    expect(situationPrompt(plan, content, ID).user).toContain(`${CONTEXT_KEYS.changedTo}: ${CONTEXT_SAYS.leverage.even} "still_holds" is false.`);
  });

  test('where a statement\'s pole would contradict the habit in full, the changed fact is still the one its look-alike turns', () => {
    const e = (id: string, level: DepthEntry['level'], call: DepthEntry['call'], tags: DepthEntry['tags'], instead?: DepthEntry['instead']): DepthEntry =>
      ({ id, level, ...(instead ? { instead } : {}), tags, call, detail: call, placed: false });
    const weak = { dimension: 'leverage', pole: 'ours_weak' } as const;
    const high = { dimension: 'stakes', pole: 'high' } as const;
    const strong = e('zq6strong', 'full', 'expert', [{ dimension: 'leverage', pole: 'ours_strong' }]);
    const clashStrong = e('zq6cs', 'lightly', 'expert', [{ dimension: 'leverage', pole: 'ours_strong' }]);
    const clashEven = e('zq6ce', 'lightly', 'confirmed', [{ dimension: 'leverage', pole: 'even' }]);
    const one = e(ORCHARD, 'none', 'expert', [weak], 'sign');
    const two = e(ORCHARD, 'none', 'expert', [weak, high], 'sign');
    const planOf = (tags: DepthEntry['tags']) => lessPlan({ ...orchard, tags });
    // (a) the named pole contradicts and the middle does not; (b) both contradict on the first tag and the second tag passes.
    const sets: { name: string; plan: GeneratePlan; entries: DepthEntry[]; want: { dimension: string; to: string } }[] = [
      { name: 'a', plan: planOf([weak]), entries: [one, strong, clashStrong], want: { dimension: 'leverage', to: 'even' } },
      { name: 'a, other order', plan: planOf([weak]), entries: [clashStrong, strong, one], want: { dimension: 'leverage', to: 'even' } },
      { name: 'b', plan: planOf([weak, high]), entries: [two, strong, clashStrong, clashEven], want: { dimension: 'stakes', to: 'low' } },
    ];
    for (const s of sets) {
      const look = flipOf(s.entries, CONTEXT, { statement: ORCHARD });
      expect(look?.flip, s.name).toMatchObject({ dimension: s.want.dimension, to: s.want.to });
      expect(variantOf(s.plan, s.entries), s.name).toEqual({ dimension: look!.flip.dimension, to: look!.flip.to });
    }
    // (c) nothing passes: no look-alike is possible, and the changed fact is the first tag's pole by turnedFor.
    const none = [one, strong, clashStrong, clashEven];
    expect(flipOf(none, CONTEXT, { statement: ORCHARD })).toBeNull();
    expect(variantOf(planOf([weak]), none)).toEqual({ dimension: 'leverage', to: 'ours_strong' });
    // The statement is not in the index: no look-alike, the first tag by turnedFor.
    expect(variantOf(planOf([weak]), [strong])).toEqual({ dimension: 'leverage', to: 'ours_strong' });
  });

  test('variantOf: the flip turned back; else the statement\'s first tag turned to its other pole, leverage to even, even to ours_strong; else null', () => {
    expect(variantOf(lessPlan(orchard, 'guided', { flip: { dimension: 'stakes', from: 'low', to: 'high' } }), [])).toEqual({ dimension: 'stakes', to: 'low' });
    expect(variantOf(lessPlan(undefined, 'guided', { flip: { dimension: 'leverage', from: 'ours_strong', to: 'ours_weak' } }), [])).toEqual({ dimension: 'leverage', to: 'ours_strong' });
    expect(variantOf(lessPlan(orchard), [])).toEqual({ dimension: 'leverage', to: 'even' });
    expect(variantOf(lessPlan({ ...orchard, tags: [{ dimension: 'leverage', pole: 'ours_strong' }] }), [])).toEqual({ dimension: 'leverage', to: 'even' });
    expect(variantOf(lessPlan({ ...orchard, tags: [{ dimension: 'leverage', pole: 'even' }] }), [])).toEqual({ dimension: 'leverage', to: 'ours_strong' });
    expect(variantOf(lessPlan(lantern), [])).toEqual({ dimension: 'resources', to: 'ample' });
    expect(variantOf(lessPlan({ ...orchard, tags: [{ dimension: 'reversibility', pole: 'hard' }] }), [])).toEqual({ dimension: 'reversibility', to: 'easy' });
    expect(variantOf(lessPlan(ferry), [])).toBeNull();
    expect(variantOf(lessPlan(undefined), [])).toBeNull();
    expect(variantOf({ ...lessPlan(orchard), context: undefined }, [])).toBeNull();
  });
});

describe('the device holds the situation to the statement', () => {
  test('a brief that copies the statement is refused, with a line that quotes nothing; so is an ask, on both paths', () => {
    const when = whenOf(ORCHARD);
    const words = when.split(/\s+/);
    const copied = words.slice(0, ECHO_RUN).join(' ');
    for (const level of ['guided', 'supported'] as const) {
      const plan = lessPlan(orchard, level);
      const s = situationOf(clone(reply), level === 'supported' ? 'why' : null);
      expect(situationFindings(s, plan, content, ID).filter((f) => f.path === 'brief' || f.path === 'ask.text'), level).toEqual([]);
      for (const [path, edit] of [['brief', (x: Situation) => ({ ...x, brief: `${x.brief} ${copied}.` })], ['ask.text', (x: Situation) => ({ ...x, ask: { ...x.ask, text: `${x.ask.text} ${copied}.` } })]] as const) {
        const found = situationFindings(edit(s), plan, content, ID).filter((f) => f.path === path);
        expect(found.length, `${level} ${path}`).toBeGreaterThan(0);
        expect(found.map((f) => f.says)).toContain('repeats the description it was given; show the situation, do not describe it in those words');
        const told = feedback(found)!;
        // Quotes nothing: no two words in a row of the statement.
        for (let i = 0; i + 2 <= words.length; i++) expect(told.toLowerCase(), level).not.toContain(words.slice(i, i + 2).join(' ').toLowerCase());
      }
      // Five words in a row are not an echo.
      const five = words.slice(0, ECHO_RUN - 1).join(' ');
      expect(situationFindings({ ...s, brief: `${s.brief} ${five}.` }, plan, content, ID).filter((f) => f.says?.startsWith('repeats the description')), level).toEqual([]);
    }
    // The whole check holds it too.
    const plan = lessPlan(orchard);
    const s = situationOf(reply);
    expect(generatedProblems(assembleScenario({ ...s, brief: `${s.brief} ${copied}.` }, points, plan, ID, 'm', content), content, plan).some((p) => p.startsWith('brief: repeats the description'))).toBe(true);
  });

  test('a statement whose words the content does not hold: the plan cannot be written, and no call is made', async () => {
    for (const c of [{ ...content, depthProse: () => null } as Content, { ...content, depthProse: undefined } as Content]) {
      const p = new ScriptedProvider(good());
      const out = await generateScenario(p, lessPlan(orchard), c, ID);
      expect(out.ok).toBe(false);
      expect(!out.ok && out.reason).toBe('unusable');
      expect(!out.ok && out.message).toContain(ORCHARD);
      expect(p.calls).toEqual([]);
    }
  });
});

describe('the two ways the deciding circumstance is shown', () => {
  test('at a level set to "fact" the app names the fact that tells the deciding circumstance, the writer is told which, and the point stores it', async () => {
    const plan = lessPlan(orchard, 'supported');
    const { system, user } = situationPrompt(plan, content, ID);
    // The statement turns on leverage, which the table gives to the "why" fact.
    expect(decidingFact(plan)).toBe('why');
    expect(user).toContain([`${CONTEXT_KEYS.context}. ${withKey(CONTEXT_KEYS.shownAsFact, 'why')}:`, `- ${sayOf('leverage')}`, `${CONTEXT_KEYS.notContradicted}:`].join('\n'));
    expect(user).not.toContain(CONTEXT_KEYS.shown);
    expect(user).toContain(`${CONTEXT_KEYS.statement}, ${withKey(CONTEXT_KEYS.onlyFromFact, 'why')}: "${whenOf(ORCHARD)}"${TAIL_BOTH}`);
    expect(system).toContain(withKey(CONTEXT_KEYS.deciding, 'why'));
    expect(system).not.toContain('"deciding"');
    // The request's schema is the one every plan sends.
    const { p, reqs } = capturing(good());
    const drafts: [SituationDraft, Situation][] = [];
    const out = await generateScenario(p, plan, content, ID, { onSituation: (d, s) => drafts.push([d, s]) });
    expect(ofPurpose(reqs, 'generate_scenario')[0].schema).toBe(SituationSchema);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // The fact the app named is the one that matters most, whatever the reply marked, and its id is there for the point step.
    const [draft, situation] = drafts[0];
    expect(reply.most).toBe('what');
    expect(situation.deciding).toBe('why');
    expect(decidingFactId(situation)).toBe('f-why');
    expect(draft.facts.find((f) => f.matters === 'most')?.id).toBe('f-why');
    expect(out.value.scenario.facts.find((f) => f.matters === 'most')?.id).toBe('f-why');
    expect(out.value.scenario.facts.find((f) => f.id === 'f-what')?.matters).toBe('yes');
    expect(out.value.scenario.points[1].depth?.fact).toBe('f-why');
    // A situation passed back keeps it; one passed back without it gets the app's choice again, before any call.
    const inOrder = () => new ScriptedProvider(points.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })));
    const again = await generateScenario(inOrder(), plan, content, ID, { situation });
    expect(again.ok).toBe(true);
    const { deciding: _gone, ...without } = situation;
    const bare = await generateScenario(inOrder(), plan, content, ID, { situation: without });
    expect(bare.ok && bare.value.scenario.points[1].depth?.fact).toBe('f-why');
  });

  test('at Supported the deciding fact\'s question is among the three suggested', async () => {
    const plan = lessPlan(orchard, 'supported');
    // The reply marks the "why" fact as one that matters, like most of the others, and says another matters most; the app has named it
    // (a reply that marks it as not mattering is refused, so that case is not this test's), so it is the one that matters most and is shown first.
    const drafts: SituationDraft[] = [];
    await generateScenario(new ScriptedProvider(good(clone(reply))), plan, content, ID, { onSituation: (d) => drafts.push(d) });
    expect(reply.facts.why.matters).toBe(true);
    expect(drafts[0].facts.find((f) => f.id === 'f-why')?.matters).toBe('most');
    const shown = suggestionsFor(drafts[0], 'supported');
    expect(shown).toHaveLength(3);
    expect(shown.map((s) => s.fact)).toContain('f-why');
  });

  test('at a level set to "brief" the reply\'s shape is what it was', async () => {
    const plan = lessPlan(orchard, 'guided');
    const { system } = situationPrompt(plan, content, ID);
    // The role is today's, and the one line that tells the call at the "do less" point (Task 40).
    expect(systemBeforeCompany(systemWithoutCall(system))).toBe(withoutCriterion(pin.prompts['guided|g-157'].system));
    const { p, reqs } = capturing(good({ ...clone(reply), deciding: 'where' }));
    const drafts: [SituationDraft, Situation][] = [];
    const out = await generateScenario(p, plan, content, ID, { onSituation: (d, s) => drafts.push([d, s]) });
    expect(ofPurpose(reqs, 'generate_scenario')[0].schema).toBe(SituationSchema);
    expect(out.ok).toBe(true);
    // A "deciding" the reply adds anyway is not read, on any path: "most" is the reply's.
    expect(drafts[0][1].deciding).toBeUndefined();
    expect(decidingFactId(drafts[0][1])).toBeNull();
    expect(drafts[0][0].facts.find((f) => f.matters === 'most')?.id).toBe('f-what');
  });

  test('on the "fact" path the brief and the ask share no five words in a row with the deciding fact, told with a line that quotes nothing; on the "brief" path they may', () => {
    // The app names the "why" fact for this statement (leverage).
    const r = clone(reply);
    const fact = r.facts.why.text;
    const words = fact.split(/\s+/);
    const run = words.slice(0, FACT_RUN).join(' ');
    const s = situationOf(r, 'why');
    const supported = lessPlan(orchard, 'supported');
    expect(situationFindings(s, supported, content, ID)).toEqual([]);
    for (const [path, edit] of [['brief', (x: Situation) => ({ ...x, brief: `${x.brief} ${run}.` })], ['ask.text', (x: Situation) => ({ ...x, ask: { ...x.ask, text: `${x.ask.text} ${run}.` } })]] as const) {
      const found = situationFindings(edit(s), supported, content, ID).filter((f) => f.path === path);
      expect(found.map((f) => f.says), path).toContain('states part of the why fact; that fact is something the learner finds out');
      const told = feedback(found)!;
      for (let i = 0; i + 2 <= words.length; i++) expect(told.toLowerCase(), path).not.toContain(words.slice(i, i + 2).join(' ').toLowerCase());
      // On the "brief" path, and with no context, the same text is not refused for it.
      for (const plan of [lessPlan(orchard, 'guided'), base]) {
        const plain = situationOf(clone(reply));
        const said = situationFindings(edit(plain), plan, content, ID).map((f) => f.says);
        expect(said, path).not.toContain('states part of the why fact; that fact is something the learner finds out');
      }
    }
    // Four words in a row are not refused.
    const four = words.slice(0, FACT_RUN - 1).join(' ');
    expect(situationFindings({ ...s, brief: `${s.brief} ${four}.` }, supported, content, ID)).toEqual([]);
    // The whole check holds it too.
    expect(generatedProblems(assembleScenario({ ...s, brief: `${s.brief} ${run}.` }, points, supported, ID, 'm', content), content, supported).some((p) => p.startsWith('brief: shares'))).toBe(true);
  });

  test('the deciding-fact rule counts a run only when it holds two content words: "by the end of the" is not a hit, a run with two is', () => {
    const r = clone(reply);
    r.facts.why = { ...r.facts.why, text: 'Signature is needed by the end of the month under the Delaware courts clause.' };
    const s = situationOf(r, 'why');
    const supported = lessPlan(orchard, 'supported');
    const refused = (brief: string) => situationFindings({ ...s, brief }, supported, content, ID).some((f) => f.says === 'states part of the why fact; that fact is something the learner finds out');
    expect(refused(s.brief)).toBe(false);
    expect(refused(`${s.brief} Ingrid wants it by the end of the week.`)).toBe(false);
    expect(refused(`${s.brief} It falls under the Delaware courts clause.`)).toBe(true);
    expect(refused(`${s.brief} It is needed by the end of the month.`)).toBe(true);
  });

  test("the statement's echo does not refuse wording of a sentence the prompt told the brief to show, and still refuses the statement's own", () => {
    const when = 'The orchard buyer knows the other side holds the leverage this season';
    const c: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { ...content.depthProse!(ORCHARD)!, when } : content.depthProse!(id)) };
    const s = situationOf(reply);
    const echoes = (brief: string, plan: GeneratePlan) =>
      situationFindings({ ...s, brief }, plan, c, ID).some((f) => f.path === 'brief' && f.says === 'repeats the description it was given; show the situation, do not describe it in those words');
    for (const level of ['guided', 'supported'] as const) {
      const plan = lessPlan(orchard, level);
      expect(sayOf('leverage')).toContain('The other side holds the leverage');
      expect(echoes(`${s.brief} Here the other side holds the leverage.`, plan), level).toBe(false);
      expect(echoes(`${s.brief} The orchard buyer knows the other side well.`, plan), level).toBe(true);
    }
    // A sentence that is not shown gives no such leave: with the leverage not shown (an untagged statement), the run is refused.
    const untagged = lessPlan({ ...orchard, tags: [] });
    expect(echoes(`${s.brief} Here the other side holds the leverage.`, untagged)).toBe(true);
  });

  test('a flip with no "do less" target is told by a fact at a "fact" level; an untagged statement is too, with no dimension shown', () => {
    const flipOnly = situationPrompt(lessPlan(undefined, 'independent', { flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' } }), content, ID);
    // The flip's dimension is relationship, which the table gives to the "who" fact.
    expect(flipOnly.user).toContain([`${CONTEXT_KEYS.context}. ${withKey(CONTEXT_KEYS.shownAsFact, 'who')}:`, `- ${sayOf('relationship')}`, `${CONTEXT_KEYS.notContradicted}:`].join('\n'));
    expect(flipOnly.user).not.toContain(CONTEXT_KEYS.statement);
    expect(flipOnly.user).toContain(`${CONTEXT_KEYS.changedTo}: ${CONTEXT_SAYS.relationship.one_off} "still_holds" is false.`);
    expect(flipOnly.system).toContain(withKey(CONTEXT_KEYS.deciding, 'who'));
    // The untagged statement has no dimension; its id alone picks the fact.
    const word = untaggedFact(FERRY);
    expect(word).toBe('what');
    const untagged = situationPrompt(lessPlan(ferry, 'supported'), content, ID);
    expect(untagged.user).not.toContain(CONTEXT_KEYS.context);
    expect(holdsAny(untagged.user.split('\n').filter((l) => l.startsWith(CONTEXT_KEYS.context)).join('\n'), CONTEXT_KEYS.shownAsFact)).toBe(false);
    expect(untagged.user).toContain([`${CONTEXT_KEYS.notContradicted}:`, ...DIMS.map((d) => `- ${sayOf(d)}`)].join('\n'));
    expect(untagged.user).toContain(`${CONTEXT_KEYS.statement}, ${withKey(CONTEXT_KEYS.onlyFromFact, word)}: "${whenOf(FERRY)}"`);
    expect(untagged.user).not.toContain(CONTEXT_KEYS.changedTo);
    expect(untagged.system).toContain(withKey(CONTEXT_KEYS.deciding, word));
  });
});

describe('room', () => {
  const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;
  /** The longest case: a 300-character anchor line, the contrast block at its cap, the longest kind, a 240-character statement, three shown dimensions on their longest sentences, and a changed fact. */
  function longest(level: GeneratePlan['level']) {
    const card = { ...habitCard({ id: 'plain', words: ['alpha', 'beta'] }), when_to_use: [`${'Alpha deals near a deadline '.repeat(20)}END`] };
    const stub = stubContent([card]);
    const earlier: Scenario = { ...clone(content.scenario('friday-signature')), id: 'told', title: 'T'.repeat(200), ask: { name: 'Zed', role: 'Owner', text: 'word '.repeat(200) } };
    const held = stub.withScenarios([earlier]);
    const c: Content = { ...held, depthProse: () => ({ when: `${'w'.repeat(239)}.` }) };
    const context: Context = { stakes: 'high', complexity: 'high', reversibility: 'hard', time: 'ample', leverage: 'ours_strong', resources: 'ample', relationship: 'ongoing', watching: 'outlier' };
    const tags = [{ dimension: 'complexity', pole: 'high' }, { dimension: 'relationship', pole: 'ongoing' }] as const;
    const plan: GeneratePlan = {
      ...base, level, kind: 'contrast_pair', contrastWith: 'told', industry: 'cloud infrastructure provider', dealType: 'consulting services agreement', topics: [], lenses: ['depth'], anchor: 'plain', context,
      flip: { dimension: 'stakes', from: 'low', to: 'high' },
      targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits, depth: { level: 'concede', statement: 'plain.x', tags: [...tags], call: 'expert', detail: 'expert', placed: false } }],
    };
    return { plan, c };
  }

  test("a context plan's prompt fits with the longest statement, three shown facts, the contrast block and the anchor's line, in the scenario slot with the point slot's room", () => {
    for (const level of ['guided', 'supported'] as const) {
      const { plan, c } = longest(level);
      const ids = Array.from({ length: 24 }, (_, i) => `g-${i}`);
      let most = 0;
      for (const id of ids) {
        const { system, user } = situationPrompt(plan, c, id);
        const scenario = user.slice('SCENARIO\n'.length);
        expect(user.startsWith('SCENARIO\n')).toBe(true);
        expect(scenario).toContain('…"');
        expect(scenario).toContain(`"${'w'.repeat(239)}."`);
        expect(scenario).toContain('Earlier scenario');
        for (const d of ['stakes', 'complexity', 'relationship'] as const) expect(scenario).toContain(`- ${sayOf(d, plan.context!)}`);
        expect(scenario.length).toBeLessThanOrEqual(roomOf('scenario', ['point']));
        expect(system.length).toBeLessThanOrEqual(capOf('role') + capOf('card') + 2);
        most = Math.max(most, scenario.length);
      }
      // It would not fit the scenario slot's own room: the loan is what makes it fit.
      expect(most, level).toBeGreaterThan(capOf('scenario'));
    }
  });

  test('a re-ask on a context plan fits, shown or not: a small refused reply is shown in the answer slot\'s room, a large one is told without being shown', async () => {
    const plan = lessPlan(orchard);
    const copied = whenOf(ORCHARD).split(/\s+/).slice(0, ECHO_RUN).join(' ');
    const small = clone(reply);
    small.brief = `${small.brief} ${copied}.`;
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: small }, ...good()]);
    const out = await generateScenario(p, plan, content, ID);
    expect(out.ok).toBe(true);
    const first = situationPrompt(plan, content, ID).user;
    const asks = ofPurpose(p.calls, 'generate_scenario') as typeof p.calls;
    expect(asks[0].user).toBe(first);
    expect(asks[1].user.startsWith(`${first}\n\nRECENT CONVERSATION\n${SHOWN_LEAD}\n`)).toBe(true);
    expect(asks[1].user).toContain(REASK_HEAD);
    expect(asks[1].user.length - first.length).toBeLessThanOrEqual(roomOf('conversation', ['answer']) + '\n\nRECENT CONVERSATION\n'.length);
    // A reply too large for that room is told what was wrong, and not shown.
    const large = between();
    const p2 = new ScriptedProvider([{ purpose: 'generate_scenario', reply: large }, ...good()]);
    await generateScenario(p2, plan, content, ID);
    const tail = ofPurpose(p2.calls, 'generate_scenario')[1].user.slice(first.length);
    expect(tail.startsWith(`\n\nRECENT CONVERSATION\n${FEEDBACK_HEAD}\n- `)).toBe(true);
    expect(tail).not.toContain(SHOWN_LEAD);
  });
});

describe('the situation reply as written for a "fact" level', () => {
  test('a refused reply is shown back as the reply it is: no "deciding" in it, even where the model wrote one', async () => {
    const plan = lessPlan(orchard, 'supported');
    const copied = whenOf(ORCHARD).split(/\s+/).slice(0, ECHO_RUN).join(' ');
    const bad = { ...clone(reply), deciding: 'where' };
    bad.brief = `${bad.brief} ${copied}.`;
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...good()]);
    const out = await generateScenario(p, plan, content, ID);
    expect(out.ok).toBe(true);
    const second = ofPurpose(p.calls, 'generate_scenario')[1];
    expect(second.user).toContain('"most":"what","advise"');
    expect(second.user).not.toContain('deciding');
  });
});

describe('a look-alike: the earlier situation with one fact turned', () => {
  const FLIP = { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const;
  /** A flipped look-alike as the picker plans it: the anchor (why-now) first, its "do less" point on the statement the flip makes true, the earlier seed held. */
  function flipPlan(level: GeneratePlan['level'] = 'guided', extra: Partial<GeneratePlan> = {}): GeneratePlan {
    const [who, why, offer] = base.targets;
    return {
      ...base, level, kind: 'contrast_pair', contrastWith: 'friday-signature', anchor: 'why-now', targets: [{ ...why, depth: orchard }, { ...who }, { ...offer }],
      lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: CONTEXT, flip: { ...FLIP }, ...extra,
    };
  }
  /** The scripted points in the look-alike's order (the anchor's first); the reply is the same at every level, the app names the deciding fact. */
  const flipGood = (first: WrittenPoint = points[1]): ScriptEntry[] => [
    // Asked only where the flip is dropped (an earlier scenario that is not held): the answer is the plan's own deal type and topic.
    fitDrawn(),
    { purpose: 'generate_scenario', reply },
    // The clash check after the situation (Task 69): the look-alike's plan has a "do less" point, and the check passes the situation.
    CLASH_PASS,
    ...[first, points[0], points[2]].map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
  ];
  const LEVELS = ['guided', 'supported', 'independent'] as const;
  const writtenLine = `${POINT_KEYS.written}: "${CONTRAST_QUESTION}"`;

  test('the contrast block says the one fact that differs: in the brief at Guided, learned only by asking at Supported and Independent', () => {
    const differs = {
      brief: `It differs in one thing, which the brief shows: ${CONTEXT_SAYS.leverage.ours_weak}`,
      fact: `It differs in one thing, which the learner learns only by asking: ${CONTEXT_SAYS.leverage.ours_weak}`,
    };
    for (const level of LEVELS) {
      const { user } = situationPrompt(flipPlan(level), content, ID);
      const path = level === 'guided' ? 'brief' : 'fact';
      expect(path).toBe(ORCHESTRATION.decidingShown[level]);
      expect(count(user, differs[path]), level).toBe(1);
      expect(user, level).not.toContain(differs[path === 'brief' ? 'fact' : 'brief']);
      expect(differs[path].startsWith(SITUATION_KEYS.differs)).toBe(true);
      // In the contrast block: after the earlier scenario, before the rules.
      expect(user.indexOf(differs[path])).toBeGreaterThan(user.indexOf('Earlier scenario, which this one should resemble at first:'));
      expect(user.indexOf(differs[path])).toBeLessThan(user.indexOf('Rules:'));
      // A contrast pair with no flip says nothing of it.
      const { flip: _none, ...unflipped } = flipPlan(level);
      expect(situationPrompt(unflipped, content, ID).user, level).not.toContain(SITUATION_KEYS.differs);
    }
  });

  test("the anchor's point comes first and asks what is different", async () => {
    for (const level of LEVELS) {
      const plan = flipPlan(level);
      const out = await generateScenario(new ScriptedProvider(flipGood()), plan, content, ID);
      expect(out.ok ? [] : out.message, level).toEqual([]);
      if (!out.ok) continue;
      const [first, ...rest] = out.value.scenario.points;
      expect([first.habit, first.question], level).toEqual(['why-now', CONTRAST_QUESTION]);
      expect(first.depth?.statement).toBe(ORCHARD);
      // Every other point asks its own question.
      expect(rest.map((p) => p.question)).toEqual([points[0].question, points[2].question]);
      expect(rest.map((p) => p.question)).not.toContain(CONTRAST_QUESTION);
      // The prompt of the anchor's point says its question is already written and gives it; no other point's does.
      const situation = situationFrom(reply, colleague, plan.dealType, decidingFact(plan)).situation;
      const prompt = (index: number) => pointPrompt({ plan, content, situation, index, earlier: out.value.scenario.points.slice(0, index).map((p) => p.question) });
      expect(count(prompt(0).user, writtenLine)).toBe(1);
      // (A later point lists it among the questions already asked, as it lists any.)
      for (const i of [1, 2]) expect(`${prompt(i).system}\n${prompt(i).user}`, `${level} ${i}`).not.toContain(POINT_KEYS.written);
      // A plan with no flip asks no such question.
      const { flip: _none, ...unflipped } = plan;
      const plain = await generateScenario(new ScriptedProvider(flipGood()), unflipped, content, ID);
      expect(plain.ok && plain.value.scenario.points.map((p) => p.question)).not.toContain(CONTRAST_QUESTION);
    }
  });

  test("the device's question is the one stored whatever the reply's was", async () => {
    const own = clone(points[1]);
    const refused = { ...clone(points[1]), question: 'Is this wrong? Did you check the date?' };
    for (const first of [own, refused]) {
      const s = new ScriptedProvider(flipGood(first));
      const attempts: Attempt[] = [];
      const out = await generateScenario(s, flipPlan(), content, ID, { clash: true, onAttempt: (a) => attempts.push(a) });
      expect(out.ok ? [] : out.message).toEqual([]);
      expect(out.ok && out.value.scenario.points[0].question).toBe(CONTRAST_QUESTION);
      // Set before the checks: nothing about the reply's own question is found, asked again, put right or marked as rewritten.
      // The situation, the clash check (Task 69) and the three points.
      expect(s.calls.length).toBe(5);
      expect(out.ok && out.value.fallbacks).toEqual([]);
      const point1 = attempts.find((a) => a.step === 'point' && a.n === 1)!;
      expect(point1).toMatchObject({ ok: true, problems: [] });
      for (const flag of ['stem', 'trimmed', 'madeUp', 'failed'] as const) expect(point1[flag], flag).toBeUndefined();
    }
  });

  test('the changed fact in Reflect is the flip turned back', () => {
    const EARLIER: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'ongoing', watching: 'unwatched' };
    const prose = (id: string) => content.depthProse!(id)!;
    const orchardPoint = depthBlockOf(orchard!, prose(ORCHARD));
    // The earlier scenario in full (the flip makes the "do less" statement true), and done less on the orchard (the flip turns it back).
    for (const [earlierContext, less] of [[EARLIER, undefined], [{ ...EARLIER, leverage: 'ours_weak' } as Context, orchardPoint]] as const) {
      const s = earlierWithoutContext(content);
      const held = content.withScenarios([{ ...s, context: earlierContext, industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain', points: s.points.map((p) => (p.habit === 'why-now' && less ? { ...p, depth: less } : p)) }]);
      const habits: HabitRecord[] = [{ habit: 'why-now', state: 'practised', evidence: [{ sessionId: 's1', scenarioId: EARLIER_ID, at: 1, outcome: 'unaided', help: [], quote: '', ...(less ? { depth: 'concede' as const } : {}) }] }];
      let flipped = 0;
      for (let i = 0; i < 30; i++) {
        const plan = pickNext({ content: held, level: (['guided', 'supported', 'independent'] as const)[i % 3], habits, finished: ['friday-signature', 'uptime-promise', EARLIER_ID], rng: seeded(i) }) as GeneratePlan;
        expect(plan.flip).toBeDefined();
        flipped++;
        const d = plan.flip!.dimension;
        // What Reflect's changed fact is set to: the earlier situation's own pole on the one fact turned.
        expect(variantOf(plan, depthEntriesOf(held.depth(), plan.anchor))).toEqual({ dimension: d, to: earlierContext[d] });
        const { user } = situationPrompt(plan, held, ID);
        // Told once, as the what-if for the end of the session (the plan keeps its cast: its earlier scenario records the names).
        expect(count(user, `${LOOK_ALIKE_KEYS.whatIf}: "changed_fact" is said in one sentence as it would now be true of this situation: ${(CONTEXT_SAYS[d] as Record<string, string>)[earlierContext[d]]} "still_holds" is false.`)).toBe(1);
        expect(user).not.toContain(CONTEXT_KEYS.changedTo);
        // Stored as such: the flip beside the context, and the earlier answer no longer holding.
        const stored = assembleScenario(situationOf(reply), [], plan, ID, 'm', held);
        expect(stored.flipped).toEqual(plan.flip);
        expect(stored.context).toEqual({ ...earlierContext, [d]: plan.flip!.to });
        expect(stored.variant.still_holds).toBe(false);
      }
      expect(flipped).toBe(30);
    }
  });

  test('a look-alike whose earlier scenario is not held is written as one that breaks the usual, with no flip and no question set', async () => {
    const plan = flipPlan('guided', { contrastWith: 'not-held' });
    const written = planAsWritten(plan, content);
    expect([written.kind, written.contrastWith, 'flip' in written]).toEqual(['breaks_usual', null, false]);
    expect(situationPrompt(plan, content, ID).user).not.toContain(SITUATION_KEYS.differs);
    const out = await generateScenario(new ScriptedProvider(flipGood()), plan, content, ID);
    expect(out.ok ? [] : out.message).toEqual([]);
    expect(out.ok && 'flipped' in out.value.scenario).toBe(false);
    expect(out.ok && out.value.scenario.points[0].question).toBe(points[1].question);
  });

  test("a look-alike's prompts fit: the situation with the line that says what differs on every flip, and the anchor's point with its question", () => {
    const card = { ...habitCard({ id: 'plain', words: ['alpha', 'beta'] }), when_to_use: [`${'Alpha deals near a deadline '.repeat(20)}END`] };
    const earlier: Scenario = { ...clone(content.scenario('friday-signature')), id: 'told', title: 'T'.repeat(200), ask: { name: 'Zed', role: 'Owner', text: 'word '.repeat(200) } };
    const long = (n: number) => `${'w'.repeat(n - 1)}.`;
    const c: Content = { ...stubContent([card]).withScenarios([earlier]), depthProse: () => ({ when: long(240), instead: 'sign', insteadSays: long(80), givesUp: long(240), noteForLater: long(240) }) };
    const longest: Context = { stakes: 'high', complexity: 'high', reversibility: 'hard', time: 'ample', leverage: 'ours_strong', resources: 'ample', relationship: 'ongoing', watching: 'outlier' };
    let most = 0;
    let mostPoint = 0;
    for (const level of LEVELS) {
      for (const d of DIMS) {
        for (const to of CONTEXT_POLES[d]) {
          const context = { ...longest, [d]: to } as Context;
          for (const from of CONTEXT_POLES[d].filter((p) => p !== to)) {
            const plan: GeneratePlan = {
              ...base, level, kind: 'contrast_pair', contrastWith: 'told', industry: 'cloud infrastructure provider', dealType: 'consulting services agreement', topics: [], lenses: ['depth'], anchor: 'plain', context,
              flip: { dimension: d, from, to } as GeneratePlan['flip'],
              targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits, depth: { level: 'concede', statement: 'plain.x', tags: [{ dimension: 'complexity', pole: context.complexity }, { dimension: 'relationship', pole: context.relationship }], call: 'expert', detail: 'expert', placed: false } }],
            };
            for (const id of Array.from({ length: 24 }, (_, i) => `g-${i}`)) {
              const scenario = situationPrompt(plan, c, id).user.slice('SCENARIO\n'.length);
              expect(scenario).toContain(SITUATION_KEYS.differs);
              // Task 62: a look-alike that does not keep its cast holds the "not mattering" rule once, whole, and its excerpt of the earlier text gave the room up.
              expect(scenario.split('A fact that supports or explains what counsel should do here is never marked as not mattering.').length - 1).toBe(1);
              expect(scenario.length).toBeLessThanOrEqual(roomOf('scenario', ['point']));
              most = Math.max(most, scenario.length);
            }
            // Every lens, the longest angle among them.
            for (const lens of LENSES) {
              const point = pointPrompt({ plan: { ...plan, lenses: [lens] }, content: c, situation: situationOf(reply), index: 0, earlier: [] }).user;
              const slot = point.slice(point.lastIndexOf('\n\nPOINT\n') + '\n\nPOINT\n'.length);
              expect(slot).toContain(writtenLine);
              // Where less is the call there, the second notice is told to be the fact that differs: that line is in the slot measured.
              expect(slot).toContain(`"second" names the one fact that differs here: ${(CONTEXT_SAYS[d] as Record<string, string>)[to]}`);
              expect(slot.length).toBeLessThanOrEqual(SLOTS.point * CHARS_PER_TOKEN);
              mostPoint = Math.max(mostPoint, slot.length);
              // The anchor pressed in full (the turn back after a point done less): with the lines on what its notices are for.
              const full = pointPrompt({ plan: { ...plan, lenses: [lens], targets: [{ habit: 'plain', criterion: 'c1', reason: REASON.fits }] }, content: c, situation: situationOf(reply), index: 0, earlier: [] }).user;
              const fullSlot = full.slice(full.lastIndexOf('\n\nPOINT\n') + '\n\nPOINT\n'.length);
              expect(fullSlot).toContain(`The key notice is the one fact that differs here: ${(CONTEXT_SAYS[d] as Record<string, string>)[to]}`);
              expect(fullSlot.length).toBeLessThanOrEqual(SLOTS.point * CHARS_PER_TOKEN);
            }
          }
        }
      }
    }
    expect(most).toBeGreaterThan(5300);
    console.info(`a look-alike's longest scenario slot: ${most} of ${roomOf('scenario', ['point'])}; longest point slot: ${mostPoint} of ${SLOTS.point * CHARS_PER_TOKEN}`);
  });

  describe("the device's own question", () => {
    /** A situation whose who fact holds "looks", "situation" and "worked", which the title, the ask and the brief do not. */
    const wordy = (): SituationReply => {
      const r = clone(reply);
      r.facts.who = { ...r.facts.who, text: `${r.facts.who.text} It looks as if that situation worked against them.` };
      return r;
    };
    const scriptWith = (r: SituationReply, first: WrittenPoint = points[1], second: WrittenPoint = points[0]): ScriptEntry[] => [
      { purpose: 'generate_scenario', reply: r }, CLASH_PASS, ...[first, second, points[2]].map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
    ];
    const written = async (script: ScriptEntry[]) => {
      const attempts: Attempt[] = [];
      const s = new ScriptedProvider(script);
      const out = await generateScenario(s, flipPlan(), content, ID, { clash: true, onAttempt: (a) => attempts.push(a) });
      return { out, attempts, calls: s.calls.length };
    };

    test('a fact that holds "looks like", "situation" or "worked" does not make the device\'s question refused, at the point\'s step or at the end', async () => {
      const r = wordy();
      // The lead-in rule would refuse it on a model's question: the fact tells what the title, ask and brief do not.
      const situation = situationOf(r);
      const told = assembleScenario(situation, [], flipPlan(), ID, 'm', content);
      expect(leadInTells(CONTRAST_QUESTION, told).sort()).toEqual(['looks', 'situation', 'worked']);
      const { out, attempts, calls } = await written(scriptWith(r));
      expect(out.ok ? [] : out.message).toEqual([]);
      // The situation, the clash check (Task 69) and the three points.
      expect(calls).toBe(5);
      expect(attempts.find((a) => a.step === 'point' && a.n === 1)).toMatchObject({ ok: true, problems: [] });
      // At the end, on its own: the whole scenario as stored, checked again.
      if (!out.ok) return;
      expect(generatedProblems(out.value.scenario, content, { ...planAsWritten(flipPlan(), content), targets: out.value.targets })).toEqual([]);
      // The same question on a point that is not the device's is refused for it, at the end.
      const { flip: _f, ...unflipped } = flipPlan();
      expect(generatedProblems(out.value.scenario, content, { ...unflipped, targets: out.value.targets }).some((p) => p.startsWith('points.0.question:'))).toBe(true);
    });

    test('the stored question is CONTRAST_QUESTION, character for character', async () => {
      const { out } = await written(scriptWith(reply));
      if (!out.ok) throw new Error(out.message);
      expect(out.value.scenario.points[0].question).toBe(CONTRAST_QUESTION);
      expect([...out.value.scenario.points[0].question].length).toBe([...CONTRAST_QUESTION].length);
      const plan = { ...flipPlan(), targets: out.value.targets };
      expect(generatedProblems(out.value.scenario, content, plan)).toEqual([]);
      // Any change to it, however small, is refused at the end: it is the reviewed line or nothing.
      for (const changed of [`${CONTRAST_QUESTION} `, CONTRAST_QUESTION.replace('go at it', 'approach it'), CONTRAST_QUESTION.replace('?', '?'.normalize('NFKC')).replace('This', 'this')]) {
        const s = { ...out.value.scenario, points: out.value.scenario.points.map((p, i) => (i === 0 ? { ...p, question: changed } : p)) };
        expect(generatedProblems(s, content, plan), changed).toContain(`points.0.question: is not the reviewed question a look-alike opens with`);
      }
    });

    test("any other point's question is still held to every rule", async () => {
      const bad = { ...clone(points[0]), question: 'Is this wrong? Who else signs?' };
      const { attempts } = await written(scriptWith(reply, points[1], bad));
      const second = attempts.filter((a) => a.step === 'point' && a.n === 2);
      expect(second[0].ok).toBe(false);
      expect(second[0].problems.some((p) => p.startsWith('points.1.question:'))).toBe(true);
      // And at the end: the same question on the second point of a kept scenario is refused.
      const { out } = await written(scriptWith(wordy()));
      if (!out.ok) throw new Error(out.message);
      const s = { ...out.value.scenario, points: out.value.scenario.points.map((p, i) => (i === 1 ? { ...p, question: CONTRAST_QUESTION } : p)) };
      expect(generatedProblems(s, content, { ...flipPlan(), targets: out.value.targets }).some((p) => p.startsWith('points.1.question:'))).toBe(true);
    });

    test("a notice or reveal on the anchor's point is still held to its rules", async () => {
      const first = clone(points[1]);
      const bad = { ...first, key: { ...first.key, label: 'Asked what changed?' }, reveal: 'That answer was wrong.' };
      const { attempts } = await written(scriptWith(reply, bad));
      const one = attempts.filter((a) => a.step === 'point' && a.n === 1)[0];
      expect(one.ok).toBe(false);
      expect(one.problems.some((p) => p.startsWith('points.0.notices.0.label:'))).toBe(true);
      expect(one.problems.some((p) => p.startsWith('points.0.reveal:'))).toBe(true);
      expect(one.problems.some((p) => p.startsWith('points.0.question:'))).toBe(false);
      // And at the end.
      const { out } = await written(scriptWith(reply));
      if (!out.ok) throw new Error(out.message);
      const s = { ...out.value.scenario, points: out.value.scenario.points.map((p, i) => (i === 0 ? { ...p, reveal: 'That answer was wrong.' } : p)) };
      expect(generatedProblems(s, content, { ...flipPlan(), targets: out.value.targets }).some((p) => p.startsWith('points.0.reveal:'))).toBe(true);
    });
  });
});

describe("the first question of a look-alike credits noticing what differs", () => {
  /**
   * A look-alike after a point done less, the fact turned back (leverage, ours_weak to even): the anchor (why-now) first and
   * pressed in full, the earlier seed held.
   */
  const BACK = { dimension: 'leverage', from: 'ours_weak', to: 'even' } as const;
  function backPlan(level: GeneratePlan['level'] = 'guided', flip: GeneratePlan['flip'] = { ...BACK }): GeneratePlan {
    const [who, why, offer] = base.targets;
    const context = { ...CONTEXT, [flip!.dimension]: flip!.to } as Context;
    return {
      ...base, level, kind: 'contrast_pair', contrastWith: 'friday-signature', anchor: 'why-now', targets: [{ ...why }, { ...who }, { ...offer }],
      lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context, flip,
    };
  }
  /** The lines its first point's prompt carries, for the turned fact's sentence. */
  const toldFor = (said: string) =>
    `This question asks what is different from the earlier situation. The key notice is the one fact that differs here: ${said} The second notice is what that changes about how to go at this habit here. The third is one thing that stays the same.`;
  const situation = () => situationOf(reply);
  const findingsOf = (plan: GeneratePlan, point: WrittenPoint) => pointFindings({ point, target: 0, situation: situation(), plan, content, kept: [] });

  test('the first point of a flipped look-alike is told what its notices are for', () => {
    // Every turn of every fact, the anchor pressed in full: the lines once, with that fact's sentence after the turn, in the point slot.
    for (const d of DIMS) {
      for (const to of CONTEXT_POLES[d]) {
        for (const from of CONTEXT_POLES[d].filter((x) => x !== to)) {
          const plan = backPlan('guided', { dimension: d, from, to } as GeneratePlan['flip']);
          const { user } = pointPrompt({ plan, content, situation: situation(), index: 0, earlier: [] });
          const said = (CONTEXT_SAYS[d] as Record<string, string>)[to];
          expect(count(user, toldFor(said)), `${d} ${from} ${to}`).toBe(1);
          expect(user.indexOf(toldFor(said))).toBeGreaterThan(user.lastIndexOf('\nPOINT\n'));
        }
      }
    }
  });

  test('a key notice that puts the turned fact in other words is kept, and the three replies the old check refused are kept', async () => {
    const plan = backPlan();
    const said = CONTEXT_SAYS.leverage.even;
    // Three key notices of the shapes the old check refused, for an invented situation: the fact in other words (no five words in
    // common with the app's sentence); a notice that shares a run of five words but few content words; a short restatement.
    const others = [
      'Both Tidewell and the other side stand to lose about the same if the talks collapse, so neither can dictate the terms.',
      'Nobody can press harder here, because it matters to Tidewell about as much as the other side does.',
      'Neither has the upper hand.',
    ];
    for (const text of others) {
      expect(toldIn(text, said), text).toBeNull();
      const key = { label: 'Saw that neither side holds the leverage now', text };
      expect(findingsOf(plan, { ...clone(points[1]), key }), text).toEqual([]);
      // Written whole: the first reply is kept, with no second ask, and the whole is clean.
      const { p, reqs } = capturing([{ purpose: 'generate_scenario', reply }, ...[{ ...clone(points[1]), key }, points[0], points[2]].map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x }))]);
      const out = await generateScenario(p, plan, content, ID);
      expect(out.ok ? [] : out.message).toEqual([]);
      expect(reqs.filter((r) => r.purpose === 'generate_point')).toHaveLength(3);
      expect(out.ok && out.value.scenario.points[0].notices[0].text).toBe(text);
      expect(out.ok && generatedProblems(out.value.scenario, content, { ...plan, targets: out.value.targets })).toEqual([]);
    }
    // And the fixture's own key notice, which says nothing of the fact, is no longer refused for it.
    expect(findingsOf(plan, clone(points[1]))).toEqual([]);
  });

  test('the count of content words a notice shares with the turned fact is a number for a reader, never a reason to refuse', () => {
    const said = CONTEXT_SAYS.leverage.even;
    expect(sharedContentWords(said, said)).toBeGreaterThanOrEqual(5);
    expect(sharedContentWords('Neither has the upper hand.', said)).toBe(1);
    expect(sharedContentWords('', said)).toBe(0);
    // Each word once, whatever its case or repetition.
    expect(sharedContentWords('Leverage leverage LEVERAGE deal deal', said)).toBe(2);
  });

  test("any other point's prompt is what it was", () => {
    // The look-alike's other points: the prompt of the same plan with no flip, byte for byte. Its first point where the flip made it
    // a "do less" point: the question set and nothing more (its key notice is the call).
    const plan = backPlan();
    const { flip: _none, ...unflipped } = plan;
    for (const index of [1, 2]) {
      const a = { content, situation: situation(), index, earlier: [CONTRAST_QUESTION, points[0].question].slice(0, index) };
      expect(pointPrompt({ ...a, plan })).toEqual(pointPrompt({ ...a, plan: unflipped }));
    }
  });

  describe('the first point of a look-alike where less is the call', () => {
    const TURNED = { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const;
    const less = (): GeneratePlan => ({ ...backPlan('guided', { ...TURNED }), context: CONTEXT, targets: [{ ...backPlan().targets[0], depth: orchard }, ...backPlan().targets.slice(1)] });
    const slot = (q: { user: string }) => q.user.slice(q.user.lastIndexOf('\nPOINT\n') + '\nPOINT\n'.length);
    const told = (said: string) => `This question asks what is different from the earlier situation. "second" names the one fact that differs here: ${said}`;
    const escaped = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    test('the second notice of a look-alike\'s first point that does less is told to be the fact that differs', () => {
      // Every turn of every fact: the line once, in the point slot only, with that fact's sentence after the turn, and after the
      // question line; the system prompt (the rules, "second" among them) is the one every "do less" point has.
      for (const d of DIMS) {
        for (const to of CONTEXT_POLES[d]) {
          for (const from of CONTEXT_POLES[d].filter((x) => x !== to)) {
            const base0 = less();
            const plan = { ...base0, flip: { dimension: d, from, to } as GeneratePlan['flip'] };
            const q = pointPrompt({ plan, content, situation: situation(), index: 0, earlier: [] });
            const said = (CONTEXT_SAYS[d] as Record<string, string>)[to];
            expect(count(q.user, told(said)), `${d} ${from} ${to}`).toBe(1);
            expect(count(`${q.system}\n${q.user}`, 'names the one fact that differs here'), `${d} ${from} ${to}`).toBe(1);
            expect(slot(q)).toMatch(new RegExp(`^${escaped(POINT_KEYS.angle)}[^\\n]*\\n${escaped(POINT_KEYS.written)}: "${escaped(CONTRAST_QUESTION)}" Write the notices and the reveal for that question\\.\\n${escaped(told(said))}$`));
            expect(q.system).toContain(`7. ${LESS_KEYS.second}`);
          }
        }
      }
    });

    test('its key notice is the call, as on any such point', () => {
      const q = pointPrompt({ plan: less(), content, situation: situation(), index: 0, earlier: [] });
      expect(q.system).toContain(`6. ${LESS_KEYS.key}`);
      expect(`${q.system}\n${q.user}`).not.toContain('The key notice is the one fact that differs here');
      expect(`${q.system}\n${q.user}`).not.toContain('The third is one thing that stays the same');
      // Its system prompt is that of the same point with no flip, byte for byte.
      const { flip: _none, ...unflipped } = less();
      expect(pointPrompt({ plan: unflipped, content, situation: situation(), index: 0, earlier: [] }).system).toBe(q.system);
    });

    test('the first point of a look-alike is still told what its notices are for, where it is pressed in full; and no other point carries the line', () => {
      const full = pointPrompt({ plan: backPlan(), content, situation: situation(), index: 0, earlier: [] }).user;
      expect(full).toContain(toldFor(CONTEXT_SAYS.leverage.even));
      expect(full).not.toContain('"second" names the one fact that differs here');
      for (const index of [1, 2]) {
        const q = pointPrompt({ plan: less(), content, situation: situation(), index, earlier: [CONTRAST_QUESTION, points[0].question].slice(0, index) });
        expect(q.user).not.toContain('This question asks what is different from the earlier situation.');
      }
      // A look-alike with no flip, and a plan with no look-alike, carry none of it.
      const { flip: _none, ...unflipped } = less();
      expect(pointPrompt({ plan: unflipped, content, situation: situation(), index: 0, earlier: [] }).user).not.toContain('This question asks what is different');
      expect(pointPrompt({ plan: lessPlan(orchard), content, situation: situation(), index: 1, earlier: [] }).user).not.toContain('This question asks what is different');
    });
  });

  test('a look-alike with no flip is written as before', async () => {
    const { flip: _none, ...unflipped } = backPlan();
    const { user } = pointPrompt({ plan: unflipped, content, situation: situation(), index: 0, earlier: [] });
    expect(user).not.toContain('This question asks what is different from the earlier situation.');
    expect(user).not.toContain(POINT_KEYS.written);
    expect(findingsOf(unflipped, clone(points[1]))).toEqual([]);
    // No target does less here, so the points are written in the plan's order.
    const inPlanOrder = [fitDrawn(), { purpose: 'generate_scenario', reply } as ScriptEntry, ...points.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x }))];
    const out = await generateScenario(new ScriptedProvider(inPlanOrder), { ...unflipped, targets: base.targets, lenses: base.lenses, anchor: base.anchor }, content, ID);
    expect(out.ok ? [] : out.message).toEqual([]);
    expect(out.ok && out.value.scenario.points.map((x) => x.notices[0].text)).toEqual(points.map((x) => x.key.text));
  });
});
