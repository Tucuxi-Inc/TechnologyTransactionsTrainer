// Past sessions on Home, and the finished view they open (M3 Task 8, Q2): any finished session opens to read with no provider and
// no write; one from before M3 (no plan, no copy of its cards, its cards since changed, the network gone) opens with what is
// stored and CARDS_CHANGED, never a blank screen; the map's evidence rows open their session; and Back goes where it came from.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { CardLoadError, catalogOf, type Catalog } from '@/content/catalog';
import { pageCatalog } from '@/content/fixtures/page-catalog';
import type { Scenario } from '@/content/schema';
import { ownAt, ownScenario } from '@/engine/own/own-test-kit';
import { applySession } from '@/engine/progress';
import { finish } from '@/engine/reflect';
import { CARDS_FAILED } from '@/ui/failures';
import { STANDING_LINE, STANDING_LINE_DRAFT } from '@/ui/own/finished-copy';
import { keepCards, rebuildKept } from '@/ui/session/cardCopies';
import { sessionContent } from '@/ui/session/sessionContent';
import { TERMS_VERSION } from '@/engine/sample';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { MAP_HEADING, PAST_SESSIONS_HEADING, SEE_MAP } from '@/ui/copy-batch-5';
import { DRAFT, finishedOn, NARRATIVE, REPLY, written } from '@/ui/finished/finished-test-kit';
import { CARDS_CHANGED, FINISHED_LINE } from '@/ui/own/OwnFinished';
import { OWN_TEXT_HEADING } from '@/ui/own/finished-copy';
import { forgetTyped } from '@/ui/own/typed';
import { STATE_NAME } from '@/ui/state-names';
import App, { mapFromFinished, mapLeave, type Screen } from './App';

const LOAD = { timeout: 5000 };
const READ_BACK = 'Your session, read back';
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'm' } as const;
const T = Date.UTC(2026, 9, 1, 12);

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings(firstRunDone as never);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
  forgetTyped();
});

/** A provider that records every call it is asked to make; its script is empty, so any call would fail too. */
function counted() {
  const calls: string[] = [];
  const s = new ScriptedProvider([], { onCall: (c) => calls.push(c.purpose) });
  const provider: Provider = {
    id: 'ollama',
    model: 'm',
    listModels: () => s.listModels(),
    structured: (r) => (calls.push(`structured:${r.purpose}`), s.structured(r)),
    text: (r) => (calls.push(`text:${r.purpose}`), s.text(r)),
  };
  return { provider, calls };
}

/** Every method of the store that writes, watched. */
const WRITES = ['saveSettings', 'saveSession', 'saveScenario', 'deleteScenario', 'saveHabits', 'importAll', 'eraseAll', 'saveCardCopy', 'deleteCardCopy', 'putDevRecord'] as const;
const watchWrites = () => WRITES.map((m) => vi.spyOn(store, m));
const written_ = (spies: ReturnType<typeof watchWrites>) => spies.flatMap((s, i) => (s.mock.calls.length ? [WRITES[i]] : []));

async function home(catalog: Catalog = catalogOf(testContent())) {
  const { provider, calls } = counted();
  const providerFor = vi.fn(async () => provider);
  render(<App store={store} catalog={catalog} providerFor={providerFor} />);
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, LOAD);
  const list = await screen.findByRole('list', { name: PAST_SESSIONS_HEADING }, LOAD);
  return { calls, providerFor, list, user: userEvent.setup({ delay: null }) };
}

/** A finished session on `scenario`, stored with its habit records; `stored`: the scenario as the store keeps it, when it has changed since. */
async function storeFinished(scenario: Scenario, id: string, at = T, opts?: Parameters<typeof finishedOn>[3], stored: Scenario = scenario) {
  if (scenario.source !== 'seed') await store.saveScenario(stored);
  const f = finishedOn(scenario, id, at, opts);
  await store.saveSession(f.session);
  await store.saveHabits(f.records);
  return f;
}

