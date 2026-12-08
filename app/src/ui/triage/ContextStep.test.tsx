// Context before clauses (draft triage, Task 17; spec §6.3, §6.10): a product's questions start from the document's own words, the
// sweep waits on the setting, a deal's facts are kept as the poles the habits are chosen by, and the context can be opened again from
// the rail. Every provider here is scripted and none is called.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CONTEXT_SAYS } from '@/engine/context';
import { PRD_SECTIONS, PRD_TEXT, PRODUCT_TRIAGE, quoteOf, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { ProductContext, Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import {
  AUDIENCE_OPTIONS, CHANGE_CONTEXT, CONTEXT_HEADING_DRAFT, CONTEXT_HEADING_PRODUCT, CONTEXT_NEEDED, DEAL_QUESTIONS, DOC_DOESNT_SAY, FROM_DOC_LABEL,
  PRODUCT_QUESTIONS, SECTOR_NAMES, SIDE_OPTIONS, STAGE_OPTIONS, SWEEP_HEADING, TO_SWEEP,
} from '@/ui/copy-batch-13';
import { SORT_HEADING } from '@/ui/copy-batch-13';
import { CONTEXT_BACK } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { productContextFrom } from './newTriage';
import { showFlow, UNREAD } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const SENT = 'summaries are sent to Northwind Analytics, Inc. for reporting';

/** The kit's product document, read, at the context step: the document states how data moves and nothing else the context asks. */
const productAtContext = (): Triage => ({
  ...PRODUCT_TRIAGE, step: 'context', issues: [], order: [], turns: [], advice: null, sweepDone: false, hidden: UNREAD,
  context: productContextFrom({ dataFlow: quoteOf(PRD_TEXT, PRD_SECTIONS, SENT) }),
});
const productContext = async (id: string) => (await saved(id)).context as ProductContext;

describe('the product context', () => {
  test('a product document\'s context shows the document\'s own words for what it states and "The document doesn\'t say" for the rest', async () => {
    const t = productAtContext();
    await store.saveTriage(t);
    const p = new ScriptedProvider([]);
    showFlow(store, p, t.id);
    expect(await screen.findByRole('heading', { name: CONTEXT_HEADING_PRODUCT })).toBeInTheDocument();

    // The document's words: the starting value, editable, with the quote shown beside it.
    const flow = screen.getByRole('textbox', { name: PRODUCT_QUESTIONS.dataFlow });
    expect(flow).toHaveValue(SENT);
    const quoted = screen.getByRole('group', { name: PRODUCT_QUESTIONS.dataFlow });
    expect(within(quoted).getByText(FROM_DOC_LABEL)).toBeInTheDocument();
    expect(within(quoted).getByText(SENT, { selector: 'q' })).toBeInTheDocument();
    expect(within(quoted).queryByText(DOC_DOESNT_SAY)).toBeNull();
    // The rest: blank, each marked.
    for (const f of ['does', 'users', 'aim'] as const) {
      expect(screen.getByRole('textbox', { name: PRODUCT_QUESTIONS[f] })).toHaveValue('');
      const group = screen.getByRole('group', { name: PRODUCT_QUESTIONS[f] });
      expect(within(group).getByText(DOC_DOESNT_SAY)).toBeInTheDocument();
      expect(within(group).queryByText(FROM_DOC_LABEL)).toBeNull();
    }

    // The learner's edit replaces the document's words, and is kept; the quote stays beside it.
    const user = userEvent.setup();
    await user.clear(flow);
    await user.type(flow, 'Summaries go to Northwind.');
    await waitFor(async () => expect((await productContext(t.id)).dataFlow).toBe('Summaries go to Northwind.'));
    expect(within(quoted).getByText(SENT, { selector: 'q' })).toBeInTheDocument();
    expect(p.calls).toEqual([]);
  }); // fails if a stated field starts blank, or a field the document does not state is not marked

  test('a typed question has no document to quote: its product questions start blank and none is marked', async () => {
    const t: Triage = {
      ...PRODUCT_TRIAGE, id: 'tri-q', kind: 'question', step: 'context', source: { question: 'Can the app text shoppers near a store?' },
      reading: { facts: ['The app texts shoppers near a store.'], restated: 'Texting shoppers near a store.' },
      context: null, issues: [], order: [], turns: [], advice: null, sweepDone: false, hidden: UNREAD,
    };
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    await screen.findByRole('heading', { name: CONTEXT_HEADING_PRODUCT });
    for (const f of ['does', 'dataFlow', 'users', 'aim'] as const) expect(screen.getByRole('textbox', { name: PRODUCT_QUESTIONS[f] })).toHaveValue('');
    expect(screen.queryByText(DOC_DOESNT_SAY)).toBeNull();
  });

  test('the sweep cannot start before audience, sector and stage are chosen', async () => {
    const t = productAtContext();
    await store.saveTriage(t);
    const p = new ScriptedProvider([]);
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: CONTEXT_HEADING_PRODUCT });
    const user = userEvent.setup();
    for (const f of ['does', 'users', 'aim'] as const) await user.type(screen.getByRole('textbox', { name: PRODUCT_QUESTIONS[f] }), `The ${f}.`);

    const go = screen.getByRole('button', { name: TO_SWEEP });
    const needed = () => [CONTEXT_NEEDED.audience, CONTEXT_NEEDED.sector, CONTEXT_NEEDED.stage].filter((line) => screen.queryByText(line) !== null);
    expect(needed()).toEqual([CONTEXT_NEEDED.audience, CONTEXT_NEEDED.sector, CONTEXT_NEEDED.stage]);
    await user.click(go);
    expect((await saved(t.id)).step).toBe('context');

    await user.click(within(screen.getByRole('radiogroup', { name: PRODUCT_QUESTIONS.audience })).getByRole('radio', { name: AUDIENCE_OPTIONS.business }));
    await user.click(within(screen.getByRole('radiogroup', { name: PRODUCT_QUESTIONS.sector })).getByRole('radio', { name: SECTOR_NAMES.health }));
    await user.click(go);
    expect((await saved(t.id)).step).toBe('context');
    expect(needed()).toEqual([CONTEXT_NEEDED.stage]);

    await user.click(within(screen.getByRole('radiogroup', { name: PRODUCT_QUESTIONS.stage })).getByRole('radio', { name: STAGE_OPTIONS.building }));
    await user.type(screen.getByRole('textbox', { name: PRODUCT_QUESTIONS.regions }), 'The United States');
    // Nothing is sent at the context step: the mentor's own reading waits until the context is set.
    expect(p.calls).toEqual([]);
    await user.click(go);
    expect(await screen.findByRole('heading', { name: SWEEP_HEADING })).toBeInTheDocument();
    await waitFor(() => expect(p.calls.map((c) => c.purpose)).toEqual(['read_issues']));
    const after = await saved(t.id);
    expect(after.step).toBe('sweep');
    expect(after.context).toMatchObject({ audience: 'business', sector: 'health', stage: 'building', regions: 'The United States', dataFlow: SENT, does: 'The does.' });
  }); // fails if the sweep's gate does not ask contextNeeded, or a choice is not kept
});

