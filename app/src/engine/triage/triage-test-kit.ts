// Test support for draft triage, imported by tests only: a draft agreement and a product document in invented words, read into
// sections, and a triage of each kind built on them. Every quote is the document's own text at its own place. Nothing the app
// ships imports it.
import type { DocLine } from '@/doc/types';
import type { Cleared } from './consent';
import { quoteFromSelection, splitSections, type DocQuote, type DocSection } from './sections';
import type { Issue, Triage } from './types';

/** A clearance for a test, made without the notice. Never shipped. */
export const asCleared = (c: { triageId: string; provider: Cleared['provider']; model: string }): Cleared => c as Cleared;

const lines = (texts: string[]): DocLine[] => texts.map((text) => ({ text, page: null, number: null, heading: false }));

const DOC = splitSections(
  lines([
    '1. Services',
    'Northwind Analytics, Inc. ("Provider") will provide the analytics services described in each order form to Harbor Retail LLC ("Customer").',
    '2. Fees',
    'Customer will pay the fees in each order form within thirty days of invoice.',
    '9. Limitation of Liability',
    "Each party's total liability under this Agreement is capped at the fees paid in the twelve months before the claim.",
    '12. Term and Termination',
    'Either party may terminate this Agreement on ninety days written notice.',
  ]),
);
/** A short services agreement between two invented companies, as the reader gives it. */
export const DOC_TEXT: string = DOC.docText;
export const DOC_SECTIONS: DocSection[] = DOC.sections;

const PRD = splitSections(
  lines([
    '1. Overview',
    'Shelf Insights shows Harbor Retail LLC store managers which products shoppers pick up and put back, using in-store cameras.',
    '2. Data',
    'Camera footage is processed on the store server and summaries are sent to Northwind Analytics, Inc. for reporting.',
    '3. Launch',
    'A pilot runs in ten stores in the spring, then every store.',
  ]),
);
/** A short product document in invented words, as the reader gives it. It says nothing about telling shoppers about the cameras. */
export const PRD_TEXT: string = PRD.docText;
export const PRD_SECTIONS: DocSection[] = PRD.sections;

/** The quote of `words` where they first stand in the text; throws when they are not there or cannot be quoted. */
export function quoteOf(docText: string, sections: readonly DocSection[], words: string): DocQuote {
  const at = docText.indexOf(words);
  if (at < 0) throw new Error(`Not in the document: ${words}`);
  const q = quoteFromSelection(docText, sections, at, at + words.length);
  if ('refused' in q) throw new Error(`Cannot quote ${words}: ${q.refused}`);
  return q;
}

/** An issue with nothing decided, tied to whatever `over` gives (a quote by default is not set: give one of quote, fact, gap). */
export const anIssue = (over: Partial<Issue> & Pick<Issue, 'id' | 'title'>): Issue => ({
  area: 'liability',
  quote: null,
  fact: null,
  gap: null,
  call: null,
  reason: '',
  ask: '',
  fallback: '',
  undoable: null,
  undoReason: '',
  specialist: null,
  cost: '',
  habits: [],
  help: [],
  press: null,
  depth: null,
  revisedAfterDepth: false,
  ...over,
});

const CAP = "capped at the fees paid in the twelve months before the claim";
const TERMINATE = 'Either party may terminate this Agreement on ninety days written notice.';

/** A draft agreement mid-sort: read, its deal context given, swept, two issues on the list, one with a call. */
export const TRIAGE: Triage = {
  id: 'tri-draft-1',
  kind: 'draft',
  title: 'Northwind services agreement',
  level: 'guided',
  step: 'sort',
  source: { name: 'northwind-msa.docx', docText: DOC_TEXT, sections: DOC_SECTIONS },
  consent: { provider: 'scripted', model: 'scripted', at: 1_000 },
  reading: {
    agreement: 'A services agreement for analytics services.',
    parties: [
      { name: 'Northwind Analytics, Inc.', role: 'Provider' },
      { name: 'Harbor Retail LLC', role: 'Customer' },
    ],
    parts: [{ title: 'The deal', sections: DOC_SECTIONS.map((s) => s.id) }],
  },
  context: { side: 'customer', sideNote: '', needs: 'Reports every week for the store teams.', value: 'About $80,000 a year.', poles: { stakes: 'high', leverage: 'even' } },
  hidden: {
    areas: [{ id: 'cap', section: DOC_SECTIONS[2].id, kind: 'liability', quote: CAP, why: 'The cap is the one number that decides the exposure.' }],
    answered: { termination: quoteOf(DOC_TEXT, DOC_SECTIONS, TERMINATE) },
    skipped: [],
    dismissed: [],
    chunksRead: 1,
    chunksTotal: 1,
  },
  issues: [
    anIssue({
      id: 'i1',
      title: 'The cap on liability',
      quote: quoteOf(DOC_TEXT, DOC_SECTIONS, CAP),
      call: 'trade',
      reason: 'Twelve months of fees is low for a breach of our data.',
      ask: 'A higher cap for data breaches.',
      fallback: 'Twenty-four months of fees.',
      habits: ['why-now'],
      help: ['nudge'],
    }),
    anIssue({ id: 'i2', title: 'Ending on notice', area: 'term', quote: quoteOf(DOC_TEXT, DOC_SECTIONS, TERMINATE) }),
  ],
  order: ['i1', 'i2'],
  turns: [{ at: 2_000, text: 'What does the cap leave you holding?', kind: 'coach' }],
  sweepDone: true,
  advice: null,
  calls: { read_own: 1 },
  startedAt: 1_000,
  updatedAt: 3_000,
};

