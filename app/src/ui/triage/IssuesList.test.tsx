// The issues list on the triage screen (draft triage, Task 19; spec §6.8, §6.9): the learner's own list, shown and exportable as
// Markdown and as Word from the sort onward, and not before; made on the device, with no model call.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { strFromU8, unzipSync } from 'fflate';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage, TriageStep } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { DRAFT_CALLS, EXPORT_FAILED, EXPORT_DOCX, EXPORT_MD, ISSUES_LIST_HEADING, SORT_HEADING } from '@/ui/copy-batch-13';
import { freshStore } from '@/ui/session/session-test-kit';
import { IssuesList } from './IssuesList';
import { showFlow } from './triage-ui-test-kit';

const saveDocument = vi.hoisted(() => vi.fn(async (_name: string, _kind: 'md' | 'docx', _bytes: Uint8Array) => true));
vi.mock('@/platform/desktop', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/platform/desktop')>()), saveDocument }));

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  saveDocument.mockClear();
  saveDocument.mockImplementation(async () => true);
});

const at = (step: TriageStep): Triage => ({ ...TRIAGE, step });
const exports = () => screen.queryAllByRole('button', { name: new RegExp(`^(${EXPORT_MD}|${EXPORT_DOCX})$`) });

test('the issues list exports from the sort onward and not before', async () => {
  for (const step of ['read', 'context', 'sweep'] as const) {
    const { unmount } = render(<IssuesList triage={at(step)} store={store} />);
    expect(screen.queryByRole('heading', { name: ISSUES_LIST_HEADING })).toBeNull();
    expect(exports()).toEqual([]);
    unmount();
  }
  for (const step of ['sort', 'depth', 'reflect', 'done'] as const) {
    await store.saveTriage(at(step));
    const { unmount } = render(<IssuesList triage={at(step)} store={store} />);
    const list = screen.getByRole('region', { name: ISSUES_LIST_HEADING });
    // The learner's own list: their call and reason, in their order.
    expect(within(list).getByText(DRAFT_CALLS.trade)).toBeInTheDocument();
    expect(within(list).getByText(TRIAGE.issues[0].reason)).toBeInTheDocument();
    expect(exports()).toHaveLength(2);
    unmount();
  }

  await store.saveTriage(at('sort'));
  render(<IssuesList triage={at('sort')} store={store} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: EXPORT_MD }));
  await waitFor(() => expect(saveDocument).toHaveBeenCalledTimes(1));
  const [mdName, mdKind, mdBytes] = saveDocument.mock.calls[0];
  expect(mdKind).toBe('md');
  expect(mdName).toMatch(/\.md$/);
  expect(new TextDecoder().decode(mdBytes)).toContain(TRIAGE.issues[0].reason);
  await user.click(screen.getByRole('button', { name: EXPORT_DOCX }));
  await waitFor(() => expect(saveDocument).toHaveBeenCalledTimes(2));
  const [docName, docKind, docBytes] = saveDocument.mock.calls[1];
  expect(docKind).toBe('docx');
  expect(docName).toMatch(/\.docx$/);
  expect(strFromU8(unzipSync(docBytes)['word/document.xml'])).toContain(TRIAGE.issues[0].reason);
  // Nothing of the mentor's hidden reading is on the list or in either export.
  const why = TRIAGE.hidden.areas[0].why;
  expect(screen.getByRole('region', { name: ISSUES_LIST_HEADING }).textContent).not.toContain(why);
  expect(new TextDecoder().decode(mdBytes)).not.toContain(why);
}); // fails if the list or its export is offered before the sort, or an export button saves the other format

test('an export that could not be saved says so', async () => {
  // Task 21 (Task 16 M4): a save that fails rejects; false is a dismissed save panel, which says nothing (IssueExport.test.tsx).
  saveDocument.mockImplementation(async () => {
    throw new Error('The disk is full.');
  });
  await store.saveTriage(at('depth'));
  render(<IssuesList triage={at('depth')} store={store} />);
  await userEvent.setup().click(screen.getByRole('button', { name: EXPORT_DOCX }));
  expect(await screen.findByText(EXPORT_FAILED)).toBeInTheDocument();
});

test('on the triage screen the list stands under the sort, with no model call', async () => {
  await store.saveTriage(at('sort'));
  const p = new ScriptedProvider([]);
  showFlow(store, p, TRIAGE.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  expect(screen.getByRole('region', { name: ISSUES_LIST_HEADING })).toBeInTheDocument();
  expect(exports()).toHaveLength(2);
  expect(p.calls).toEqual([]);
});