test('opening a finished written session makes no model call and writes nothing', async () => {
  const w = written();
  await storeFinished(w, 'done-w');
  const { calls, list, user } = await home();
  // Home has finished its own reads and writes; from here, opening and reading the session must write nothing.
  await screen.findByRole('button', { name: SEE_MAP }, LOAD);
  const writes = watchWrites();
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  await user.click(within(list).getByRole('button', { name: new RegExp(w.title) }));
  const title = await screen.findByRole('heading', { level: 2, name: `Scenario: ${w.title}` }, LOAD);
  expect(title).toHaveFocus();
  expect(screen.getByText(FINISHED_LINE)).toBeInTheDocument();
  expect(screen.getByRole('table', { name: READ_BACK })).toBeInTheDocument();
  expect(screen.getByText(DRAFT)).toBeInTheDocument();
  expect(screen.queryAllByRole('textbox')).toEqual([]);
  // A read opened and closed: still nothing written, nothing asked.
  const show = screen.getAllByRole('button', { name: /^Show the read for / })[0];
  await user.click(show);
  await user.click(show);
  await new Promise((r) => setTimeout(r, 50));
  expect(written_(writes)).toEqual([]);
  expect(calls).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();

  // Back: Home, with focus on the row that opened it.
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(document.activeElement?.closest('[data-past-row]')?.getAttribute('data-past-row')).toBe('done-w'), LOAD);
}, 20_000);

/** The finished view's title, which takes focus, and the stored parts every state shows: never a blank screen, never an error screen. */
async function expectStoredParts(s: Scenario) {
  const title = await screen.findByRole('heading', { level: 2, name: `Scenario: ${s.title}` }, LOAD);
  expect(title).toHaveFocus();
  expect(screen.getByText(FINISHED_LINE)).toBeInTheDocument();
  expect(screen.getByText(s.ask.text)).toBeInTheDocument();
  expect(screen.getByText(DRAFT)).toBeInTheDocument();
  expect(screen.getByText(REPLY)).toBeInTheDocument();
  expect(screen.queryByText(/could not start|Something went wrong/i)).toBeNull();
}
const OLD = { plan: false, map: false, narrative: false };

/** The session's cards kept beside it, as a page that opened them online leaves them (loaded first, then kept). */
async function keptOnline(id: string, s: Scenario) {
  const online = pageCatalog().catalog;
  expect((await sessionContent(online, store, s.id)).kind).toBe('ready');
  return keepCards(store, online, id, s);
}

// Review Focus 4: a finished session from before M3 (no plan, no map kept, no narrative, its copy dropped at finish under the old
// ruling, so none is stored), opened offline.
test('a finished session whose copy was dropped opens offline with its stored parts', async () => {
  const seed = testContent().scenario('friday-signature');
  await storeFinished(seed, 'old-seed', T, OLD);
  expect(await store.getCardCopy('old-seed')).toBeUndefined();
  // The network is gone: every card fetch rejects.
  const page = pageCatalog({ offline: true });
  const { calls, list, user } = await home(page.catalog);
  await user.click(list.querySelector('[data-past-row="old-seed"]') as HTMLElement);
  await expectStoredParts(seed);
  expect(screen.getByText(seed.points[1].reveal, { exact: false })).toBeInTheDocument();
  // The cards could not be loaded: the cards' alert, which is true, and not CARDS_CHANGED, which would not be.
  expect(screen.getByRole('alert')).toHaveTextContent(CARDS_FAILED);
  expect(screen.queryByText(CARDS_CHANGED)).toBeNull();
  expect(screen.queryByRole('table', { name: READ_BACK })).toBeNull();
  expect(screen.queryByText(NARRATIVE)).toBeNull();
  expect(page.fetched.length).toBeGreaterThan(0);
  expect(calls).toEqual([]);
}, 20_000);

test('a finished session whose cards have since changed shows its stored parts with CARDS_CHANGED', async () => {
  // A written scenario as the store keeps it, whose first point's criterion is no longer on its card: the cards load, and the
  // scenario's check on them fails.
  const w = written();
  const changed: Scenario = { ...w, points: w.points.map((p, i) => (i === 0 ? { ...p, target: 'a-criterion-since-removed' } : p)) };
  await storeFinished(w, 'old-w', T, OLD, changed);
  const { calls, list, user } = await home();
  await user.click(list.querySelector('[data-past-row="old-w"]') as HTMLElement);
  await expectStoredParts(changed);
  expect(screen.getByText(CARDS_CHANGED)).toBeInTheDocument();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
  expect(screen.queryByRole('table', { name: READ_BACK })).toBeNull();
  expect(calls).toEqual([]);
}, 20_000);

