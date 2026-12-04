import { describe, expect, test, vi } from 'vitest';
import { bundledCatalog } from '@/content/bundled';
import { buildCatalog, CardLoadError, catalogOf } from '@/content/catalog';
import type { Catalog } from '@/content/catalog';
import { compactOf, sampleCardIds } from '@/content/compact';
import type { CompactCard } from '@/content/compact';
import { catalogFromRaw, fileOf } from '@/content/fixtures/raw-catalog';
import { ContentError, loadContent } from '@/content/load';
import type { Content } from '@/content/load';
import { CardSchema } from '@/content/schema';
import type { Card } from '@/content/schema';
import { wholeSetRaw } from '@/content/whole-set';
import { habitCard, seeded, stubCards, stubRaw, topicCard } from '@/engine/fixtures/stub-cards';
import { pickLookAlike, pickNext, shortlist } from '@/engine/picker';
import type { PickInput } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';
import { rawTestContent, testContent, testDepth } from '@/test-content';
import { proseProblems, unpackDepth } from '@/content/depth';
import { depthBodies, packedDepth } from 'virtual:ttt-card-index';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const ids = (list: { id: string }[]) => list.map((x) => x.id);
const stubSet = () => stubRaw(stubCards(300, 7), { habits: ['stub-005', 'stub-002'], closes_with: 'stub-010', other_side: 'stub-011' });

/** What selection reads of a loaded Content, in the shapes a Catalog gives. */
function selectionOf(content: Content) {
  return {
    order: content.order(),
    teachable: content.teachable().map((c) => ({ id: c.id, name: c.name, layer: c.layer, tier: c.tier, criteria: c.criteria.map((x) => ({ id: x.id })) })),
    topics: content.topics().map((t) => ({ id: t.id, name: t.name, what_it_is: t.what_it_is, what_to_ask: t.what_to_ask, links: { works_with: t.links.works_with } })),
  };
}

function expectSameIndex(catalog: Pick<Catalog, 'index'>, content: Pick<Content, 'index'>) {
  const a = catalog.index();
  const b = content.index();
  expect(a.entries.length).toBeGreaterThan(0);
  expect(a.entries).toEqual(b.entries);
  const words = new Set(b.entries.flatMap((e) => [...e.words, ...e.notWords]));
  for (const w of words) expect(a.weight(w)).toBe(b.weight(w));
  for (let i = 0; i + 1 < b.entries.length; i += 7) {
    for (let j = i + 1; j < b.entries.length; j += 11) expect(a.sharedMoves(a.entries[i], a.entries[j])).toBe(b.sharedMoves(b.entries[i], b.entries[j]));
  }
}

describe('a catalog and the loaded content', () => {
  test('a catalog and a content loaded from the same full set give the same index, order, teachable ids and topics', () => {
    for (const raw of [rawTestContent(), stubSet()]) {
      const content = loadContent(raw);
      const { catalog } = catalogFromRaw(raw);
      const want = selectionOf(content);
      expect(catalog.order()).toEqual(want.order);
      expect(ids(catalog.teachable())).toEqual(ids(content.teachable()));
      expect(catalog.teachable()).toEqual(want.teachable);
      expect(catalog.topics()).toEqual(want.topics);
      expectSameIndex(catalog, content);
    }
    // The lead's order moved two cards to the front and named both closing habits.
    const { catalog } = catalogFromRaw(stubSet());
    expect(catalog.order().habits.slice(0, 2)).toEqual(['stub-005', 'stub-002']);
    expect(catalog.order().closesWith).toBe('stub-010');
    expect(catalog.topics().length).toBe(30);
  });

  test('the picker gives the same plan from a catalog as from the loaded content', () => {
    const ev = (scenarioId: string, sessionId: string, at: number) => ({ sessionId, scenarioId, at, outcome: 'unaided' as const, help: [], quote: '' });
    for (const raw of [rawTestContent(), stubSet()]) {
      const content = loadContent(raw);
      const { catalog } = catalogFromRaw(raw);
      const teach = ids(content.teachable());
      const histories: HabitRecord[][] = [
        [],
        [{ habit: teach[0], state: 'practised', evidence: [ev('uptime-promise', 's1', 1)] }],
        [{ habit: teach[1], state: 'met', evidence: [ev('x', 's2', 2)] }, { habit: teach[2], state: 'repeated', evidence: [ev('a', 's3', 3), ev('b', 's4', 4)] }],
      ];
      let compared = 0;
      for (const level of ['guided', 'supported', 'independent'] as const) {
        for (const habits of histories) {
          for (const seed of [1, 2, 3]) {
            const input = (c: PickInput['content']): PickInput => ({ content: c, level, habits, finished: [], rng: seeded(seed) });
            for (const seedsFirst of [true, false]) {
              const plan = pickNext(input(content), seedsFirst);
              expect(plan).not.toBeNull();
              expect(pickNext(input(catalog), seedsFirst)).toEqual(plan);
              compared++;
            }
            expect(pickLookAlike(input(catalog))).toEqual(pickLookAlike(input(content)));
          }
        }
      }
      expect(compared).toBe(54);
      const text = content.teachable().at(-1)!.one_line;
      expect(shortlist(catalog, text, 5)).toEqual(shortlist(content, text, 5));
    }
  });

  test('catalogOf gives a loaded content’s selection, and its loads are the content itself', async () => {
    const content = testContent();
    const catalog = catalogOf(content);
    expect(catalog.teachable()).toEqual(content.teachable());
    expect(catalog.name('why-now')).toBe(content.habit('why-now').name);
    expect(catalog.name('nope')).toBeNull();
    expect(catalog.provenance('liability-caps')).toEqual(content.card('liability-caps').provenance);
    expect(await catalog.forScenario(content.scenario('friday-signature'))).toBe(content);
    const err = await catalog.load(['why-now', 'nope']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CardLoadError);
    expect((err as CardLoadError).ids).toEqual(['nope']);
  });

  test('a habit card’s one line and first "when to use" come from the compact entry, with nothing fetched, and catalogOf answers the same', () => {
    const content = testContent();
    const { catalog, fetched } = catalogFromRaw(rawTestContent());
    const load = vi.spyOn(catalog, 'load');
    for (const card of content.teachable()) {
      const want = { one_line: card.one_line, when_to_use: card.when_to_use[0] };
      expect(catalog.summary(card.id)).toEqual(want);
      expect(catalogOf(content).summary(card.id)).toEqual(want);
    }
    expect(catalog.summary('liability-caps')).toBeNull();
    expect(catalogOf(content).summary('liability-caps')).toBeNull();
    expect(catalog.summary('nope')).toBeNull();
    expect(fetched).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });
});

