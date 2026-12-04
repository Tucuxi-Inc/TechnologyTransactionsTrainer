// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { cardIdsOf, compactOf, isCardFile, isTeaching } from '@/content/compact';
import { CardSchema } from '@/content/schema';
import { layoutMap, LINE_PITCH, MAP_ROW_ORDER, MAP_WIDTH, NODE_H, NODE_W, NODES_PER_LINE } from '@/content/map-layout';
import type { MapLayout, MapNode, Row } from '@/content/map-layout';
import { rawTestContent } from '@/test-content';

// Every card here is a stub made in the test: no real card or statement id is named.
interface HabitOpts { layer?: 'expert' | 'universal'; tier?: 1 | 2 | 3; depth?: 'map' | 'teaching'; sample_only?: boolean; moves?: { card: string; adds: string }[]; origin?: string; model_additions?: boolean }
const provenance = (o: HabitOpts = {}) => ({
  origin: o.origin ?? 'expert_work',
  reviewed: true,
  reviewer: 'A Reviewer Name',
  reviewed_on: '2026-01-02',
  source_skill: 'a-private-source-skill',
  ...(o.model_additions === undefined ? {} : { model_additions: o.model_additions }),
});
const habit = (id: string, o: HabitOpts = {}) => ({
  id, kind: 'habit', name: `Name of ${id}`, layer: o.layer ?? 'expert', tier: o.tier ?? 1, depth: o.depth ?? 'teaching',
  ...(o.sample_only === undefined ? {} : { sample_only: o.sample_only }),
  links: { comes_after: [], works_with: [], general_moves: (o.moves ?? []).map((m) => ({ card: m.card, adds: m.adds, reviewed: true })) },
  provenance: provenance(o),
});
const topic = (id: string, names: string[], o: { sample_only?: boolean } = {}) => ({
  id, kind: 'topic', name: `Name of ${id}`, links: { works_with: names },
  ...(o.sample_only === undefined ? {} : { sample_only: o.sample_only }),
  provenance: provenance(),
});
const ids = (l: MapLayout, row?: Row) => l.nodes.filter((n) => row === undefined || n.row === row).map((n) => n.id);
/** A band's ids in reading order: left to right, then line by line. */
const byRow = (l: MapLayout, row: Row) => l.nodes.filter((n) => n.row === row).sort((a, b) => a.y - b.y || a.x - b.x).map((n) => n.id);
/** Three hundred stub habits across the six habit rows, linked, and sixty stub topics naming two each. */
function stubCards(): unknown[] {
  const rows: [HabitOpts['layer'], 1 | 2 | 3][] = [['expert', 3], ['expert', 2], ['expert', 1], ['universal', 3], ['universal', 2], ['universal', 1]];
  const habits = Array.from({ length: 300 }, (_, i) => {
    const [layer, tier] = rows[i % 6]!;
    return { id: `stub-h-${String(i).padStart(3, '0')}`, layer: layer!, tier };
  });
  const universals = habits.filter((h) => h.layer === 'universal');
  const cards: unknown[] = habits.map((h, i) =>
    habit(h.id, { layer: h.layer, tier: h.tier, moves: h.layer === 'expert' ? [{ card: universals[(i * 7) % universals.length]!.id, adds: 'adds' }, { card: universals[(i * 13 + 5) % universals.length]!.id, adds: 'adds' }] : [] }));
  for (let t = 0; t < 60; t++) cards.push(topic(`stub-t-${String(t).padStart(2, '0')}`, [habits[(t * 5) % 300]!.id, habits[(t * 11 + 3) % 300]!.id]));
  return cards;
}
/** How many pairs of nodes overlap, and how many nodes lie outside the drawing. */
function overlapsAndBounds(l: MapLayout): { overlaps: number; outside: number } {
  const outside = l.nodes.filter((n) => n.x - NODE_W / 2 < 0 || n.x + NODE_W / 2 > l.width || n.y - NODE_H / 2 < 0 || n.y + NODE_H / 2 > l.height).length;
  let overlaps = 0;
  for (let i = 0; i < l.nodes.length; i++) for (let j = i + 1; j < l.nodes.length; j++) if (Math.abs(l.nodes[i]!.x - l.nodes[j]!.x) < NODE_W && Math.abs(l.nodes[i]!.y - l.nodes[j]!.y) < NODE_H) overlaps++;
  return { overlaps, outside };
}
const node = (l: MapLayout, id: string): MapNode => {
  const n = l.nodes.find((x) => x.id === id);
  if (!n) throw new Error(`no node ${id}`);
  return n;
};