test("a bundled scenario's cards that arrive and fail their checks show CARDS_CHANGED, not the cards' alert", async () => {
  // The load did not fail for want of a network: the cards came and failed their checks (CardLoadError of kind 'check'), so
  // "check your connection" would not be true, and the change line is.
  const seed = testContent().scenario('friday-signature');
  await storeFinished(seed, 'checked-seed', T, OLD);
  const catalog = catalogOf(testContent());
  vi.spyOn(catalog, 'forScenario').mockRejectedValue(new CardLoadError(['a-card'], 'check', 'a-card: failed its checks'));
  const { calls, list, user } = await home(catalog);
  await user.click(list.querySelector('[data-past-row="checked-seed"]') as HTMLElement);
  await expectStoredParts(seed);
  expect(screen.getByText(CARDS_CHANGED)).toBeInTheDocument();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
  expect(screen.queryByRole('table', { name: READ_BACK })).toBeNull();
  expect(calls).toEqual([]);
}, 20_000);

test("a finished session with its copy kept opens offline with the cards' reasoning", async () => {
  const seed = testContent().scenario('friday-signature');
  await storeFinished(seed, 'kept-seed', T, OLD);
  // Kept as a page that had the cards leaves it, then the network goes.
  expect(await keptOnline('kept-seed', seed)).toBe(true);
  const page = pageCatalog({ offline: true });
  const { list, user } = await home(page.catalog);
  await user.click(list.querySelector('[data-past-row="kept-seed"]') as HTMLElement);
  await expectStoredParts(seed);
  expect(screen.getByRole('table', { name: READ_BACK })).toBeInTheDocument();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
  expect(screen.queryByText(CARDS_CHANGED)).toBeNull();
  expect(page.fetched.filter((f) => !f.startsWith('depth:'))).toEqual([]);
}, 20_000);

test('an imported finished session gets its copy rebuilt, and opens offline', async () => {
  const seed = testContent().scenario('friday-signature');
  await storeFinished(seed, 'imported', T, OLD);
  expect(await keptOnline('imported', seed)).toBe(true);
  // An import brings no copy; the app rebuilds them after it (App `afterImport`), with the cards as this build has them.
  await store.importAll(JSON.parse(JSON.stringify(await store.exportAll())));
  expect(await store.getCardCopy('imported')).toBeUndefined();
  expect(await rebuildKept(store, pageCatalog().catalog)).toBe(1);
  expect((await store.getCardCopy('imported'))?.length).toBeGreaterThan(0);
  const { list, user } = await home(pageCatalog({ offline: true }).catalog);
  await user.click(list.querySelector('[data-past-row="imported"]') as HTMLElement);
  await expectStoredParts(seed);
  expect(screen.getByRole('table', { name: READ_BACK })).toBeInTheDocument();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
}, 20_000);

test("the standing line follows the catalog, with the cards and without them", async () => {
  const seed = testContent().scenario('friday-signature');
  await storeFinished(seed, 'standing', T, OLD);
  for (const reviewed of [true, false]) {
    for (const offline of [true, false]) {
      const page = pageCatalog({ offline });
      vi.spyOn(page.catalog, 'allReviewed').mockReturnValue(reviewed);
      const { list, user } = await home(page.catalog);
      await user.click(list.querySelector('[data-past-row="standing"]') as HTMLElement);
      await expectStoredParts(seed);
      expect(screen.getByText(reviewed ? STANDING_LINE : STANDING_LINE_DRAFT)).toBeInTheDocument();
      expect(screen.queryByText(reviewed ? STANDING_LINE_DRAFT : STANDING_LINE)).toBeNull();
      cleanup();
    }
  }
}, 40_000);

test("an own row in Past sessions opens the own scenario's finished view", async () => {
  const own = ownScenario();
  await store.saveScenario(own);
  await store.saveSession({ ...ownAt('reflect', own, 'own-done'), stage: 'done', updatedAt: T });
  const { list, user } = await home();
  await user.click(within(list).getByRole('button', { name: new RegExp(own.title) }));
  expect(await screen.findByRole('heading', { name: OWN_TEXT_HEADING }, LOAD)).toBeInTheDocument();
  expect(screen.getByText(FINISHED_LINE)).toBeInTheDocument();
}, 20_000);

