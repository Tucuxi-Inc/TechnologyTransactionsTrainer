// A triage door that finds no provider (draft triage, Task 21; Task 16 M4): it opens setup, whose Cancel goes Home, and once setup is
// done it goes on to the triage asked for rather than dropping it for Home. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { DEPTH_HEADING, TRIAGE_CONTINUE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import App from './App';

const HOME = 'What would you like to work on?';
const SETUP = 'Choose what powers the mentor';
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings({ termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'gone-model' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  forgetKeys();
});

test("a triage's Continue with no provider opens setup; Cancel goes Home, and setup done opens that triage", async () => {
  const at: Triage = { ...TRIAGE, id: 'tri-setup', step: 'depth' };
  await store.saveTriage(at);
  // No provider until setup saves a model that is there.
  const providerFor = async (s: Store): Promise<Provider | null> => ((await s.getSettings()).model === 'qwen3:14b' ? new ScriptedProvider([]) : null);
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={providerFor} features={{ triage: true }} />);
  const user = userEvent.setup();
  // The app opens on setup (the saved model is not usable); Cancel goes Home.
  await screen.findByRole('heading', { name: SETUP });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: HOME });

  const door = async () =>
    user.click(within(await screen.findByRole('list', { name: YOUR_TRIAGES })).getByRole('button', { name: `${TRIAGE_CONTINUE} ${at.title}` }));
  await door();
  await screen.findByRole('heading', { name: SETUP });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: HOME });

  await door();
  await screen.findByRole('heading', { name: SETUP });
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(await screen.findByRole('heading', { name: DEPTH_HEADING })).toBeInTheDocument();
}); // fails if setup, once done from a triage door, drops the triage for Home
