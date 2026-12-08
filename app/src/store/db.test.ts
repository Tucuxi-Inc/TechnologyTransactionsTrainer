import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { openDB } from 'idb';
import { beforeEach, afterEach, describe, expect, test, vi } from 'vitest';
import { agreedVersion, DEFAULT_SETTINGS, openStore, ScenarioGone, type ExportFile, type Store } from './db';
import { forgetKeys, getKey, setKey } from './keys';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { ownScenario } from '@/engine/own/own-test-kit';

let s: Store;

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  s = await openStore();
});
afterEach(() => {
  forgetKeys();
  vi.unstubAllGlobals();
});

const ours = (over: Partial<ExportFile> = {}): ExportFile => ({
  app: 'technology-transactions-trainer',
  version: 2,
  exportedAt: '2026-11-21T00:00:00.000Z',
  settings: { ...DEFAULT_SETTINGS },
  sessions: [],
  habits: [],
  scenarios: [],
  ...over,
});

test('settings default to no look chosen and guided, and a patch persists', async () => {
  expect(s.persistent).toBe(true);
  expect(await s.getSettings()).toEqual(DEFAULT_SETTINGS);
  expect(DEFAULT_SETTINGS.theme).toBeNull();
  expect(DEFAULT_SETTINGS.level).toBe('guided');
  await s.saveSettings({ theme: 'lamplight', coachSeen: ['a'] });
  const again = await openStore();
  expect(again.persistent).toBe(true);
  const got = await again.getSettings();
  expect(got.theme).toBe('lamplight');
  expect(got.coachSeen).toEqual(['a']);
  expect(got.level).toBe('guided');
});

test('the newest unfinished session is the first of unfinishedSessions, and it survives a reload', async () => {
  const first = async (st: Store) => (await st.unfinishedSessions<{ id: string }>())[0];
  expect(await first(s)).toBeUndefined();
  await s.saveSession({ id: 'old', stage: 'point', updatedAt: 100 });
  await s.saveSession({ id: 'newest-done', stage: 'done', updatedAt: 400 });
  await s.saveSession({ id: 'latest', stage: 'reveal', updatedAt: 300 });
  await s.saveSession({ id: 'mid', stage: 'point', updatedAt: 200 });
  expect(await first(s)).toMatchObject({ id: 'latest' });
  await s.saveSession({ id: 'latest', stage: 'done', updatedAt: 500 });
  expect(await first(s)).toMatchObject({ id: 'mid' });
  // survives a reload
  expect(await first(await openStore())).toMatchObject({ id: 'mid' });
  expect(await s.getSession<{ id: string }>('old')).toMatchObject({ id: 'old' });
});

test.each([
  ['IndexedDB', () => {}],
  ['memory', () => vi.stubGlobal('indexedDB', undefined)],
])('unfinishedSessions returns every session whose stage is not "done", newest first (%s)', async (_where, use) => {
  use();
  const st = await openStore();
  expect(await st.unfinishedSessions()).toEqual([]);
  await st.saveSession({ id: 'old', stage: 'frame', updatedAt: 100 });
  await st.saveSession({ id: 'newest-done', stage: 'done', updatedAt: 400 });
  await st.saveSession({ id: 'latest', stage: 'reflect', updatedAt: 300 });
  await st.saveSession({ id: 'mid', stage: 'analyse', updatedAt: 200 });
  const ids = async () => (await st.unfinishedSessions<{ id: string }>()).map((x) => x.id);
  expect(await ids()).toEqual(['latest', 'mid', 'old']);
  // Whole records, as saved.
  expect((await st.unfinishedSessions<{ id: string; stage: string }>())[0]).toEqual({ id: 'latest', stage: 'reflect', updatedAt: 300 });
  await st.saveSession({ id: 'latest', stage: 'done', updatedAt: 500 });
  expect(await ids()).toEqual(['mid', 'old']);
});

test('export then erase then import restores settings, sessions and habits', async () => {
  await s.saveSettings({ theme: 'lamplight', sampleDone: true });
  await s.saveSession({ id: 'x', stage: 'done', updatedAt: 1 });
  await s.saveHabits([{ habit: 'h1' }, { habit: 'h2' }]);
  const file = await s.exportAll();
  expect(file.app).toBe('technology-transactions-trainer');
  const copy = JSON.parse(JSON.stringify(file));
  await s.eraseAll();
  expect(await s.getSettings()).toEqual(DEFAULT_SETTINGS);
  expect(await s.getSession('x')).toBeUndefined();
  expect(await s.getHabits()).toEqual([]);
  await s.importAll(copy);
  expect((await s.getSettings()).theme).toBe('lamplight');
  expect((await s.getSettings()).sampleDone).toBe(true);
  expect(await s.getSession('x')).toMatchObject({ id: 'x', stage: 'done' });
  expect(await s.getHabits()).toEqual([{ habit: 'h1' }, { habit: 'h2' }]);
});

