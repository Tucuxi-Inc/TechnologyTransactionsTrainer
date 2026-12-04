import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { CardLoadError, type CardCopy } from '@/content/catalog';
import { cardIdsOf, sampleCardIds } from '@/content/compact';
import { pageCatalog } from '@/content/fixtures/page-catalog';
import { fileOf } from '@/content/fixtures/raw-catalog';
import { startSession } from '@/engine/session';
import { openStore, type Store } from '@/store/db';
import { rawTestContent } from '@/test-content';
import { adoptKept, keepCards, rebuildKept } from './cardCopies';
import { sessionContent } from './sessionContent';

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => vi.unstubAllGlobals());

const SCENARIO = 'friday-signature';
/** A session on the bundled scenario, kept with its cards as a first page that opened it online leaves it. */
async function startedOnline(id = 'sess') {
  const first = pageCatalog();
  const s = first.catalog.scenario(SCENARIO);
  await store.saveSession(startSession(s, 'guided', 1, id));
  const r = await sessionContent(first.catalog, store, SCENARIO);
  expect(r.kind).toBe('ready');
  expect(await keepCards(store, first.catalog, id, s)).toBe(true);
  return s;
}
const fetchFailure = (r: Awaited<ReturnType<typeof sessionContent>>) => r.kind === 'cards_failed' && r.error instanceof CardLoadError && r.error.why === 'fetch';

describe("a session's cards kept on the device", () => {
  test('kept whole: every card of the scenario, each with its mark, and a habit with depth statements with their words', async () => {
    const s = await startedOnline();
    const copy = (await store.getCardCopy('sess'))!;
    expect(copy.map((c) => c.id).sort()).toEqual(cardIdsOf(s).sort());
    const { index } = pageCatalog();
    for (const c of copy) {
      expect(c.stamp).toBe(`mark-of-${c.id}`);
      expect((c.body as { id: string }).id).toBe(c.id);
      if ((index[c.id] ?? []).length > 0) expect(Object.keys(c.prose as object).sort()).toEqual(index[c.id].map((e) => e.id).sort());
      else expect(c.prose).toBeNull();
    }
  });

  test('a new page with no network opens the session from its copy, fetching nothing', async () => {
    const s = await startedOnline();
    const next = pageCatalog({ offline: true });
    const adopted = await adoptKept(store, next.catalog, 'sess');
    expect([...adopted].sort()).toEqual(cardIdsOf(s).sort());
    const r = await sessionContent(next.catalog, store, SCENARIO);
    expect(r.kind).toBe('ready');
    expect(next.fetched).toEqual([]);
  });

  test('a copy whose mark is not this build’s is not used: offline, the load fails as before', async () => {
    const s = await startedOnline();
    // A card the sample does not hold from the start, so only its copy or a fetch can bring it.
    const sample = new Set(sampleCardIds(rawTestContent().scenarios));
    const changed = cardIdsOf(s).find((id) => !sample.has(id))!;
    expect(changed).toBeDefined();
    const next = pageCatalog({ offline: true, marks: { [changed]: 'a-newer-mark' } });
    const adopted = await adoptKept(store, next.catalog, 'sess');
    expect(adopted.has(changed)).toBe(false);
    const r = await sessionContent(next.catalog, store, SCENARIO);
    expect(fetchFailure(r)).toBe(true);
    expect(next.fetched.some((f) => f === fileOf(changed) || f === `depth:${changed}`)).toBe(true);
  });

  test('online, a card whose copy is stale is fetched, and the next copy carries the new mark', async () => {
    const s = await startedOnline();
    const changed = cardIdsOf(s)[0];
    const next = pageCatalog({ marks: { [changed]: 'a-newer-mark' } });
    await adoptKept(store, next.catalog, 'sess');
    expect((await sessionContent(next.catalog, store, SCENARIO)).kind).toBe('ready');
    expect(await keepCards(store, next.catalog, 'sess', s)).toBe(true);
    expect((await store.getCardCopy('sess'))!.find((c) => c.id === changed)!.stamp).toBe('a-newer-mark');
  });

  test('a missing copy is not an error: offline, the load fails as before', async () => {
    const next = pageCatalog({ offline: true });
    await store.saveSession(startSession(next.catalog.scenario(SCENARIO), 'guided', 1, 'sess'));
    expect((await adoptKept(store, next.catalog, 'sess')).size).toBe(0);
    expect(fetchFailure(await sessionContent(next.catalog, store, SCENARIO))).toBe(true);
  });

  test('a copy that fails the checks a fetched body passes is not used', async () => {
    const s = await startedOnline();
    const all = (await store.getCardCopy('sess'))!;
    // Cards the sample does not hold from the start: only their copy or a fetch can bring them.
    const sample = new Set(sampleCardIds(rawTestContent().scenarios));
    const copy = [...all.filter((c) => !sample.has(c.id)), ...all.filter((c) => sample.has(c.id))];
    expect(sample.has(copy[0].id)).toBe(false);
    const broken = copy.map((c, i): CardCopy => (i === 0 ? { ...c, body: { ...(c.body as object), name: undefined } } : c));
    const habitWithProse = copy.find((c, i) => i > 0 && c.prose !== null)!;
    const noWords = broken.map((c): CardCopy => (c.id === habitWithProse.id ? { ...c, prose: {} } : c));
    await store.saveCardCopy('sess', noWords);
    const next = pageCatalog({ offline: true });
    const adopted = await adoptKept(store, next.catalog, 'sess');
    expect(adopted.has(copy[0].id)).toBe(false);
    expect(adopted.has(habitWithProse.id)).toBe(false);
    expect(fetchFailure(await sessionContent(next.catalog, store, SCENARIO))).toBe(true);
    expect(cardIdsOf(s)).toContain(copy[0].id);
  });

  test('nothing is kept unless every card is held whole: a habit whose statements are not yet held has no copy', async () => {
    const { catalog, index } = pageCatalog();
    const sampleHabit = sampleCardIds(rawTestContent().scenarios).find((id) => (index[id] ?? []).length > 0)!;
    // Held from the start, its statements are not: not whole.
    expect(catalog.heldCopy(sampleHabit)).toBeNull();
    await catalog.load([sampleHabit]);
    expect(catalog.heldCopy(sampleHabit)).not.toBeNull();
    // A card the build gives no mark is never kept.
    const unmarked = pageCatalog({ stamped: false }).catalog;
    await unmarked.load([sampleHabit]);
    expect(unmarked.heldCopy(sampleHabit)).toBeNull();
    const s = catalog.scenario(SCENARIO);
    const fresh = pageCatalog().catalog;
    expect(await keepCards(store, fresh, 'sess', s)).toBe(false);
    expect(await store.getCardCopy('sess')).toBeUndefined();
  });

  test('a copy keeps each body as it arrived, every key of its file, not this build’s parse of it, and is parsed again where it is read', async () => {
    // A key the files carry that this build's schema does not read (and so strips): a later build that reads it must find it in
    // the copy, as it would in a fetched body. A copy of the parse would lose it under the same mark.
    const LATER = { read_by_a_later_build: 'a value only a later schema reads' };
    const page = pageCatalog({ extra: LATER });
    const s = page.catalog.scenario(SCENARIO);
    await store.saveSession(startSession(s, 'guided', 1, 'sess'));
    expect((await sessionContent(page.catalog, store, SCENARIO)).kind).toBe('ready');
    expect(await keepCards(store, page.catalog, 'sess', s)).toBe(true);
    const sample = new Set(sampleCardIds(rawTestContent().scenarios));
    // Both paths a body arrives by: fetched when the session opens, and held from the start (the sample's cards).
    const fetchedIds = cardIdsOf(s).filter((id) => !sample.has(id));
    const eagerIds = cardIdsOf(s).filter((id) => sample.has(id));
    expect(fetchedIds.length).toBeGreaterThan(0);
    expect(eagerIds.length).toBeGreaterThan(0);
    const arrived = (id: string) => ({ ...(rawTestContent().cards.find((c) => (c as { id: string }).id === id) as object), ...LATER });
    const copy = (await store.getCardCopy('sess'))!;
    for (const id of [...fetchedIds, ...eagerIds]) expect(copy.find((c) => c.id === id)!.body, id).toStrictEqual(arrived(id));
    // Read back on a new page with no network: parsed by the same path a fetched body takes, so the session opens.
    const next = pageCatalog({ offline: true });
    expect([...(await adoptKept(store, next.catalog, 'sess'))].sort()).toEqual(cardIdsOf(s).sort());
    expect((await sessionContent(next.catalog, store, SCENARIO)).kind).toBe('ready');
    // And what that page would keep in turn is the body as the copy held it, not its own parse: no key is lost on the way.
    for (const id of fetchedIds) expect(next.catalog.heldCopy(id)?.body, id).toStrictEqual(arrived(id));
  });

  test('a copy that cannot be read holds nothing and does not stop the load', async () => {
    const next = pageCatalog();
    const failing: Pick<Store, 'getCardCopy'> = { getCardCopy: () => Promise.reject(new Error('idb down')) };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect((await adoptKept(failing, next.catalog, 'sess')).size).toBe(0);
    warn.mockRestore();
  });
});