test('an evidence row on the map opens its finished session', async () => {
  const w = written();
  const { records } = await storeFinished(w, 'done-map');
  const habit = records[0].habit;
  const name = testContent().habit(habit).name;
  const { user } = await home();
  await user.click(screen.getByRole('button', { name: SEE_MAP }));
  await screen.findByRole('group', { name: /^Habit map:/ }, LOAD);
  await user.click(screen.getByRole('button', { name: `${name}, ${STATE_NAME[records[0].state]}` }));
  const panel = await screen.findByRole('dialog', { name }, LOAD);
  const row = await within(panel).findByRole('button', { name: new RegExp(w.title) }, LOAD);
  await user.click(row);
  expect(await screen.findByRole('heading', { level: 2, name: `Scenario: ${w.title}` }, LOAD)).toHaveFocus();
  expect(screen.getByRole('table', { name: READ_BACK })).toBeInTheDocument();
  // Back returns to the map it was opened from.
  await user.click(screen.getByRole('button', { name: 'Back' }));
  // The map reads its layout and the records again; on a loaded suite that can take a while.
  await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 10_000 });
  expect(screen.getByRole('heading', { name: MAP_HEADING })).toBeInTheDocument();
}, 30_000);

test('Back from a map opened on a finished view returns to that finished view, and does not resume it', () => {
  expect(mapLeave({ from: { name: 'finished', sessionId: 'done-1' } })).toEqual({ kind: 'finished', id: 'done-1', back: { name: 'home' } });
  // Reflect's M49 resumes its session, as before; the others go to a screen.
  expect(mapLeave({ from: { name: 'reflect', sessionId: 'open-1' } })).toEqual({ kind: 'resume', id: 'open-1' });
  expect(mapLeave({ from: { name: 'home' } })).toEqual({ kind: 'screen' });
  expect(mapLeave({ from: { name: 'explain' } })).toEqual({ kind: 'screen' });
});

test('a finished view opened again from its map keeps the Back it had: the map it was first opened from', () => {
  // A finished view opened from a map's evidence row (its Back is that map), whose map (M54, Task 9) is then left by Back.
  const evidenceMap: Screen = { name: 'map', from: { name: 'home' }, focus: 'some-habit' };
  const seed = testContent().scenario('friday-signature');
  const { session, records } = finishedOn(seed, 'done-2', T);
  const view: Extract<Screen, { name: 'finished' }> = {
    name: 'finished', scenario: seed, session, content: null, cardsGone: 'changed', records, standing: STANDING_LINE_DRAFT, back: evidenceMap,
  };
  const map = mapFromFinished(view, 'some-habit');
  expect(map.from).toEqual({ name: 'finished', sessionId: 'done-2' });
  expect(mapLeave(map)).toEqual({ kind: 'finished', id: 'done-2', back: evidenceMap });
});

test("an own finished view opened from the map's evidence row goes Back to that map", async () => {
  const own = ownScenario();
  await store.saveScenario(own);
  const done = finish(ownAt('reflect', own, 'own-map'), T);
  await store.saveSession(done);
  const records = applySession([], done, own);
  await store.saveHabits(records);
  const habit = records[0].habit;
  const name = testContent().habit(habit).name;
  const { user } = await home();
  await user.click(screen.getByRole('button', { name: SEE_MAP }));
  await screen.findByRole('group', { name: /^Habit map:/ }, LOAD);
  await user.click(screen.getByRole('button', { name: `${name}, ${STATE_NAME[records[0].state]}` }));
  const panel = await screen.findByRole('dialog', { name }, LOAD);
  await user.click(await within(panel).findByRole('button', { name: new RegExp(own.title) }, LOAD));
  expect(await screen.findByRole('heading', { name: OWN_TEXT_HEADING }, LOAD)).toBeInTheDocument();
  // Its Back is the app's plain Back, to the map; not Back to Home.
  expect(screen.queryByRole('button', { name: 'Back to Home' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 10_000 });
  expect(screen.getByRole('heading', { name: MAP_HEADING })).toBeInTheDocument();
}, 30_000);

test('a finished session gone from the store leaves Home as it is', async () => {
  const w = written();
  await storeFinished(w, 'done-gone');
  const { list, user } = await home();
  await act(async () => {
    await store.deleteScenario(w.id);
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await user.click(within(list).getByRole('button', { name: new RegExp(w.title) }));
  await waitFor(() => expect(screen.queryByRole('button', { name: new RegExp(w.title) })).toBeNull(), LOAD);
  expect(screen.getByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
}, 20_000);
