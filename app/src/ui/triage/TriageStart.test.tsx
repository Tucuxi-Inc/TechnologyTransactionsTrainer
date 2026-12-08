// The start screen (draft triage, Task 16): a document is read on the device and kept as a triage before any notice; a file it cannot
// read is turned away with its line, nothing kept; a question over the limit is refused on the device, nothing kept.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { OWN_TEXT_MAX } from '@/content/schema';
import { TriageSchema, type Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { DOC_REFUSALS, QUESTION_LABEL, QUESTION_TOO_LONG, START_UPLOAD } from '@/ui/copy-batch-13';
import { QUESTION_DESTINATION, QUESTION_SEND } from '@/ui/copy-batch-14';
import { PROVIDER_NAME } from '@/ui/own/SendNotice';
import { freshStore } from '@/ui/session/session-test-kit';
import { TriageStart } from './TriageStart';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

const fixture = (name: string): File => new File([readFileSync(`src/doc/fixtures/${name}`)], name);

function start() {
  const p = new ScriptedProvider([]);
  const onStarted = vi.fn();
  const view = render(<TriageStart store={store} provider={p} onStarted={onStarted} onCancel={vi.fn()} />);
  return { p, onStarted, input: view.container.querySelector<HTMLInputElement>('[data-triage-file]')! };
}

test('the upload takes PDF and Word files only, through a file chooser opened by its button', async () => {
  const { input } = start();
  expect(input.type).toBe('file');
  expect(input.accept).toBe('.pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const click = vi.spyOn(input, 'click');
  await userEvent.setup().click(screen.getByRole('button', { name: START_UPLOAD }));
  expect(click).toHaveBeenCalledOnce();
});

test('a .docx is read on the device and kept as a triage, titled by its name, with its own sections, before any call', async () => {
  const { p, onStarted, input } = start();
  fireEvent.change(input, { target: { files: [fixture('msa-autonumber.docx')] } });
  await waitFor(() => expect(onStarted).toHaveBeenCalledOnce());
  const id = onStarted.mock.calls[0][0] as string;
  const t = TriageSchema.parse(await store.getTriage(id)) as Triage;
  expect(t).toMatchObject({ id, title: 'msa-autonumber', step: 'read', consent: null, reading: null, context: null });
  // Word's automatic numbering, as Word shows it (it is not in the text runs).
  expect('sections' in t.source && t.source.sections.map((s) => s.number)).toEqual([null, '1', '1.1', '1.2', '2', '2.1', null]);
  expect(p.calls).toEqual([]);
});

test('an old .doc renamed or not, an encrypted PDF and an empty .docx are each turned away with their line, and nothing is kept', async () => {
  const { onStarted, input } = start();
  for (const [file, why] of [['old-word.doc', 'not_supported'], ['encrypted.pdf', 'encrypted'], ['empty.docx', 'empty']] as const) {
    fireEvent.change(input, { target: { files: [fixture(file)] } });
    expect(await screen.findByText(DOC_REFUSALS[why])).toBeInTheDocument();
  }
  expect(onStarted).not.toHaveBeenCalled();
  expect(await store.allTriages()).toEqual([]);
});

test('a question over the limit is refused on the device with its line, and nothing is kept or sent', async () => {
  const { p, onStarted } = start();
  const user = userEvent.setup();
  expect(screen.getByText(QUESTION_DESTINATION(PROVIDER_NAME.scripted, 'scripted'))).toBeInTheDocument();
  await user.click(screen.getByLabelText(QUESTION_LABEL));
  await user.paste('a'.repeat(OWN_TEXT_MAX + 1));
  expect(screen.getByText(QUESTION_TOO_LONG(OWN_TEXT_MAX + 1, OWN_TEXT_MAX))).toBeInTheDocument();
  const send = screen.getByRole('button', { name: QUESTION_SEND });
  expect(send).toBeDisabled();
  await user.click(send);
  expect(onStarted).not.toHaveBeenCalled();
  expect(await store.allTriages()).toEqual([]);
  expect(p.calls).toEqual([]);
});
