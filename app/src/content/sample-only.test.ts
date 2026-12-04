// Sample-only cards: kept for the bundled scenarios that name them, and never chosen, listed or shown as habits.
// On the frozen content with its four cards marked in memory (fixtures/sample-only.ts), and on the bundled set
// as it is on disk (a property test that quotes no card text).
import { describe, expect, test, vi } from 'vitest';
import { compact as bundledCompact } from 'virtual:ttt-card-index';
import { bundledCatalog } from '@/content/bundled';
import { buildCatalog, catalogOf } from '@/content/catalog';
import type { Catalog, Selection } from '@/content/catalog';
import { cardIdsOf, compactOf, sampleCardIds } from '@/content/compact';
import { catalogFromRaw, fileOf } from '@/content/fixtures/raw-catalog';
import {
  FROZEN_SAMPLE_ONLY, historyOnSampleOnly, PLAIN_SEED, PLAIN_TOPIC, SAMPLE_ONLY, SAMPLE_ONLY_MOVE, sampleOnlyAmong, sampleOnlyRaw,
} from '@/content/fixtures/sample-only';
import { ContentError, loadContent } from '@/content/load';
import type { RawContent } from '@/content/load';
import { CardSchema, LevelSchema } from '@/content/schema';
import type { Level } from '@/content/schema';
import { wholeSetRaw } from '@/content/whole-set';
import { seeded } from '@/engine/fixtures/stub-cards';
import { cardIndex } from '@/engine/own/read';
import { offeredSeeds, pickLookAlike, pickNext, REASON, shortlist } from '@/engine/picker';
import type { Plan } from '@/engine/picker';
import type { HabitRecord } from '@/engine/progress';

const LEVELS: Level[] = [...LevelSchema.options];
const ids = (list: { id: string }[]) => list.map((x) => x.id);
const planCards = (p: Plan | null): string[] => (p ? [...p.targets.map((t) => t.habit), ...(p.source === 'generate' ? p.topics : [])] : []);
const problemsOf = (f: () => unknown): string[] => {
  try {
    f();
  } catch (e) {
    if (e instanceof ContentError) return e.problems;
    throw e;
  }
  return [];
};

/** The same fixture as a loaded content, as a catalog over it, and as a catalog built from its compact index. */
function selections(raw: RawContent = sampleOnlyRaw()): { name: string; sel: Selection }[] {
  const content = loadContent(raw);
  return [
    { name: 'loaded content', sel: content },
    { name: 'catalogOf', sel: catalogOf(content) },
    { name: 'built catalog', sel: catalogFromRaw(raw).catalog },
  ];
}

/** The text a card's own trigger words make: its name, one line, when to use and tags. */
function triggerText(raw: RawContent, id: string): string {
  const c = raw.cards.find((x) => (x as { id: string }).id === id) as { name: string; one_line: string; when_to_use: string[]; tags: string[] };
  return [c.name, c.one_line, ...c.when_to_use, ...c.tags].join(' ');
}

