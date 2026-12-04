import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { CardLoadError, catalogOf } from '@/content/catalog';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { openStore, type Store } from '@/store/db';
import { rawTestContent, testContent } from '@/test-content';
import { freeScenarioId, scenarioLabel, scenarioTitle, sessionContent } from './sessionContent';

const content = testContent();
const seed = content.scenario('friday-signature');

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => vi.unstubAllGlobals());

/** An own scenario that parses: one notice per point, no press, no suggestions or facts, its own block. */
function ownScenario(id = 'own-1'): Scenario {
  const w = writtenScenario(id);
  return {
    ...w,
    source: 'own',
    generator_model: undefined,
    suggestions: [],
    facts: [],
    points: w.points.map((p) => ({ ...p, notices: [p.notices[0]] })),
    own: {
      text: 'A customer wants our breach cap removed by Friday.',
      restated: 'A customer wants the breach cap removed before a Friday signature.',
      stated: ['The customer wants the cap removed.'],
      counsel: [{ word: 'who', question: 'Who carries the cost after signing?', why: 'It shows who lives with the term.' }],
      hypothetical: 'Suppose the account held patient records.',
    },
  };
}

test('a bundled scenario runs on its own checked cards', async () => {
  const r = await sessionContent(catalogOf(content), store, seed.id);
  expect(r.kind).toBe('ready');
  if (r.kind !== 'ready') return;
  expect(r.scenario).toEqual(seed);
  expect(r.content.scenario(seed.id)).toEqual(seed);
  expect(r.content.check(seed)).toEqual([]);
});

test('a bundled scenario whose cards cannot be fetched is cards_failed, not missing', async () => {
  const { catalog } = catalogFromRaw(rawTestContent(), async () => {
    throw new Error('offline');
  });
  const r = await sessionContent(catalog, store, seed.id);
  expect(r.kind).toBe('cards_failed');
});

test('a stored generated scenario runs on its cards, and its content answers its id', async () => {
  const g = writtenScenario();
  await store.saveScenario(g);
  const { catalog, fetched } = catalogFromRaw(rawTestContent());
  const r = await sessionContent(catalog, store, g.id);
  expect(r.kind).toBe('ready');
  if (r.kind !== 'ready') return;
  expect(r.scenario).toEqual(g);
  expect(r.content.scenario(g.id)).toEqual(g);
  expect(r.content.check(g)).toEqual([]);
  // Only the scenario's own cards were fetched (the sample's card is held from the start), and all of them are held.
  const own = new Set([...g.points.map((p) => p.habit), ...g.topics].map((id) => `${id}.json`));
  expect(fetched.length).toBeGreaterThan(0);
  for (const f of fetched) expect(own.has(f)).toBe(true);
  for (const id of [...g.points.map((p) => p.habit), ...g.topics]) expect(r.content.card(id).id).toBe(id);
});

test('a stored own scenario is accepted too', async () => {
  const o = ownScenario();
  await store.saveScenario(o);
  const r = await sessionContent(catalogOf(content), store, o.id);
  expect(r.kind).toBe('ready');
});

test('a stored scenario that is absent is missing', async () => {
  expect((await sessionContent(catalogOf(content), store, 'nowhere')).kind).toBe('missing');
});

test('a stored scenario that does not parse is missing', async () => {
  await store.saveScenario({ id: 'broken', title: 'Half a scenario' } as { id: string });
  expect((await sessionContent(catalogOf(content), store, 'broken')).kind).toBe('missing');
});

test('a stored scenario of any other source is missing', async () => {
  const seedish = { ...writtenScenario('stored-seed'), source: 'seed' as const, generator_model: undefined };
  await store.saveScenario(seedish);
  expect((await sessionContent(catalogOf(content), store, 'stored-seed')).kind).toBe('missing');
});

test('a stored scenario that fails content.check is missing: a target its card lacks', async () => {
  const g = writtenScenario('g-bad-target');
  g.points[0] = { ...g.points[0], target: 'no-such-criterion' };
  await store.saveScenario(g);
  expect((await sessionContent(catalogOf(content), store, g.id)).kind).toBe('missing');
});

