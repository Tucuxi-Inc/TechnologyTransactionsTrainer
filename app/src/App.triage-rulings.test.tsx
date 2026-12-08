// The lead's Task 21 rulings in the app (draft triage, Task 21 follow-on):
// A7 and the typed question ("Remove it", "Remove it too"): Go back at the first notice of a new upload or a new typed question removes
//   that triage and the text in it, sends nothing, and Home says so; a resumed triage whose notice shows again keeps its record.
// A8 ("Say so"): Settings says the export holds uploaded documents and their triages, only where the triage is on.
// A6 (the design session's call): Home's delete says the same as the triage's own delete, the lead's sentence included.
// Every provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { QUESTION_TRIAGE, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { UPLOAD_LEGAL } from '@/legal/upload';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { DELETE_TRIAGE_LINE, RESUME_NOTICE_LINE, START_HEADING, TRIAGE_CONTINUE, TRIAGE_DELETE, TRIAGE_DOOR, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { DOCUMENT_REMOVED, EXPORT_HOLDS_TRIAGES, NOTICE_HEADING, QUESTION_REMOVED, QUESTION_SEND } from '@/ui/copy-batch-14';
import { OWN_SEND_HEADING } from '@/ui/own/SendNotice';
import { deleteTriageLine, DeleteTriage } from '@/ui/triage/DeleteTriage';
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
function scriptedOnSettings() {
  const p = new ScriptedProvider([]);
  const providerFor = async (s: Store): Promise<Provider | null> => Object.assign(p, { model: (await s.getSettings()).model ?? 'scripted' });
  return { p, providerFor };
}

async function home(providerFor: (s: Store) => Promise<Provider | null>, triage = true) {
  const user = userEvent.setup();
  const view = render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} features={{ triage }} />);
  await screen.findByRole('heading', { name: HOME });
  return { user, view };
}

/** Everything the store holds, as one string: the text of a removed triage must be nowhere in it. */
const everything = async () => JSON.stringify(await store.exportAll());

const QUESTION =
  'Our customer wants to end the services agreement early because the vendor missed two delivery dates. ' +
  'The sales lead asks whether we can let them out without a fee before the quarter closes.';

describe('Go back at the first notice of a new triage', () => {
  test('a new upload: the triage and its document are removed, nothing is sent, and Home says so', async () => {
    const { p, providerFor } = scriptedOnSettings();
    const { user, view } = await home(providerFor);
    await user.click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
    await screen.findByRole('heading', { name: START_HEADING });
    const file = new File([readFileSync('src/doc/fixtures/msa-numbered.pdf')], 'msa-numbered.pdf', { type: 'application/pdf' });
    fireEvent.change(view.container.querySelector<HTMLInputElement>('[data-triage-file]')!, { target: { files: [file] } });
    const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
    const [kept] = await store.allTriages<Triage>();
    const docText = 'docText' in kept.source ? kept.source.docText : '';
    expect(docText.length).toBeGreaterThan(100);
    expect(await everything()).toContain(JSON.stringify(docText.slice(0, 80)).slice(1, -1));

    await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
    await screen.findByRole('heading', { name: HOME });
    expect(await screen.findByText(DOCUMENT_REMOVED)).toBeInTheDocument();
    expect(await store.allTriages()).toEqual([]);
    expect(await everything()).not.toContain(JSON.stringify(docText.slice(0, 80)).slice(1, -1));
    expect(p.calls).toEqual([]);
    expect(screen.queryByRole('list', { name: YOUR_TRIAGES })).toBeNull();
  }); // fails if Go back at a new upload's first notice keeps the triage, keeps its text, sends anything, or says nothing

  test('a new typed question: the triage and its question are removed, nothing is sent, and Home says so in its own words', async () => {
    const { p, providerFor } = scriptedOnSettings();
    const { user } = await home(providerFor);
    await user.click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
    await screen.findByRole('heading', { name: START_HEADING });
    await user.click(screen.getByLabelText('Your question'));
    await user.paste(QUESTION);
    await user.click(screen.getByRole('button', { name: QUESTION_SEND }));
    const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
    expect(await everything()).toContain(QUESTION);

    await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
    await screen.findByRole('heading', { name: HOME });
    expect(await screen.findByText(QUESTION_REMOVED)).toBeInTheDocument();
    expect(screen.queryByText(DOCUMENT_REMOVED)).toBeNull();
    expect(await store.allTriages()).toEqual([]);
    expect(await everything()).not.toContain(QUESTION);
    expect(p.calls).toEqual([]);
  }); // fails if Go back at a new question's first notice keeps the triage or its text, sends anything, or says nothing

  test("a resumed upload whose notice shows again after a model change keeps its record on Go back", async () => {
    const agreed: Triage = { ...TRIAGE, step: 'read', reading: null, context: null, issues: [], order: [], consent: { provider: 'scripted', model: 'model-a', at: 1 } };
    await store.saveTriage(agreed);
    await store.saveSettings({ model: 'model-b' });
    const { p, providerFor } = scriptedOnSettings();
    const { user } = await home(providerFor);
    await user.click(await screen.findByRole('button', { name: `${TRIAGE_CONTINUE} ${TRIAGE.title}` }));
    const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
    expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
    await screen.findByRole('heading', { name: HOME });
    expect(await store.getTriage<Triage>(TRIAGE.id)).toEqual(agreed);
    expect(screen.queryByText(DOCUMENT_REMOVED)).toBeNull();
    expect(p.calls).toEqual([]);
  }); // fails if a resumed triage is removed at its notice

  test('a resumed question whose notice shows again after a model change keeps its record on Go back', async () => {
    const asked: Triage = { ...QUESTION_TRIAGE, consent: { provider: 'scripted', model: 'model-a', at: 1 } };
    await store.saveTriage(asked);
    await store.saveSettings({ model: 'model-b' });
    const { p, providerFor } = scriptedOnSettings();
    const { user } = await home(providerFor);
    await user.click(await screen.findByRole('button', { name: `${TRIAGE_CONTINUE} ${asked.title}` }));
    const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
    expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
    await screen.findByRole('heading', { name: HOME });
    expect(await store.getTriage<Triage>(asked.id)).toEqual(asked);
    expect(screen.queryByText(QUESTION_REMOVED)).toBeNull();
    expect(p.calls).toEqual([]);
  }); // fails if a resumed question is removed at its notice
});