describe('the cards kept beside a session', () => {
  const kept = (id: string) => [{ id, stamp: 'm1', body: { id, words: 'a body' }, prose: null }];
  const both = async (st: Store) => {
    await st.saveSession({ id: 'a', stage: 'frame', updatedAt: 1, scenarioId: 'sc' } as never);
    await st.saveCardCopy('a', kept('card-a'));
  };

  test('a copy is kept and read back by session id, and replaced by the next', async () => {
    await both(s);
    expect(await s.getCardCopy('a')).toEqual(kept('card-a'));
    expect(await s.getCardCopy('other')).toBeUndefined();
    await s.saveCardCopy('a', kept('card-b'));
    expect(await s.getCardCopy('a')).toEqual(kept('card-b'));
  });

  test('the export holds no copy, and an import of it leaves none (they are rebuilt from the cards, not the file)', async () => {
    await both(s);
    const file = await s.exportAll();
    expect(JSON.stringify(file)).not.toContain('a body');
    expect(Object.keys(file).sort()).toEqual(['app', 'exportedAt', 'habits', 'scenarios', 'sessions', 'settings', 'version']);
    await s.importAll(JSON.parse(JSON.stringify(file)));
    expect(await s.getSession('a')).toMatchObject({ id: 'a' });
    expect(await s.getCardCopy('a')).toBeUndefined();
  });

  test('erasing everything removes the copies', async () => {
    await both(s);
    await s.eraseAll();
    expect(await s.getCardCopy('a')).toBeUndefined();
    // The store is still there to keep the next one.
    await s.saveSession({ id: 'b', stage: 'frame', updatedAt: 1 });
    expect(await s.saveCardCopy('b', kept('card-b'))).toBe(true);
    expect(await s.getCardCopy('b')).toEqual(kept('card-b'));
  });

  test('a copy is never written for a session that is not in the store, in IndexedDB or in memory', async () => {
    expect(await s.saveCardCopy('nobody', kept('card-a'))).toBe(false);
    expect(await s.getCardCopy('nobody')).toBeUndefined();
    vi.stubGlobal('indexedDB', undefined);
    const m = await openStore();
    expect(await m.saveCardCopy('nobody', kept('card-a'))).toBe(false);
    expect(await m.getCardCopy('nobody')).toBeUndefined();
  });

  test('a copy written as its scenario is deleted is not left behind, whichever lands first', async () => {
    for (const order of ['write first', 'delete first'] as const) {
      await s.saveScenario({ id: 'sc' });
      await s.saveSession({ id: 'a', stage: 'frame', updatedAt: 1, scenarioId: 'sc' } as never);
      const write = () => s.saveCardCopy('a', kept('card-a'));
      const del = () => s.deleteScenario('sc');
      const [first, second] = order === 'write first' ? [write, del] : [del, write];
      // Both begun before either is awaited: IndexedDB runs their transactions one after the other, in the order begun.
      await Promise.all([first(), second()]);
      expect(await s.getSession('a'), order).toBeUndefined();
      expect(await s.getCardCopy('a'), order).toBeUndefined();
    }
  });

  test("a finished session's copy can be removed alone", async () => {
    await both(s);
    await s.saveSession({ id: 'b', stage: 'frame', updatedAt: 1 });
    await s.saveCardCopy('b', kept('card-b'));
    await s.deleteCardCopy('a');
    expect(await s.getCardCopy('a')).toBeUndefined();
    expect(await s.getCardCopy('b')).toEqual(kept('card-b'));
    expect(await s.getSession('a')).toMatchObject({ id: 'a' });
    await s.deleteCardCopy('none');
  });

  test("deleting a scenario removes its sessions' copies and no other", async () => {
    await s.saveScenario({ id: 'sc' });
    await both(s);
    await s.saveSession({ id: 'b', stage: 'frame', updatedAt: 1, scenarioId: 'other' } as never);
    await s.saveCardCopy('b', kept('card-b'));
    await s.deleteScenario('sc');
    expect(await s.getCardCopy('a')).toBeUndefined();
    expect(await s.getCardCopy('b')).toEqual(kept('card-b'));
  });

  test('in memory too: kept, not exported, removed by import, erase and a delete', async () => {
    vi.stubGlobal('indexedDB', undefined);
    const m = await openStore();
    expect(m.persistent).toBe(false);
    await both(m);
    expect(await m.getCardCopy('a')).toEqual(kept('card-a'));
    expect(JSON.stringify(await m.exportAll())).not.toContain('a body');
    await m.importAll(await m.exportAll());
    expect(await m.getCardCopy('a')).toBeUndefined();
    await both(m);
    await m.eraseAll();
    expect(await m.getCardCopy('a')).toBeUndefined();
    await m.saveScenario({ id: 'sc' });
    await both(m);
    await m.deleteScenario('sc');
    expect(await m.getCardCopy('a')).toBeUndefined();
  });

  test('a version 2 database opens with its sessions and gains the store for kept cards', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const old = await openDB('ttt', 2, {
      upgrade(d) {
        d.createObjectStore('settings');
        d.createObjectStore('sessions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
        d.createObjectStore('habits', { keyPath: 'habit' });
        d.createObjectStore('scenarios', { keyPath: 'id' });
      },
    });
    await old.put('sessions', { id: 's2', stage: 'frame', updatedAt: 1 });
    old.close();
    const store = await openStore();
    expect(await store.getSession('s2')).toMatchObject({ id: 's2' });
    expect(await store.getCardCopy('s2')).toBeUndefined();
    await store.saveCardCopy('s2', kept('card-a'));
    expect(await store.getCardCopy('s2')).toEqual(kept('card-a'));
  });
});

test('eraseAll also forgets keys', async () => {
  setKey('anthropic', 'k');
  await s.eraseAll();
  expect(getKey('anthropic')).toBeNull();
});

async function snapshot() {
  return { settings: await s.getSettings(), sessions: (await s.unfinishedSessions())[0], habits: await s.getHabits() };
}

test('importAll refuses a file that is not ours, and changes nothing', async () => {
  await s.saveSettings({ theme: 'lamplight' });
  await s.saveSession({ id: 'keep', stage: 'point', updatedAt: 1 });
  await s.saveHabits([{ habit: 'keep' }]);
  const before = await snapshot();
  await expect(s.importAll({ app: 'other', version: 1 })).rejects.toThrow(/not a Technology Transactions Trainer export/);
  await expect(s.importAll({ app: 'technology-transactions-trainer', version: 99 })).rejects.toThrow(/newer version/);
  await expect(s.importAll(null)).rejects.toThrow(/not a Technology Transactions Trainer export/);
  expect(await snapshot()).toEqual(before);
});