const CAMERAS = 'using in-store cameras';
const SENT = 'summaries are sent to Northwind Analytics, Inc. for reporting';

/** A product document mid-sort, with one issue on a passage and one on a gap: the plan says nothing about telling shoppers. */
export const PRODUCT_TRIAGE: Triage = {
  id: 'tri-product-1',
  kind: 'product',
  title: 'Shelf Insights',
  level: 'supported',
  step: 'sort',
  source: { name: 'shelf-insights-prd.pdf', docText: PRD_TEXT, sections: PRD_SECTIONS },
  consent: { provider: 'scripted', model: 'scripted', at: 1_000 },
  reading: { product: 'Shelf analytics from in-store cameras.', parts: [{ title: 'The plan', sections: PRD_SECTIONS.map((s) => s.id) }] },
  context: {
    does: 'Shows store managers what shoppers handle.',
    dataFlow: 'Footage stays on the store server; summaries go to Northwind.',
    users: 'Store managers.',
    aim: 'Better shelf layouts.',
    stage: 'building',
    poles: { reversibility: 'hard' },
    audience: 'consumer',
    sector: 'general',
    sectorNote: '',
    regions: '',
    fromDoc: { does: quoteOf(PRD_TEXT, PRD_SECTIONS, CAMERAS), dataFlow: quoteOf(PRD_TEXT, PRD_SECTIONS, SENT) },
  },
  hidden: { areas: [], answered: {}, skipped: [], dismissed: [], chunksRead: 1, chunksTotal: 1 },
  issues: [
    anIssue({
      id: 'p1',
      title: 'Summaries leave the store',
      area: 'privacy',
      quote: quoteOf(PRD_TEXT, PRD_SECTIONS, SENT),
      call: 'change',
      reason: 'The summaries could still single out a shopper.',
      ask: 'Send only counts per shelf.',
      fallback: 'Send summaries with no time stamps finer than an hour.',
      undoable: false,
      undoReason: 'Data already sent cannot be called back.',
      cost: 'About two weeks of work on the store server.',
    }),
    anIssue({
      id: 'p2',
      title: 'Telling shoppers about the cameras',
      area: 'consumer',
      gap: { topic: 'Telling shoppers about the cameras', question: 'Will shoppers be told the cameras record what they pick up, and where?' },
      call: 'hold',
      reason: 'Shoppers cannot be filmed for this without notice.',
      undoable: false,
      undoReason: 'Footage taken without notice stays taken.',
      specialist: 'Which states need signs at the door?',
      cost: 'Signs in every store before the pilot.',
    }),
  ],
  order: ['p2', 'p1'],
  turns: [],
  sweepDone: true,
  advice: { overall: 'with_changes', text: 'Launch the pilot once the signs are up and only counts leave the store.' },
  calls: {},
  startedAt: 1_000,
  updatedAt: 4_000,
};

/** A typed product-counsel question, read into facts, with one issue on a fact. */
export const QUESTION_TRIAGE: Triage = {
  id: 'tri-question-1',
  kind: 'question',
  title: 'Texting shoppers',
  level: 'independent',
  step: 'sort',
  source: { question: 'Harbor Retail LLC wants to text shoppers a coupon when they walk past a store. Can we launch next month?' },
  consent: { provider: 'scripted', model: 'scripted', at: 1_000 },
  reading: { facts: ['The team wants to text shoppers near a store.', 'Launch is next month.'], restated: 'Can coupon texts to passing shoppers launch next month?' },
  context: {
    does: 'Texts a coupon to shoppers near a store.',
    dataFlow: "Location from the shopper's phone.",
    users: 'Shoppers.',
    aim: 'More store visits.',
    stage: 'about_to_launch',
    poles: {},
    audience: 'consumer',
    sector: 'general',
    sectorNote: '',
    regions: 'United States',
    fromDoc: {},
  },
  hidden: { areas: [], answered: { consent: 'text shoppers a coupon' }, skipped: [], dismissed: [], chunksRead: 0, chunksTotal: 0 },
  issues: [anIssue({ id: 'q1', title: 'Consent to texts', area: 'consumer', fact: 0, call: 'hold', reason: 'Texts sent without consent cannot be unsent.', undoable: false })],
  order: ['q1'],
  turns: [],
  sweepDone: false,
  advice: null,
  calls: {},
  startedAt: 1_000,
  updatedAt: 2_000,
};
