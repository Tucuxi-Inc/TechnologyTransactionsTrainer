// Task 21's second wave (the design session's call): "ARTICLE 8" or "SECTION 8" in capitals at the start of a line starts a section
// numbered 8, with or without a title after it; R6 holds otherwise ("Section 5 of this Agreement" in ordinary case stays a sentence).
import { expect, test } from 'vitest';
import type { DocLine } from '../../doc/types';
import { splitSections } from './sections';

const lines = (texts: string[]): DocLine[] => texts.map((text) => ({ text, page: null, number: null, heading: false }));

test('"ARTICLE 8", "ARTICLE 9 - TERM", "SECTION 9.1" and "SECTION 10. term" in capitals at a line start each start a section', () => {
  const { sections } = splitSections(
    lines(['MASTER SERVICES AGREEMENT', 'ARTICLE 8', 'FEES', 'Customer pays.', 'ARTICLE 9 - TERM', 'x', 'SECTION 9.1', 'y', 'SECTION 10. term of the order', 'z']),
  );
  expect(sections.map((s) => s.number)).toEqual([null, '8', '9', '9.1', '10']);
  expect(sections[1].text).toBe('ARTICLE 8\nFEES\nCustomer pays.');
  expect(sections[1].heading).toBe('ARTICLE 8');
  expect(sections[2].heading).toBe('TERM');
  expect(sections[4].heading).toBe('term of the order');
}); // fails if capital ARTICLE/SECTION without a capitalised title is not a heading

test('ordinary case, a word run on, or no number keeps the line inside its section (R6 holds)', () => {
  const { sections } = splitSections(
    lines(['ARTICLE 1 TERM', 'Section 5 of this Agreement survives.', 'Article 7 of this Agreement too.', 'SECTIONS 3 and 4 apply.', 'ARTICLE VIII', 'ARTICLE 8a is reserved.', 'SECTION', 'see ARTICLE 8']),
  );
  expect(sections.map((s) => s.number)).toEqual(['1']);
}); // fails if the capitals rule matches any case, a plural, a numeral run into letters, or mid-line
