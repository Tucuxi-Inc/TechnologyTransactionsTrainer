// Home's triage Delete when its words cannot be had (Task 21 residual): the delete line's chunk failed to load (a stale chunk after a
// deploy, or offline). The delete is still never asked without the lead's sentence, but the press is not silent: the row's failure slot
// says the triage could not be deleted, and focus stays on the Delete pressed.
import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import { DELETE_TRIAGE_FAILED, TRIAGE_DELETE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { DELETE_TRIAGE_CONFIRM } from '@/ui/copy-batch-14';
import { Home } from '@/ui/Home';
import { freshStore } from '@/ui/session/session-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  await store.saveTriage(TRIAGE);
});

test("a Delete whose words' chunk will not load says so in the row, asks nothing, and a later press that loads asks as ever", async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  let loads = false;
  // The app's own shape (App.tsx): the line is read through a dynamic import of the triage's chunk, which here rejects as a browser's does.
  const chunk = () =>
    loads
      ? Promise.resolve({ deleteTriageLine: (n: number) => `THE LINE FOR ${n}` })
      : Promise.reject(new TypeError('Failed to fetch dynamically imported module'));
  const triageDeleteLine = async (n: number) => (await chunk()).deleteTriageLine(n);
  render(<Home store={store} catalog={catalogOf(testContent())} onStart={vi.fn()} onResume={vi.fn()} onTriage={vi.fn()} onOpenTriage={vi.fn()} triageDeleteLine={triageDeleteLine} />);
  const list = await screen.findByRole('list', { name: YOUR_TRIAGES });
  const user = userEvent.setup();
  const del = within(list).getByRole('button', { name: `${TRIAGE_DELETE} ${TRIAGE.title}` });
  await user.click(del);

  expect(await within(list).findByText(DELETE_TRIAGE_FAILED)).toBeInTheDocument();
  // The line is in the row's live slot, so a screen reader hears it.
  expect(within(list).getByText(DELETE_TRIAGE_FAILED).closest('[aria-live]')).not.toBeNull();
  expect(screen.queryByRole('button', { name: DELETE_TRIAGE_CONFIRM })).toBeNull();
  expect(await store.getTriage(TRIAGE.id)).toBeDefined();
  expect(document.activeElement).toBe(del);

  // The chunk loads now: the line goes and the delete asks with its words.
  loads = true;
  await user.click(del);
  expect(await within(list).findByText('THE LINE FOR 0')).toBeInTheDocument();
  expect(within(list).queryByText(DELETE_TRIAGE_FAILED)).toBeNull();
  warn.mockRestore();
}); // fails if a Delete whose words could not be had does nothing visible (askTriageDelete's catch shows no line)
