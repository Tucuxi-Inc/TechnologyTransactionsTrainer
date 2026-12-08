// A depth session carries its triage's id (ruling R39), so the depth gate of a build with the triage finds it whether or not its triage
// can be read. A marked session whose triage is missing from the file, or arrived in a form that does not read as a triage, is refused:
// no call, a line that says why, and Back to Home. A marked session whose triage's consent names this provider and model opens; one an
// unmarked triage links to (stored before the mark existed) is found through the triage's issues, as before. Every provider here is
// scripted.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, within } from '@testing-library/react';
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
import { RESUME_NOTICE_LINE } from '@/ui/copy-batch-13';
import { DEPTH_NEEDS_TRIAGE, DEPTH_TRIAGE_GONE, NOTICE_HEADING, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { seed } from '@/ui/finished/finished-test-kit';
import { OWN_SEND_HEADING } from '@/ui/own/SendNotice';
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

type Triages = 'none' | 'malformed' | 'unlinked' | 'linked';

/**
 * An unfinished session, marked with TRIAGE's id or not, written to a file with TRIAGE as `triages` says (absent; a record with its id
 * that does not read as a triage; whole but with no issue linked to the session; whole with its first issue linked), and imported.
 */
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

async function pickUp(p: ScriptedProvider) {
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage: true }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: new RegExp(PICK_UP) }));
  return user;
}

test.each<Triages>(['none', 'malformed'])(
  'where the triage is built, a marked depth session whose triage is %s in the file is refused: no call, the line, and Back to Home',
  async (triages) => {
    await imported(true, triages);
    // The very model TRIAGE's consent names: nothing on this device says it was cleared, so nothing is sent.
    const p = new ScriptedProvider([]);
    const user = await pickUp(p);
    const line = await screen.findByRole('alert');
    expect(line).toHaveTextContent(DEPTH_TRIAGE_GONE);
    const back = screen.getByRole('button', { name: TRIAGE_TO_HOME });
    expect(back).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: NOTICE_HEADING })).toBeNull();
    expect(screen.queryByRole('dialog', { name: OWN_SEND_HEADING })).toBeNull();
    expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
    expect(p.calls).toEqual([]);

    await user.click(back);
    await screen.findByRole('heading', { name: HOME });
    expect(p.calls).toEqual([]);
  },
); // fails if DepthGate finds a depth session only through its triage's issues, or passes a marked session whose triage does not read

test("where the triage is built, a marked depth session opens when its triage's consent names this provider and model, linked or not", async () => {
  await imported(true, 'unlinked');
  await pickUp(new ScriptedProvider([]));
  await screen.findByText(`Scenario: ${seed().title}`);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
}); // fails if a marked session whose triage reads and is cleared is refused

test("where the triage is built, a marked depth session on another model shows its triage's notice first, linked or not", async () => {
  await imported(true, 'unlinked');
  const other = new ScriptedProvider([], { model: 'model-b' });
  await pickUp(other);
  const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
  expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
  expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
  expect(other.calls).toEqual([]);
}); // fails if the gate passes a marked session without checking its triage's consent

test("where the triage is built, an unmarked session a triage's issue links to is found as before: on another model, its triage's notice first", async () => {
  await imported(false, 'linked');
  const other = new ScriptedProvider([], { model: 'model-b' });
  await pickUp(other);
  const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
  expect(within(dialog).getByText(RESUME_NOTICE_LINE)).toBeInTheDocument();
  expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
  expect(screen.queryByText(DEPTH_TRIAGE_GONE)).toBeNull();
  expect(screen.queryByText(DEPTH_NEEDS_TRIAGE)).toBeNull();
  expect(other.calls).toEqual([]);
}); // fails if the lookup through the triage's issues is dropped for unmarked sessions

test('where the triage is built, an unmarked session no triage links to opens as ever', async () => {
  await imported(false, 'unlinked');
  await pickUp(new ScriptedProvider([]));
  await screen.findByText(`Scenario: ${seed().title}`);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('dialog')).toBeNull();
}); // fails if the gate refuses a session with neither a mark nor a link
