// The fit of the deal type and the topic to a statement that does less: one small call before the situation is written (Task 29).
// Made-up statements, habits and topics on the test content only; no model is called.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { testContent, testDepth, rawTestContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import { loadContent } from '@/content/load';
import type { Content } from '@/content/load';
import { cardIdsOf } from '@/content/compact';
import { roomOf, SLOTS, CHARS_PER_TOKEN } from '@/engine/budget';
import { topicCard } from '@/engine/fixtures/stub-cards';
import { FEEDBACK_HEAD, generateScenario, situationPrompt } from '@/engine/generate';
import type { Attempt, GenerateProgress, Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { anchorLine } from '@/engine/generate-checks';
import {
  FIT_KEYS, FIT_TOPICS_MAX, FitDealSchema, FitSchema, fitOffer, fitParts, fitPrompt, fitTopics, fitProblems, withCarriedFit,
} from '@/engine/fit';
import type { FitReport } from '@/engine/fit';
import type { GeneratePlan, Target } from '@/engine/picker';
import { statementWhen } from '@/engine/generate-checks';
import { DEAL_TYPES } from '@/engine/variety';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import type { FailReason, Provider, StructuredRequest } from '@/provider/types';
import pin from '@/engine/fixtures/situation-before-context.json';

const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = (only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[]).map((p, i) => (i !== 1 ? p : {
  ...p,
  reveal: "The 15th is tied to Ingrid's plan to announce the partnership at a trade show on the 18th, so it deserves little weight against unlimited liability here.",
}));
const ID = 'g-157';
const base = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const orchard: NonNullable<Target['depth']> = { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const ferry: NonNullable<Target['depth']> = { level: 'lightly', statement: 'zq41ferry', tags: [], call: 'model', detail: 'model', placed: false };

/** The test content with three more made-up topics: two the statement's habit (why-now) works with, one the anchor's (who-else-is-affected). */
function fitContent(): Content {
  const raw = rawTestContent();
  const { index, prose } = testDepth();
  const extra = [topicCard('t-mooring', ['Mooring', 'lines'], ['why-now']), topicCard('t-ballast', ['Ballast', 'trim'], ['why-now']), topicCard('t-keel', ['Keel', 'bolts'], ['who-else-is-affected'])];
  return loadContent({ ...raw, cards: [...(raw.cards as object[]), ...extra] }, { depth: index, depthProse: prose });
}
const content = fitContent();

function lessPlan(depth: Target['depth'] | undefined, level: GeneratePlan['level'] = 'supported', extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === 1 && depth ? { ...t, depth } : { ...t }));
  return { ...base, level, targets, context: CONTEXT, ...extra };
}
const CHOICE = { deal_type: 'data licensing deal', topic: 'Mooring lines' };
const fitEntry = (r: unknown = CHOICE): ScriptEntry => ({ purpose: 'fit', reply: r });
// The points are written in the plan's order (Task 63), the "do less" point (the plan's second) in its place.
const pointEntries = (): ScriptEntry[] => points.map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x }));
const written = (r: unknown = reply): ScriptEntry[] => [{ purpose: 'generate_scenario', reply: r }, ...pointEntries()];
function capturing(script: ScriptEntry[]): { p: Provider; s: ScriptedProvider; reqs: StructuredRequest<unknown>[] } {
  const s = new ScriptedProvider(script);
  const reqs: StructuredRequest<unknown>[] = [];
  const p: Provider = {
    id: s.id, model: s.model, listModels: () => s.listModels(), text: (r) => s.text(r),
    structured: <T,>(r: StructuredRequest<T>) => (reqs.push(r as StructuredRequest<unknown>), s.structured(r)),
  };
  return { p, s, reqs };
}
const purposes = (s: ScriptedProvider) => s.calls.map((c) => c.purpose);
const textOf = (r: { system: string; user: string }) => `${r.system}\n${r.user}`;
const run = (script: ScriptEntry[], plan = lessPlan(orchard), c: Content = content) => {
  const k = capturing(script);
  const attempts: Attempt[] = [];
  const progress: GenerateProgress[] = [];
  const fits: FitReport[] = [];
  const situations: Situation[] = [];
  const out = generateScenario(k.p, plan, c, ID, {
    clash: true, onAttempt: (a) => attempts.push(a), onProgress: (a) => progress.push(a), onFit: (f) => fits.push(f), onSituation: (_d, s) => situations.push(s),
  });
  return { ...k, out, attempts, progress, fits, situations };
};
const ok = async (out: ReturnType<typeof run>['out']) => {
  const r = await out;
  if (!r.ok) throw new Error(r.message);
  return r.value;
};

