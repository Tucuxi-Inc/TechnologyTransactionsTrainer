// Depth on an issue (draft triage, Task 13; spec §6.6, §4): the own text an issue seeds, the issues offered for depth, the link from the
// row to its session and that session's outcome. Every provider is scripted.
import { catalogOf } from '@/content/catalog';
import { OWN_TEXT_MAX, ScenarioSchema } from '@/content/schema';
import { ownAt, asConfirmed, V } from '@/engine/own/own-test-kit';
import { drawLenses, ownProblems, planOwn } from '@/engine/own/plan';
import { broughtIn, chainFor, OWN_READ_MIN_WORDS, readOwn, wordCount } from '@/engine/own/read';
import { ScriptedProvider } from '@/provider/scripted';
import { testContent } from '@/test-content';
import type { DocLine } from '@/doc/types';
import { QUOTE_MAX, splitSections } from './sections';
import { anIssue, PRD_TEXT, PRODUCT_TRIAGE, QUESTION_TRIAGE, quoteOf, TRIAGE } from './triage-test-kit';
import { TriageSchema, type DealContext, type Issue, type ProductContext, type Triage } from './types';
import { DEPTH_OFFERED, DEPTH_PART_MIN, DEPTH_SEED_LABELS, depthOffered, depthOutcome, depthSeed, linkDepth } from './depth';

const content = testContent();
const catalog = catalogOf(content);

/** Every string the learner gave on this issue and in the triage's context. */
function learnerWords(t: Triage, issue: Issue): string {
  const words: string[] = [issue.title, issue.reason, issue.ask, issue.fallback, issue.cost];
  if (issue.gap) words.push(issue.gap.topic, issue.gap.question);
  const c = t.context;
  if (c && 'side' in c) words.push(c.sideNote, c.needs, c.value);
  if (c && 'does' in c) words.push(c.does, c.dataFlow, c.users, c.aim, c.sectorNote, c.regions);
  return words.join('\n');
}

/** The document's text, or the typed question and the facts it was read into. */
function sourceWords(t: Triage): string {
  if ('docText' in t.source) return t.source.docText;
  const facts = t.reading && 'facts' in t.reading ? t.reading.facts : [];
  return [t.source.question, ...facts].join('\n');
}

const lines = (texts: string[]): DocLine[] => texts.map((text) => ({ text, page: null, number: null, heading: false }));

