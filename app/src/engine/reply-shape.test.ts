// Every structured call whose prompt shows the reply's shape sends a schema whose top-level keys come in the order the
// prompt shows them. A provider that enforces the schema's key order (Ollama's grammar does) otherwise refuses the model
// the key it means to write next, and a small model can stall there until the output room runs out. Every request is the
// one the app sends, captured from a provider; no model is called. Test content and made-up statements only.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { catalogOf } from '@/content/catalog';
import { ScenarioSchema, type PointDepth } from '@/content/schema';
import type { Context } from '@/content/context-poles';
import { submitDraft } from '@/engine/advise';
import { readAnswer, readPressReply } from '@/engine/analyse';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { inWritingOrder } from '@/engine/fixtures/writing-order';
import { generateScenario } from '@/engine/generate';
import type { SituationReply, WrittenPoint } from '@/engine/generate';
import { situationPath } from '@/engine/generate-shape';
import { ownAt, ownScenario, READ, TARGETS, TEXT, V } from '@/engine/own/own-test-kit';
import { planOwn } from '@/engine/own/plan';
import { readOwn } from '@/engine/own/read';
import type { GeneratePlan, Target } from '@/engine/picker';
import { answerOwnVariant, answerVariant } from '@/engine/reflect';
import { askOwnQuestion, startSession } from '@/engine/session';
import { modelCheck } from '@/provider/anthropic';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, Provider, StructuredRequest } from '@/provider/types';
import pin from '@/engine/fixtures/situation-before-context.json';
import { rawTestContent, testContent, testDepth } from '@/test-content';
import { loadContent } from '@/content/load';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];

/**
 * The top-level keys of the reply shape a prompt shows, in the order shown: from the first "{" after "in exactly this
 * shape:" (or "Reply with the JSON object") to the brace that closes it, every quoted string directly inside the outer
 * object and followed by ":". A nested object's or an array's keys are not top-level. Null when the prompt shows no shape.
 */
function shownKeys(prompt: string): string[] | null {
  const marker = /in exactly this shape:|Reply with the JSON object/.exec(prompt);
  if (marker === null) return null;
  const start = prompt.indexOf('{', marker.index);
  if (start < 0) return null;
  const keys: string[] = [];
  const open: string[] = [];
  for (let i = start; i < prompt.length; i++) {
    const c = prompt[i];
    if (c === '"') {
      let j = i + 1;
      while (j < prompt.length && prompt[j] !== '"') j += prompt[j] === '\\' ? 2 : 1;
      const word = prompt.slice(i + 1, j);
      let k = j + 1;
      while (prompt[k] === ' ' || prompt[k] === '\n') k++;
      if (prompt[k] === ':' && open.length === 1) keys.push(word);
      i = j;
    } else if (c === '{' || c === '[') open.push(c);
    else if (c === '}' || c === ']') {
      open.pop();
      if (open.length === 0) return keys;
    }
  }
  throw new Error('the shape the prompt shows never closes');
}

/** The top-level properties of a schema as it is sent: zod's JSON Schema, which the Ollama provider sends as `format`. */
const sentKeys = (schema: z.ZodType) => Object.keys((z.toJSONSchema(schema) as { properties?: Record<string, unknown> }).properties ?? {});

type Captured = { name: string; req: StructuredRequest<unknown> };

/** A provider that keeps each structured request, under `name`; it replays `script` when given, and otherwise fails every call. */
function capturing(name: string, out: Captured[], script?: ScriptEntry[]): Provider {
  const s = new ScriptedProvider(script ?? []);
  return {
    id: s.id, model: s.model, listModels: () => s.listModels(), text: (r) => s.text(r),
    structured: async <T,>(r: StructuredRequest<T>): Promise<CallResult<T>> => {
      out.push({ name: `${name} (${r.purpose})`, req: r as StructuredRequest<unknown> });
      return script ? s.structured(r) : { ok: false, reason: 'provider', message: 'captured, not sent' };
    },
  };
}

const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const orchard: Target['depth'] = { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const ferry: Target['depth'] = { level: 'lightly', statement: 'zq41ferry', tags: [], call: 'model', detail: 'model', placed: false };
const base = pin.plans.guided as GeneratePlan;
const lessPlan = (depth: Target['depth'], level: GeneratePlan['level']): GeneratePlan => ({
  ...base, level, context: CONTEXT, targets: base.targets.map((t, i) => (i === 1 ? { ...t, depth } : { ...t })),
});
const lessReveal = "The 15th is tied to Ingrid's plan to announce the partnership at a trade show on the 18th, so it deserves little weight here.";
// The points are in the order they are written: a plan with a point that does less (its second) writes it first (Task 60).
const script = (situation: unknown, plan: GeneratePlan = lessPlan(orchard, 'guided')): ScriptEntry[] => [
  // A plan with a point that does less is first asked for its deal type and topic (the plans below that have none never use it).
  { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } },
  { purpose: 'generate_scenario', reply: situation },
  ...inWritingOrder(plan, points.map((x, i) => (i === 1 ? { ...x, reveal: lessReveal } : x))).map((x): ScriptEntry => ({ purpose: 'generate_point', reply: x })),
];