describe('the deal context', () => {
  const draftAtContext = (): Triage => ({ ...TRIAGE, step: 'context', context: null, issues: [], order: [], turns: [], sweepDone: false, hidden: UNREAD });

  test("a draft's context waits on the side, and keeps each fact the learner picks as its pole: leverage, value as stakes, walk-away as reversibility", async () => {
    const t = draftAtContext();
    await store.saveTriage(t);
    showFlow(store, new ScriptedProvider([]), t.id);
    await screen.findByRole('heading', { name: CONTEXT_HEADING_DRAFT });
    const user = userEvent.setup();
    const go = screen.getByRole('button', { name: TO_SWEEP });
    await user.click(go);
    expect((await saved(t.id)).step).toBe('context');

    const pick = (question: string, sentence: string) =>
      user.click(within(screen.getByRole('radiogroup', { name: question })).getByRole('radio', { name: sentence }));
    await pick(DEAL_QUESTIONS.side, SIDE_OPTIONS.vendor);
    await pick(DEAL_QUESTIONS.leverage, CONTEXT_SAYS.leverage.ours_weak);
    await pick(DEAL_QUESTIONS.stakes, CONTEXT_SAYS.stakes.high);
    await pick(DEAL_QUESTIONS.walkAway, CONTEXT_SAYS.reversibility.hard);
    await pick(DEAL_QUESTIONS.term, CONTEXT_SAYS.relationship.ongoing);
    await user.type(screen.getByRole('textbox', { name: DEAL_QUESTIONS.needs }), 'Weekly reports.');
    await user.type(screen.getByRole('textbox', { name: DEAL_QUESTIONS.value }), 'About $80,000 a year.');
    await user.click(go);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    expect((await saved(t.id)).context).toEqual({
      side: 'vendor', sideNote: '', needs: 'Weekly reports.', value: 'About $80,000 a year.',
      poles: { leverage: 'ours_weak', stakes: 'high', reversibility: 'hard', relationship: 'ongoing' },
    });
  }); // fails if a pole is kept under the wrong dimension, or the sweep starts with no side
});