test.each([
  ['IndexedDB', () => {}],
  ['memory', () => vi.stubGlobal('indexedDB', undefined)],
])('saving another setting leaves an unchosen look unchosen (%s)', async (_where, use) => {
  use();
  const st = await openStore();
  await st.saveSettings({ coachSeen: ['x'], level: 'supported', termsAccepted: 'v1' });
  expect((await st.getSettings()).theme).toBeNull();
  expect((await st.exportAll()).settings.theme).toBeNull();
});

test('the agreement to the terms is read in both its forms: a version alone (before M4 Task 7) and a version with its date', async () => {
  const at = '2026-12-02T09:00:00.000Z';
  await s.importAll(ours({ settings: { ...DEFAULT_SETTINGS, termsAccepted: '2026-11-21-draft' } }));
  expect(agreedVersion((await s.getSettings()).termsAccepted)).toBe('2026-11-21-draft');
  await s.importAll(ours({ settings: { ...DEFAULT_SETTINGS, termsAccepted: { version: '2026-12-02', at } } }));
  expect((await s.getSettings()).termsAccepted).toEqual({ version: '2026-12-02', at });
  expect(agreedVersion((await s.getSettings()).termsAccepted)).toBe('2026-12-02');
  // An export carries it, and imports it again, as it was.
  const file = await s.exportAll();
  await s.eraseAll();
  expect(agreedVersion((await s.getSettings()).termsAccepted)).toBeNull();
  await s.importAll(file);
  expect((await s.getSettings()).termsAccepted).toEqual({ version: '2026-12-02', at });
  // Anything else is not an agreement, and a file holding one is refused before anything is touched.
  await expect(s.importAll(ours({ settings: { ...DEFAULT_SETTINGS, termsAccepted: { version: 1 } as never } }))).rejects.toThrow();
  expect(agreedVersion(undefined)).toBeNull();
  expect(agreedVersion(null)).toBeNull();
});

test('a stored choice from before this build is kept, whoever made it', async () => {
  await s.importAll(ours({ settings: { ...DEFAULT_SETTINGS, theme: 'dawn' } }));
  expect((await s.getSettings()).theme).toBe('dawn');
  // A record written before the field could be null has a name in it; one with no field at all is no choice.
  const { theme: _t, ...older } = DEFAULT_SETTINGS;
  await s.importAll(ours({ settings: older as never }));
  expect((await s.getSettings()).theme).toBeNull();
});

test('importAll rejects a malformed settings object and changes nothing', async () => {
  await s.saveSession({ id: 'keep', stage: 'point', updatedAt: 1 });
  const before = await snapshot();
  const bad = ours({
    settings: { ...DEFAULT_SETTINGS, theme: 'neon' as never },
    sessions: [{ id: 'new', stage: 'point', updatedAt: 2 }],
  });
  await expect(s.importAll(bad)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect(await s.getSession('new')).toBeUndefined();
});

test('importAll validates every part before writing: a bad session after good settings writes nothing', async () => {
  const before = await snapshot();
  const bad = ours({
    settings: { ...DEFAULT_SETTINGS, theme: 'lamplight' },
    sessions: [{ id: 'ok', stage: 'point', updatedAt: 1 }, { id: 5 }],
  });
  await expect(s.importAll(bad)).rejects.toThrow();
  expect(await snapshot()).toEqual(before);
  expect((await s.getSettings()).theme).toBeNull();
});

test('when IndexedDB is unavailable the store works in memory and says so', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const m = await openStore();
  expect(m.persistent).toBe(false);
  await m.saveSettings({ theme: 'lamplight' });
  expect((await m.getSettings()).theme).toBe('lamplight');
  await m.saveSession({ id: 'a', stage: 'point', updatedAt: 1 });
  expect((await m.unfinishedSessions<{ id: string }>())[0]).toMatchObject({ id: 'a' });
  await m.saveHabits([{ habit: 'h' }]);
  const file = await m.exportAll();
  await m.eraseAll();
  expect(await m.getHabits()).toEqual([]);
  await m.importAll(file);
  expect(await m.getHabits()).toEqual([{ habit: 'h' }]);
});

test('the memory store also falls back when opening the database throws', async () => {
  vi.stubGlobal('indexedDB', {
    open() {
      throw new Error('blocked');
    },
  });
  expect((await openStore()).persistent).toBe(false);
});

test('a version 1 database opens with its sessions and gains the new stores', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const old = await openDB('ttt', 1, {
    upgrade(d) {
      d.createObjectStore('settings');
      d.createObjectStore('sessions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
      d.createObjectStore('habits', { keyPath: 'habit' });
    },
  });
  await old.put('sessions', { id: 's1', stage: 'point', updatedAt: 1 });
  await old.put('habits', { habit: 'h1' });
  old.close();
  const store = await openStore();
  expect(store.persistent).toBe(true);
  expect(await store.getSession('s1')).toMatchObject({ id: 's1' });
  expect(await store.getHabits()).toEqual([{ habit: 'h1' }]);
  expect(await store.allScenarios()).toEqual([]);
  expect((await store.getSettings()).levelHistory).toEqual([]);
});

test('settings saved before M2 read back with the new defaults and can be saved again', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const old = await openDB('ttt', 1, {
    upgrade(d) {
      d.createObjectStore('settings');
      d.createObjectStore('sessions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
      d.createObjectStore('habits', { keyPath: 'habit' });
    },
  });
  const { glossaryChoice: _g, levelHistory: _l, lessDeclined: _d, ...before } = DEFAULT_SETTINGS;
  await old.put('settings', { ...before, theme: 'lamplight' }, 'main');
  old.close();
  const store = await openStore();
  const got = await store.getSettings();
  expect(got.theme).toBe('lamplight');
  expect(got.glossaryChoice).toBeNull();
  expect(got.levelHistory).toEqual([]);
  expect(got.lessDeclined).toBeNull();
  const event = { at: 5, from: 'guided', to: 'supported', why: 'raised', seen: false } as const;
  const saved = await store.saveSettings({ levelHistory: [event], lessDeclined: 's9', glossaryChoice: true, provider: 'openai' });
  expect(saved.levelHistory).toEqual([event]);
  expect((await store.getSettings()).lessDeclined).toBe('s9');
  expect((await store.getSettings()).provider).toBe('openai');
});

