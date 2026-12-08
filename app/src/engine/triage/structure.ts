// Reading an uploaded document's structure (draft triage, Task 6; spec §6.2, §6.3): the first model call of a triage. One call takes the
// document's opening, its headings and, for the product questions, the first words of the sections whose headings suggest an answer,
// and gives back what the document is (an agreement or a product document), its parties or product, its main parts in order, and for a
// product document its own words answering the product questions. The device holds every party, title and quote to the document and
// asks again, saying what was wrong. Engine code: it imports no UI.
import { z } from 'zod';
import { assemble, CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import type { Finding } from '@/engine/generate-checks';
import { tidy } from '@/engine/generate-shape';
import type { Vocabulary } from '@/engine/own/identify';
import { BRINGS_IN_CONTACT, BRINGS_IN_FIGURE, BRINGS_IN_NAME, BRINGS_IN_PLACEHOLDER, broughtIn } from '@/engine/own/read';
import { fit } from '@/engine/prompts';
import { findQuote, words } from '@/engine/quote';
import type { CallResult, Provider, ReAskReason } from '@/provider/types';
import { retryWithFindings, triageFinding } from './checks';
import { assertCleared, type Cleared } from './consent';
import { inDocument, quoteFromSelection, type DocSection } from './sections';
import type { ProductContext, ProductField, Triage } from './types';

/** The size of the structure's reply: a dozen parts, four parties and four quotes. */
export const READ_STRUCTURE_MAX_TOKENS = 1200;
/** How much of the document's opening the prompt carries: the preamble, where an agreement names its parties. */
export const OPENING_CHARS = 1500;
/** How much of each section matched to a product field the prompt carries. */
export const EXCERPT_CHARS = 600;

const PRODUCT_FIELDS = ['does', 'dataFlow', 'users', 'aim'] as const satisfies readonly ProductField[];

/**
 * The heading words that mark a section as the document's likely answer to a product question, per field. The first section whose
 * heading matches is the one sent for that field; a field no heading matches is left to the document's silence.
 */
export const FIELD_HEADINGS: Record<ProductField, RegExp> = {
  does: /\b(?:overview|summary|product|features?|experience|description|solution)\b/i,
  dataFlow: /\b(?:data|privacy|information|storage|security)\b/i,
  users: /\b(?:users?|audiences?|customers?|personas?)\b/i,
  aim: /\b(?:goals?|objectives?|aims?|purpose|success|metrics|problem)\b/i,
};

export interface StructureReply {
  docKind: 'agreement' | 'product';
  /** The kind of agreement, at most 80 characters; '' for a product document. */
  agreement: string;
  /** The product or feature the document describes, at most 80 characters; '' for an agreement. */
  product: string;
  /** Up to four; at least one for an agreement. */
  parties: { name: string; role: string }[];
  /** One to twelve, in document order, each with at least one section id. */
  parts: { title: string; sections: string[] }[];
  /** Up to four, a product document only: the document's own words answering a product question. */
  stated: { field: ProductField; quote: string }[];
}

const said = (max: number) => z.string().overwrite(tidy).max(max);

/** The reply's shape: its caps the ones the prompt states, a part's sections an id the document has. */
export function structureSchema(sectionIds: readonly string[]): z.ZodType<StructureReply> {
  return z.object({
    docKind: z.enum(['agreement', 'product']),
    agreement: said(80),
    product: said(80),
    parties: z.array(z.object({ name: said(80), role: said(60) })).max(4),
    parts: z.array(z.object({ title: said(80), sections: z.array(z.enum(sectionIds as [string, ...string[]])).min(1) })).min(1).max(12),
    stated: z.array(z.object({ field: z.enum(PRODUCT_FIELDS), quote: said(300) })).max(4),
  }) as z.ZodType<StructureReply>;
}

// ---- The prompt ----

const ROLE = [
  'You read the opening and the headings of a document a lawyer uploaded, so an app can show what the document is and how it is laid out. The document is under SCENARIO. The app checks your reply before the lawyer reads it.',
  'Never invent a name, number or date the document does not give. State no legal conclusion about the document.',
  'Reply with JSON only, in exactly this shape:',
  '{ "docKind": "agreement" | "product",',
  '  "agreement": "<at most 80 characters, or empty>", "product": "<at most 80 characters, or empty>",',
  '  "parties": [{ "name": "<at most 80 characters>", "role": "<at most 60 characters>" }, up to 4 in all],',
  '  "parts": [{ "title": "<at most 80 characters>", "sections": ["<a section id from the list>", at least 1] }, 1 to 12 in all],',
  '  "stated": [{ "field": "does" | "dataFlow" | "users" | "aim", "quote": "<at most 300 characters>" }, up to 4 in all] }',
  'What each field holds:',
  '- "docKind" is "agreement" for a contract between parties, "product" for a document describing a product or feature (a plan, a brief, a requirements document).',
  '- "agreement": for an agreement, the kind of agreement in a few words; empty for a product document.',
  '- "product": for a product document, the product or feature it describes in a few words; empty for an agreement.',
  '- "parties": for an agreement, each party, its name exactly as the document writes it, and its role in the agreement; at least one. A product document may list none.',
  "- \"parts\": the document's main parts in order, each a short title and the ids of the sections it covers, in the document's order. A section is in one part only. Use only ids the list gives.",
  '- "stated": for a product document only, the document\'s own words that answer a question about the product: "does", what it does; "dataFlow", what data it uses and where the data goes; "users", who uses it; "aim", what the team is trying to achieve. Copy each quote word for word from the document, several words long; one quote per field at most. Leave out a field the document does not answer. Empty for an agreement.',
  'Use United States spelling.',
].join('\n');

const OPENING_HEAD = `THE OPENING (the document's first ${OPENING_CHARS.toLocaleString('en-US')} characters):`;
const EXCERPTS_HEAD = `SECTIONS THAT MAY ANSWER A QUESTION ABOUT THE PRODUCT (the first ${EXCERPT_CHARS} characters of each):`;
const SECTIONS_HEAD = 'THE SECTIONS (id, [number], heading):';

/** One section in the headings list: its id, its own number when it has one, and its heading. */
const headingLine = (s: DocSection) => `- ${s.id}${s.number !== null ? ` [${s.number}]` : ''} ${s.heading}`;

/** The sections sent for the product questions: for each field, the first whose heading matches its words; each section once. */
export function fieldSections(sections: readonly DocSection[]): DocSection[] {
  const chosen: DocSection[] = [];
  for (const f of PRODUCT_FIELDS) {
    const s = sections.find((x) => FIELD_HEADINGS[f].test(x.heading));
    if (s && !chosen.includes(s)) chosen.push(s);
  }
  return chosen.sort((a, b) => a.start - b.start);
}

/**
 * The scenario slot: the document's opening, then the excerpts of the sections matched to a product field, then the headings list,
 * cut with `fit` to the room the first two leave, so the whole is never over the scenario slot.
 */
export function structureScenario(docText: string, sections: readonly DocSection[]): string {
  const room = SLOTS.scenario * CHARS_PER_TOKEN;
  const blocks = [`${OPENING_HEAD}\n${docText.slice(0, OPENING_CHARS)}`];
  const excerpts = fieldSections(sections).map((s) => `[${s.id}]\n${s.text.slice(0, EXCERPT_CHARS)}`);
  if (excerpts.length > 0) blocks.push(`${EXCERPTS_HEAD}\n${excerpts.join('\n\n')}`);
  const before = blocks.join('\n\n');
  const left = room - before.length - 2 - SECTIONS_HEAD.length - 1;
  return `${before}\n\n${SECTIONS_HEAD}\n${fit(sections.map(headingLine).join('\n'), Math.max(1, left))}`;
}

// ---- The device's checks ----

/** Why a finding makes the device ask again, as a word of the closed list. */
const WHY = new WeakMap<Finding, ReAskReason>();
const finding = (why: ReAskReason, path: string, problem: string, says: string): Finding => {
  const f = triageFinding(path, problem, says);
  WHY.set(f, why);
  return f;
};
/** The re-ask's word: the first finding's. */
const wordOf = (fs: Finding[]): ReAskReason => (fs.length > 0 ? (WHY.get(fs[0]) ?? 'refused reply') : 'refused reply');

/** A field of the reply as the model wrote it: its JSON name, and an item's place in a list. */
const field = (name: string, i?: number) => (i === undefined ? `"${name}"` : `"${name}", item ${i + 1}`);

/** Whether the words of `s` stand together, in order, in the document (case, punctuation and line breaks aside). */
function holdsRun(docWords: readonly string[], s: string): boolean {
  const q = words(s).map((w) => w.word);
  if (q.length === 0 || q.length > docWords.length) return false;
  for (let i = 0; i + q.length <= docWords.length; i++) if (q.every((w, j) => docWords[i + j] === w)) return true;
  return false;
}

/** Where a stated quote stands in the document, by `findQuote`: only when every one of its words is found, in order, together. */
function quoteSpan(quote: string, docText: string): { start: number; end: number } | null {
  const span = findQuote(quote, [docText]);
  if (span === null || words(span.text).length !== words(quote).length) return null;
  return span;
}

const BROUGHT_IN: Record<NonNullable<ReturnType<typeof broughtIn>>, [ReAskReason, string]> = {
  name: ['brings in a name', BRINGS_IN_NAME],
  number: ['brings in a figure', BRINGS_IN_FIGURE],
  date: ['brings in a figure', BRINGS_IN_FIGURE],
  placeholder: ['brings in a placeholder', BRINGS_IN_PLACEHOLDER],
  contact: ['brings in a contact', BRINGS_IN_CONTACT],
};

/**
 * What the device finds wrong with a structure, each with what to tell the model. Empty when it may be kept.
 * - The kind's own fields: an agreement names its agreement, at least one party and no product, and states nothing; a product
 *   document names its product and no agreement.
 * - Every party's name is found in the document, its words together and in order.
 * - Parts are in the document's order and do not overlap: each part's sections in order, each part after the one before.
 * - No agreement, product, part title or party role brings in a name, figure or date the document lacks (`broughtIn`).
 * - Every stated quote is found in the document (`findQuote`, every word), and each field is stated at most once.
 */
export function structureFindings(r: StructureReply, sections: readonly DocSection[], docText: string, v: Vocabulary): Finding[] {
  const out: Finding[] = [];
  if (r.docKind === 'product') {
    if (r.agreement !== '') {
      out.push(finding('refused reply', field('agreement'), 'is not empty on a product document', 'is not empty; a product document names no agreement: leave it empty and name the product or feature in "product"'));
    }
    if (r.product === '') out.push(finding('refused reply', field('product'), 'is empty', 'is empty; name the product or feature the document describes'));  } else {
    if (r.product !== '') {
      out.push(finding('refused reply', field('product'), 'is not empty on an agreement', 'is not empty; an agreement names no product: leave it empty and name the kind of agreement in "agreement"'));
    }
    if (r.agreement === '') out.push(finding('refused reply', field('agreement'), 'is empty', 'is empty; name the kind of agreement'));
    if (r.parties.length === 0) out.push(finding('refused reply', field('parties'), 'names no party', 'names no party; name each party as the document names it'));
    if (r.stated.length > 0) {
      out.push(finding('refused reply', field('stated'), 'is not empty on an agreement', 'is not empty; it is for a product document only: leave it empty for an agreement'));
    }
  }

  const docWords = words(docText).map((w) => w.word);
  r.parties.forEach((party, i) => {
    if (!holdsRun(docWords, party.name)) {
      out.push(
        finding('brings in a name', field('parties', i), 'names a party the document does not name',
          `names "${fit(party.name, 80)}" as a party, and the document does not name it; name each party exactly as the document does`),
      );
    }
  });

  const index = new Map(sections.map((s, i) => [s.id, i]));
  let last = -1;
  r.parts.forEach((part, i) => {
    const at = part.sections.map((id) => index.get(id) ?? -1);
    if (at.some((x, j) => x < 0 || (j > 0 && x <= at[j - 1]))) {
      out.push(finding('names a section', field('parts', i), 'lists its sections out of order or twice',
        "lists its sections out of the document's order, or one twice; list a part's section ids in the order the document gives them"));
    } else if (at[0] <= last) {
      out.push(finding('names a section', field('parts', i), 'overlaps or comes before the part before it',
        'starts at or before a section of the part before it; give the parts in the order of the document, each section in one part only'));
    }
    last = Math.max(last, ...at);
  });

  const checked: [string, string][] = [
    [field('agreement'), r.agreement],
    [field('product'), r.product],
    ...r.parties.map((x, i): [string, string] => [field('parties', i), x.role]),
    ...r.parts.map((x, i): [string, string] => [field('parts', i), x.title]),
  ];
  const told = new Set<string>();
  for (const [path, value] of checked) {
    const kind = value === '' ? null : broughtIn(value, docText, v);
    if (kind === null) continue;
    const [why, says] = BROUGHT_IN[kind];
    if (told.has(`${path} ${says}`)) continue;
    told.add(`${path} ${says}`);
    out.push(finding(why, path, `brings in a ${kind} the document does not give`, says));
  }

  const seen = new Set<ProductField>();
  r.stated.forEach((s, i) => {
    const path = field('stated', i);
    if (seen.has(s.field)) out.push(finding('refused reply', path, 'states a field a second time', `states "${s.field}" a second time; give each field one quote at most`));
    seen.add(s.field);
    if (quoteSpan(s.quote, docText) === null) {
      out.push(finding('quote not found', path, 'quotes words the document does not hold',
        "quotes words that are not in the document; copy the document's own words exactly, several words long, or leave the field out"));
    }
  });
  return out;
}

// ---- What the triage keeps ----

/** The reading the read step shows: the agreement and its parties, or the product; and the parts. */
export function readingOf(r: StructureReply): NonNullable<Triage['reading']> {
  const parts = r.parts.map((p) => ({ title: p.title, sections: [...p.sections] }));
  if (r.docKind === 'product') return { product: r.product, parts };
  return { agreement: r.agreement, parties: r.parties.map((p) => ({ name: p.name, role: p.role })), parts };
}

/**
 * The product questions' prefill: each stated quote as a quote of the document at its own place, the first per field. A quote that
 * cannot be placed (not found word for word, across two sections, or over the quote limit) is dropped, and the field left to the
 * document's silence. An agreement's reply, or a triage with no document, prefills nothing.
 */
export function prefillOf(r: StructureReply, t: Pick<Triage, 'source'>): ProductContext['fromDoc'] {
  const out: ProductContext['fromDoc'] = {};
  if (r.docKind !== 'product' || !('docText' in t.source)) return out;
  const { docText, sections } = t.source;
  for (const s of r.stated) {
    if (out[s.field] !== undefined) continue;
    const span = quoteSpan(s.quote, docText);
    if (span === null) continue;
    const q = quoteFromSelection(docText, sections, span.start, span.end);
    if ('refused' in q || !inDocument(docText, sections, q)) continue;
    out[s.field] = q;
  }
  return out;
}

// ---- The call ----

const unusable = (message: string) => ({ ok: false as const, reason: 'unusable' as const, message });

/**
 * One reading of an uploaded document's structure: one structured call, asked again (twice at most) while the device finds a
 * problem, each time told what it was; a reply still found wanting is `unusable`. The clearance is checked before anything is sent:
 * a provider or model the learner was not told about throws `NoticeNeeded`, and no call is made. Nothing is stored.
 */
export async function readStructure(
  p: Provider, cleared: Cleared, t: Triage, v: Vocabulary, signal?: AbortSignal,
): Promise<CallResult<StructureReply>> {
  assertCleared(cleared, p, t.id);
  if (!('docText' in t.source)) return unusable('A typed question has no document to read.');
  const { docText, sections } = t.source;
  if (sections.length === 0) return unusable('The document has no sections to read.');
  const parts = { role: ROLE, scenario: structureScenario(docText, sections) };
  return retryWithFindings(
    p,
    { purpose: 'read_structure', ...assemble(parts), schema: structureSchema(sections.map((s) => s.id)), maxTokens: READ_STRUCTURE_MAX_TOKENS, signal },
    parts,
    (r) => structureFindings(r, sections, docText, v),
    wordOf,
  );
}
