// The product-counsel calls in the sort (draft triage, Task 18; spec §6.10, rev. 12-07): a product document's issues and a question's
// take the product calls, whether it can be undone asked first; a gap row shows its topic and question and takes the same calls; a
// change or hold needs what it costs the team; and a one-way door let follow after launch draws one press. Every provider is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PRODUCT_CONSIDERATION_LINES } from '@/engine/triage/product';
import { anIssue, PRODUCT_TRIAGE, QUESTION_TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Issue, Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import {
  ALTERNATIVE_LABEL, CALL_LABEL, CHANGE_LABEL, COST_LABEL, DRAFT_CALLS, ISSUE_NEEDED, NO, NOT_ADDRESSED, PRODUCT_CALLS, QUESTION_FOR_TEAM, QUOTE_LABEL,
  REASON_LABEL, SORT_HEADING, SPECIALIST_FLAG, SPECIALIST_QUESTION_LABEL, UNDOABLE_QUESTION, YES,
} from '@/ui/copy-batch-13';
import { SAVE_CALL, UNDO_REASON_LABEL, UNDO_REASON_NEEDED, UNDOABLE_NEEDED } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const issueOf = async (id: string, issueId: string): Promise<Issue> => (await saved(id)).issues.find((i) => i.id === issueId)!;
const row = (title: string) => within(screen.getByRole('article', { name: title }));
const mentorLines = () => Array.from(document.querySelectorAll('[data-speaker="mentor"]')).map((e) => e.textContent);
const pressCalls = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'press_call');

/** An issue as the sweep left it: nothing decided. */
const undecided = (i: Issue): Issue => ({
  ...i, call: null, reason: '', ask: '', fallback: '', undoable: null, undoReason: '', specialist: null, cost: '', habits: [], help: [], press: null,
});
/** The kit's product document at the sort, nothing decided on either issue and no advice yet. */
const PRODUCT: Triage = { ...PRODUCT_TRIAGE, id: 'tri-prod-sort', issues: PRODUCT_TRIAGE.issues.map(undecided), advice: null };
const SENT = 'Summaries leave the store';
const SIGNS = 'Telling shoppers about the cameras';