test('a version 1 export file imports; a version 3 file is refused and storage is untouched', async () => {
  const { glossaryChoice: _g, levelHistory: _l, lessDeclined: _d, ...oldSettings } = DEFAULT_SETTINGS;
  const v1 = {
    app: 'technology-transactions-trainer',
    version: 1,
    exportedAt: '2026-11-01T00:00:00.000Z',
    settings: { ...oldSettings, theme: 'lamplight' },
    sessions: [{ id: 'old', stage: 'done', updatedAt: 1 }],
    habits: [{ habit: 'h' }],
  };
  await s.saveScenario({ id: 'gen-1' });
  await s.importAll(v1);
  expect((await s.getSettings()).theme).toBe('lamplight');
  expect((await s.getSettings()).levelHistory).toEqual([]);
  expect(await s.getSession('old')).toMatchObject({ id: 'old' });
  expect(await s.allScenarios()).toEqual([]);

  await s.saveScenario({ id: 'keep' });
  const before = { ...(await snapshot()), scenarios: await s.allScenarios() };
  await expect(s.importAll({ ...ours(), version: 3 })).rejects.toThrow(/newer version/);
  expect({ ...(await snapshot()), scenarios: await s.allScenarios() }).toEqual(before);
});

test('export carries generated scenarios and import restores them', async () => {
  await s.saveScenario({ id: 'gen-1', title: 'A' } as { id: string });
  await s.saveScenario({ id: 'gen-2', title: 'B' } as { id: string });
  const file = await s.exportAll();
  expect(file.version).toBe(2);
  expect(file.scenarios).toHaveLength(2);
  const copy = JSON.parse(JSON.stringify(file));
  await s.eraseAll();
  expect(await s.allScenarios()).toEqual([]);
  await s.importAll(copy);
  expect(await s.getScenario('gen-1')).toMatchObject({ id: 'gen-1', title: 'A' });
  expect((await s.allScenarios<{ id: string }>()).map((x) => x.id).sort()).toEqual(['gen-1', 'gen-2']);
  expect(await s.getScenario('nope')).toBeUndefined();
});

test('an export never contains a key', async () => {
  setKey('anthropic', 'sk-ant-canary-0000000000000000000000');
  expect(JSON.stringify(await s.exportAll())).not.toContain('canary');
});

test('eraseAll removes scenarios too', async () => {
  await s.saveScenario({ id: 'gen-1' });
  await s.saveSession({ id: 'a', stage: 'point', updatedAt: 1 });
  await s.eraseAll();
  expect(await s.allScenarios()).toEqual([]);
  expect(await s.getSession('a')).toBeUndefined();
});

test('finishedSessions returns done sessions only, oldest first', async () => {
  await s.saveSession({ id: 'c', stage: 'done', updatedAt: 300 });
  await s.saveSession({ id: 'open', stage: 'point', updatedAt: 50 });
  await s.saveSession({ id: 'a', stage: 'done', updatedAt: 100 });
  await s.saveSession({ id: 'b', stage: 'done', updatedAt: 200 });
  expect((await s.finishedSessions<{ id: string }>()).map((x) => x.id)).toEqual(['a', 'b', 'c']);
});

test('scenarios work in memory and survive export, erase and import there', async () => {
  vi.stubGlobal('indexedDB', undefined);
  const m = await openStore();
  await m.saveScenario({ id: 'g' });
  await m.saveSession({ id: 'd', stage: 'done', updatedAt: 2 });
  await m.saveSession({ id: 'e', stage: 'done', updatedAt: 1 });
  expect((await m.finishedSessions<{ id: string }>()).map((x) => x.id)).toEqual(['e', 'd']);
  const file = await m.exportAll();
  await m.eraseAll();
  expect(await m.allScenarios()).toEqual([]);
  await m.importAll(file);
  expect(await m.getScenario('g')).toMatchObject({ id: 'g' });
});

