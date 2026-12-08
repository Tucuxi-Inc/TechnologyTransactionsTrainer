// The depth gate in a build with the triage, whatever the feature flag (Task 21's second wave, ruling R37): a depth session that
// arrives in an imported file, picked up where the triage is turned off, still shows its triage's notice before any call, as it does
// where the triage is on. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { RESUME_NOTICE_LINE } from '@/ui/copy-batch-13';
import { DEPTH_NEEDS_TRIAGE, NOTICE_HEADING } from '@/ui/copy-batch-14';
import { seed } from '@/ui/finished/finished-test-kit';
import { createSession } from '@/ui/session/useSession';
import App from './App';

const HOME = 'What would you like to work on?';
const PICK_UP = 'Pick up where you left off';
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
  forgetKeys();
});

/**
 * An unfinished session that a triage's first issue went into depth on, its triage's consent naming the scripted model, written to a
 * file and imported (as a learner moving devices would): the store then holds only what the file held.
 */
async function importedDepthSession(): Promise<{ sessionId: string; triage: Triage }> {
  const sessionId = await createSession(store, seed(), 'guided');
  const triage: Triage = {
    ...TRIAGE,
    step: 'depth',
    issues: TRIAGE.issues.map((i, n) => (n === 0 ? { ...i, depth: { scenarioId: seed().id, sessionId } } : i)),
  };
  await store.saveTriage(triage);
  const file = JSON.parse(JSON.stringify(await store.exportAll()));
  await store.eraseAll();
  await store.importAll(file);
  expect(await store.allTriages()).toHaveLength(1);
  return { sessionId, triage };
}

test('where the triage is built but turned off, an imported depth session picked up on another model shows the notice and makes no call until Send', async () => {
  const { triage } = await importedDepthSession();
  const other = new ScriptedProvider([], { model: 'model-b' });
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => other} features={{ triage: false }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));

  const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
  expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
  // The session is not drawn behind the notice, so nothing of it can call; this build's held line is not shown either.
  expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
  expect(screen.queryByText(DEPTH_NEEDS_TRIAGE)).toBeNull();
  expect(other.calls).toEqual([]);
  expect((await store.getTriage<Triage>(triage.id))!.consent).toMatchObject({ provider: 'scripted', model: 'scripted' });

  await user.click(within(dialog).getByRole('button', { name: 'Send' }));
  await screen.findByText(`Scenario: ${seed().title}`);
  await waitFor(async () => expect((await store.getTriage<Triage>(triage.id))!.consent).toMatchObject({ provider: 'scripted', model: 'model-b' }));
}); // fails if App runs DepthGate only where the triage is turned on (features.triage)

test('where the triage is built but turned off, Go back at that notice sends nothing and goes Home', async () => {
  await importedDepthSession();
  const other = new ScriptedProvider([], { model: 'model-b' });
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => other} features={{ triage: false }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));
  const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
  await user.click(within(dialog).getByRole('button', { name: 'Go back' }));
  await screen.findByRole('heading', { name: HOME });
  expect(other.calls).toEqual([]);
});
