// The habit map's layout, computed once at build time (vite-map-layout.ts serves it as `virtual:ttt-map`, imported only
// dynamically, so it is a chunk of its own). Pure: cards in, layout out, the same layout for the same cards in any order.
// It carries of a card's provenance its origin and whether a model added to it, and nothing else: no source_skill, no
// reviewer, no review date. It imports nothing but a type, so the Vite config can bundle it.
import type { Provenance } from './schema.ts';

/** The map's rows, top to bottom: expert tiers 3 to 1, universal tiers 3 to 1, then the topic band. */
export type Row = 'e3' | 'e2' | 'e1' | 'u3' | 'u2' | 'u1' | 't';
export type NodeKind = 'habit' | 'topic';
export interface MapNode {
  id: string;
  kind: NodeKind;
  name: string;
  row: Row;
  /** The centre of the node. */
  x: number;
  y: number;
  origin: Provenance['origin'];
  modelAdditions: boolean;
  /** Habit: the ids of the topics whose card names it, in layout order. Topic: []. */
  topics: string[];
  /** Topic: the ids of the habits its card names (works_with), in layout order. Habit: []. */
  habits: string[];
  /** Topic: the ids of the topics its card names, in layout order. Habit: []. */
  related: string[];
}
/** An expert habit's general move to a universal habit, with the card's own `adds` line. */
export interface MapLink {
  from: string;
  to: string;
  adds: string;
}
/** One labelled block of the map: a row's band, its top `y`, its `height` (first line's top to last line's bottom) and its line count. */
export interface MapBand {
  row: Row;
  y: number;
  height: number;
  lines: number;
}
export interface MapLayout {
  width: number;
  height: number;
  /** The seven bands in MAP_ROW_ORDER, each with the y-range the screen labels. */
  bands: MapBand[];
  nodes: MapNode[];
  links: MapLink[];
}

export const MAP_ROW_ORDER: readonly Row[] = ['e3', 'e2', 'e1', 'u3', 'u2', 'u1', 't'];

/**
 * A node's size, and the space the layout keeps between nodes and rows. No two nodes overlap at these sizes. Sized so a name
 * draws at no less than 14 CSS px at 1280 (the design session's ruling on Task 4): five nodes to a line, each with two lines of
 * name and a line of state.
 */
export const NODE_W = 228;
export const NODE_H = 70;
export const NODE_GAP = 12;
/** The distance between the lines of a wrapped band (centre to centre), and the space between bands (room for a band's label). */
export const LINE_PITCH = 84;
export const BAND_GAP = 36;
export const MAP_PAD = 8;
/** The map's width in viewBox units, whatever the cards: a learner sees every place at once at 1280 px. A band wraps within it. */
export const MAP_WIDTH = 1200;
/** How many nodes a line of a band holds: as many as fit in MAP_WIDTH, each a node and a gap wide. */
export const NODES_PER_LINE = Math.max(1, Math.floor(MAP_WIDTH / (NODE_W + NODE_GAP)));

interface HabitIn {
  id: string;
  name: string;
  row: Row;
  origin: Provenance['origin'];
  modelAdditions: boolean;
  expert: boolean;
  moves: { card: string; adds: string }[];
}
interface TopicIn {
  id: string;
  name: string;
  origin: Provenance['origin'];
  modelAdditions: boolean;
  names: string[];
}

const ORIGINS: readonly string[] = ['expert_work', 'research', 'model_drafted'];
const byId = <T extends { id: string }>(a: T, b: T) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** Means are compared to the sixth place, so a tie is a tie whatever order the terms were added in. */
const level = (n: number) => Math.round(n * 1e6);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []);

/** What the map keeps of a provenance. A card without a readable origin is a defect of the card, never defaulted. */
function provenanceOf(card: Record<string, unknown>): { origin: Provenance['origin']; modelAdditions: boolean } {
  const p = card.provenance;
  if (!isRecord(p) || typeof p.origin !== 'string' || !ORIGINS.includes(p.origin)) throw new Error(`card ${String(card.id)} has no readable provenance origin`);
  return { origin: p.origin as Provenance['origin'], modelAdditions: p.model_additions === true };
}