const DEPTH: PointDepth = {
  level: 'concede', statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false,
  tags: [{ dimension: 'leverage', pole: 'ours_weak' }], instead: 'sign', insteadSays: 'Signs the form as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise the breach term at renewal',
};

/** Every structured call the app makes, each driven once through the code that sends it. */
async function everyCall(): Promise<Captured[]> {
  const out: Captured[] = [];
  // The situation, on a plan with no context, on the 'brief' path and on the 'fact' path; the points, in full and where less is the call.
  for (const [name, plan, situation] of [
    ['no context', base, reply],
    ['brief path, concede', lessPlan(orchard, 'guided'), reply],
    ['fact path, concede', lessPlan(orchard, 'supported'), reply],
    ['fact path, lightly', lessPlan(ferry, 'supported'), reply],
  ] as const) {
    await generateScenario(capturing(name, out, script(situation, plan)), plan, content, 'g-157', { clash: true });
  }
  // The fit call where the content has no topic to offer: the deal type alone, a reply of one key.
  const raw = rawTestContent();
  const bare = loadContent({ ...raw, cards: (raw.cards as { kind: string }[]).filter((c) => c.kind !== 'topic'), scenarios: (raw.scenarios as object[]).map((s) => ({ ...s, topics: [] })) }, { depth: testDepth().index, depthProse: testDepth().prose });
  await generateScenario(capturing('no topics', out, [{ purpose: 'fit', reply: { deal_type: base.dealType } }, ...script(reply).slice(1)]), { ...lessPlan(orchard, 'supported'), topics: [] }, bare, 'g-157', { clash: true });
  // The reader: a bundled point, a point where less is the call (the whole habit listed), an own point; the press.
  const s = content.scenario('friday-signature');
  const read = (name: string, sc: typeof s, i: number) => readAnswer(capturing(name, out), sc, content.habit(sc.points[i].habit), sc.points[i], 'An answer.', [], ['An answer.'], []);
  await read('reader, bundled point', s, 0);
  const w = writtenScenario('g-less');
  await read('reader, point where less is the call', ScenarioSchema.parse({ ...w, context: CONTEXT, points: [{ ...w.points[0], depth: DEPTH }, ...w.points.slice(1)] }), 0);
  await read('reader, own point', ownScenario(), 0);
  const pressed = s.points.find((p) => p.press !== undefined)!;
  await readPressReply(capturing('press reply', out), s, pressed, 'A reply.', [], ['A reply.']);
  // Frame, Advise and Reflect, on a bundled scenario and on an own one.
  await askOwnQuestion(startSession(s, 'guided', 1, 'sess'), s, 'What is the deadline for?', capturing('own question', out), 2);
  await submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, 'A draft.', capturing('draft note', out), 2);
  await submitDraft(ownAt('advise'), ownScenario(), 'A draft.', capturing('own draft note', out), 10, undefined, V);
  await answerVariant({ ...startSession(s, 'guided', 1, 'sess'), stage: 'reflect' }, s, 'A reply.', capturing('variant', out), 2);
  await answerOwnVariant(ownAt('reflect'), ownScenario(), 'A reply.', capturing('own variant', out), 10, undefined, V, []);
  // The own reading and the own plan; the provider's model check.
  await readOwn(capturing('own reading', out), catalogOf(content), TEXT, V);
  await planOwn(capturing('own plan', out), content, { text: TEXT, read: READ, targets: TARGETS, lenses: ['stakes', 'evidence', 'audience'], id: 'own-1', level: 'guided' }, V);
  await modelCheck(capturing('model check', out));
  return out;
}

/** The calls whose prompt shows no shape: their keys are described in words, so there is nothing to compare. */
const NO_SHAPE = ['own plan (plan_own)'];
/**
 * The review pass (Task 68): its prompt shows two replies of one key each, `{"keep": true}` then `{"reveal": ...}`, not one shape; held
 * below to the schema's keys in that order. Made on each plan whose "do less" point has a point before it.
 */
const TWO_REPLIES = ['brief path, concede (review_reveal)', 'fact path, concede (review_reveal)', 'fact path, lightly (review_reveal)', 'no topics (review_reveal)'];
/**
 * The clash check (Task 69): its prompt (the replay's, not to be reworded) names its fields in words, one `- <key>:` line each after
 * "Reply in JSON with three fields:"; held below to the schema's keys in that order. Made after the situation on each plan with a "do less" point.
 */
const WORD_FIELDS = ['brief path, concede (clash_check)', 'fact path, concede (clash_check)', 'fact path, lightly (clash_check)', 'no topics (clash_check)'];

