// Task 21's sweep and sort fixes (draft triage): a passage issue added with the keyboard alone (finding A2); an issue edited or removed in
// the sweep and the sort, gone from the list, the order, the exports and the habit map when removed (finding A3); and the sweep's Add
// buttons held while the coach is asked, and a refused selection no longer leaving an earlier quote (Task 17 minors). Every provider here
// is scripted.
import 'fake-indexeddb/auto';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { issuesMarkdown } from '@/doc/export-md';
import type { HabitRecord } from '@/engine/progress';
import { applyTriage, triageSession } from '@/engine/triage/evidence';
import { inDocument, quotePieces, QUOTE_MAX, splitSections } from '@/engine/triage/sections';
import { DRAFT_TOPICS } from '@/engine/triage/topics';
import { quoteOf, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, ScriptGates } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { ADD_GAP, ADD_ISSUE, AREA_LABEL, AREA_NAMES, EXPORT_LABELS, GAP_TOPIC_LABEL, ISSUE_TITLE_LABEL, QUESTION_FOR_OTHER_SIDE, QUOTE_LABEL } from '@/ui/copy-batch-13';
import {
  EDIT_ISSUE, KEEP_TRIAGE, QUOTE_FROM_LABEL, QUOTE_PICKER, QUOTE_SECTION_LABEL, QUOTE_TAKE, QUOTE_TO_LABEL, REMOVE_ISSUE, REMOVE_ISSUE_CONFIRM,
  SAVE_ISSUE_EDIT, USE_SELECTED_WORDS,
} from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { sectionText, selectWords, showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});
const saved = async (id: string) => (await store.getTriage<Triage>(id))!;

const DATA_USE = 'Provider may use Customer data to improve its services.';
const CAP = 'capped at the fees paid in the twelve months before the claim';
const CAP_SENTENCE = `Each party's total liability is ${CAP}.`;
const DOC49 = splitSections(['4. Data', DATA_USE, '9. Limitation of Liability', CAP_SENTENCE].map((text) => ({ text, page: null, number: null, heading: false })));

/** The draft on clauses 4 and 9 at the sweep, its reading complete with nothing left to raise (independent: no coach as issues are added). */
function draft49(level: Triage['level'] = 'independent'): Triage {
  const answered = Object.fromEntries(DRAFT_TOPICS.map((x) => [x.id, quoteOf(DOC49.docText, DOC49.sections, CAP)]));
  return {
    ...TRIAGE, id: `tri-49-${level}`, level, step: 'sweep', sweepDone: false, issues: [], order: [], turns: [],
    source: { name: 'draft.docx', docText: DOC49.docText, sections: DOC49.sections },
    hidden: { areas: [], answered, skipped: [], dismissed: [], chunksRead: 1, chunksTotal: 1 },
  };
}

/** Focus on an element, then a key, as a keyboard user reaches and presses it. */
async function press(user: ReturnType<typeof userEvent.setup>, el: HTMLElement, key = '{Enter}') {
  el.focus();
  expect(el).toHaveFocus();
  await user.keyboard(key);
}
/** A native select's choice made from the keyboard (jsdom does not move a select on arrow keys): focused, then changed. */
function choose(el: HTMLSelectElement, value: string) {
  el.focus();
  fireEvent.change(el, { target: { value } });
}

