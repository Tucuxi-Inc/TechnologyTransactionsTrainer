// A depth session carries its triage's id (ruling R39), so the guard of a build without the triage (DepthHeld) holds it back whether or
// not its triage can be read. This file loads the app as a release build loads it (its mode is not the tests' and VITE_TTT_TRIAGE is
// not set, so TRIAGE_BUILT is false). A marked session whose triage is missing from the file, or does not read as a triage, is held
// with a line that says so; one whose triage reads is held as any depth session is here; an unmarked session a triage links to is still
// held through the triage's issues. No call is made. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { SessionState } from '@/engine/session';
import { TERMS_VERSION } from '@/engine/sample';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { DEPTH_NEEDS_TRIAGE, DEPTH_TRIAGE_GONE, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { seed } from '@/ui/finished/finished-test-kit';
import { createSession } from '@/ui/session/useSession';
import App from './App';

// Before any import is evaluated: App reads its mode once, as it loads.
vi.hoisted(() => {
  vi.stubEnv('MODE', 'production');
  vi.stubEnv('VITE_TTT_TRIAGE', '');
});
afterAll(() => vi.unstubAllEnvs());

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

type Triages = 'none' | 'malformed' | 'unlinked' | 'linked';

/** As App.depth-mark.test.tsx: a session, marked or not, imported with TRIAGE absent, malformed, whole and unlinked, or whole and linked. */
async function imported(marked: boolean, triages: Triages): Promise<void> {
  const sessionId = await createSession(store, seed(), 'guided');
  if (marked) {
    const session: SessionState = { ...(await store.getSession<SessionState>(sessionId))!, triageId: TRIAGE.id };
    await store.saveSession(session);
  }
  const linked: Triage = { ...TRIAGE, step: 'depth', issues: TRIAGE.issues.map((i, n) => (n === 0 ? { ...i, depth: { scenarioId: seed().id, sessionId } } : i)) };
  const file = JSON.parse(JSON.stringify(await store.exportAll()));
  if (triages === 'malformed') file.triages = [{ id: TRIAGE.id, step: 'depth', issues: 'not a list' }];
  if (triages === 'unlinked') file.triages = [{ ...TRIAGE, step: 'depth' }];
  if (triages === 'linked') file.triages = [linked];
  await store.eraseAll();
  await store.importAll(file);
}

test.each<[boolean, Triages, string]>([
  [true, 'none', DEPTH_TRIAGE_GONE],
  [true, 'malformed', DEPTH_TRIAGE_GONE],
  [true, 'unlinked', DEPTH_NEEDS_TRIAGE],
  [false, 'linked', DEPTH_NEEDS_TRIAGE],
])('in a build without the triage, a session marked %s with its triage %s is held: no call, the line, and Back to Home', async (marked, triages, says) => {
  expect(import.meta.env.MODE).toBe('production');
  await imported(marked, triages);
  const p = new ScriptedProvider([]);
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage: true }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));
  expect(await screen.findByRole('alert')).toHaveTextContent(says);
  const back = screen.getByRole('button', { name: TRIAGE_TO_HOME });
  expect(back).toHaveFocus();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
  expect(p.calls).toEqual([]);
  await user.click(back);
  await screen.findByRole('heading', { name: HOME });
  expect(p.calls).toEqual([]);
}); // fails if DepthHeld finds a depth session only through its triage's issues, or passes a marked one whose triage does not read
