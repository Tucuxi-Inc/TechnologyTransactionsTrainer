import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { cardIdsOf } from '@/content/compact';
import { pageCatalog } from '@/content/fixtures/page-catalog';
import type { Catalog } from '@/content/catalog';
import { startSession } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import { openStore, type Store } from '@/store/db';
import { CARDS_FAILED, SessionView } from './SessionView';

// The session screen on a page catalog (lazy cards, marks), as the production build has one: a session opened online keeps its
// cards beside it, and a later page with no network opens it from them. A copy of other content is not used.

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => vi.unstubAllGlobals());

const SCENARIO = 'friday-signature';
const open = async (catalog: Catalog) => {
  return render(<SessionView store={store} catalog={catalog} provider={new ScriptedProvider([])} sessionId="sess" onExit={() => {}} />);
};

async function openedOnline() {
  const first = pageCatalog();
  const s = first.catalog.scenario(SCENARIO);
  await store.saveSession(startSession(s, 'guided', 1, 'sess'));
  await open(first.catalog);
  expect(await screen.findByRole('heading', { name: /Frame/ })).toBeInTheDocument();
  // Kept as the session opens: every card of its scenario.
  await waitFor(async () => expect((await store.getCardCopy('sess'))?.map((c) => c.id).sort()).toEqual(cardIdsOf(s).sort()));
  cleanup();
  return s;
}

test('a session opened online keeps its cards, and a new page with no network opens it from them, fetching nothing', async () => {
  await openedOnline();
  const next = pageCatalog({ offline: true });
  await open(next.catalog);
  expect(await screen.findByRole('heading', { name: /Frame/ })).toBeInTheDocument();
  expect(screen.queryByText(CARDS_FAILED)).toBeNull();
  expect(next.fetched).toEqual([]);
});

test('with no network, a copy of other content is not used: the alert as before, and the copy is left as it was', async () => {
  const s = await openedOnline();
  const before = await store.getCardCopy('sess');
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  // An app update that changed every card of the scenario.
  await open(pageCatalog({ offline: true, marks: Object.fromEntries(cardIdsOf(s).map((id) => [id, `newer-${id}`])) }).catalog);
  expect(await screen.findByText(CARDS_FAILED)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: /Frame/ })).toBeNull();
  expect(await store.getCardCopy('sess')).toEqual(before);
  warn.mockRestore();
});

test('with no network and no copy (a session from before the copies), the alert as before', async () => {
  const offline = pageCatalog({ offline: true });
  await store.saveSession(startSession(offline.catalog.scenario(SCENARIO), 'guided', 1, 'sess'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await open(offline.catalog);
  expect(await screen.findByText(CARDS_FAILED)).toBeInTheDocument();
  expect(await store.getCardCopy('sess')).toBeUndefined();
  warn.mockRestore();
});