describe('the reply shape a prompt shows and the schema sent', () => {
  test('every structured call sends its schema\'s top-level keys in the order its prompt shows them', async () => {
    const calls = await everyCall();
    const purposes = new Set(calls.map((c) => c.req.purpose));
    // Every structured purpose the app has is driven here.
    expect([...purposes].sort()).toEqual(['clash_check', 'draft_note', 'fit', 'generate_point', 'generate_scenario', 'match_fact', 'model_check', 'plan_own', 'read_answer', 'read_own', 'review_reveal', 'variant']);
    expect(calls.filter((c) => c.req.purpose === 'review_reveal').map((c) => c.name)).toEqual(TWO_REPLIES);
    expect(calls.filter((c) => c.req.purpose === 'clash_check').map((c) => c.name)).toEqual(WORD_FIELDS);
    // Both situation paths were sent, and a point where less is the call of both kinds.
    expect(calls.filter((c) => c.req.purpose === 'generate_scenario').map((c) => c.name)).toEqual([
      'no context (generate_scenario)', 'brief path, concede (generate_scenario)', 'fact path, concede (generate_scenario)', 'fact path, lightly (generate_scenario)',
      'no topics (generate_scenario)',
    ]);
    const lessPoints = calls.filter((c) => c.req.purpose === 'generate_point' && `${c.req.system}\n${c.req.user}`.includes('At this point an experienced counsel does '));
    expect(lessPoints.map((c) => c.name)).toEqual(['brief path, concede (generate_point)', 'fact path, concede (generate_point)', 'fact path, lightly (generate_point)', 'no topics (generate_point)']);
    // The fit call, once for each plan with such a point: with topics on offer and, where the content has none, the deal type alone.
    expect(calls.filter((c) => c.req.purpose === 'fit').map((c) => c.name)).toEqual([
      'brief path, concede (fit)', 'fact path, concede (fit)', 'fact path, lightly (fit)', 'no topics (fit)',
    ]);
    expect(situationPath(lessPlan(orchard, 'supported'))).toBe('fact');
    expect(situationPath(lessPlan(orchard, 'guided'))).toBe('brief');
    const seen = new Set<string>();
    for (const { name, req } of calls) {
      const shown = shownKeys(`${req.system}\n${req.user}`);
      if (NO_SHAPE.includes(name)) {
        expect(shown, name).toBeNull();
        continue;
      }
      if (TWO_REPLIES.includes(name)) {
        const text = `${req.system}\n${req.user}`;
        const shownTwo = [...text.matchAll(/reply \{"(\w+)":/g)].map((m) => m[1]);
        expect(shownTwo, name).toEqual(['keep', 'reveal']);
        expect(sentKeys(req.schema as z.ZodType), name).toEqual(shownTwo);
        continue;
      }
      if (WORD_FIELDS.includes(name)) {
        const after = req.system.slice(req.system.indexOf('Reply in JSON with three fields:\n'));
        const named = [...after.matchAll(/^- (\w+):/gm)].map((m) => m[1]);
        expect(named, name).toEqual(['verdict', 'clash', 'where']);
        expect(sentKeys(req.schema as z.ZodType), name).toEqual(named);
        continue;
      }
      expect(shown, `${name}: the prompt shows no shape`).not.toBeNull();
      expect(sentKeys(req.schema as z.ZodType), name).toEqual(shown);
      seen.add(name);
    }
    expect([...seen]).toEqual([
      'no context (generate_scenario)', 'no context (generate_point)', 'brief path, concede (fit)', 'brief path, concede (generate_scenario)', 'brief path, concede (generate_point)',
      'fact path, concede (fit)', 'fact path, concede (generate_scenario)', 'fact path, concede (generate_point)', 'fact path, lightly (fit)', 'fact path, lightly (generate_scenario)',
      'fact path, lightly (generate_point)', 'no topics (fit)', 'no topics (generate_scenario)', 'no topics (generate_point)',
      'reader, bundled point (read_answer)', 'reader, point where less is the call (read_answer)', 'reader, own point (read_answer)', 'press reply (read_answer)',
      'own question (match_fact)', 'draft note (draft_note)', 'own draft note (draft_note)', 'variant (variant)', 'own variant (variant)', 'own reading (read_own)',
      'model check (model_check)',
    ]);
  });

  test('the shape reader takes only the outer object\'s keys, in order', () => {
    expect(shownKeys('Reply with JSON only, in exactly this shape:\n{ "a": 1,\n  "b": { "c": 2, "d": [{ "e": 3 }] },\n  "f": "<g: h>" }')).toEqual(['a', 'b', 'f']);
    expect(shownKeys('Reply with the JSON object {"ready": true} and nothing else.')).toEqual(['ready']);
    expect(shownKeys('Reply with JSON only: one object with one key for each point.')).toBeNull();
  });
});