describe("Settings' export line", () => {
  const settings = async (triage: boolean) => {
    const { user } = await home(async () => new ScriptedProvider([]), triage);
    await user.click(within(screen.getByRole('banner')).getByRole('button', { name: 'Settings' }));
    await screen.findByRole('heading', { name: 'Settings' });
    return screen.getByRole('button', { name: 'Export everything' });
  };

  test('with the triage on, Settings says the export holds uploaded documents and their triages', async () => {
    const button = await settings(true);
    const line = screen.getByText(EXPORT_HOLDS_TRIAGES);
    // Under the export, said with it.
    expect(button.getAttribute('aria-describedby')).toBe(line.id);
  }); // fails if Settings does not say the export holds the triages where the triage is on

  test('with the triage off, Settings does not say so', async () => {
    const button = await settings(false);
    expect(screen.queryByText(EXPORT_HOLDS_TRIAGES)).toBeNull();
    expect(button.hasAttribute('aria-describedby')).toBe(false);
  }); // fails if a build without the triage speaks of uploaded documents
});

describe('the delete line', () => {
  test("Home's delete and the triage's own delete say the same, the lead's sentence included", async () => {
    await store.saveTriage(TRIAGE);
    const { user } = await home(async () => new ScriptedProvider([]));
    await user.click(await screen.findByRole('button', { name: `${TRIAGE_DELETE} ${TRIAGE.title}` }));
    const full = `${DELETE_TRIAGE_LINE(0)} ${UPLOAD_LEGAL.deleteLine}`;
    expect(deleteTriageLine(0)).toBe(full);
    const onHome = await screen.findByText(full);
    expect(onHome.textContent).toBe(full);
    expect(await store.getTriage(TRIAGE.id)).toBeDefined();
  }); // fails if Home's delete leaves out the lead's sentence, or says anything but deleteTriageLine

  test('the line Home shows follows the lead\'s sentence as it stands', async () => {
    const was = UPLOAD_LEGAL.deleteLine;
    UPLOAD_LEGAL.deleteLine = 'LEAD SENTENCE';
    try {
      await store.saveTriage(TRIAGE);
      const { user } = await home(async () => new ScriptedProvider([]));
      await user.click(await screen.findByRole('button', { name: `${TRIAGE_DELETE} ${TRIAGE.title}` }));
      expect(await screen.findByText(`${DELETE_TRIAGE_LINE(0)} LEAD SENTENCE`)).toBeInTheDocument();
      // The triage's own delete, on the same triage, says the same.
      render(<DeleteTriage triageId={TRIAGE.id} store={store} onDeleted={vi.fn()} />);
      const asks = screen.getAllByRole('button', { name: TRIAGE_DELETE });
      await user.click(asks[asks.length - 1]);
      expect(await screen.findAllByText(`${DELETE_TRIAGE_LINE(0)} LEAD SENTENCE`)).toHaveLength(2);
    } finally {
      UPLOAD_LEGAL.deleteLine = was;
    }
  }); // fails if Home copies the sentence's words rather than reaching the lead's text through deleteTriageLine
});
