// The lead's ruling on "Keep my call" with an empty reply ("Yes, require a reason"): after the mentor's press, Keep my call and Change
// my call cannot be pressed until the answer box holds something (the app's rule for a learner's reply, `sendable`), and a line tied to
// both buttons says why. Nothing is kept while it is empty. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { CALL_LABEL, CHANGE_CALL, DRAFT_CALLS, KEEP_CALL, PRESS_REPLY_LABEL, REASON_LABEL, SORT_HEADING } from '@/ui/copy-batch-13';
import { PRESS_REPLY_NEEDED, SAVE_CALL } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const GOOD_PRESS = 'What in this deal makes the exposure on ending on notice one you can carry?';
const SORTING: Triage = { ...TRIAGE, id: 'tri-press-reply', step: 'sort', turns: [] };
const NOTICE = 'Ending on notice';
const row = () => within(screen.getByRole('article', { name: NOTICE }));

test('Keep my call and Change my call wait for an answer that is more than blanks, and say so; once there is one, Keep keeps it', async () => {
  await store.saveTriage(SORTING);
  const p = new ScriptedProvider([{ purpose: 'press_call', reply: { weighs: 'stakes', question: GOOD_PRESS } }]);
  showFlow(store, p, SORTING.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  const user = userEvent.setup();
  await user.click(within(row().getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS.let_go }));
  await user.type(row().getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
  await user.click(row().getByRole('button', { name: SAVE_CALL }));
  await screen.findByText(GOOD_PRESS);

  const keep = row().getByRole('button', { name: KEEP_CALL });
  const change = row().getByRole('button', { name: CHANGE_CALL });
  const box = row().getByRole('textbox', { name: PRESS_REPLY_LABEL });
  for (const typed of ['', '   \n ']) {
    await user.clear(box);
    if (typed !== '') await user.type(box, typed);
    for (const b of [keep, change]) {
      expect(b).toBeDisabled();
      expect(b).toHaveAccessibleDescription(PRESS_REPLY_NEEDED);
    }
    expect(row().getByText(PRESS_REPLY_NEEDED)).toBeInTheDocument();
  }
  // Nothing was kept on the press.
  expect((await store.getTriage<Triage>(SORTING.id))!.issues.find((i) => i.id === 'i2')!.press?.reply).toBeNull();

  await user.type(box, 'The reports can move in that time.');
  for (const b of [keep, change]) {
    expect(b).toBeEnabled();
    expect(b).not.toHaveAccessibleDescription(PRESS_REPLY_NEEDED);
  }
  expect(row().queryByText(PRESS_REPLY_NEEDED)).toBeNull();
  await user.click(keep);
  await within(screen.getByRole('article', { name: NOTICE })).findByText(/The reports can move in that time\./);
  expect((await store.getTriage<Triage>(SORTING.id))!.issues.find((i) => i.id === 'i2')!.press?.reply).toBe('The reports can move in that time.');
}); // fails if Keep or Change can be pressed with a blank answer, or the line is not tied to them
