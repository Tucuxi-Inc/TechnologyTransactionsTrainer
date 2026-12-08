// The mentor's hidden reading of a document (draft triage, Task 7): one call per chunk, every quote held to its own section, and the
// silences found on the device by comparing lists. Every provider here is scripted.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { readDocument } from '@/doc/read';
import type { DocLine } from '@/doc/types';
import { CHARS_PER_TOKEN, roomOf, SLOTS } from '@/engine/budget';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { words } from '@/engine/quote';
import { createOllamaProvider, OLLAMA_HEADROOM } from '@/provider/ollama';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { NoticeNeeded } from './consent';
import {
  answersCap, AREAS_PER_CHUNK_MAX, issueChunks, issuesFindings, issuesSchema, nextChunk, READ_ISSUES_EXPECTED_TOKENS, READ_ISSUES_MAX_TOKENS, readIssuesChunk,
  answerRefusals, HYPHEN_NEGATING_PREFIXES, LIMITING_PHRASES, LIMITING_WORDS, limitKinds, limitingPositions, NARROWING_WORDS, NEGATING_WORDS, PARTS_PER_TOPIC_MAX, SAYS_MAX, silences, tracedIn, type IssuesReply,
} from './issues';
import { chunkSections, inDocument, QUOTE_MAX, splitSections, type DocQuote, type DocSection } from './sections';
import { DRAFT_KINDS, DRAFT_TOPICS, PRODUCT_KINDS, PRODUCT_TOPICS, topicsFor } from './topics';
import { asCleared, DOC_SECTIONS, DOC_TEXT, PRODUCT_TRIAGE, QUESTION_TRIAGE, quoteOf, TRIAGE } from './triage-test-kit';
import { TriageSchema, type ProductContext, type Triage } from './types';

const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const SCENARIO_ROOM = SLOTS.scenario * CHARS_PER_TOKEN;
/** The hidden reading's role room: the role slot's own with the card's lent to it (the reading has no card). */
const ROLE_ROOM = roomOf('role', ['card']);
const cleared = (t: Pick<Triage, 'id'>) => asCleared({ triageId: t.id, provider: 'scripted', model: 'scripted' });
const script = (...replies: unknown[]): ScriptEntry[] => replies.map((reply) => ({ purpose: 'read_issues', reply }));
const docOf = (t: Triage) => t.source as { docText: string; sections: DocSection[] };
const line = (text: string): DocLine => ({ text, page: null, number: null, heading: false });
const fresh = (t: Triage, chunksTotal: number): Triage => ({ ...t, hidden: { areas: [], answered: {}, skipped: [], dismissed: [], chunksRead: 0, chunksTotal } });

const CAP = 'capped at the fees paid in the twelve months before the claim';
const TERMINATE = 'Either party may terminate this Agreement on ninety days written notice.';
const PAY = 'Customer will pay the fees in each order form within thirty days of invoice.';
const area = (section: string, kind: string, quote: string, why = 'This decides how much one side can lose.') => ({ section, kind, quote, why });
const reply = (over: Partial<IssuesReply>): IssuesReply => ({ areas: [], answers: [], ...over });

/** A draft of 200 numbered clauses, each with words of its own, so it reads in several chunks. */
function longDraft(): Triage {
  const lines = Array.from({ length: 200 }, (_, i) => [
    line(`${i + 1}. Clause heading ${i + 1}`),
    line(`Body of clause MARK${i + 1}X: the parties agree on the matters this clause covers, in words long enough to fill a page.`),
  ]).flat();
  const { docText, sections } = splitSections(lines);
  return fresh({ ...TRIAGE, id: 'tri-long', source: { name: 'long.docx', docText, sections } }, chunkSections(sections).length);
}

/**
 * The test kit's product triage (consumer, general sector) built on prd-silent.docx: order-status texts whose Data section names the
 * data collected and says nothing of storage, sharing or notice, and whose Experience section sends texts and never mentions
 * permission.
 */
async function prdSilent(): Promise<Triage> {
  const b = readFileSync('src/doc/fixtures/prd-silent.docx');
  const r = await readDocument({ name: 'prd-silent.docx', bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer });
  if (!r.ok) throw new Error(`prd-silent.docx did not read: ${r.why}`);
  const { docText, sections } = splitSections(r.lines);
  return fresh({ ...PRODUCT_TRIAGE, id: 'tri-prd-silent', source: { name: 'prd-silent.docx', docText, sections } }, chunkSections(sections).length);
}
const sectionNamed = (t: Triage, heading: string) => docOf(t).sections.find((s) => s.heading === heading)!;

/** A chunk's result folded into the triage, as the caller saves it. */
function landed(t: Triage, value: { areas: Triage['hidden']['areas']; answered: Triage['hidden']['answered'] }): Triage {
  const h = t.hidden;
  return { ...t, hidden: { ...h, areas: [...h.areas, ...value.areas], answered: { ...value.answered, ...h.answered }, chunksRead: h.chunksRead + 1 } };
}

