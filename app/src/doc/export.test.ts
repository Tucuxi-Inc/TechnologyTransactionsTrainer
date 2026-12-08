// The issues list's export (draft triage, Task 14): Markdown and a Word document, made on the device from the learner's own
// calls. The tests read what a reader of each file would read: the Markdown's table, unescaped, and the .docx unzipped and parsed.
import { unzipSync, strFromU8 } from 'fflate';
import { inDocument } from '@/engine/triage/sections';
import { anIssue, DOC_SECTIONS, DOC_TEXT, PRODUCT_TRIAGE, QUESTION_TRIAGE, quoteOf, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Issue, Triage } from '@/engine/triage/types';
import { issuesDocx } from './export-docx';
import { exportName, issuesMarkdown, type ExportLabels } from './export-md';

const LABELS: ExportLabels = {
  heading: 'Issues list',
  rank: '#',
  clause: 'Clause',
  call: 'Call',
  reason: 'Reason',
  ask: 'Ask',
  fallback: 'Fallback',
  change: 'The change',
  alternative: 'The alternative that meets the goal',
  undoable: 'Can it be undone?',
  cost: 'What it costs the team',
  specialist: 'Specialist',
  overall: 'Overall advice',
  notAddressed: 'Not addressed in the document',
  questionForTeam: 'Question for the team',
  questionForOtherSide: 'Question for the other side',
  yes: 'Yes',
  no: 'No',
  calls: { fight: 'Fight', trade: 'Trade', accept: 'Accept', let_go: 'Let go', fine: 'Fine as is', change: 'Change', after_launch: 'After launch', hold: 'Hold' },
  advice: { as_envisioned: 'Launch as envisioned', with_changes: 'Launch with changes', not_yet: 'Not yet' },
};

const FEES = 'Customer will pay the fees in each order form within thirty days of invoice.';

/** Issue A: the learner's cap issue. Issue B: ending on notice, with a reason, put first by the learner. */
const ISSUE_A: Issue = { ...TRIAGE.issues[0], press: { question: 'What would you give up for a higher cap?', weighs: 'The deal value against the exposure.', reply: null, at: 2_500 } };
const ISSUE_B: Issue = { ...TRIAGE.issues[1], call: 'accept', reason: 'Ninety days is enough to move to another provider.' };

/** A draft triage whose hidden reading flags a passage the learner did not quote, with mentor turns and a press. */
const TRIAGE_WITH_HIDDEN: Triage = {
  ...TRIAGE,
  hidden: {
    ...TRIAGE.hidden,
    areas: [
      ...TRIAGE.hidden.areas.map((a) => ({ ...a, quote: FEES, why: 'Thirty days is short for a retailer’s payables cycle.' })),
      { id: 'svc', section: DOC_SECTIONS[0].id, kind: 'scope', quote: 'the analytics services described in each order form', why: 'Scope lives in order forms not yet seen.' },
    ],
  },
  issues: [ISSUE_A, ISSUE_B],
  order: [ISSUE_B.id, ISSUE_A.id],
  turns: [
    ...TRIAGE.turns,
    { at: 2_400, text: 'Who carries the loss if the data leaks?', kind: 'coach', target: 'area:cap' },
    { at: 2_500, text: 'What would you give up for a higher cap?', kind: 'press' },
  ],
};

/** A Markdown backslash escape or the line break the export writes, undone. */
const unescape = (s: string): string => s.replace(/\\(.)|<br>/g, (_m, c: string | undefined) => c ?? '\n');

/** The Markdown's table: each row's cells, unescaped (header first, the separator row dropped). */
function mdRows(md: string): string[][] {
  return md
    .split('\n')
    .filter((l) => l.startsWith('|') && !/^\|( *-+ *\|)+$/.test(l))
    .map((l) => l.slice(1, -1).split(/(?<!\\)\|/).map((c) => unescape(c.trim())));
}

/** The Markdown's blocks (paragraphs, the heading, the table), split at blank lines. */
const mdBlocks = (md: string): string[] => md.trim().split(/\n{2,}/);

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** The paragraph's or cell's text as Word shows it: its runs' text, with each line break a newline. */
function wText(el: Element): string {
  let out = '';
  for (const node of Array.from(el.getElementsByTagNameNS(W, '*'))) {
    if (node.localName === 't') out += node.textContent ?? '';
    else if (node.localName === 'br') out += '\n';
  }
  return out;
}