describe('the seed', () => {
  test("a gap's seed holds the learner's topic and question and the product context, and no document text", () => {
    const gap = PRODUCT_TRIAGE.issues.find((i) => i.id === 'p2')!;
    const ctx = PRODUCT_TRIAGE.context as ProductContext;
    const seed = depthSeed(PRODUCT_TRIAGE, 'p2');
    expect(seed).toContain(gap.gap!.topic);
    expect(seed).toContain(gap.gap!.question);
    expect(seed).toContain(DEPTH_SEED_LABELS[`area.${gap.area}`]);
    expect(seed).toContain(DEPTH_SEED_LABELS[`audience.${ctx.audience}`]);
    expect(seed).toContain(DEPTH_SEED_LABELS[`sector.${ctx.sector}`]);
    expect(seed).toContain(DEPTH_SEED_LABELS[`stage.${ctx.stage}`]);
    expect(seed).toContain(ctx.aim);
    expect(seed).toContain(ctx.does);
    expect(seed).toContain(gap.reason);
    expect(seed).toContain(gap.cost);
    // No document text: not a section's text, not another issue's quote, not a line of the document.
    for (const line of PRD_TEXT.split('\n')) expect(seed).not.toContain(line);
    expect(seed).not.toContain(PRODUCT_TRIAGE.issues.find((i) => i.id === 'p1')!.quote!.text);
    expect(wordCount(seed)).toBeGreaterThanOrEqual(OWN_READ_MIN_WORDS);
  });

  test('the seed fits OWN_TEXT_MAX and holds the clause quote verbatim', () => {
    const filler = 'Neither party is liable for indirect or consequential losses of any kind under this Agreement. ';
    // A quote near QUOTE_MAX: when every other part is cut down, it is the longest left, and still kept whole.
    const quote =
      'capped at the fees paid in the twelve months before the claim, except that a breach of the data protection terms or of ' +
      'confidentiality is capped at three times those fees, and neither cap applies to fraud, to gross negligence or to the ' +
      'indemnities given in this Agreement';
    expect(quote.length).toBeGreaterThan(QUOTE_MAX - 60);
    expect(quote.length).toBeLessThanOrEqual(QUOTE_MAX);
    const long = `${filler.repeat(Math.ceil(9_000 / filler.length))}Each party's total liability is ${quote}.`;
    expect(long.length).toBeGreaterThan(9_000);
    const doc = splitSections(lines(['1. Services', 'The vendor will provide the services.', '9. Limitation of Liability', long]));
    const q = quoteOf(doc.docText, doc.sections, quote);
    const t: Triage = {
      ...TRIAGE,
      source: { name: 'long.docx', docText: doc.docText, sections: doc.sections },
      issues: [anIssue({ id: 'cap', title: 'The cap', quote: q, call: 'trade', reason: TRIAGE.issues[0].reason })],
      order: ['cap'],
    };
    const seed = depthSeed(t, 'cap');
    expect(seed.length).toBeLessThanOrEqual(OWN_TEXT_MAX);
    // The quote stands whole, though the section it ends was cut and its last words with it; the learner's words are untouched.
    expect(seed).toContain(`"${quote}"`);
    expect(seed).toContain(filler.trim());
    expect(seed).not.toContain(long);
    expect(seed).toContain('9, Limitation of Liability');
    expect(seed).toContain(t.issues[0].reason);
    expect(seed).toContain((TRIAGE.context as DealContext).needs);
    expect(wordCount(seed)).toBeGreaterThanOrEqual(OWN_READ_MIN_WORDS);

    // The worst case: nine learner fields each a little shorter than the quote, more than the seed can hold. The section's text gives
    // way first, then the learner's words; the quote, the longest part left, is still whole.
    const field = (c: string) => c.repeat(quote.length - 5);
    const worst: Triage = {
      ...t,
      kind: 'product',
      context: { ...(PRODUCT_TRIAGE.context as ProductContext), does: field('d'), dataFlow: field('w'), users: field('u'), aim: field('m') },
      issues: [anIssue({ id: 'cap', title: field('t'), quote: q, call: 'change', reason: field('r'), ask: field('a'), fallback: field('f'), cost: field('c') })],
    };
    const tight = depthSeed(worst, 'cap');
    expect(tight.length).toBeLessThanOrEqual(OWN_TEXT_MAX);
    expect(tight).toContain(`"${quote}"`);
    expect(wordCount(tight)).toBeGreaterThanOrEqual(OWN_READ_MIN_WORDS);
    const sectionLine = tight.split('\n').find((l) => l.startsWith(DEPTH_SEED_LABELS.sectionText))!;
    expect(sectionLine.length).toBeLessThanOrEqual(DEPTH_SEED_LABELS.sectionText.length + 1 + DEPTH_PART_MIN);
    expect(['d', 'w', 'u', 'm', 'r', 'a', 'f', 'c'].some((c) => !tight.includes(field(c)))).toBe(true);
  });

  test("the section's text gives way before the learner's words, even when a learner's part is the longer", () => {
    const sectionText = 'Each party will keep the other party\'s confidential information secret and use it only to perform this Agreement. '.repeat(4).trim();
    const doc = splitSections(lines(['7. Confidentiality', sectionText]));
    const q = quoteOf(doc.docText, doc.sections, 'use it only to perform this Agreement');
    const reason = 'We share customer lists under this deal, and a breach would hurt us more than it would hurt them. '.repeat(6).trim();
    const base: Triage = {
      ...TRIAGE,
      source: { name: 'nda.docx', docText: doc.docText, sections: doc.sections },
      context: { ...(TRIAGE.context as DealContext), needs: '' },
      issues: [anIssue({ id: 'c', title: 'Use of our lists', quote: q, call: 'fight', reason })],
      order: ['c'],
    };
    const room = OWN_TEXT_MAX - depthSeed(base, 'c').length;
    expect(room).toBeGreaterThan(0);
    // Context that runs the seed over by 150 characters: less than the section can give, more than nothing.
    const needs = 'w'.repeat(room - DEPTH_SEED_LABELS.needs.length - 2 + 150);
    const t: Triage = { ...base, context: { ...(base.context as DealContext), needs } };
    expect(reason.length).toBeGreaterThan(sectionText.length);
    const seed = depthSeed(t, 'c');
    expect(seed.length).toBeLessThanOrEqual(OWN_TEXT_MAX);
    expect(seed).toContain(reason);
    expect(seed).toContain(needs);
    expect(seed).not.toContain(sectionText);
    expect(seed).toContain(`"${q.text}"`);
  });

  test("a clause's seed holds its number and heading, the side, the deal context, and the learner's call and reason", () => {
    const issue = TRIAGE.issues[0];
    const ctx = TRIAGE.context as DealContext;
    const seed = depthSeed(TRIAGE, 'i1');
    const section = 'docText' in TRIAGE.source ? TRIAGE.source.sections.find((s) => s.id === issue.quote!.sectionId)! : null;
    expect(seed).toContain(`"${issue.quote!.text}"`);
    expect(seed).toContain(section!.number!);
    expect(seed).toContain(section!.heading);
    expect(seed).toContain(section!.text);
    expect(seed).toContain(DEPTH_SEED_LABELS['side.customer']);
    expect(seed).toContain(ctx.needs);
    expect(seed).toContain(ctx.value);
    expect(seed).toContain(DEPTH_SEED_LABELS['pole.stakes.high']);
    expect(seed).toContain(DEPTH_SEED_LABELS['call.trade']);
    expect(seed).toContain(issue.reason);
    expect(seed).toContain(issue.title);
    // A product issue carries its cost and its alternative.
    const p1 = PRODUCT_TRIAGE.issues.find((i) => i.id === 'p1')!;
    const product = depthSeed(PRODUCT_TRIAGE, 'p1');
    for (const s of [p1.quote!.text, p1.reason, p1.cost, p1.fallback, DEPTH_SEED_LABELS['call.change']]) expect(product).toContain(s);
  });

  test('every figure in the seed is in the document or the learner\'s words', () => {
    for (const t of [TRIAGE, PRODUCT_TRIAGE, QUESTION_TRIAGE]) {
      for (const issue of t.issues) {
        const seed = depthSeed(t, issue.id);
        expect(broughtIn(seed, `${sourceWords(t)}\n${learnerWords(t, issue)}`, V)).toBeNull();
      }
    }
    // The device's own labels carry no figure, name, date or contact: each brings in nothing against an empty text.
    for (const [key, label] of Object.entries(DEPTH_SEED_LABELS)) {
      expect([key, broughtIn(label, '', V)]).toEqual([key, null]);
      expect([key, /\d/.test(label)]).toEqual([key, false]);
    }
  });

  test('a seed is never thin: a gap with the fewest words still reaches OWN_READ_MIN_WORDS', () => {
    const t: Triage = {
      ...TRIAGE,
      context: null,
      issues: [anIssue({ id: 'g', title: 'Audit', area: 'nowhere', gap: { topic: 'Audit', question: '' } })],
      order: ['g'],
    };
    expect(wordCount(depthSeed(t, 'g'))).toBeGreaterThanOrEqual(OWN_READ_MIN_WORDS);
  });

  test('a seed for an issue the triage does not hold is refused', () => {
    expect(() => depthSeed(TRIAGE, 'nope')).toThrow();
  });
});