describe('the fit call before the situation', () => {
  test('a plan with a point that does less and no flip asks for the deal type and the topic before the situation, and the situation is written with what was chosen', async () => {
    const r = run([fitEntry(), ...written()]);
    const w = await ok(r.out);
    // The clash check after the situation (Task 69; unscripted here, so it fails and the situation stands), then the review pass (Task
    // 68): the "do less" point has a point shown before it.
    expect(purposes(r.s)).toEqual(['fit', 'generate_scenario', 'clash_check', 'generate_point', 'generate_point', 'generate_point', 'review_reveal']);
    // The situation prompt is the one for the plan as chosen: its deal type line, its topic block.
    const sit = textOf(r.reqs[1]);
    expect(sit).toContain('Deal type: data licensing deal');
    expect(sit).not.toContain(`Deal type: ${base.dealType}`);
    expect(sit).toContain('Topic: Mooring lines');
    expect(sit).not.toContain('Topic: Liability caps');
    expect(sit).toEqual(textOf(situationPrompt({ ...lessPlan(orchard), dealType: 'data licensing deal', topics: ['t-mooring'] }, content, ID)));
    // The learner's waiting screen is told of no step of its own: the situation step is the first.
    expect(r.progress[0]).toEqual({ step: 'situation' });
    expect(r.progress.some((p) => (p as { step: string }).step === 'fit')).toBe(false);
    expect(w.scenario.title.startsWith('Data licensing deal: ')).toBe(true);
  });

  test('the scenario records the chosen deal type and topic', async () => {
    const w = await ok(run([fitEntry(), ...written()]).out);
    expect(w.scenario.deal_type).toBe('data licensing deal');
    expect(w.scenario.topics).toEqual(['t-mooring']);
    // Further topics of the plan stay behind the chosen one; the industry is the drawn one.
    const more = await ok(run([fitEntry(), ...written()], lessPlan(orchard, 'supported', { topics: ['liability-caps', 't-keel'] })).out);
    expect(more.scenario.topics).toEqual(['t-mooring', 't-keel']);
    expect(more.scenario.industry).toBe(base.industry);
    // The same topic as a further one is not kept twice.
    const same = await ok(run([fitEntry({ ...CHOICE, topic: 'Keel bolts' }), ...written()], lessPlan(orchard, 'supported', { topics: ['liability-caps', 't-keel'] })).out);
    expect(same.scenario.topics).toEqual(['t-keel']);
  });

  test('every level that has such a point is asked, the brief path included', async () => {
    for (const level of ['guided', 'supported', 'independent'] as const) {
      const r = run([fitEntry(), ...written()], lessPlan(orchard, level));
      await ok(r.out);
      expect(purposes(r.s)[0], level).toBe('fit');
    }
  });

  test("the fit call is told the session's subject and the statement and asked for a deal type and topic that fit both", async () => {
    const plan = lessPlan(orchard);
    const r = run([fitEntry(), ...written()], plan);
    await ok(r.out);
    const fit = r.reqs[0];
    const said = textOf(fit);
    // What the session is about: the anchor's line, as the situation prompt gives it.
    const line = anchorLine(plan, content, ID)!;
    expect(fit.user).toContain(`${FIT_KEYS.about}${line}`);
    // The statement: its "when", and what is done instead.
    expect(fit.user).toContain(`${FIT_KEYS.statement}${statementWhen(plan, content)!}`);
    expect(fit.user).toContain(`${FIT_KEYS.instead}Signs the cooperative form as it stands`);
    // The one line that asks for both: the subject arises there and the statement would be true there.
    expect(fit.system).toContain(`${FIT_KEYS.both}.`);
    expect(FIT_KEYS.both).toContain('what the scenario is about arises there, and the statement would be true there');
    // The closed lists, exactly as the app has them.
    for (const t of DEAL_TYPES) expect(said).toContain(`- ${t}\n`.replace(/\n$/, ''));
    expect(said).toContain('- Liability caps');
    expect(said).toContain('- Mooring lines');
    expect(fit.purpose).toBe('fit');
    // A statement that only still does something (a "lightly" statement) says what is still done.
    const light = capturing([fitEntry(), ...written()]);
    await generateScenario(light.p, lessPlan(ferry), content, ID);
    expect(light.reqs[0].user).toContain(FIT_KEYS.does);
    expect(light.reqs[0].user).not.toContain(FIT_KEYS.instead);
  });

  test("the topics offered are the plan's own first, then the statement's habit's, then the anchor's, each once, at most six", () => {
    const plan = lessPlan(orchard);
    expect(fitTopics(plan, content).map((t) => t.name)).toEqual(['Liability caps', 'Mooring lines', 'Ballast trim', 'Keel bolts']);
    // Never repeated, and the drawn one is first even when a habit names it too.
    expect(fitTopics({ ...plan, topics: ['t-keel'] }, content).map((t) => t.id)).toEqual(['t-keel', 't-mooring', 't-ballast']);
    // At most six.
    const many = loadContent(
      { ...rawTestContent(), cards: [...(rawTestContent().cards as object[]), ...Array.from({ length: 9 }, (_, i) => topicCard(`t-x${i}`, [`Name${i}`, 'wharf'], ['why-now']))] },
      { depth: testDepth().index, depthProse: testDepth().prose },
    );
    expect(fitTopics(plan, many)).toHaveLength(FIT_TOPICS_MAX);
    expect(fitTopics(plan, many)[0].id).toBe('liability-caps');
  });
});

