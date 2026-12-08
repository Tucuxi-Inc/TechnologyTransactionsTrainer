import { expect, test } from 'vitest';
import type { DocLine } from '../../doc/types';
import { SLOTS, CHARS_PER_TOKEN } from '../budget';
import type { DocSection } from './sections';
import { chunkSections, inDocument, QUOTE_MAX, quoteFromSelection, splitSections } from './sections';

const lines = (texts: string[], extra: Partial<DocLine> = {}): DocLine[] => texts.map((text) => ({ text, page: null, number: null, heading: false, ...extra }));
const pages = (...ps: string[][]): DocLine[] => ps.flatMap((p, i) => p.map((text) => ({ text, page: i + 1, number: null, heading: false })));

const LETTER_AGREEMENT = [
  'Dear Ms. Alvarez, this letter sets out the terms on which Harbor Retail LLC will pilot the analytics services.',
  'Northwind Analytics, Inc. will provide the pilot for ninety days at no charge.',
  'Either party may end the pilot by writing to the other.',
];
const LONG_MSA = [
  ...Array.from({ length: 12 }, (_, i) => [`${i + 1}. Heading number ${i + 1}`, ...Array.from({ length: 30 }, (_, j) => `Body line ${j} of section ${i + 1}: Provider will provide the Services in accordance with this Agreement.`)]).flat(),
  `13. Final ${'x'.repeat(6000)}`,
];
const whole = (text: string, id: string): DocSection[] => [{ id, number: null, heading: 'h', text, start: 0, end: text.length }];
const DOC = 'The parties agree as follows. 9.2 Cap. Each party’s liability is capped at 12 months of fees paid under this Agreement.';

test('splitSections cuts at the document’s own numbers and keeps them', () => {
  const { sections } = splitSections(lines(['1. Definitions', 'a', '9. Limitation of Liability', '9.2 Cap. Each party…']));
  expect(sections.map((s) => s.number)).toEqual(['1', '9', '9.2']);
  expect(sections.map((s) => s.id)).toEqual(['s1', 's2', 's3']);
}); // fails if numbers are renumbered or dropped

test('splitSections gives each section its own text at its own offsets in docText', () => {
  const { docText, sections } = splitSections(lines(['1. Definitions', 'a body line', '2. Fees', 'pay (a) monthly']));
  expect(sections.every((s) => docText.slice(s.start, s.end) === s.text)).toBe(true);
  expect(sections[0].text).toBe('1. Definitions\na body line');
  // (a) lines, and lines that only look like (i), stay inside their section.
  const two = splitSections(lines(['1. Terms', '(a) first', '(i) second']));
  expect(two.sections).toHaveLength(1);
});

test('splitSections takes a Word list number from the line and a heading style as a heading', () => {
  const { sections } = splitSections([
    { text: 'Definitions', page: null, number: '1', heading: true },
    { text: 'body', page: null, number: null, heading: false },
    { text: 'Schedule A', page: null, number: null, heading: true },
    { text: 'more body', page: null, number: null, heading: false },
  ]);
  expect(sections.map((s) => [s.number, s.heading])).toEqual([['1', 'Definitions'], [null, 'Schedule A']]);
});

test('splitSections drops lines repeated on three or more pages', () => {
  const { docText } = splitSections(pages(['CONFIDENTIAL', 'Page 1 of 3', 'body one'], ['CONFIDENTIAL', 'Page 2 of 3', 'body two'], ['CONFIDENTIAL', 'Page 3 of 3', 'body three']));
  expect(docText).not.toMatch(/CONFIDENTIAL|Page \d of 3/);
  expect(docText).toMatch(/body one[\s\S]*body two[\s\S]*body three/);
}); // Review Focus 2

test('splitSections keeps a line found on only two pages, and clause markers that repeat', () => {
  const { docText } = splitSections(pages(['Initials', 'a'], ['Initials', 'b'], ['c']));
  expect(docText).toContain('Initials');
  const markers = splitSections(pages(['1.', 'x'], ['2.', 'y'], ['3.', 'z']));
  expect(markers.docText).toContain('1.');
});

