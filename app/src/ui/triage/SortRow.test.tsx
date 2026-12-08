// The sort's rows after the Task 21 review (Task 18 minors): a "Still needed" line goes once its row is saved, the press reply box shows
// its counter and is capped at the issue text limit, and a saved row shows what was kept rather than a field the call does not keep.
// Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import { ISSUE_TEXT_MAX, type Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { ASK_LABEL, CALL_LABEL, DONE_SORTING, DRAFT_CALLS, PRESS_REPLY_LABEL, REASON_LABEL, SORT_HEADING } from '@/ui/copy-batch-13';
import { SAVE_CALL, UNSAVED_CALL } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const row = (title: string) => within(screen.getByRole('article', { name: title }));
const GOOD_PRESS = 'What in this deal makes the exposure on ending on notice one you can carry?';
const press = (question: string): ScriptEntry => ({ purpose: 'press_call', reply: { weighs: 'stakes', question } });
const SORTING: Triage = { ...TRIAGE, id: 'tri-sort-row', step: 'sort', turns: [] };
const NOTICE = 'Ending on notice';

async function open(t: Triage, script: ScriptEntry[]) {
  await store.saveTriage(t);
  const p = new ScriptedProvider(script);
  showFlow(store, p, t.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  return { p, user: userEvent.setup() };
}

const pick = async (user: ReturnType<typeof userEvent.setup>, c: keyof typeof DRAFT_CALLS) =>
  user.click(within(row(NOTICE).getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS[c] }));

test('a "Still needed" line goes once its row is saved', async () => {
  const { user } = await open(SORTING, [press(GOOD_PRESS)]);
  await pick(user, 'let_go');
  await user.type(row(NOTICE).getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
  await user.click(screen.getByRole('button', { name: DONE_SORTING }));
  expect(await screen.findByText(UNSAVED_CALL(NOTICE))).toBeInTheDocument();
  await user.click(row(NOTICE).getByRole('button', { name: SAVE_CALL }));
  await waitFor(async () => expect((await saved(SORTING.id)).issues.find((i) => i.id === 'i2')?.call).toBe('let_go'));
  await waitFor(() => expect(screen.queryByText(UNSAVED_CALL(NOTICE))).toBeNull());
}); // fails if saving a row leaves the line that named it

test('the press reply box is capped at the issue text limit and counts what is typed', async () => {
  const { user } = await open(SORTING, [press(GOOD_PRESS)]);
  await pick(user, 'let_go');
  await user.type(row(NOTICE).getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
  await user.click(row(NOTICE).getByRole('button', { name: SAVE_CALL }));
  const box = await row(NOTICE).findByRole('textbox', { name: PRESS_REPLY_LABEL });
  expect(box).toHaveAttribute('maxLength', String(ISSUE_TEXT_MAX));
  expect(row(NOTICE).getByText(`0 / ${ISSUE_TEXT_MAX}`)).toBeInTheDocument();
  await user.type(box, 'Yes.');
  expect(row(NOTICE).getByText(`4 / ${ISSUE_TEXT_MAX}`)).toBeInTheDocument();
}); // fails if the reply box has no counter, or a cap other than the issue's

test('a saved row shows what was kept: an ask the call does not keep does not come back', async () => {
  const { user } = await open(SORTING, [press(GOOD_PRESS), press(GOOD_PRESS)]);
  await pick(user, 'fight');
  await user.type(row(NOTICE).getByRole('textbox', { name: ASK_LABEL }), 'One hundred and eighty days.');
  await pick(user, 'let_go');
  await user.type(row(NOTICE).getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
  await user.click(row(NOTICE).getByRole('button', { name: SAVE_CALL }));
  await waitFor(async () => expect((await saved(SORTING.id)).issues.find((i) => i.id === 'i2')?.call).toBe('let_go'));
  expect((await saved(SORTING.id)).issues.find((i) => i.id === 'i2')?.ask).toBe('');
  await pick(user, 'fight');
  expect(row(NOTICE).getByRole('textbox', { name: ASK_LABEL })).toHaveValue('');
}); // fails if the row keeps showing a field the save dropped
