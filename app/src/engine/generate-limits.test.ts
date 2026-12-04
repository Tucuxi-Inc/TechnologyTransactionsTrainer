// A reply from a provider that enforces no shape (Task 37): every writing limit of a situation is stated to the writer, and a re-ask
// after a reply refused for a text over its limit says which field, how long it was and what the limit is. Test content only.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import { CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { CONTEXT_KEYS, FEEDBACK_HEAD, FEEDBACK_LINE_MAX, FEEDBACK_MAX, generateScenario, lengthFeedback, REASK_HEAD, SHORTER_BANDS, SHORTER_MARGIN, SHOWN_LEAD, shownPoint, shownSituation, SituationSchema, situationPrompt, withKey } from '@/engine/generate';
import type { Attempt, SituationReply, WrittenPoint } from '@/engine/generate';
import { SITUATION_LIMITS, tidy, WORDS } from '@/engine/generate-shape';
import { targetOf, wordsOf } from '@/engine/shorten';
import type { GeneratePlan, Target } from '@/engine/picker';
import { submitDraft } from '@/engine/advise';
import { startSession, type SessionState } from '@/engine/session';
import { MAX_REASKS, structuredWithRetry } from '@/provider/retry';
import { tidy as providerTidy } from '@/provider/reply-text';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import pin from '@/engine/fixtures/situation-before-context.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const clone = <T,>(x: T): T => structuredClone(x);
const ID = 'g-157';
const plan = pin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
/** The line as it is told: the last sentence is given by the test, worked out by hand from the overrun, never by the code under test. */
const LINE = (field: string, length: number, limit: number, last: string) => `- ${field}: this was ${length} characters; the limit is ${limit}. ${last}`;
const BLOCK = (...lines: string[]) => [FEEDBACK_HEAD, ...lines].join('\n');
const good = (): ScriptEntry[] => [{ purpose: 'generate_scenario', reply }, ...points.map((r): ScriptEntry => ({ purpose: 'generate_point', reply: r }))];
/** The conversation slot as a re-ask that cannot show the reply fills it: the feedback block alone, under its heading. */
const asked = (first: string, block: string) => [first, '', 'RECENT CONVERSATION', block].join('\n');
/** The conversation slot as a re-ask that shows the refused reply fills it: the reply, the head that keeps the rest, the lines. */
const shown = (first: string, reply: string, ...lines: string[]) => [first, '', 'RECENT CONVERSATION', SHOWN_LEAD, reply, REASK_HEAD, ...lines].join('\n');
/** A text of `n` characters as the schema checks it (tidied), with runs of white space the tidying takes out. */
const spaced = (n: number): string => {
  const words: string[] = [];
  while (words.join(' ').length < n) words.push('zqxv');
  const exact = words.join(' ').slice(0, n).replace(/ $/, 'x');
  return exact.replace(/ /g, '   ');
};

/**
 * (Task 45) A reply refused for length alone is first mended by a shortening call. These pins are of the fresh ask that follows when the
 * shortening did not mend it, so the shortening call here fails (its own tests are in generate-shorten.test.ts), and the asks counted
 * are the writing calls' own.
 */
const NO_SHORTENING: ScriptEntry[] = [{ purpose: 'shorten', reply: { fail: 'unusable' } }, { purpose: 'shorten', reply: { fail: 'unusable' } }];
const asks = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose !== 'shorten');

const SHAPE_FROM = 'Reply with JSON only';
const roleOf = (system: string) => system.split('\n\n')[0];