test('splitSections on unnumbered text gives parts with number null and never a made-up number', () => {
  const { sections } = splitSections(lines(LETTER_AGREEMENT));
  expect(sections.every((s) => s.number === null)).toBe(true);
  expect(sections[0].heading).toBe(LETTER_AGREEMENT[0].slice(0, 60));
}); // Review Focus 5

test('splitSections splits an unnumbered document at its own headings (PDF bold lines)', () => {
  const { sections } = splitSections([
    { text: 'Purpose', page: 1, number: null, heading: true },
    { text: 'Members earn points.', page: 1, number: null, heading: false },
    { text: 'Data We Collect', page: 1, number: null, heading: true },
    { text: 'Name and email.', page: 1, number: null, heading: false },
  ]);
  expect(sections.map((s) => [s.number, s.heading])).toEqual([[null, 'Purpose'], [null, 'Data We Collect']]);
});

test('a heading-flagged line of 120 characters or more is body text', () => {
  const long = 'H'.repeat(120);
  expect(splitSections([...lines(['Purpose'], { heading: true }), ...lines([long], { heading: true })]).sections).toHaveLength(1);
});

test('every chunk fits the scenario slot and no section text is lost', () => {
  const { sections } = splitSections(lines(LONG_MSA));
  const chunks = chunkSections(sections);
  expect(chunks.every((c) => c.reduce((n, s) => n + s.text.length + s.heading.length + 8, 0) <= SLOTS.scenario * CHARS_PER_TOKEN)).toBe(true);
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.flat().map((s) => s.text).join('')).toBe(sections.map((s) => s.text).join(''));
});

test('a section longer than the limit is split into lettered parts that keep its number and place', () => {
  const { docText, sections } = splitSections(lines(LONG_MSA));
  const parts = chunkSections(sections).flat().filter((s) => s.id.startsWith('s13'));
  expect(parts.map((p) => p.id).slice(0, 2)).toEqual(['s13a', 's13b']);
  expect(parts.every((p) => p.number === '13' && docText.slice(p.start, p.end) === p.text)).toBe(true);
  expect(parts.length).toBeGreaterThan(1);
});

test('chunkSections splits at paragraph boundaries when it can', () => {
  const body = Array.from({ length: 10 }, (_, i) => `Paragraph ${i}: ${'w'.repeat(100)}`);
  const { sections } = splitSections(lines(['1. Terms', ...body]));
  const parts = chunkSections(sections, 400).flat();
  expect(parts.length).toBeGreaterThan(1);
  expect(parts.every((p) => p.text.endsWith('\n') || p === parts[parts.length - 1])).toBe(true);
  expect(parts.map((p) => p.text).join('')).toBe(sections[0].text);
});

test('inDocument refuses a quote that is not the text at its place', () => {
  expect(inDocument(DOC, whole(DOC, 's2'), { sectionId: 's2', start: 10, end: 30, text: DOC.slice(10, 30) })).toBe(true);
  expect(inDocument(DOC, whole(DOC, 's2'), { sectionId: 's2', start: 10, end: 30, text: 'cap at 2x fees paid' })).toBe(false);
});

test('inDocument ignores runs of white space but not other differences, and refuses out-of-range or empty quotes', () => {
  const doc = 'a  b\nc d';
  expect(inDocument(doc, whole(doc, 's1'), { sectionId: 's1', start: 0, end: 8, text: 'a b c d' })).toBe(true);
  expect(inDocument(doc, whole(doc, 's1'), { sectionId: 's1', start: 0, end: 8, text: 'a b c e' })).toBe(false);
  expect(inDocument(doc, whole(doc, 's1'), { sectionId: 's1', start: 0, end: 99, text: 'a b c d' })).toBe(false);
  expect(inDocument(doc, whole(doc, 's1'), { sectionId: 's1', start: 3, end: 3, text: '' })).toBe(false);
  expect(inDocument(doc, whole(doc, 's1'), { sectionId: 's1', start: -1, end: 3, text: 'a b' })).toBe(false);
});

test('quoteFromSelection gives the section and text of a selection inside one section', () => {
  const { docText, sections } = splitSections(lines(['1. Terms', 'Provider will provide the Services.', '2. Fees', 'Customer will pay.']));
  const at = docText.indexOf('Customer will pay');
  const q = quoteFromSelection(docText, sections, at, at + 'Customer will pay'.length);
  expect(q).toEqual({ sectionId: 's2', start: at, end: at + 17, text: 'Customer will pay' });
  expect('refused' in q ? false : inDocument(docText, sections, q)).toBe(true);
});