describe('the device checks the choice', () => {
  test("the fit call's choice is used only when both are on the app's lists", async () => {
    // A deal type off its list, and a topic off its list: each is refused, twice, and the drawn ones stand, neither of the two half used.
    for (const bad of [{ deal_type: 'a made-up deal', topic: 'Mooring lines' }, { deal_type: 'data licensing deal', topic: 'Moorings' }, { deal_type: 'x', topic: 'y' }]) {
      const r = run([fitEntry(bad), fitEntry(bad), ...written()]);
      const w = await ok(r.out);
      expect(w.scenario.deal_type, JSON.stringify(bad)).toBe(base.dealType);
      expect(w.scenario.topics, JSON.stringify(bad)).toEqual(['liability-caps']);
    }
    // White space is tidied, as a reply's text always is, and the value as the list writes it is kept.
    const r = run([fitEntry({ deal_type: '  data   licensing deal ', topic: ' Mooring\n lines' }), ...written()]);
    const w = await ok(r.out);
    expect([w.scenario.deal_type, w.scenario.topics]).toEqual(['data licensing deal', ['t-mooring']]);
    // Case and wording are not tidied: "exactly as written".
    expect(fitProblems({ deal_type: 'Data licensing deal', topic: 'mooring lines' }, fitOffer(lessPlan(orchard), content, ID)).map((f) => f.path)).toEqual(['deal_type', 'topic']);
  });

  test('a value not on its list is asked for again once, and two failed replies leave the drawn ones', async () => {
    const r = run([fitEntry({ deal_type: 'a made-up deal', topic: 'Mooring lines' }), fitEntry(), ...written()]);
    const w = await ok(r.out);
    expect(purposes(r.s).filter((p) => p === 'fit')).toHaveLength(2);
    // The told-only form: the head, then one line that names the value and the list, and the refused reply is not shown.
    const second = r.reqs[1].user;
    expect(second).toContain(`${FEEDBACK_HEAD}\n- "a made-up deal" is not one of the deal types listed; choose one from the list, written exactly as it is there`);
    expect(second).not.toContain('Mooring lines"');
    expect(w.scenario.deal_type).toBe('data licensing deal');
    expect(r.fits).toEqual([{ asked: 2, reasked: true, chose: { deal_type: 'data licensing deal', topic: 't-mooring' }, stood: false, drawn: { deal_type: base.dealType, topic: 'liability-caps' } }]);
    // A topic off its list is told with its own line; both off, both lines.
    const t = run([fitEntry({ deal_type: 'data licensing deal', topic: 'Moorings' }), fitEntry({ deal_type: 'zz', topic: 'Moorings' }), ...written()]);
    await ok(t.out);
    expect(t.reqs[1].user).toContain('- "Moorings" is not one of the topics listed; choose one from the list, written exactly as it is there');
    // Two failed replies: exactly two calls (one re-ask), the drawn ones stand, and the record says so.
    expect(purposes(t.s).filter((p) => p === 'fit')).toHaveLength(2);
    expect(t.fits).toEqual([{ asked: 2, reasked: true, chose: null, stood: true, drawn: { deal_type: base.dealType, topic: 'liability-caps' }, why: 'off_list' }]);
    expect(t.reqs[2].user).toContain('Deal type');
    expect(t.reqs[2].user).not.toContain('Deal type: data licensing deal');
  });

  test('a reply cut off or unusable leaves the drawn ones', async () => {
    const cut: { fail: FailReason } = { fail: 'truncated' };
    const t = run([fitEntry(cut), fitEntry(cut), ...written()]);
    const w = await ok(t.out);
    expect(w.scenario.deal_type).toBe(base.dealType);
    expect(t.fits[0]).toMatchObject({ chose: null, stood: true, why: 'truncated' });
    expect(t.reqs[1].afterTruncation).toBe(true);
    const garbage = { nope: 1 };
    const u = run([fitEntry(garbage), fitEntry(garbage), fitEntry(garbage), ...written()]);
    const v = await ok(u.out);
    expect(v.scenario.deal_type).toBe(base.dealType);
    expect(u.fits[0]).toMatchObject({ chose: null, stood: true, why: 'unusable' });
    // The situation step still ran on the drawn plan.
    expect(textOf(u.reqs[3])).toContain(`Deal type: ${base.dealType}`);
  });

  test('a failure the app treats as fatal is surfaced, not swallowed', async () => {
    for (const fail of ['auth', 'network', 'rate_limit', 'refused', 'provider', 'timeout'] as const) {
      const r = run([fitEntry({ fail }), ...written()]);
      const out = await r.out;
      expect(out.ok, fail).toBe(false);
      if (!out.ok) expect(out.reason, fail).toBe(fail);
      // Nothing after it is paid for.
      expect(purposes(r.s), fail).toEqual(['fit']);
      expect(r.fits, fail).toEqual([]);
    }
    const c = run([fitEntry({ fail: 'cancelled' }), ...written()]);
    const out = await c.out;
    expect(out.ok ? '' : out.reason).toBe('cancelled');
    expect(purposes(c.s)).toEqual(['fit']);
    // An exhausted script is a provider failure too.
    const none = run(written());
    const gone = await none.out;
    expect(gone.ok ? '' : gone.reason).toBe('provider');
  });
});

