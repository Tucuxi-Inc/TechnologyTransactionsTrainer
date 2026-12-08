// Focus through an issue's Edit and Remove (draft triage, Task 21 residual): each step unmounts the button pressed, so focus is sent on
// to the step's own control and never rests on nothing; a removed row hands it to a neighbour row, else to the list's way back in. The
// same in the sweep and the sort. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TRIAGE, anIssue, quoteOf } from '@/engine/triage/triage-test-kit';
import { splitSections } from '@/engine/triage/sections';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { ADD_ISSUE, ISSUE_TITLE_LABEL, SORT_HEADING } from '@/ui/copy-batch-13';
import { EDIT_ISSUE, KEEP_TRIAGE, REMOVE_ISSUE, REMOVE_ISSUE_CONFIRM, SAVE_ISSUE_EDIT, START_CANCEL } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});
const saved = async (id: string) => (await store.getTriage<Triage>(id))!;

const A = 'Provider may use Customer data to improve its services.';
const B = "Each party's total liability is capped at the fees paid in the twelve months before the claim.";
const C = 'Either party may end this Agreement on ninety days written notice.';
const DOC = splitSections(['4. Data', A, '9. Liability', B, '12. Term', C].map((text) => ({ text, page: null, number: null, heading: false })));

/** Three issues on three clauses, at the sweep or the sort (independent: no coach is due as anything changes). */
function three(step: 'sweep' | 'sort'): Triage {
  const issues = [
    anIssue({ id: 'a', title: 'Data use', area: 'data', quote: quoteOf(DOC.docText, DOC.sections, A) }),
    anIssue({ id: 'b', title: 'The cap', area: 'liability', quote: quoteOf(DOC.docText, DOC.sections, B) }),
    anIssue({ id: 'c', title: 'Ending on notice', area: 'term', quote: quoteOf(DOC.docText, DOC.sections, C) }),
  ];
  return {
    ...TRIAGE, id: `tri-focus-${step}`, level: 'independent', step, sweepDone: step === 'sort', turns: [],
    source: { name: 'draft.docx', docText: DOC.docText, sections: DOC.sections },
    hidden: { ...TRIAGE.hidden, chunksRead: 1, chunksTotal: 1 },
    issues, order: issues.map((i) => i.id),
  };
}

const button = (name: string) => screen.getByRole('button', { name });
/** The edit's own title box, not the sweep's Add issue form's. */
const editBox = () => screen.getAllByRole('textbox', { name: ISSUE_TITLE_LABEL }).find((b) => b.closest('fieldset') === null)!;

describe.each(['sweep', 'sort'] as const)('in the %s', (step) => {
  test('Edit, Cancel, Edit and Save each leave focus on the step\'s own control', async () => {
    const t = three(step);
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: `${EDIT_ISSUE} The cap` }));
    expect(document.activeElement).toBe(editBox());

    await user.click(button(START_CANCEL));
    expect(document.activeElement).toBe(button(`${EDIT_ISSUE} The cap`));

    await user.click(button(`${EDIT_ISSUE} The cap`));
    expect(document.activeElement).toBe(editBox());
    await user.clear(editBox());
    await user.type(editBox(), 'The cap is low');
    await user.click(button(SAVE_ISSUE_EDIT));
    await waitFor(async () => expect((await saved(t.id)).issues[1].title).toBe('The cap is low'));
    await waitFor(() => expect(document.activeElement).toBe(button(`${EDIT_ISSUE} The cap is low`)));
  }); // fails if any of Edit, Cancel or Save leaves focus where its button was (IssueTools' focusTo)

  test('Remove sends focus to Keep it, Keep it back to Remove, and a removal to the next row, else the one before', async () => {
    const t = three(step);
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: `${REMOVE_ISSUE} The cap` }));
    expect(document.activeElement).toBe(button(KEEP_TRIAGE));
    await user.click(button(KEEP_TRIAGE));
    expect(document.activeElement).toBe(button(`${REMOVE_ISSUE} The cap`));

    // The middle row goes: focus goes to the row after it, at its first control that can be used.
    const rowOf = (title: string) => button(`${EDIT_ISSUE} ${title}`).closest('li')!;
    const nextRow = rowOf('Ending on notice');
    await user.click(button(`${REMOVE_ISSUE} The cap`));
    await user.click(button(REMOVE_ISSUE_CONFIRM));
    await waitFor(async () => expect((await saved(t.id)).issues.map((i) => i.id)).toEqual(['a', 'c']));
    await waitFor(() => expect(nextRow.contains(document.activeElement)).toBe(true));
    const first = within(nextRow)
      .getAllByRole('button')
      .find((b) => !(b as HTMLButtonElement).disabled);
    expect(document.activeElement).toBe(first);

    // The last row goes: there is no row after it, so focus goes to the one before.
    const before = rowOf('Data use');
    await user.click(button(`${REMOVE_ISSUE} Ending on notice`));
    await user.click(button(REMOVE_ISSUE_CONFIRM));
    await waitFor(async () => expect((await saved(t.id)).issues.map((i) => i.id)).toEqual(['a']));
    await waitFor(() => expect(before.contains(document.activeElement)).toBe(true));
    expect(document.activeElement).not.toBe(document.body);
  }); // fails if a removal leaves focus on the page (the removed row's neighbour is not focused)

  test('the last issue removed, focus goes to the list\'s way back in, not the page', async () => {
    const base = three(step);
    const t: Triage = { ...base, issues: [base.issues[0]], order: ['a'] };
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: `${REMOVE_ISSUE} Data use` }));
    await user.click(button(REMOVE_ISSUE_CONFIRM));
    await waitFor(async () => expect((await saved(t.id)).issues).toEqual([]));
    const to =
      step === 'sweep'
        ? within(screen.getByRole('group', { name: ADD_ISSUE })).getByRole('textbox', { name: ISSUE_TITLE_LABEL })
        : screen.getByRole('heading', { name: SORT_HEADING });
    await waitFor(() => expect(document.activeElement).toBe(to));
  }); // fails if the screen gives no place for focus once its list is empty (focusWhenLast)
});
