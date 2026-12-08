// The sort (draft triage, Task 18; spec §6.5): a call on each issue with the learner's reason, the mentor's press once a reason is
// given and only when one is due, the learner's call kept as theirs, the issues put in order with buttons, the help buttons drawn from
// the habit's card with no call, and the habit map moved at "Done sorting". Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readBack } from '@/engine/triage/evidence';
import { MENTOR_STANCE, PRESUMES, RULE_WORDS } from '@/engine/triage/press';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Issue, Triage } from '@/engine/triage/types';
import type { HabitRecord } from '@/engine/progress';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import {
  ASK_LABEL, CALL_LABEL, DONE_SORTING, DRAFT_CALLS, FALLBACK_LABEL, ISSUE_NEEDED, KEEP_CALL, MOVE_DOWN, MOVE_UP, PRESS_REPLY_LABEL, REASON_LABEL,
  SORT_HEADING, DEPTH_HEADING,
} from '@/ui/copy-batch-13';
import { SAVE_CALL, STEP_LATER, UNSAVED_CALL } from '@/ui/copy-batch-14';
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

/**
 * A press that passes the device's checks on the kit's draft: it weighs the stakes line ("…the amount at stake and the exposure are
 * large") and asks what in this deal makes the call right.
 */
const GOOD_PRESS = 'What in this deal makes the exposure on ending on notice one you can carry?';
/** A press that says what the mentor would do: the device refuses it and asks again; it is never shown. */
const STANCE_PRESS = 'I would fight this one; what makes the exposure on ending on notice one you can carry?';
const press = (question: string): ScriptEntry => ({ purpose: 'press_call', reply: { weighs: 'stakes', question } });

/** The kit's draft at the sort, its reading complete: the cap (a trade, made) and ending on notice (no call yet). */
const SORTING: Triage = { ...TRIAGE, id: 'tri-sort', step: 'sort', turns: [] };
const NOTICE = 'Ending on notice';
const CAP = 'The cap on liability';

async function open(t: Triage, script: ScriptEntry[]) {
  await store.saveTriage(t);
  const p = new ScriptedProvider(script);
  const view = showFlow(store, p, t.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  return { p, user: userEvent.setup(), ...view };
}

/** Makes `call` on the row titled `title` with `reason` (blank: none typed) and saves it. */
async function call(user: ReturnType<typeof userEvent.setup>, title: string, c: keyof typeof DRAFT_CALLS, reason: string) {
  const r = row(title);
  await user.click(within(r.getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS[c] }));
  const box = r.getByRole('textbox', { name: REASON_LABEL });
  await user.clear(box);
  if (reason !== '') await user.type(box, reason);
  await user.click(r.getByRole('button', { name: SAVE_CALL }));
}