test('a stored scenario that fails only the check that needs the cards (a label in its own question) is missing', async () => {
  const g = writtenScenario('g-label-in-question');
  g.points[0] = { ...g.points[0], question: `${g.points[0].question} ${g.points[0].notices[0].label}` };
  await store.saveScenario(g);
  // The index alone cannot see this: only the loaded cards' check can.
  const { catalog } = catalogFromRaw(rawTestContent());
  expect(catalog.check(g)).toEqual([]);
  expect((await sessionContent(catalog, store, g.id)).kind).toBe('missing');
});

test("a stored scenario whose cards cannot be fetched is cards_failed, and the error is the catalog's", async () => {
  const g = writtenScenario();
  await store.saveScenario(g);
  const { catalog } = catalogFromRaw(rawTestContent(), async () => {
    throw new Error('offline');
  });
  const r = await sessionContent(catalog, store, g.id);
  expect(r.kind).toBe('cards_failed');
  if (r.kind === 'cards_failed') expect(r.error).toBeInstanceOf(CardLoadError);
});

test('a store that cannot be read is unreadable, not missing', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(store, 'getScenario').mockRejectedValue(new Error('locked'));
  const catalog = catalogOf(content);
  expect((await sessionContent(catalog, store, 'g-test-1')).kind).toBe('unreadable');
  // Home's lookup passes over it without throwing.
  expect(await scenarioTitle(catalog, store, 'g-test-1')).toBeNull();
  // The same store, read again and holding the scenario, gives it: nothing about the first failure was kept.
  vi.restoreAllMocks();
  const g = writtenScenario('g-test-1');
  await store.saveScenario(g);
  expect((await sessionContent(catalogOf(content), store, g.id)).kind).toBe('ready');
  warn.mockRestore();
});

describe('what only the code sets, read back from the store', () => {
  const pressOf = seed.points.find((p) => p.press)!.press!;
  const sampleOf = content.sampleScenario().sample!;
  // Each a record this app's own writing never makes: a model's scenario or the learner's own marked reviewed,
  // carrying a sample, or (a model's) carrying a press. An imported file could carry any of them.
  const ROWS: [string, () => Record<string, unknown>][] = [
    ['a generated scenario marked reviewed', () => ({ ...writtenScenario('g-row'), reviewed: true })],
    ['a generated scenario carrying a sample', () => ({ ...writtenScenario('g-row'), sample: { ...sampleOf, point: 0 } })],
    [
      'a generated scenario with a press on a point',
      () => {
        const w = writtenScenario('g-row');
        return { ...w, points: w.points.map((p, i) => (i === 2 ? { ...p, press: pressOf } : p)) };
      },
    ],
    ['an own scenario marked reviewed', () => ({ ...ownScenario('g-row'), reviewed: true })],
    ['an own scenario carrying a sample', () => ({ ...ownScenario('g-row'), sample: { ...sampleOf, point: 0 } })],
  ];

  test.each(ROWS)('%s is missing, and Home has no title for it', async (_what, make) => {
    const record = make();
    await store.saveScenario(record as { id: string });
    const { catalog, fetched } = catalogFromRaw(rawTestContent());
    expect((await sessionContent(catalog, store, 'g-row')).kind).toBe('missing');
    expect(await scenarioTitle(catalog, store, 'g-row')).toBeNull();
    // Refused before any card was asked for.
    expect(fetched).toEqual([]);
  });

  test('each generated row parses, so the refusal is the stored-scenario check and not the schema', () => {
    for (const [what, make] of ROWS.slice(0, 3)) expect(ScenarioSchema.safeParse(make()).success, what).toBe(true);
    // The same record without what only the code sets runs.
    expect(ScenarioSchema.safeParse(writtenScenario('g-row')).success).toBe(true);
  });
});