describe('loading card bodies', () => {
  test('load fetches only the cards asked for, once each', async () => {
    const raw = rawTestContent();
    const { catalog, fetched } = catalogFromRaw(raw);
    const [a, b] = await Promise.all([catalog.load(['why-now', 'offer-a-yes-if']), catalog.load(['offer-a-yes-if', 'liability-caps'])]);
    expect([...fetched].sort()).toEqual(['liability-caps.json', 'offer-a-yes-if.json', 'why-now.json']);
    const body = (id: string) => CardSchema.parse(raw.cards.find((c) => (c as { id: string }).id === id));
    expect(a.habit('why-now')).toEqual(body('why-now'));
    expect(b.card('liability-caps')).toEqual(body('liability-caps'));
    // Only the cards asked for: a load holds no card it was not asked for.
    expect(() => a.card('liability-caps')).toThrow();
    expect(() => b.card('why-now')).toThrow();
    // Kept for the life of the page; the sample's card was held from the start.
    await catalog.load(['why-now', 'liability-caps', 'who-else-is-affected']);
    expect(fetched).toHaveLength(3);
    // Every bundled scenario is held, unchecked, beside the cards.
    expect(a.scenario('friday-signature').id).toBe('friday-signature');
  });

  test('a body whose id is not the index’s, a body that fails the schema, and a fetch that rejects each reject with CardLoadError naming the id, and nothing of that load is kept', async () => {
    const raw = rawTestContent();
    const faults: Record<string, (body: Record<string, unknown>) => unknown> = {
      'wrong id': (body) => ({ ...body, id: 'offer-a-yes-if' }),
      'fails the schema': (body) => ({ ...body, name: '' }),
      'fetch rejects': () => {
        throw new Error('offline');
      },
    };
    for (const [what, fault] of Object.entries(faults)) {
      let broken = true;
      const { catalog, fetched } = catalogFromRaw(raw, async (file, plain) => {
        const body = (await plain(file)) as Record<string, unknown>;
        return broken && file === fileOf('why-now') ? fault(body) : body;
      });
      const err = await catalog.load(['offer-a-yes-if', 'why-now']).catch((e: unknown) => e);
      expect(err, what).toBeInstanceOf(CardLoadError);
      expect((err as CardLoadError).ids, what).toEqual(['why-now']);
      // Nothing of the failed body is kept: asked again, the catalog fetches it again and fails again.
      const again = await catalog.load(['why-now']).catch((e: unknown) => e);
      expect(again, what).toBeInstanceOf(CardLoadError);
      expect(fetched.filter((f) => f === fileOf('why-now')), what).toHaveLength(2);
      // Once the body is sound the same catalog loads it; the sound card of the failed load was kept.
      broken = false;
      const c = await catalog.load(['offer-a-yes-if', 'why-now']);
      expect(c.habit('why-now').id, what).toBe('why-now');
      expect(fetched.filter((f) => f === fileOf('why-now')), what).toHaveLength(3);
      expect(fetched.filter((f) => f === fileOf('offer-a-yes-if')), what).toHaveLength(1);
    }
  });

  test('a body that fails its own checks rejects with CardLoadError naming it, and is not kept', async () => {
    let selfLink = true;
    const { catalog, fetched } = catalogFromRaw(rawTestContent(), async (file, plain) => {
      const body = (await plain(file)) as { id: string; links: { works_with: string[] } };
      if (selfLink && body.id === 'why-now') body.links.works_with = [...body.links.works_with, 'why-now'];
      return body;
    });
    const err = await catalog.load(['why-now', 'offer-a-yes-if']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CardLoadError);
    expect((err as CardLoadError).ids).toEqual(['why-now']);
    selfLink = false;
    await expect(catalog.load(['why-now'])).resolves.toBeDefined();
    expect(fetched.filter((f) => f === fileOf('why-now'))).toHaveLength(2);
  });

  test('forScenario gives a content on which the scenario passes its checks; a scenario whose card has lost its criterion rejects', async () => {
    const raw = rawTestContent();
    const { catalog } = catalogFromRaw(raw);
    const s = catalog.scenario('friday-signature');
    const content = await catalog.forScenario(s);
    expect(content.check(s)).toEqual([]);
    for (const p of s.points) expect(content.habit(p.habit).criteria.some((c) => c.id === p.target)).toBe(true);
    expect(content.card('liability-caps').kind).toBe('topic');

    const lost = catalogFromRaw(raw, async (file, plain) => {
      const body = (await plain(file)) as { id: string; criteria: { id: string }[] };
      if (body.id === 'why-now') body.criteria = body.criteria.filter((c) => c.id !== 'what-date-is-for');
      return body;
    });
    // The body alone is sound: it loads. Only the scenario's own check finds the lost criterion.
    await expect(lost.catalog.load(['why-now'])).resolves.toBeDefined();
    const err = await lost.catalog.forScenario(s).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CardLoadError);
    expect((err as CardLoadError).ids).toEqual(['why-now']);
    expect((err as CardLoadError).message).toMatch(/targets what-date-is-for, which why-now does not have/);
  });

  test('a card that cannot be fetched rejects as a fetch failure; a card that arrives and fails its checks rejects as a check failure', async () => {
    const raw = rawTestContent();
    const s = testContent().scenario('friday-signature');
    const failure = async (p: Promise<unknown>, what: string) => {
      const err = await p.then(
        () => null,
        (e: unknown) => e,
      );
      expect(err, what).toBeInstanceOf(CardLoadError);
      return err as CardLoadError;
    };
    const fromScratch = (r: typeof raw, fault: (body: Record<string, unknown>) => unknown) =>
      catalogFromRaw(r, async (file, plain) => {
        const body = (await plain(file)) as Record<string, unknown>;
        return file === fileOf('why-now') ? fault(body) : body;
      }).catalog;
    // Each fault is on why-now's body only; offer-a-yes-if is sound in every case.
    const faults: [string, 'fetch' | 'check', (body: Record<string, unknown>) => unknown][] = [
      [
        'the fetch rejects',
        'fetch',
        () => {
          throw new Error('offline');
        },
      ],
      ['the body fails the schema', 'check', (body) => ({ ...body, name: '' })],
      ['the body is another card', 'check', (body) => ({ ...body, id: 'offer-a-yes-if' })],
      ['the body fails its link checks', 'check', (body) => ({ ...body, links: { ...(body.links as object), works_with: ['why-now'] } })],
    ];
    for (const [what, why, fault] of faults) {
      const catalog = fromScratch(raw, fault);
      const loaded = await failure(catalog.load(['offer-a-yes-if', 'why-now']), what);
      expect(loaded.why, what).toBe(why);
      expect(loaded.ids, what).toEqual(['why-now']);
      const scenario = await failure(fromScratch(raw, fault).forScenario(s), `${what}, forScenario`);
      expect(scenario.why, `${what}, forScenario`).toBe(why);
    }

    // Every card is sound and arrives, and the scenario fails its own check on them: not a fetch failure.
    const lost = catalogFromRaw(raw, async (file, plain) => {
      const body = (await plain(file)) as { id: string; criteria: { id: string }[] };
      if (body.id === 'why-now') body.criteria = body.criteria.filter((c) => c.id !== 'what-date-is-for');
      return body;
    });
    await expect(lost.catalog.load(['why-now'])).resolves.toBeDefined();
    const checked = await failure(lost.catalog.forScenario(s), 'the scenario fails check');
    expect(checked.why).toBe('check');
    expect(checked.ids).toEqual(['why-now']);

    // An id the index does not hold at all: nothing to fetch, and asking again cannot help.
    const { catalog, fetched } = catalogFromRaw(raw);
    const unknown = await failure(catalog.load(['why-now', 'no-such-card']), 'an id not in the index');
    expect(unknown.why).toBe('check');
    expect(unknown.ids).toEqual(['no-such-card']);
    expect(fetched).toEqual([fileOf('why-now')]);
    const unknownOf = await failure(catalogOf(testContent()).load(['why-now', 'no-such-card']), 'catalogOf, an id it does not hold');
    expect(unknownOf.why).toBe('check');
    // A scenario's own check on a loaded content is a check failure from catalogOf too.
    const broken = clone(s);
    broken.points[1].target = 'ghost';
    const viaOf = await failure(catalogOf(testContent()).forScenario(broken), 'catalogOf, the scenario fails check');
    expect(viaOf.why).toBe('check');
  });

  test('when one card cannot be fetched and another fails its checks, the failure is a fetch failure', async () => {
    const raw = rawTestContent();
    const both = (file: string, body: Record<string, unknown>) => {
      if (file === fileOf('why-now')) throw new Error('offline');
      return file === fileOf('offer-a-yes-if') ? { ...body, name: '' } : body;
    };
    const { catalog } = catalogFromRaw(raw, async (file, plain) => both(file, (await plain(file)) as Record<string, unknown>));
    const err = await catalog.load(['offer-a-yes-if', 'why-now', 'liability-caps']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CardLoadError);
    expect((err as CardLoadError).why).toBe('fetch');
    expect([...(err as CardLoadError).ids].sort()).toEqual(['offer-a-yes-if', 'why-now']);
    // An id the index does not hold beside a fetch that rejects: still a fetch failure, a retry is worth offering.
    const unknown = await catalog.load(['why-now', 'no-such-card']).catch((e: unknown) => e);
    expect((unknown as CardLoadError).why).toBe('fetch');
    // And through forScenario.
    const viaScenario = await catalogFromRaw(raw, async (file, plain) => both(file, (await plain(file)) as Record<string, unknown>))
      .catalog.forScenario(testContent().scenario('friday-signature'))
      .catch((e: unknown) => e);
    expect((viaScenario as CardLoadError).why).toBe('fetch');
  });

  test('the sample’s cards are held from the start: sampleContent makes no fetch', async () => {
    const raw = rawTestContent();
    const { catalog, fetched } = catalogFromRaw(raw);
    const s = catalog.sampleScenario();
    const content = catalog.sampleContent();
    expect(content.check(s)).toEqual([]);
    expect(content.habit(s.points[s.sample!.point].habit).criteria.length).toBeGreaterThan(0);
    await catalog.forScenario(s);
    expect(fetched).toEqual([]);
    // A build that does not hold the sample's cards is refused, by name.
    const compact = raw.cards.map((c) => compactOf(CardSchema.parse(c), fileOf((c as { id: string }).id)));
    const without = () => buildCatalog({ compact, scenarios: raw.scenarios, eager: [], fetchCard: async () => ({}) });
    expect(without).toThrow(ContentError);
    expect(without).toThrow(/sample's card who-else-is-affected is not held from the start/);
  });
});

