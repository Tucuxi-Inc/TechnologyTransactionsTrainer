// The depth step's row when its session cannot be read from the store (draft triage, Task 21; Task 19 minor): the row says so and
// offers Continue, which opens the session (whose own screen tries the read again), rather than showing nothing.
import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { DEPTH_HEADING, DEPTH_OUTCOME, TRIAGE_CONTINUE } from '@/ui/copy-batch-13';
import { DEPTH_UNREAD } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { TriageFlow } from './TriageFlow';
import { catalog, V } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});
afterEach(() => vi.restoreAllMocks());

const CAP = TRIAGE.issues[0];

test('a depth session that cannot be read: the row says so and offers Continue, which opens it', async () => {
  const deep: Triage = { ...TRIAGE, id: 'tri-unread', step: 'depth', issues: [{ ...CAP, depth: { scenarioId: 'own-d1', sessionId: 'sess-d1' } }, TRIAGE.issues[1]] };
  await store.saveTriage(deep);
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const real = store.getSession.bind(store);
  vi.spyOn(store, 'getSession').mockImplementation(async (id: string) => {
    if (id === 'sess-d1') throw new Error('store closed');
    return real(id);
  });
  const onSession = vi.fn();
  render(<TriageFlow store={store} catalog={catalog} provider={new ScriptedProvider([])} triageId={deep.id} onExit={vi.fn()} onSession={onSession} loadVocabulary={async () => V} />);
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  const row = screen.getByRole('article', { name: CAP.title });
  expect(await within(row).findByText(DEPTH_UNREAD)).toBeInTheDocument();
  for (const line of Object.values(DEPTH_OUTCOME)) expect(within(row).queryByText(line)).toBeNull();
  await userEvent.setup().click(within(row).getByRole('button', { name: `${TRIAGE_CONTINUE} ${CAP.title}` }));
  expect(onSession).toHaveBeenCalledWith('sess-d1');
}); // fails if a failed read leaves the row with nothing, or claims a state it did not read