describe('sample-only cards', () => {
  test('a sample-only habit card is never an anchor, a companion or a shortlist entry', () => {
    const raw = sampleOnlyRaw();
    const history = historyOnSampleOnly();
    // The history makes the sample-only habits the first anchors the picker would take, were they teachable.
    expect(sampleOnlyAmong(history.filter((r) => r.state === 'practised').map((r) => r.habit)).length).toBeGreaterThan(0);
    for (const { name, sel } of selections(raw)) {
      expect(sampleOnlyAmong(ids(sel.teachable())), name).toEqual([]);
      expect(sampleOnlyAmong(sel.index().entries.map((e) => e.id)), name).toEqual([]);
      expect(sampleOnlyAmong(sel.order().habits), name).toEqual([]);
      const finished = sel.seeds('guided').map((s) => s.id);
      const anchors = new Set<string>();
      for (const level of LEVELS) {
        for (const habits of [[], history] as HabitRecord[][]) {
          for (let s = 0; s < 300; s++) {
            const p = pickNext({ content: sel, level, habits, finished, rng: seeded(500 + s) });
            expect(p?.source, name).toBe('generate');
            if (p?.source === 'generate') anchors.add(p.anchor);
            expect(sampleOnlyAmong(planCards(p)), `${name} ${level} ${s}`).toEqual([]);
            const look = pickLookAlike({ content: sel, level, habits, finished: [], rng: seeded(900 + s) });
            expect(sampleOnlyAmong(planCards(look)), `${name} look-alike ${level} ${s}`).toEqual([]);
          }
        }
      }
      expect(anchors.size, name).toBeGreaterThan(3);
      // A text of nothing but a sample-only card's own trigger words, and a short list as long as the index.
      for (const id of SAMPLE_ONLY) {
        if ((raw.cards.find((c) => (c as { id: string }).id === id) as { kind: string }).kind !== 'habit') continue;
        const list = shortlist(sel, triggerText(raw, id), sel.index().entries.length);
        expect(list.length, name).toBe(sel.index().entries.length);
        expect(sampleOnlyAmong(ids(list)), `${name} ${id}`).toEqual([]);
      }
    }
  }, 60000);

  test("a sample-only card is never on an own scenario's short list, through the catalog", () => {
    const raw = sampleOnlyRaw();
    const { catalog, fetched } = catalogFromRaw(raw);
    for (const id of SAMPLE_ONLY) {
      if ((raw.cards.find((c) => (c as { id: string }).id === id) as { kind: string }).kind !== 'habit') continue;
      const list = cardIndex(catalog, triggerText(raw, id));
      expect(list.length).toBeGreaterThan(0);
      expect(sampleOnlyAmong(ids(list)), id).toEqual([]);
    }
    expect(fetched).toEqual([]);
  });

  test("a sample-only topic card is never a written scenario's topic", () => {
    const raw = sampleOnlyRaw();
    const topicIds = raw.cards.filter((c) => (c as { kind: string }).kind === 'topic').map((c) => (c as { id: string }).id);
    const sampleOnlyTopics = sampleOnlyAmong(topicIds);
    expect(sampleOnlyTopics.length).toBeGreaterThan(0);
    for (const { name, sel } of selections(raw)) {
      expect(ids(sel.topics()), name).toEqual([PLAIN_TOPIC]);
      // No index entry carries it as a topic that names the habit.
      for (const e of sel.index().entries) expect(sampleOnlyAmong(e.topics), `${name} ${e.id}`).toEqual([]);
      const finished = sel.seeds('guided').map((s) => s.id);
      const chosen = new Set<string>();
      for (const level of LEVELS) {
        for (const habits of [[], historyOnSampleOnly()] as HabitRecord[][]) {
          for (let s = 0; s < 300; s++) {
            const p = pickNext({ content: sel, level, habits, finished, rng: seeded(2000 + s) });
            if (p?.source !== 'generate') throw new Error('expected a written plan');
            for (const t of p.topics) chosen.add(t);
          }
        }
      }
      // A topic is drawn, and never the sample-only one.
      expect([...chosen], name).toEqual([PLAIN_TOPIC]);
    }
  }, 60000);

  test('a link to a sample-only card is never followed and never shown', () => {
    const raw = sampleOnlyRaw();
    // The loader and the catalog keep links to sample-only cards. In the bundled set on disk the only such links are
    // those the four marked cards make to one another; no unmarked card links to one, so this fixture supplies them.
    expect(problemsOf(() => loadContent(raw))).toEqual([]);
    expect(() => catalogFromRaw(raw)).not.toThrow();
    for (const { name, sel } of selections(raw)) {
      const index = sel.index();
      const entry = (id: string) => index.entries.find((e) => e.id === id)!;
      const aa = entry('aa-plain');
      const bb = entry('bb-plain');
      // aa-plain names why-now (works_with), who-else-is-affected (comes_after) and the sample-only universal card
      // (general move): none is a link, a move or a shared move; bb-plain's only move is that same card.
      expect(sampleOnlyAmong(aa.linked), name).toEqual([]);
      expect(sampleOnlyAmong(aa.comesAfter), name).toEqual([]);
      expect(sampleOnlyAmong(aa.moves), name).toEqual([]);
      expect(sampleOnlyAmong(bb.moves), name).toEqual([]);
      expect(index.sharedMoves(aa, bb), name).toBe(0);
      for (const e of index.entries) {
        expect(sampleOnlyAmong(e.linked), `${name} ${e.id}`).toEqual([]);
        expect(sampleOnlyAmong(e.comesAfter), `${name} ${e.id} comesAfter`).toEqual([]);
        expect(sampleOnlyAmong(e.moves), `${name} ${e.id}`).toEqual([]);
      }
      // The plain topic names aa-plain and a sample-only habit; only aa-plain carries it.
      expect([...aa.topics], name).toEqual([PLAIN_TOPIC]);
      // Plans anchored on aa-plain: a companion taken for a link is a teachable card the anchor names, never a sample-only one.
      for (let s = 0; s < 100; s++) {
        const p = pickLookAlike({ content: sel, level: 'independent', habits: [{ habit: 'aa-plain', state: 'practised', evidence: [{ sessionId: 'x', scenarioId: 'gone', at: 1, outcome: 'unaided', help: [], quote: '' }] }], finished: [], rng: seeded(s) });
        expect(p?.source === 'generate' && p.anchor).toBe('aa-plain');
        for (const t of p!.targets.filter((x) => x.reason === REASON.linked)) {
          expect(aa.linked.has(t.habit) || index.sharedMoves(aa, entry(t.habit)) > 0, `${name} ${t.habit}`).toBe(true);
        }
        expect(sampleOnlyAmong(planCards(p)), name).toEqual([]);
      }
    }
  });

  test('the order file may not name a sample-only card', () => {
    const raw = sampleOnlyRaw();
    const order = (over: object) => ({ ...raw, order: { habits: [], closes_with: null, other_side: null, ...over } });
    expect(problemsOf(() => loadContent(order({ habits: ['aa-plain'] })))).toEqual([]);
    for (const id of ['why-now', SAMPLE_ONLY_MOVE]) {
      const want = (key: string) => `order: ${key} names ${id}, which is a sample-only card`;
      expect(problemsOf(() => loadContent(order({ habits: ['aa-plain', id] })))).toEqual([want('habits')]);
      expect(problemsOf(() => loadContent(order({ closes_with: id })))).toEqual([want('closes_with')]);
      expect(problemsOf(() => loadContent(order({ other_side: id })))).toEqual([want('other_side')]);
      expect(problemsOf(() => catalogFromRaw(order({ habits: [id] })))).toEqual([want('habits')]);
    }
  });

  test('the compact index carries the flag and the catalog applies it with no body loaded', async () => {
    const raw = sampleOnlyRaw();
    const parsed = raw.cards.map((c) => CardSchema.parse(c));
    for (const card of parsed) {
      const c = compactOf(card, fileOf(card.id));
      if (SAMPLE_ONLY.has(card.id)) expect(c.sample_only, card.id).toBe(true);
      // Absent when not set: an index of unmarked cards is the same as before the flag existed.
      else expect(c, card.id).not.toHaveProperty('sample_only');
    }
    // A card whose flag is false is no different from one without it.
    const habit = parsed.find((c) => c.id === 'aa-plain')!;
    expect(compactOf({ ...habit, sample_only: false }, 'x.json')).toEqual(compactOf(habit, 'x.json'));

    const fetchCard = vi.fn(async () => {
      throw new Error('no body may be fetched for selection');
    });
    const sample = new Set(sampleCardIds(raw.scenarios));
    const catalog: Catalog = buildCatalog({
      compact: parsed.map((c) => compactOf(c, fileOf(c.id))),
      scenarios: raw.scenarios,
      eager: raw.cards.filter((c) => sample.has((c as { id: string }).id)),
      fetchCard,
    });
    expect(sampleOnlyAmong(ids(catalog.teachable()))).toEqual([]);
    expect(sampleOnlyAmong(ids(catalog.topics()))).toEqual([]);
    expect(sampleOnlyAmong(catalog.order().habits)).toEqual([]);
    expect(sampleOnlyAmong(catalog.index().entries.map((e) => e.id))).toEqual([]);
    for (const level of LEVELS) for (const s of catalog.seeds(level)) expect(sampleOnlyAmong(cardIdsOf(s)), s.id).toEqual([]);
    expect(ids(catalog.seeds('guided'))).toEqual([PLAIN_SEED]);
    for (const id of SAMPLE_ONLY) expect(catalog.sampleOnly(id), id).toBe(true);
    for (const c of parsed.filter((x) => !SAMPLE_ONLY.has(x.id))) expect(catalog.sampleOnly(c.id), c.id).toBe(false);
    expect(catalog.sampleOnly('no-such-card')).toBe(false);
    // Names still come from the index, for a scenario that names one.
    expect(catalog.name('why-now')).not.toBeNull();
    pickNext({ content: catalog, level: 'guided', habits: historyOnSampleOnly(), finished: [], rng: seeded(1) });
    expect(fetchCard).not.toHaveBeenCalled();
  });

  test('a scenario that names a sample-only card is not offered as a seed, and a catalog still loads it and its cards', async () => {
    const raw = sampleOnlyRaw();
    const scenarioIds = raw.scenarios.map((s) => (s as { id: string }).id);
    for (const { name, sel } of selections(raw)) {
      for (const level of LEVELS) {
        for (const s of sel.seeds(level)) expect(sampleOnlyAmong(cardIdsOf(s)), `${name} ${s.id}`).toEqual([]);
        const offered = offeredSeeds(sel, level);
        expect(offered.seeds.map((s) => s.id), `${name} ${level}`).toEqual([PLAIN_SEED]);
        expect(offered.fallback, `${name} ${level}`).toBe(level !== 'guided');
      }
      expect(pickNext({ content: sel, level: 'guided', habits: [], finished: [], rng: seeded(1) })).toMatchObject({ source: 'seed', scenarioId: PLAIN_SEED });
      expect(pickNext({ content: sel, level: 'guided', habits: [], finished: [PLAIN_SEED], rng: seeded(1) })?.source).toBe('generate');
      // Every bundled scenario still loads by id, sample-only cards and all.
      for (const id of scenarioIds) expect(sel.scenario(id).id, name).toBe(id);
    }
    const { catalog } = catalogFromRaw(raw);
    const friday = catalog.scenario('friday-signature');
    expect(sampleOnlyAmong(cardIdsOf(friday)).length).toBeGreaterThan(0);
    const loaded = await catalog.forScenario(friday);
    expect(loaded.check(friday)).toEqual([]);
    for (const id of cardIdsOf(friday)) expect(loaded.card(id).id).toBe(id);
    // A loaded part of the set does not offer it either, though it does not hold every card it names.
    const part = await catalog.load(['aa-plain']);
    expect(part.seeds('guided').map((s) => s.id)).toEqual([PLAIN_SEED]);
  });
});