describe('readIssuesChunk', () => {
  test('an area whose quote is not in its section is dropped and the others kept', async () => {
    const t = fresh(TRIAGE, 1);
    const [s1, s2, s3, s4] = DOC_SECTIONS.map((s) => s.id);
    const r = reply({
      areas: [
        area(s3, 'liability', CAP),
        area(s1, 'money', PAY), // the words are the document's, but in section 2, not section 1
        area(s4, 'term_and_exit', 'Either party may terminate this Agreement on ninety days written notice and owes no fee'), // goes on with words of its own
        area(s2, 'money', 'Customer will pay the fees', 'Globex Corp would never accept thirty days.'), // a why naming a company the chunk lacks
        area(s4, 'term_and_exit', TERMINATE, 'A long notice period holds the customer to a vendor that stops performing.'),
      ],
    });
    const f = issuesFindings(r, issueChunks(t)[0], V).map((x) => x.path);
    expect(f).toEqual(['"areas", item 2', '"areas", item 3', '"areas", item 4']);
    const p = new ScriptedProvider(script(r));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(p.calls).toHaveLength(1);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.areas).toEqual([
      { id: 'c0-1', section: s3, kind: 'liability', quote: CAP, why: r.areas[0].why },
      { id: 'c0-5', section: s4, kind: 'term_and_exit', quote: TERMINATE, why: r.areas[4].why },
    ]);
  }); // fails if the own-section check is removed (item 2 kept), if findQuote's partial run is accepted (item 3 kept), or broughtIn is not asked of why (item 4 kept)

  test('a reply whose every area is refused is asked again with the reason', async () => {
    const t = fresh(TRIAGE, 1);
    const bad = reply({ areas: [area('s1', 'scope', PAY), area('s4', 'liability', 'The cap is far too low for a data breach')] });
    const good = reply({ areas: [area('s3', 'liability', CAP)] });
    const p = new ScriptedProvider(script(bad, good));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(out.ok && out.value.areas.map((a) => a.quote)).toEqual([CAP]);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1].user).toContain('"areas", item 1');
    expect(p.calls[1].user).toContain('"areas", item 2');
    expect(p.calls[1].user).toContain('not in its section');
    expect(p.calls[0].user).not.toContain('not in its section');

    // Still every area refused after the last ask: the chunk cannot be read, and nothing is kept.
    const q = new ScriptedProvider(script(bad, bad, bad));
    const r = await readIssuesChunk(q, cleared(t), t, 0, V);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBe('unusable');
    expect(q.calls).toHaveLength(3);

    // One good area among bad ones is no reason to ask again.
    const mixed = new ScriptedProvider(script(reply({ areas: [...bad.areas, ...good.areas] })));
    expect((await readIssuesChunk(mixed, cleared(t), t, 0, V)).ok).toBe(true);
    expect(mixed.calls).toHaveLength(1);
  }); // fails if a reply with every area refused is kept, or a reply with one good area is asked again

  test("readIssuesChunk sends only that chunk's sections (no other section's text in the prompt)", async () => {
    const t = longDraft();
    const chunks = issueChunks(t);
    expect(chunks.length).toBeGreaterThan(2);
    const p = new ScriptedProvider(script(reply({})));
    const out = await readIssuesChunk(p, cleared(t), t, 1, V);
    expect(out.ok).toBe(true);
    const user = p.calls[0].user;
    for (const s of chunks[1]) expect(user).toContain(s.text);
    for (const s of [...chunks[0], ...chunks[2]]) expect(user).not.toContain(s.text);
    expect(user).not.toContain(chunks[0][0].text.match(/MARK\d+X/)![0]);
    expect(p.calls[0].purpose).toBe('read_issues');
    // Every chunk's prompt stays within its slots.
    for (let i = 0; i < chunks.length; i++) {
      const q = new ScriptedProvider(script({ fail: 'provider' }));
      await readIssuesChunk(q, cleared(t), t, i, V);
      expect(q.calls).toHaveLength(1);
      expect(q.calls[0].user.replace(/^SCENARIO\n/, '').length).toBeLessThanOrEqual(SCENARIO_ROOM);
    }
    // No chunk past the last.
    const r = new ScriptedProvider(script(reply({})));
    expect((await readIssuesChunk(r, cleared(t), t, chunks.length, V)).ok).toBe(false);
    expect(r.calls).toHaveLength(0);
  }); // fails if the whole document is sent, or a chunk is sent that is not the one asked for

  test('the prompt asks about every topic of the lens, whatever the context, within the role slot', async () => {
    const t = await prdSilent();
    const business = { ...t, context: { ...(t.context as ProductContext), audience: 'business' as const, sector: 'general' as const } };
    const p = new ScriptedProvider(script(reply({})));
    await readIssuesChunk(p, cleared(business), business, 0, V);
    const system = p.calls[0].system;
    expect(system.length).toBeLessThanOrEqual(ROLE_ROOM);
    for (const x of PRODUCT_TOPICS) expect(system).toContain(`- ${x.id}:`);
    for (const k of PRODUCT_KINDS) expect(system).toContain(k);

    const q = new ScriptedProvider(script(reply({})));
    await readIssuesChunk(q, cleared(TRIAGE), fresh(TRIAGE, 1), 0, V);
    expect(q.calls[0].system.length).toBeLessThanOrEqual(ROLE_ROOM);
    for (const x of DRAFT_TOPICS) expect(q.calls[0].system).toContain(`- ${x.id}:`);
    expect(q.calls[0].system).not.toContain('- data_collected:');
  }); // fails if the prompt carries only the topics the context selects, so a later change of context would need a new reading

  test('the reply is held to its caps, its kinds and its topics; nothing is sent without the notice', async () => {
    const ids = DOC_SECTIONS.map((s) => s.id);
    const schema = issuesSchema(ids, DRAFT_KINDS, DRAFT_TOPICS.map((x) => x.id));
    expect(schema.safeParse(reply({ areas: [area('s3', 'liability', CAP)] })).success).toBe(true);
    expect(schema.safeParse(reply({ areas: [area('s3', 'privacy', CAP)] })).success).toBe(false);
    expect(schema.safeParse(reply({ areas: [area('s9', 'liability', CAP)] })).success).toBe(false);
    expect(schema.safeParse(reply({ areas: [area('s3', 'liability', 'x'.repeat(301))] })).success).toBe(false);
    expect(schema.safeParse(reply({ areas: [area('s3', 'liability', CAP, 'x'.repeat(301))] })).success).toBe(false);
    expect(schema.safeParse(reply({ areas: Array(AREAS_PER_CHUNK_MAX + 1).fill(area('s3', 'liability', CAP)) })).success).toBe(false);
    expect(schema.safeParse(reply({ answers: [{ topic: 'data_collected', section: 's1', quote: PAY, says: PAY }] })).success).toBe(false);
    const pay = { topic: 'money', section: 's2', quote: PAY, says: PAY };
    expect(schema.safeParse(reply({ answers: Array(answersCap(DRAFT_TOPICS.length) + 1).fill(pay) })).success).toBe(false);
    expect(schema.safeParse(reply({ answers: Array(answersCap(DRAFT_TOPICS.length)).fill(pay) })).success).toBe(true);
    // The answer cap is every topic at its most parts; the reply's token budget is its full length at that cap, for the larger lens.
    expect([AREAS_PER_CHUNK_MAX, PARTS_PER_TOPIC_MAX, answersCap(PRODUCT_TOPICS.length), answersCap(DRAFT_TOPICS.length)]).toEqual([6, 3, 72, 33]);
    expect(READ_ISSUES_MAX_TOKENS).toBe(Math.ceil((6 * (300 + 300 + 80) + 72 * (300 + 300 + 80)) / CHARS_PER_TOKEN));
    expect(READ_ISSUES_MAX_TOKENS).toBe(17680);

    const p = new ScriptedProvider(script(reply({})));
    const other = asCleared({ triageId: TRIAGE.id, provider: 'scripted', model: 'another-model' });
    await expect(readIssuesChunk(p, other, fresh(TRIAGE, 1), 0, V)).rejects.toThrow(NoticeNeeded);
    expect(p.calls).toHaveLength(0);
  }); // fails if the kinds or topics are free text, a cap is lifted, or the clearance is not checked first
});

