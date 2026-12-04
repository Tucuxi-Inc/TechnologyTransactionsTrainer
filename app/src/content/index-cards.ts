import type { CompactCard } from '@/content/compact';

/**
 * The selection index: the only view of the cards the picker and the own-scenario short list use.
 * Built once when the content or the catalog loads, from each card's compact form (compactOf) alone:
 * no card body, no network, no model. Pure functions.
 */
export interface IndexEntry {
  id: string;
  layer: 'expert' | 'universal';
  tier: 1 | 2 | 3;
  /** Its card's links.comes_after, less any sample-only card: what orderChain reads. */
  comesAfter: readonly string[];
  /** Stems of name, one_line, when_to_use and tags. */
  words: ReadonlySet<string>;
  /** Stems of when_not. */
  notWords: ReadonlySet<string>;
  /**
   * Teachable habit ids directly linked to it, always in both directions: named in its comes_after or
   * works_with (or naming it there), or named by one of its general moves (or naming it in one). Cards
   * that only share a general move are not linked: see sharedMoves().
   */
  linked: ReadonlySet<string>;
  /** For an expert card, the ids its general moves name, teachable or not but never sample-only; for a universal card, its own id. */
  moves: ReadonlySet<string>;
  /** Topic card ids whose works_with names it, never a sample-only topic. */
  topics: ReadonlySet<string>;
}

export interface CardIndex {
  /** Every teachable card, in order(). */
  entries: IndexEntry[];
  /**
   * log(number of entries / entries holding the word); 0 for a word none holds. An entry holds a word
   * when the word is in its trigger words or in its "when not" words, so a word found only in "when not"
   * texts still weighs something and the "when not" penalty can apply to it.
   */
  weight(word: string): number;
  /** Lower case, words of four letters or more, the stop list removed, first six letters. */
  stems(text: string): string[];
  /** How well an entry answers a query of stems; "when not" words count against it at `notWeight`. */
  relevance(entry: IndexEntry, query: Iterable<string>, notWeight?: number): number;
  /**
   * How much two entries share a general move, discounted by how many entries hold it: over the moves in
   * both, the largest 1 - log(k) / log(N), k the entries holding that move and N the entries. 0 when they
   * share none, when N < 2, or when a is b. A rare move is a strong signal; a popular one a weak one.
   */
  sharedMoves(a: IndexEntry, b: IndexEntry): number;
}

/** Words too common to tell one card from another. Only words of four letters or more matter to stems(). */
export const STOP_WORDS: ReadonlySet<string> = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'if', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'is', 'it', 'be', 'as',
  'about', 'above', 'after', 'again', 'against', 'also', 'among', 'been', 'before', 'being', 'below', 'between',
  'both', 'could', 'does', 'doing', 'done', 'down', 'during', 'each', 'even', 'every', 'from', 'have', 'having',
  'here', 'into', 'itself', 'just', 'many', 'might', 'more', 'most', 'much', 'must', 'onto', 'only', 'other',
  'ours', 'over', 'same', 'shall', 'should', 'some', 'such', 'than', 'that', 'their', 'theirs', 'them',
  'themselves', 'then', 'there', 'these', 'they', 'this', 'those', 'through', 'under', 'until', 'upon', 'very',
  'were', 'what', 'when', 'where', 'whether', 'which', 'while', 'whom', 'whose', 'will', 'with', 'within',
  'without', 'would', 'your', 'yours', 'yourself',
]);

export function stems(text: string): string[] {
  // Accents folded first, so "café" and "cafe" are one stem and an accented letter never splits a word.
  return (text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[a-z]+/g) ?? [])
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w))
    .map((w) => w.slice(0, 6));
}

const stemSet = (texts: string[]) => new Set(texts.flatMap(stems));