describe('the bundled set, as it is on disk', () => {
  // A property test: it names the cards the set marks, and quotes no card's text.
  const raw = wholeSetRaw();
  const marked = raw.cards.filter((c) => (c as { sample_only?: boolean }).sample_only === true).map((c) => (c as { id: string }).id).sort();

  test('the whole set loads, and its four early drafts are sample-only', () => {
    // A later change may mark more; these four are marked.
    for (const id of FROZEN_SAMPLE_ONLY) expect(marked, id).toContain(id);
    expect(problemsOf(() => loadContent(raw))).toEqual([]);
    // The build's own index carries the flag on exactly those cards.
    expect(bundledCompact.filter((c) => c.sample_only === true).map((c) => c.id).sort()).toEqual(marked);
  });

  test('no sample-only card is taught, a topic, or in a seed, and new learners are never planned onto one', () => {
    const content = loadContent(raw);
    const catalog = bundledCatalog();
    for (const [name, sel] of [['loaded', content], ['bundled catalog', catalog]] as const) {
      expect(ids(sel.teachable()).filter((id) => marked.includes(id)), name).toEqual([]);
      expect(ids(sel.topics()).filter((id) => marked.includes(id)), name).toEqual([]);
      expect(sel.index().entries.filter((e) => marked.includes(e.id)), name).toEqual([]);
      for (const level of LEVELS) {
        for (const s of sel.seeds(level)) expect(cardIdsOf(s).filter((id) => marked.includes(id)), `${name} ${s.id}`).toEqual([]);
        for (let i = 0; i < 300; i++) {
          const p = pickNext({ content: sel, level, habits: [], finished: [], rng: seeded(7000 + i) });
          expect(planCards(p).filter((id) => marked.includes(id)), `${name} ${level} ${i}`).toEqual([]);
        }
      }
    }
    // The sample still names one, and still opens on it from the catalog with nothing fetched.
    const sample = catalog.sampleScenario();
    expect(cardIdsOf(sample).some((id) => marked.includes(id))).toBe(true);
    expect(catalog.sampleContent().check(sample)).toEqual([]);
  }, 60000);
});