describe('answers', () => {
  test('an answer whose quote is not in its section is dropped, and a topic keeps its first answer', async () => {
    const t = await prdSilent();
    const doc = docOf(t);
    const data = sectionNamed(t, 'Data');
    const experience = sectionNamed(t, 'Experience');
    const COLLECTS = "The feature collects the shopper's phone number, order number, delivery address and delivery times.";
    const r = reply({
      answers: [
        { topic: 'data_collected', section: data.id, quote: COLLECTS, says: "the shopper's phone number" },
        { topic: 'data_collected', section: data.id, quote: 'order number, delivery address and delivery times', says: 'order number' }, // a second answer for the topic
        { topic: 'data_used', section: data.id, quote: "the app sends a text to the phone number on the shopper's account", says: 'sends a text' }, // in Experience, not Data
        { topic: 'data_stored', section: data.id, quote: "The feature collects the shopper's phone number and keeps it for a year", says: 'keeps it for a year' }, // goes on with words of its own
        { topic: 'messaging_consent', section: experience.id, quote: "the app sends a text to the phone number on the shopper's account", says: 'sends a text' },
      ],
    });
    expect(issuesFindings(r, issueChunks(t)[0], V).map((x) => x.path)).toEqual(['"answers", item 3', '"answers", item 4']);
    const p = new ScriptedProvider(script(r));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(p.calls).toHaveLength(1); // a refused answer is dropped on its own, and asks nothing again
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(Object.keys(out.value.answered)).toEqual(['data_collected', 'messaging_consent']);
    const q = out.value.answered.data_collected;
    expect(q).toEqual(quoteOf(doc.docText, doc.sections, COLLECTS.replace(/\.$/, ''))); // the quote's words, from its first word to its last
    expect(typeof q !== 'string' && inDocument(doc.docText, doc.sections, q)).toBe(true);

    // A topic answered by an earlier chunk keeps that answer: this chunk's is not returned.
    const earlier = { ...t, hidden: { ...t.hidden, answered: { messaging_consent: quoteOf(doc.docText, doc.sections, 'Each text links back to the order page') } } };
    const p2 = new ScriptedProvider(script(r));
    const out2 = await readIssuesChunk(p2, cleared(earlier), earlier, 0, V);
    expect(out2.ok && Object.keys(out2.value.answered)).toEqual(['data_collected']);
  }); // fails if an answer's quote is not held to its own section, or a later answer replaces the first

  test("a question is read as one chunk, the question itself, and an answer is the question's own words", async () => {
    const t = { ...QUESTION_TRIAGE, hidden: { ...QUESTION_TRIAGE.hidden, answered: {}, chunksRead: 0, chunksTotal: 1 } };
    const question = (t.source as { question: string }).question;
    expect(issueChunks(t)).toHaveLength(1);
    expect(nextChunk(t)).toBe(0);
    const r = reply({
      areas: [area('question', 'consumer', 'text shoppers a coupon when they walk past a store', 'Texts to people walking past need their permission first.')],
      answers: [
        { topic: 'messaging_consent', section: 'question', quote: 'text shoppers a coupon', says: 'text shoppers a coupon' },
        { topic: 'data_collected', section: 'question', quote: 'collect each shopper location', says: 'each shopper location' },
      ],
    });
    const p = new ScriptedProvider(script(r));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(p.calls[0].user).toContain(question);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.answered).toEqual({ messaging_consent: 'text shoppers a coupon' });
    expect(out.value.areas.map((a) => [a.id, a.section])).toEqual([['c0-1', 'question']]); // a question's areas keep its one section's id
  }); // fails if a question's answer is not held to the question's words
});