describe('the keyboard quote (A2)', () => {
  test('a passage issue is added with no pointer: the section, the words from and to, and the quote is the document\'s own', async () => {
    const t = draft49();
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    const user = userEvent.setup();
    await press(user, await screen.findByRole('button', { name: QUOTE_PICKER }));
    const cap = DOC49.sections[1];
    const at = String(quotePieces(cap.text).findIndex((p) => cap.text.slice(p.start, p.end) === CAP_SENTENCE));
    expect(at).not.toBe('-1');
    choose(screen.getByRole('combobox', { name: QUOTE_SECTION_LABEL }) as HTMLSelectElement, cap.id);
    choose(screen.getByRole('combobox', { name: QUOTE_FROM_LABEL }) as HTMLSelectElement, at);
    choose(screen.getByRole('combobox', { name: QUOTE_TO_LABEL }) as HTMLSelectElement, at);
    await press(user, screen.getByRole('button', { name: QUOTE_TAKE }));

    const form = within(screen.getByRole('group', { name: ADD_ISSUE }));
    expect(form.getByLabelText(QUOTE_LABEL)).toHaveTextContent(CAP_SENTENCE);
    await press(user, form.getByRole('textbox', { name: ISSUE_TITLE_LABEL }), 'The cap is low');
    choose(form.getByRole('combobox', { name: AREA_LABEL }) as HTMLSelectElement, 'liability');
    await press(user, form.getByRole('button', { name: ADD_ISSUE }));

    await waitFor(async () => expect((await saved(t.id)).issues).toHaveLength(1));
    const [issue] = (await saved(t.id)).issues;
    expect(issue.quote?.text).toBe(CAP_SENTENCE);
    expect(inDocument(DOC49.docText, DOC49.sections, issue.quote!)).toBe(true);
  }); // fails if the document's quote can only be taken from a selection (no KeyboardQuote), or the picker's quote is not the document's text

  test('quotePieces cuts a section into sentences, a long one after its commas, each piece quotable alone and the text unchanged', () => {
    const long = `${'The provider keeps the records, '.repeat(12)}and nothing else.`;
    const text = `First sentence here. Second; third: ${long} Last one`;
    const pieces = quotePieces(text);
    for (const p of pieces) {
      expect(p.end - p.start).toBeLessThanOrEqual(QUOTE_MAX);
      expect(text.slice(p.start, p.end)).toBe(text.slice(p.start, p.end).trim());
    }
    expect(text.slice(pieces[0].start, pieces[0].end)).toBe('First sentence here.');
    expect(text.slice(pieces[1].start, pieces[1].end)).toBe('Second;');
    expect(text.slice(pieces.at(-1)!.start, pieces.at(-1)!.end)).toBe('Last one');
    // The long sentence is cut after commas, not left whole (it is over the limit).
    expect(pieces.some((p) => text.slice(p.start, p.end) === 'The provider keeps the records,')).toBe(true);
    // A clause number's point is not a sentence's end; a line is.
    const numbered = '9.2. Fees are due. 10. Term\nThe term is one year.';
    expect(quotePieces(numbered).map((p) => numbered.slice(p.start, p.end))).toEqual(['9.2. Fees are due.', '10. Term', 'The term is one year.']);
  }); // fails if a sentence over QUOTE_MAX is kept whole (the keyboard could never quote it)
});

describe('edit and remove (A3)', () => {
  test('in the sort, Remove asks once more; Keep it keeps it; Yes takes it off the list, the order, the exports and the habit map', async () => {
    const t: Triage = { ...TRIAGE };
    await store.saveTriage(t);
    // The cap's call already counted on the map (as a revised call or an earlier Done sorting leaves it).
    await store.saveHabits(applyTriage([], t));
    showFlow(store, new ScriptedProvider([]), t.id);
    const user = userEvent.setup();
    const cap = t.issues[0];
    await user.click(await screen.findByRole('button', { name: `${REMOVE_ISSUE} ${cap.title}` }));
    await user.click(screen.getByRole('button', { name: KEEP_TRIAGE }));
    expect((await saved(t.id)).issues).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: `${REMOVE_ISSUE} ${cap.title}` }));
    await user.click(screen.getByRole('button', { name: REMOVE_ISSUE_CONFIRM }));
    await waitFor(async () => expect((await saved(t.id)).issues.map((i) => i.id)).toEqual(['i2']));
    const kept = await saved(t.id);
    expect(kept.order).toEqual(['i2']);
    expect(screen.queryByRole('article', { name: cap.title })).toBeNull();
    expect(issuesMarkdown(kept, EXPORT_LABELS, '')).not.toContain(cap.title);
    await waitFor(async () => {
      const records = await store.getHabits<HabitRecord>();
      expect(records.flatMap((r) => r.evidence).filter((e) => e.sessionId === triageSession(t.id, cap.id))).toEqual([]);
    });
  }); // fails if Remove leaves the issue in `order` or on the habit map (withoutIssue, pruneTriage)

  test('in the sort, Edit changes the title only, kept with the call', async () => {
    const t: Triage = { ...TRIAGE };
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    const user = userEvent.setup();
    const cap = t.issues[0];
    await user.click(await screen.findByRole('button', { name: `${EDIT_ISSUE} ${cap.title}` }));
    const box = screen.getByRole('textbox', { name: ISSUE_TITLE_LABEL });
    await user.clear(box);
    await user.type(box, 'A cap too low for a breach');
    await user.click(screen.getByRole('button', { name: SAVE_ISSUE_EDIT }));
    await waitFor(async () => expect((await saved(t.id)).issues[0].title).toBe('A cap too low for a breach'));
    expect((await saved(t.id)).issues[0]).toMatchObject({ call: cap.call, reason: cap.reason, quote: cap.quote });
  });

  test("in the sweep, an issue's quote is changed to the words now selected, and a gap's title changes with its topic", async () => {
    const t = draft49();
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    const user = userEvent.setup();
    // An issue on the cap, and a gap.
    await screen.findByRole('region', { name: '9 Limitation of Liability' });
    selectWords(sectionText('9 Limitation of Liability'), CAP);
    const form = within(screen.getByRole('group', { name: ADD_ISSUE }));
    await user.type(form.getByRole('textbox', { name: ISSUE_TITLE_LABEL }), 'The cap');
    await user.selectOptions(form.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.liability);
    await user.click(form.getByRole('button', { name: ADD_ISSUE }));
    const gap = within(screen.getByRole('group', { name: ADD_GAP }));
    await user.type(gap.getByRole('textbox', { name: GAP_TOPIC_LABEL }), 'No audit right');
    await user.selectOptions(gap.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.data);
    await user.type(gap.getByRole('textbox', { name: QUESTION_FOR_OTHER_SIDE }), 'Can we audit?');
    await user.click(gap.getByRole('button', { name: ADD_GAP }));
    await waitFor(async () => expect((await saved(t.id)).issues).toHaveLength(2));

    selectWords(sectionText('4 Data'), DATA_USE);
    await user.click(screen.getByRole('button', { name: `${EDIT_ISSUE} The cap` }));
    await user.click(screen.getByRole('button', { name: USE_SELECTED_WORDS }));
    await user.click(screen.getByRole('button', { name: SAVE_ISSUE_EDIT }));
    await waitFor(async () => expect((await saved(t.id)).issues[0].quote?.text).toBe(DATA_USE));
    expect(inDocument(DOC49.docText, DOC49.sections, (await saved(t.id)).issues[0].quote!)).toBe(true);

    await user.click(screen.getByRole('button', { name: `${EDIT_ISSUE} No audit right` }));
    // The edit's own box, not the Add issue form's.
    const box = screen.getAllByRole('textbox', { name: ISSUE_TITLE_LABEL }).find((b) => b.closest('fieldset') === null)!;
    await user.clear(box);
    await user.type(box, 'No right to audit');
    await user.click(screen.getByRole('button', { name: SAVE_ISSUE_EDIT }));
    await waitFor(async () => expect((await saved(t.id)).issues[1]).toMatchObject({ title: 'No right to audit', gap: { topic: 'No right to audit' } }));
  }); // fails if a gap's title changes without its topic (the record no longer parses), or the quote is not taken from the selection
});

