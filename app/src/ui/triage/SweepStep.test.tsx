// The sweep (draft triage, Task 17; spec §6.4): the learner lists the issues they see, each tied to the document's own words, a fact or a
// gap; the mentor coaches as far as the level allows, only ever as a question; the hidden reading is never shown; and leaving the
// screen stops it. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DRAFT_TOPICS, PRODUCT_TOPICS, TOPIC_GLOSSES, topicsFor } from '@/engine/triage/topics';
import { splitSections, type DocSection } from '@/engine/triage/sections';
import { PRD_SECTIONS, PRD_TEXT, PRODUCT_TRIAGE, QUESTION_TRIAGE, quoteOf, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { HiddenArea, Triage } from '@/engine/triage/types';
import { ScriptedProvider, ScriptGates, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import {
  ADD_GAP, ADD_ISSUE, AREA_LABEL, AREA_NAMES, CONTEXT_HEADING_DRAFT, DOES_ADDRESS, FACT_LABEL, GAP_TOPIC_LABEL, ISSUE_TITLE_LABEL,
  MENTOR_STILL_READING, NOT_ADDRESSED, PRODUCT_TOPIC_LABELS, QUESTION_FOR_OTHER_SIDE, SWEEP_DONE, SWEEP_HEADING, TO_SWEEP,
} from '@/ui/copy-batch-13';
import { DOCUMENT_LABEL, TO_SORT, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { sectionText, selectWords, showFlow, twoChunkDraft, UNREAD } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const coach = (...questions: string[]): ScriptEntry[] => questions.map((question) => ({ purpose: 'coach_sweep', reply: { question } }));
const mentorLines = () => Array.from(document.querySelectorAll('[data-speaker="mentor"]')).map((e) => e.textContent);
const coachCalls = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'coach_sweep');

// A draft whose clauses run 4 then 9: the hidden reading flags the data clause, 4.
const DATA_USE = 'Provider may use Customer data to improve its services.';
const CAP = 'capped at the fees paid in the twelve months before the claim';
const DOC49 = splitSections(
  ['4. Data', DATA_USE, '9. Limitation of Liability', `Each party's total liability is ${CAP}.`].map((text) => ({ text, page: null, number: null, heading: false })),
);
const DATA_AREA: HiddenArea = { id: 'c0-1', section: DOC49.sections[0].id, kind: 'data', quote: DATA_USE, why: 'The provider may keep using the data for itself.' };

/** The draft on clauses 4 and 9 at the sweep, at a level: its reading complete, every agreement area answered (no silence). */
function draft49(level: Triage['level']): Triage {
  const answered = Object.fromEntries(DRAFT_TOPICS.map((x) => [x.id, quoteOf(DOC49.docText, DOC49.sections, CAP)]));
  return {
    ...TRIAGE, id: `tri-49-${level}`, level, step: 'sweep', sweepDone: false, issues: [], order: [], turns: [],
    source: { name: 'draft.docx', docText: DOC49.docText, sections: DOC49.sections },
    hidden: { areas: [DATA_AREA], answered, skipped: [], dismissed: [], chunksRead: 1, chunksTotal: 1 },
  };
}

/** Adds an issue on the cap in clause 9: selects its words, titles it and files it under liability. */
async function addCapIssue(user: ReturnType<typeof userEvent.setup>) {
  selectWords(sectionText('9 Limitation of Liability'), CAP);
  const form = within(screen.getByRole('group', { name: ADD_ISSUE }));
  await user.type(form.getByRole('textbox', { name: ISSUE_TITLE_LABEL }), 'The cap is low');
  await user.selectOptions(form.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.liability);
  await user.click(form.getByRole('button', { name: ADD_ISSUE }));
}

describe('adding issues', () => {
  test("an issue's quote is the selected document text, and an issue cannot be added without one", async () => {
    const t = draft49('supported');
    await store.saveTriage(t);
    const p = new ScriptedProvider([]);
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    const user = userEvent.setup();
    const form = within(screen.getByRole('group', { name: ADD_ISSUE }));
    await user.type(form.getByRole('textbox', { name: ISSUE_TITLE_LABEL }), 'The cap is low');
    await user.selectOptions(form.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.liability);
    expect(form.getByRole('button', { name: ADD_ISSUE })).toBeDisabled();
    selectWords(sectionText('9 Limitation of Liability'), CAP);
    await user.click(form.getByRole('button', { name: ADD_ISSUE }));
    await waitFor(async () => expect((await saved(t.id)).issues).toHaveLength(1));
    const [issue] = (await saved(t.id)).issues;
    expect(issue).toMatchObject({ title: 'The cap is low', area: 'liability', quote: quoteOf(DOC49.docText, DOC49.sections, CAP), fact: null, gap: null, call: null });
    expect((await saved(t.id)).order).toEqual([issue.id]);
    expect(p.calls).toEqual([]);
  }); // fails if the quote is not the document's own words at their place, or an issue is added with no quote

  test('a gap is added with a topic, area and question and no quote', async () => {
    const t = draft49('supported');
    await store.saveTriage(t);
    const p = new ScriptedProvider([]);
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    const user = userEvent.setup();
    const gap = within(screen.getByRole('group', { name: ADD_GAP }));
    await user.type(gap.getByRole('textbox', { name: GAP_TOPIC_LABEL }), 'Our data back at the end');
    await user.selectOptions(gap.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.data);
    expect(gap.getByRole('button', { name: ADD_GAP })).toBeDisabled();
    await user.type(gap.getByRole('textbox', { name: QUESTION_FOR_OTHER_SIDE }), 'Will you return our data when the agreement ends?');
    await user.click(gap.getByRole('button', { name: ADD_GAP }));
    await waitFor(async () => expect((await saved(t.id)).issues).toHaveLength(1));
    expect((await saved(t.id)).issues[0]).toMatchObject({
      title: 'Our data back at the end', area: 'data', quote: null, fact: null,
      gap: { topic: 'Our data back at the end', question: 'Will you return our data when the agreement ends?' },
    });
    expect(screen.getByText(NOT_ADDRESSED)).toBeInTheDocument();
    expect(p.calls).toEqual([]);
  }); // fails if a gap is saved with a quote, without its question, or with a title other than its topic

  test("a question's issue is tied to one of its facts", async () => {
    const t: Triage = { ...QUESTION_TRIAGE, step: 'sweep', issues: [], order: [], hidden: { ...UNREAD, chunksRead: 1, chunksTotal: 1 } };
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    expect(screen.queryByRole('region', { name: DOCUMENT_LABEL })).toBeNull();
    const user = userEvent.setup();
    const form = within(screen.getByRole('group', { name: ADD_ISSUE }));
    await user.type(form.getByRole('textbox', { name: ISSUE_TITLE_LABEL }), 'Launching in a month');
    await user.selectOptions(form.getByRole('combobox', { name: AREA_LABEL }), AREA_NAMES.regulatory);
    await user.selectOptions(form.getByRole('combobox', { name: FACT_LABEL }), 'Launch is next month.');
    await user.click(form.getByRole('button', { name: ADD_ISSUE }));
    await waitFor(async () => expect((await saved(t.id)).issues).toHaveLength(1));
    expect((await saved(t.id)).issues[0]).toMatchObject({ title: 'Launching in a month', area: 'regulatory', fact: 1, quote: null, gap: null });
  });
});

describe('the coach, by level', () => {
  test('guided: adding an issue in section 9 after skipping 4 shows one coach question', async () => {
    const t = draft49('guided');
    await store.saveTriage(t);
    const q = 'What does section 4 let the provider do with your data?';
    const p = new ScriptedProvider(coach(q, 'A second question that must not be asked?'));
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    await addCapIssue(userEvent.setup());
    await waitFor(() => expect(mentorLines()).toEqual([q]));
    expect(coachCalls(p)).toHaveLength(1);
    const after = await saved(t.id);
    expect(after.turns).toEqual([{ at: expect.any(Number), text: q, kind: 'coach', target: 'area:c0-1' }]);
    expect(after.calls.coach_sweep).toBe(1);
  }); // fails if a guided learner is not coached as they add, or is coached twice for one issue

  test('independent: no coach line until Done, then one', async () => {
    const t = draft49('independent');
    await store.saveTriage(t);
    const q = 'What else in the agreement would you want to look at before you sign?';
    const p = new ScriptedProvider(coach(q, 'A second question that must not be asked?'));
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    const user = userEvent.setup();
    await addCapIssue(user);
    await waitFor(async () => expect((await saved(t.id)).issues).toHaveLength(1));
    expect(mentorLines()).toEqual([]);
    expect(coachCalls(p)).toEqual([]);

    await user.click(screen.getByRole('button', { name: SWEEP_DONE }));
    await waitFor(() => expect(mentorLines()).toEqual([q]));
    expect(coachCalls(p)).toHaveLength(1);
    expect((await saved(t.id)).sweepDone).toBe(true);
    // The learner reads it, may go on adding, and goes on to the sort when ready.
    await user.click(screen.getByRole('button', { name: TO_SORT }));
    await waitFor(async () => expect((await saved(t.id)).step).toBe('sort'));
    expect(coachCalls(p)).toHaveLength(1);
  }); // fails if an independent learner is coached mid-list, or not at all when done

  test('Nudge me in the sweep is recorded and asks once', async () => {
    const t = draft49('supported');
    await store.saveTriage(t);
    const q = 'Is there anything about how your information is handled that you would raise?';
    const p = new ScriptedProvider(coach(q, 'A second question that must not be asked?'));
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    await userEvent.setup().click(screen.getByRole('button', { name: 'Nudge me' }));
    await waitFor(() => expect(mentorLines()).toEqual([q]));
    expect(coachCalls(p)).toHaveLength(1);
    const after = await saved(t.id);
    expect(after.sweepHelp).toEqual(['nudge']);
    expect(after.turns).toEqual([{ at: expect.any(Number), text: q, kind: 'coach', target: 'area:c0-1', help: 'nudge' }]);
    // Counted on the sweep, never on an issue.
    expect(after.issues).toEqual([]);
  }); // fails if the help is not recorded before the coach is asked, or the help asks more than once
});

describe('silences', () => {
  /** The kit's product document at the sweep (consumer, general), its reading complete, every topic answered but where data is kept. */
  function productSweep(level: Triage['level'], turns: Triage['turns']): Triage {
    const any = quoteOf(PRD_TEXT, PRD_SECTIONS, 'using in-store cameras');
    const t: Triage = { ...PRODUCT_TRIAGE, id: `tri-prd-${level}`, level, step: 'sweep', sweepDone: false, issues: [], order: [], turns, hidden: UNREAD };
    const answered = Object.fromEntries(topicsFor(t).filter((x) => x.id !== 'data_stored').map((x) => [x.id, any]));
    return { ...t, hidden: { ...UNREAD, answered, chunksRead: 1, chunksTotal: 1 } };
  }
  const SILENCE_LINE = 'Where would you ask the team to keep the footage, and for how long?';

  test('"The document does address this" on a silence\'s coach line dismisses it with no call, and it is not raised again', async () => {
    const t = productSweep('guided', [{ at: 2_000, text: SILENCE_LINE, kind: 'coach', target: 'silence:data_stored' }]);
    await store.saveTriage(t);
    const p = new ScriptedProvider(coach('A question that must not be asked?'));
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    expect(mentorLines()).toEqual([SILENCE_LINE]);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: DOES_ADDRESS }));
    await waitFor(async () => expect((await saved(t.id)).hidden.dismissed).toEqual(['data_stored']));
    expect(screen.queryByRole('button', { name: DOES_ADDRESS })).toBeNull();
    expect(p.calls).toEqual([]);
    // Never a finding: nothing goes on the list.
    expect((await saved(t.id)).issues).toEqual([]);

    // Not raised again: at Done, with the only silence dismissed and nothing else open, the coach has nothing to ask.
    await user.click(screen.getByRole('button', { name: SWEEP_DONE }));
    await screen.findByRole('button', { name: TO_SORT });
    expect(p.calls).toEqual([]);
    expect(mentorLines()).toEqual([SILENCE_LINE]);
  }); // fails if the dismissal makes a call, adds an issue, or leaves the silence open to be coached

  test("no silence or counsel's question text appears on screen except as a coach line", async () => {
    const asked = `${PRODUCT_TOPIC_LABELS.data_stored}: what would you ask the team?`;
    const t = productSweep('supported', [{ at: 2_000, text: asked, kind: 'coach', target: 'silence:data_stored' }]);
    const open: Triage = { ...t, hidden: { ...t.hidden, answered: {} } }; // every topic a silence
    await store.saveTriage(open);
    showFlow(store, new ScriptedProvider([]), open.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    expect(mentorLines()).toEqual([asked]);
    const outside = document.body.cloneNode(true) as HTMLElement;
    outside.querySelectorAll('[data-speaker="mentor"]').forEach((e) => e.remove());
    const text = outside.textContent ?? '';
    for (const x of PRODUCT_TOPICS) {
      expect(text, x.id).not.toContain(PRODUCT_TOPIC_LABELS[x.id]);
      expect(text, x.id).not.toContain(TOPIC_GLOSSES[x.id]);
      expect(text, x.id).not.toContain(x.id);
    }
  }); // fails if the screen lists the counsel's questions or the silences anywhere but in the mentor's own line
});