describe('the context, opened again', () => {
  test('from a later step the rail opens the context, a change is kept, and the learner goes back to the step they were on', async () => {
    const t: Triage = { ...productAtContext(), step: 'sweep', context: { ...(PRODUCT_TRIAGE.context as ProductContext) }, hidden: { ...UNREAD, chunksRead: 1, chunksTotal: 1 } };
    await store.saveTriage(t);
    const p = new ScriptedProvider([]);
    const { unmount } = showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SWEEP_HEADING });
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: CHANGE_CONTEXT }));
    expect(await screen.findByRole('heading', { name: CONTEXT_HEADING_PRODUCT })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: TO_SWEEP })).toBeNull();
    expect(screen.queryByRole('button', { name: CHANGE_CONTEXT })).toBeNull();
    await user.click(within(screen.getByRole('radiogroup', { name: PRODUCT_QUESTIONS.audience })).getByRole('radio', { name: AUDIENCE_OPTIONS.both }));
    await user.click(screen.getByRole('button', { name: CONTEXT_BACK }));
    expect(await screen.findByRole('heading', { name: SWEEP_HEADING })).toBeInTheDocument();
    expect((await saved(t.id)).step).toBe('sweep');
    expect((await productContext(t.id)).audience).toBe('both');
    unmount();

    // From the sort (whose screen a later task adds): back to the sort, not on to the sweep.
    const atSort: Triage = { ...(await saved(t.id)), step: 'sort' };
    await store.saveTriage(atSort);
    showFlow(store, p, t.id);
    await screen.findByRole('heading', { name: SORT_HEADING });
    // Offered once the word list the context's screen needs is loaded.
    await user.click(await screen.findByRole('button', { name: CHANGE_CONTEXT }));
    await screen.findByRole('heading', { name: CONTEXT_HEADING_PRODUCT });
    await user.click(within(screen.getByRole('radiogroup', { name: PRODUCT_QUESTIONS.stage })).getByRole('radio', { name: STAGE_OPTIONS.about_to_launch }));
    await user.click(screen.getByRole('button', { name: CONTEXT_BACK }));
    expect(await screen.findByRole('heading', { name: SORT_HEADING })).toBeInTheDocument();
    expect((await saved(t.id)).step).toBe('sort');
    expect((await productContext(t.id)).stage).toBe('about_to_launch');
    expect(p.calls).toEqual([]);
  }); // fails if the rail offers no way back to the context, or changing it moves the triage's step
});