describe('the situation prompt states every limit its schema holds', () => {
  type Limit = { path: string; key: string; max: number; array: boolean };
  /** Every text limit the schema holds, by walking its JSON Schema: its full place (a fact's word is `*`), the field's name, the limit, and whether the field is a list of texts. */
  function limitsOf(node: Record<string, unknown>, path: string[] = [], array = false): Limit[] {
    const out: Limit[] = [];
    if (typeof node.maxLength === 'number') out.push({ path: path.join('.'), key: path[path.length - 1] ?? '', max: node.maxLength, array });
    const props = node.properties as Record<string, Record<string, unknown>> | undefined;
    for (const [k, v] of Object.entries(props ?? {})) out.push(...limitsOf(v, path[0] === 'facts' && path.length === 1 ? ['facts', '*'] : [...path, k]));
    if (node.items) out.push(...limitsOf(node.items as Record<string, unknown>, path, true));
    return out;
  }
  const walk = (schema: z.ZodType) => limitsOf(z.toJSONSchema(schema, { io: 'input' }) as Record<string, unknown>)
    // The six facts share one shape: each of their limits once.
    .filter((l, i, all) => all.findIndex((m) => m.path === l.path) === i);
  /**
   * The limits whose own place in the shape lines does not state them. A limit is stated in the line of the field that owns it: a fact's in
   * the line that says what F is, any other in the line that opens with its top-level field. Within that line the field's name is followed by
   * its limit, so a limit another field states with the same name and number does not count.
   */
  const unstatedIn = (shape: string, found: Limit[]): string[] => {
    const lines = shape.split('\n');
    return found.filter((l) => {
      const top = l.path.split('.')[0];
      const owner = lines.find((x) => (top === 'facts' ? x.startsWith('F is {') : x.trimStart().startsWith(`"${top}":`)));
      return !(owner !== undefined && new RegExp(`"${l.key}": ${l.array ? '\\[' : ''}"<[^>]*(?:at most|never more than) ${l.max} characters`).test(owner));
    }).map((l) => l.path);
  };
  const limits = walk(SituationSchema);
  /**
   * The two names (`company`, `counterparty`) have a technical maximum, the longest a name can be and still parse (a name that stands in the
   * brief is never longer than the brief); it is not a limit on what the writer writes, so the prompt does not state it. Every other
   * text limit is a writing limit and is stated.
   */
  const NOT_WRITING_LIMITS = ['company', 'counterparty'];

  test('every text limit of the schema, but the two names, is in the prompt in the form the others have', () => {
    const { system } = situationPrompt(plan, content, ID);
    const shape = system.slice(system.indexOf(SHAPE_FROM));
    expect(unstatedIn(shape, limits).sort()).toEqual(NOT_WRITING_LIMITS);
    // The ten limits of the situation: the ask, the brief, a fact's question, text, why and who knows, the audience, a good point, the changed fact, its why.
    expect(limits.filter((l) => !NOT_WRITING_LIMITS.includes(l.key))).toHaveLength(Object.keys(SITUATION_LIMITS).length);
    expect(limits.filter((l) => !NOT_WRITING_LIMITS.includes(l.key)).map((l) => l.max).sort((a, b) => a - b)).toEqual(Object.values(SITUATION_LIMITS).sort((a, b) => a - b));
  });

  test('a limit added to the schema and not to the prompt is found: the walk sees a new text field', () => {
    const wider = z.object({ ask: z.object({ text: z.string().max(440) }), extra: z.string().max(77) });
    expect(walk(wider).map((l) => [l.path, l.max])).toEqual([['ask.text', 440], ['extra', 77]]);
  });

  test('a limit is bound to its own field: one removed from the prompt is found while another field with the same number remains', () => {
    const shape = situationPrompt(plan, content, ID).system.slice(situationPrompt(plan, content, ID).system.indexOf(SHAPE_FROM));
    // the audience and a good point and a fact's question all say 200: take it off the audience alone
    const withoutAudience = shape.replace(`"audience": "<who the learner's reply is for, at most ${SITUATION_LIMITS.audience} characters>"`, `"audience": "<who the learner's reply is for>"`);
    expect(withoutAudience).not.toBe(shape);
    expect(withoutAudience).toContain(`at most ${SITUATION_LIMITS.audience} characters`);
    expect(unstatedIn(withoutAudience, limits).sort()).toEqual([...NOT_WRITING_LIMITS, 'advise.audience'].sort());
    // and a new field of the same name and number as a stated one, in a place that states nothing of it
    const sibling = z.object({ ...SituationSchema.shape, variant: z.object({ ...SituationSchema.shape.variant.shape, text: z.string().max(300) }) });
    expect(unstatedIn(shape, walk(sibling))).toContain('variant.text');
  });

  test("the shape's own wording of the six that were not stated: each in the form of the others", () => {
    const shape = situationPrompt(plan, content, ID).system;
    const L = SITUATION_LIMITS;
    expect(shape).toContain(`"question": "<the question a counsel would ask to learn this fact, at most ${L.factQuestion} characters>"`);
    // A fact's reason is told as an aim beside its limit (Task 49), where the role has room (it has, on this plan).
    expect(shape).toContain(`"why": "<why it matters here, or why it does not, aim for about ${wordsOf(targetOf(L.factWhy))} words; never more than ${L.factWhy} characters>"`);
    expect(shape).toContain(`"who_knows": "<who would know it, at most ${L.whoKnows} characters (about ${wordsOf(L.whoKnows)} words)>"`);
    expect(shape).toContain(`"audience": "<who the learner's reply is for, at most ${L.audience} characters>"`);
    expect(shape).toContain(`"good_points": ["<what a good reply does, at most ${L.goodPoint} characters (about ${wordsOf(L.goodPoint)} words)>"`);
    expect(shape).toContain(`"changed_fact": "<one sentence stating the new fact, at most ${L.changedFact} characters>"`);
  });

  test('the five limits that overran most say their words beside the characters (Task 46), and "who knows" the sixth (Task 47); no other limit line changed', () => {
    const shape = situationPrompt(plan, content, ID).system;
    const L = SITUATION_LIMITS;
    const said = (n: number) => `at most ${n} characters (about ${wordsOf(n)} words)`;
    expect([L.brief, L.goodPoint, L.variantWhy, L.factText, L.factWhy, L.whoKnows].map(wordsOf)).toEqual([135, 30, 90, 45, 45, 15]);
    expect(shape).toContain(`"brief": "<the situation, as the learner sees it, ${said(L.brief)}>"`);
    expect(shape).toContain(`"good_points": ["<what a good reply does, ${said(L.goodPoint)}>"`);
    expect(shape).toContain(`"why": "<why, ${said(L.variantWhy)}>" } }`);
    // A fact's text and reason keep their words beside the characters but for the aim (Task 49): "aim for about 35 words; never more than 300 characters".
    expect(shape).toContain(`"text": "<the fact, aim for about ${wordsOf(targetOf(L.factText))} words; never more than ${L.factText} characters>"`);
    expect(shape).toContain(`"why": "<why it matters here, or why it does not, aim for about ${wordsOf(targetOf(L.factWhy))} words; never more than ${L.factWhy} characters>"`);
    // Every other limit line, as it was.
    expect(shape).toContain(`"ask": { "text": "<the colleague's message, at most ${L.ask} characters>" }`);
    expect(shape).toContain(`"audience": "<who the learner's reply is for, at most ${L.audience} characters>"`);
    expect(shape).toContain(`"changed_fact": "<one sentence stating the new fact, at most ${L.changedFact} characters>"`);
    expect(shape).toContain(`"question": "<the question a counsel would ask to learn this fact, at most ${L.factQuestion} characters>"`);
    expect(shape).toContain(`"who_knows": "<who would know it, ${said(L.whoKnows)}>"`);
    // Exactly four places say words in brackets, and the two aims say them in their own form.
    expect(shape.match(/\(about \d+ words\)/g)).toHaveLength(4);
    expect(shape.match(/aim for about \d+ words/g)).toHaveLength(2);
  });

  test('the situation prompt at its longest case still fits its slot', () => {
    const room = roomOf('role');
    expect(room).toBe(SLOTS.role * CHARS_PER_TOKEN);
    const sized = (p: GeneratePlan) => roleOf(situationPrompt(p, content, ID).system).length;
    const plain = sized(plan);
    // The role where a fact tells what decides the situation is the longest, by the longest of the six words it names.
    const deciding = sized({ ...plan, level: 'independent', context: CONTEXT, flip: { dimension: 'relationship', from: 'one_off', to: 'ongoing' } });
    const wordsSlack = Math.max(...WORDS.map((w) => withKey(CONTEXT_KEYS.deciding, w).length + `so "most" is "${w}"`.length)) - Math.min(...WORDS.map((w) => withKey(CONTEXT_KEYS.deciding, w).length + `so "most" is "${w}"`.length));
    // At the time of writing: a room of 2,400, the plain role 1,676 and the deciding one 1,852 (the six limits took 144 of each).
    expect(deciding).toBeGreaterThan(plain);
    expect(deciding + wordsSlack).toBeLessThanOrEqual(room);
  });

  test('the schema checks the length the code tidies to: one tidy for both', () => {
    expect(providerTidy).toBe(tidy);
  });
});

