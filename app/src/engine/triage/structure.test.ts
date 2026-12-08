// Reading an uploaded document's kind and structure (draft triage, Task 6): one call, its prompt within the scenario slot, and the
// device's checks that hold every party, title and stated quote to the document. Every provider here is scripted.
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { readDocument } from '@/doc/read';
import type { DocLine } from '@/doc/types';
import { CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { inDocument, splitSections, type DocSection } from './sections';
import {
  prefillOf, READ_STRUCTURE_MAX_TOKENS, readingOf, readStructure, structureFindings, structureSchema, type StructureReply,
} from './structure';
import { asCleared, DOC_SECTIONS, DOC_TEXT, PRODUCT_TRIAGE, TRIAGE } from './triage-test-kit';
import type { Triage } from './types';

const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const SCENARIO_ROOM = SLOTS.scenario * CHARS_PER_TOKEN;
const cleared = (t: Pick<Triage, 'id'>) => asCleared({ triageId: t.id, provider: 'scripted', model: 'scripted' });
const script = (...replies: unknown[]): ScriptEntry[] => replies.map((reply) => ({ purpose: 'read_structure', reply }));
/** The SCENARIO block of a prompt's user text: what follows its heading, up to the next block. */
const scenarioOf = (user: string) => user.split('\n\nRECENT CONVERSATION\n')[0].replace(/^SCENARIO\n/, '');

const AGREEMENT: StructureReply = {
  docKind: 'agreement',
  agreement: 'A services agreement for analytics services',
  product: '',
  parties: [
    { name: 'Northwind Analytics, Inc.', role: 'Provider' },
    { name: 'Harbor Retail LLC', role: 'Customer' },
  ],
  parts: [
    { title: 'The services and the fees', sections: ['s1', 's2'] },
    { title: 'Liability and ending the agreement', sections: ['s3', 's4'] },
  ],
  stated: [],
};
const withParty = (name: string): StructureReply => ({ ...AGREEMENT, parties: [AGREEMENT.parties[0], { name, role: 'Customer' }] });

/** A triage of `kind` on these lines, read into sections. */
function triageOn(lines: DocLine[], kind: Triage['kind'] = 'product', id = 'tri-structure'): Triage {
  const { docText, sections } = splitSections(lines);
  return { ...(kind === 'draft' ? TRIAGE : PRODUCT_TRIAGE), id, kind, reading: null, context: null, source: { name: 'doc.docx', docText, sections } };
}
const line = (text: string, heading = false): DocLine => ({ text, page: null, number: null, heading });
const docOf = (t: Triage) => t.source as { docText: string; sections: DocSection[] };

async function prdSilent(): Promise<Triage> {
  const b = readFileSync('src/doc/fixtures/prd-silent.docx');
  const r = await readDocument({ name: 'prd-silent.docx', bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer });
  if (!r.ok) throw new Error(`prd-silent.docx did not read: ${r.why}`);
  return triageOn(r.lines, 'product', 'tri-prd-silent');
}

const PRODUCT: StructureReply = {
  docKind: 'product',
  agreement: '',
  product: 'Order status texts in the shopping app',
  parties: [],
  parts: [
    { title: 'What the feature is', sections: ['s1', 's2', 's3'] },
    { title: 'How it works', sections: ['s4', 's5'] },
    { title: 'The launch', sections: ['s6'] },
  ],
  stated: [
    { field: 'does', quote: 'sends shoppers a text message when an online order ships' },
    { field: 'users', quote: 'Shoppers who place an online order in the Harbor Retail app.' },
    { field: 'dataFlow', quote: "The feature collects the shopper's phone number, order number, delivery address and delivery times." },
  ],
};

describe('readStructure', () => {
  test('a structure whose party is not in the document is asked again, and refused if it stays', async () => {
    const p = new ScriptedProvider(script(withParty('Globex Corp'), withParty('Globex Corp'), withParty('Globex Corp')));
    const r = await readStructure(p, cleared(TRIAGE), TRIAGE, V);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toBe('unusable');
    expect(p.calls).toHaveLength(3);
    expect(p.calls[1].user).toContain('Globex Corp'); // the feedback names what was refused
    expect(p.calls[0].user).not.toContain('Globex Corp');
  }); // fails if the party-name check is removed: the first reply is kept and one call is made

  test('a part that lists a section id the document lacks fails the schema', async () => {
    const bad = { ...AGREEMENT, parts: [{ title: 'The services', sections: ['s1', 's99'] }] };
    const ids = DOC_SECTIONS.map((s) => s.id);
    expect(structureSchema(ids).safeParse(bad).success).toBe(false);
    expect(structureSchema(ids).safeParse(AGREEMENT).success).toBe(true);
    const p = new ScriptedProvider(script(bad, bad, bad));
    const r = await readStructure(p, cleared(TRIAGE), TRIAGE, V);
    expect(r.ok).toBe(false);
    expect(p.calls).toHaveLength(3);
  }); // fails if the parts' section ids are not an enum of the document's ids

  test('the prompt carries the headings and never more than the scenario slot of document text', async () => {
    const lines = Array.from({ length: 200 }, (_, i) => [
      line(`${i + 1}. Clause heading ${i + 1}`),
      line(`Body of clause ${i + 1}: the parties agree on the matters this clause covers, in words long enough to fill a page.`),
    ]).flat();
    const t = triageOn(lines, 'draft');
    const p = new ScriptedProvider(script({ fail: 'provider' }));
    await readStructure(p, cleared(t), t, V);
    const scenario = scenarioOf(p.calls[0].user);
    expect(scenario.length).toBeLessThanOrEqual(SCENARIO_ROOM);
    expect(scenario).toContain(docOf(t).docText.slice(0, 1500)); // the opening, where the parties are named
    expect(scenario).not.toContain(docOf(t).docText.slice(0, 1501));
    expect(scenario).toContain('- s1 [1] Clause heading 1');
    expect(scenario).toContain('- s20 [20] Clause heading 20');

    // A short document: every section's id, number and heading.
    const q = new ScriptedProvider(script(AGREEMENT));
    await readStructure(q, cleared(TRIAGE), TRIAGE, V);
    for (const s of DOC_SECTIONS) expect(q.calls[0].user).toContain(`- ${s.id} [${s.number}] ${s.heading}`);
    expect(q.calls[0].purpose).toBe('read_structure');
  }); // fails if the opening or the headings are left out, or the slot is not held to

  test('a structure that holds is returned as given', async () => {
    const p = new ScriptedProvider(script(AGREEMENT));
    const r = await readStructure(p, cleared(TRIAGE), TRIAGE, V);
    expect(r).toEqual({ ok: true, value: AGREEMENT });
    expect(p.calls).toHaveLength(1);
    expect(readingOf(AGREEMENT)).toEqual({ agreement: AGREEMENT.agreement, parties: AGREEMENT.parties, parts: AGREEMENT.parts });
    expect(READ_STRUCTURE_MAX_TOKENS).toBe(1200);
  });

  test('a product document is read as product, with its parts and no parties required', async () => {
    const t = await prdSilent();
    const doc = docOf(t);
    expect(doc.sections.map((s) => s.heading)).toEqual(['Order Status Texts', 'Overview', 'Users', 'Experience', 'Data', 'Launch plan']);
    expect(doc.sections.every((s) => s.number === null)).toBe(true);
    // Silent on permission to text and on what happens to the data ("Store staff" are a store's staff, not storage).
    expect(doc.docText).not.toMatch(/permission|consent|opt.in|storage|stored|kept|retain|shar(e|ed|ing)\b|notice|privacy/i);
    const p = new ScriptedProvider(script(PRODUCT));
    const r = await readStructure(p, cleared(t), t, V);
    expect(r).toEqual({ ok: true, value: PRODUCT });
    expect(readingOf(PRODUCT)).toEqual({ product: PRODUCT.product, parts: PRODUCT.parts });
    // The sections whose headings match a product field go with their first words: Overview, Users and Data; nothing names an aim.
    const user = p.calls[0].user;
    for (const s of doc.sections.filter((x) => ['Overview', 'Users', 'Data'].includes(x.heading))) expect(user).toContain(s.text.slice(0, 600));
    const fromDoc = prefillOf(PRODUCT, t);
    expect(Object.keys(fromDoc).sort()).toEqual(['dataFlow', 'does', 'users']);
  }); // fails if a product reply must name a party, or a product reading is given as an agreement's

  test('a PRD with ten Data headings sends one Data excerpt and stays within the scenario slot', async () => {
    const filler = (tag: string) => `${tag} ${'The team will measure how often shoppers use the feature each week. '.repeat(12)}`;
    const lines = [
      line('Overview', true),
      line(filler('OVERVIEWBODY')),
      line(filler('OVERVIEWMORE')),
      ...Array.from({ length: 10 }, (_, i) => [line(`Data part ${i + 1}`, true), line(filler(`DATABODY${String.fromCharCode(65 + i)}`))]).flat(),
    ];
    const t = triageOn(lines);
    const p = new ScriptedProvider(script({ fail: 'provider' }));
    await readStructure(p, cleared(t), t, V);
    const scenario = scenarioOf(p.calls[0].user);
    expect(scenario.length).toBeLessThanOrEqual(SCENARIO_ROOM);
    const first = docOf(t).sections.find((s) => s.heading === 'Data part 1')!;
    expect(scenario).toContain(first.text.slice(0, 600));
    expect(scenario).not.toContain(first.text.slice(0, 601));
    expect(scenario).toContain('DATABODYA');
    for (const tag of 'BCDEFGHIJ') expect(scenario).not.toContain(`DATABODY${tag}`);
  }); // fails if every matching section is sent, or an excerpt is longer than 600 characters

  test('a stated quote not in the document is asked again, and prefillOf places each kept quote at its offset', async () => {
    const t = await prdSilent();
    const doc = docOf(t);
    const invented = { ...PRODUCT, stated: [...PRODUCT.stated.slice(0, 2), { field: 'dataFlow' as const, quote: 'Phone numbers are shared with a delivery partner for tracking.' }] };
    const p = new ScriptedProvider(script(invented, PRODUCT));
    const r = await readStructure(p, cleared(t), t, V);
    expect(r).toEqual({ ok: true, value: PRODUCT });
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1].user).toContain('"stated", item 3');
    expect(structureFindings(invented, doc.sections, doc.docText, V).map((f) => f.path)).toEqual(['"stated", item 3']);
    // A quote that opens with the document's words and goes on with words of its own is not the document's.
    const extended = { ...PRODUCT, stated: [{ field: 'dataFlow' as const, quote: "The feature collects the shopper's phone number and sells it to advertisers" }] };
    expect(structureFindings(extended, doc.sections, doc.docText, V).map((f) => f.path)).toEqual(['"stated", item 1']);
    expect(prefillOf(extended, t)).toEqual({});

    const fromDoc = prefillOf(PRODUCT, t);
    for (const s of PRODUCT.stated) {
      const q = fromDoc[s.field]!;
      expect(q.start).toBe(doc.docText.indexOf(s.quote.replace(/\.$/, '')));
      expect(doc.docText.slice(q.start, q.end)).toBe(q.text);
      expect(inDocument(doc.docText, doc.sections, q)).toBe(true);
    }
    // A quote found in the text but running across two sections cannot be placed, and is dropped.
    const across = { ...PRODUCT, stated: [{ field: 'users' as const, quote: 'the same status on the order screen. Experience After checkout' }] };
    expect(structureFindings(across, doc.sections, doc.docText, V)).toEqual([]);
    expect(prefillOf(across, t)).toEqual({});
    // An agreement's reply prefills nothing.
    expect(prefillOf({ ...PRODUCT, docKind: 'agreement' }, t)).toEqual({});
  }); // fails if an invented quote is kept, or a quote is placed anywhere but its own words

  test('an agreement reply with stated quotes, or a product reply naming an agreement, is asked again', async () => {
    const stated = { ...AGREEMENT, stated: [{ field: 'does' as const, quote: 'will provide the analytics services described in each order form' }] };
    const p = new ScriptedProvider(script(stated, AGREEMENT));
    expect(await readStructure(p, cleared(TRIAGE), TRIAGE, V)).toEqual({ ok: true, value: AGREEMENT });
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1].user).toContain('"stated"');

    const t = await prdSilent();
    const named = { ...PRODUCT, agreement: 'An app feature agreement' };
    const q = new ScriptedProvider(script(named, PRODUCT));
    expect(await readStructure(q, cleared(t), t, V)).toEqual({ ok: true, value: PRODUCT });
    expect(q.calls).toHaveLength(2);
    expect(q.calls[1].user).toContain('"agreement"');

    const doc = docOf(t);
    expect(structureFindings({ ...AGREEMENT, product: 'Analytics' }, DOC_SECTIONS, DOC_TEXT, V).map((f) => f.path)).toEqual(['"product"']);
    expect(structureFindings(named, doc.sections, doc.docText, V).map((f) => f.path)).toEqual(['"agreement"']);
  }); // fails if the kind's fields are not held to its kind
});

