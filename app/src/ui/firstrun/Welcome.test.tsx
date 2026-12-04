import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Welcome } from './Welcome';

const none = () => {};

test('shows the exact copy, and no longer says that starting accepts the terms', () => {
  render(<Welcome onStart={none} onExplain={none} onLegal={none} />);
  expect(screen.getByRole('heading', { name: 'Practice thinking through a deal, with a mentor beside you.' })).toBeInTheDocument();
  expect(screen.getByText(/^Free for personal use\. Nothing is collected\. What you write goes only to the AI provider you choose\.$/)).toBeInTheDocument();
  // The agreement screen, in front of Welcome, is where the terms are accepted (M4 Task 7).
  expect(screen.queryByText(/By starting you accept/)).toBeNull();
  expect(screen.getByRole('link', { name: 'Terms of use' })).toHaveAttribute('href', '#terms');
  expect(screen.getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', '#privacy');
});

test('the heading is interface text, not the mentor’s voice', () => {
  render(<Welcome onStart={none} onExplain={none} onLegal={none} />);
  const heading = screen.getByRole('heading');
  expect(heading.style.fontFamily).toBe('');
  expect(heading.closest('[style*="font-voice"]')).toBeNull();
  expect(heading.closest('[style*="font-family"]')?.getAttribute('style')).toContain('var(--font-ui)');
});

test('Start continues', async () => {
  const onStart = vi.fn();
  render(<Welcome onStart={onStart} onExplain={none} onLegal={none} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start' }));
  expect(onStart).toHaveBeenCalledTimes(1);
});

test('the links call onExplain and onLegal', async () => {
  const onExplain = vi.fn();
  const onLegal = vi.fn();
  render(<Welcome onStart={none} onExplain={onExplain} onLegal={onLegal} />);
  await userEvent.click(screen.getByRole('link', { name: 'See how the mentor was built' }));
  expect(onExplain).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('link', { name: 'Terms of use' }));
  await userEvent.click(screen.getByRole('link', { name: 'Privacy notice' }));
  expect(onLegal.mock.calls).toEqual([['terms'], ['privacy']]);
});

test('can be completed with the keyboard alone', async () => {
  const onStart = vi.fn();
  render(<Welcome onStart={onStart} onExplain={none} onLegal={none} />);
  await userEvent.tab();
  expect(screen.getByRole('button', { name: 'Start' })).toHaveFocus();
  await userEvent.keyboard('{Enter}');
  await waitFor(() => expect(onStart).toHaveBeenCalledTimes(1));
});

test('focus starts on the heading', () => {
  render(<Welcome onStart={none} onExplain={none} onLegal={none} />);
  expect(screen.getByRole('heading')).toHaveFocus();
});
