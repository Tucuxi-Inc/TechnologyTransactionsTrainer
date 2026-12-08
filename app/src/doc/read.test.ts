// The draft-triage reader (Task 2): PDF and .docx text on the device. The fixtures are made by scripts/make-doc-fixtures.mjs.
import { readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { afterEach, expect, test, vi } from 'vitest';
import { DOC_TEXT_MAX, readDocument } from './read';
import { loadReader } from './load';

// Tests run from app/ (as src/csp.test.ts reads index.html).
const FIXTURES = 'src/doc/fixtures/';

/** A fixture's bytes, under its own name or under `as` (the name a learner's file might carry). */
function fixture(file: string, as: string = file): { name: string; bytes: ArrayBuffer } {
  const b = readFileSync(`${FIXTURES}${file}`);
  return { name: as, bytes: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
}

/** A minimal .docx whose body is these paragraphs of plain text. */
function docxOf(paragraphs: string[]): ArrayBuffer {
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const body = paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${p}</w:t></w:r></w:p>`).join('');
  const zipped = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>${body}</w:body></w:document>`),
  });
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
}

afterEach(() => vi.restoreAllMocks());

test('readDocument takes the text of a PDF with a text layer, page by page', async () => {
  const r = await readDocument(fixture('msa-numbered.pdf'));
  expect(r.ok && r.kind).toBe('pdf');
  expect(r.ok && r.lines.some((l) => l.text.startsWith('9.2 ') && l.page === 3)).toBe(true);
  // Every page's text, in the order the pages give it, and the page count.
  expect(r.ok && r.pages).toBe(3);
  expect(r.ok && r.lines.findIndex((l) => l.text.startsWith('1.1 '))).toBeLessThan(r.ok ? r.lines.findIndex((l) => l.text.startsWith('9.2 ')) : -1);
  expect(r.ok && r.lines.find((l) => l.text.startsWith('5.1 '))?.page).toBe(2);
}); // fails if page numbers are dropped or text order is lost

test('a PDF with no text layer is refused as scanned and holds no text', async () => {
  expect(await readDocument(fixture('scan.pdf'))).toEqual({ ok: false, why: 'scanned' });
}); // fails if the scan threshold is removed

test('readDocument refuses encrypted, corrupt and non-docx files with a reason and no text', async () => {
  expect(await readDocument(fixture('encrypted.pdf'))).toEqual({ ok: false, why: 'encrypted' });
  expect(await readDocument({ name: 'x.pdf', bytes: new Uint8Array([1, 2, 3]).buffer })).toEqual({ ok: false, why: 'unreadable' });
  expect(await readDocument(fixture('old-word.doc', 'draft.docx'))).toEqual({ ok: false, why: 'unreadable' });
  expect(await readDocument(fixture('empty.docx'))).toEqual({ ok: false, why: 'empty' });
  expect(await readDocument({ name: 'a.txt', bytes: new ArrayBuffer(4) })).toEqual({ ok: false, why: 'not_supported' });
}); // Review Focus 3

test('a PDF that starts %PDF- but is cut short is refused as unreadable', async () => {
  const whole = new Uint8Array(fixture('msa-numbered.pdf').bytes);
  expect(await readDocument({ name: 'cut.pdf', bytes: whole.slice(0, 400).buffer })).toEqual({ ok: false, why: 'unreadable' });
}); // fails if a pdf.js error other than a password is passed through or reported as encrypted

test('kind is decided by the bytes, never by the name', async () => {
  const pdfAsDocx = await readDocument(fixture('msa-numbered.pdf', 'agreement.docx'));
  expect(pdfAsDocx.ok && pdfAsDocx.kind).toBe('pdf');
  const docxAsPdf = await readDocument(fixture('msa-autonumber.docx', 'agreement.pdf'));
  expect(docxAsPdf.ok && docxAsPdf.kind).toBe('docx');
  // A zip that is not a Word document is not a .docx, whatever it is called.
  const zip = zipSync({ 'notes.txt': strToU8('Harbor Retail LLC pilot notes') });
  expect(await readDocument({ name: 'notes.docx', bytes: zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer })).toEqual({
    ok: false,
    why: 'unreadable',
  });
}); // fails if the name's extension picks the reader

