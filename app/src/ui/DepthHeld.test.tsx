// The depth guard of a build without the triage (Task 21's second wave, ruling R37): a session a triage links to is never passed; one
// no triage links to passes at once; a store that cannot be read holds it back and goes back. It is given no provider, so it sends
// nothing whatever happens.
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { DEPTH_NEEDS_TRIAGE, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { DepthHeld } from './DepthHeld';

const linked: Triage = { ...TRIAGE, step: 'depth', issues: TRIAGE.issues.map((i, n) => (n === 0 ? { ...i, depth: { scenarioId: 'own-depth', sessionId: 'sess-depth' } } : i)) };
const holding = (...triages: unknown[]): Pick<Store, 'allTriages' | 'getSession'> => ({
  allTriages: async <T,>() => triages as T[],
  getSession: async () => undefined,
});

test('a session a triage links to is held: the line, focus on Back to Home, never passed; Back goes back', async () => {
  const onPass = vi.fn();
  const onBack = vi.fn();
  render(<DepthHeld store={holding({ id: 'junk' }, linked)} sessionId="sess-depth" onPass={onPass} onBack={onBack} />);
  expect(await screen.findByRole('alert')).toHaveTextContent(DEPTH_NEEDS_TRIAGE);
  const back = screen.getByRole('button', { name: TRIAGE_TO_HOME });
  expect(back).toHaveFocus();
  await userEvent.setup().click(back);
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(onPass).not.toHaveBeenCalled();
}); // fails if a linked session is passed, or the held line takes no focus

test('a session no triage links to passes at once, with no line', async () => {
  const onPass = vi.fn();
  render(<DepthHeld store={holding(linked)} sessionId="another" onPass={onPass} onBack={vi.fn()} />);
  await waitFor(() => expect(onPass).toHaveBeenCalledTimes(1));
  expect(screen.queryByText(DEPTH_NEEDS_TRIAGE)).toBeNull();
});

test('triages that cannot be read hold the session back and go back; nothing is drawn meanwhile (R41)', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let fail: (e: Error) => void = () => {};
  const store = { allTriages: vi.fn(() => new Promise<never>((_, reject) => (fail = reject))), getSession: async () => undefined };
  const onPass = vi.fn();
  const onBack = vi.fn();
  const { container } = render(<DepthHeld store={store} sessionId="sess-depth" onPass={onPass} onBack={onBack} />);
  // While it checks the guard draws nothing (R41): SessionView's own waiting line is the only one the learner sees.
  expect(container).toBeEmptyDOMElement();
  fail(new Error('the store could not be read'));
  await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
  expect(onPass).not.toHaveBeenCalled();
  vi.restoreAllMocks();
}); // fails if a failed read passes the session