describe('the hidden reading', () => {
  const FEES = 'Customer will pay the fees in each order form within thirty days of invoice.';
  const WHY = 'Thirty days is short for a retailer’s payables cycle.';
  const SCOPE = 'the analytics services described in each order form';
  const SCOPE_WHY = 'Scope lives in order forms not yet seen.';
  /** The kit's draft at the context step, its hidden reading complete: it flags the fees and the scope, which the learner has not quoted. */
  const TRIAGE_WITH_HIDDEN: Triage = {
    ...TRIAGE, id: 'tri-hidden', level: 'independent', step: 'context', issues: [], order: [], turns: [], sweepDone: false,
    hidden: {
      ...TRIAGE.hidden,
      areas: [
        { id: 'fees', section: 's2', kind: 'money', quote: FEES, why: WHY },
        { id: 'svc', section: 's1', kind: 'scope', quote: SCOPE, why: SCOPE_WHY },
      ],
    },
  };

  test('the hidden reading is never shown: no hidden quote or why appears in the document at any step', async () => {
    await store.saveTriage(TRIAGE_WITH_HIDDEN);
    const q = 'What else in the agreement would you want to look at before you sign?';
    showFlow(store, new ScriptedProvider(coach(q)), TRIAGE_WITH_HIDDEN.id);
    const sections = (TRIAGE_WITH_HIDDEN.source as { sections: DocSection[] }).sections;
    const check = () => {
      const body = document.body.textContent ?? '';
      for (const why of [WHY, SCOPE_WHY]) expect(body).not.toContain(why);
      // The document shows the document and nothing else: no passage is marked, set apart or repeated.
      const doc = screen.queryByRole('region', { name: DOCUMENT_LABEL });
      if (doc) expect(doc.textContent).toBe(sections.map((s) => s.text).join(''));
      expect(document.querySelectorAll('mark')).toHaveLength(0);
      const outside = document.body.cloneNode(true) as HTMLElement;
      outside.querySelector('[data-document]')?.remove();
      for (const quote of [FEES, SCOPE]) expect(outside.textContent).not.toContain(quote);
    };

    await screen.findByRole('heading', { name: CONTEXT_HEADING_DRAFT });
    check();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: TO_SWEEP }));
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    check();
    await user.click(screen.getByRole('button', { name: SWEEP_DONE }));
    await waitFor(() => expect(mentorLines()).toEqual([q]));
    check();
  }); // fails if any part of the screen shows a hidden area's quote apart from the document, or its why
});