describe('partial content', () => {
  const raw = rawTestContent();
  const card = (id: string) => clone(raw.cards.find((c) => (c as { id: string }).id === id)) as any;
  const partial = (cards: unknown[]) => loadContent({ cards, scenarios: raw.scenarios }, { partial: true });
  const problemsOf = (f: () => unknown): string[] => {
    try {
      f();
    } catch (e) {
      if (e instanceof ContentError) return e.problems;
      throw e;
    }
    return [];
  };

  test('a partial content skips only links to cards it does not hold: a self-link, a wrong-layer general move and a duplicate id are still refused', () => {
    // why-now links to who-else-is-affected and offer-a-yes-if, which it does not hold: skipped, partial only.
    expect(problemsOf(() => partial([card('why-now')]))).toEqual([]);
    expect(problemsOf(() => loadContent({ cards: [card('why-now')], scenarios: raw.scenarios }))).toContain(
      'card why-now: links.comes_after names who-else-is-affected, which is not a loaded card',
    );
    // Bundled scenarios are held without their check; check() still finds what is missing.
    const c = partial([card('why-now')]);
    expect(c.scenario('friday-signature').id).toBe('friday-signature');
    expect(c.check(c.scenario('friday-signature'))).toContain('scenario friday-signature: point 0 names who-else-is-affected, which is not a habit card');

    const self = card('why-now');
    self.links.works_with = [...self.links.works_with, 'why-now'];
    expect(problemsOf(() => partial([self]))).toEqual(['card why-now: links.works_with names the card itself']);

    const move = card('why-now');
    move.links.general_moves = [{ card: 'offer-a-yes-if', adds: 'A plain step.', reviewed: false }];
    expect(problemsOf(() => partial([move, card('offer-a-yes-if')]))).toEqual([
      'card why-now: links.general_moves names offer-a-yes-if, which is not a universal-layer habit card',
    ]);
    const universal = card('offer-a-yes-if');
    universal.layer = 'universal';
    universal.links.general_moves = [{ card: 'ghost', adds: 'A plain step.', reviewed: false }];
    expect(problemsOf(() => partial([universal]))).toEqual([
      'card offer-a-yes-if: links.general_moves is on a universal-layer card; only an expert-layer card links to a general move',
    ]);

    const topicLink = card('why-now');
    topicLink.links.works_with = ['liability-caps'];
    expect(problemsOf(() => partial([topicLink, card('liability-caps')]))).toEqual([
      'card why-now: links.works_with names liability-caps, which is not a habit card',
    ]);

    expect(problemsOf(() => partial([card('why-now'), card('why-now')]))).toEqual(['card why-now: duplicate card id']);
  });
});