describe('nextChunk and silences', () => {
  test('nextChunk resumes at the first unread chunk', () => {
    const t = longDraft();
    const total = issueChunks(t).length;
    expect(nextChunk(t)).toBe(0);
    expect(nextChunk({ ...t, hidden: { ...t.hidden, chunksRead: 2 } })).toBe(2);
    // A chunk skipped after its re-asks is past: the reading goes on after it and never back to it.
    expect(nextChunk({ ...t, hidden: { ...t.hidden, chunksRead: 2, skipped: [1] } })).toBe(2);
    expect(nextChunk({ ...t, hidden: { ...t.hidden, chunksRead: total } })).toBeNull();
  }); // fails if a resumed triage starts again from the first chunk, or reads past the last

  test('silences are the counsel\'s questions no read passage answered, and none before the reading is complete', async () => {
    const t = await prdSilent();
    expect(t.hidden.chunksTotal).toBe(1);
    expect(silences(t)).toEqual([]); // nothing read yet
    const data = sectionNamed(t, 'Data');
    const overview = sectionNamed(t, 'Overview');
    const p = new ScriptedProvider(script(reply({
      answers: [
        { topic: 'data_collected', section: data.id, quote: "The feature collects the shopper's phone number, order number, delivery address and delivery times.", says: "the shopper's phone number, order number, delivery address and delivery times" },
        { topic: 'data_used', section: overview.id, quote: 'sends shoppers a text message when an online order ships', says: 'sends shoppers a text message' },
      ],
    })));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    const read = landed(t, out.value);
    const ids = silences(read).map((x) => x.id);
    for (const id of ['messaging_consent', 'data_stored', 'data_shared', 'notice_permission']) expect(ids).toContain(id);
    expect(ids).not.toContain('data_collected');
    expect(ids).not.toContain('data_used');
    // In the list's order, and only the topics this context makes matter.
    expect(silences(read)).toEqual(topicsFor(read).filter((x) => !['data_collected', 'data_used'].includes(x.id)));
    // A partial reading claims nothing.
    expect(silences({ ...read, hidden: { ...read.hidden, chunksTotal: 2 } })).toEqual([]);
  }); // fails if the complete-reading guard is removed (silences claimed from a partial reading), or an answered topic is a silence

  test('a skipped chunk means no silences are claimed', () => {
    const done = { ...PRODUCT_TRIAGE, hidden: { ...PRODUCT_TRIAGE.hidden, chunksRead: 3, chunksTotal: 3 } };
    expect(silences(done).length).toBeGreaterThan(0);
    expect(silences({ ...done, hidden: { ...done.hidden, skipped: [1] } })).toEqual([]);
  }); // fails if a reading with a skipped chunk is taken as complete

  test("a draft triage's silences come from DRAFT_TOPICS", () => {
    const t = { ...TRIAGE, hidden: { ...TRIAGE.hidden, answered: { term_and_exit: quoteOf(DOC_TEXT, DOC_SECTIONS, TERMINATE), liability: quoteOf(DOC_TEXT, DOC_SECTIONS, CAP) } } };
    expect(silences(t)).toEqual(DRAFT_TOPICS.filter((x) => x.id !== 'term_and_exit' && x.id !== 'liability'));
    expect(silences(t).map((x) => x.id)).not.toContain('other');
    expect(silences(t).every((x) => (DRAFT_KINDS as readonly string[]).includes(x.area))).toBe(true);
  }); // fails if a draft is given the counsel's product questions

  test('topicsFor follows the context: a consumer product gets children and not customer_demands, a health product gets sector_health, a business product neither of the first two', () => {
    const ctx = (over: Partial<ProductContext>): Triage => ({ ...PRODUCT_TRIAGE, context: { ...(PRODUCT_TRIAGE.context as ProductContext), ...over } });
    const ids = (t: Triage) => topicsFor(t).map((x) => x.id);
    const consumer = ids(ctx({ audience: 'consumer', sector: 'general' }));
    expect(consumer).toContain('children');
    expect(consumer).not.toContain('customer_demands');
    expect(consumer).not.toContain('sector_health');
    const health = ids(ctx({ audience: 'business', sector: 'health' }));
    expect(health).toContain('sector_health');
    expect(health).not.toContain('sector_finance');
    const business = ids(ctx({ audience: 'business', sector: 'general' }));
    expect(business).not.toContain('children');
    expect(business).not.toContain('sector_health');
    expect(business).toContain('customer_demands');
    const both = ids(ctx({ audience: 'both', sector: null }));
    expect(both).toContain('children');
    expect(both).toContain('customer_demands');
    // No context yet: only the questions for every product.
    expect(topicsFor({ ...PRODUCT_TRIAGE, context: null })).toEqual(PRODUCT_TOPICS.filter((x) => x.applies === 'all'));
    expect(topicsFor(QUESTION_TRIAGE).map((x) => x.id)).toContain('messaging_consent');
    expect(topicsFor(TRIAGE)).toEqual(DRAFT_TOPICS);
    // One sector question per named sector, none for general or other.
    expect(PRODUCT_TOPICS.filter((x) => x.id.startsWith('sector_')).map((x) => x.id)).toEqual(
      ['sector_health', 'sector_finance', 'sector_employment', 'sector_education', 'sector_insurance', 'sector_government'],
    );
  }); // fails if a topic applies outside its setting, or 'both' does not take both audiences

  test('changing the audience changes the silences with no new call', () => {
    const done = { ...PRODUCT_TRIAGE, hidden: { ...PRODUCT_TRIAGE.hidden, answered: {}, chunksRead: 1, chunksTotal: 1 } };
    const consumer = silences(done).map((x) => x.id);
    const business = silences({ ...done, context: { ...(done.context as ProductContext), audience: 'business' } }).map((x) => x.id);
    expect(consumer).toContain('children');
    expect(consumer).not.toContain('customer_demands');
    expect(business).toContain('customer_demands');
    expect(business).not.toContain('children');
  }); // fails if silences are fixed when the reading lands rather than computed from the context at use
});

// ---- What "answers" means (the silences fix): a passage answers a question only when it states the answer in full ----

/** A small product plan of two numbered sections: one passage that raises a question in the question's own words, others that answer. */
function plan(): Triage {
  const lines = [
    line('1. Data'),
    line('The team has not decided what data it will collect. Order history is kept for two years on servers in Ohio.'),
    line('2. Messages'),
    line('The app texts shoppers at each step of the delivery. Shoppers opt in to these texts on the checkout page.'),
  ];
  const { docText, sections } = splitSections(lines);
  return fresh({ ...PRODUCT_TRIAGE, id: 'tri-plan', source: { name: 'plan.docx', docText, sections } }, chunkSections(sections).length);
}
const answer = (topic: string, section: string, quote: string, says: string) => ({ topic, section, quote, says });
/** Every object key at any depth of a value. */
const keysOf = (v: unknown): string[] =>
  typeof v !== 'object' || v === null ? [] : Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]);