describe('leaving', () => {
  test('leaving the screen stops the hidden reading (no call after unmount)', async () => {
    const t = twoChunkDraft();
    await store.saveTriage(t);
    const gates = new ScriptGates();
    const [s1, s2] = (t.source as { sections: DocSection[] }).sections.map((s) => s.id);
    const empty = (section: string) => ({ areas: [], answers: [{ topic: 'money', section, quote: 'Customer will pay each invoice', says: 'Customer will pay each invoice' }] });
    const p = new ScriptedProvider(
      [{ purpose: 'read_issues', reply: empty(s1), gate: 'first' }, { purpose: 'read_issues', reply: { areas: [], answers: [] } }],
      { gates },
    );
    const { unmount } = showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    expect(screen.getByText(MENTOR_STILL_READING)).toBeInTheDocument();
    await waitFor(() => expect(p.calls).toHaveLength(1));
    unmount();
    gates.open('first');
    await new Promise((r) => setTimeout(r, 50));
    expect(p.calls).toHaveLength(1);
    expect((await saved(t.id)).hidden).toEqual(t.hidden);

    // Back to Home stops it too, before the screen is gone.
    const g2 = new ScriptGates();
    const q = new ScriptedProvider(
      [{ purpose: 'read_issues', reply: empty(s1), gate: 'again' }, { purpose: 'read_issues', reply: empty(s2) }],
      { gates: g2 },
    );
    const second = showFlow(store, q, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    await waitFor(() => expect(q.calls).toHaveLength(1));
    await userEvent.setup().click(screen.getByRole('button', { name: TRIAGE_TO_HOME }));
    expect(second.onExit).toHaveBeenCalledOnce();
    g2.open('again');
    await new Promise((r) => setTimeout(r, 50));
    expect(q.calls).toHaveLength(1);
    expect((await saved(t.id)).hidden).toEqual(t.hidden);
  }); // fails if the screen's reading is not aborted on unmount or on Back to Home
});