describe('buildCatalog', () => {
  const raw = rawTestContent();
  const compactAll = () => raw.cards.map((c) => compactOf(CardSchema.parse(c), fileOf((c as { id: string }).id)));
  const sample = new Set(sampleCardIds(raw.scenarios));
  const eager = raw.cards.filter((c) => sample.has((c as { id: string }).id));
  const problemsOf = (over: { compact?: CompactCard[]; scenarios?: unknown[]; order?: unknown }): string[] => {
    try {
      buildCatalog({ compact: compactAll(), scenarios: raw.scenarios, eager, fetchCard: async () => ({}), ...over });
    } catch (e) {
      if (e instanceof ContentError) return e.problems;
      throw e;
    }
    return [];
  };
  const edit = <T,>(list: T[], id: string, f: (x: any) => void): T[] =>
    list.map((x) => {
      if ((x as { id: string }).id !== id) return x;
      const y = clone(x);
      f(y);
      return y;
    });

  test('buildCatalog refuses, by name, each thing it can check from the index', () => {
    expect(problemsOf({})).toEqual([]);
    const compact = compactAll();
    expect(problemsOf({ compact: [...compact, compact.find((c) => c.id === 'why-now')!] })).toEqual(['card why-now: duplicate card id']);
    expect(problemsOf({ compact: edit(compact, 'why-now', (c) => (c.links.works_with = ['ghost'])) })).toEqual([
      'card why-now: links.works_with names ghost, which is not a loaded card',
    ]);
    expect(problemsOf({ order: { habits: ['liability-caps'], closes_with: null, other_side: null } })).toEqual([
      'order: habits names liability-caps, which is not a teaching-depth habit card',
    ]);
    expect(problemsOf({ scenarios: edit(raw.scenarios, 'friday-signature', (s) => (s.points[1].habit = 'ghost')) })).toEqual([
      'scenario friday-signature: point 1 names ghost, which is not a habit card',
    ]);
    expect(problemsOf({ compact: edit(compact, 'offer-a-yes-if', (c) => (c.depth = 'map')) })).toEqual([
      'scenario friday-signature: point 2 names offer-a-yes-if, which is not at teaching depth',
    ]);
    expect(problemsOf({ scenarios: edit(raw.scenarios, 'friday-signature', (s) => (s.points[1].target = 'ghost')) })).toEqual([
      'scenario friday-signature: point 1 targets ghost, which why-now does not have',
    ]);
    const sampled = raw.scenarios.find((s) => (s as { sample?: unknown }).sample)!;
    expect(problemsOf({ scenarios: [...raw.scenarios, { ...clone(sampled as object), id: 'second-sample' }] })).toEqual([
      'exactly one scenario must carry a sample; found 2',
    ]);
    expect(problemsOf({ scenarios: edit(raw.scenarios, 'uptime-promise', (s) => delete s.sample) })).toEqual([
      'exactly one scenario must carry a sample; found 0',
    ]);
  });
});