describe('deleteScenario', () => {
  const evidence = (sessionId: string, scenarioId: string, quote: string) => ({ sessionId, scenarioId, at: 1, outcome: 'unaided', help: [], quote });
  async function seed(st: Store) {
    await st.saveScenario({ id: 'own-1', source: 'own' } as { id: string });
    await st.saveScenario({ id: 'gen-1', source: 'generated' } as { id: string });
    await st.saveSession({ id: 'a', stage: 'done', updatedAt: 1, scenarioId: 'own-1' } as never);
    await st.saveSession({ id: 'b', stage: 'analyse', updatedAt: 2, scenarioId: 'own-1' } as never);
    await st.saveSession({ id: 'c', stage: 'done', updatedAt: 3, scenarioId: 'gen-1' } as never);
    await st.saveHabits([
      { habit: 'why-now', state: 'practised', evidence: [evidence('a', 'own-1', 'My words about Priya.'), evidence('c', 'gen-1', 'Other words.')] },
      { habit: 'who-else-is-affected', state: 'met', evidence: [evidence('c', 'gen-1', 'Kept words.')] },
    ] as never);
  }

  test.each([
    ['IndexedDB', () => {}],
    ['memory', () => vi.stubGlobal('indexedDB', undefined)],
  ])('deleting an own scenario removes it, its sessions and the quoted words, and leaves the outcomes (%s)', async (_, before) => {
    before();
    const st = await openStore();
    await seed(st);
    await st.deleteScenario('own-1');
    expect(await st.getScenario('own-1')).toBeUndefined();
    expect(await st.getScenario('gen-1')).toBeDefined();
    expect(await st.getSession('a')).toBeUndefined();
    expect(await st.getSession('b')).toBeUndefined();
    expect(await st.getSession('c')).toBeDefined();
    const habits = await st.getHabits<{ habit: string; state: string; evidence: ReturnType<typeof evidence>[] }>();
    const why = habits.find((h) => h.habit === 'why-now')!;
    // The entry, its outcome and its date stay, and the habit map does not move; only the quote goes.
    expect(why.state).toBe('practised');
    expect(why.evidence).toEqual([evidence('a', 'own-1', ''), evidence('c', 'gen-1', 'Other words.')]);
    expect(habits.find((h) => h.habit === 'who-else-is-affected')!.evidence).toEqual([evidence('c', 'gen-1', 'Kept words.')]);
    expect(JSON.stringify(await st.exportAll())).not.toContain('Priya');
  });

  test.each([
    ['IndexedDB', () => {}],
    ['memory', () => vi.stubGlobal('indexedDB', undefined)],
  ])("deleting an own scenario removes its text, as the learner typed it, from everything the store holds (%s)", async (name, before) => {
    before();
    const st = await openStore();
    // The text as typed and sent after the notice: the learner's real words, with nothing replaced.
    const typed = "Ingrid Solvang-Marr at Pellacor Holdings wants $96,250 back by June 3; Ingrid's note says the vendor missed the cutover.";
    const s = ownScenario('guided', { id: 'own-typed', own: { ...ownScenario().own!, text: typed } });
    expect(ScenarioSchema.safeParse(s).success).toBe(true);
    await st.saveScenario(s);
    await st.saveScenario({ id: 'gen-1', source: 'generated' } as { id: string });
    // Where else a session keeps the learner's words: an answer they typed that quotes their text, in a point's turns
    // (one session done, one still open), and a habit's evidence quoting that answer.
    const answer = `As I wrote: ${typed}`;
    const turns = [{ role: 'mentor', text: 'Who else is affected?' }, { role: 'learner', text: answer }];
    await st.saveSession({ id: 'a', stage: 'done', updatedAt: 1, scenarioId: 'own-typed', points: [{ turns }] } as never);
    await st.saveSession({ id: 'b', stage: 'analyse', updatedAt: 2, scenarioId: 'own-typed', points: [{ turns }] } as never);
    await st.saveSession({ id: 'c', stage: 'done', updatedAt: 3, scenarioId: 'gen-1' } as never);
    await st.saveHabits([
      { habit: 'why-now', state: 'practised', evidence: [evidence('a', 'own-typed', answer), evidence('c', 'gen-1', 'Kept words.')] },
    ] as never);
    /** Everything the store holds, as one string: what an export gives and, in IndexedDB, every object store read raw. */
    const everything = async () => {
      const parts = [JSON.stringify(await st.exportAll())];
      if (name === 'IndexedDB') {
        const raw = await openDB('ttt');
        for (const store of raw.objectStoreNames) {
          parts.push(JSON.stringify(await raw.getAllKeys(store)), JSON.stringify(await raw.getAll(store)));
        }
        raw.close();
      }
      return parts.join('\n');
    };
    // Held before, in the scenario, both sessions' turns and the evidence: the search finds every copy.
    const copies = (all: string) => all.split('Solvang-Marr').length - 1;
    expect(copies(await everything())).toBeGreaterThanOrEqual(name === 'IndexedDB' ? 8 : 4);
    for (const bit of [typed, answer, 'Solvang-Marr', 'Pellacor', '96,250']) expect(await everything()).toContain(bit);
    await st.deleteScenario('own-typed');
    const after = await everything();
    for (const bit of [typed, 'Ingrid', 'Solvang-Marr', 'Pellacor', '96,250', 'cutover']) expect(after, bit).not.toContain(bit);
    // What was not the learner's is left: the other scenario, its session and its quote; the evidence entry stays, its quote emptied.
    expect(after).toContain('gen-1');
    expect(after).toContain('Kept words.');
    expect(await st.getSession('c')).toBeDefined();
  });

  test('a failed transaction changes nothing', async () => {
    await seed(s);
    const put = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'habits') throw new Error('disk full');
      return put.apply(this, args);
    });
    await expect(s.deleteScenario('own-1')).rejects.toThrow('disk full');
    spy.mockRestore();
    expect(await s.getScenario('own-1')).toBeDefined();
    expect(await s.getSession('a')).toBeDefined();
    expect(await s.getSession('b')).toBeDefined();
    const why = (await s.getHabits<{ habit: string; evidence: { quote: string }[] }>()).find((h) => h.habit === 'why-now')!;
    expect(why.evidence[0].quote).toBe('My words about Priya.');
  });

  test('export marks an own scenario as the learner\'s own', async () => {
    await s.saveScenario({ id: 'own-1', source: 'own' } as { id: string });
    expect((await s.exportAll()).scenarios[0]).toMatchObject({ source: 'own' });
  });
});

