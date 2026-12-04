import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { sourceLine } from '@/content/provenance';
import { testContent } from '@/test-content';
import type { HabitCard } from '@/content/schema';
import { GotRight } from './GotRight';
import { MarkedAnswer } from './MarkedAnswer';
import { SAMPLE_STANDING } from '@/ui/firstrun/SampleSession';
import { ReadCard, STANDING_MANY, STANDING_ONE } from './ReadCard';
import { pointView, type ReadInput } from './view';

const LABELS = ['Named a condition for agreeing', 'Kept the cap a stated number', 'Gave Dana something she can take to Northwind today'];
const ANSWERS = ['Yes, we can lift the cap for data breaches if the contract confirms no personal data.', 'Keep it at three times the annual fees.'];

/** Credited, unless said otherwise, when the key notice is found: as a session's point is. */
function input(over: Partial<ReadInput> = {}): ReadInput {
  const merged: Omit<ReadInput, 'credited' | 'unread'> & Partial<Pick<ReadInput, 'credited' | 'unread'>> = {
    labels: LABELS,
    answers: ANSWERS.slice(0, 1),
    found: [{ answer: 0, start: 5, end: 45, text: ANSWERS[0].slice(5, 45) }, null, null],
    closed: false,
    shownToYou: false,
    placement: null,
    reason: null,
    acks: [],
    ...over,
  };
  return { credited: merged.found[0] != null, unread: false, ...merged };
}

test('the card shows its heading, the count, the checklist and the singular standing line', () => {
  render(<ReadCard view={pointView(input())} />);
  const card = screen.getByRole('region', { name: "The mentor's read" });
  expect(within(card).getByText('1 of 3 found')).toBeInTheDocument();
  const rows = within(screen.getByRole('list', { name: 'What this answer showed' })).getAllByRole('listitem');
  expect(rows.map((r) => r.textContent)).toEqual([`1${LABELS[0]}${ANSWERS[0].slice(5, 45)}`, 'Two more things to find']);
  expect(rows[0].querySelector('q')!.textContent).toBe(ANSWERS[0].slice(5, 45));
  expect(within(card).getByText(STANDING_ONE)).toBeInTheDocument();
  expect(card.textContent).not.toContain(LABELS[1]);
});

test('a closed card names every specific and speaks of answers once there are two', () => {
  const found = [input().found[0], { answer: 1, start: 11, end: 38, text: ANSWERS[1].slice(11, 38) }, null];
  render(<ReadCard view={pointView(input({ answers: ANSWERS, found, closed: true }))} />);
  const rows = within(screen.getByRole('list', { name: 'What this answer showed' })).getAllByRole('listitem');
  expect(rows.map((r) => r.querySelector('[data-n]')?.textContent ?? null)).toEqual(['1', '2', null]);
  expect(within(rows[2]).getByText(LABELS[2])).toBeInTheDocument();
  expect(within(rows[2]).getByText('Not yet')).toBeInTheDocument();
  expect(screen.getByText(STANDING_MANY)).toBeInTheDocument();
});

test('only the ticks named fresh draw in', () => {
  const found = [input().found[0], { answer: 1, start: 11, end: 38, text: ANSWERS[1].slice(11, 38) }, null];
  render(<ReadCard view={pointView(input({ answers: ANSWERS, found }))} fresh={new Set([LABELS[1]])} />);
  const ticks = [...document.querySelectorAll('[data-n]')];
  expect(ticks.map((t) => t.classList.contains('tick-in'))).toEqual([false, true]);
});