describe('compactOf', () => {
  test('compactOf keeps every field the index and the picker read, and none of a card’s teaching text', () => {
    const habit = CardSchema.parse(habitCard({ id: 'h', layer: 'expert', tier: 3, words: ['harbor', 'lantern', 'quiver'], notWords: ['velvet'], worksWith: ['w'], comesAfter: ['a'], moves: ['u'], criteria: 2 }));
    expect(compactOf(habit, 'h.json')).toEqual({
      id: 'h', kind: 'habit', name: 'harbor lantern', file: 'h.json', provenance: habit.provenance,
      layer: 'expert', tier: 3, depth: 'teaching',
      one_line: 'harbor, lantern, quiver.', when_to_use: ['harbor and lantern.'], when_not: ['velvet'], tags: ['quiver'],
      criteria: [{ id: 'c1' }, { id: 'c2' }],
      links: { comes_after: ['a'], works_with: ['w'], general_moves: [{ card: 'u', reviewed: false }] },
    });
    const topic = CardSchema.parse(topicCard('t', ['amber', 'basket', 'candle'], ['h']));
    expect(compactOf(topic, 't.json')).toEqual({
      id: 't', kind: 'topic', name: 'amber basket', file: 't.json', provenance: topic.provenance,
      what_it_is: 'amber, basket, candle.', what_to_ask: ['Is it?', 'Why so?'], links: { works_with: ['h'] },
    });

    const TEACHING = ['key_ideas', 'misconceptions', 'levels', 'examples', 'question_stems', 'pitfalls', 'usual_positions', 'check_questions', 'glossary', 'why_business_cares'];
    for (const card of testContent().habits() as Card[]) {
      const c = compactOf(card, fileOf(card.id));
      for (const key of TEACHING) expect(c).not.toHaveProperty(key);
      const text = JSON.stringify(c);
      if (card.kind !== 'habit') continue;
      for (const k of card.criteria) {
        expect(text).not.toContain(k.statement);
        expect(text).not.toContain(k.reasoning);
        expect(text).not.toContain(k.nudge);
        for (const step of k.smaller_steps) expect(text).not.toContain(step);
      }
      for (const idea of card.key_ideas) expect(text).not.toContain(idea);
      for (const ex of card.examples) expect(text).not.toContain(ex);
    }
    for (const card of testContent().topics()) {
      const text = JSON.stringify(compactOf(card, fileOf(card.id)));
      for (const key of TEACHING) expect(compactOf(card, 'x')).not.toHaveProperty(key);
      for (const p of [...card.usual_positions, ...card.check_questions, card.why_business_cares]) expect(text).not.toContain(p);
    }
  });
});

