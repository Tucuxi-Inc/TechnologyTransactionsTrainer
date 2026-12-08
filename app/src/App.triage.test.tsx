// "Work through my draft or question" in the app (draft triage, Task 16): Home's third door behind the feature flag, the start screen,
// a scanned PDF turned away, the notice before any call (bound to the provider and the model), a resumed triage after a model change,
// and a typed question through Bring my own's notice. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { render, screen, waitFor, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import type { ReadReply } from '@/engine/own/read';
import { UPLOAD_LEGAL } from '@/legal/upload';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { DOC_REFUSALS, FACTS_LABEL, READ_HEADING_DOCUMENT, READ_HEADING_QUESTION, RESUME_NOTICE_LINE, START_HEADING, TRIAGE_CONTINUE, TRIAGE_DOOR } from '@/ui/copy-batch-13';
import { DOCUMENT_DESTINATION, NOTICE_HEADING, QUESTION_SEND } from '@/ui/copy-batch-14';
import { OWN_SEND_HEADING, PROVIDER_NAME } from '@/ui/own/SendNotice';
import App from './App';

const content = testContent();
const HOME = 'What would you like to work on?';
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings({ termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'model-a' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
});

/** A scripted provider on the model the settings name now, so a change of model in Settings is a change of model here. */
function scriptedOnSettings(script: ScriptEntry[]) {
  const p = new ScriptedProvider(script);
  const providerFor = async (s: Store): Promise<Provider | null> => Object.assign(p, { model: (await s.getSettings()).model ?? 'scripted' });
  return { p, providerFor };
}

const fixture = (name: string, type: string): File => {
  const b = readFileSync(`src/doc/fixtures/${name}`);
  return new File([b], name, { type });
};
const fileInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>('[data-triage-file]')!;

async function startScreen(over: { triage?: boolean; providerFor?: (s: Store) => Promise<Provider | null> } = {}) {
  const user = userEvent.setup();
  const view = render(
    <App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={over.providerFor ?? (async () => new ScriptedProvider([]))} features={{ triage: over.triage ?? true }} />,
  );
  await screen.findByRole('heading', { name: HOME });
  return { user, view };
}

const AGREEMENT_REPLY = (sections: string[]) => ({
  docKind: 'agreement',
  agreement: 'A services agreement',
  product: '',
  parties: [{ name: 'Northwind Analytics, Inc.', role: 'Provider' }],
  parts: [{ title: 'The whole agreement', sections }],
  stated: [],
});

describe('Home', () => {
  test('with the flag off Home has exactly two doors, as today', async () => {
    await startScreen({ triage: false });
    // The two doors, and nothing more in their grid.
    const give = await screen.findByRole('button', { name: 'Give me a scenario' });
    const grid = give.closest('.grid')!;
    expect(grid.children).toHaveLength(2);
    expect(grid.className).toContain('sm:grid-cols-2');
    expect(screen.queryByRole('button', { name: TRIAGE_DOOR })).toBeNull();
    expect(screen.queryByText(TRIAGE_DOOR)).toBeNull();
  }); // fails if the third door is drawn without onTriage

  test('the third door opens the start screen', async () => {
    const { user } = await startScreen();
    const give = await screen.findByRole('button', { name: 'Give me a scenario' });
    expect(give.closest('.grid')!.className).toContain('sm:grid-cols-3');
    await user.click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
    expect(await screen.findByRole('heading', { name: START_HEADING })).toBeInTheDocument();
  });
});