test('quoteFromSelection refuses a selection across two sections or over QUOTE_MAX, or empty', () => {
  const { docText, sections } = splitSections(lines(['1. Terms', 'one two', '2. Fees', 'three four', `3. Long ${'y'.repeat(QUOTE_MAX + 50)}`]));
  expect(QUOTE_MAX).toBe(300);
  const a = docText.indexOf('two');
  const b = docText.indexOf('three') + 5;
  expect(quoteFromSelection(docText, sections, a, b)).toEqual({ refused: 'across_sections' });
  const l = docText.indexOf('3. Long');
  expect(quoteFromSelection(docText, sections, l, docText.length)).toEqual({ refused: 'too_long' });
  expect(quoteFromSelection(docText, sections, l, l + QUOTE_MAX)).not.toHaveProperty('refused');
  expect(quoteFromSelection(docText, sections, a, a)).toEqual({ refused: 'empty' });
  expect(quoteFromSelection(docText, sections, a - 1, a)).toEqual({ refused: 'empty' }); // only white space
});

test('inDocument refuses a quote outside the section it names, or longer than QUOTE_MAX', () => {
  const { docText, sections } = splitSections(lines(['1. Terms', 'one two', '2. Fees', `three ${'y'.repeat(QUOTE_MAX + 20)}`]));
  const at = docText.indexOf('one two');
  expect(inDocument(docText, sections, { sectionId: 's1', start: at, end: at + 7, text: 'one two' })).toBe(true);
  expect(inDocument(docText, sections, { sectionId: 's2', start: at, end: at + 7, text: 'one two' })).toBe(false);
  const l = docText.indexOf('three');
  const text = docText.slice(l, l + QUOTE_MAX + 1);
  expect(inDocument(docText, sections, { sectionId: 's2', start: l, end: l + QUOTE_MAX + 1, text })).toBe(false);
  expect(inDocument(docText, sections, { sectionId: 's2', start: l, end: l + QUOTE_MAX, text: text.slice(0, QUOTE_MAX) })).toBe(true);
});

test('a line that opens with a number a sentence begins with stays in its section', () => {
  const body = ['30 days after notice, the Customer may end this Agreement.', '12 months of fees are payable.', '2024 renewal terms apply.', 'Section 5 of this Agreement governs.', 'LLC. Harbor Retail will pay.', 'CIVIL. Another wrapped line.'];
  const { sections } = splitSections(lines(['9. Limitation of Liability', ...body]));
  expect(sections).toHaveLength(1);
  expect(sections[0].number).toBe('9');
});

test('a clause number followed by a capital starts a section, in the document’s own form', () => {
  const { sections } = splitSections(lines(['body', '9. Limitation', 'x', '9.2 Cap. Each party', 'x', 'Section 9 Limitation', 'x', 'IV. Term', 'x', '§ 3: Fees', 'x', '4) Notices']));
  expect(sections.map((s) => s.number)).toEqual([null, '9', '9.2', '9', 'IV', '3', '4']);
});

test('furniture must sit at the edge of each page: mid-page repeats are body text', () => {
  const body = (n: string) => ['Intro one', 'Intro two', 'Intro three', `${n} days after notice`, 'Closing one', 'Closing two', 'Closing three'];
  const { docText } = splitSections(pages(body('30'), body('60'), body('90')));
  expect(docText).toContain('30 days after notice');
  expect(docText).toContain('60 days after notice');
  expect(docText).toContain('90 days after notice');
});

test('page furniture at the top and bottom is dropped, a bare page number too', () => {
  const pg = (n: number) => ['CONFIDENTIAL', 'real text a', 'real text b', 'real text c', `Page ${n} of 3`, `${n}`];
  const { docText } = splitSections(pages(pg(1), pg(2), pg(3)));
  expect(docText).not.toMatch(/CONFIDENTIAL|Page \d of 3/);
  expect(docText.split('\n').filter((l) => /^\d$/.test(l))).toEqual([]);
});