describe('what "answers" means', () => {
  test('an answer may take several passages of one chunk: kept when every part passes, and a refused part leaves the topic open', async () => {
    const { docText, sections } = splitSections([
      line('1. Storage'), line('Order history is kept on servers in Ohio.'),
      line('2. Retention'), line('Order history is deleted after two years.'),
    ]);
    const t = fresh({ ...PRODUCT_TRIAGE, id: 'tri-parts', source: { name: 'parts.docx', docText, sections } }, chunkSections(sections).length);
    expect(issueChunks(t)).toHaveLength(1);
    const [s1, s2] = sections.map((s) => s.id);
    const where = answer('data_stored', s1, 'Order history is kept on servers in Ohio', 'on servers in Ohio');
    const howLong = answer('data_stored', s2, 'Order history is deleted after two years', 'deleted after two years');

    // Both parts pass: the topic is answered, held as its first part's quote, and is no silence.
    const p = new ScriptedProvider(script(reply({ answers: [where, howLong] })));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.answered).toEqual({ data_stored: quoteOf(docText, sections, 'Order history is kept on servers in Ohio') });
    expect(silences(landed(t, out.value)).map((x) => x.id)).not.toContain('data_stored');

    // A refused part leaves the topic open, and the good part is not kept alone: one whose "says" is not words of its quote, and one
    // whose quote is not in its section. A part missing outright (one passage given where the answer needs two) is not tested here: the
    // device cannot see it without per-topic logic, so it rests on the model following the definition (the prompt test above).
    for (const refusedPart of [[where, { ...howLong, says: 'kept for two years' }], [{ ...where, quote: 'Order history is kept in a vault' }, howLong]]) {
      const q = new ScriptedProvider(script(reply({ answers: refusedPart })));
      const r = await readIssuesChunk(q, cleared(t), t, 0, V);
      expect(r.ok).toBe(true);
      if (!r.ok) return;
      expect(r.value.answered).toEqual({});
      expect(silences(landed(t, r.value)).map((x) => x.id)).toContain('data_stored');
      expect(keysOf(r.value)).not.toContain('says');
    }
  }); // fails if a topic is kept when one of its parts is refused, or its parts are not taken together (only the first item read)

  test('parts in two different chunks do not combine: each chunk can check only its own passage, so the topic stays open', async () => {
    const lines = Array.from({ length: 200 }, (_, i) => [
      line(`${i + 1}. Clause heading ${i + 1}`),
      line(i === 0 ? 'Order history is kept on servers in Ohio.' : i === 199 ? 'Order history is deleted after two years.'
        : `Body of clause MARK${i + 1}X: the parties agree on the matters this clause covers, in words long enough to fill a page.`),
    ]).flat();
    const { docText, sections } = splitSections(lines);
    let t = fresh({ ...PRODUCT_TRIAGE, id: 'tri-far-parts', source: { name: 'far.docx', docText, sections } }, chunkSections(sections).length);
    const chunks = issueChunks(t);
    expect(chunks.length).toBeGreaterThan(1);
    const first = chunks[0][0].id;
    const last = chunks.at(-1)!.at(-1)!.id;
    const WHERE = 'Order history is kept on servers in Ohio';
    const HOW_LONG = 'Order history is deleted after two years';
    // Each chunk's reply gives both parts, naming one of its own sections for the part it cannot see.
    const replies = chunks.map((_, i) =>
      i === 0 ? reply({ answers: [answer('data_stored', first, WHERE, 'on servers in Ohio'), answer('data_stored', first, HOW_LONG, 'deleted after two years')] })
        : i === chunks.length - 1 ? reply({ answers: [answer('data_stored', last, WHERE, 'on servers in Ohio'), answer('data_stored', last, HOW_LONG, 'deleted after two years')] })
          : reply({}));
    for (let i = 0; i < chunks.length; i++) {
      const out = await readIssuesChunk(new ScriptedProvider(script(replies[i])), cleared(t), t, i, V);
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(out.value.answered).toEqual({});
      t = landed(t, out.value);
    }
    expect(t.hidden.chunksRead).toBe(chunks.length);
    expect(silences(t).map((x) => x.id)).toContain('data_stored');
  }); // fails if a part is checked against another chunk's text, or the passing part of each chunk is kept and the two combined

  test('a reply of more than eight answer items parses and is graded: parts and topics alike', async () => {
    const t = plan();
    const [s1, s2] = docOf(t).sections.map((s) => s.id);
    const r = reply({
      answers: [
        answer('messaging_consent', s2, 'Shoppers opt in to these texts on the checkout page', 'opt in to these texts'),
        answer('messaging_consent', s2, 'The app texts shoppers at each step of the delivery', 'at each step of the delivery'),
        answer('data_stored', s1, 'Order history is kept for two years on servers in Ohio', 'two years on servers in Ohio'),
        ...['data_used', 'data_shared', 'vendors', 'claims', 'children', 'running_cost', 'user_content'].map((topic) =>
          answer(topic, s1, 'Order history is kept for two years on servers in Ohio', ' ')),
      ],
    });
    expect(r.answers.length).toBe(10);
    const p = new ScriptedProvider(script(r));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(p.calls).toHaveLength(1); // parsed on the first ask: the count refuses nothing
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(Object.keys(out.value.answered).sort()).toEqual(['data_stored', 'messaging_consent']);
    const ids = silences(landed(t, out.value)).map((x) => x.id);
    expect(ids).toContain('data_used');
    expect(ids).not.toContain('messaging_consent');
    expect(p.calls[0].system).toContain(`at most ${PARTS_PER_TOPIC_MAX} per topic`);
    expect(p.calls[0].system).toContain('as few passages as state it in full');
  }); // fails if the schema's answer cap is below what the prompt allows (the reply refused whole), or the prompt drops the part limit

  test('an echo is the question\'s own words in its own order; a statement that reorders them is an answer', () => {
    const { docText, sections } = splitSections([
      line('1. Audience'),
      line('Children can use it with a parent account. We have not decided where the data is stored or for how long.'),
    ]);
    const t = fresh({ ...PRODUCT_TRIAGE, id: 'tri-echo', source: { name: 'echo.docx', docText, sections } }, chunkSections(sections).length);
    const s1 = sections[0].id;
    const r = reply({
      answers: [
        answer('children', s1, 'Children can use it with a parent account', 'Children can use it'), // "Can children use it?" reordered: kept
        answer('data_stored', s1, 'We have not decided where the data is stored or for how long', 'where the data'), // in the question's order, with a gap
        answer('data_collected', s1, 'Children can use it with a parent account', 'it'), // one word of the question
      ],
    });
    expect(issuesFindings(r, issueChunks(t)[0], V).map((x) => x.problem)).toEqual([
      '"answers", item 2: "says" only repeats the question',
      '"answers", item 3: "says" only repeats the question',
    ]);
    expect(answerRefusals(r.answers[0], sections[0])).toEqual([]);
    expect(answerRefusals(r.answers[1], sections[0])).toEqual(['echo']);
  }); // fails if the echo test ignores the question's order (item 1 refused) or needs the words together (item 2 kept)

  test('answerRefusals names each reason an answer is refused, the quote\'s first', () => {
    const t = plan();
    const [s1] = docOf(t).sections;
    const quote = 'Order history is kept for two years on servers in Ohio';
    expect(answerRefusals(answer('data_stored', s1.id, quote, 'two years on servers in Ohio'), s1)).toEqual([]);
    expect(answerRefusals(answer('data_stored', s1.id, 'kept forever on a tape', ' '), s1)).toEqual(['quote not found', 'says empty']);
    expect(answerRefusals(answer('data_stored', s1.id, quote, 'for how long'), s1)).toEqual(['echo']);
    expect(answerRefusals(answer('data_stored', s1.id, quote, 'three years'), s1)).toEqual(['not traced']);
    expect(answerRefusals(answer('data_stored', 'nowhere', quote, 'two years'), undefined)).toEqual(['quote not found']);
  }); // fails if a reason is misnamed or the quote is not checked beside "says"

  test('the prompt says a topic is answered only when the passages quoted, together, state the answer in full, in the same words for every lens and topic, and asks each product topic as a question', async () => {
    const t = await prdSilent();
    const p = new ScriptedProvider(script(reply({})));
    await readIssuesChunk(p, cleared(t), t, 0, V);
    const q = new ScriptedProvider(script(reply({})));
    await readIssuesChunk(q, cleared(TRIAGE), fresh(TRIAGE, 1), 0, V);
    const product = p.calls[0].system;
    const draft = q.calls[0].system;
    for (const s of [
      'Answer a topic only when the passages quoted, taken together, state the answer in full; anything implied, inferred or partial leaves the question open: leave that topic out.',
      'When unsure, leave the topic out.',
      'one item per passage the answer takes',
      '"says"',
    ]) {
      expect(product).toContain(s);
      expect(draft).toContain(s);
    }
    // The rule is one text, before the lens's own areas and topics: the same for a product and a draft, and naming no topic.
    const head = (s: string) => s.slice(0, s.indexOf('\nAreas: '));
    expect(head(product)).toBe(head(draft));
    for (const x of [...PRODUCT_TOPICS, ...DRAFT_TOPICS]) expect(head(product)).not.toMatch(new RegExp(`\\b${x.id}\\b`));
    // Every product topic is put to the model as the counsel's question.
    for (const x of PRODUCT_TOPICS) expect(product).toMatch(new RegExp(`^- ${x.id}: [A-Z][^\\n]*\\?$`, 'm'));
    expect(product.length).toBeLessThanOrEqual(ROLE_ROOM);
  }); // fails if the definition is dropped or worded for one lens or topic, or a product gloss is not a question

  test('an answer is kept only when its "says" states something, is more than the question, and is words of its own quote; a refused answer leaves its topic silent', async () => {
    const t = plan();
    const [s1, s2] = docOf(t).sections.map((s) => s.id);
    const r = reply({
      answers: [
        answer('messaging_consent', s2, 'Shoppers opt in to these texts on the checkout page', 'opt in to these texts on the checkout page'),
        answer('data_stored', s1, 'Order history is kept for two years on servers in Ohio', '  '),
        answer('data_collected', s1, 'The team has not decided what data it will collect', 'what data it'), // the question's own words
        answer('data_shared', s1, 'Order history is kept for two years on servers in Ohio', 'has not decided what data'), // in its own section, not in its quote
        answer('notice_permission', s2, 'Shoppers opt in to these texts on the checkout page', 'users read a privacy notice'), // nowhere in the document
      ],
    });
    const f = issuesFindings(r, issueChunks(t)[0], V);
    expect(f.map((x) => x.problem)).toEqual([
      '"answers", item 2: "says" states nothing',
      '"answers", item 3: "says" only repeats the question',
      '"answers", item 4: "says" is not words of its quote',
      '"answers", item 5: "says" is not words of its quote',
    ]);
    for (const x of f) expect(x.says ?? '').not.toMatch(/decided|privacy notice|what data it|checkout/);
    const p = new ScriptedProvider(script(r));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(p.calls).toHaveLength(1); // a refused answer is dropped on its own, as a refused quote is
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(Object.keys(out.value.answered)).toEqual(['messaging_consent']);
    const ids = silences(landed(t, out.value)).map((x) => x.id);
    for (const id of ['data_stored', 'data_collected', 'data_shared', 'notice_permission']) expect(ids).toContain(id);
    expect(ids).not.toContain('messaging_consent');
    // The schema asks for "says" on every answer. Its cap is the quote's: the prompt's SAYS_MAX is guidance, so one long "says" never
    // refuses the whole reply.
    const schema = issuesSchema([s1, s2], PRODUCT_KINDS, PRODUCT_TOPICS.map((x) => x.id));
    expect(schema.safeParse(reply({ answers: [{ topic: 'data_used', section: s1, quote: 'Order history is kept' }] as IssuesReply['answers'] })).success).toBe(false);
    expect(schema.safeParse(reply({ answers: [answer('data_used', s1, 'Order history is kept', 'x'.repeat(QUOTE_MAX + 1))] })).success).toBe(false);
    expect(schema.safeParse(reply({ answers: [answer('data_used', s1, 'Order history is kept', 'x'.repeat(SAYS_MAX + 1))] })).success).toBe(true);
    expect(schema.safeParse(reply({ answers: [answer('data_used', s1, 'Order history is kept', 'x'.repeat(QUOTE_MAX))] })).success).toBe(true);
    expect(p.calls[0].system).toContain(`"says": "<at most ${SAYS_MAX} characters>"`);
  }); // fails if the empty, echo or trace check is removed, or "says" is traced to the whole section rather than its quote

  test('"says" never leaves the hidden reading: not in what a chunk keeps, not in a stored triage, not in a later prompt', async () => {
    const t = plan();
    const [s1, s2] = docOf(t).sections.map((s) => s.id);
    const good = answer('messaging_consent', s2, 'Shoppers opt in to these texts on the checkout page', 'opt in to these texts on the checkout page');
    const p = new ScriptedProvider(script(reply({ answers: [good] })));
    const out = await readIssuesChunk(p, cleared(t), t, 0, V);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(Object.keys(out.value.answered)).toEqual(['messaging_consent']);
    expect(keysOf(out.value)).not.toContain('says');
    expect(keysOf(landed(t, out.value))).not.toContain('says');
    // A stored triage whose answer carries "says" is refused, not read.
    const read = landed(t, out.value);
    expect(TriageSchema.safeParse(read).success).toBe(true);
    const held = read.hidden.answered.messaging_consent as DocQuote;
    expect(TriageSchema.safeParse({ ...read, hidden: { ...read.hidden, answered: { messaging_consent: { ...held, says: good.says } } } }).success).toBe(false);
    // A re-ask tells the model what was wrong with an answer, never the answer's own "says".
    const bad = reply({
      areas: [area(s1, 'privacy', 'words that are not in the plan at all')],
      answers: [answer('data_stored', s1, 'Order history is kept for two years on servers in Ohio', 'zebra marmalade policy')],
    });
    const q = new ScriptedProvider(script(bad, reply({})));
    await readIssuesChunk(q, cleared(t), t, 0, V);
    expect(q.calls).toHaveLength(2);
    expect(q.calls[1].user).toContain('"answers", item 1');
    expect(`${q.calls[1].system}\n${q.calls[1].user}`).not.toContain('zebra marmalade');
  }); // fails if "says" is kept on the answer, the stored triage takes a key it does not know, or a re-ask repeats the model's "says"
});