describe('after an import', () => {
  test("each unfinished session's copy is rebuilt from this build's cards where they load", async () => {
    await startedOnline('open');
    const file = await store.exportAll();
    await store.importAll(JSON.parse(JSON.stringify(file)));
    expect(await store.getCardCopy('open')).toBeUndefined();
    const page = pageCatalog();
    expect(await rebuildKept(store, page.catalog)).toBe(1);
    expect((await store.getCardCopy('open'))!.map((c) => c.id).sort()).toEqual(cardIdsOf(page.catalog.scenario(SCENARIO)).sort());
  });

  test('where they cannot be loaded, none is kept, and the session falls back to loading its cards', async () => {
    await startedOnline('open');
    await store.importAll(JSON.parse(JSON.stringify(await store.exportAll())));
    const offline = pageCatalog({ offline: true });
    expect(await rebuildKept(store, offline.catalog)).toBe(0);
    expect(await store.getCardCopy('open')).toBeUndefined();
    expect(fetchFailure(await sessionContent(offline.catalog, store, SCENARIO))).toBe(true);
  });

  // Q2 (the lead, 2026-11-27): every finished session opens offline, so an imported finished session gets its copy rebuilt too.
  test('a finished session gets its copy rebuilt, and then opens with no network', async () => {
    const s = await startedOnline('done-one');
    await store.saveSession({ ...startSession(s, 'guided', 1, 'done-one'), stage: 'done' });
    await store.importAll(JSON.parse(JSON.stringify(await store.exportAll())));
    expect(await store.getCardCopy('done-one')).toBeUndefined();
    expect(await rebuildKept(store, pageCatalog().catalog)).toBe(1);
    expect((await store.getCardCopy('done-one'))!.map((c) => c.id).sort()).toEqual(cardIdsOf(s).sort());
    const offline = pageCatalog({ offline: true });
    await adoptKept(store, offline.catalog, 'done-one');
    expect((await sessionContent(offline.catalog, store, SCENARIO)).kind).toBe('ready');
  });
});