describe('a re-ask after a refusal for length names the field, the length and the limit', () => {
  const longAsk = (n: number): SituationReply => ({ ...clone(reply), ask: { text: spaced(n) } });

  test('a reply refused for a text over its limit is asked for again with the field, the length and the limit', async () => {
    const bad = longAsk(460);
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...NO_SHORTENING, ...good()]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    const [first, second] = asks(p);
    expect(first.user).not.toContain(FEEDBACK_HEAD);
    // The length is of the text as the schema checked it, tidied: not of the runs of white space the reply wrote.
    expect(bad.ask.text.length).toBeGreaterThan(460);
    // (Task 44) The reply was refused for length alone and fits the room, so it is shown back as the model wrote it, under the head
    // that says to change only what is needed, followed by the length line. This pin was the lines alone before.
    expect(second.user).toBe(shown(first.user, shownSituation(bad), LINE("the ask's text", 460, SITUATION_LIMITS.ask, 'Write it about a tenth shorter.')));
    expect(second.system).toBe(first.system);
  });

  test('a point refused for a reveal over its limit, and a label, names them as the notices and the reveal are named', async () => {
    const bad: WrittenPoint = { ...clone(points[0]), reveal: spaced(946), key: { ...points[0].key, label: spaced(95) } };
    const p = new ScriptedProvider([good()[0], { purpose: 'generate_point', reply: bad }, ...NO_SHORTENING, ...good().slice(1)]);
    const r = await generateScenario(p, plan, content, ID);
    expect(r.ok).toBe(true);
    const [, first, second] = asks(p);
    // This reply, as the model wrote it (runs of white space and all), with the heads and the lines is longer than a point's room:
    // the lines alone, as before.
    const lines = [LINE("the first notice's label", 95, 80, 'Write it about a quarter shorter.'), LINE('the reveal', 946, 900, 'Write it about a tenth shorter.')];
    expect([SHOWN_LEAD, shownPoint(bad), REASK_HEAD, ...lines].join('\n').length).toBeGreaterThan(roomOf('conversation'));
    expect(second.user).toBe(asked(first.user, BLOCK(...lines)));
    expect(second.system).toBe(first.system);
  });

  test('two fields over their limits are two lines under the head, in the reply\'s order, and the fact is named by its word', async () => {
    const bad = clone(reply);
    bad.ask = { text: spaced(445) };
    bad.facts.why = { ...bad.facts.why, question: spaced(230) };
    bad.advise = { ...bad.advise, good_points: [spaced(246), reply.advise.good_points[1]] };
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...NO_SHORTENING, ...good()]);
    expect((await generateScenario(p, plan, content, ID)).ok).toBe(true);
    const [first, second] = asks(p);
    // (Task 44) shown back with the reply, the three lines after the head that says to change only what is needed
    expect(second.user).toBe(
      shown(
        first.user, shownSituation(bad),
        LINE("the ask's text", 445, 440, 'Write it about a tenth shorter.'),
        LINE("the why fact's question", 230, 200, 'Write it about a fifth shorter.'),
        LINE("the advise's good_points, item 1", 246, 200, 'Write it about a quarter shorter.'),
      ),
    );
  });

  test('an unusable reply with no such issue is asked for again unchanged', async () => {
    // A kind that is wrong: no text is over its limit, so there is nothing to name.
    const wrong = { ...clone(reply), facts: { ...clone(reply).facts, who: { ...reply.facts.who, matters: 'yes' } } };
    const attempts: Attempt[] = [];
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: wrong }, ...good()]);
    expect((await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) })).ok).toBe(true);
    const [first, second] = p.calls;
    expect(second.user).toBe(first.user);
    expect(second.system).toBe(first.system);
    expect(attempts[1]).toMatchObject({ resent: true });
  });

  test('the feedback stays within its lines and its room', async () => {
    // Seven fields over their limits at once: at most five lines, each within its cut, the block within the conversation slot.
    const bad = clone(reply);
    bad.ask = { text: spaced(500) };
    bad.brief = spaced(1200);
    for (const w of WORDS) bad.facts[w] = { ...bad.facts[w], text: spaced(400) };
    const p = new ScriptedProvider([{ purpose: 'generate_scenario', reply: bad }, ...NO_SHORTENING, ...good()]);
    expect((await generateScenario(p, plan, content, ID)).ok).toBe(true);
    const [first, second] = asks(p);
    const block = second.user.slice(first.user.length + '\n\nRECENT CONVERSATION\n'.length);
    const lines = block.split('\n');
    expect(lines[0]).toBe(FEEDBACK_HEAD);
    expect(lines).toHaveLength(1 + FEEDBACK_MAX);
    expect(lines.slice(1)).toEqual([
      LINE("the ask's text", 500, 440, 'Write it about a fifth shorter.'), LINE('the brief', 1200, 900, 'Write it about a third shorter.'),
      LINE("the who fact's text", 400, 300, 'Write it about a third shorter.'), LINE("the what fact's text", 400, 300, 'Write it about a third shorter.'),
      LINE("the when fact's text", 400, 300, 'Write it about a third shorter.'),
    ]);
    for (const l of lines.slice(1)) expect(l.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX + 2);
    expect(block.length).toBeLessThanOrEqual(roomOf('conversation', ['point', 'answer']));
    expect(block.length).toBeLessThanOrEqual(SLOTS.conversation * CHARS_PER_TOKEN);
  });

  test('a fit call refused for a value over its limit is asked for again the same way', async () => {
    const fitPlan: GeneratePlan = {
      ...plan,
      level: 'supported',
      context: CONTEXT,
      targets: plan.targets.map((t, i) => (i === 1
        ? { ...t, depth: { level: 'concede', statement: 'zq42orchard', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false } as NonNullable<Target['depth']> }
        : { ...t })),
    };
    const p = new ScriptedProvider([{ purpose: 'fit', reply: { deal_type: spaced(260), topic: 'x' } }, ...NO_SHORTENING, { purpose: 'fit', reply: { deal_type: 'data licensing deal', topic: 'x' } }, ...good()]);
    await generateScenario(p, fitPlan, content, ID);
    const fits = p.calls.filter((c) => c.purpose === 'fit');
    expect(fits.length).toBeGreaterThanOrEqual(2);
    // (Task 44) the fit reply is shown back too: its two values, then the line
    expect(fits[1].user).toBe(shown(fits[0].user, JSON.stringify({ deal_type: spaced(260), topic: 'x' }), LINE("the reply's deal_type", 260, 200, 'Write it about a third shorter.')));
    expect(fits[1].system).toBe(fits[0].system);
  });
});