function readCards(cards: unknown[]): { habits: HabitIn[]; topics: TopicIn[] } {
  const habits: HabitIn[] = [];
  const topics: TopicIn[] = [];
  const seen = new Set<string>();
  // Sorted by id first: nothing below depends on the order the cards came in.
  // A card that cannot be placed is a defect of the card, never dropped quietly: the loader and the suite validate cards, so
  // none of these is reached by the real ones.
  const records = cards
    .map((c) => {
      if (!isRecord(c) || typeof c.id !== 'string' || typeof c.name !== 'string') throw new Error('a card has no id or no name');
      return c;
    })
    .sort(byId as (a: Record<string, unknown>, b: Record<string, unknown>) => number);
  // Every card a learner can have a record on is placed, a sample-only one too (every learner plays the sample); only a
  // habit at map depth, which is never taught, is not.
  for (const c of records) {
    const id = c.id as string;
    if (seen.has(id)) throw new Error(`two cards have the id ${id}`);
    seen.add(id);
    if (c.kind === 'topic') {
      topics.push({ id, name: c.name as string, ...provenanceOf(c), names: strings(isRecord(c.links) ? c.links.works_with : undefined) });
    } else if (c.kind === 'habit') {
      if (c.layer !== 'expert' && c.layer !== 'universal') throw new Error(`card ${id} has no readable layer`);
      if (c.tier !== 1 && c.tier !== 2 && c.tier !== 3) throw new Error(`card ${id} has no readable tier`);
      if (c.depth !== 'teaching' && c.depth !== 'map') throw new Error(`card ${id} has no readable depth`);
      if (c.depth === 'map') continue;
      const moves = isRecord(c.links) && Array.isArray(c.links.general_moves) ? c.links.general_moves : [];
      habits.push({
        id, name: c.name as string, ...provenanceOf(c),
        row: `${c.layer === 'expert' ? 'e' : 'u'}${c.tier}` as Row,
        expert: c.layer === 'expert',
        moves: moves.filter(isRecord).filter((m) => typeof m.card === 'string' && typeof m.adds === 'string').map((m) => ({ card: m.card as string, adds: m.adds as string })),
      });
    } else {
      throw new Error(`card ${id} is neither a habit nor a topic`);
    }
  }
  return { habits, topics };
}