describe('a stored scenario with the id of a bundled one', () => {
  test('the bundled scenario is used, whatever the store holds under that id', async () => {
    const lookalike = { ...writtenScenario(seed.id), title: 'A stored copy under the seed’s id' };
    await store.saveScenario(lookalike);
    const r = await sessionContent(catalogOf(content), store, seed.id);
    expect(r.kind).toBe('ready');
    if (r.kind !== 'ready') return;
    expect(r.scenario).toEqual(seed);
    expect(r.scenario.title).not.toBe(lookalike.title);
    expect(await scenarioTitle(catalogOf(content), store, seed.id)).toBe(seed.title);
  });

  test('freeScenarioId is false for a bundled scenario’s id and true for any other', () => {
    const catalog = catalogOf(content);
    for (const id of [seed.id, content.sampleScenario().id]) expect(freeScenarioId(catalog, id), id).toBe(false);
    for (const id of ['g-test-1', 'own-1', `${seed.id}-2`]) expect(freeScenarioId(catalog, id), id).toBe(true);
  });
});

describe("Home's title", () => {
  test('a bundled scenario takes its title from the catalog; a stored one from the store, with no card fetched', async () => {
    const g = { ...writtenScenario(), title: 'A written title' };
    await store.saveScenario(g);
    const { catalog, fetched } = catalogFromRaw(rawTestContent());
    expect(await scenarioTitle(catalog, store, seed.id)).toBe(seed.title);
    expect(await scenarioTitle(catalog, store, g.id)).toBe('A written title');
    expect(fetched).toEqual([]);
  });

  test('a stored scenario that is absent, does not parse, has another source or fails the index checks has no title', async () => {
    const bad = writtenScenario('g-bad-target');
    bad.points[0] = { ...bad.points[0], target: 'no-such-criterion' };
    await store.saveScenario(bad);
    await store.saveScenario({ id: 'broken' });
    await store.saveScenario({ ...writtenScenario('stored-seed'), source: 'seed' } as { id: string });
    const { catalog } = catalogFromRaw(rawTestContent());
    for (const id of ['nowhere', 'broken', 'stored-seed', 'g-bad-target']) expect(await scenarioTitle(catalog, store, id)).toBeNull();
  });
});

describe("the map panel's evidence label", () => {
  test('a stored scenario that fails the checks keeps its title there, though Home gives it none', async () => {
    const bad = { ...writtenScenario('g-bad-target'), title: 'A title whose cards moved on' };
    bad.points[0] = { ...bad.points[0], target: 'no-such-criterion' };
    await store.saveScenario(bad);
    await store.saveScenario(ownScenario('own-1'));
    const { catalog, fetched } = catalogFromRaw(rawTestContent());
    expect(catalog.check(bad).length).toBeGreaterThan(0);
    expect(await scenarioTitle(catalog, store, bad.id)).toBeNull();
    expect(await scenarioLabel(catalog, store, bad.id)).toEqual({ title: 'A title whose cards moved on', own: false });
    expect(await scenarioLabel(catalog, store, 'own-1')).toEqual({ title: ownScenario('own-1').title, own: true });
    expect(await scenarioLabel(catalog, store, seed.id)).toEqual({ title: seed.title, own: false });
    expect(fetched).toEqual([]);
  });

  test('no record is null (M24); a record that does not parse, or a read that rejects, is unreadable (M85)', async () => {
    const { catalog } = catalogFromRaw(rawTestContent());
    expect(await scenarioLabel(catalog, store, 'nowhere')).toBeNull();
    // Records that are there but are not a scenario this app keeps: no parse, another source, or what only the code sets.
    await store.saveScenario({ id: 'broken', title: 'Not a scenario' } as { id: string });
    await store.saveScenario({ ...writtenScenario('stored-seed'), source: 'seed' } as { id: string });
    await store.saveScenario({ ...writtenScenario('g-reviewed'), reviewed: true } as { id: string });
    for (const id of ['broken', 'stored-seed', 'g-reviewed']) expect(await scenarioLabel(catalog, store, id), id).toBe('unreadable');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(store, 'getScenario').mockRejectedValue(new Error('the store could not be read'));
    expect(await scenarioLabel(catalog, store, 'g-test-1')).toBe('unreadable');
    vi.restoreAllMocks();
    warn.mockRestore();
  });
});
