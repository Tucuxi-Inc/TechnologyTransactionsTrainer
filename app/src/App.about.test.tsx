// The about page (M3 Task 11): `#about` at load opens the explainer with its about section first, before the store's first-run route
// (Q9): nothing is written, no terms are accepted, no provider is looked up and nothing is requested. Back goes where the app would
// have opened and clears the address's `#about` without a navigation. Settings' "Legal and about" links to the explainer (X31). The
// frozen test content only.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { Scenario } from '@/content/schema';
import { TERMS_VERSION } from '@/engine/sample';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { AI_READING_LINE, REPLAY_BEFORE_ANY, REPLAY_LEAD } from '@/ui/copy-batch-5';
import { ABOUT_HEADING, EXPLAINER_HEADING, EXPLAINER_MAP_NO_EVIDENCE, EXPLAINER_SECTION_1, EXPLAINER_SECTION_2, EXPLAINER_SECTION_3, HOW_BUILT_LINK } from '@/ui/copy-batch-6';
import { finishedOn, written } from '@/ui/finished/finished-test-kit';
import { forgetTyped } from '@/ui/own/typed';
import App, { aboutRequested } from './App';

const LOAD = { timeout: 5000 };
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'm' } as const;
const T = Date.UTC(2026, 9, 1, 12);
const HOME = 'What would you like to work on?';

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  window.history.replaceState(null, '', '/');
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
  forgetTyped();
  window.history.replaceState(null, '', '/');
});

/** Every method of the store that writes: none may be called by opening the about page. */
const WRITES = ['saveSettings', 'saveSession', 'saveScenario', 'saveHabits', 'saveCardCopy', 'deleteCardCopy', 'deleteScenario', 'importAll', 'eraseAll', 'putDevRecord'] as const;
function spyOnWrites(s: Store) {
  return WRITES.map((m) => [m, vi.spyOn(s, m)] as const);
}
const called = (spies: ReturnType<typeof spyOnWrites>) => spies.filter(([, spy]) => spy.mock.calls.length > 0).map(([m]) => m);

/** The app on the store, with a provider lookup the test can watch; and the provider's own calls, also watched. */
function app() {
  const s = new ScriptedProvider([]);
  const provider: Provider = { id: 'ollama', model: 'm', listModels: vi.fn(() => s.listModels()), structured: vi.fn(s.structured.bind(s)), text: vi.fn(s.text.bind(s)) } as unknown as Provider;
  const providerFor = vi.fn(async () => provider);
  render(<App store={store} catalog={catalogOf(testContent())} providerFor={providerFor} />);
  return { user: userEvent.setup({ delay: null }), providerFor, provider };
}
const explainer = () => screen.findByRole('heading', { name: EXPLAINER_HEADING }, LOAD);
const mapSection = () => screen.getByRole('region', { name: EXPLAINER_SECTION_2 });
const mapDrawn = () => waitFor(() => expect(within(mapSection()).getByRole('group', { name: /^Habit map:/ })).toBeInTheDocument(), LOAD);
/** A few turns of the event loop: anything the app had started at load (a route, a lookup) has had time to land. */
const settle = () => new Promise((r) => setTimeout(r, 50));

test('aboutRequested is the address\'s #about alone', () => {
  expect(aboutRequested({ hash: '#about' })).toBe(true);
  for (const hash of ['', '#', '#About', '#about-x', '#how-built-story', '#aboutus']) expect(aboutRequested({ hash }), hash).toBe(false);
});

test('#about opens before first run and writes nothing to the store', async () => {
  window.history.replaceState(null, '', '/#about');
  const writes = spyOnWrites(store);
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open');
  const { providerFor, provider } = app();
  expect(await explainer()).toHaveFocus();
  // The about page: its section first, in the list and on the page.
  const about = screen.getByRole('region', { name: ABOUT_HEADING });
  expect(about.compareDocumentPosition(screen.getByRole('region', { name: EXPLAINER_SECTION_1 })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(screen.getByRole('navigation')).getAllByRole('link')[0]).toHaveTextContent(ABOUT_HEADING);
  // No records and no replay before first run.
  await mapDrawn();
  expect(within(mapSection()).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: EXPLAINER_SECTION_3 })).getByText(REPLAY_BEFORE_ANY)).toBeInTheDocument();
  await settle();
  // Still the about page: the first-run route did not run under it and replace it.
  expect(screen.getByRole('region', { name: ABOUT_HEADING })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Start' })).toBeNull();
  // Nothing written, no terms accepted, no provider looked up, no model call, no request.
  expect(called(writes)).toEqual([]);
  expect((await store.getSettings()).termsAccepted).toBeNull();
  expect(providerFor).not.toHaveBeenCalled();
  expect(provider.listModels).not.toHaveBeenCalled();
  expect(provider.structured).not.toHaveBeenCalled();
  expect(provider.text).not.toHaveBeenCalled();
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(xhr).not.toHaveBeenCalled();
}, 20_000);

