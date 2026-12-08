// No waiting line of the guard's own in a build without the triage (Task 21, ruling R41). There, DepthHeld checks every session that is
// not a draft before SessionView is drawn. While it checked it drew the waiting line, and SessionView then drew its own: the learner
// saw the line drawn, torn down and drawn again (a second node, focus moved, the status read out again) on every ordinary session. The
// guard now draws no line of its own while it checks. Since R43 the guard and SessionView's first read wait on the app's one shared line,
// drawn once, which holds focus through the check (it rested on the page while the guard drew nothing). This file loads the app as a
// release build loads it (its mode is not the tests' and VITE_TTT_TRIAGE is not set, so TRIAGE_BUILT is false), as
// App.depth-guard-release.test.tsx does. The built branch is pinned the same way in App.depth-held-wait.test.tsx. Every provider here is
// scripted, and none is called.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor } from '@testing-library/react';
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
import { seed } from '@/ui/finished/finished-test-kit';
import { GETTING_READY } from '@/ui/session/SessionView';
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

/** Every waiting line ever put into the page from now on, each node once, in the order they came. */
function watchWaitingLines(): { lines: Element[]; stop: () => void } {
  const lines: Element[] = [];
  const note = (n: Node) => {
    if (!(n instanceof Element)) return;
    for (const el of [n, ...n.querySelectorAll('[role="status"]')])
      if (el.getAttribute('role') === 'status' && el.textContent === GETTING_READY && !lines.includes(el)) lines.push(el);
  };
  const seen = new MutationObserver((records) => records.forEach((r) => r.addedNodes.forEach(note)));
  seen.observe(document.body, { childList: true, subtree: true });
  return { lines, stop: () => seen.disconnect() };
}

test.each([
  ['no triage on the device', false],
  ['a triage on the device that does not link it', true],
])('in a build without the triage, an ordinary session (%s) opens with one waiting line, its own: the guard draws none', async (_, triage) => {
  expect(import.meta.env.MODE).toBe('production');
  await createSession(store, seed(), 'guided');
  if (triage) {
    const unlinked: Triage = { ...TRIAGE, step: 'depth' };
    await store.saveTriage(unlinked);
  }
  const p = new ScriptedProvider([]);
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage: false }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  const pickUp = await screen.findByRole('button', { name: new RegExp(PICK_UP) });

  const watch = watchWaitingLines();
  await user.click(pickUp);
  await screen.findByText(`Scenario: ${seed().title}`);
  watch.stop();
  // Exactly one waiting line was drawn on the way into the session, the shared one (R43), and it is gone once the session shows.
  expect(watch.lines).toHaveLength(1);
  expect(watch.lines[0].isConnected).toBe(false);
  expect(p.calls).toEqual([]);
}); // fails if the guard draws a waiting line of its own while it checks, ahead of SessionView's (R41), or none is drawn (R43)

test('in a build without the triage, focus is on the one waiting line while the guard checks, and on the session once it is drawn', async () => {
  expect(import.meta.env.MODE).toBe('production');
  await createSession(store, seed(), 'guided');
  const p = new ScriptedProvider([]);
  // The guard's read of the triages is held from the click until it is let go.
  const read = store.allTriages.bind(store);
  let held: Promise<void> | null = null;
  let release = () => {};
  vi.spyOn(store, 'allTriages').mockImplementation(async <T,>() => {
    if (held) await held;
    return read<T>();
  });
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => p} features={{ triage: false }} />);
  await screen.findByRole('heading', { name: HOME });
  const user = userEvent.setup();
  const pickUp = await screen.findByRole('button', { name: new RegExp(PICK_UP) });
  held = new Promise<void>((r) => (release = r));
  await user.click(pickUp);
  // The check is held: one waiting line is drawn, focus is on it (not on the page), and the session is not drawn.
  const line = await screen.findByRole('status');
  expect(line.textContent).toBe(GETTING_READY);
  expect(screen.getAllByText(GETTING_READY)).toHaveLength(1);
  await waitFor(() => expect(document.activeElement).toBe(line));
  expect(document.activeElement).not.toBe(document.body);
  expect(screen.queryByText(`Scenario: ${seed().title}`)).toBeNull();
  held = null;
  release();
  await screen.findByText(`Scenario: ${seed().title}`);
  expect(screen.queryByText(GETTING_READY)).toBeNull();
  // Then the stage's heading takes focus as it shows, as it does after the session's own waiting line.
  await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('heading', { name: 'Frame: decide what to ask' })));
  expect(p.calls).toEqual([]);
}); // fails if focus rests on the page while the guard checks (R43)