/** The relevance rule, with the "when not" weight a parameter. */
export function relevanceOf(weight: (w: string) => number, entry: IndexEntry, query: Iterable<string>, notWeight = 0.5): number {
  if (entry.words.size === 0) return 0;
  const distinct = new Set(query);
  const sumIn = (set: ReadonlySet<string>) => {
    let sum = 0;
    for (const w of distinct) if (set.has(w)) sum += weight(w);
    return sum;
  };
  const shared = sumIn(entry.words) / Math.sqrt(entry.words.size);
  const against = entry.notWords.size === 0 ? 0 : sumIn(entry.notWords) / Math.sqrt(entry.notWords.size);
  return shared - notWeight * against;
}

/**
 * `teachable` in order (teaching-depth habit cards, compacted); `all` is every card, compacted, for the
 * topic cards that name a habit. A word is held by an entry when it is among its words or its "when not"
 * words. A sample-only card (marked in `all`, or named in `sampleOnly` when `all` is not the whole set) is
 * never followed: it is no link, no general move and no topic of any entry.
 */
export function buildIndex(teachable: CompactCard[], all: Iterable<CompactCard>, sampleOnly: Iterable<string> = []): CardIndex {
  for (const c of teachable) if (c.kind !== 'habit') throw new Error(`Card ${c.id} is not a habit card and cannot be indexed as one`);
  const cards = [...all];
  const skipped = new Set([...sampleOnly, ...cards.filter((c) => c.sample_only === true).map((c) => c.id)]);
  const after = (c: CompactCard) => c.links.comes_after ?? [];
  const moveIds = (c: CompactCard) => (c.links.general_moves ?? []).map((m) => m.card).filter((id) => !skipped.has(id));
  const ids = new Set(teachable.map((c) => c.id));
  const linked = new Map(teachable.map((c) => [c.id, new Set<string>()]));
  const link = (a: string, b: string) => {
    if (a === b || !ids.has(a) || !ids.has(b)) return;
    linked.get(a)!.add(b);
    linked.get(b)!.add(a);
  };
  for (const c of teachable) {
    for (const other of [...after(c), ...c.links.works_with]) link(c.id, other);
    // The cross-map: an expert card and the universal card its general move names (when both are teachable).
    for (const m of moveIds(c)) link(c.id, m);
  }

  const topics = new Map(teachable.map((c) => [c.id, new Set<string>()]));
  for (const c of cards) {
    if (c.kind !== 'topic' || skipped.has(c.id)) continue;
    for (const id of c.links.works_with) topics.get(id)?.add(c.id);
  }

  const entries: IndexEntry[] = teachable.map((c) => ({
    id: c.id,
    layer: c.layer!,
    tier: c.tier!,
    comesAfter: after(c).filter((id) => !skipped.has(id)),
    words: stemSet([c.name, c.one_line ?? '', ...(c.when_to_use ?? []), ...(c.tags ?? [])]),
    notWords: stemSet(c.when_not ?? []),
    linked: linked.get(c.id)!,
    topics: topics.get(c.id)!,
    moves: new Set(c.layer === 'universal' ? [c.id] : moveIds(c)),
  }));

  const held = new Map<string, number>();
  for (const e of entries) for (const w of new Set([...e.words, ...e.notWords])) held.set(w, (held.get(w) ?? 0) + 1);
  const weight = (word: string) => {
    const n = held.get(word);
    return n ? Math.log(entries.length / n) : 0;
  };

  const holders = new Map<string, number>();
  for (const e of entries) for (const m of e.moves) holders.set(m, (holders.get(m) ?? 0) + 1);
  const sharedMoves = (a: IndexEntry, b: IndexEntry) => {
    const n = entries.length;
    if (a === b || a.id === b.id || n < 2) return 0;
    let best = 0;
    for (const m of a.moves) if (b.moves.has(m)) best = Math.max(best, 1 - Math.log(holders.get(m) ?? 1) / Math.log(n));
    return best;
  };

  return {
    entries,
    sharedMoves,
    weight,
    stems,
    relevance: (entry, query, notWeight = 0.5) => relevanceOf(weight, entry, query, notWeight),
  };
}