export function layoutMap(cards: unknown[]): MapLayout {
  const { habits, topics } = readCards(cards);
  const habitById = new Map(habits.map((h) => [h.id, h]));
  const topicIds = new Set(topics.map((t) => t.id));

  // The links: each general move of an expert habit that ends on a placed universal habit. Nothing starts on a universal
  // card, and none touches a topic (a topic is never a habit, so its id is not in habitById).
  const links: MapLink[] = [];
  const linked = new Set<string>();
  for (const h of habits) {
    if (!h.expert) continue;
    for (const m of h.moves) {
      const to = habitById.get(m.card);
      if (!to || to.expert || linked.has(`${h.id}\0${to.id}`)) continue;
      linked.add(`${h.id}\0${to.id}`);
      links.push({ from: h.id, to: to.id, adds: m.adds });
    }
  }

  const rowsOf = new Map<Row, string[]>(MAP_ROW_ORDER.map((r) => [r, []]));
  for (const h of habits) rowsOf.get(h.row)!.push(h.id);
  // A node's reading position: how far through its band's order it stands, (index + 0.5) / count. The order reads left to right,
  // then line by line, so this is the one number the barycentres use, whatever the line a node is wrapped onto: it depends only on
  // the order and the band's size, never on the input, which keeps the layout deterministic.
  const readAt = new Map<string, number>();
  const place = (order: string[]) => order.forEach((id, i) => readAt.set(id, (i + 0.5) / order.length));
  const x = (id: string) => readAt.get(id)!;
  for (const r of MAP_ROW_ORDER) if (r !== 't') place(rowsOf.get(r)!);

  // Habit rows: two barycentre passes over the links, down (a universal habit sits at the mean of the expert habits that
  // link to it), then up (an expert habit at the mean of the universal habits it links to). A habit with no link keeps its place.
  const sweep = (rows: Row[], neighbours: (id: string) => string[]) => {
    for (const r of rows) {
      const order = rowsOf.get(r)!;
      const bary = new Map(order.map((id) => {
        const ns = neighbours(id);
        return [id, level(ns.length === 0 ? x(id) : ns.reduce((s, n) => s + x(n), 0) / ns.length)] as const;
      }));
      order.sort((a, b) => bary.get(a)! - bary.get(b)! || (a < b ? -1 : a > b ? 1 : 0));
      place(order);
    }
  };
  sweep(['u3', 'u2', 'u1'], (id) => links.filter((k) => k.to === id).map((k) => k.from));
  sweep(['e1', 'e2', 'e3'], (id) => links.filter((k) => k.from === id).map((k) => k.to));

  // The topic band, once the habit rows are fixed: by the mean x of the placed habits each topic names, ties by id; a
  // topic that names no placed habit goes last, by id.
  const placedBy = (t: TopicIn) => [...new Set(t.names.filter((n) => habitById.has(n)))];
  const meanOf = (t: TopicIn): number | null => {
    const hs = placedBy(t);
    return hs.length === 0 ? null : level(hs.reduce((s, h) => s + x(h), 0) / hs.length);
  };
  const means = new Map(topics.map((t) => [t.id, meanOf(t)]));
  const topicOrder = [...topics].sort((a, b) => {
    const ma = means.get(a.id)!;
    const mb = means.get(b.id)!;
    if (ma === null || mb === null) return ma === mb ? byId(a, b) : ma === null ? 1 : -1;
    return ma - mb || byId(a, b);
  });
  place(topicOrder.map((t) => t.id));
  rowsOf.set('t', topicOrder.map((t) => t.id));

  // Layout order, for the lists on each node.
  const rank = new Map<string, number>();
  for (const r of MAP_ROW_ORDER) rowsOf.get(r)!.forEach((id, i) => rank.set(id, MAP_ROW_ORDER.indexOf(r) * 1e6 + i));
  const inLayout = (a: string, b: string) => rank.get(a)! - rank.get(b)!;
  const topicsOf = new Map<string, string[]>();
  for (const t of topicOrder) for (const h of placedBy(t)) topicsOf.set(h, [...(topicsOf.get(h) ?? []), t.id]);

  // Each band is wrapped onto as many lines as it needs within MAP_WIDTH: NODES_PER_LINE to a line, in columns that every line
  // shares, so a band reads left to right and then line by line. A band holds at least one line, so every band can be labelled.
  const nodes: MapNode[] = [];
  const bands: MapBand[] = [];
  let top = MAP_PAD;
  for (const r of MAP_ROW_ORDER) {
    const order = rowsOf.get(r)!;
    const lines = Math.max(1, Math.ceil(order.length / NODES_PER_LINE));
    const height = (lines - 1) * LINE_PITCH + NODE_H;
    bands.push({ row: r, y: top, height, lines });
    order.forEach((id, i) => {
      const cx = ((i % NODES_PER_LINE) + 0.5) * (MAP_WIDTH / NODES_PER_LINE);
      const cy = top + Math.floor(i / NODES_PER_LINE) * LINE_PITCH + NODE_H / 2;
      const h = habitById.get(id);
      if (h) {
        nodes.push({ id, kind: 'habit', name: h.name, row: r, x: cx, y: cy, origin: h.origin, modelAdditions: h.modelAdditions, topics: topicsOf.get(id) ?? [], habits: [], related: [] });
        return;
      }
      const t = topicOrder.find((o) => o.id === id)!;
      nodes.push({
        id, kind: 'topic', name: t.name, row: r, x: cx, y: cy, origin: t.origin, modelAdditions: t.modelAdditions, topics: [],
        habits: placedBy(t).sort(inLayout),
        related: [...new Set(t.names.filter((n) => n !== id && topicIds.has(n)))].sort(inLayout),
      });
    });
    top += height + BAND_GAP;
  }
  return { width: MAP_WIDTH, height: top - BAND_GAP + MAP_PAD, bands, nodes, links };
}