/** A seeded shuffle, so the orders tried are the same on every run. */
function shuffled<T>(xs: T[], seed: number): T[] {
  const out = [...xs];
  let s = seed;
  const next = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

const SET = () => [
  habit('e-a', { tier: 3, moves: [{ card: 'u-x', adds: 'adds one' }, { card: 'u-y', adds: 'adds two' }] }),
  habit('e-b', { tier: 3, moves: [{ card: 'u-x', adds: 'adds three' }] }),
  habit('e-c', { tier: 2, moves: [{ card: 'u-z', adds: 'adds four' }] }),
  habit('e-d', { tier: 1 }),
  habit('u-x', { layer: 'universal', tier: 3 }),
  habit('u-y', { layer: 'universal', tier: 2 }),
  habit('u-z', { layer: 'universal', tier: 1 }),
  habit('u-w', { layer: 'universal', tier: 1 }),
  topic('t-p', ['e-a', 'u-z']),
  topic('t-q', ['u-w', 'e-d', 't-p']),
  topic('t-r', []),
];

describe('layoutMap', () => {
  test('layoutMap is the same for the same cards in any order', () => {
    const cards = SET();
    const want = JSON.stringify(layoutMap(cards));
    for (const seed of [1, 2, 3, 4, 5, 6, 7]) expect(JSON.stringify(layoutMap(shuffled(cards, seed)))).toBe(want);
    expect(JSON.stringify(layoutMap([...cards].reverse()))).toBe(want);
    expect(layoutMap(cards).links.length).toBeGreaterThan(1);
  });

  test('every teachable habit and every topic is placed once, sample-only cards included, and no map-depth card is', () => {
    const cards = [
      habit('h-ok'), habit('h-map', { depth: 'map' }), habit('h-sample', { sample_only: true }), habit('h-ok-u', { layer: 'universal' }),
      topic('t-ok', []), topic('t-sample', [], { sample_only: true }),
    ];
    expect(ids(layoutMap(cards)).sort()).toEqual(['h-ok', 'h-ok-u', 'h-sample', 't-ok', 't-sample']);
    // Every teaching-depth habit and every topic of the frozen content is placed, once, sample-only ones too.
    const frozen = rawTestContent().cards as { id: string; kind: string; depth?: string; sample_only?: boolean }[];
    const want = frozen.filter((c) => c.kind === 'topic' || c.depth === 'teaching').map((c) => c.id).sort();
    const got = ids(layoutMap(frozen));
    expect([...got].sort()).toEqual(want);
    expect(new Set(got).size).toBe(got.length);
    expect(want.length).toBeGreaterThan(0);
  });

  test('rows follow layer and tier, expert tier 3 at the top and the topic band last', () => {
    const cards = [
      habit('a3', { tier: 3 }), habit('a2', { tier: 2 }), habit('a1', { tier: 1 }),
      habit('b3', { layer: 'universal', tier: 3 }), habit('b2', { layer: 'universal', tier: 2 }), habit('b1', { layer: 'universal', tier: 1 }),
      topic('t', []),
    ];
    const l = layoutMap(cards);
    expect(MAP_ROW_ORDER).toEqual(['e3', 'e2', 'e1', 'u3', 'u2', 'u1', 't']);
    expect(MAP_ROW_ORDER.map((r) => ids(l, r))).toEqual([['a3'], ['a2'], ['a1'], ['b3'], ['b2'], ['b1'], ['t']]);
    const ys = MAP_ROW_ORDER.map((r) => node(l, ids(l, r)[0]!).y);
    expect([...ys].sort((p, q) => p - q)).toEqual(ys);
    expect(new Set(ys).size).toBe(7);
    expect(l.height).toBeGreaterThanOrEqual(ys[6]! + NODE_H / 2);
    expect(node(l, 't').kind).toBe('topic');
  });

  test('habits in a row are ordered by the barycentre of the habits they link to', () => {
    // Without links the row is by id; with them the universal row follows the experts it is linked from, then the expert row follows it.
    const l = layoutMap([
      habit('e-1', { moves: [{ card: 'u-b', adds: 'x' }] }),
      habit('e-2', { moves: [{ card: 'u-a', adds: 'y' }] }),
      habit('u-a', { layer: 'universal' }), habit('u-b', { layer: 'universal' }),
    ]);
    expect(byRow(l, 'e1')).toEqual(['e-1', 'e-2']);
    expect(byRow(l, 'u1')).toEqual(['u-b', 'u-a']);
    // Ties are by id: two universals linked from the same expert.
    const tie = layoutMap([habit('e-1', { moves: [{ card: 'u-2', adds: 'x' }, { card: 'u-1', adds: 'y' }] }), habit('u-1', { layer: 'universal' }), habit('u-2', { layer: 'universal' })]);
    expect(byRow(tie, 'u1')).toEqual(['u-1', 'u-2']);
  });

  test('topics are ordered by the mean position of the habits they name, ties by id, and a topic that names none goes last', () => {
    const l = layoutMap([
      habit('h-1'), habit('h-2'), habit('h-3'), habit('h-4'),
      topic('t-a', ['h-4']), topic('t-b', ['h-1', 'h-2']), topic('t-c', ['h-2', 'h-1']), topic('t-d', []), topic('t-e', ['no-such-habit']),
    ]);
    expect(byRow(l, 'e1')).toEqual(['h-1', 'h-2', 'h-3', 'h-4']);
    expect(byRow(l, 't')).toEqual(['t-b', 't-c', 't-a', 't-d', 't-e']);
  });

  test('a habit lists the topics that name it and a topic lists the habits and topics it names, with unknown ids left out', () => {
    const l = layoutMap([
      habit('h-1'), habit('h-2'), habit('h-map', { depth: 'map' }), habit('h-sample', { sample_only: true }),
      topic('t-a', ['h-2', 'h-1', 'h-map', 'h-sample', 'nobody', 't-b', 't-gone', 't-a']),
      topic('t-b', ['h-2']),
      topic('t-gone', ['h-1'], { sample_only: true }),
    ]);
    // Sample-only cards are placed, so they are named; the map-depth habit and the unknown ids are left out. Layout order, not the card's.
    expect(node(l, 't-a').habits).toEqual(['h-1', 'h-2', 'h-sample']);
    expect(node(l, 't-a').related).toEqual(['t-gone', 't-b']);
    expect(node(l, 't-a').topics).toEqual([]);
    expect(node(l, 't-b').habits).toEqual(['h-2']);
    expect(node(l, 't-b').related).toEqual([]);
    expect(node(l, 'h-1').topics).toEqual(['t-gone', 't-a']);
    expect(node(l, 'h-2').topics).toEqual(['t-a', 't-b']);
    expect(node(l, 'h-sample').topics).toEqual(['t-a']);
    expect(node(l, 'h-1').habits).toEqual([]);
    expect(node(l, 'h-1').related).toEqual([]);
  });

  test('every general move is a link with its adds line, none starts on a universal card, and no link touches a topic', () => {
    const l = layoutMap([
      habit('e-1', { tier: 2, moves: [{ card: 'u-1', adds: 'the first adds' }, { card: 'u-2', adds: 'the second adds' }, { card: 't-1', adds: 'to a topic' }, { card: 'gone', adds: 'to nowhere' }] }),
      habit('e-2', { moves: [{ card: 'u-1', adds: 'a third adds' }] }),
      habit('u-1', { layer: 'universal', moves: [{ card: 'u-2', adds: 'from a universal' }, { card: 'e-1', adds: 'back to an expert' }] }),
      habit('u-2', { layer: 'universal', tier: 2 }),
      topic('t-1', ['e-1']),
    ]);
    expect([...l.links].sort((a, b) => (a.from + a.to).localeCompare(b.from + b.to))).toEqual([
      { from: 'e-1', to: 'u-1', adds: 'the first adds' },
      { from: 'e-1', to: 'u-2', adds: 'the second adds' },
      { from: 'e-2', to: 'u-1', adds: 'a third adds' },
    ]);
    const nodeOf = (id: string) => node(l, id);
    for (const link of l.links) {
      expect(nodeOf(link.from).row.startsWith('e')).toBe(true);
      expect(nodeOf(link.to).row.startsWith('u')).toBe(true);
    }
    expect(l.links.some((k) => k.from === 't-1' || k.to === 't-1')).toBe(false);
  });

  test('the layout holds no source_skill, reviewer or reviewed_on', () => {
    const l = layoutMap([
      habit('h-1', { origin: 'model_drafted', model_additions: true }), habit('h-2', { origin: 'research' }), topic('t-1', ['h-1']),
    ]);
    const text = JSON.stringify(l);
    for (const word of ['source_skill', 'reviewer', 'reviewed_on', 'a-private-source-skill', 'A Reviewer Name', '2026-01-02', 'provenance']) expect(text).not.toContain(word);
    expect(node(l, 'h-1').origin).toBe('model_drafted');
    expect(node(l, 'h-1').modelAdditions).toBe(true);
    expect(node(l, 'h-2').origin).toBe('research');
    expect(node(l, 'h-2').modelAdditions).toBe(false);
    expect(node(l, 't-1').origin).toBe('expert_work');
    expect(Object.keys(node(l, 'h-1')).sort()).toEqual(['habits', 'id', 'kind', 'modelAdditions', 'name', 'origin', 'related', 'row', 'topics', 'x', 'y']);
  });

  test('with three hundred stub habits and sixty stub topics no two nodes overlap', () => {
    const l = layoutMap(stubCards());
    expect(l.nodes).toHaveLength(360);
    expect(overlapsAndBounds(l)).toEqual({ overlaps: 0, outside: 0 });
  });

  test("the layout's width stays within the bound and every place is still placed exactly once", () => {
    const real = join(import.meta.dirname, '..', '..', '..', 'cards');
    const sets: unknown[][] = [stubCards(), rawTestContent().cards as unknown[]];
    if (existsSync(real)) sets.push(readdirSync(real).filter(isCardFile).map((n) => JSON.parse(readFileSync(join(real, n), 'utf8')) as unknown));
    for (const cards of sets) {
      const l = layoutMap(cards);
      const want = (cards as { id: string; kind: string; depth?: string }[]).filter((c) => c.kind === 'topic' || c.depth === 'teaching').map((c) => c.id).sort();
      expect(l.width).toBe(MAP_WIDTH);
      expect(l.width).toBeLessThanOrEqual(1200);
      for (const n of l.nodes) expect(n.x + NODE_W / 2).toBeLessThanOrEqual(MAP_WIDTH);
      expect(ids(l).sort()).toEqual(want);
      expect(overlapsAndBounds(l)).toEqual({ overlaps: 0, outside: 0 });
      // A band is one block with a y-range of its own: the seven in order, apart, holding exactly their nodes, wrapped to the lines they need.
      expect(l.bands.map((b) => b.row)).toEqual([...MAP_ROW_ORDER]);
      l.bands.forEach((b, i) => {
        const mine = l.nodes.filter((n) => n.row === b.row);
        expect(b.lines).toBe(Math.max(1, Math.ceil(mine.length / NODES_PER_LINE)));
        expect(b.height).toBe((b.lines - 1) * LINE_PITCH + NODE_H);
        for (const n of mine) {
          expect(n.y - NODE_H / 2).toBeGreaterThanOrEqual(b.y);
          expect(n.y + NODE_H / 2).toBeLessThanOrEqual(b.y + b.height);
        }
        if (i > 0) expect(b.y).toBeGreaterThanOrEqual(l.bands[i - 1]!.y + l.bands[i - 1]!.height);
      });
      expect(l.height).toBeGreaterThanOrEqual(l.bands[6]!.y + l.bands[6]!.height);
    }
    // With 300 habits the wide bands do wrap.
    expect(Math.max(...layoutMap(stubCards()).bands.map((b) => b.lines))).toBeGreaterThan(1);
  });

  test('a band reads left to right, then line by line', () => {
    const l = layoutMap(Array.from({ length: NODES_PER_LINE * 2 + 1 }, (_, i) => habit(`w-${String(i).padStart(2, '0')}`)));
    const order = l.nodes.map((n) => n.id);
    expect(order).toEqual([...order].sort());
    const lines = [...new Set(l.nodes.map((n) => n.y))];
    expect(lines).toHaveLength(3);
    l.nodes.forEach((n, i) => {
      expect(n.y).toBe(lines[Math.floor(i / NODES_PER_LINE)]);
      expect(n.x).toBeGreaterThan(l.nodes[i - (i % NODES_PER_LINE)]!.x - 1);
    });
    expect(l.nodes.slice(0, NODES_PER_LINE).map((n) => n.x)).toEqual([...l.nodes.slice(0, NODES_PER_LINE).map((n) => n.x)].sort((a, b) => a - b));
  });

  test('a duplicate id, a bad layer or tier, or a card with no id throws instead of being dropped', () => {
    expect(() => layoutMap([habit('dup'), habit('dup', { layer: 'universal' })])).toThrow(/two cards have the id dup/);
    expect(() => layoutMap([habit('dup'), topic('dup', [])])).toThrow(/two cards have the id dup/);
    expect(() => layoutMap([{ ...habit('x'), layer: 'middle' }])).toThrow(/card x has no readable layer/);
    expect(() => layoutMap([{ ...habit('x'), tier: 4 }])).toThrow(/card x has no readable tier/);
    expect(() => layoutMap([{ ...habit('x', { depth: 'map' }), tier: undefined }])).toThrow(/card x has no readable tier/);
    expect(() => layoutMap([{ ...habit('x'), depth: 'deep' }])).toThrow(/card x has no readable depth/);
    expect(() => layoutMap([{ ...habit('x'), kind: 'note' }])).toThrow(/card x is neither a habit nor a topic/);
    expect(() => layoutMap([{ kind: 'habit' }])).toThrow(/no id or no name/);
  });

  test('every card of the real content, where it is beside the app, passes the layout\'s reading', () => {
    const dir = join(import.meta.dirname, '..', '..', '..', 'cards');
    if (!existsSync(dir)) return;
    const cards = readdirSync(dir).filter(isCardFile).map((n) => JSON.parse(readFileSync(join(dir, n), 'utf8')) as unknown);
    expect(cards.length).toBeGreaterThan(0);
    expect(() => layoutMap(cards)).not.toThrow();
  });

  test('every habit id a session can record has a place on the map', () => {
    // From the content the build ships, not a hand list: a seed's or the sample's points (their habits and topics), and every
    // teachable card (what a written plan or an own reading can choose, as the catalog's `teachable` reads them).
    const contents: { cards: unknown[]; scenarios: unknown[] }[] = [rawTestContent() as { cards: unknown[]; scenarios: unknown[] }];
    const real = join(import.meta.dirname, '..', '..', '..');
    if (existsSync(join(real, 'cards')) && existsSync(join(real, 'scenarios'))) {
      const read = (d: string) => readdirSync(join(real, d)).filter(isCardFile).map((n) => JSON.parse(readFileSync(join(real, d, n), 'utf8')) as unknown);
      contents.push({ cards: read('cards'), scenarios: read('scenarios') });
    }
    for (const content of contents) {
      const placed = new Set(ids(layoutMap(content.cards)));
      const cardOf = new Map((content.cards as { id: string }[]).map((c) => [c.id, c]));
      const recordable = new Set<string>();
      for (const s of content.scenarios as { points: { habit: string }[]; topics: string[]; sample?: unknown }[]) for (const id of cardIdsOf(s)) recordable.add(id);
      for (const c of content.cards) if (isTeaching(compactOf(CardSchema.parse(c), ''))) recordable.add((c as { id: string }).id);
      const habitsRecordable = [...recordable].filter((id) => (cardOf.get(id) as { kind?: string } | undefined)?.kind === 'habit');
      expect(habitsRecordable.length).toBeGreaterThan(0);
      expect(content.scenarios.some((s) => (s as { sample?: unknown }).sample)).toBe(true);
      for (const id of recordable) expect(placed.has(id), id).toBe(true);
    }
  });
});