function docxParts(t: Triage, line: string): { files: string[]; doc: Document; xml: string } {
  const files = unzipSync(issuesDocx(t, LABELS, line));
  const xml = strFromU8(files['word/document.xml']);
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  return { files: Object.keys(files).sort(), doc, xml };
}

const docxRows = (doc: Document): string[][] =>
  Array.from(doc.getElementsByTagNameNS(W, 'tr')).map((tr) => Array.from(tr.getElementsByTagNameNS(W, 'tc')).map(wText));

/** The body's own paragraphs, in order (a table cell's paragraphs are not the body's). */
function bodyParagraphs(doc: Document): Element[] {
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  return Array.from(body.children).filter((c) => c.namespaceURI === W && c.localName === 'p');
}

test("the issues list holds only the learner's calls, in their order, and nothing of the hidden reading or the mentor", () => {
  const md = issuesMarkdown(TRIAGE_WITH_HIDDEN, LABELS, 'LINE');
  const plain = unescape(md);
  for (const a of TRIAGE_WITH_HIDDEN.hidden.areas) {
    expect(plain).not.toContain(a.why);
    expect(plain).not.toContain(a.quote);
  }
  for (const t of TRIAGE_WITH_HIDDEN.turns) expect(plain).not.toContain(t.text);
  expect(plain).not.toContain(ISSUE_A.press!.question);
  expect(plain).not.toContain(ISSUE_A.press!.weighs);
  // Order is the learner's: B was put first, and the ranks follow it.
  expect(plain.indexOf(ISSUE_B.reason)).toBeGreaterThan(0);
  expect(plain.indexOf(ISSUE_B.reason)).toBeLessThan(plain.indexOf(ISSUE_A.reason));
  const rows = mdRows(md);
  expect(rows.map((r) => r[0])).toEqual([LABELS.rank, '1', '2']);
  expect(rows[1]).toContain(LABELS.calls.accept);
  expect(rows[2]).toEqual(expect.arrayContaining([LABELS.calls.trade, ISSUE_A.reason, ISSUE_A.ask, ISSUE_A.fallback]));
  // The same of the Word document.
  const { xml, doc } = docxParts(TRIAGE_WITH_HIDDEN, 'LINE');
  const text = docxRows(doc).flat().join('\n') + bodyParagraphs(doc).map(wText).join('\n');
  for (const a of TRIAGE_WITH_HIDDEN.hidden.areas) {
    expect(text).not.toContain(a.why);
    expect(text).not.toContain(a.quote);
  }
  for (const t of TRIAGE_WITH_HIDDEN.turns) expect(text).not.toContain(t.text);
  expect(xml).not.toContain('higher cap?');
});

test("every clause quote in the export is the document's text", () => {
  // Each clause cell's quotation is the document's own words, and each issue's quote is where it says it is.
  const tampered: Triage = {
    ...TRIAGE,
    issues: [
      TRIAGE.issues[0],
      // A quote whose words were changed after it was taken: not the document's text, so it is not exported as a quotation.
      { ...TRIAGE.issues[1], quote: { ...TRIAGE.issues[1].quote!, text: 'Either party may terminate this Agreement at any time without notice.' } },
    ],
  };
  const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
  for (const t of [TRIAGE, TRIAGE_WITH_HIDDEN, tampered]) {
    const md = issuesMarkdown(t, LABELS, 'LINE');
    const clauses = mdRows(md).slice(1).map((r) => r[1]);
    expect(clauses).toHaveLength(t.issues.length);
    const docClauses = docxRows(docxParts(t, 'LINE').doc).slice(1).map((r) => r[1]);
    expect(docClauses).toEqual(clauses);
    for (const c of clauses) {
      for (const m of c.matchAll(/“([^”]*)”/g)) expect(squash(DOC_TEXT)).toContain(squash(m[1]));
    }
    for (const issue of t.issues) {
      if (issue.quote === null) continue;
      if (inDocument(DOC_TEXT, DOC_SECTIONS, issue.quote)) expect(clauses.some((c) => c.endsWith(`“${issue.quote!.text}”`))).toBe(true);
      else expect(clauses.join('\n')).not.toContain(issue.quote.text);
    }
  }
  // The clause number is the section's, then the quote in quotation marks.
  const clauses = mdRows(issuesMarkdown(TRIAGE, LABELS, 'LINE')).slice(1).map((r) => r[1]);
  expect(clauses).toEqual([`9 “${TRIAGE.issues[0].quote!.text}”`, `12 “${TRIAGE.issues[1].quote!.text}”`]);
  // The tampered quote keeps its section number and loses its words.
  expect(mdRows(issuesMarkdown(tampered, LABELS, 'LINE'))[2][1]).toBe('12');
});