describe('the seeded session', () => {
  test('a seeded scenario passes ScenarioSchema and content.check', async () => {
    const seed = depthSeed(TRIAGE, 'i1');
    const text = asConfirmed(seed);
    // The own-session script's replies, adapted to this seed (e2e/scripts/own-session.json).
    const p = new ScriptedProvider([
      {
        purpose: 'read_own',
        reply: {
          thin: false,
          title: 'A cap on liability that may be too low',
          restated: 'We act for the customer on a services agreement whose cap on liability may be too low for a breach of our data. The lawyer has to decide what to ask for.',
          stated: ['The cap is set by the fees paid.', 'The customer wants a higher cap for data breaches.'],
          counsel: [
            { word: 'what', question: 'What would a breach of our data cost us?', why: 'The cost sets how far the cap falls short.' },
            { word: 'who', question: 'Who else would carry the loss above the cap?', why: 'They live with whatever is agreed.' },
          ],
          audience: 'business colleague',
          sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 1 },
          hypothetical: 'The other side will not move the cap at all.',
          cards: [
            { id: 'who-else-is-affected', why: 'Others carry the loss the cap leaves.' },
            { id: 'why-now', why: 'The timing of the deal shapes what can be asked.' },
            { id: 'offer-a-yes-if', why: 'A higher cap for data alone sits between yes and no.' },
          ],
        },
      },
      {
        purpose: 'plan_own',
        reply: {
          p1: { question: 'Who will carry the loss if a breach costs more than the cap?', label: 'Named those who carry the loss' },
          p2: { question: 'What is the timing of this deal tied to for the business?', label: 'Asked what the timing depends on' },
          p3: { question: 'What would have to be true before we accept this cap?', label: 'Offered the cap on a condition' },
        },
      },
    ]);
    const read = await readOwn(p, catalog, text, V);
    if (!read.ok) throw new Error(read.message);
    if (read.value.thin) throw new Error('The seed read as thin.');
    const targets = chainFor(read.value, catalog, TRIAGE.level, []);
    expect(targets.length).toBeGreaterThan(0);
    const r = await planOwn(p, content, { text, read: read.value, targets, lenses: drawLenses(targets.length), id: 'own-depth-1', level: TRIAGE.level }, V);
    if (!r.ok) throw new Error(r.message);
    const s = r.value;
    expect(ScenarioSchema.safeParse(s).success).toBe(true);
    expect(content.check(s)).toEqual([]);
    expect(ownProblems(s, content, V)).toEqual([]);
    // What sessionContent's writtenHere holds of a stored own scenario.
    expect(s).toMatchObject({ source: 'own', reviewed: false, own: { text: seed } });
    expect(s.sample).toBeUndefined();
    expect(s.points.every((x) => x.press === undefined)).toBe(true);
  });
});

