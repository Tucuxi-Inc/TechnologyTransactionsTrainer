// Home's triage delete after the design session's call on A6 (Task 21 follow-on): its words are the triage's own `deleteTriageLine`,
// given by the app through the triage's chunk. Words that could not be had ask nothing, so the delete is never asked without the lead's
// sentence; with no way to have them, no row offers Delete.
import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import { TRIAGE_DELETE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { DELETE_TRIAGE_CONFIRM } from '@/ui/copy-batch-14';
import { Home } from '@/ui/Home';
import { freshStore } from '@/ui/session/session-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  await store.saveTriage(TRIAGE);
});

const renderHome = (triageDeleteLine?: (n: number) => Promise<string>) =>
  render(
    <Home store={store} catalog={catalogOf(testContent())} onStart={vi.fn()} onResume={vi.fn()} onTriage={vi.fn()} onOpenTriage={vi.fn()} {...(triageDeleteLine ? { triageDeleteLine } : {})} />,
  );

test("Home's delete asks with the words it is given, for the triage's depth sessions", async () => {
  const lineOf = vi.fn(async (n: number) => `THE LINE FOR ${n}`);
  renderHome(lineOf);
  const list = await screen.findByRole('list', { name: YOUR_TRIAGES });
  await userEvent.setup().click(within(list).getByRole('button', { name: `${TRIAGE_DELETE} ${TRIAGE.title}` }));
  expect(await within(list).findByText('THE LINE FOR 0')).toBeInTheDocument();
  expect(lineOf).toHaveBeenCalledWith(0);
}); // fails if Home's delete says words of its own rather than the ones it is given

test('words that could not be had ask nothing and delete nothing', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  renderHome(async () => {
    throw new Error('the chunk did not load');
  });
  const list = await screen.findByRole('list', { name: YOUR_TRIAGES });
  await userEvent.setup().click(within(list).getByRole('button', { name: `${TRIAGE_DELETE} ${TRIAGE.title}` }));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByRole('button', { name: DELETE_TRIAGE_CONFIRM })).toBeNull();
  expect(await store.getTriage(TRIAGE.id)).toBeDefined();
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
}); // fails if the delete is asked without its words

test('with no way to have the words, no row offers Delete', async () => {
  renderHome();
  const list = await screen.findByRole('list', { name: YOUR_TRIAGES });
  expect(within(list).getByText(TRIAGE.title)).toBeInTheDocument();
  expect(within(list).queryByRole('button', { name: `${TRIAGE_DELETE} ${TRIAGE.title}` })).toBeNull();
}); // fails if Home offers a delete it cannot word