describe('the "says" trace (v2): the quote\'s words in order, words left out, no limiting word dropped', () => {
  test.each([
    ['data is not shared', 'data is shared', false],
    ['used only for repairs', 'used for repairs', false],
    ["each photo, the vehicle's unit number, the driver's name, and the time and place", "each photo, unit number, driver's name, time and place", true],
    ["only to price the repair and to keep the vehicle's repair history", 'only to price the repair and keep repair history', true],
    ["each photo, the vehicle's unit number, the driver's name", "driver's name, each photo", false], // out of order
    ['used only for repairs', 'used only for billing', false], // a word not in the quote
    ['data is not shared', 'not shared', true], // keeps the negation
  ])('quote "%s", says "%s": traced %s', (quote, says, traced) => {
    expect(tracedIn(says, quote)).toBe(traced);
    expect(answerRefusals({ topic: 'vendors', section: 's1', quote, says }, { text: quote })).toEqual(traced ? [] : ['not traced']);
  }); // fails if words must be together, order is not held, a word may be added, or a dropped limiting word is let through

  test('a limiting word anywhere in the quote counts (v3: the whole quote, no clause bounds); a contraction is one word', () => {
    // Before the stretch, after a comma: refused.
    expect(tracedIn('photos are kept for a year', 'The app does not sell photos, and photos are kept for a year')).toBe(false);
    expect(tracedIn('managers see the photos', 'Only managers see the photos')).toBe(false);
    // In an earlier sentence: refused too (v3; v2 traced it).
    expect(tracedIn('photos are kept for a year', 'The app does not sell photos. Photos are kept for a year')).toBe(false);
    // A contraction, as words() reads it ("can't" is "cant"), dropped: refused; kept: traced.
    expect(tracedIn('drivers delete photos', "Drivers can't delete photos")).toBe(false);
    expect(tracedIn("drivers can't delete photos", "Drivers can't delete photos")).toBe(true);
    // Every listed word is matched as words() reads it, and the list is the one general list.
    for (const w of ['not', 'no', 'never', 'only', 'unless', 'except', 'without', 'nor', 'none', 'neither', 'cannot', 'cant', 'wont', 'dont', 'doesnt', 'isnt', 'arent', 'solely', 'exclusively', 'until']) {
      expect(LIMITING_WORDS.has(w), w).toBe(true);
      expect(words(w).map((x) => x.word)).toEqual([w]);
    }
    // A later clean occurrence no longer helps: the earlier "not" is still in the quote (v3; v2 traced it).
    expect(tracedIn('data is shared with staff', 'Data is not shared with vendors; data is shared with staff')).toBe(false);
  }); // fails if a limiting word outside the stretch is not read, a sentence end bounds the read, or contractions are not one word
});