describe('structureFindings', () => {
  const findings = (r: StructureReply) => structureFindings(r, DOC_SECTIONS, DOC_TEXT, V);
  test('an agreement reply holds as given', () => {
    expect(findings(AGREEMENT)).toEqual([]);
  });
  test('an agreement names at least one party', () => {
    expect(findings({ ...AGREEMENT, parties: [] }).map((f) => f.path)).toEqual(['"parties"']);
  }); // fails if the at-least-one-party rule is removed
  test('an agreement names its kind of agreement, and a product document its product', () => {
    expect(findings({ ...AGREEMENT, agreement: '' }).map((f) => f.path)).toEqual(['"agreement"']);
    expect(findings({ ...AGREEMENT, docKind: 'product', agreement: '', product: '' }).map((f) => f.path)).toEqual(['"product"']);
  }); // fails if either kind may leave its own field empty
  test('a party is found in the document however its punctuation is written', () => {
    expect(findings(withParty('Harbor Retail, LLC'))).toEqual([]);
    expect(findings(withParty('Harbor Retail Group')).map((f) => f.path)).toEqual(['"parties", item 2']);
  });
  test('parts are in document order and do not overlap', () => {
    const backwards = { ...AGREEMENT, parts: [AGREEMENT.parts[1], AGREEMENT.parts[0]] };
    expect(findings(backwards).map((f) => f.path)).toEqual(['"parts", item 2']);
    const overlap = { ...AGREEMENT, parts: [{ title: 'The services', sections: ['s1', 's2'] }, { title: 'The rest', sections: ['s2', 's3'] }] };
    expect(findings(overlap).map((f) => f.path)).toEqual(['"parts", item 2']);
    const within = { ...AGREEMENT, parts: [{ title: 'All of it', sections: ['s2', 's1'] }] };
    expect(findings(within).map((f) => f.path)).toEqual(['"parts", item 1']);
  }); // fails if the order or overlap check is removed
  test('no agreement, product or part title brings in a name, figure or date the document lacks', () => {
    expect(findings({ ...AGREEMENT, agreement: 'A services agreement signed in March' }).map((f) => f.path)).toEqual(['"agreement"']);
    expect(findings({ ...AGREEMENT, parts: [{ title: 'Fees of $5,000', sections: ['s1', 's2', 's3', 's4'] }] }).map((f) => f.path)).toEqual(['"parts", item 1']);
    expect(findings({ ...AGREEMENT, parts: [{ title: 'Services from Globex Corp', sections: ['s1', 's2', 's3', 's4'] }] }).map((f) => f.path)).toEqual(['"parts", item 1']);
    const asProduct: StructureReply = { ...AGREEMENT, docKind: 'product', agreement: '', parties: [], product: 'Analytics for Globex Corp stores' };
    expect(findings(asProduct).map((f) => f.path)).toEqual(['"product"']);
    expect(findings({ ...asProduct, product: 'Analytics for the stores' })).toEqual([]);
  }); // fails if broughtIn is not asked of the agreement and the titles
  test('each product field is stated at most once', () => {
    const t = { stated: [{ field: 'does' as const, quote: 'Camera footage is processed on the store server' }, { field: 'does' as const, quote: 'summaries are sent to Northwind Analytics' }] };
    const { docText, sections } = PRODUCT_TRIAGE.source as { docText: string; sections: typeof DOC_SECTIONS };
    const r: StructureReply = { docKind: 'product', agreement: '', product: 'Shelf analytics', parties: [], parts: [{ title: 'The plan', sections: ['s1', 's2', 's3'] }], ...t };
    expect(structureFindings(r, sections, docText, V).map((f) => f.path)).toEqual(['"stated", item 2']);
  }); // fails if a field may be stated twice
});