describe('the press', () => {
  test('a press shows only after a reason is given, and never says what the mentor would do', async () => {
    const { p, user } = await open(SORTING, [press(STANCE_PRESS), press(GOOD_PRESS)]);
    await call(user, NOTICE, 'let_go', '');
    expect(await row(NOTICE).findByText(ISSUE_NEEDED.reason)).toBeInTheDocument();
    expect(p.calls).toEqual([]);
    expect((await issueOf(SORTING.id, 'i2')).call).toBeNull();

    await user.type(row(NOTICE).getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
    await user.click(row(NOTICE).getByRole('button', { name: SAVE_CALL }));
    await waitFor(() => expect(mentorLines()).toEqual([GOOD_PRESS]));
    // the refused reply was asked again and is nowhere on screen
    expect(pressCalls(p)).toHaveLength(2);
    expect(document.body.textContent).not.toContain('I would fight');
    for (const line of mentorLines()) for (const guard of [MENTOR_STANCE, PRESUMES, RULE_WORDS]) expect(line).not.toMatch(guard);
    const i2 = await issueOf(SORTING.id, 'i2');
    expect(i2).toMatchObject({ call: 'let_go', reason: 'Ninety days is time enough to move the reports.' });
    expect(i2.press).toMatchObject({ question: GOOD_PRESS, weighs: 'stakes', reply: null, callAtPress: 'let_go' });
    // the habits were fixed on this first call
    expect(i2.habits.length).toBeGreaterThan(0);
    expect((await saved(SORTING.id)).calls.press_call).toBe(2);
  }); // fails if a press is asked before a reason is saved, or a refused press is shown

  test("keeping the call after a press records the learner's call, not the mentor's", async () => {
    const { user } = await open(SORTING, [press(GOOD_PRESS)]);
    await call(user, NOTICE, 'let_go', 'Ninety days is time enough to move the reports.');
    await screen.findByText(GOOD_PRESS);
    await user.type(row(NOTICE).getByRole('textbox', { name: PRESS_REPLY_LABEL }), 'The reports can move to another vendor in that time.');
    await user.click(row(NOTICE).getByRole('button', { name: KEEP_CALL }));
    await waitFor(async () => expect((await issueOf(SORTING.id, 'i2')).press?.reply).toBe('The reports can move to another vendor in that time.'));
    const t = await saved(SORTING.id);
    const i2 = t.issues.find((i) => i.id === 'i2')!;
    expect(i2.call).toBe('let_go');
    expect(i2.press).toMatchObject({ weighs: 'stakes', callAtPress: 'let_go' });
    expect(readBack(t).pressed).toEqual([{ issueId: 'i2', question: GOOD_PRESS, reply: 'The reports can move to another vendor in that time.', kept: true }]);
  }); // fails if keeping the call records anything of the press (its weighs) as the call

  test('the call is pressed once: saving it again asks nothing more', async () => {
    const { p, user } = await open(SORTING, [press(GOOD_PRESS)]);
    await call(user, NOTICE, 'let_go', 'Ninety days is time enough to move the reports.');
    await screen.findByText(GOOD_PRESS);
    await call(user, NOTICE, 'accept', 'The notice period is fair to both of us.');
    await waitFor(async () => expect((await issueOf(SORTING.id, 'i2')).call).toBe('accept'));
    expect(pressCalls(p)).toHaveLength(1);
    expect((await issueOf(SORTING.id, 'i2')).press).toMatchObject({ question: GOOD_PRESS, callAtPress: 'let_go' });
  }); // fails if a pressed issue is pressed again, or a later call writes over the press

  test('the habits fixed on the first call stay on a later call', async () => {
    // The cap was called (a trade) with why-now fixed on it; the issue's text alone would pick other habits today.
    const { p, user } = await open(SORTING, []);
    await call(user, CAP, 'accept', 'The cap is in line with the fees.');
    await waitFor(async () => expect((await issueOf(SORTING.id, 'i1')).call).toBe('accept'));
    expect((await issueOf(SORTING.id, 'i1')).habits).toEqual(['why-now']);
    // an accept asks for nothing, so the trade's ask and fallback are not kept on it
    expect(await issueOf(SORTING.id, 'i1')).toMatchObject({ ask: '', fallback: '', reason: 'The cap is in line with the fees.' });
    expect(p.calls).toEqual([]);
  }); // fails if the habits are worked out again on a call after the first, or a call keeps fields that do not go with it
});

describe('the calls', () => {
  test('fight without an ask cannot be saved; let go needs only a reason', async () => {
    const { p, user } = await open(SORTING, [press(GOOD_PRESS)]);
    await call(user, NOTICE, 'fight', 'We need a longer notice period.');
    expect(await row(NOTICE).findByText(ISSUE_NEEDED.ask)).toBeInTheDocument();
    expect((await issueOf(SORTING.id, 'i2')).call).toBeNull();
    expect(row(NOTICE).getByRole('textbox', { name: ASK_LABEL })).toBeInTheDocument();
    expect(row(NOTICE).getByRole('textbox', { name: FALLBACK_LABEL })).toBeInTheDocument();

    await call(user, NOTICE, 'let_go', 'Ninety days is time enough to move the reports.');
    await waitFor(async () => expect((await issueOf(SORTING.id, 'i2')).call).toBe('let_go'));
    expect(row(NOTICE).queryByText(ISSUE_NEEDED.ask)).toBeNull();
    // let go asks for no ask and no fallback
    expect(row(NOTICE).queryByRole('textbox', { name: ASK_LABEL })).toBeNull();
    await waitFor(() => expect(pressCalls(p)).toHaveLength(1));
  }); // fails if the save skips issueComplete, or the ask is asked of a let go
});

describe('the order', () => {
  test('the order buttons move a row and the list shows the learner\'s order', async () => {
    const { user } = await open(SORTING, []);
    const titles = () => screen.getAllByRole('article').map((a) => a.getAttribute('aria-label'));
    expect(titles()).toEqual([CAP, NOTICE]);
    expect(screen.getByRole('button', { name: MOVE_UP(CAP) })).toBeDisabled();
    expect(screen.getByRole('button', { name: MOVE_DOWN(NOTICE) })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: MOVE_DOWN(CAP) }));
    await waitFor(() => expect(titles()).toEqual([NOTICE, CAP]));
    expect((await saved(SORTING.id)).order).toEqual(['i2', 'i1']);
    await user.click(screen.getByRole('button', { name: MOVE_DOWN(NOTICE) }));
    await waitFor(() => expect(titles()).toEqual([CAP, NOTICE]));
    expect((await saved(SORTING.id)).order).toEqual(['i1', 'i2']);
  }); // fails if a move does not swap the row with its neighbor in the saved order, or the list ignores the order
});