describe('a deleted scenario stays deleted (ruling T26-k)', () => {
  test.each([
    ['IndexedDB', () => {}],
    ['memory', () => vi.stubGlobal('indexedDB', undefined)],
  ])('a save that requires its scenario is refused, and writes nothing, once the scenario is gone (%s)', async (_, before) => {
    before();
    const st = await openStore();
    await st.saveScenario({ id: 'own-1' });
    await st.saveSession({ id: 'a', stage: 'analyse', updatedAt: 1, scenarioId: 'own-1' } as never, { requireScenario: 'own-1' });
    expect(await st.getSession('a')).toBeDefined();
    await st.deleteScenario('own-1');
    await expect(st.saveSession({ id: 'a', stage: 'reflect', updatedAt: 2, scenarioId: 'own-1' } as never, { requireScenario: 'own-1' })).rejects.toBeInstanceOf(ScenarioGone);
    expect(await st.getSession('a')).toBeUndefined();
    const ev = { habit: 'why-now', state: 'met', evidence: [{ sessionId: 'a', scenarioId: 'own-1', quote: 'My words.' }] };
    await expect(st.saveHabits([ev], { requireScenario: 'own-1' })).rejects.toBeInstanceOf(ScenarioGone);
    expect(await st.getHabits()).toEqual([]);
    // Without the requirement (a bundled scenario is never in the store), saves are as before.
    await st.saveSession({ id: 'b', stage: 'frame', updatedAt: 3 });
    expect(await st.getSession('b')).toBeDefined();
  });

  test('a delete through one handle is seen by a save through another', async () => {
    const other = await openStore();
    await s.saveScenario({ id: 'own-1' });
    await other.deleteScenario('own-1');
    await expect(s.saveSession({ id: 'a', stage: 'analyse', updatedAt: 1 }, { requireScenario: 'own-1' })).rejects.toBeInstanceOf(ScenarioGone);
    expect(await other.getSession('a')).toBeUndefined();
  });
});

test('an open blocked by an older connection in another tab says so, and completes once that tab closes (M10)', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  // Another tab still on version 1, with no handler for a newer version.
  const old = await openDB('ttt', 1, { upgrade: (d) => void d.createObjectStore('settings') });
  const onBlocked = vi.fn();
  const opening = openStore(onBlocked);
  await vi.waitFor(() => expect(onBlocked).toHaveBeenCalledTimes(1));
  old.close();
  const store = await opening;
  expect(store.persistent).toBe(true);
  await store.saveSettings({ theme: 'lamplight' });
  expect((await store.getSettings()).theme).toBe('lamplight');
});

test('this tab closes its connection when another tab opens a newer version, so that open is not blocked (M10)', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  await openStore();
  const blocked = vi.fn();
  // Newer than this build's (3, since the kept cards' store): the open would wait on this tab's connection if it stayed.
  const newer = await openDB('ttt', 4, { blocked });
  expect(blocked).not.toHaveBeenCalled();
  expect(newer.version).toBe(4);
  newer.close();
});

test('a scenario stored without the field loads, and so does an exported file from before', async () => {
  const written = writtenScenario();
  expect('points_planned' in written).toBe(false);
  expect(ScenarioSchema.safeParse(written).success).toBe(true);
  const old = ours({ scenarios: [written] });
  await s.importAll(JSON.parse(JSON.stringify(old)));
  const got = await s.getScenario<Scenario>(written.id);
  expect(got).toEqual(written);
  expect(ScenarioSchema.safeParse(got).success).toBe(true);
  expect(got && 'points_planned' in got).toBe(false);
});

test('export and import keep it', async () => {
  const lost = { ...writtenScenario(), points_planned: writtenScenario().points.length + 1 };
  await s.saveScenario(lost);
  const file = JSON.parse(JSON.stringify(await s.exportAll()));
  expect(file.scenarios[0].points_planned).toBe(lost.points_planned);
  await s.eraseAll();
  await s.importAll(file);
  const got = await s.getScenario<Scenario>(lost.id);
  expect(got?.points_planned).toBe(lost.points_planned);
  expect(ScenarioSchema.safeParse(got).success).toBe(true);
  expect(ScenarioSchema.parse(got).points_planned).toBe(lost.points_planned);
});

test('export and import keep the two fields', async () => {
  // A written scenario's industry and deal type (what a look-alike of it keeps): through the store, an export and an import.
  const recorded: Scenario = { ...writtenScenario(), industry: 'IoT platform', deal_type: 'data processing agreement' };
  expect(ScenarioSchema.parse(recorded)).toMatchObject({ industry: 'IoT platform', deal_type: 'data processing agreement' });
  await s.saveScenario(recorded);
  const file = JSON.parse(JSON.stringify(await s.exportAll()));
  expect([file.scenarios[0].industry, file.scenarios[0].deal_type]).toEqual(['IoT platform', 'data processing agreement']);
  await s.eraseAll();
  await s.importAll(file);
  const got = ScenarioSchema.parse(await s.getScenario<Scenario>(recorded.id));
  expect([got.industry, got.deal_type]).toEqual(['IoT platform', 'data processing agreement']);
});

test('a scenario stored without them loads', async () => {
  // Stored, or exported, before a written scenario recorded them: it parses, and has neither.
  const older = writtenScenario();
  expect('industry' in older || 'deal_type' in older).toBe(false);
  await s.importAll(JSON.parse(JSON.stringify(ours({ scenarios: [older] }))));
  const got = await s.getScenario<Scenario>(older.id);
  expect(got).toEqual(older);
  const parsed = ScenarioSchema.safeParse(got);
  expect(parsed.success).toBe(true);
  expect(parsed.success && [parsed.data.industry, parsed.data.deal_type]).toEqual([undefined, undefined]);
});