describe('the start screen and the notice', () => {
  test('a scanned PDF is refused with its line and no triage is stored', async () => {
    const { p, providerFor } = scriptedOnSettings([]);
    const { user, view } = await startScreen({ providerFor });
    await user.click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
    await screen.findByRole('heading', { name: START_HEADING });
    fireEvent.change(fileInput(view.container), { target: { files: [fixture('scan.pdf', 'application/pdf')] } });
    expect(await screen.findByText(DOC_REFUSALS.scanned)).toBeInTheDocument();
    expect(await store.allTriages()).toEqual([]);
    expect(p.calls).toEqual([]);
    expect(screen.getByRole('heading', { name: START_HEADING })).toBeInTheDocument();
  });

  test('no provider call is made before the notice is confirmed, and the notice names the provider and model', async () => {
    const notice = vi.spyOn(UPLOAD_LEGAL, 'notice').mockImplementation((provider, model) => `NOTICE for ${provider} on ${model}`);
    const { p, providerFor } = scriptedOnSettings([{ purpose: 'read_structure', reply: AGREEMENT_REPLY(['s1']) }]);
    const { user, view } = await startScreen({ providerFor });
    await user.click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
    await screen.findByRole('heading', { name: START_HEADING });
    fireEvent.change(fileInput(view.container), { target: { files: [fixture('msa-numbered.pdf', 'application/pdf')] } });

    const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
    // The triage is kept before the notice, holding the file's text, with no consent; nothing has been sent.
    const [stored] = await store.allTriages<Triage>();
    expect(stored).toMatchObject({ title: 'msa-numbered', consent: null, step: 'read', reading: null });
    expect('docText' in stored.source && stored.source.docText.length).toBeGreaterThan(100);
    expect(p.calls).toEqual([]);
    // The lead's notice is given the provider's name and the model, and the dialog says both.
    expect(notice).toHaveBeenCalledWith(PROVIDER_NAME.scripted, 'model-a');
    expect(within(dialog).getByText(`NOTICE for ${PROVIDER_NAME.scripted} on model-a`)).toBeInTheDocument();
    expect(within(dialog).getByText(DOCUMENT_DESTINATION(PROVIDER_NAME.scripted, 'model-a'))).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('heading', { name: READ_HEADING_DOCUMENT })).toBeInTheDocument();
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_structure']);
    const [after] = await store.allTriages<Triage>();
    expect(after.consent).toMatchObject({ provider: 'scripted', model: 'model-a' });
  });

  test('resuming after a model change shows the notice before the next call', async () => {
    // A draft agreed on model-a and not yet read; the settings now name model-b.
    const agreed: Triage = { ...TRIAGE, step: 'read', reading: null, context: null, issues: [], order: [], consent: { provider: 'scripted', model: 'model-a', at: 1 } };
    await store.saveTriage(agreed);
    await store.saveSettings({ model: 'model-b' });
    const { p, providerFor } = scriptedOnSettings([{ purpose: 'read_structure', reply: AGREEMENT_REPLY(['s1', 's2', 's3', 's4']) }]);
    const { user } = await startScreen({ providerFor });
    await user.click(await screen.findByRole('button', { name: `${TRIAGE_CONTINUE} ${TRIAGE.title}` }));
    const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
    expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
    expect(within(dialog).getByText(DOCUMENT_DESTINATION(PROVIDER_NAME.scripted, 'model-b'))).toBeInTheDocument();
    // Give the screen every chance to call: nothing is sent while the notice stands.
    await new Promise((r) => setTimeout(r, 50));
    expect(p.calls).toEqual([]);
    expect((await store.getTriage<Triage>(TRIAGE.id))!.consent).toMatchObject({ model: 'model-a' });

    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('heading', { name: READ_HEADING_DOCUMENT })).toBeInTheDocument();
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_structure']);
    expect((await store.getTriage<Triage>(TRIAGE.id))!.consent).toMatchObject({ provider: 'scripted', model: 'model-b' });
  });

  test('a question goes through the existing SendNotice and the reading shows its facts', async () => {
    const QUESTION =
      'Our customer wants to end the services agreement early because the vendor missed two delivery dates. ' +
      'The sales lead asks whether we can let them out without a fee before the quarter closes.';
    const REPLY: ReadReply = {
      thin: false,
      title: 'A customer wants out early',
      restated: 'A customer wants to end its services agreement early after missed delivery dates.',
      stated: ['The vendor missed two delivery dates.', 'The sales lead wants an answer before the quarter closes.'],
      counsel: [{ word: 'what', question: 'What does the agreement say about ending early?', why: 'It sets what a fee-free exit gives up.' }],
      audience: 'business colleague',
      sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 2 },
      hypothetical: 'The customer has already found a new vendor.',
      cards: [{ id: 'who-else-is-affected', why: 'Others live with an early exit.' }],
    };
    const { p, providerFor } = scriptedOnSettings([{ purpose: 'read_own', reply: REPLY }]);
    const { user } = await startScreen({ providerFor });
    await user.click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
    await screen.findByRole('heading', { name: START_HEADING });
    await user.click(screen.getByLabelText('Your question'));
    await user.paste(QUESTION);
    await user.click(screen.getByRole('button', { name: QUESTION_SEND }));

    // Bring my own's own notice, unchanged; the question is kept already, and nothing has been sent.
    const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
    const [stored] = await store.allTriages<Triage>();
    expect(stored).toMatchObject({ kind: 'question', source: { question: QUESTION }, consent: null });
    expect(p.calls).toEqual([]);

    await user.click(within(dialog).getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('heading', { name: READ_HEADING_QUESTION })).toBeInTheDocument();
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_own']);
    const facts = screen.getByRole('group', { name: FACTS_LABEL });
    for (const fact of REPLY.stated) expect(within(facts).getByDisplayValue(fact)).toBeInTheDocument();
    await waitFor(async () => expect((await store.getTriage<Triage>(stored.id))!.reading).toEqual({ facts: REPLY.stated, restated: REPLY.restated }));
  });
});