describe('depth offered and linked', () => {
  const five: Triage = {
    ...TRIAGE,
    issues: ['a', 'b', 'c', 'd', 'e'].map((id) => anIssue({ id, title: `Issue ${id}`, gap: { topic: `Issue ${id}`, question: '' } })),
    order: ['e', 'gone', 'd', 'c', 'b', 'a'],
  };

  test("depthOffered gives the top three by the learner's order and skips ones already taken", () => {
    expect(DEPTH_OFFERED).toBe(3);
    expect(depthOffered(five)).toEqual(['e', 'd', 'c']);
    const taken = linkDepth(five, 'd', { scenarioId: 'own-1', sessionId: 's-1' }, 9_000);
    expect(depthOffered(taken)).toEqual(['e', 'c', 'b']);
    // The learner can come back for more: each taken issue makes room for the next.
    const more = linkDepth(linkDepth(taken, 'e', { scenarioId: 'own-2', sessionId: 's-2' }, 9_001), 'c', { scenarioId: 'own-3', sessionId: 's-3' }, 9_002);
    expect(depthOffered(more)).toEqual(['b', 'a']);
  });

  test('linkDepth links the one row, keeps the record valid and leaves the input alone', () => {
    const link = { scenarioId: 'own-1', sessionId: 's-1' };
    const out = linkDepth(TRIAGE, 'i2', link, 9_000);
    expect(out.issues.find((i) => i.id === 'i2')!.depth).toEqual(link);
    expect(out.issues.find((i) => i.id === 'i1')!.depth).toBeNull();
    expect(out.updatedAt).toBe(9_000);
    expect(TriageSchema.safeParse(out).success).toBe(true);
    expect(TRIAGE.issues.find((i) => i.id === 'i2')!.depth).toBeNull();
    expect(() => linkDepth(TRIAGE, 'nope', link, 9_000)).toThrow();
  });

  test('depthOutcome says gone for a deleted session', () => {
    expect(depthOutcome(undefined)).toEqual({ state: 'gone', outcomes: [] });
  });

  test("depthOutcome says unfinished until the session is done, then gives each point's outcome", () => {
    const mid = ownAt('analyse');
    expect(depthOutcome(mid)).toEqual({ state: 'unfinished', outcomes: mid.points.map((x) => x.outcome) });
    const end = { ...ownAt('reflect'), stage: 'done' as const };
    const got = depthOutcome(end);
    expect(got.state).toBe('done');
    expect(got.outcomes).toEqual(end.points.map((x) => x.outcome));
    expect(got.outcomes.every((o) => o !== null)).toBe(true);
  });
});
