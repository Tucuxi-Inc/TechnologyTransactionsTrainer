// The six questions and "whether" (M3 Task 10, PRD §6.8 piece 4): X15 drawn as a gate in front of the six rows, X16 to X21, in SVG
// hidden from screen readers, with a text equivalent beside it that holds every line in reading order, and X33 as the caption.
import { cleanup, render, screen, within } from '@testing-library/react';
import { SIX_CAPTION, SIX_HOW, SIX_THEORY, SIX_WHAT, SIX_WHEN, SIX_WHERE, SIX_WHETHER, SIX_WHO, SIX_WHY } from '@/ui/copy-batch-6';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contrast } from '@/ui/map/graph-colours';
import { SIX_TEXT_PAIRS, SixQuestions } from './SixQuestions';

afterEach(cleanup);

const READING_ORDER = [SIX_WHETHER, SIX_WHO, SIX_WHAT, SIX_WHEN, SIX_WHERE, SIX_WHY, SIX_HOW, SIX_CAPTION];
const word = (line: string) => line.slice(0, line.indexOf(':'));

test('the six questions diagram has a text equivalent holding all its lines, X15 to X22, in reading order', () => {
  render(<SixQuestions />);
  const list = document.querySelector<HTMLElement>('[data-six-text]')!;
  expect(list).not.toBeNull();
  // A real list, read by a screen reader: never hidden.
  expect(list.closest('[aria-hidden="true"]')).toBeNull();
  expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual(READING_ORDER);
});

test('the drawing is hidden from screen readers, draws the gate before the six rows, and X33 is its caption', () => {
  render(<SixQuestions />);
  const svg = document.querySelector('svg')!;
  expect(svg).toHaveAttribute('aria-hidden', 'true');
  expect(svg).toHaveAttribute('focusable', 'false');
  // The gate's word and each row's word, as the lines begin, in that order.
  const labels = [...svg.querySelectorAll('text')].map((t) => t.textContent);
  expect(labels).toEqual([SIX_WHETHER, SIX_WHO, SIX_WHAT, SIX_WHEN, SIX_WHERE, SIX_WHY, SIX_HOW].map(word));
  // X15 stands in front: the gate is left of every row.
  const gate = svg.querySelector('[data-six-gate]')!;
  const rows = [...svg.querySelectorAll('[data-six-row]')];
  expect(rows).toHaveLength(6);
  for (const r of rows) expect(Number(r.getAttribute('x'))).toBeGreaterThan(Number(gate.getAttribute('x')) + Number(gate.getAttribute('width')));
  // X33, under the diagram, as its caption.
  const figure = screen.getByRole('figure');
  expect(within(figure).getByText(SIX_THEORY).tagName).toBe('FIGCAPTION');
  expect(svg.compareDocumentPosition(within(figure).getByText(SIX_THEORY)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

/**
 * The diagram's SVG text, read as drawn (M4 Task 9: axe cannot pair an SVG fill with its ground, so this does): each text's fill and
 * the fill of the shape drawn just before it, which it stands on (the gate's, or its row's), each one of SIX_TEXT_PAIRS and 4.5:1 in
 * both themes.
 */
test("the diagram's SVG text pairs are read from the drawing, each one of SIX_TEXT_PAIRS, at 4.5:1 in both themes", () => {
  render(<SixQuestions />);
  const tokenOf = (v: string | null) => /^var\((--[\w-]+)\)$/.exec(v ?? '')?.[1] ?? `unreadable: ${v}`;
  const texts = [...document.querySelectorAll('svg text')];
  expect(texts).toHaveLength(7);
  const drawn = texts.map((t) => {
    let under = t.previousElementSibling;
    while (under && (under.tagName !== 'rect' || under.getAttribute('fill') === 'none')) under = under.previousElementSibling;
    return [tokenOf(t.getAttribute('fill')), tokenOf(under?.getAttribute('fill') ?? 'var(--sheet)')] as [string, string];
  });
  const listed = new Set(SIX_TEXT_PAIRS.map(([f, b]) => `${f} on ${b}`));
  expect(drawn.map(([f, b]) => `${f} on ${b}`).filter((k) => !listed.has(k))).toEqual([]);
  const css = readFileSync(resolve(process.cwd(), 'src/theme/tokens.css'), 'utf8');
  for (const theme of ['dawn', 'lamplight']) {
    const block = new RegExp(`\\[data-theme='${theme}'\\]\\s*\\{([^}]*)\\}`).exec(css)![1];
    const t = Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*;/g)].map((d) => [d[1], d[2]]));
    for (const [f, b] of drawn) expect(contrast(t[f], t[b]), `${theme}: ${f} on ${b}`).toBeGreaterThanOrEqual(4.5);
  }
});