describe('the "says" trace (v3): the review\'s cases, hyphened prefixes, phrases and the added words', () => {
  test.each([
    // I1: a hyphened negating prefix.
    ['a non-transferable licence', 'a transferable licence', false],
    ['a non-transferable licence', 'a non transferable licence', true],
    ['fees are non-refundable', 'fees are refundable', false],
    ['the record stays un-redacted', 'the record stays redacted', false],
    ['the post stays dis-allowed', 'the post stays allowed', false],
    // A prefix binds only its compound: the whole compound may go.
    ['a non-transferable licence', 'a licence', true],
    ['the record stays un-redacted for a year', 'the record stays for a year', true],
    // "in-" is not a negating prefix (the coordinator's ruling): "in-app", "in-house", "just-in-time" are ordinary compounds.
    ['The app shows the in-app notice before the first photo', 'the app shows the notice before the first photo', true],
    ['The app shows the in-app notice before the first photo', 'the app shows the app notice', true],
    ['Photos are kept in-house and shared with the insurer', 'shared with the insurer', true],
    ['The app shows a just-in-time notice before the first photo', 'the app shows a notice before the first photo', true],
    ['drivers are in-eligible for the bonus', 'drivers are eligible for the bonus', true],
    // A negating word is kept everywhere, inside a compound too (B1): the compound may not go whole.
    ['Photos are shared with no-one', 'photos are shared', false],
    ['Photos are shared with no-one', 'photos are shared with no one', true],
    ['Drivers pay no-show fees', 'drivers pay fees', false],
    ['Drivers pay no-show fees', 'drivers pay', false],
    // A narrowing word inside a compound binds only the compound: "just-in-time" may go whole.
    ['The app shows a just-in-time notice', 'the app shows a notice', true],
    // A limiting word inside a compound binds when another word of it is kept.
    ['The app shows a just-in-time notice', 'the app shows a in time notice', false],
    ['The app shows a just-in-time notice', 'the app shows a just in time notice', true],
    // "in" not hyphened to the next word is an ordinary word.
    ['photos are kept in the app', 'photos are kept the app', true],
    // A hyphened word that is not a listed prefix limits nothing.
    ['a self-service portal', 'a service portal', true],
    // I2: a limiting word after the stretch.
    ['Photos are kept for a year unless the driver deletes them', 'photos are kept for a year', false],
    ['Photos are kept for a year unless the driver deletes them', 'photos are kept for a year unless the driver deletes them', true],
    ['Data is shared with vendors only for repairs', 'data is shared with vendors', false],
    // I3: a negation before a colon governs the list after it.
    ['The vendor shall not: (a) sell photos; (b) share them', 'sell photos', false],
    ['The vendor shall not: (a) sell photos; (b) share them', 'vendor shall not sell photos share them', true],
    // The added words.
    ['Photos are shared if the driver agrees', 'photos are shared', false],
    ['Photos are shared, but just with the insurer', 'photos are shared with the insurer', false],
    ['Photos are shared, but just with the insurer', 'photos are shared but just with the insurer', true],
    ['Drivers shant delete photos', 'drivers delete photos', false],
    ['Photos are shared, but with the insurer', 'photos are shared with the insurer', false],
    ['Photos are kept just for repairs', 'photos are kept for repairs', false],
    ['a non transferable licence', 'a transferable licence', false], // "non" as a word of its own
    // The phrases: each word of the phrase must be kept where the phrase occurs.
    ['Photos are kept subject to the retention policy', 'photos are kept', false],
    ['Photos are kept subject to the retention policy', 'photos are kept to the retention policy', false],
    ['Photos are kept subject to the retention policy', 'photos are kept subject the retention policy', false],
    ['Photos are kept subject to the retention policy', 'photos are kept subject to the retention policy', true],
    ['Data goes to no one other than the insurer', 'data goes to the insurer', false],
    ['Data goes to vendors limited to repair shops', 'data goes to vendors', false],
    ['Data goes to vendors, provided that the driver agrees', 'data goes to vendors', false],
    // "other" and "provided" alone are ordinary words.
    ['Other users see the photos the driver provided', 'users see the photos', true],
  ])('quote "%s", says "%s": traced %s', (quote, says, traced) => {
    expect(tracedIn(says, quote)).toBe(traced);
    expect(answerRefusals({ topic: 'vendors', section: 's1', quote, says }, { text: quote })).toEqual(traced ? [] : ['not traced']);
  }); // fails if a hyphened prefix, a word after the stretch, a word before a colon, an added word or a phrase may be dropped

  test('the prefixes covered, the phrases, and the hyphens read', () => {
    expect([...HYPHEN_NEGATING_PREFIXES].sort()).toEqual(['dis', 'non', 'un']);
    for (const w of ['if', 'non', 'but', 'just', 'shant']) expect(LIMITING_WORDS.has(w), w).toBe(true);
    for (const w of ['subject', 'other', 'limited', 'provided', 'in', 'un']) expect(LIMITING_WORDS.has(w), w).toBe(false);
    expect(limitingPositions('in-app')).toEqual([false, false]);
    expect(LIMITING_PHRASES.map((p) => p.join(' '))).toEqual(['subject to', 'other than', 'limited to', 'provided that']);
    // A non-breaking hyphen (U+2011) joins as "-" does; a space or a dash with spaces does not.
    expect(limitingPositions('dis\u2011allowed')).toEqual([true, false]);
    expect(limitingPositions('dis-allowed')).toEqual([true, false]);
    expect(limitingPositions('dis allowed')).toEqual([false, false]);
    expect(limitingPositions('in - house')).toEqual([false, false]);
    // A prefix at the quote's end has no next word to join.
    expect(limitingPositions('come in')).toEqual([false, false]);
  }); // fails if a prefix, phrase or word is missing, or a hyphen is read where there is none

  test('the full search: a word limiting at one place and ordinary at another is laid where it must go', () => {
    // Greedy earliest matching would give "un" to the first "un" and leave "un-redacted" bound and unkept.
    expect(tracedIn('un redacted files', 'un plans and un-redacted files')).toBe(true);
    expect(tracedIn('redacted files', 'un plans and un-redacted files')).toBe(false);
    // Two "not": both must be kept.
    expect(tracedIn('not shared', 'Photos are not sold and not shared')).toBe(false);
    expect(tracedIn('not sold not shared', 'Photos are not sold and not shared')).toBe(true);
    // A word of says left over after the quote ends: not traced.
    expect(tracedIn('not shared at all', 'data is not shared')).toBe(false);
    expect(tracedIn('', 'data is not shared')).toBe(false);
    expect(tracedIn('', 'data is shared')).toBe(false);
  }); // fails if the search is greedy, one kept "not" stands for two, or a leftover word is let through
});

