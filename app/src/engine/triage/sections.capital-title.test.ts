// Ruling R38 (Task 21's second wave, residual): a PDF's lines are visual lines, so an all-capitals body line can wrap at "SECTION 9
// (INDEMNIFICATION), IN NO EVENT SHALL…". A capital ARTICLE n / SECTION n line starts a section only when, after the number, the line
// ends; or a separator (. : - – —) follows, then a title or (ruling R40) the line's end; or whitespace follows and the rest of the
// line is a short title in capitals (letters, spaces, &, AND / OR / OF), with no comma, parenthesis or sentence punctuation, at most
// 60 characters.
import { expect, test } from 'vitest';
import type { DocLine } from '../../doc/types';
import { splitSections } from './sections';

const lines = (texts: string[]): DocLine[] => texts.map((text) => ({ text, page: null, number: null, heading: false }));
/** The sections `line` gives when it follows an opening line: two when it starts a section, one when it stays inside the first. */
const after = (line: string) => splitSections(lines(['MASTER SERVICES AGREEMENT', line, 'The body goes on.'])).sections;

test.each([
  ['ARTICLE 8', '8', 'ARTICLE 8'],
  ['ARTICLE 8 INDEMNIFICATION', '8', 'INDEMNIFICATION'],
  ['SECTION 8 - FEES', '8', 'FEES'],
  ['SECTION 8: FEES', '8', 'FEES'],
  ['ARTICLE 12 LIMITATION OF LIABILITY', '12', 'LIMITATION OF LIABILITY'],
  ['ARTICLE 4 TERM AND TERMINATION', '4', 'TERM AND TERMINATION'],
  ['SECTION 6 FEES & PAYMENT', '6', 'FEES & PAYMENT'],
  ['SECTION 2.3 — DEFINITIONS', '2.3', 'DEFINITIONS'],
  // Ruling R40: a separator and then the line's end is a heading too (the title is on the next line); its heading is the whole line.
  ['SECTION 8.', '8', 'SECTION 8.'],
  ['ARTICLE 8:', '8', 'ARTICLE 8:'],
  ['SECTION 8 —', '8', 'SECTION 8 —'],
])('"%s" starts a section numbered %s, headed "%s"', (line, number, heading) => {
  const sections = after(line);
  expect(sections.map((s) => s.number)).toEqual([null, number]);
  expect(sections[1].heading).toBe(heading);
}); // fails if a heading line with nothing, a separator alone (R40), a separator and a title, or a short capital title after its number is not a heading

test.each([
  'SECTION 9 (INDEMNIFICATION), IN NO EVENT SHALL EITHER PARTY',
  'SECTION 8 OF THE ACT, AS AMENDED',
  'SECTION 8 OF THE AGREEMENT SHALL SURVIVE ANY TERMINATION OF THIS AGREEMENT FOR ANY REASON WHATSOEVER',
  'ARTICLE 8 SHALL APPLY.',
  'SECTION 8 OF THE ACT; AND',
  'ARTICLE 8 Indemnification by the supplier',
  'SECTION 8-10 OF THE ACT',
])('"%s" stays inside the section it wraps in', (line) => {
  const sections = after(line);
  expect(sections.map((s) => s.number)).toEqual([null]);
  expect(sections[0].text).toContain(line);
}); // fails if the capitals rule takes any tail after the number: punctuation, a parenthesis, lower case, a long run, or a range

test('a short title is held to 60 characters after the number: 60 starts a section, 61 does not', () => {
  const sixty = 'A'.repeat(29) + ' ' + 'B'.repeat(30);
  expect(sixty).toHaveLength(60);
  expect(after(`ARTICLE 8 ${sixty}`).map((s) => s.number)).toEqual([null, '8']);
  expect(after(`ARTICLE 8 ${sixty}C`).map((s) => s.number)).toEqual([null]);
}); // fails if the title's length is not capped, or capped at another length