describe('help and the habit map', () => {
  test('Show me makes the issue shown and is counted', async () => {
    // Every issue has a call, so Done sorting may go on (the lead's ruling on A11, Task 21 follow-on): ending on notice is let go.
    const called: Triage = {
      ...SORTING,
      issues: SORTING.issues.map((i) => (i.id === 'i2' ? { ...i, call: 'let_go', reason: 'Ninety days is time enough to move the reports.' } : i)),
    };
    const { p, user } = await open(called, []);
    const criterion = testContent().habit('why-now').criteria[0];
    await user.click(row(CAP).getByRole('button', { name: 'Show me' }));
    expect(await row(CAP).findByText(criterion.reasoning)).toBeInTheDocument();
    await waitFor(async () => expect((await issueOf(SORTING.id, 'i1')).help).toEqual(['nudge', 'show']));
    expect(p.calls).toEqual([]);

    await user.click(screen.getByRole('button', { name: DONE_SORTING }));
    await screen.findByRole('heading', { name: DEPTH_HEADING });
    expect(screen.queryByText(STEP_LATER)).toBeNull();
    expect((await saved(SORTING.id)).step).toBe('depth');
    const habits = await store.getHabits<HabitRecord>();
    const why = habits.find((h) => h.habit === 'why-now')!;
    expect(why.evidence).toEqual([expect.objectContaining({ outcome: 'shown', source: 'triage', scenarioId: `triage:${SORTING.id}` })]);
  }); // fails if Show me is not recorded on the issue, calls a model, or Done sorting does not fold the triage into the map

  test('Nudge me and Make it smaller show the criterion\'s nudge and first smaller step, with no call', async () => {
    const { p, user } = await open(SORTING, []);
    const criterion = testContent().habit('why-now').criteria[0];
    await user.click(row(CAP).getByRole('button', { name: 'Make it smaller' }));
    expect(await row(CAP).findByText(criterion.smaller_steps[0])).toBeInTheDocument();
    await user.click(row(CAP).getByRole('button', { name: 'Nudge me' }));
    expect(await row(CAP).findByText(criterion.nudge)).toBeInTheDocument();
    await waitFor(async () => expect((await issueOf(SORTING.id, 'i1')).help).toEqual(['nudge', 'smaller', 'nudge']));
    expect(p.calls).toEqual([]);
  }); // fails if a help button shows anything but the card's own words, or makes a call
});