describe('the sweep, Task 17 minors', () => {
  test('Add issue is held while the coach is being asked', async () => {
    // The reading flagged the data clause, which the learner has not listed: a guided learner's coach is due as each issue is added.
    const base = draft49('guided');
    const t: Triage = {
      ...base,
      hidden: { ...base.hidden, areas: [{ id: 'c0-1', section: DOC49.sections[0].id, kind: 'data', quote: DATA_USE, why: 'The provider may keep using the data.' }] },
    };
    await store.saveTriage(t);
    const gates = new ScriptGates();
    const p = new ScriptedProvider([{ purpose: 'coach_sweep', reply: { question: 'What does the cap leave you holding?' }, gate: 'reply' }], { gates });
    showFlow(store, p, t.id);
    const user = userEvent.setup();
    // A guided learner's first issue on a passage the reading did not flag: the coach is asked, and its reply held.
    await screen.findByRole('region', { name: '9 Limitation of Liability' });
    selectWords(sectionText('9 Limitation of Liability'), CAP);
    const form = within(screen.getByRole('group', { name: ADD_ISSUE }));
    await user.type(form.getByRole('textbox', { name: ISSUE_TITLE_LABEL }), 'The cap');
    await user.selectOptions(form.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.liability);
    await user.click(form.getByRole('button', { name: ADD_ISSUE }));
    await waitFor(() => expect(p.calls.filter((c) => c.purpose === 'coach_sweep')).toHaveLength(1));
    // While it is out, a second issue cannot be added.
    selectWords(sectionText('4 Data'), DATA_USE);
    await user.type(form.getByRole('textbox', { name: ISSUE_TITLE_LABEL }), 'Data use');
    await user.selectOptions(form.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.data);
    expect(form.getByRole('button', { name: ADD_ISSUE })).toBeDisabled();
    gates.open('reply');
    await waitFor(() => expect(form.getByRole('button', { name: ADD_ISSUE })).toBeEnabled());
  }); // fails if canAdd does not wait on `asking`

  test('a refused selection clears the quote an earlier selection left in the form', async () => {
    const t = draft49();
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    await screen.findByRole('region', { name: '9 Limitation of Liability' });
    selectWords(sectionText('9 Limitation of Liability'), CAP);
    const form = within(screen.getByRole('group', { name: ADD_ISSUE }));
    expect(form.getByLabelText(QUOTE_LABEL)).toHaveTextContent(CAP);
    // A selection over two sections is refused, and the form no longer holds the earlier words.
    const r = document.createRange();
    r.setStart(sectionText('4 Data'), 0);
    r.setEnd(sectionText('9 Limitation of Liability'), 5);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
    fireEvent.mouseUp(screen.getByRole('region', { name: 'Your document' }));
    expect(form.queryByLabelText(QUOTE_LABEL)).toBeNull();
  }); // fails if DocumentView's refusal does not reach the sweep (onRefused)
});
