// A depth session's exit, on a screen shown in place of the session (draft triage, Task 21; Task 19 minor): it goes back to its triage,
// so it says "Back to the triage" (M246), not "Back to Home". Any other session keeps "Back to Home". Every provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { ownScenario } from '@/engine/own/own-test-kit';
import { TERMS_VERSION } from '@/engine/sample';
import { startSession } from '@/engine/session';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { BACK_TO_TRIAGE, DEPTH_HEADING, TRIAGE_CONTINUE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import App from './App';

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
  forgetKeys();
});

test("a depth session that cannot be found says Back to the triage, and goes there", async () => {
  // The session is stored, its scenario is not: the session screen shows "could not be found" in its place.
  const deep: Triage = { ...TRIAGE, id: 'tri-exit', step: 'depth', issues: [{ ...TRIAGE.issues[0], depth: { scenarioId: 'own-gone', sessionId: 'sess-gone' } }, TRIAGE.issues[1]] };
  await store.saveSession(startSession({ ...ownScenario(), id: 'own-gone' }, 'guided', 5, 'sess-gone'));
  await store.saveTriage(deep);
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => new ScriptedProvider([])} features={{ triage: true }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(within(await screen.findByRole('list', { name: YOUR_TRIAGES })).getByRole('button', { name: `${TRIAGE_CONTINUE} ${deep.title}` }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  await user.click(await screen.findByRole('button', { name: `${TRIAGE_CONTINUE} ${deep.issues[0].title}` }));
  expect(await screen.findByText('This session could not be found.')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Back to Home' })).toBeNull();
  await user.click(screen.getByRole('button', { name: BACK_TO_TRIAGE }));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
}); // fails if a depth session's exit is labelled for Home when it goes to the triage