describe('the bundled catalog', () => {
  test('the bundled catalog indexes the whole set as the loader does, and holds the sample’s cards from the start', () => {
    const content = loadContent(wholeSetRaw());
    const catalog = bundledCatalog();
    expect(catalog.order()).toEqual(content.order());
    expect(catalog.teachable()).toEqual(selectionOf(content).teachable);
    expect(catalog.topics()).toEqual(selectionOf(content).topics);
    expectSameIndex(catalog, content);
    const s = catalog.sampleScenario();
    expect(catalog.sampleContent().check(s)).toEqual([]);
    expect(catalog.allReviewed()).toBe(content.allReviewed());
  });

  test('a bundled body loads from its own chunk and matches the whole set', async () => {
    const whole = loadContent(wholeSetRaw());
    const catalog = bundledCatalog();
    const seed = whole.seeds('guided')[0] ?? whole.sampleScenario();
    const loaded = await catalog.forScenario(seed);
    for (const p of seed.points) expect(loaded.habit(p.habit)).toEqual(whole.habit(p.habit));
  });
});

describe('the depth statements', () => {
  /** A catalog over the frozen content as the build makes one, with the frozen depth index and a fetchDepth the test can watch and break. */
  function depthCatalog(fetchDepth?: (habit: string, plain: (habit: string) => Promise<unknown>) => Promise<unknown>) {
    const raw = rawTestContent();
    const { index, prose } = testDepth();
    const fetched: string[] = [];
    const plain = async (habit: string) => {
      if (!Object.hasOwn(prose, habit)) throw new Error(`no statements for ${habit}`);
      return clone(prose[habit]);
    };
    const sample = new Set(sampleCardIds(raw.scenarios));
    const catalog = buildCatalog({
      compact: raw.cards.map((c) => compactOf(CardSchema.parse(c), fileOf((c as { id: string }).id))),
      scenarios: raw.scenarios,
      eager: raw.cards.filter((c) => sample.has((c as { id: string }).id)),
      fetchCard: async (file) => clone(raw.cards.find((c) => fileOf((c as { id: string }).id) === file)),
      depth: index,
      fetchDepth: (habit) => {
        fetched.push(habit);
        return fetchDepth ? fetchDepth(habit, plain) : plain(habit);
      },
    });
    return { catalog, fetched, index, prose };
  }
  const statementIds = (index: Record<string, readonly { id: string }[]>, habit: string) => (index[habit] ?? []).map((e) => e.id);

  test('a catalog built without a depth index answers an empty one', async () => {
    const { catalog } = catalogFromRaw(rawTestContent());
    expect(catalog.depth()).toStrictEqual({});
    const loaded = await catalog.load(['why-now', 'offer-a-yes-if']);
    expect(loaded.depth()).toStrictEqual({});
    const { index } = testDepth();
    for (const id of Object.values(index).flat().map((e) => e.id)) expect(loaded.depthProse?.(id) ?? null).toBeNull();
    // A content loaded by hand has none either; the frozen content has the frozen index.
    expect(loadContent(rawTestContent()).depth()).toStrictEqual({});
    expect(testContent().depth()).toStrictEqual(index);
  });

  test('a catalog built with a depth index answers it, and catalogOf answers what its content was given', async () => {
    const { catalog, index, prose } = depthCatalog();
    expect(catalog.depth()).toStrictEqual(index);
    expect(Object.keys(index).sort()).toEqual(['offer-a-yes-if', 'who-else-is-affected', 'why-now']);
    const over = catalogOf(testContent());
    expect(over.depth()).toStrictEqual(index);
    const loaded = await over.load(['why-now']);
    for (const id of statementIds(index, 'why-now')) expect(loaded.depthProse?.(id)).toStrictEqual(prose['why-now'][id]);
    expect(catalogOf(loadContent(rawTestContent())).depth()).toStrictEqual({});
  });

  test("loading a habit's cards brings that habit's statements and no other habit's", async () => {
    const { catalog, fetched, index, prose } = depthCatalog();
    // The sample's card is held from the start; its statements are not (they are never in the start-up chunk).
    expect(catalog.sampleContent().depthProse?.(statementIds(index, 'who-else-is-affected')[0]) ?? null).toBeNull();
    expect(fetched).toEqual([]);
    // A topic and a habit together: only the habit has statements, so only it is fetched.
    const loaded = await catalog.load(['why-now', 'liability-caps']);
    expect(fetched).toEqual(['why-now']);
    const why = statementIds(index, 'why-now');
    expect(why.length).toBe(3);
    for (const id of why) expect(loaded.depthProse?.(id)).toStrictEqual(prose['why-now'][id]);
    for (const other of ['offer-a-yes-if', 'who-else-is-affected']) for (const id of statementIds(index, other)) expect(loaded.depthProse?.(id), id).toBeNull();
    expect(loaded.depthProse?.('no-such-statement')).toBeNull();
    expect(loaded.depthProse?.('constructor')).toBeNull();
    // Loaded again, with another habit: the first habit's statements are not fetched twice.
    const both = await catalog.load(['why-now', 'offer-a-yes-if']);
    expect(fetched).toEqual(['why-now', 'offer-a-yes-if']);
    for (const id of [...why, ...statementIds(index, 'offer-a-yes-if')]) expect(both.depthProse?.(id)).not.toBeNull();
    expect(both.depthProse?.(statementIds(index, 'who-else-is-affected')[0])).toBeNull();
  });

  test("a habit's statements that cannot be fetched fail the load as a card's body does", async () => {
    let fail = true;
    const { catalog, fetched, index } = depthCatalog((habit, plain) => (fail && habit === 'offer-a-yes-if' ? Promise.reject(new Error('chunk went missing')) : plain(habit)));
    const err = await catalog.load(['why-now', 'offer-a-yes-if']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CardLoadError);
    expect((err as CardLoadError).ids).toEqual(['offer-a-yes-if']);
    expect((err as CardLoadError).why).toBe('fetch');
    expect((err as CardLoadError).message).toContain('chunk went missing');
    // A failed fetch is not remembered: asked again, it is fetched again, and the load succeeds.
    fail = false;
    const loaded = await catalog.load(['why-now', 'offer-a-yes-if']);
    expect(fetched.filter((h) => h === 'offer-a-yes-if')).toEqual(['offer-a-yes-if', 'offer-a-yes-if']);
    expect(loaded.depthProse?.(statementIds(index, 'offer-a-yes-if')[0])).not.toBeNull();
  });

  test("a habit's statements that arrive without their words fail the load as a check failure", async () => {
    const { catalog, index } = depthCatalog(async (habit, plain) => {
      const got = (await plain(habit)) as Record<string, unknown>;
      if (habit === 'why-now') delete got[statementIds(index, 'why-now')[1]];
      return got;
    });
    const err = await catalog.load(['why-now']).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(CardLoadError);
    expect((err as CardLoadError).ids).toEqual(['why-now']);
    expect((err as CardLoadError).why).toBe('check');
    expect((err as CardLoadError).message).toContain(statementIds(index, 'why-now')[1]);
  });

  test('a card that fails its check and statements that cannot be fetched, in one load, fail as a fetch failure', async () => {
    const raw = rawTestContent();
    const { index } = testDepth();
    const sample = new Set(sampleCardIds(raw.scenarios));
    // why-now: its body arrives as another card (a check failure); its statements cannot be fetched (a fetch failure).
    // Each side settles first in one of the two orders, so neither order may decide.
    for (const cardFirst of [true, false]) {
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const catalog = buildCatalog({
        compact: raw.cards.map((c) => compactOf(CardSchema.parse(c), fileOf((c as { id: string }).id))),
        scenarios: raw.scenarios,
        eager: raw.cards.filter((c) => sample.has((c as { id: string }).id)),
        fetchCard: async (file) => {
          await wait(cardFirst ? 0 : 20);
          const body = clone(raw.cards.find((c) => fileOf((c as { id: string }).id) === file)) as { id: string };
          return file === fileOf('why-now') ? { ...body, id: 'offer-a-yes-if' } : body;
        },
        depth: index,
        fetchDepth: async () => {
          await wait(cardFirst ? 20 : 0);
          throw new Error('chunk went missing');
        },
      });
      const err = await catalog.load(['why-now']).catch((e: unknown) => e);
      expect(err, `card first: ${cardFirst}`).toBeInstanceOf(CardLoadError);
      expect((err as CardLoadError).why, `card first: ${cardFirst}`).toBe('fetch');
      expect((err as CardLoadError).ids).toEqual(['why-now']);
    }
  });

  test('statements that arrive without a field their level needs are refused, one missing field per level', () => {
    const { index, prose } = testDepth();
    const all = Object.values(index).flat();
    const habitOf = (id: string) => Object.keys(index).find((h) => index[h].some((e) => e.id === id))!;
    const cases: [string, string][] = [
      [all.find((e) => e.level === 'full')!.id, 'when'],
      [all.find((e) => e.level === 'lightly')!.id, 'does'],
      ...(['instead', 'insteadSays', 'givesUp', 'noteForLater'] as const).map((k) => [all.find((e) => e.level === 'none')!.id, k] as [string, string]),
    ];
    for (const [id, field] of cases) {
      const habit = habitOf(id);
      const got = clone(prose[habit]) as unknown as Record<string, Record<string, unknown>>;
      expect(proseProblems(habit, index[habit], got), `${id} whole`).toEqual([]);
      delete got[id][field];
      expect(proseProblems(habit, index[habit], got), `${id} without ${field}`).toEqual([`depth ${habit}: statement ${id} arrived without its ${field}`]);
      got[id][field] = '   ';
      expect(proseProblems(habit, index[habit], got), `${id} with a blank ${field}`).toHaveLength(1);
    }
    // An instead that is not the one the index names is refused too.
    const none = all.find((e) => e.level === 'none')!;
    const got = clone(prose[habitOf(none.id)]) as unknown as Record<string, Record<string, unknown>>;
    got[none.id].instead = 'walk_away';
    expect(proseProblems(habitOf(none.id), index[habitOf(none.id)], got)).toHaveLength(1);
  });

  test("a statement's notes from the lead arrive as a list of words or are refused; arrived whole, the content gives them as they came (Task 67)", async () => {
    const { index, prose } = testDepth();
    const none = Object.values(index).flat().find((e) => e.level === 'none')!;
    const habit = Object.keys(index).find((h) => index[h].some((e) => e.id === none.id))!;
    const NOTES = ['Zq made-up note one.', ' Zq made-up note two, spaced. '];
    const withNotes = (notes: unknown) => {
      const got = clone(prose[habit]) as unknown as Record<string, Record<string, unknown>>;
      got[none.id].expertNote = notes;
      return got;
    };
    expect(proseProblems(habit, index[habit], withNotes(NOTES))).toEqual([]);
    for (const bad of [[], 'Zq a bare string.', [''], ['  '], [7], null]) {
      expect(proseProblems(habit, index[habit], withNotes(bad)), JSON.stringify(bad)).toEqual([`depth ${habit}: statement ${none.id} arrived with notes that are not a list of words`]);
    }
    // Through the catalog's own fetch: the notes reach the content's words of that statement, unchanged and in order.
    const { catalog } = depthCatalog(async (id, plain) => (id === habit ? withNotes(NOTES) : plain(id)));
    const content = await catalog.load([habit]);
    expect(content.depthProse?.(none.id)?.expertNote).toEqual(NOTES);
  });

  // The path the app uses: the build's own index module, and one habit's statements through its dynamic import.
  const realHabit = Object.keys(depthBodies)[0];
  test.skipIf(realHabit === undefined)("a habit's statements load through the index module's dynamic import, and through the bundled catalog", async () => {
    const index = unpackDepth(packedDepth);
    const mod = await depthBodies[realHabit]();
    expect(Object.keys(mod.default).sort()).toEqual(index[realHabit].map((e) => e.id).sort());
    expect(proseProblems(realHabit, index[realHabit], mod.default)).toEqual([]);
    const content = await bundledCatalog().load([realHabit]);
    for (const e of index[realHabit]) expect(content.depthProse?.(e.id)).toStrictEqual(mod.default[e.id]);
  });
});