describe('where no fit call is made', () => {
  test('a plan with no such point makes no fit call and is what it was', async () => {
    // No context, no point that does less: the calls are the situation and one per point, and the prompt is what it always was.
    const r = run(written(), base);
    await ok(r.out);
    expect(purposes(r.s)).toEqual(['generate_scenario', 'generate_point', 'generate_point', 'generate_point']);
    expect(textOf(r.reqs[0])).toEqual(textOf(situationPrompt(base, content, ID)));
    // A context and no statement: the same.
    const ctx = run(written(), lessPlan(undefined));
    await ok(ctx.out);
    expect(purposes(ctx.s)).toEqual(['generate_scenario', 'generate_point', 'generate_point', 'generate_point']);
    expect(textOf(ctx.reqs[0])).toEqual(textOf(situationPrompt(lessPlan(undefined), content, ID)));
    expect(ctx.fits).toEqual([]);
  });

  test('a look-alike with a turned fact makes no fit call', async () => {
    // The earlier scenario this one is a look-alike of is held by the content, as the picker would have it; the plan carries its flip.
    const earlierRun = await ok(run([fitEntry(), ...written()]).out);
    const earlier = { ...earlierRun.scenario, id: 'g-earlier', context: { ...CONTEXT, leverage: 'even' as const }, company: 'Larkspur Routing' };
    const held = content.withScenarios([earlier]);
    const [who, why, offer] = base.targets;
    const flip = { dimension: 'leverage', from: 'even', to: 'ours_weak' } as const;
    const plan: GeneratePlan = {
      ...base, level: 'supported', kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', industry: earlier.industry!, dealType: earlier.deal_type!,
      targets: [{ ...why, depth: orchard }, { ...who }, { ...offer }], lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...CONTEXT }, flip: { ...flip },
    };
    const r = run([...written({ ...reply, company: 'Larkspur Routing' })], plan, held);
    await r.out;
    expect(purposes(r.s)).not.toContain('fit');
    expect(r.fits).toEqual([]);
    // The look-alike keeps the earlier scenario's deal type and topics.
    expect(textOf(r.reqs[0])).toContain(`Deal type: ${earlier.deal_type}`);
  });
});