test('the sections a stage adds sit between the checklist and the standing line', () => {
  render(
    <ReadCard view={pointView(input())}>
      <GotRight texts={['A condition Northwind can meet.']} />
    </ReadCard>,
  );
  const right = screen.getByRole('region', { name: 'What you got right' });
  const list = screen.getByRole('list', { name: 'What this answer showed' });
  const standing = screen.getByText(STANDING_ONE);
  expect(list.compareDocumentPosition(right) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(right.compareDocumentPosition(standing) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(right).getByText('A condition Northwind can meet.')).toHaveStyle({ fontFamily: 'var(--font-voice)' });
});

test('a marked answer keeps every word, marks each span once, and follows each mark with its numbers', () => {
  const marks = [{ answer: 0, start: 5, end: 45, numbers: [1, 2] }, { answer: 1, start: 0, end: 4, numbers: [3] }];
  const { container } = render(<MarkedAnswer text={ANSWERS[0]} index={0} marks={marks} />);
  const p = container.querySelector('[data-speaker="learner"]')!;
  expect(p.textContent).toBe(`${ANSWERS[0].slice(0, 45)}1, 2${ANSWERS[0].slice(45)}`);
  const m = [...container.querySelectorAll('mark')];
  expect(m.map((x) => x.textContent)).toEqual([ANSWERS[0].slice(5, 45)]);
  expect(m[0].nextSibling!.textContent).toBe('1, 2');
  expect(screen.getByText('You')).toBeInTheDocument();
});

const content = testContent();
const SPEC = content.scenario('friday-signature').points[2];
const CARD = content.habit(SPEC.habit);
const CLOSED_FOUND = [input().found[0], { answer: 1, start: 11, end: 38, text: ANSWERS[1].slice(11, 38) }, null];
const closedView = () => pointView(input({ answers: ANSWERS, found: CLOSED_FOUND, closed: true, placement: 'competent', reason: 'Because.' }));

test('a card at map depth shows the checklist alone', () => {
  // The same card, criteria and all, at map depth: the depth alone makes the difference.
  const map: HabitCard = { ...CARD, depth: 'map' };
  expect(map.criteria.some((c) => c.id === SPEC.target)).toBe(true);
  const { unmount } = render(
    <ReadCard view={closedView()} card={map} spec={SPEC}>
      <GotRight texts={['A condition Northwind can meet.']} />
    </ReadCard>,
  );
  expect(screen.getByRole('list', { name: 'What this answer showed' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'What you got right' })).toBeInTheDocument();
  expect(screen.getByText(STANDING_MANY)).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Where this answer sits for this habit' })).toBeNull();
  expect(screen.queryByText('Because.')).toBeNull();
  expect(screen.queryByRole('region', { name: 'What an expert adds' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'The reasoning behind this question' })).toBeNull();
  unmount();
  render(<ReadCard view={closedView()} card={CARD} spec={SPEC} />);
  expect(CARD.depth).toBe('teaching');
  expect(screen.getByRole('list', { name: 'Where this answer sits for this habit' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'What an expert adds' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'The reasoning behind this question' })).toBeInTheDocument();
});

test('the ladder is named by its visible heading, and headings in an opened card never skip a level', async () => {
  render(<ReadCard view={closedView()} card={CARD} spec={SPEC} />);
  const list = screen.getByRole('list', { name: 'Where this answer sits for this habit' });
  expect(list).not.toHaveAttribute('aria-label');
  const heading = document.getElementById(list.getAttribute('aria-labelledby')!)!;
  expect(heading).toHaveTextContent('Where this answer sits for this habit');
  expect(heading.tagName).toMatch(/^H[1-6]$/);
  await userEvent.setup().click(screen.getByRole('button', { name: 'The reasoning behind this question' }));
  const levels = screen.getAllByRole('heading').map((h) => Number(h.tagName.slice(1)));
  expect(levels[0]).toBe(3);
  for (let i = 1; i < levels.length; i++) expect(levels[i] - levels[i - 1]).toBeLessThanOrEqual(1);
  expect(screen.getByRole('heading', { name: 'Pitfalls' }).tagName).toBe('H4');
});

test('a reviewed card is named without the draft note', () => {
  const reviewed: HabitCard = { ...CARD, provenance: { ...CARD.provenance, reviewed: true } };
  render(<ReadCard view={closedView()} card={reviewed} spec={SPEC} />);
  const adds = screen.getByRole('region', { name: 'What an expert adds' });
  expect(adds.querySelector('p:last-child')!.textContent).toBe(`From the habit card ${CARD.name}.`);
});

test('"What an expert adds" shows the card\'s own source line', () => {
  const adds = (card: HabitCard) => {
    const { unmount } = render(<ReadCard view={closedView()} card={card} spec={SPEC} />);
    const text = screen.getByRole('region', { name: 'What an expert adds' }).querySelector('p:last-child')!.textContent;
    unmount();
    return text;
  };
  const reviewedWithAdds: HabitCard = { ...CARD, provenance: { ...CARD.provenance, origin: 'expert_work', reviewed: true, model_additions: true } };
  expect(adds(reviewedWithAdds)).toBe(sourceLine(reviewedWithAdds));
  expect(adds(reviewedWithAdds)).toBe(`From the habit card ${CARD.name}. From an expert in technology transactions, with additions by an AI model.`);
  const draft: HabitCard = { ...CARD, provenance: { ...CARD.provenance, reviewed: false, model_additions: undefined } };
  expect(adds(draft)).toBe(sourceLine(draft));
  expect(adds(draft)).toBe(`From the habit card ${CARD.name}. Draft, not yet reviewed by an expert.`);
});

test('a closed card reads in order: checklist, what you got right, the ladder, what an expert adds, the reasoning row, the standing line', () => {
  render(
    <ReadCard view={closedView()} card={CARD} spec={SPEC}>
      <GotRight texts={['A condition Northwind can meet.']} />
    </ReadCard>,
  );
  const seq = [
    screen.getByRole('list', { name: 'What this answer showed' }),
    screen.getByRole('region', { name: 'What you got right' }),
    screen.getByRole('list', { name: 'Where this answer sits for this habit' }),
    screen.getByText('Because.'),
    screen.getByRole('region', { name: 'What an expert adds' }),
    screen.getByRole('button', { name: 'The reasoning behind this question' }),
    screen.getByText(STANDING_MANY),
  ];
  for (let i = 1; i < seq.length; i++) expect(seq[i - 1].compareDocumentPosition(seq[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('a closed point that was not credited shows the ladder unplaced and nothing an expert adds', () => {
  // Moved on after could-not-assess, with an earlier read that found the key notice nowhere.
  const view = pointView(input({ found: [null, CLOSED_FOUND[1], null], answers: ANSWERS, closed: true }));
  render(<ReadCard view={view} card={CARD} spec={SPEC} />);
  expect(screen.getByText('Not placed. Open to practice again.')).toBeInTheDocument();
  expect(document.querySelector('[aria-current]')).toBeNull();
  expect(screen.queryByRole('region', { name: 'What an expert adds' })).toBeNull();
  expect(screen.getByRole('button', { name: 'The reasoning behind this question' })).toBeInTheDocument();
});

test('a caller can leave out the reasoning row; a real session keeps it by default', () => {
  const { unmount } = render(<ReadCard view={closedView()} card={CARD} spec={SPEC} reasoning={false} />);
  expect(screen.getByRole('list', { name: 'Where this answer sits for this habit' })).toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'What an expert adds' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'The reasoning behind this question' })).toBeNull();
  unmount();
  render(<ReadCard view={closedView()} card={CARD} spec={SPEC} />);
  expect(screen.getByRole('button', { name: 'The reasoning behind this question' })).toBeInTheDocument();
});

test("a caller's standing line replaces the default; without one, a real session's card keeps the default", () => {
  const { unmount } = render(<ReadCard view={pointView(input())} standing="A line of the caller's own." />);
  expect(screen.getByText("A line of the caller's own.")).toBeInTheDocument();
  expect(document.body.textContent).not.toContain(STANDING_ONE);
  unmount();
  render(<ReadCard view={closedView()} card={CARD} spec={SPEC} />);
  expect(screen.getByText(STANDING_MANY)).toBeInTheDocument();
  expect(document.body.textContent).not.toContain(SAMPLE_STANDING);
});

test('a carried row shows the earlier words and where they were raised, with no number', () => {
  const carried = { answer: 0, start: 0, end: 25, text: 'keep the cap a number', from: 0 };
  render(<ReadCard view={pointView(input({ found: [input().found[0], carried, null], closed: true }))} />);
  const rows = within(screen.getByRole('list', { name: 'What this answer showed' })).getAllByRole('listitem');
  expect(rows.map((r) => r.querySelector('[data-n]')?.textContent ?? null)).toEqual(['1', null, null]);
  expect(rows[1].querySelector('q')!.textContent).toBe('keep the cap a number');
  expect(within(rows[1]).getByText(LABELS[1])).toBeInTheDocument();
  expect(within(rows[1]).getByText('Carried forward: you raised this at the first point.')).toBeInTheDocument();
  expect(rows[1].textContent).not.toContain('Not yet');
  expect(within(rows[2]).getByText('Not yet')).toBeInTheDocument();
  expect(screen.getByText('2 of 3 found')).toBeInTheDocument();
});