test('readDocx numbers sections from w:numPr decimal lists as Word shows them', async () => {
  const r = await readDocument(fixture('msa-autonumber.docx'));
  expect(r.ok && r.lines.filter((l) => l.number).map((l) => l.number)).toEqual(['1', '1.1', '1.2', '2', '2.1']);
}); // Review Focus 1; fails if numbering.xml is ignored

test('readDocx keeps the number apart from the text, gives bullets and letters no number, and marks headings', async () => {
  const r = await readDocument(fixture('msa-autonumber.docx'));
  if (!r.ok) throw new Error(`not read: ${r.why}`);
  const line = (start: string) => r.lines.find((l) => l.text.startsWith(start));
  // The runs of one paragraph make one line, and the number Word shows is not in the text.
  expect(line('"Services" means')).toMatchObject({ text: '"Services" means the analytics services described in an Order Form.', number: '1.1', page: null });
  // A lettered level of the clause list, a bullet and a lettered list: no clause number, never a guessed one.
  expect(line('Customer Data includes weekly sales files')?.number).toBeNull();
  expect(line('Services include dashboards')?.number).toBeNull();
  expect(line('Services include scheduled reports')?.number).toBeNull();
  // A heading style, and a bold whole line, are headings; body text is not.
  expect(line('Definitions')?.heading).toBe(true);
  expect(line('Master Services Agreement')?.heading).toBe(true);
  expect(line('Schedule A')).toMatchObject({ heading: true, number: null });
  expect(line('Customer will pay')?.heading).toBe(false);
  expect(r.pages).toBeNull();
  expect(r.name).toBe('msa-autonumber.docx');
}); // fails if bullets or letters are numbered, or the runs are split into lines

test('text over DOC_TEXT_MAX is refused as too_long', async () => {
  const para = 'Harbor Retail LLC will pay Northwind Analytics, Inc. the fees in the Order Form. '.repeat(50);
  const count = Math.ceil(DOC_TEXT_MAX / para.trim().length) + 1;
  expect(await readDocument({ name: 'long.docx', bytes: docxOf(Array.from({ length: count }, () => para)) })).toEqual({ ok: false, why: 'too_long' });
  // Just under the limit is read.
  const under = await readDocument({ name: 'ok.docx', bytes: docxOf(Array.from({ length: count - 3 }, () => para)) });
  expect(under.ok).toBe(true);
});

test('readDocument makes no network request', async () => {
  const f = vi.spyOn(globalThis, 'fetch');
  await readDocument(fixture('msa-numbered.pdf'));
  await readDocument(fixture('msa-autonumber.docx'));
  expect(f).not.toHaveBeenCalled();
});

test('loadReader gives the reader by a dynamic import', async () => {
  const reader = await loadReader();
  expect(reader.readDocument).toBe(readDocument);
  expect(reader.DOC_TEXT_MAX).toBe(300_000);
});

test('a PDF line is a heading when it is short and wholly bold; body lines and long bold lines are not', async () => {
  const r = await readDocument(fixture('product-brief.pdf'));
  if (!r.ok) throw new Error('product-brief.pdf was refused');
  const line = (start: string) => r.lines.find((l) => l.text.startsWith(start));
  for (const h of ['Harbor Retail Loyalty Program Brief', 'Purpose', 'Data We Collect']) expect(line(h)?.heading).toBe(true);
  for (const b of ['This brief describes', 'Members earn points', 'The program stores', 'Members may ask']) expect(line(b)?.heading).toBe(false);
  // Bold, but 120 characters or more: a sentence, not a heading.
  const long = line('Harbor Retail LLC reserves');
  expect(long && long.text.length).toBeGreaterThanOrEqual(120);
  expect(long?.heading).toBe(false);
}); // fails if bold is not read, or a long bold line is marked, or regular text is