test('the .docx unzips to a document.xml holding the same rows as the markdown, XML-escaped', () => {
  const awkward: Triage = {
    ...TRIAGE,
    issues: [
      { ...TRIAGE.issues[0], reason: 'Fees < $10 & a cap | "low" *really* [see] `x` \\ _y_\nA second line.', ask: '<w:t>not markup</w:t>' },
      TRIAGE.issues[1],
    ],
  };
  for (const t of [TRIAGE, awkward, PRODUCT_TRIAGE, QUESTION_TRIAGE]) {
    const md = issuesMarkdown(t, LABELS, 'LINE');
    const { files, doc } = docxParts(t, 'LINE');
    expect(files).toEqual(['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
    expect(doc.getElementsByTagNameNS(W, 'tbl')).toHaveLength(1);
    expect(docxRows(doc)).toEqual(mdRows(md));
  }
  const { xml, doc } = docxParts(awkward, 'LINE');
  expect(xml).toContain('Fees &lt; $10 &amp; a cap');
  expect(xml).toContain('&lt;w:t&gt;not markup&lt;/w:t&gt;');
  const row = docxRows(doc)[1];
  expect(row).toContain(awkward.issues[0].reason);
  expect(row).toContain(awkward.issues[0].ask);
  // The Markdown keeps the text a reader sees: the pipe does not split the cell, and the line break stays inside it.
  const mdRow = mdRows(issuesMarkdown(awkward, LABELS, 'LINE'))[1];
  expect(mdRow).toHaveLength(mdRows(issuesMarkdown(awkward, LABELS, 'LINE'))[0].length);
  expect(mdRow).toContain(awkward.issues[0].reason);
  // The package names its main part, and the main part is Word's.
  const files = unzipSync(issuesDocx(TRIAGE, LABELS, 'LINE'));
  expect(strFromU8(files['_rels/.rels'])).toContain('Target="word/document.xml"');
  expect(strFromU8(files['[Content_Types].xml'])).toContain(
    'PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"',
  );
});

test('the export line is the last paragraph of both formats', () => {
  const line = "Your own triage <made in training> & not legal advice [draft] | *T3*";
  for (const t of [TRIAGE, PRODUCT_TRIAGE, QUESTION_TRIAGE]) {
    const blocks = mdBlocks(issuesMarkdown(t, LABELS, line));
    expect(unescape(blocks[blocks.length - 1])).toBe(line);
    expect(blocks.filter((b) => unescape(b).includes(line))).toHaveLength(1);
    const ps = bodyParagraphs(docxParts(t, line).doc);
    expect(wText(ps[ps.length - 1])).toBe(line);
  }
});

test("a gap row says it is not addressed in the document, carries the learner's question, and holds no quote", () => {
  // The product lens: the question is for the team.
  const md = issuesMarkdown(PRODUCT_TRIAGE, LABELS, 'LINE');
  const rows = mdRows(md);
  const gap = PRODUCT_TRIAGE.issues.find((i) => i.gap !== null)!;
  const qCol = rows[0].indexOf(LABELS.questionForTeam);
  expect(qCol).toBeGreaterThan(0);
  expect(rows[0]).not.toContain(LABELS.questionForOtherSide);
  const gapRow = rows[1 + PRODUCT_TRIAGE.order.indexOf(gap.id)];
  expect(gapRow[1]).toBe(`${LABELS.notAddressed}: ${gap.gap!.topic}`);
  expect(gapRow[1]).not.toMatch(/[“”"]/);
  expect(gapRow[qCol]).toBe(gap.gap!.question);
  // A row on a passage has no question.
  const passageRow = rows[1 + PRODUCT_TRIAGE.order.indexOf('p1')];
  expect(passageRow[qCol]).toBe('');
  expect(docxRows(docxParts(PRODUCT_TRIAGE, 'LINE').doc)).toEqual(rows);

  // A draft: the question is for the other side.
  const draftGap = anIssue({ id: 'g1', title: 'Service levels', area: 'scope', gap: { topic: 'Service levels', question: 'What uptime will you commit to, and what if you miss it?' }, call: 'fight' });
  const draft: Triage = { ...TRIAGE, issues: [...TRIAGE.issues, draftGap], order: ['g1', ...TRIAGE.order] };
  const dRows = mdRows(issuesMarkdown(draft, LABELS, 'LINE'));
  const dCol = dRows[0].indexOf(LABELS.questionForOtherSide);
  expect(dCol).toBeGreaterThan(0);
  expect(dRows[0]).not.toContain(LABELS.questionForTeam);
  expect(dRows[1][1]).toBe(`${LABELS.notAddressed}: Service levels`);
  expect(dRows[1][dCol]).toBe(draftGap.gap!.question);
  // A list with no gap has no question column.
  expect(mdRows(issuesMarkdown(TRIAGE, LABELS, 'LINE'))[0]).not.toContain(LABELS.questionForOtherSide);
});

test("a product document's list has the overall advice at the top and each row's cost and alternative", () => {
  const md = issuesMarkdown(PRODUCT_TRIAGE, LABELS, 'LINE');
  const plain = unescape(md);
  const advice = PRODUCT_TRIAGE.advice!;
  const blocks = mdBlocks(md);
  const table = blocks.findIndex((b) => b.startsWith('|'));
  const top = blocks.slice(0, table).map(unescape).join('\n');
  expect(top).toContain(advice.text);
  expect(top).toContain(LABELS.advice[advice.overall]);
  expect(plain.indexOf(advice.text)).toBeLessThan(plain.indexOf(LABELS.rank + ' |'));
  const rows = mdRows(md);
  const col = (label: string) => rows[0].indexOf(label);
  for (const label of [LABELS.change, LABELS.alternative, LABELS.undoable, LABELS.cost, LABELS.specialist]) expect(col(label), label).toBeGreaterThan(0);
  expect(rows[0]).not.toContain(LABELS.ask);
  PRODUCT_TRIAGE.order.forEach((id, i) => {
    const issue = PRODUCT_TRIAGE.issues.find((x) => x.id === id)!;
    const row = rows[1 + i];
    expect(row[col(LABELS.cost)]).toBe(issue.cost);
    expect(row[col(LABELS.alternative)]).toBe(issue.fallback);
    expect(row[col(LABELS.change)]).toBe(issue.ask);
    expect(row[col(LABELS.specialist)]).toBe(issue.specialist ?? '');
    expect(row[col(LABELS.undoable)]).toBe([issue.undoable === null ? '' : issue.undoable ? LABELS.yes : LABELS.no, issue.undoReason].filter(Boolean).join('. '));
    expect(row[col(LABELS.call)]).toBe(LABELS.calls[issue.call!]);
  });
  // The same in the Word document: the advice is the body's first paragraph after the heading, before the table.
  const { doc } = docxParts(PRODUCT_TRIAGE, 'LINE');
  const body = doc.getElementsByTagNameNS(W, 'body')[0];
  const kids = Array.from(body.children);
  const tbl = kids.findIndex((k) => k.localName === 'tbl');
  expect(kids.slice(0, tbl).map(wText).join('\n')).toContain(advice.text);

  // A question is product-lens too: its row's clause is the fact, and it has the product columns.
  const q = mdRows(issuesMarkdown(QUESTION_TRIAGE, LABELS, 'LINE'));
  const facts = (QUESTION_TRIAGE.reading as { facts: string[] }).facts;
  expect(q[1][1]).toBe(facts[0]);
  expect(q[0]).toContain(LABELS.cost);
  // A draft has neither the advice nor the product columns, even with advice on its record.
  const draft = issuesMarkdown({ ...TRIAGE, advice: { overall: 'not_yet', text: 'Hold off.' } }, LABELS, 'LINE');
  expect(unescape(draft)).not.toContain('Hold off.');
  expect(unescape(draft)).not.toContain(LABELS.overall);
  for (const label of [LABELS.change, LABELS.alternative, LABELS.undoable, LABELS.cost, LABELS.specialist]) expect(mdRows(draft)[0]).not.toContain(label);
});

/**
 * The child sequence the WordprocessingML schema (ECMA-376 Part 1, wml.xsd) gives each container the export writes. Word checks
 * the order inside property containers and refuses or "repairs" a file that breaks it; DOMParser and LibreOffice do not, so the
 * order is checked here. Only the elements of each sequence that are in use or near them are listed: a child not listed fails.
 */
const SCHEMA_ORDER: Record<string, string[]> = {
  // CT_TblPr
  tblPr: ['tblStyle', 'tblpPr', 'tblOverlap', 'bidiVisual', 'tblStyleRowBandSize', 'tblStyleColBandSize', 'tblW', 'jc', 'tblCellSpacing', 'tblInd', 'tblBorders', 'shd', 'tblLayout', 'tblCellMar', 'tblLook'],
  // CT_TblBorders
  tblBorders: ['top', 'start', 'left', 'bottom', 'end', 'right', 'insideH', 'insideV'],
  // CT_RPr (EG_RPrBase)
  rPr: ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'],
  // CT_TrPr (a choice in the schema; held to its listed order here all the same)
  trPr: ['cnfStyle', 'divId', 'gridBefore', 'gridAfter', 'wBefore', 'wAfter', 'cantSplit', 'trHeight', 'tblHeader', 'tblCellSpacing', 'jc', 'hidden'],
  // CT_TcPr
  tcPr: ['cnfStyle', 'tcW', 'gridSpan', 'hMerge', 'vMerge', 'tcBorders', 'shd', 'noWrap', 'tcMar', 'textDirection', 'tcFitText', 'vAlign', 'hideMark'],
  // CT_SectPr
  sectPr: ['headerReference', 'footerReference', 'footnotePr', 'endnotePr', 'type', 'pgSz', 'pgMar', 'paperSrc', 'pgBorders', 'lnNumType', 'pgNumType', 'cols', 'formProt', 'vAlign', 'noEndnote', 'titlePg', 'textDirection', 'bidi', 'rtlGutter', 'docGrid'],
  // Containers whose properties come first.
  tbl: ['tblPr', 'tblGrid', 'tr'],
  tr: ['tblPrEx', 'trPr', 'tc'],
  tc: ['tcPr', 'p'],
  p: ['pPr', 'r'],
  r: ['rPr', 'br', 't'],
};

test("every property container in the .docx holds its children in the schema's order", () => {
  for (const t of [TRIAGE, PRODUCT_TRIAGE, QUESTION_TRIAGE]) {
    const { doc } = docxParts(t, 'LINE');
    const seen = new Set<string>();
    for (const el of Array.from(doc.getElementsByTagNameNS(W, '*'))) {
      const order = SCHEMA_ORDER[el.localName];
      if (!order) continue;
      seen.add(el.localName);
      const kids = Array.from(el.children).map((c) => c.localName);
      for (const k of kids) expect(order, `w:${k} in w:${el.localName}`).toContain(k);
      const at = kids.map((k) => order.indexOf(k));
      // A w:r may hold a w:br and a w:t in either order after its w:rPr; every other sequence is non-decreasing.
      const ranks = el.localName === 'r' ? at.map((i) => Math.min(i, 1)) : at;
      expect(ranks, `w:${el.localName}: ${kids.join(', ')}`).toEqual([...ranks].sort((a, b) => a - b));
    }
    expect([...seen].sort()).toEqual(['p', 'r', 'rPr', 'sectPr', 'tbl', 'tblBorders', 'tblPr', 'tc', 'tcPr', 'tr', 'trPr']);
    // The body's last child is its w:sectPr.
    const body = doc.getElementsByTagNameNS(W, 'body')[0];
    expect(body.lastElementChild?.localName).toBe('sectPr');
  }
});

test('the file name is the date only, never the document name', () => {
  const now = new Date(2026, 11, 7, 23, 30);
  expect(exportName(TRIAGE, 'md', now)).toBe('issues-list-2026-12-07.md');
  expect(exportName(PRODUCT_TRIAGE, 'docx', now)).toBe('issues-list-2026-12-07.docx');
  expect(exportName(TRIAGE, 'docx', new Date(2027, 0, 3))).toBe('issues-list-2027-01-03.docx');
});

test('the clause of an unnumbered section is its quote alone', () => {
  const unnumbered = DOC_SECTIONS.map((s) => ({ ...s, number: null }));
  const t: Triage = { ...TRIAGE, source: { name: 'letter.docx', docText: DOC_TEXT, sections: unnumbered }, issues: [{ ...TRIAGE.issues[0], quote: quoteOf(DOC_TEXT, unnumbered, FEES) }], order: ['i1'] };
  expect(mdRows(issuesMarkdown(t, LABELS, 'LINE'))[1][1]).toBe(`“${FEES}”`);
});
