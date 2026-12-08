// The start screen's Task 21 fixes (draft triage): a file over DOC_FILE_BYTES_MAX is refused by its size before any of it is read (finding
// A15), and the refusal's "100 standard pages" and "300,000 characters" are the constants'; a document read or a question typed that the device cannot keep says so,
// not that the file is unreadable, and not nothing (Task 16 M4). Every provider here is scripted.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DOC_FILE_BYTES_MAX, DOC_PAGES_ABOUT, DOC_TEXT_MAX } from '@/doc/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { DOC_REFUSALS, QUESTION_LABEL } from '@/ui/copy-batch-13';
import { NOT_KEPT, QUESTION_SEND } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { TriageStart } from './TriageStart';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

function start(over: Partial<Pick<Store, 'saveTriage'>> = {}) {
  const onStarted = vi.fn();
  const readFile = vi.fn();
  const view = render(
    <TriageStart store={{ getSettings: () => store.getSettings(), saveTriage: (t) => store.saveTriage(t), ...over }} provider={new ScriptedProvider([])} onStarted={onStarted} onCancel={vi.fn()} readFile={readFile} />,
  );
  return { onStarted, readFile, input: view.container.querySelector<HTMLInputElement>('[data-triage-file]')! };
}

test('the too-long refusal names the pages its constants allow', () => {
  expect(DOC_REFUSALS.too_long).toContain(`up to ${DOC_TEXT_MAX.toLocaleString('en-US')} characters, or ${DOC_PAGES_ABOUT} standard pages`);
  expect(DOC_TEXT_MAX).toBe(DOC_PAGES_ABOUT * 3_000);
}); // fails if DOC_TEXT_MAX or the line's page count moves without the other

test('a file over the size limit is refused as too long before any of it is read, and nothing is kept', async () => {
  const { onStarted, readFile, input } = start();
  const big = new File(['x'], 'huge.pdf');
  Object.defineProperty(big, 'size', { value: DOC_FILE_BYTES_MAX + 1 });
  const bytes = vi.spyOn(big, 'arrayBuffer');
  fireEvent.change(input, { target: { files: [big] } });
  expect(await screen.findByText(DOC_REFUSALS.too_long)).toBeInTheDocument();
  expect(bytes).not.toHaveBeenCalled();
  expect(readFile).not.toHaveBeenCalled();
  expect(onStarted).not.toHaveBeenCalled();
  expect(await store.allTriages()).toEqual([]);
}); // fails if the size is not checked before file.arrayBuffer()

test("a document that reads but cannot be kept says it could not be kept, not that it can't be read", async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { readFile, input } = start({ saveTriage: async () => Promise.reject(new Error('The disk is full.')) });
  readFile.mockResolvedValue({
    ok: true,
    kind: 'docx',
    name: 'a.docx',
    pages: null,
    lines: ['1. Fees', 'Customer will pay each invoice within thirty days.'].map((text) => ({ text, page: null, number: null, heading: false })),
  });
  fireEvent.change(input, { target: { files: [new File([readFileSync('src/doc/fixtures/msa-autonumber.docx')], 'a.docx')] } });
  expect(await screen.findByText(NOT_KEPT)).toBeInTheDocument();
  expect(screen.queryByText(DOC_REFUSALS.unreadable)).toBeNull();
  warn.mockRestore();
}); // fails if a failed keep is reported as DOC_REFUSALS.unreadable

test('a question that cannot be kept says so', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  start({ saveTriage: async () => Promise.reject(new Error('The disk is full.')) });
  const user = userEvent.setup();
  await user.type(screen.getByRole('textbox', { name: QUESTION_LABEL }), 'Can we text shoppers a coupon?');
  await user.click(screen.getByRole('button', { name: QUESTION_SEND }));
  await waitFor(() => expect(screen.getByText(NOT_KEPT)).toBeInTheDocument());
  warn.mockRestore();
}); // fails if a failed question save shows nothing
