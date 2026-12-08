// The triage screen's first step (draft triage, Task 16): the notice before any call, the reading of the document's kind and structure,
// and read-and-correct: real section numbers, the learner's renames saved as they go, and the kind's switch before the context step
// and never after. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { DOC_SECTIONS, PRD_SECTIONS, PRODUCT_TRIAGE, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, ScriptGates } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import {
  AGREEMENT_KIND_LABEL, KIND_LABEL, KIND_NAMES, PARTIES_LABEL, PARTY_NAME_LABEL, PARTY_NEEDED, PRODUCT_LABEL, PART_SECTIONS, READ_HEADING_DOCUMENT,
  STEP_NAMES, STEPS_LABEL, TO_CONTEXT, ADD_PARTY, PARTY_ROLE_LABEL,
} from '@/ui/copy-batch-13';
import { NOTICE_HEADING, PARTY_GROUP, STEP_LATER } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { ReadCorrect } from './ReadCorrect';
import { TriageScreen } from './TriageScreen';

const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const catalog = catalogOf(testContent());

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

/** A triage at the read step, not yet read, its notice accepted for the scripted provider. */
const unread = (t: Triage): Triage => ({ ...t, step: 'read', reading: null, context: null, issues: [], order: [], turns: [], advice: null, sweepDone: false });

function show(t: Triage, p: ScriptedProvider) {
  const onExit = vi.fn();
  render(<TriageScreen store={store} catalog={catalog} provider={p} triageId={t.id} onExit={onExit} loadVocabulary={async () => V} />);
  return onExit;
}

const saved = async (id: string) => (await store.getTriage<Triage>(id))!;

describe('the notice', () => {
  test('a triage with no consent shows the notice, makes no call, and Escape goes back with nothing written', async () => {
    const t = { ...unread(TRIAGE), consent: null };
    await store.saveTriage(t);
    const p = new ScriptedProvider([{ purpose: 'read_structure', reply: { fail: 'network' } }]);
    const onExit = show(t, p);
    const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
    expect(within(dialog).getByRole('heading', { name: NOTICE_HEADING })).toHaveFocus();
    await userEvent.setup().keyboard('{Escape}');
    expect(onExit).toHaveBeenCalledOnce();
    expect(p.calls).toEqual([]);
    expect((await saved(t.id)).consent).toBeNull();
  });
});

describe('the notice, accepted', () => {
  test('Send records the consent, naming the provider and the model, before the first call is answered', async () => {
    const t = { ...unread(TRIAGE), consent: null };
    await store.saveTriage(t);
    const gates = new ScriptGates();
    const p = new ScriptedProvider([{ purpose: 'read_structure', reply: { fail: 'network' }, gate: 'reply' }], { gates });
    show(t, p);
    const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
    await userEvent.setup().click(within(dialog).getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(p.calls).toHaveLength(1));
    // The call is out and unanswered: the consent is already on the triage as kept.
    expect((await saved(t.id)).consent).toMatchObject({ provider: 'scripted', model: 'scripted' });
    gates.open('reply');
  }); // fails if the notice hands on a clearance without writing the consent first
});

