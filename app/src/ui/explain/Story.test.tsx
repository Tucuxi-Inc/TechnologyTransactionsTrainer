// The explainer's story (M3 Task 10, PRD §6.8 piece 1): three steps, shown one after another once as the page arrives, X14 to play
// them again, all three at once under reduced motion; X12 and X13 under it.
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  MAPPER_LINE,
  MAPPER_LINK_TEXT,
  STORY_1_NAME,
  STORY_1_TEXT,
  STORY_2_NAME,
  STORY_2_TEXT,
  STORY_3_NAME,
  STORY_3_TEXT,
  STORY_CAVEAT,
  STORY_REPLAY,
} from '@/ui/copy-batch-6';
import { MAPPER_URL, Story } from './Story';

const REDUCE = '(prefers-reduced-motion: reduce)';
function media({ reduce = false } = {}) {
  window.matchMedia = ((q: string) => ({
    matches: q === REDUCE ? reduce : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
const realMatchMedia = window.matchMedia;
beforeEach(() => media());
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
});

const steps = () => [...document.querySelectorAll<HTMLElement>('[data-story-step]')];
const delays = () => steps().map((s) => s.style.animationDelay);

test('the story shows its three steps once, and all at once under reduced motion', async () => {
  const { rerender } = render(<Story />);
  const first = steps();
  // Three steps, in order, each its name and its text.
  expect(first).toHaveLength(3);
  expect(first.map((s) => within(s).getByRole('heading').textContent)).toEqual([STORY_1_NAME, STORY_2_NAME, STORY_3_NAME]);
  [STORY_1_TEXT, STORY_2_TEXT, STORY_3_TEXT].forEach((t, i) => expect(within(first[i]).getByText(t)).toBeInTheDocument());
  // On arrival, one after another: each arrives (motion.css's `arrive`, which runs once), each later than the one before.
  for (const s of first) {
    expect(s).toHaveAttribute('data-arrive');
    expect(s).toHaveClass('arrive');
  }
  const d = delays().map((x) => parseFloat(x));
  expect(d[0]).toBe(0);
  expect(d[1]).toBeGreaterThan(d[0]);
  expect(d[2]).toBeGreaterThan(d[1]);
  // Once: a later render keeps the same elements, so nothing plays again.
  rerender(<Story />);
  expect(steps()).toEqual(first);
  expect(steps().every((s, i) => s === first[i])).toBe(true);
  cleanup();

  // Under reduced motion all three are there at once, nothing arrives, and there is nothing to play again.
  media({ reduce: true });
  render(<Story />);
  expect(steps()).toHaveLength(3);
  for (const s of steps()) {
    expect(s).not.toHaveAttribute('data-arrive');
    expect(s).not.toHaveClass('arrive');
    expect(s.style.animationDelay).toBe('');
  }
  expect(screen.queryByRole('button', { name: STORY_REPLAY })).toBeNull();
});

test('X14 plays the three steps again, once, and keeps focus on itself', async () => {
  render(<Story />);
  const user = userEvent.setup({ delay: null });
  const first = steps();
  const again = screen.getByRole('button', { name: STORY_REPLAY });
  await user.click(again);
  const second = steps();
  // New elements: the arrival runs again, in the same order.
  expect(second).toHaveLength(3);
  second.forEach((s, i) => expect(s).not.toBe(first[i]));
  for (const s of second) expect(s).toHaveAttribute('data-arrive');
  expect(again).toHaveFocus();
});

// Task 14's finding: at 375 px with text at 200% the steps stood 14 px past the page's edge, the single grid track widened to the
// longest step name beside its number. jsdom draws no layout, so this holds the three things that keep a step inside its column
// (e2e/m3.spec.ts measures the page itself): the step may shrink below its content, its header wraps the name under the number,
// and the name breaks where it must. The name's flex basis (8rem) keeps it beside its number wherever a step has that room (at md,
// 768 px and up, where a name with no basis dropped under its number); e2e/m3.spec.ts measures both widths.
test('a step can narrow to its column: it shrinks, its header wraps, its name keeps an 8rem basis beside the number and breaks where it must', () => {
  render(<Story />);
  expect(steps()).toHaveLength(3);
  for (const step of steps()) {
    expect(step.className.split(/\s+/)).toContain('min-w-0');
    const head = step.querySelector<HTMLElement>('[data-story-head]')!;
    expect(head.className.split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-wrap']));
    const name = within(head).getByRole('heading', { level: 4 });
    expect(name.className.split(/\s+/)).toEqual(expect.arrayContaining(['min-w-0', 'flex-[1_1_8rem]', '[overflow-wrap:anywhere]']));
  }
});

test('X12 and X13 sit under the story, and the link is the words in X13\'s brackets', () => {
  render(<Story />);
  expect(screen.getByText(STORY_CAVEAT)).toBeInTheDocument();
  const link = screen.getByRole('link', { name: MAPPER_LINK_TEXT });
  expect(link).toHaveAttribute('href', MAPPER_URL);
  expect(link).toHaveAttribute('target', '_blank');
  expect((link.getAttribute('rel') ?? '').split(/\s+/).sort()).toEqual(['noopener', 'noreferrer']);
  // The line reads as X13 with its brackets taken away.
  expect(link.closest('p')?.textContent).toBe(MAPPER_LINE.replace('[', '').replace(']', ''));
  // Under the story: after its last step in the page's order.
  const last = steps()[2];
  expect(last.compareDocumentPosition(screen.getByText(STORY_CAVEAT)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText(STORY_CAVEAT).compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});
