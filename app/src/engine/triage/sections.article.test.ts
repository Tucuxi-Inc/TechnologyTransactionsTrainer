// Task 21's fix wave (Task 3's deferred minor): "Article N Title" starts a section numbered N, as "Section N Title" does; an article
// named in the middle of a sentence does not.
import { expect, test } from 'vitest';
import type { DocLine } from '../../doc/types';
import { splitSections } from './sections';

const lines = (texts: string[]): DocLine[] => texts.map((text) => ({ text, page: null, number: null, heading: false }));

test('"Article 7 Term" and "Article 7.1 Renewal" start sections; a line opening "Article 7 of this" does not', () => {
  const { sections } = splitSections(lines(['body', 'Article 7 Term', 'x', 'Article 7.1 Renewal', 'x', 'Article 8: Fees', 'x', 'Article 7 of this Agreement survives.']));
  expect(sections.map((s) => s.number)).toEqual([null, '7', '7.1', '8']);
  expect(sections.at(-1)!.text).toContain('Article 7 of this Agreement survives.');
}); // fails if Article is dropped from the named forms, or any opening number counts
