// The issues list's export, dismissed or failed (draft triage, Task 21; Task 16 M4 and Task 19 minor): the Mac's save panel dismissed
// says nothing, on the list and on Home; a save that failed, or a triage that cannot be read, says EXPORT_FAILED.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import { EXPORT_FAILED, EXPORT_MD, TRIAGE_EXPORT, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { Home } from '@/ui/Home';
import { freshStore } from '@/ui/session/session-test-kit';
import { exportTriage } from './exportTriage';
import { IssuesList } from './IssuesList';

const saveDocument = vi.hoisted(() => vi.fn(async (_name: string, _kind: 'md' | 'docx', _bytes: Uint8Array) => true));
vi.mock('@/platform/desktop', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/platform/desktop')>()), saveDocument }));

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  saveDocument.mockReset();
});
const at: Triage = { ...TRIAGE, step: 'depth' };

test('on the list, a dismissed save panel says nothing', async () => {
  saveDocument.mockImplementation(async () => false);
  await store.saveTriage(at);
  render(<IssuesList triage={at} store={store} />);
  await userEvent.setup().click(screen.getByRole('button', { name: EXPORT_MD }));
  await waitFor(() => expect(saveDocument).toHaveBeenCalledOnce());
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(EXPORT_FAILED)).toBeNull();
}); // fails if a dismissal (false) is shown as EXPORT_FAILED

test('a triage that cannot be read is a failure, not a dismissal', async () => {
  await expect(exportTriage(store, 'no-such-triage')).rejects.toThrow();
  expect(saveDocument).not.toHaveBeenCalled();
}); // fails if exportTriage resolves false for an unreadable triage (a caller would then say nothing)

test("on Home, a dismissed save says nothing and a failed one says EXPORT_FAILED on the triage's row", async () => {
  await store.saveTriage(at);
  const onExportTriage = vi.fn(async () => false);
  render(<Home store={store} catalog={catalogOf(testContent())} onStart={vi.fn()} onResume={vi.fn()} onTriage={vi.fn()} onOpenTriage={vi.fn()} onExportTriage={onExportTriage} />);
  const user = userEvent.setup();
  const list = await screen.findByRole('list', { name: YOUR_TRIAGES });
  await user.click(within(list).getByRole('button', { name: `${TRIAGE_EXPORT} ${at.title}` }));
  await waitFor(() => expect(onExportTriage).toHaveBeenCalledOnce());
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(EXPORT_FAILED)).toBeNull();

  onExportTriage.mockImplementation(async () => {
    throw new Error('The disk is full.');
  });
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await user.click(within(list).getByRole('button', { name: `${TRIAGE_EXPORT} ${at.title}` }));
  expect(await screen.findByText(EXPORT_FAILED)).toBeInTheDocument();
  warn.mockRestore();
}); // fails if Home reads false as a failure, or a rejection as nothing
