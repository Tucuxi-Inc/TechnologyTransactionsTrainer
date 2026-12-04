import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { openStore, type Store, type StartingPoint as Point } from '@/store/db';
import { LEVEL_FOR } from '@/engine/sample';
import { StartingPoint } from './StartingPoint';

const NAMES: Record<Point, RegExp> = {
  student: /^Law student/,
  new_lawyer: /^New lawyer/,
  practising: /^Practicing, new to tech deals/,
  not_lawyer: /^Not a lawyer/,
};

let store: Store;
beforeEach(async () => {
  store = await openStore();
  await store.eraseAll();
});

test('shows the heading, the four choices with second lines, and the no-test line', () => {
  render(<StartingPoint store={store} onDone={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Where are you starting from?' })).toBeInTheDocument();
  expect(screen.getAllByRole('button')).toHaveLength(4);
  for (const line of ['Contracts class, not much practice yet', 'First couple of years', 'Experienced elsewhere', 'Curious how counsel think']) {
    expect(screen.getByText(line)).toBeInTheDocument();
  }
  expect(screen.getByText("There's no test. This sets how much help you get to start with.")).toBeInTheDocument();
});

test('the starting-point screen says help changes with how sessions go, and claims nothing about accuracy', () => {
  const { container } = render(<StartingPoint store={store} onDone={() => {}} />);
  const line = screen.getByText('How much help you get changes with how your sessions go.');
  // Under the existing line.
  const noTest = screen.getByText("There's no test. This sets how much help you get to start with.");
  expect(noTest.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // Nothing on the screen says the adjustment is accurate, right or measured for the learner.
  expect(container.textContent).not.toMatch(/accura|correct|right level|precise|measur|calibrat|the right amount/i);
});

test('the heading is interface text, not the mentor’s voice', () => {
  render(<StartingPoint store={store} onDone={() => {}} />);
  const heading = screen.getByRole('heading');
  expect(heading.style.fontFamily).toBe('');
  expect(heading.closest('[style*="font-voice"]')).toBeNull();
  expect(heading.closest('[style*="font-family"]')?.getAttribute('style')).toContain('var(--font-ui)');
});

test.each(Object.entries(LEVEL_FOR) as [Point, string][])('%s starts at %s, in one click', async (point, level) => {
  const onDone = vi.fn();
  render(<StartingPoint store={store} onDone={onDone} />);
  await userEvent.click(screen.getByRole('button', { name: NAMES[point] }));
  expect(onDone).toHaveBeenCalledTimes(1);
  const s = await store.getSettings();
  expect(s.startingPoint).toBe(point);
  expect(s.level).toBe(level);
});

test('can be completed with the keyboard alone', async () => {
  const onDone = vi.fn();
  render(<StartingPoint store={store} onDone={onDone} />);
  await userEvent.tab();
  await userEvent.tab();
  expect(screen.getByRole('button', { name: NAMES.new_lawyer })).toHaveFocus();
  await userEvent.keyboard(' ');
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect((await store.getSettings()).startingPoint).toBe('new_lawyer');
});

test('a failed save still moves on and warns once', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failing: Store = { ...store, saveSettings: () => Promise.reject(new Error('quota')) };
  const onDone = vi.fn();
  render(<StartingPoint store={failing} onDone={onDone} />);
  await userEvent.click(screen.getByRole('button', { name: NAMES.student }));
  expect(onDone).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

test('focus starts on the heading', () => {
  render(<StartingPoint store={store} onDone={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Where are you starting from?' })).toHaveFocus();
});