describe('the reply size Ollama asks for on read_issues', () => {
  test('the expected size is the prompt\'s own limits (6 areas, one answer per topic with says at SAYS_MAX), well under the ceiling; a runaway reply is cut off there and re-asked with twice the room', async () => {
    expect(READ_ISSUES_EXPECTED_TOKENS).toBe(Math.ceil((AREAS_PER_CHUNK_MAX * (QUOTE_MAX + 300 + 80) + Math.max(PRODUCT_TOPICS.length, DRAFT_TOPICS.length) * (QUOTE_MAX + SAYS_MAX + 80)) / CHARS_PER_TOKEN));
    expect(READ_ISSUES_EXPECTED_TOKENS).toBe(5_040);
    expect(READ_ISSUES_MAX_TOKENS).toBe(17_680);
    const bodies: { options: { num_predict: number } }[] = [];
    const out = [
      { content: '{"areas": [{"section": "', done_reason: 'length' },
      { content: '{"areas": [], "answers": []}', done_reason: 'stop' },
    ];
    const fetchImpl = (async (_u: unknown, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      const o = out[bodies.length - 1];
      return new Response(JSON.stringify({ message: { role: 'assistant', content: o.content }, done: true, done_reason: o.done_reason }), { status: 200 });
    }) as typeof fetch;
    const t = fresh(TRIAGE, 1);
    const p = createOllamaProvider({ model: 'm', fetchImpl });
    const r = await readIssuesChunk(p, asCleared({ triageId: t.id, provider: 'ollama', model: 'm' }), t, 0, V);
    expect(r.ok).toBe(true);
    expect(bodies.map((b) => b.options.num_predict)).toEqual([READ_ISSUES_EXPECTED_TOKENS + OLLAMA_HEADROOM, 2 * READ_ISSUES_EXPECTED_TOKENS + OLLAMA_HEADROOM]);
  }); // fails if read_issues gives Ollama no expected size, the size drifts from the prompt's limits, or a cut-off reply is not re-asked
});

describe('the two classes of limiting word (B1)', () => {
  test('negating words are kept everywhere; narrowing words, phrase words and hyphened prefixes bind their compound only', () => {
    expect([...LIMITING_WORDS].sort()).toEqual([...NEGATING_WORDS, ...NARROWING_WORDS].sort());
    for (const w of NEGATING_WORDS) expect(NARROWING_WORDS.has(w), w).toBe(false);
    for (const w of ['not', 'no', 'never', 'nor', 'none', 'neither', 'without', 'cannot', 'cant', 'dont', 'isnt', 'shant', 'non']) expect(NEGATING_WORDS.has(w), w).toBe(true);
    for (const w of ['only', 'unless', 'except', 'until', 'if', 'but', 'just']) expect(NARROWING_WORDS.has(w), w).toBe(true);
    expect(limitKinds('shared with no-one')).toEqual(['free', 'free', 'must', 'free']);
    expect(limitKinds('a just-in-time notice')).toEqual(['free', 'compound', 'free', 'free', 'free']);
    expect(limitKinds('a non-transferable licence')).toEqual(['free', 'compound', 'free', 'free']);
    expect(limitKinds('a non transferable licence')).toEqual(['free', 'must', 'free', 'free']);
    expect(limitKinds('kept just for repairs, subject to review')).toEqual(['free', 'must', 'free', 'free', 'must', 'must', 'free']);
    expect(limitKinds('a subject-to-review clause')).toEqual(['free', 'compound', 'compound', 'free', 'free']);
  }); // fails if a negating word binds only its compound, or a narrowing word outside a compound is not kept
});