describe('a resumed draft', () => {
  test('a resumed draft makes no second fit call and keeps what was chosen', async () => {
    const first = run([fitEntry(), ...written()]);
    await ok(first.out);
    expect(first.situations).toHaveLength(1);
    const situation = first.situations[0];
    expect(situation.fitted).toEqual({ deal_type: 'data licensing deal', topic: 't-mooring' });
    // The session screen writes the questions on the situation handed over, on the plan as it was drawn.
    const k = capturing(pointEntries());
    const out = await generateScenario(k.p, lessPlan(orchard), content, ID, { situation });
    if (!out.ok) throw new Error(out.message);
    expect(purposes(k.s)).toEqual(['generate_point', 'generate_point', 'generate_point', 'review_reveal']);
    expect(out.value.scenario.deal_type).toBe('data licensing deal');
    expect(out.value.scenario.topics).toEqual(['t-mooring']);
    expect(out.value.scenario.title).toBe(situation.title);
  });

  test('a choice that fails its check on resume is dropped and the drawn ones stand, with no second call', async () => {
    const first = run([fitEntry(), ...written()]);
    await ok(first.out);
    const situation = first.situations[0];
    for (const fitted of [{ deal_type: 'a made-up deal', topic: 'zz' }, { deal_type: 5, topic: {} }] as unknown as Situation['fitted'][]) {
      const k = capturing(pointEntries());
      const out = await generateScenario(k.p, lessPlan(orchard), content, ID, { situation: { ...situation, fitted } });
      // The title the situation holds was made for the chosen deal type: it no longer fits the plan the drawn ones stand for.
      expect(purposes(k.s).includes('fit')).toBe(false);
      expect(out.ok, JSON.stringify(out)).toBe(true);
      if (out.ok) expect(out.value.scenario.deal_type).toBe(base.dealType);
    }
    // A topic whose card the content does not hold falls back to the drawn topic; the valid deal type is kept.
    const plain = testContent();
    expect(withCarriedFit(lessPlan(orchard), { deal_type: 'data licensing deal', topic: 't-mooring' }, plain)).toMatchObject({ dealType: 'data licensing deal', topics: ['liability-caps'] });
    // Nothing is applied to a plan that was not due a fit call.
    expect(withCarriedFit(lessPlan(undefined), { deal_type: 'data licensing deal', topic: 't-mooring' }, content)).toEqual(lessPlan(undefined));
  });

  test('a finished scenario names its chosen topic, so a later load by the scenario holds its card', async () => {
    const w = await ok(run([fitEntry(), ...written()]).out);
    expect(cardIdsOf(w.scenario)).toContain('t-mooring');
    expect(cardIdsOf(w.scenario)).not.toContain('liability-caps');
  });
});

