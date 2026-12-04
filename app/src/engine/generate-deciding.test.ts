// The fact that tells what a point turns on is chosen by the app, for every statement, and the writer is told which it is
// (Task 27). Test content and made-up plans only; the one test over the real index asserts numbers.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { packedDepth } from 'virtual:ttt-card-index';
import { testContent } from '@/test-content';
import { CONTEXT_POLES } from '@/content/context-poles';
import type { Context, Dimension } from '@/content/context-poles';
import { unpackDepth, usable } from '@/content/depth';
import { ScenarioSchema } from '@/content/schema';
import { CONTEXT_SAYS } from '@/engine/context';
import {
  colleagueFor, CONTEXT_KEYS, decidingFactId, generatedProblems, generateScenario, GivenSituationSchema, SITUATION_KEYS, situationFindings, situationFrom, situationPrompt, SituationSchema,
  withKey,
} from '@/engine/generate';
import type { Attempt, Situation, SituationDraft, SituationReply, WrittenPoint } from '@/engine/generate';
import { FACT_RUN, ownWordsOnly } from '@/engine/generate-checks';
import { decidingFact, FACT_FOR, situationPath, untaggedFact, WORDS } from '@/engine/generate-shape';
import type { GeneratePlan, Target } from '@/engine/picker';
import { openPoint, pressUnsure } from '@/engine/analyse';
import { startSession, toAnalyse } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import type { Provider, StructuredRequest } from '@/provider/types';
import pin from '@/engine/fixtures/situation-before-context.json';
import { withoutCriterion } from '@/engine/fixtures/without-criterion';
import { schemaBeforeCompany, systemBeforeCompany, systemWithoutCall } from '@/engine/fixtures/company-key';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
/** The scripted points; the second (why-now, the "do less" target) with a reveal that is the reason in this context alone, as such a point's is. */
const points = (only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[]).map((p, i) => (i !== 1 ? p : {
  ...p,
  reveal: "The 15th is tied to Ingrid's plan to announce the partnership at a trade show on the 18th. Nothing in Tidewell's draft depends on it, and Tidewell's own date is September 1, so the 15th deserves little weight against unlimited liability.",
}));
const clone = <T,>(x: T): T => structuredClone(x);
const ID = 'g-157';
const colleague = colleagueFor(ID);
const base = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const DIMS = Object.keys(CONTEXT_POLES) as Dimension[];

/** Made-up statements of the test content's orchestration file. */
const ORCHARD = 'zq42orchard'; // concede, leverage ours_weak
const FERRY = 'zq41ferry'; // lightly, no tags, a model's
const LANTERN = 'zq44lantern'; // lightly, resources scarce and time short

const orchard: NonNullable<Target['depth']> = { level: 'concede', statement: ORCHARD, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const ferry: NonNullable<Target['depth']> = { level: 'lightly', statement: FERRY, tags: [], call: 'model', detail: 'model', placed: false };
const lantern: NonNullable<Target['depth']> = {
  level: 'lightly', statement: LANTERN, tags: [{ dimension: 'resources', pole: 'scarce' }, { dimension: 'time', pole: 'short' }], call: 'expert', detail: 'expert', placed: false,
};

/** The base plan with a context, its second target (why-now) carrying `depth`, at `level`. */
function lessPlan(depth: Target['depth'] | undefined, level: GeneratePlan['level'] = 'supported', extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === 1 && depth ? { ...t, depth } : { ...t }));
  return { ...base, level, targets, context: CONTEXT, ...extra };
}
const withId = (depth: NonNullable<Target['depth']>, statement: string) => ({ ...depth, statement });

function capturing(script: ScriptEntry[]): { p: Provider; s: ScriptedProvider; reqs: StructuredRequest<unknown>[] } {
  const s = new ScriptedProvider(script);
  const reqs: StructuredRequest<unknown>[] = [];
  const p: Provider = {
    id: s.id, model: s.model, listModels: () => s.listModels(), text: (r) => s.text(r),
    structured: <T,>(r: StructuredRequest<T>) => (reqs.push(r as StructuredRequest<unknown>), s.structured(r)),
  };
  return { p, s, reqs };
}
const situationReply = (r: unknown = reply): ScriptEntry => ({ purpose: 'generate_scenario', reply: r });
// The points are written in the plan's order (Task 63), the "do less" point (the plan's second) in its place.
const pointEntries = (): ScriptEntry[] => points.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x }));
/** The fit call a plan with a statement that does less is first asked: the answer is the plan's own drawn deal type and topic, so the plan stands. */
const fitDrawn = (): ScriptEntry => ({ purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } });
const good = (r: unknown = reply): ScriptEntry[] => [fitDrawn(), situationReply(r), ...pointEntries()];
/** A situation reply the device refuses on every path: the brief pasted the whole of one fact into it. */
const refused = (): SituationReply => ({ ...clone(reply), brief: `${reply.brief} ${reply.facts.why.text} ${reply.facts.what.text} ${reply.facts.how.text}` });
const textOf = (r: { system: string; user: string }) => `${r.system}\n${r.user}`;