describe('done sorting', () => {
  test('a typed but unsaved reason blocks Done, names the row, keeps the text and makes no call; after saving, Done goes on', async () => {
    const { p, user } = await open(SORTING, [press(GOOD_PRESS)]);
    const r = row(NOTICE);
    await user.click(within(r.getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS.let_go }));
    await user.type(r.getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
    await user.click(screen.getByRole('button', { name: DONE_SORTING }));
    expect(await screen.findByText(UNSAVED_CALL(NOTICE))).toBeInTheDocument();
    // only the row with unsaved changes is named
    expect(screen.queryByText(UNSAVED_CALL(CAP))).toBeNull();
    expect(screen.getByRole('heading', { name: SORT_HEADING })).toBeInTheDocument();
    expect((await saved(SORTING.id)).step).toBe('sort');
    expect(row(NOTICE).getByRole('textbox', { name: REASON_LABEL })).toHaveValue('Ninety days is time enough to move the reports.');
    expect((await issueOf(SORTING.id, 'i2')).call).toBeNull();
    expect(p.calls).toEqual([]);
    expect(await store.getHabits()).toEqual([]);

    await user.click(row(NOTICE).getByRole('button', { name: SAVE_CALL }));
    await screen.findByText(GOOD_PRESS);
    await user.click(screen.getByRole('button', { name: DONE_SORTING }));
    await screen.findByRole('heading', { name: DEPTH_HEADING });
    expect((await saved(SORTING.id)).step).toBe('depth');
  }); // fails if Done sorting moves on, or saves the row itself, while a row has unsaved changes
});

/** Focus rests on a usable control or heading inside the screen, never on nothing (SessionView's keyboard test). */
function expectFocusPlaced() {
  const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
  expect(a).not.toBeNull();
  expect(a).not.toBe(document.body);
  expect(a!.disabled ?? false).toBe(false);
  expect(a!.closest('section')).not.toBeNull();
}

test('the whole sort can be done with the keyboard', async () => {
  const { user } = await open(SORTING, [press(GOOD_PRESS)]);
  const enter = async (el: HTMLElement) => {
    el.focus();
    await user.keyboard('{Enter}');
    await waitFor(expectFocusPlaced);
  };
  const typeIn = async (el: HTMLElement, text: string) => {
    el.focus();
    await user.keyboard(text);
  };

  // A call by keyboard: the radio with Space, the reason typed, Save with Enter.
  const r = row(NOTICE);
  within(r.getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS.let_go }).focus();
  await user.keyboard(' ');
  expect(within(r.getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS.let_go })).toBeChecked();
  await typeIn(r.getByRole('textbox', { name: REASON_LABEL }), 'Ninety days is time enough to move the reports.');
  await enter(r.getByRole('button', { name: SAVE_CALL }));
  // The press arrives, and focus waits in its reply box.
  await screen.findByText(GOOD_PRESS);
  await waitFor(() => expect(document.activeElement).toBe(row(NOTICE).getByRole('textbox', { name: PRESS_REPLY_LABEL })));
  await user.keyboard('The reports can move in that time.');
  await enter(row(NOTICE).getByRole('button', { name: KEEP_CALL }));

  // The order by keyboard: focus stays on the moved row's button.
  await enter(screen.getByRole('button', { name: MOVE_UP(NOTICE) }));
  await waitFor(async () => expect((await saved(SORTING.id)).order).toEqual(['i2', 'i1']));
  await enter(screen.getByRole('button', { name: DONE_SORTING }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: DEPTH_HEADING })));
  const t = await saved(SORTING.id);
  expect(t.step).toBe('depth');
  expect(t.issues.find((i) => i.id === 'i2')).toMatchObject({ call: 'let_go', press: { reply: 'The reports can move in that time.' } });
}); // fails if any part of the sort needs a pointer, or focus is left on nothing after an action