describe('content with no topics', () => {
  const none = (() => {
    const raw = rawTestContent();
    const cards = (raw.cards as { kind: string }[]).filter((c) => c.kind !== 'topic');
    return loadContent({ ...raw, cards, scenarios: (raw.scenarios as { topics?: string[] }[]).map((s) => ({ ...s, topics: [] })) }, { depth: testDepth().index, depthProse: testDepth().prose });
  })();
  const bare = lessPlan(orchard, 'supported', { topics: [] });

  test('content with no topics asks for the deal type only', async () => {
    expect(none.topics()).toEqual([]);
    const r = run([fitEntry({ deal_type: 'data licensing deal' }), ...written()], bare, none);
    const w = await ok(r.out);
    const fit = r.reqs[0];
    expect(fit.system).toContain('{ "deal_type": "<one deal type from the list, exactly as written>" }');
    expect(fit.system).not.toContain('"topic"');
    expect(fit.user).not.toContain(FIT_KEYS.topicHead);
    expect(fit.schema).toBe(FitDealSchema);
    expect(w.scenario.deal_type).toBe('data licensing deal');
    expect(w.scenario.topics).toEqual([]);
    // The reply's topic is absent, and what a model adds is not read.
    expect(z.toJSONSchema(FitDealSchema as z.ZodType)).toMatchObject({ properties: { deal_type: {} } });
    expect(FitSchema.safeParse({ deal_type: 'x' }).success).toBe(false);
  });
});

describe('the size of the fit prompt', () => {
  test('at the longest case it fits its slots with room to spare', () => {
    const plan = lessPlan(orchard);
    const offer = fitOffer(plan, content, ID);
    const long = {
      ...offer, when: 'w'.repeat(240), about: 'a'.repeat(300), call: { label: FIT_KEYS.does, text: 'd'.repeat(240) },
      topics: Array.from({ length: FIT_TOPICS_MAX }, (_, i) => ({ id: `t${i}`, name: `${i}`.repeat(80) })),
    };
    const parts = fitParts(long);
    const { system, user } = fitPrompt(long);
    const sizes = { role: parts.role!.length, card: parts.card!.length, scenario: parts.scenario!.length, system: system.length, user: user.length };
    console.info(`the fit prompt at its longest: ${JSON.stringify(sizes)} of role ${roomOf('role')}, card ${roomOf('card')}, scenario ${roomOf('scenario')}`);
    expect(sizes.role).toBeLessThan(roomOf('role'));
    expect(sizes.card).toBeLessThan(roomOf('card'));
    expect(sizes.scenario).toBeLessThan(roomOf('scenario'));
    expect(sizes.role).toBeLessThan(SLOTS.role * CHARS_PER_TOKEN / 2);
    // Half the smallest of the slots it uses is not reached.
    expect(Math.max(sizes.role / roomOf('role'), sizes.card / roomOf('card'), sizes.scenario / roomOf('scenario'))).toBeLessThan(0.5);
  });
});
