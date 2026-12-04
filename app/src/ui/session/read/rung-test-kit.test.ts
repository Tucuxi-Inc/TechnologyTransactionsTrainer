// The test helper that searches a page for a rung must see a rung wherever a person or a screen reader could meet
// it: in text, and in the attributes that are read aloud or shown on hover.
import { rungsShown } from './rung-test-kit';

const page = (html: string): HTMLElement => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};

describe('rungsShown', () => {
  test('finds a rung that is only in an aria-label', () => {
    expect(rungsShown(page('<button aria-label="Competent">Open</button>'))).toEqual(['Competent']);
  });

  test('finds a rung that is only in a title', () => {
    expect(rungsShown(page('<span title="Expert">i</span>'))).toEqual(['Expert']);
  });

  test('finds a sentence that places an answer, in an aria-label or a title', () => {
    expect(rungsShown(page('<div aria-label="This answer reads as Competent"></div>'))).toHaveLength(1);
    expect(rungsShown(page('<div title="Where this answer sits for this habit"></div>'))).toHaveLength(1);
    expect(rungsShown(page('<div title="Not placed"></div>'))).toHaveLength(1);
  });

  test('still finds a rung in text, and nothing in ordinary words', () => {
    expect(rungsShown(page('<li>Novice</li><p>Where it went · Competent</p>'))).toEqual(['Novice', 'Where it went · Competent']);
    expect(rungsShown(page('<section aria-label="What an expert adds" title="The expert\'s reasoning"><p>An experienced counsel</p></section>'))).toEqual([]);
  });
});