async function open(t: Triage, script: ScriptEntry[]) {
  await store.saveTriage(t);
  const p = new ScriptedProvider(script);
  showFlow(store, p, t.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  return { p, user: userEvent.setup() };
}

type User = ReturnType<typeof userEvent.setup>;
const choose = async (user: User, title: string, group: string, option: string) =>
  user.click(within(row(title).getByRole('group', { name: group })).getByRole('radio', { name: option }));
const typeIn = async (user: User, title: string, label: string, text: string) => user.type(row(title).getByRole('textbox', { name: label }), text);

test("a product document's issues take the product calls, and a gap row takes a call like any other", async () => {
  const { p, user } = await open(PRODUCT, []);
  // Each row's first call is whether it can be undone, and the calls are the product's.
  for (const title of [SENT, SIGNS]) {
    const groups = row(title).getAllByRole('group').map((g) => g.getAttribute('aria-label') ?? g.querySelector('legend')?.textContent);
    expect(groups[0]).toBe(UNDOABLE_QUESTION);
    const calls = within(row(title).getByRole('group', { name: CALL_LABEL })).getAllByRole('radio').map((r) => r.getAttribute('aria-label') ?? (r.closest('label')?.textContent));
    expect(calls).toEqual(Object.values(PRODUCT_CALLS));
    expect(row(title).queryByRole('radio', { name: DRAFT_CALLS.fight })).toBeNull();
  }
  // The passage row shows its quote; the gap row its topic and its question in place of one.
  expect(row(SENT).getByText(QUOTE_LABEL)).toBeInTheDocument();
  expect(row(SIGNS).queryByText(QUOTE_LABEL)).toBeNull();
  expect(row(SIGNS).getByText(NOT_ADDRESSED)).toBeInTheDocument();
  expect(row(SIGNS).getByText(new RegExp(`${QUESTION_FOR_TEAM}: Will shoppers be told`))).toBeInTheDocument();

  // The gap takes a call; with the undoable unanswered it is not saved, and that is named first.
  await choose(user, SIGNS, CALL_LABEL, PRODUCT_CALLS.fine);
  await typeIn(user, SIGNS, REASON_LABEL, 'The plan can add signs at any time.');
  await user.click(row(SIGNS).getByRole('button', { name: SAVE_CALL }));
  expect(await row(SIGNS).findByText(UNDOABLE_NEEDED)).toBeInTheDocument();
  expect((await issueOf(PRODUCT.id, 'p2')).call).toBeNull();

  await choose(user, SIGNS, UNDOABLE_QUESTION, YES);
  // A yes or no goes with the learner's reason: without one, the call is not saved.
  await user.click(row(SIGNS).getByRole('button', { name: SAVE_CALL }));
  expect(await row(SIGNS).findByText(UNDO_REASON_NEEDED)).toBeInTheDocument();
  expect(row(SIGNS).queryByText(UNDOABLE_NEEDED)).toBeNull();
  expect((await issueOf(PRODUCT.id, 'p2')).call).toBeNull();
  await typeIn(user, SIGNS, UNDO_REASON_LABEL, 'Signs can go up later.');
  await user.click(row(SIGNS).getByRole('checkbox', { name: SPECIALIST_FLAG }));
  await typeIn(user, SIGNS, SPECIALIST_QUESTION_LABEL, 'Which states need signs at the door?');
  await user.click(row(SIGNS).getByRole('button', { name: SAVE_CALL }));
  await waitFor(async () =>
    expect(await issueOf(PRODUCT.id, 'p2')).toMatchObject({
      call: 'fine', reason: 'The plan can add signs at any time.', undoable: true, undoReason: 'Signs can go up later.', specialist: 'Which states need signs at the door?',
      gap: PRODUCT_TRIAGE.issues[1].gap,
    }),
  );
  expect(row(SIGNS).queryByText(UNDOABLE_NEEDED)).toBeNull();
  expect(row(SIGNS).queryByText(UNDO_REASON_NEEDED)).toBeNull();
  // fine as is draws no press
  expect(p.calls).toEqual([]);
}); // fails if a product issue shows the draft calls, the undoable is not asked first or not required, or a gap cannot take a call

test('a change with no cost shows what is still needed and is not saved', async () => {
  const { p, user } = await open(PRODUCT, []);
  await choose(user, SENT, UNDOABLE_QUESTION, NO);
  await typeIn(user, SENT, UNDO_REASON_LABEL, 'Data already sent cannot be called back.');
  await choose(user, SENT, CALL_LABEL, PRODUCT_CALLS.change);
  await typeIn(user, SENT, CHANGE_LABEL, 'Send only counts per shelf.');
  await typeIn(user, SENT, ALTERNATIVE_LABEL, 'Send summaries with no time stamps finer than an hour.');
  await typeIn(user, SENT, REASON_LABEL, 'The summaries could still single out a shopper.');
  expect(row(SENT).getByRole('textbox', { name: COST_LABEL })).toBeInTheDocument();
  await user.click(row(SENT).getByRole('button', { name: SAVE_CALL }));
  expect(await row(SENT).findByText(ISSUE_NEEDED.cost)).toBeInTheDocument();
  expect(await issueOf(PRODUCT.id, 'p1')).toEqual(PRODUCT.issues[0]);
  expect(p.calls).toEqual([]);

  await typeIn(user, SENT, COST_LABEL, 'About two weeks of work on the store server.');
  await user.click(row(SENT).getByRole('button', { name: SAVE_CALL }));
  await waitFor(async () => expect((await issueOf(PRODUCT.id, 'p1')).cost).toBe('About two weeks of work on the store server.'));
  expect(row(SENT).queryByText(ISSUE_NEEDED.cost)).toBeNull();
}); // fails if a change is saved without what it costs the team

test('one-way door after launch draws one press for a product question', async () => {
  const ONE_WAY = 'What makes letting data already collected follow after launch safe here?';
  const q: Triage = { ...QUESTION_TRIAGE, id: 'tri-q-sort', issues: [undecided(anIssue({ ...QUESTION_TRIAGE.issues[0] }))], advice: null };
  const { p, user } = await open(q, [{ purpose: 'press_call', reply: { weighs: 'one_way', question: ONE_WAY } }]);
  const title = 'Consent to texts';
  await choose(user, title, UNDOABLE_QUESTION, NO);
  await typeIn(user, title, UNDO_REASON_LABEL, 'A text sent cannot be unsent.');
  await choose(user, title, CALL_LABEL, PRODUCT_CALLS.after_launch);
  await typeIn(user, title, REASON_LABEL, 'Consent can be gathered in the first week.');
  // after launch asks for no change and no cost
  expect(row(title).queryByRole('textbox', { name: COST_LABEL })).toBeNull();
  await user.click(row(title).getByRole('button', { name: SAVE_CALL }));
  await waitFor(() => expect(mentorLines()).toEqual([ONE_WAY]));
  expect(pressCalls(p)).toHaveLength(1);
  // the press was framed by the one-way door's consideration
  expect(pressCalls(p)[0].user).toContain(PRODUCT_CONSIDERATION_LINES.one_way);
  expect((await issueOf(q.id, 'q1')).press).toMatchObject({ question: ONE_WAY, weighs: 'one_way', callAtPress: 'after_launch' });

  // saved again, it is not pressed again
  await user.click(row(title).getByRole('button', { name: SAVE_CALL }));
  await new Promise((r) => setTimeout(r, 30));
  expect(pressCalls(p)).toHaveLength(1);
}); // fails if the product lens uses the draft press, or presses a one-way door more than once
