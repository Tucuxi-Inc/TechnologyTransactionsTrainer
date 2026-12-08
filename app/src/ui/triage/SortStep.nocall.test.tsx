// The sort's done check after the lead's Task 21 ruling on A11 ("Yes, require a call"): Done sorting stays on the sort while any issue
// has no call, and names each such issue (NO_CALL, M318), as it names a row not yet saved. Nothing moves, the map is not touched and no
// call is made. Once every issue has a call, Done sorting goes on. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { CALL_LABEL, DEPTH_HEADING, DONE_SORTING, DRAFT_CALLS, REASON_LABEL, SORT_HEADING } from '@/ui/copy-batch-13';
import { NO_CALL, SAVE_CALL } from '@/ui/copy-batch-14';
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
/** The kit's draft at the sort: the cap has a call (a trade); ending on notice has none. */
const SORTING: Triage = { ...TRIAGE, id: 'tri-sort-nocall', step: 'sort', turns: [] };
const NOTICE = 'Ending on notice';
const CAP = 'The cap on liability';

test('Done sorting stays on the sort while an issue has no call, names it, and goes on once it has one', async () => {
  await store.saveTriage(SORTING);
  const p = new ScriptedProvider([press(GOOD_PRESS)]);
  showFlow(store, p, SORTING.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  const user = userEvent.setup();

  await user.click(screen.getByRole('button', { name: DONE_SORTING }));
  expect(await screen.findByText(NO_CALL(NOTICE))).toBeInTheDocument();
  // Only the issue with no call is named; the one with a call is not.
  expect(screen.queryByText(NO_CALL(CAP))).toBeNull();
  expect(screen.getByRole('heading', { name: SORT_HEADING })).toBeInTheDocument();
  expect((await saved(SORTING.id)).step).toBe('sort');
  expect(await store.getHabits()).toEqual([]);
  expect(p.calls).toEqual([]);

  // A call on it: its line goes, and Done sorting goes on.
  const r = row(NOTICE);
  await user.click(within(r.getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS.let_go }));
  await user.type(r.getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
  await user.click(r.getByRole('button', { name: SAVE_CALL }));
  await waitFor(() => expect(screen.queryByText(NO_CALL(NOTICE))).toBeNull());
  await screen.findByText(GOOD_PRESS);
  await user.click(screen.getByRole('button', { name: DONE_SORTING }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  expect((await saved(SORTING.id)).step).toBe('depth');
}); // fails if Done sorting moves on with an issue that has no call, or does not name it

test('every issue with no call is named, one line each', async () => {
  const none: Triage = { ...SORTING, id: 'tri-sort-none', issues: SORTING.issues.map((i) => ({ ...i, call: null, reason: '', ask: '', fallback: '' })) };
  await store.saveTriage(none);
  showFlow(store, new ScriptedProvider([]), none.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  await userEvent.setup().click(screen.getByRole('button', { name: DONE_SORTING }));
  const alert = await screen.findByRole('alert');
  expect(Array.from(alert.querySelectorAll('p')).map((e) => e.textContent)).toEqual([NO_CALL(CAP), NO_CALL(NOTICE)]);
  expect((await saved(none.id)).step).toBe('sort');
}); // fails if Done sorting names only some of the issues with no call