describe("a session's calls are untouched", () => {
  const s = content.scenario('friday-signature');
  const inAdvise = (over: Partial<SessionState> = {}): SessionState => ({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise', ...over });

  test("a session's note refused for a text over its limit is asked for again with the same ask, as before", async () => {
    const note = (text: string): ScriptEntry => ({ purpose: 'draft_note', reply: { note: text } });
    const p = new ScriptedProvider([note('x'.repeat(2500)), note('x'.repeat(2500)), note('x'.repeat(2500))]);
    const r = await submitDraft(inAdvise(), s, 'my draft', p, 10);
    expect(r.couldNotAssess).toBe(true);
    expect(p.calls).toHaveLength(1 + MAX_REASKS);
    for (const c of p.calls) expect(c).toEqual(p.calls[0]);
    for (const c of p.calls) expect(c.user).not.toContain('this was');
  });

  test('the retry wrapper revises an unusable reply only where the caller gives it a way to', async () => {
    const asks: string[] = [];
    const schema = z.object({ t: z.string().max(3) });
    const refuse = {
      id: 'scripted' as const, model: 'm', listModels: async () => ({ ok: true as const, value: [] }), text: async () => ({ ok: true as const, value: '' }),
      structured: async (r: { user: string }) => (asks.push(r.user), { ok: false as const, reason: 'unusable' as const, message: 'x', issues: [{ path: 't', code: 'too_big', maximum: 3, length: 9 }] }),
    };
    const req = { purpose: 'draft_note' as const, system: 's', user: 'u', schema, maxTokens: 10 };
    await structuredWithRetry(refuse as never, req);
    expect(asks).toEqual(['u', 'u', 'u']);
  });
});

describe('a re-ask for length says how much shorter the text must be', () => {
  const issue = (path: string, length: number, maximum: number) => ({ path, code: 'too_big', length, maximum });
  /** The line for one text over its limit, as the re-ask builds it. */
  const lineOf = (length: number, limit: number): string => lengthFeedback('situation', [issue('brief', length, limit)], 10_000)!.split('\n')[1];
  /** Its last sentence: what follows the limit. */
  const lastOf = (length: number, limit: number): string => lineOf(length, limit).split(`the limit is ${limit}. `)[1];

  test('the table of bands is the five fractions, smallest first, and the margin is a twentieth', () => {
    expect(SHORTER_MARGIN).toBe(0.05);
    expect(SHORTER_BANDS.map((b) => [b.phrase, b.fraction])).toEqual([['a tenth', 0.1], ['a fifth', 0.2], ['a quarter', 0.25], ['a third', 0.33], ['half', 0.5]]);
  });

  test('a text just over its limit says a tenth', () => {
    expect(lastOf(901, 900)).toBe('Write it about a tenth shorter.');
    expect(lastOf(1000, 999)).toBe('Write it about a tenth shorter.');
  });

  // Length 100, so the needed cut is (100 - limit) / 100. A band is picked while the needed cut plus 0.05 is at most its fraction.
  test.each([
    // [limit at the band's edge (needed = fraction - margin), the sentence there, limit a hair under (needed a hair more), the sentence there]
    [95, 'Write it about a tenth shorter.', 94, 'Write it about a fifth shorter.'],
    [85, 'Write it about a fifth shorter.', 84, 'Write it about a quarter shorter.'],
    [80, 'Write it about a quarter shorter.', 79, 'Write it about a third shorter.'],
    [72, 'Write it about a third shorter.', 71, 'Write it about half as long.'],
    [55, 'Write it about half as long.', 54, 'Write it less than half as long.'],
  ])('at a limit of %i of 100 the sentence is "%s", and one under it, at %i, "%s"', (edge, atEdge, under, atUnder) => {
    expect(lastOf(100, edge)).toBe(atEdge);
    expect(lastOf(100, under)).toBe(atUnder);
  });

  test('the two worked examples, exact', () => {
    expect(lineOf(1243, 900)).toBe('- the brief: this was 1243 characters; the limit is 900. Write it about a third shorter.');
    expect(lineOf(946, 900)).toBe('- the brief: this was 946 characters; the limit is 900. Write it about a tenth shorter.');
  });

  test('half and less than half, exact', () => {
    // 1 - 550/1000 = 0.45; plus 0.05 is 0.50: half.
    expect(lineOf(1000, 550)).toBe('- the brief: this was 1000 characters; the limit is 550. Write it about half as long.');
    expect(lineOf(1000, 300)).toBe('- the brief: this was 1000 characters; the limit is 300. Write it less than half as long.');
    expect(lineOf(5000, 100)).toBe('- the brief: this was 5000 characters; the limit is 100. Write it less than half as long.');
  });

  test('the part of the line before its last sentence is what it was', () => {
    const old = (field: string, length: number, limit: number) => `- ${field}: this was ${length} characters; the limit is ${limit}.`;
    for (const [length, limit] of [[901, 900], [1243, 900], [1000, 550], [1000, 300], [95, 80]]) {
      expect(lineOf(length, limit).startsWith(`${old('the brief', length, limit)} Write it `)).toBe(true);
    }
    // No sentence of the old line's wording is left.
    expect(lineOf(1243, 900)).not.toContain('Write it shorter.');
  });

  test('two fields over their limits each get their own fraction', () => {
    const block = lengthFeedback('situation', [issue('brief', 1243, 900), issue('ask.text', 450, 440)], 10_000)!;
    expect(block).toBe(BLOCK(
      '- the brief: this was 1243 characters; the limit is 900. Write it about a third shorter.',
      "- the ask's text: this was 450 characters; the limit is 440. Write it about a tenth shorter.",
    ));
  });

  test('the line stays within its limit for the longest field', () => {
    const paths = [
      'title', 'ask.text', 'brief', 'variant.changed_fact', 'variant.why', 'advise.audience', 'company', 'counterparty', 'deal_type', 'topic',
      ...WORDS.flatMap((_w, i) => [`facts.${i}.text`, `facts.${i}.question`, `facts.${i}.matters`]),
      ...[0, 1, 2, 3].flatMap((i) => [`advise.good_points.${i}`, `points.0.notices.${i}.label`, `points.0.notices.${i}.text`]),
    ];
    // The widest numbers, and every phrase of the table, the longest of them last.
    const worst = [[99999, 90000], [99999, 80000], [99999, 75000], [99999, 70000], [99999, 55000], [99999, 100]];
    let longest = 0;
    for (const p of paths) {
      for (const [length, limit] of worst) {
        const block = lengthFeedback('situation', [{ path: p, code: 'too_big', length, maximum: limit }], 10_000)!;
        const line = block.split('\n')[1];
        longest = Math.max(longest, line.length);
        expect(line.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
        expect(line.endsWith('.')).toBe(true);
      }
    }
    expect(longest).toBeLessThan(FEEDBACK_LINE_MAX);
  });
});