describe('the app names the fact', () => {
  test('the app names the fact by the dimension the point turns on', () => {
    // The table, whole (a first setting to be tuned by measurement): one fact for each dimension, never "where".
    expect(FACT_FOR).toEqual({ stakes: 'what', complexity: 'what', reversibility: 'how', time: 'when', leverage: 'why', resources: 'how', relationship: 'who', watching: 'who' });
    expect(Object.keys(FACT_FOR).sort()).toEqual([...DIMS].sort());
    expect(Object.values(FACT_FOR)).not.toContain('where');
    // A tagged statement: its tag's dimension, whichever the model would have said.
    expect(decidingFact(lessPlan(orchard))).toBe('why');
    expect(decidingFact(lessPlan(orchard, 'independent'))).toBe('why');
    for (const d of DIMS) {
      const tag = { dimension: d, pole: CONTEXT_POLES[d][0] } as NonNullable<Target['depth']>['tags'][number];
      expect(decidingFact(lessPlan({ ...orchard, tags: [tag] })), d).toBe(FACT_FOR[d]);
    }
    // A flip with no "do less" point: the flip's dimension.
    expect(decidingFact(lessPlan(undefined, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } }))).toBe('when');
    // Nothing is named where no fact tells it: at a level set to the brief, with no context, and with nothing to decide.
    expect(situationPath(lessPlan(orchard))).toBe('fact');
    expect(decidingFact(lessPlan(orchard, 'guided'))).toBeNull();
    expect(decidingFact({ ...lessPlan(orchard), context: undefined })).toBeNull();
    expect(decidingFact(lessPlan(undefined))).toBeNull();
    // A plan that fell back to the brief names none either.
    expect(decidingFact(lessPlan(orchard, 'supported', { decidingIn: 'brief' }))).toBeNull();
  });

  test('on a turned fact the turned dimension decides, else the first tag', () => {
    // A look-alike whose "do less" statement is tagged on another dimension: the dimension turned is the one the learner must find.
    const flip = { dimension: 'time', from: 'short', to: 'ample' } as const;
    expect(decidingFact(lessPlan(orchard, 'supported', { flip }))).toBe('when');
    expect(decidingFact(lessPlan(orchard, 'supported'))).toBe('why');
    // Without a flip, the first tag as stored: reversing the stored order reverses the answer.
    expect(lantern.tags.map((t) => t.dimension)).toEqual(['resources', 'time']);
    expect(decidingFact(lessPlan(lantern))).toBe('how');
    expect(decidingFact(lessPlan({ ...lantern, tags: [...lantern.tags].reverse() }))).toBe('when');
    // The flip decides even over a first tag that maps to another word.
    expect(decidingFact(lessPlan(lantern, 'supported', { flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' } }))).toBe('why');
  });

  test('a statement with no tag always gets the same one of what, why, how, and the three are spread', () => {
    expect(decidingFact(lessPlan(ferry))).toBe(untaggedFact(FERRY));
    expect(['what', 'why', 'how']).toContain(untaggedFact(FERRY));
    // Fixed by the id alone: the sum of its characters' codes, modulo three.
    const sum = (id: string) => [...id].reduce((n, c) => n + c.charCodeAt(0), 0);
    for (const id of ['a', 'b', 'c', 'zq41ferry', 'x'.repeat(40)]) expect(untaggedFact(id), id).toBe((['what', 'why', 'how'] as const)[sum(id) % 3]);
    // Made-up ids spread over all three, and the plan reads the id of its own statement.
    const seen = new Set(Array.from({ length: 30 }, (_, i) => untaggedFact(`made-up-${i}`)));
    expect([...seen].sort()).toEqual(['how', 'what', 'why']);
    for (const id of ['made-up-1', 'made-up-2', 'made-up-3']) expect(decidingFact(lessPlan(withId(ferry, id)))).toBe(untaggedFact(id));
  });

  test('over the real index the untagged statements are spread over what, why and how, each with at least a quarter', () => {
    const index = unpackDepth(packedDepth);
    const untagged = Object.values(index).flatMap((entries) => usable(entries).filter((e) => e.tags.length === 0));
    const split = { what: 0, why: 0, how: 0 };
    for (const e of untagged) split[untaggedFact(e.id) as keyof typeof split]++;
    // Each word carries at least a quarter of the usable statements with no tag. The counts are not pinned: every export
    // that confirms a model's statement changes them (302 before export 16deda29, 318 after), and the spread is the property.
    expect(untagged.length).toBeGreaterThan(0);
    expect(split.what + split.why + split.how).toBe(untagged.length);
    for (const n of Object.values(split)) expect(n).toBeGreaterThanOrEqual(untagged.length / 4);
  });

  test('over the real index the fact each usable statement that does less would be told by, the first tag of a tagged one, is split by question word as numbers', () => {
    const index = unpackDepth(packedDepth);
    const all = Object.values(index).flatMap((entries) => usable(entries));
    const by = (calls: (c: string) => boolean) => {
      const out = { who: 0, what: 0, when: 0, where: 0, why: 0, how: 0 };
      for (const e of all.filter((x) => calls(x.call))) out[e.tags.length > 0 ? FACT_FOR[e.tags[0].dimension] : untaggedFact(e.id)]++;
      return out;
    };
    const expert = by((c) => c !== 'model');
    const model = by((c) => c === 'model');
    // The counts are not pinned: each export that confirms statements moves them between the expert's and a model's side and
    // makes more usable (734 before export 16deda29, 874 after). What holds: every usable statement is told by one word, on
    // exactly one side; no word carries more than half of them; and "where" carries none, since no dimension is told by it and
    // an untagged statement is only ever what, why or how.
    const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    expect(all.length).toBeGreaterThan(0);
    expect(total(expert) + total(model)).toBe(all.length);
    expect(Object.values(FACT_FOR)).not.toContain('where');
    expect(expert.where + model.where).toBe(0);
    for (const n of Object.values(by(() => true))) expect(n).toBeLessThanOrEqual(all.length / 2);
  });
});

describe('the writer is told, not asked', () => {
  test('the writer is told which fact and is not asked', () => {
    for (const [depth, word] of [[orchard, 'why'], [lantern, 'how'], [ferry, untaggedFact(FERRY)]] as const) {
      const plan = lessPlan(depth);
      const { system, user } = situationPrompt(plan, content, ID);
      // The role says which fact it is, in the words it had for the fact it asked about, and that "most" is that word.
      expect(system, word).toContain(withKey(CONTEXT_KEYS.deciding, word));
      expect(system).toContain(`so "most" is "${word}"`);
      // Nothing asks for a "deciding" key, or names one.
      expect(system).not.toContain('"deciding"');
      expect(user).not.toContain('"deciding"');
      // The scenario section names the fact where it said "the one named in deciding".
      if (depth.tags.length > 0) expect(user).toContain(withKey(CONTEXT_KEYS.shownAsFact, word));
      expect(user).toContain(withKey(CONTEXT_KEYS.onlyFromFact, word));
      // A level set to the brief is told nothing of it.
      const brief = situationPrompt({ ...plan, level: 'guided' }, content, ID);
      for (const key of ['shownAsFact', 'onlyFromFact', 'deciding'] as const) {
        expect(WORDS.some((w) => textOf(brief).includes(withKey(CONTEXT_KEYS[key], w))), key).toBe(false);
      }
    }
    // A flip with no "do less" point is told by a fact as well, the flip's own.
    const flipOnly = situationPrompt(lessPlan(undefined, 'independent', { flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' } }), content, ID);
    expect(flipOnly.system).toContain(withKey(CONTEXT_KEYS.deciding, 'who'));
    expect(flipOnly.system).not.toContain('"deciding"');
  });

  test('this path sends the same reply shape as any other plan', async () => {
    const fact = lessPlan(orchard);
    const { p, reqs } = capturing(good());
    const out = await generateScenario(p, fact, content, ID);
    expect(out.ok).toBe(true);
    // The schema is the one every other plan sends: no second schema, no "deciding" key.
    // (The first call is the fit call, which has a schema of its own.)
    const situationReq = reqs.find((r) => r.purpose === 'generate_scenario')!;
    expect(situationReq.schema).toBe(SituationSchema);
    expect(schemaBeforeCompany(z.toJSONSchema(situationReq.schema as z.ZodType) as Record<string, unknown>)).toEqual(pin.schema);
    // And the shape the role shows is the one a plan on the brief path is shown: the lines from "Reply with JSON only" to the sizing line.
    const shape = (system: string) => system.slice(system.indexOf('Reply with JSON only'), system.indexOf('Sizing runs from'));
    const brief = situationPrompt(lessPlan(orchard, 'guided'), content, ID).system;
    expect(shape(situationReq.system)).toBe(shape(brief));
    expect(shape(situationReq.system)).not.toContain('deciding');
    // The role of the brief path is untouched, but for the one line that tells the call at the "do less" point (Task 40).
    expect(systemBeforeCompany(systemWithoutCall(brief))).toBe(withoutCriterion(pin.prompts['guided|g-157'].system));
  });

  test('the named fact is marked as the one that matters most', async () => {
    // The reply's "most" is what; the app's choice for this statement is how. A "deciding" the reply adds anyway is not read.
    const plan = lessPlan(lantern);
    expect(reply.most).toBe('what');
    const drafts: [SituationDraft, Situation][] = [];
    const out = await generateScenario(new ScriptedProvider(good({ ...clone(reply), deciding: 'where' })), plan, content, ID, { onSituation: (d, s) => drafts.push([d, s]) });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const [draft, situation] = drafts[0];
    expect(situation.deciding).toBe('how');
    expect(situation.most).toBe('how');
    expect(decidingFactId(situation)).toBe('f-how');
    expect(draft.facts.find((f) => f.matters === 'most')?.id).toBe('f-how');
    expect(out.value.scenario.facts.filter((f) => f.matters === 'most').map((f) => f.id)).toEqual(['f-how']);
    expect(out.value.scenario.facts.find((f) => f.id === 'f-what')?.matters).toBe('yes');
    // The point stores the app's choice, whatever the reply said.
    expect(out.value.scenario.points[1].depth?.fact).toBe('f-how');
    expect(out.value.scenario.deciding_in).toBeUndefined();
    // A situation passed back is read the same: the app's choice stands, whatever the passed situation said.
    const { deciding: _app, ...bare } = situation;
    const again = await generateScenario(new ScriptedProvider(pointEntries()), plan, content, ID, { situation: { ...bare, deciding: 'where', most: 'where' } });
    expect(again.ok && again.value.scenario.points[1].depth?.fact).toBe('f-how');
    expect(again.ok && again.value.scenario.facts.find((f) => f.matters === 'most')?.id).toBe('f-how');
    // A plan on the brief path has none.
    const guided = await generateScenario(new ScriptedProvider(good()), lessPlan(lantern, 'guided'), content, ID);
    expect(guided.ok && guided.value.scenario.points[1].depth?.fact).toBeUndefined();
  });

  test('a reply that marks the named fact as not mattering is refused and asked again, and the reply that marks it is kept', async () => {
    const plan = lessPlan(orchard);
    const unmarked = clone(reply);
    unmarked.facts.why = { ...unmarked.facts.why, matters: false, why: 'It does not matter here.' };
    const s = new ScriptedProvider([situationReply(unmarked), ...good()]);
    const out = await generateScenario(s, plan, content, ID);
    expect(out.ok ? [] : out.message).toEqual([]);
    const asks = s.calls.filter((c) => c.purpose === 'generate_scenario');
    expect(asks).toHaveLength(2);
    expect(asks[1].user).toContain('the "why" fact is the one that matters most here; mark it as mattering and say why it matters');
    expect(out.ok && out.value.scenario.facts.find((f) => f.id === 'f-why')?.matters).toBe('most');
    // A reply that marks it is kept at once; a fact other than the named one may be marked as not mattering.
    const marked = capturing(good());
    expect((await generateScenario(marked.p, plan, content, ID)).ok).toBe(true);
    expect(marked.reqs.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(1);
    expect(reply.facts.where.matters).toBe(false);
    // The check reads a boolean, not the fact's text: the finding is on that fact's "matters".
    const found = situationFindings(situationFrom(unmarked, colleague, base.dealType, 'why').situation, plan, content, ID);
    expect(found.map((f) => f.path)).toContain('facts.4.matters');
  });

  test('on the brief path no fact is held to it', async () => {
    const unmarked = clone(reply);
    unmarked.facts.why = { ...unmarked.facts.why, matters: false };
    for (const plan of [lessPlan(orchard, 'guided'), lessPlan(undefined, 'guided'), base]) {
      const s = capturing(good(unmarked));
      const out = await generateScenario(s.p, plan, content, ID);
      expect(out.ok ? [] : out.message).toEqual([]);
      expect(s.reqs.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(1);
    }
    // And a plan that fell back is on the brief path: nothing is asked of the fact it no longer names.
    const taken = situationFrom(unmarked, colleague, base.dealType, null).situation;
    expect(situationFindings(taken, lessPlan(orchard, 'supported', { decidingIn: 'brief' }), content, ID).map((f) => f.path)).not.toContain('facts.4.matters');
  });

  test('the reply a plan on this path sends is read with no "deciding" in it, and one the reply adds is ignored by the schema', () => {
    expect(SituationSchema.safeParse(reply).success).toBe(true);
    const extra = SituationSchema.parse({ ...reply, deciding: 'where' });
    expect('deciding' in extra).toBe(false);
    expect(GivenSituationSchema.safeParse({ ...situationFrom(reply, colleague, base.dealType).situation, ask: { text: reply.ask.text } }).success).toBe(true);
  });
});

describe('the fallback of one plan to the brief', () => {
  test('after the last refused re-ask the plan is written with the circumstance in the brief, once, and the scenario records it', async () => {
    const plan = lessPlan(orchard);
    const s = capturing([situationReply(refused()), situationReply(refused()), situationReply(refused()), ...good()]);
    const attempts: Attempt[] = [];
    const out = await generateScenario(s.p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok ? [] : out.message).toEqual([]);
    if (!out.ok) return;
    // The record of attempts marks the ones written on the brief path: the last situation attempt alone.
    expect(attempts.filter((a) => a.step === 'situation').map((a) => a.fellBack === true)).toEqual([false, false, false, true]);
    expect(attempts.filter((a) => a.step === 'point').some((a) => a.fellBack !== undefined)).toBe(false);
    // Three calls for the situation on the path of the level, then the same number a situation gets, from the first: one more call here.
    const situations = s.reqs.filter((r) => r.purpose === 'generate_scenario');
    expect(situations).toHaveLength(4);
    // The fourth is written for the brief path: the circumstance shown in the brief, no fact named, the first schema as always.
    expect(situations[2].user).toContain(CONTEXT_KEYS.shownAsFact.slice(0, 30));
    expect(situations[3].user).not.toContain(CONTEXT_KEYS.shownAsFact.slice(0, 30));
    expect(situations[3].user).toContain(`${CONTEXT_KEYS.context} and ${CONTEXT_KEYS.shown}:`);
    expect(situations[3].user).toContain(`${CONTEXT_KEYS.statement}: "`);
    expect(systemBeforeCompany(systemWithoutCall(situations[3].system))).toBe(withoutCriterion(pin.prompts['guided|g-157'].system));
    expect(textOf(situations[3])).not.toContain('the app marks it as the one that matters most');
    expect(situations[3].schema).toBe(SituationSchema);
    // The scenario records it, and no point names a deciding fact.
    expect(out.value.scenario.deciding_in).toBe('brief');
    expect(ScenarioSchema.safeParse(out.value.scenario).success).toBe(true);
    expect(out.value.scenario.points.every((p) => p.depth?.fact === undefined)).toBe(true);
    expect(out.value.scenario.facts.find((f) => f.matters === 'most')?.id).toBe('f-what');
    expect(generatedProblems(out.value.scenario, content, { ...plan, decidingIn: 'brief', targets: out.value.targets })).toEqual([]);
  });

  test('the fallback has the attempts a situation has, and no more: one refused reply after another is three calls and then three, and a plan at a level on the brief does not fall back', async () => {
    const plan = lessPlan(orchard);
    const s = capturing([fitDrawn(), ...Array.from({ length: 6 }, () => situationReply(refused())), ...pointEntries()]);
    const out = await generateScenario(s.p, plan, content, ID);
    expect(out.ok).toBe(false);
    const asks = s.reqs.filter((r) => r.purpose === 'generate_scenario');
    expect(asks).toHaveLength(6);
    expect(s.reqs.filter((r) => r.purpose === 'generate_point')).toHaveLength(0);
    // A re-ask in the second round names the refusal as any re-ask does (the fourth situation call is the second round's first, the fifth its re-ask).
    expect(asks[4].user).toContain('not accepted');
    expect(asks[3].user).not.toContain('not accepted');
    // At a level set to the brief there is nothing to fall back to: three calls, as before.
    const guided = capturing([fitDrawn(), ...Array.from({ length: 6 }, () => situationReply(refused())), ...pointEntries()]);
    const g = await generateScenario(guided.p, lessPlan(orchard, 'guided'), content, ID);
    expect(g.ok).toBe(false);
    expect(guided.reqs.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(3);
  });

  test('a last attempt cut off at the limit falls back to the brief, once', async () => {
    const plan = lessPlan(orchard);
    const cut: ScriptEntry = { purpose: 'generate_scenario', reply: { fail: 'truncated' } };
    // The first ask and its one truncation re-ask are both cut off: the fact path has failed its last attempt.
    const s = capturing([cut, cut, ...good()]);
    const out = await generateScenario(s.p, plan, content, ID);
    expect(out.ok ? [] : out.message).toEqual([]);
    const situations = s.reqs.filter((r) => r.purpose === 'generate_scenario');
    expect(situations).toHaveLength(3);
    expect(situations[1].afterTruncation).toBe(true);
    expect(situations[2].user).toContain(`${CONTEXT_KEYS.context} and ${CONTEXT_KEYS.shown}:`);
    expect(situations[2].afterTruncation).toBeUndefined();
    expect(out.ok && out.value.scenario.deciding_in).toBe('brief');
    // Once: when the fallback is cut off as well, nothing more is asked.
    const again = capturing([cut, cut, cut, cut, ...good()]);
    const failed = await generateScenario(again.p, plan, content, ID);
    expect(!failed.ok && failed.reason).toBe('truncated');
    expect(again.reqs.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(4);
    // At a level on the brief there is nothing to fall back to.
    const guided = capturing([cut, cut, ...good()]);
    await generateScenario(guided.p, lessPlan(orchard, 'guided'), content, ID);
    expect(guided.reqs.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(2);
  });

  test('a failure that is not a refused reply is not a fallback', async () => {
    const s = capturing([{ purpose: 'generate_scenario', reply: { fail: 'provider' } }, ...good()]);
    const out = await generateScenario(s.p, lessPlan(orchard), content, ID);
    expect(s.reqs.filter((r) => r.purpose === 'generate_scenario')).toHaveLength(1);
    expect(!out.ok && out.reason).toBe('provider');
  });

  test('everything that depends on the path follows the path taken: the contrast line, the leak rule and the stored fact', async () => {
    const taken = lessPlan(orchard, 'supported', { decidingIn: 'brief' });
    expect(situationPath(taken)).toBe('brief');
    expect(situationPath(lessPlan(orchard))).toBe('fact');
    // The leak rule for the brief and the ask: on the fact path the brief may not hold the fact's words; on the path taken, it may.
    const fact = lessPlan(orchard, 'supported');
    const s = situationFrom(reply, colleague, base.dealType, 'why').situation;
    const run = reply.facts.why.text.split(/\s+/).slice(0, FACT_RUN).join(' ');
    const leaky = { ...s, brief: `${s.brief} ${run}.` };
    const says = 'states part of the why fact; that fact is something the learner finds out';
    expect(situationFindings(leaky, fact, content, ID).map((f) => f.says)).toContain(says);
    expect(situationFindings(leaky, taken, content, ID).map((f) => f.says)).not.toContain(says);
    expect(situationFindings(s, fact, content, ID)).toEqual([]);
    // What a scenario written on the path taken stores: no fact for the point, and the plan taken is the one its whole is checked against.
    const onBrief = await generateScenario(new ScriptedProvider(good()), taken, content, ID);
    expect(onBrief.ok ? [] : onBrief.message).toEqual([]);
    expect(onBrief.ok && onBrief.value.scenario.deciding_in).toBe('brief');
    expect(onBrief.ok && onBrief.value.scenario.points[1].depth?.fact).toBeUndefined();
    // A plan that is on the brief path by its level records nothing.
    const guided = await generateScenario(new ScriptedProvider(good()), lessPlan(orchard, 'guided', { decidingIn: 'brief' }), content, ID);
    expect(guided.ok && guided.value.scenario.deciding_in).toBeUndefined();
    // The contrast line: on a look-alike, the one fact that differs is said as the brief shows it, not as learned by asking.
    const flip = { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const;
    const [who, why, offer] = base.targets;
    const look = (extra: Partial<GeneratePlan>): GeneratePlan => ({
      ...base, level: 'supported', kind: 'contrast_pair', contrastWith: 'friday-signature', anchor: 'why-now', targets: [{ ...why, depth: orchard }, { ...who }, { ...offer }],
      lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: CONTEXT, flip: { ...flip }, ...extra,
    });
    const asking = `${SITUATION_KEYS.differs}, which the learner learns only by asking: ${CONTEXT_SAYS.leverage.ours_weak}`;
    const shows = `${SITUATION_KEYS.differs}, which the brief shows: ${CONTEXT_SAYS.leverage.ours_weak}`;
    expect(situationPrompt(look({}), content, ID).user).toContain(asking);
    expect(situationPrompt(look({ decidingIn: 'brief' }), content, ID).user).toContain(shows);
    expect(situationPrompt(look({ decidingIn: 'brief' }), content, ID).user).not.toContain(asking);
  });

  test('a situation written on the brief path after a fallback is passed back and its points are written on that path', async () => {
    const plan = lessPlan(orchard);
    const drafts: [SituationDraft, Situation][] = [];
    const s = new ScriptedProvider([situationReply(refused()), situationReply(refused()), situationReply(refused()), ...good()]);
    const first = await generateScenario(s, plan, content, ID, { onSituation: (d, sit) => drafts.push([d, sit]) });
    expect(first.ok).toBe(true);
    expect(drafts).toHaveLength(1);
    expect(drafts[0][0].deciding_in).toBe('brief');
    expect(drafts[0][1].deciding_in).toBe('brief');
    // The original plan, with the situation: the points are written and kept on the path the situation took.
    const again = await generateScenario(new ScriptedProvider(pointEntries()), plan, content, ID, { situation: drafts[0][1] });
    expect(again.ok ? [] : again.message).toEqual([]);
    expect(again.ok && again.value.scenario.deciding_in).toBe('brief');
    expect(again.ok && again.value.scenario.points[1].depth?.fact).toBeUndefined();
  });
});

describe("the fact the app names says the circumstance in this deal's terms, never the statement's own words alone", () => {
  const plan = lessPlan(orchard);
  const WHEN = content.depthProse!(ORCHARD)!.when;
  const WHY = WORDS.indexOf('why');
  const SAYS = 'the "why" fact repeats the general words of the call\'s reason; say that circumstance as it shows up in this deal, in this deal\'s terms';
  const withWhy = (text: string): SituationReply => {
    const r = clone(reply);
    r.facts.why = { ...r.facts.why, text };
    return r;
  };
  const situationOf = (r: SituationReply, p: GeneratePlan) => situationFrom(r, colleague, base.dealType, decidingFact(p)).situation;
  /** The findings that say the named fact repeats the statement's words, for a "why" fact of this text. */
  const copies = (text: string, p: GeneratePlan = plan) => situationFindings(situationOf(withWhy(text), p), p, content, ID).filter((f) => f.says === SAYS);

  test("the rule: every content word of the text is one of the statement's words, and there is at least one", () => {
    const told = "The other side's team is content with option B, already on the table.";
    // The statement's own sentence, and its words in another case, order, and with a possessive or fewer of them, are all its own words.
    expect(ownWordsOnly(told, told)).toBe(true);
    expect(ownWordsOnly(told.toUpperCase(), told)).toBe(true);
    expect(ownWordsOnly('Already on the table: the other side is content, option B.', told)).toBe(true);
    expect(ownWordsOnly("The team's content.", told)).toBe(true);
    // One content word of its own is enough to pass (a plural, or "one", is another word than the statement's).
    expect(ownWordsOnly('The other side is content with one of the options already on the table', told)).toBe(false);
    expect(ownWordsOnly(`${told} Larkspur agrees.`, told)).toBe(false);
    // A text with no content word has nothing to hold against it.
    expect(ownWordsOnly('It is so.', told)).toBe(false);
    expect(ownWordsOnly('', told)).toBe(false);
    expect(ownWordsOnly(told, '')).toBe(false);
  });

  test("a named fact that is the statement's words alone is refused and asked again, and one that says it in this situation's terms is kept", async () => {
    const own = "Larkspur has one grower's cooperative to buy its crates, Tidewell, and its contract form went out last March.";
    expect(copies(own)).toEqual([]);
    // Refused: the statement as written, in other case, in another order, and a part of it.
    for (const text of [WHEN, WHEN.toUpperCase(), `${WHEN}.`, 'Its form is fixed, and the cooperative is the only buyer for the season, the orchard.', 'The orchard cooperative is the only buyer.']) {
      const found = copies(text);
      expect(found.map((f) => f.path), text).toEqual([`facts.${WHY}.text`]);
      // The form the runner counts these by (scripts/ttt-suite/src/controller.ts, NAMED_FACT_COPY_FORM): the same pattern.
      expect(found[0].problem, text).toMatch(/^facts\.\d+\.text: the named \w+ fact is the statement's own words alone$/);
    }
    // Asked again with the line, as the model sees it; the reply in this deal's terms is then kept.
    const s = new ScriptedProvider([situationReply(withWhy(WHEN)), ...good(withWhy(own))]);
    const attempts: Attempt[] = [];
    const out = await generateScenario(s, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok ? [] : out.message).toEqual([]);
    const asks = s.calls.filter((c) => c.purpose === 'generate_scenario');
    expect(asks).toHaveLength(2);
    expect(asks[1].user).toContain(`- the why fact's text: ${SAYS}`);
    expect(out.ok && out.value.scenario.facts.find((f) => f.id === 'f-why')?.text).toBe(own);
    expect(attempts.filter((a) => a.step === 'situation').map((a) => a.problems.some((p) => p.includes("the statement's own words alone")))).toEqual([true, false]);
  });

  test("a named fact that adds a name of this situation to the statement's words is kept", () => {
    for (const text of [`${WHEN}; Larkspur has no other crate buyer.`, `${WHEN}, the grower's agent says.`, 'The orchard cooperatives are the only buyers for the season and their form is fixed']) {
      expect(copies(text), text).toEqual([]);
    }
    // Only the named fact is held to it: another fact may repeat the statement.
    const other = clone(reply);
    other.facts.what = { ...other.facts.what, text: WHEN };
    expect(situationFindings(situationOf(other, plan), plan, content, ID).filter((f) => f.says === SAYS)).toEqual([]);
  });

  test('on the brief path no fact is held to it', () => {
    // A level set to the brief, a plan that fell back to it, and a plan with a flip and no statement have no named fact held to it.
    const flipOnly = lessPlan(undefined, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } });
    expect(decidingFact(flipOnly)).toBe('when');
    for (const p of [lessPlan(orchard, 'guided'), lessPlan(orchard, 'supported', { decidingIn: 'brief' }), flipOnly]) {
      for (const text of [WHEN, WHEN.toUpperCase()]) {
        const r = withWhy(text);
        r.facts.when = { ...r.facts.when, text };
        expect(situationFindings(situationFrom(r, colleague, base.dealType, decidingFact(p)).situation, p, content, ID).filter((f) => f.says?.includes('repeats the general words'))).toEqual([]);
      }
    }
  });

  test("the writer is told the fact says the circumstance in this deal's terms", () => {
    const LINE = withKey(CONTEXT_KEYS.inThisDeal, 'why');
    expect(LINE).toBe('The "why" fact says that circumstance as it shows up in this deal, in this deal\'s own terms (its people, its product, its dates), not in the general words of the statement.');
    const { user } = situationPrompt(plan, content, ID);
    expect(user).toContain(LINE);
    // After the statement's words and the sentence about the colleague, on a line of its own.
    expect(user.indexOf(LINE)).toBeGreaterThan(user.indexOf(`"${WHEN}"`));
    expect(user).toContain(`\n${LINE}`);
    // Said once, and not on the brief path, nor where there is no statement.
    expect(user.split(LINE)).toHaveLength(2);
    for (const p of [lessPlan(orchard, 'guided'), lessPlan(orchard, 'supported', { decidingIn: 'brief' }), lessPlan(undefined, 'supported', { flip: { dimension: 'time', from: 'short', to: 'ample' } })]) {
      expect(textOf(situationPrompt(p, content, ID))).not.toContain('says that circumstance as it shows up in this deal');
    }
  });
});

describe('a scenario stored before this', () => {
  test('a scenario stored with a deciding fact of the model\'s opens and plays', async () => {
    const written = await generateScenario(new ScriptedProvider(good()), lessPlan(lantern), content, ID);
    expect(written.ok).toBe(true);
    if (!written.ok) return;
    // As an earlier build stored it: the model chose "where", which was also what its reply marked as mattering most.
    const old = clone(written.value.scenario);
    delete old.deciding_in;
    old.facts = old.facts.map((f) => ({ ...f, matters: f.id === 'f-where' ? 'most' : f.matters === 'most' ? 'yes' : f.matters }));
    // An earlier build stored no facts a point relies on (Task 20).
    old.points = old.points.map(({ relies: _none, ...p }) => ({ ...p, notices: p.notices.map(({ relies: _n, ...n }) => n) })).map((p) => (p.depth ? { ...p, depth: { ...p.depth, fact: 'f-where' } } : p));
    delete old.advise.relies;
    expect(ScenarioSchema.safeParse(old).success).toBe(true);
    const c = content.withScenarios([old]);
    expect(c.check(old)).toEqual([]);
    const lessAt = old.points.findIndex((p) => p.depth !== undefined);
    expect(lessAt).toBeGreaterThanOrEqual(0);
    const started = toAnalyse(startSession(old, 'supported', 1, 'sess'), 2);
    const opened = openPoint({ ...started, current: lessAt }, c, 3);
    expect(opened.points[lessAt].turns).toHaveLength(1);
    // The learner is unsure: the colleague gives the fact stored on the point, whatever word the model chose.
    const where = old.facts.find((f) => f.id === 'f-where')!;
    const unsure = pressUnsure(opened, c, 5).points[lessAt];
    expect(unsure.turns.filter((t) => t.role === 'colleague').map((t) => t.text)).toEqual([where.text]);
    expect(unsure.factGiven).toBe(true);
  });
});