test('Back from the about page goes where the app would have opened', async () => {
  // Before first run: the agreement (M4 Task 7) in front of Welcome, and the address no longer asks for the about page, with no
  // navigation and no request.
  window.history.replaceState(null, '', '/#about');
  const lengthBefore = window.history.length;
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const pushState = vi.spyOn(window.history, 'pushState');
  let { user } = app();
  await explainer();
  await mapDrawn();
  const writes = spyOnWrites(store);
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('button', { name: 'I agree' }, LOAD)).toBeInTheDocument();
  expect(window.location.hash).toBe('');
  expect(window.location.pathname).toBe('/');
  expect(window.history.length).toBe(lengthBefore);
  expect(pushState).not.toHaveBeenCalled();
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(called(writes)).toEqual([]);
  cleanup();

  // After first run: Home (the provider is looked up then, on Back, as the app's own route does), and the hash is cleared too.
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  await store.saveSettings(firstRunDone as never);
  window.history.replaceState(null, '', '/#about');
  let providerFor;
  ({ user, providerFor } = app());
  await explainer();
  await mapDrawn();
  await settle();
  expect(providerFor).not.toHaveBeenCalled();
  // After first run too, from the about page no records are shown.
  expect(within(mapSection()).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: HOME }, LOAD)).toBeInTheDocument();
  expect(window.location.hash).toBe('');
  expect(aboutRequested(window.location)).toBe(false);
}, 30_000);

test('Back from the about page after first run, with no usable provider, opens setup and clears the hash', async () => {
  await store.saveSettings(firstRunDone as never);
  window.history.replaceState(null, '', '/#about');
  const providerFor = vi.fn(async () => null);
  render(<App store={store} catalog={catalogOf(testContent())} providerFor={providerFor} />);
  const user = userEvent.setup({ delay: null });
  await explainer();
  await mapDrawn();
  await settle();
  // Nothing is looked up while the about page is shown.
  expect(providerFor).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  // The app's own route: the provider is not usable, so setup, as a load without #about would open.
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' }, LOAD)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: HOME })).toBeNull();
  expect(providerFor).toHaveBeenCalled();
  expect(window.location.hash).toBe('');
}, 20_000);

test('without #about the app opens on its first-run route as before', async () => {
  const { providerFor, user } = app();
  // The agreement first (M4 Task 7), then Welcome.
  await user.click(await screen.findByRole('button', { name: 'I agree' }, LOAD));
  expect(await screen.findByRole('button', { name: 'Start' }, LOAD)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: EXPLAINER_HEADING })).toBeNull();
  expect(providerFor).not.toHaveBeenCalled();
}, 20_000);

const settingsButton = () => within(screen.getByRole('banner')).getByRole('button', { name: 'Settings' });
/** Settings' link to the explainer, in its "Legal and about" region. */
const settingsLink = () => within(screen.getByRole('region', { name: 'Legal and about' })).getByRole('button', { name: HOW_BUILT_LINK });

test('Settings links to the explainer', async () => {
  // With no finished session: the explainer from Settings shows no records (X32) and M58; Back is Settings.
  await store.saveSettings(firstRunDone as never);
  const { user } = app();
  await screen.findByRole('heading', { name: HOME }, LOAD);
  await user.click(settingsButton());
  await screen.findByRole('heading', { name: 'Settings' }, LOAD);
  await user.click(settingsLink());
  expect(await explainer()).toHaveFocus();
  // The about section is last from Settings.
  const nav = screen.getByRole('navigation');
  expect(within(nav).getAllByRole('link').at(-1)).toHaveTextContent(ABOUT_HEADING);
  await mapDrawn();
  expect(within(mapSection()).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument();
  expect(within(screen.getByRole('region', { name: EXPLAINER_SECTION_3 })).getByText(REPLAY_BEFORE_ANY)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: 'Settings' }, LOAD)).toBeInTheDocument();
}, 30_000);

test('the explainer opens from Settings, with records once a session exists, and Back returns to Settings', async () => {
  await store.saveSettings(firstRunDone as never);
  const w: Scenario = written();
  await store.saveScenario(w);
  const f = finishedOn(w, 'done-s', T);
  await store.saveSession(f.session);
  await store.saveHabits(f.records);
  const { user } = app();
  await screen.findByRole('heading', { name: HOME }, LOAD);
  await user.click(settingsButton());
  await screen.findByRole('heading', { name: 'Settings' }, LOAD);
  await user.click(settingsLink());
  await explainer();
  await waitFor(() => expect(within(mapSection()).getByText(AI_READING_LINE)).toBeInTheDocument(), LOAD);
  expect(within(mapSection()).queryByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeNull();
  expect(await within(screen.getByRole('region', { name: EXPLAINER_SECTION_3 })).findByRole('list', { name: REPLAY_LEAD }, LOAD)).toBeInTheDocument();
  // Back: Settings, as it was, and its own Back still goes Home.
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: 'Settings' }, LOAD)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: HOME }, LOAD)).toBeInTheDocument();
}, 30_000);