describe('read and correct', () => {
  test('the reading shows real section numbers, and the learner can rename the agreement, parties and part titles', async () => {
    const t = unread(TRIAGE);
    await store.saveTriage(t);
    const ids = DOC_SECTIONS.map((s) => s.id);
    const p = new ScriptedProvider([
      {
        purpose: 'read_structure',
        reply: {
          docKind: 'agreement',
          agreement: 'A services agreement',
          product: '',
          parties: [{ name: 'Northwind Analytics, Inc.', role: 'Provider' }, { name: 'Harbor Retail LLC', role: 'Customer' }],
          parts: [{ title: 'The services and the fees', sections: ids.slice(0, 2) }, { title: 'Liability and ending', sections: ids.slice(2) }],
          stated: [],
        },
      },
    ]);
    show(t, p);
    expect(await screen.findByRole('heading', { name: READ_HEADING_DOCUMENT })).toBeInTheDocument();
    // The parts carry the document's own clause numbers (1, 2, 9 and 12), never the section ids or their places.
    expect(DOC_SECTIONS.map((s) => s.number)).toEqual(['1', '2', '9', '12']);
    const first = screen.getByLabelText(PART_SECTIONS('1, 2'));
    const second = screen.getByLabelText(PART_SECTIONS('9, 12'));
    expect(first).toHaveValue('The services and the fees');
    expect(second).toHaveValue('Liability and ending');
    expect(screen.queryByLabelText(PART_SECTIONS('3, 4'))).toBeNull();
    expect(screen.getByRole('group', { name: STEPS_LABEL })).toHaveTextContent(STEP_NAMES.read);

    const user = userEvent.setup();
    const kind = screen.getByLabelText(AGREEMENT_KIND_LABEL);
    await user.clear(kind);
    await user.type(kind, 'A master services agreement');
    const party = within(screen.getByRole('group', { name: PARTY_GROUP(2) }));
    await user.clear(party.getByLabelText(PARTY_NAME_LABEL));
    await user.type(party.getByLabelText(PARTY_NAME_LABEL), 'Harbor');
    await user.clear(second);
    await user.type(second, 'Risk and exit');

    await waitFor(async () =>
      expect((await saved(t.id)).reading).toEqual({
        agreement: 'A master services agreement',
        parties: [{ name: 'Northwind Analytics, Inc.', role: 'Provider' }, { name: 'Harbor', role: 'Customer' }],
        parts: [{ title: 'The services and the fees', sections: ids.slice(0, 2) }, { title: 'Risk and exit', sections: ids.slice(2) }],
      }),
    );
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_structure']);
    expect((await saved(t.id)).calls).toEqual({ ...t.calls, read_structure: (t.calls.read_structure ?? 0) + 1 });
  });

  test('a PRD is shown as a product document with its parts, and the learner can switch it to an agreement before the context step and not after', async () => {
    // Kept as a draft until it is read: the reading decides the kind.
    const t: Triage = { ...unread(PRODUCT_TRIAGE), kind: 'draft' };
    await store.saveTriage(t);
    const ids = PRD_SECTIONS.map((s) => s.id);
    const p = new ScriptedProvider([
      {
        purpose: 'read_structure',
        reply: {
          docKind: 'product',
          agreement: '',
          product: 'Shelf analytics',
          parties: [],
          parts: [{ title: 'What it does', sections: ids.slice(0, 2) }, { title: 'The launch', sections: ids.slice(2) }],
          stated: [{ field: 'dataFlow', quote: 'Camera footage is processed on the store server' }],
        },
      },
    ]);
    show(t, p);
    await screen.findByRole('heading', { name: READ_HEADING_DOCUMENT });
    const kinds = screen.getByRole('radiogroup', { name: KIND_LABEL });
    expect(within(kinds).getByRole('radio', { name: KIND_NAMES.product })).toBeChecked();
    expect(screen.getByLabelText(PRODUCT_LABEL)).toHaveValue('Shelf analytics');
    expect(screen.getByLabelText(PART_SECTIONS('1, 2'))).toHaveValue('What it does');
    expect(screen.getByLabelText(PART_SECTIONS('3'))).toHaveValue('The launch');
    await waitFor(async () => expect((await saved(t.id)).kind).toBe('product'));
    // The document's own words for a product question are kept for the context step.
    const read = await saved(t.id);
    expect(read.context && 'fromDoc' in read.context && read.context.fromDoc.dataFlow?.text).toBe('Camera footage is processed on the store server');

    const user = userEvent.setup();
    await user.click(within(kinds).getByRole('radio', { name: KIND_NAMES.draft }));
    // Switched, it keeps its parts, asks for a party, and makes no call.
    expect(screen.getByLabelText(PART_SECTIONS('1, 2'))).toHaveValue('What it does');
    expect(screen.getByText(PARTY_NEEDED)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: PARTIES_LABEL })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: TO_CONTEXT }));
    expect((await saved(t.id)).step).toBe('read');
    await user.click(screen.getByRole('button', { name: ADD_PARTY }));
    const party = within(screen.getByRole('group', { name: PARTY_GROUP(1) }));
    await user.type(party.getByLabelText(PARTY_NAME_LABEL), 'Harbor Retail LLC');
    await user.type(party.getByLabelText(PARTY_ROLE_LABEL), 'Customer');
    expect(screen.queryByText(PARTY_NEEDED)).toBeNull();
    await user.click(screen.getByRole('button', { name: TO_CONTEXT }));

    expect(await screen.findByText(STEP_LATER)).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: KIND_LABEL })).toBeNull();
    const after = await saved(t.id);
    expect(after).toMatchObject({ kind: 'draft', step: 'context', context: null });
    expect(after.reading).toEqual({
      agreement: '',
      parties: [{ name: 'Harbor Retail LLC', role: 'Customer' }],
      parts: [{ title: 'What it does', sections: ids.slice(0, 2) }, { title: 'The launch', sections: ids.slice(2) }],
    });
    expect(p.calls).toHaveLength(1);
  });

  test('after the context step the kind is fixed: no switch is offered', () => {
    render(<ReadCorrect triage={{ ...PRODUCT_TRIAGE, step: 'context' }} onSave={vi.fn()} onNext={vi.fn()} />);
    expect(screen.queryByRole('radiogroup', { name: KIND_LABEL })).toBeNull();
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText(KIND_NAMES.product)).toBeInTheDocument();
  }); // fails if the switch is offered whatever the step
});
