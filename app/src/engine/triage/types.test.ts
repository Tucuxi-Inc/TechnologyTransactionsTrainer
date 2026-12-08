import { expect, test } from 'vitest';
import { inDocument } from './sections';
import { anIssue, DOC_SECTIONS, DOC_TEXT, PRD_SECTIONS, PRD_TEXT, PRODUCT_TRIAGE, QUESTION_TRIAGE, quoteOf, TRIAGE } from './triage-test-kit';
import { ISSUE_TEXT_MAX, ISSUES_MAX, productLens, TriageSchema, type Issue, type Triage } from './types';

const accepts = (t: unknown) => TriageSchema.safeParse(t).success;
const withIssue = (base: Triage, issue: Issue): Triage => ({ ...base, issues: [issue], order: [issue.id] });

test('TriageSchema accepts the test kit\'s TRIAGE and refuses an unknown key', () => {
  for (const t of [TRIAGE, PRODUCT_TRIAGE, QUESTION_TRIAGE]) expect(TriageSchema.safeParse(t).error).toBeUndefined();
  // Strict throughout: at the top, in an issue, in a quote, in the context, in the hidden reading and in the source.
  expect(accepts({ ...TRIAGE, extra: 1 })).toBe(false);
  expect(accepts(withIssue(TRIAGE, { ...TRIAGE.issues[0], extra: 1 } as Issue))).toBe(false);
  expect(accepts(withIssue(TRIAGE, { ...TRIAGE.issues[0], quote: { ...TRIAGE.issues[0].quote!, extra: 1 } as never }))).toBe(false);
  expect(accepts({ ...TRIAGE, context: { ...TRIAGE.context!, extra: 1 } })).toBe(false);
  expect(accepts({ ...PRODUCT_TRIAGE, context: { ...PRODUCT_TRIAGE.context!, extra: 1 } })).toBe(false);
  expect(accepts({ ...TRIAGE, hidden: { ...TRIAGE.hidden, extra: 1 } })).toBe(false);
  expect(accepts({ ...TRIAGE, source: { ...TRIAGE.source, extra: 1 } })).toBe(false);
}); // fails if any part of the schema is z.object (keys dropped) rather than z.strictObject

test("the test kit's quotes are the documents' own text at their own place", () => {
  for (const i of TRIAGE.issues) expect(inDocument(DOC_TEXT, DOC_SECTIONS, i.quote!)).toBe(true);
  expect(inDocument(PRD_TEXT, PRD_SECTIONS, PRODUCT_TRIAGE.issues[0].quote!)).toBe(true);
  expect(() => quoteOf(DOC_TEXT, DOC_SECTIONS, 'Contoso')).toThrow();
});

test('TriageSchema refuses an issue with both a quote and a gap, or with none of quote, fact and gap', () => {
  const quote = quoteOf(PRD_TEXT, PRD_SECTIONS, 'using in-store cameras');
  const gap = { topic: 'Signs at the door', question: 'Where will shoppers see a sign?' };
  const base = { id: 'x', title: 'Signs at the door', area: 'consumer' };
  // One of each is accepted.
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue({ ...base, quote })))).toBe(true);
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue({ ...base, gap })))).toBe(true);
  expect(accepts(withIssue(QUESTION_TRIAGE, anIssue({ ...base, fact: 1 })))).toBe(true);
  // Two, three or none are refused.
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue({ ...base, quote, gap })))).toBe(false);
  expect(accepts(withIssue(QUESTION_TRIAGE, anIssue({ ...base, fact: 0, gap })))).toBe(false);
  expect(accepts(withIssue(QUESTION_TRIAGE, anIssue({ ...base, quote, fact: 0, gap })))).toBe(false);
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue(base)))).toBe(false);
}); // fails if the one-of check is dropped or counts a set field as absent

test("TriageSchema refuses a gap whose title is not its topic, and a fact on anything but a question", () => {
  const gap = { topic: 'Signs at the door', question: 'Where will shoppers see a sign?' };
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue({ id: 'x', title: 'Something else', gap })))).toBe(false);
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue({ id: 'x', title: 'Customer data', fact: 0 })))).toBe(false);
  expect(accepts(withIssue(TRIAGE, anIssue({ id: 'x', title: 'Customer data', fact: 0 })))).toBe(false);
  // A gap's words have their limits.
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue({ id: 'x', title: 'a'.repeat(121), gap: { ...gap, topic: 'a'.repeat(121) } })))).toBe(false);
  expect(accepts(withIssue(PRODUCT_TRIAGE, anIssue({ id: 'x', title: gap.topic, gap: { ...gap, question: 'a'.repeat(301) } })))).toBe(false);
}); // fails if the title check or the question-only check on facts is dropped, or the gap limits are

test('TriageSchema holds at most ISSUES_MAX issues and ISSUE_TEXT_MAX characters of reason, ask, fallback and cost', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ ...TRIAGE.issues[1], id: `i${i}` }));
  expect(ISSUES_MAX).toBe(60);
  expect(ISSUE_TEXT_MAX).toBe(600);
  expect(accepts({ ...TRIAGE, issues: many(ISSUES_MAX) })).toBe(true);
  expect(accepts({ ...TRIAGE, issues: many(ISSUES_MAX + 1) })).toBe(false);
  for (const field of ['reason', 'ask', 'fallback', 'cost'] as const) {
    expect(accepts(withIssue(PRODUCT_TRIAGE, { ...PRODUCT_TRIAGE.issues[0], [field]: 'a'.repeat(ISSUE_TEXT_MAX) })), field).toBe(true);
    expect(accepts(withIssue(PRODUCT_TRIAGE, { ...PRODUCT_TRIAGE.issues[0], [field]: 'a'.repeat(ISSUE_TEXT_MAX + 1) })), field).toBe(false);
  }
}); // fails if a limit is dropped or moved

test('TriageSchema refuses a question kind with an uploaded source, a draft with a typed one, and an over-long sector note', () => {
  expect(accepts({ ...QUESTION_TRIAGE, source: TRIAGE.source })).toBe(false);
  expect(accepts({ ...TRIAGE, source: QUESTION_TRIAGE.source })).toBe(false);
  expect(accepts({ ...PRODUCT_TRIAGE, context: { ...PRODUCT_TRIAGE.context!, sectorNote: 'a'.repeat(121) } })).toBe(false);
  expect(accepts({ ...PRODUCT_TRIAGE, context: { ...PRODUCT_TRIAGE.context!, regions: 'a'.repeat(121) } })).toBe(false);
  expect(accepts({ ...PRODUCT_TRIAGE, context: { ...PRODUCT_TRIAGE.context!, sector: 'space' } })).toBe(false);
});

test('productLens is true for product and question and false for draft', () => {
  expect(productLens({ kind: 'product' })).toBe(true);
  expect(productLens({ kind: 'question' })).toBe(true);
  expect(productLens({ kind: 'draft' })).toBe(false);
}); // fails if a product document is given the draft calls
