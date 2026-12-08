// The depth guard in a build without the triage (Task 21's second wave, ruling R37). This file loads the app as a release build loads
// it: its mode is not the tests' and VITE_TTT_TRIAGE is not set, so TRIAGE_BUILT is false and no triage chunk, notice or legal text is
// reachable. An imported depth session is then not continued: no call is made, a line says why, and Back to Home goes back. A session
// no triage links to opens as ever. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, within } from '@testing-library/react';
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
import { DEPTH_NEEDS_TRIAGE, NOTICE_HEADING, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { seed } from '@/ui/finished/finished-test-kit';
import { OWN_SEND_HEADING } from '@/ui/own/SendNotice';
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

/** An unfinished session, linked (or not) to a triage's issue in depth, written to a file and imported. */
async function imported(linked: boolean): Promise<void> {
  const sessionId = await createSession(store, seed(), 'guided');
  const triage: Triage = {
    ...TRIAGE,
    step: 'depth',
    issues: TRIAGE.issues.map((i, n) => (n === 0 && linked ? { ...i, depth: { scenarioId: seed().id, sessionId } } : i)),
  };
  await store.saveTriage(triage);
  const file = JSON.parse(JSON.stringify(await store.exportAll()));
  await store.eraseAll();
  await store.importAll(file);
}

async function pickUp(p: ScriptedProvider, triage: boolean) {
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));
  return user;
}

test.each([false, true])(
  'in a build without the triage (flag %s), an imported depth session is not continued: no call, the line, and Back to Home',
  async (flag) => {
    expect(import.meta.env.MODE).toBe('production');
    await imported(true);
    // The very model the triage's consent names: even then, this build has no notice to show and no triage to go back to.
    const p = new ScriptedProvider([]);
    const user = await pickUp(p, flag);
    const line = await screen.findByRole('alert');
    expect(line).toHaveTextContent(DEPTH_NEEDS_TRIAGE);
    const back = screen.getByRole('button', { name: TRIAGE_TO_HOME });
    expect(back).toHaveFocus();
    // No notice of either kind, and the session is never drawn.
    expect(screen.queryByRole('dialog', { name: NOTICE_HEADING })).toBeNull();
    expect(screen.queryByRole('dialog', { name: OWN_SEND_HEADING })).toBeNull();
    expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
    expect(p.calls).toEqual([]);

    await user.click(back);
    await screen.findByRole('heading', { name: HOME });
    expect(p.calls).toEqual([]);
    // Nothing was written: the triage is as it was imported.
    expect((await store.allTriages<Triage>())[0].consent).toEqual(TRIAGE.consent);
  },
); // fails if App opens a session without a gate where the triage is not built (DepthHeld absent)

test('in a build without the triage, a session no triage links to opens as ever', async () => {
  await imported(false);
  const p = new ScriptedProvider([]);
  await pickUp(p, false);
  await screen.findByText(`Scenario: ${seed().title}`);
  expect(screen.queryByText(DEPTH_NEEDS_TRIAGE)).toBeNull();
  expect(within(document.body).queryByRole('dialog')).toBeNull();
}); // fails if DepthHeld holds back a session no triage links to