test("export and import keep the company's name and the other side's", async () => {
  // A written scenario's cast (what a look-alike of it keeps): through the store, an export and an import.
  const recorded: Scenario = { ...writtenScenario(), industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain' };
  expect(ScenarioSchema.parse(recorded)).toMatchObject({ company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain' });
  await s.saveScenario(recorded);
  const file = JSON.parse(JSON.stringify(await s.exportAll()));
  expect([file.scenarios[0].company, file.scenarios[0].other_side]).toEqual(['Larkspur Routing', 'Tidewell Cold Chain']);
  await s.eraseAll();
  await s.importAll(file);
  const got = ScenarioSchema.parse(await s.getScenario<Scenario>(recorded.id));
  expect([got.company, got.other_side]).toEqual(['Larkspur Routing', 'Tidewell Cold Chain']);
});

test("a scenario stored without the company's name and the other side's loads", async () => {
  // Stored, or exported, before a written scenario recorded them (it may record the industry and deal type): it parses, and has neither name.
  const older: Scenario = { ...writtenScenario(), industry: 'IoT platform', deal_type: 'data processing agreement' };
  expect('company' in older || 'other_side' in older).toBe(false);
  await s.importAll(JSON.parse(JSON.stringify(ours({ scenarios: [older] }))));
  const got = await s.getScenario<Scenario>(older.id);
  expect(got).toEqual(older);
  const parsed = ScenarioSchema.safeParse(got);
  expect(parsed.success).toBe(true);
  expect(parsed.success && [parsed.data.company, parsed.data.other_side]).toEqual([undefined, undefined]);
});

test('a scenario whose planned count is below its points still loads', async () => {
  const odd: Scenario = { ...writtenScenario(), points_planned: 1 };
  expect(odd.points.length).toBeGreaterThan(1);
  expect(ScenarioSchema.safeParse(odd).success).toBe(true);
  expect(ScenarioSchema.safeParse({ ...odd, points_planned: 0 }).success).toBe(true);
  await s.saveScenario(odd);
  await s.importAll(JSON.parse(JSON.stringify(await s.exportAll())));
  expect(ScenarioSchema.safeParse(await s.getScenario<Scenario>(odd.id)).success).toBe(true);
});

// ---- Draft triage (Task 4): the `triages` store, database version 4. ----
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';

const idbOnly = () => {};
const memoryOnly = () => vi.stubGlobal('indexedDB', undefined);

/** A triage whose first issue went into depth on scenario `scenarioId` in session `sessionId`. */
const withDepth = (id: string, scenarioId: string, sessionId: string, updatedAt = 5_000): Triage => ({
  ...TRIAGE,
  id,
  updatedAt,
  issues: [{ ...TRIAGE.issues[0], depth: { scenarioId, sessionId } }, TRIAGE.issues[1]],
});
const triageEvidence = (sessionId: string, scenarioId: string, quote: string) => ({ sessionId, scenarioId, at: 1, outcome: 'unaided', help: [], quote });

/** The checks the memory backend runs too: each takes a fresh store. */
const TRIAGE_CHECKS: Record<string, (st: Store) => Promise<void>> = {
  async 'saved triages read back, newest first'(st) {
    expect(await st.allTriages()).toEqual([]);
    await st.saveTriage({ ...TRIAGE, id: 'old', updatedAt: 1 });
    await st.saveTriage({ ...TRIAGE, id: 'new', updatedAt: 9 });
    await st.saveTriage({ ...TRIAGE, id: 'mid', updatedAt: 5 });
    expect((await st.allTriages<Triage>()).map((t) => t.id)).toEqual(['new', 'mid', 'old']);
    expect(await st.getTriage<Triage>('mid')).toEqual({ ...TRIAGE, id: 'mid', updatedAt: 5 });
    expect(await st.getTriage('nope')).toBeUndefined();
  },
  async 'erase everything removes triages'(st) {
    await st.saveTriage(TRIAGE);
    await st.eraseAll();
    expect(await st.allTriages()).toEqual([]);
    expect(await st.getTriage(TRIAGE.id)).toBeUndefined();
  }, // fails if replaceAll leaves `triages` out
  async 'export carries triages and an export with none still imports'(st) {
    await st.saveTriage(TRIAGE);
    const f = await st.exportAll();
    expect(f.triages).toHaveLength(1);
    // Whole records, hidden reading included: the learner's backup of their own device.
    expect(f.triages![0]).toEqual(TRIAGE);
    await st.eraseAll();
    await st.importAll(JSON.parse(JSON.stringify(f)));
    expect(await st.getTriage(TRIAGE.id)).toEqual(TRIAGE);
    const { triages: _, ...old } = f;
    await st.importAll(old);
    expect(await st.allTriages()).toEqual([]);
    // With none, the export is the file this app has always written.
    expect('triages' in (await st.exportAll())).toBe(false);
    // A triage without an id is not one: the file is refused and nothing changes.
    await st.saveTriage(TRIAGE);
    await expect(st.importAll({ ...f, triages: [{ title: 'no id' }] })).rejects.toThrow();
    expect(await st.getTriage(TRIAGE.id)).toEqual(TRIAGE);
  }, // fails if ExportSchema's triages has no default of [], or exportAll or importAll leaves them out
  async 'deleteTriage removes the triage, its depth scenarios and sessions, and blanks their quotes'(st) {
    await st.saveScenario({ id: 'depth-1', source: 'own' } as { id: string });
    await st.saveSession({ id: 'ds-1', stage: 'done', updatedAt: 1, scenarioId: 'depth-1' } as never);
    await st.saveSession({ id: 'ds-2', stage: 'analyse', updatedAt: 2, scenarioId: 'depth-1' } as never);
    expect(await st.saveCardCopy('ds-1', [])).toBe(true);
    await st.saveTriage(withDepth('tri-x', 'depth-1', 'ds-1'));
    await st.saveHabits([
      {
        habit: 'why-now',
        state: 'practised',
        evidence: [
          triageEvidence('ds-1', 'depth-1', 'From the depth session.'),
          triageEvidence('ds-2', 'elsewhere', 'Its session is gone.'),
          triageEvidence('none', 'triage:tri-x', 'From the sort itself.'),
          triageEvidence('none', 'triage:tri-other', 'Another triage.'),
        ],
      },
    ] as never);
    await st.deleteTriage('tri-x');
    expect(await st.getTriage('tri-x')).toBeUndefined();
    expect(await st.getScenario('depth-1')).toBeUndefined();
    expect(await st.getSession('ds-1')).toBeUndefined();
    expect(await st.getSession('ds-2')).toBeUndefined();
    expect(await st.getCardCopy('ds-1')).toBeUndefined();
    const why = (await st.getHabits<{ habit: string; state: string; evidence: { quote: string }[] }>())[0];
    expect(why.state).toBe('practised');
    expect(why.evidence.map((e) => e.quote)).toEqual(['', '', '', 'Another triage.']);
    expect(await st.allTriages()).toEqual([]);
    const all = JSON.stringify(await st.exportAll());
    for (const gone of ['From the depth session.', 'Its session is gone.', 'From the sort itself.', TRIAGE.issues[0].reason]) expect(all).not.toContain(gone);
  }, // fails if deleteTriage leaves a depth scenario, its sessions, their copies, or a quote behind
  async 'deleteTriage leaves an own scenario not linked from it untouched'(st) {
    await st.saveScenario({ id: 'own-1', source: 'own' } as { id: string });
    await st.saveSession({ id: 'own-s', stage: 'done', updatedAt: 1, scenarioId: 'own-1' } as never);
    expect(await st.saveCardCopy('own-s', [])).toBe(true);
    await st.saveScenario({ id: 'depth-2', source: 'own' } as { id: string });
    await st.saveTriage(withDepth('tri-y', 'depth-2', 'ds-9'));
    await st.saveTriage({ ...withDepth('tri-z', 'own-1', 'own-s'), id: 'tri-z' });
    await st.saveHabits([{ habit: 'why-now', state: 'met', evidence: [triageEvidence('own-s', 'own-1', 'Mine.')] }] as never);
    await st.deleteTriage('tri-y');
    expect(await st.getScenario('depth-2')).toBeUndefined();
    expect(await st.getScenario('own-1')).toBeDefined();
    expect(await st.getSession('own-s')).toBeDefined();
    expect(await st.getCardCopy('own-s')).toEqual([]);
    expect(await st.getTriage('tri-z')).toBeDefined();
    expect((await st.getHabits<{ evidence: { quote: string }[] }>())[0].evidence[0].quote).toBe('Mine.');
  }, // fails if deleteTriage removes by anything wider than the triage's own depth links
};

describe('triages (database version 4)', () => {
  test('a v3 database opens as v4 with a triages store and its scenarios intact', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const old = await openDB('ttt', 3, {
      upgrade(d) {
        d.createObjectStore('settings');
        d.createObjectStore('sessions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
        d.createObjectStore('habits', { keyPath: 'habit' });
        d.createObjectStore('scenarios', { keyPath: 'id' });
        d.createObjectStore('cardCopies', { keyPath: 'sessionId' });
      },
    });
    await old.put('scenarios', { id: 'sc3', source: 'own' });
    await old.put('sessions', { id: 's3', stage: 'done', updatedAt: 1, scenarioId: 'sc3' });
    old.close();
    const store = await openStore();
    expect(await store.getScenario('sc3')).toEqual({ id: 'sc3', source: 'own' });
    expect(await store.getSession('s3')).toMatchObject({ id: 's3' });
    await store.saveTriage(TRIAGE);
    expect(await store.getTriage(TRIAGE.id)).toEqual(TRIAGE);
    const raw = await openDB('ttt');
    expect(raw.version).toBe(4);
    const tx = raw.transaction('triages');
    expect(tx.store.keyPath).toBe('id');
    expect([...tx.store.indexNames]).toEqual(['updatedAt']);
    await tx.done;
    raw.close();
  }); // fails if the upgrade does not create `triages` from version 3, or drops a store it already had

  for (const [name, check] of Object.entries(TRIAGE_CHECKS)) {
    test(`${name} (IndexedDB)`, async () => {
      idbOnly();
      await check(await openStore());
    });
  }

  test('the memory backend does the same as IndexedDB for every triage method', async () => {
    memoryOnly();
    for (const [name, check] of Object.entries(TRIAGE_CHECKS)) {
      const st = await openStore();
      expect(st.persistent, name).toBe(false);
      await check(st);
    }
  });

  test('a deleteTriage that fails changes nothing', async () => {
    await s.saveScenario({ id: 'depth-1', source: 'own' } as { id: string });
    await s.saveSession({ id: 'ds-1', stage: 'done', updatedAt: 1, scenarioId: 'depth-1' } as never);
    await s.saveTriage(withDepth('tri-x', 'depth-1', 'ds-1'));
    await s.saveHabits([{ habit: 'why-now', state: 'met', evidence: [triageEvidence('ds-1', 'depth-1', 'Kept on failure.')] }] as never);
    const put = IDBObjectStore.prototype.put;
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore['put']>) {
      if (this.name === 'habits') throw new Error('disk full');
      return put.apply(this, args);
    });
    await expect(s.deleteTriage('tri-x')).rejects.toThrow('disk full');
    spy.mockRestore();
    expect(await s.getTriage('tri-x')).toBeDefined();
    expect(await s.getScenario('depth-1')).toBeDefined();
    expect(await s.getSession('ds-1')).toBeDefined();
    expect((await s.getHabits<{ evidence: { quote: string }[] }>())[0].evidence[0].quote).toBe('Kept on failure.');
  }); // fails if deleteTriage's stores are not all in one transaction

  test('this tab closes its connection when another tab opens a newer version than 4, so that open is not blocked (M10)', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    await openStore();
    const blocked = vi.fn();
    const newer = await openDB('ttt', 5, { blocked });
    expect(blocked).not.toHaveBeenCalled();
    expect(newer.version).toBe(5);
    newer.close();
  }); // the M10 test above opens version 4, which is now this build's own: this keeps its property one version on
});
