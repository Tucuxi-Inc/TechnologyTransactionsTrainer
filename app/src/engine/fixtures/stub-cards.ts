// A test helper: invented, neutral cards in any number, for the picker's tests. Imported by tests only.
import { loadContent } from '@/content/load';
import type { Content, RawContent } from '@/content/load';
import { rawTestContent } from '@/test-content';

/** A small seeded generator: 0 <= n < 1, the same sequence for the same seed. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Plain words with distinct stems (first six letters). Drawn with weights falling by rank, so the first
 * few are common across the set and the last ones rare.
 */
const POOL = [
  'amber', 'basket', 'candle', 'desert', 'engine', 'falcon', 'garden', 'hammer', 'island', 'jacket',
  'kettle', 'ladder', 'marble', 'needle', 'orchard', 'pebble', 'quarry', 'ribbon', 'saddle', 'timber',
  'umbrella', 'valley', 'wagon', 'yarrow', 'zephyr', 'anchor', 'bridge', 'copper', 'dolphin', 'ember',
  'feather', 'glacier', 'harvest', 'ivory', 'jungle', 'kernel', 'lagoon', 'meadow', 'nectar', 'oyster',
  'parcel', 'quiver', 'raven', 'silver', 'tunnel', 'velvet', 'willow', 'beacon', 'cobble', 'drizzle',
  'fountain', 'granite', 'hollow', 'indigo', 'juniper', 'lantern', 'mantle', 'nutmeg', 'pepper', 'river',
];

export interface HabitSpec {
  id: string;
  layer?: 'expert' | 'universal';
  tier?: 1 | 2 | 3;
  depth?: 'teaching' | 'map';
  /** Trigger words: they go into name, one line, when to use and tags. */
  words: string[];
  /** "When not" words. */
  notWords?: string[];
  worksWith?: string[];
  comesAfter?: string[];
  /** Ids of universal-layer cards its general moves name (expert-layer cards only). */
  moves?: string[];
  criteria?: number;
}

/** One valid habit card from a spec. Its only stemmed words are the spec's words. */
export function habitCard(s: HabitSpec) {
  const [a, b = a, ...rest] = s.words;
  const criteria = Array.from({ length: s.criteria ?? 2 }, (_, i) => ({
    id: `c${i + 1}`,
    statement: `Asks a plain question ${i + 1}.`,
    nudge: 'Try it once more.',
    smaller_steps: ['Try a smaller one.'],
    reasoning: 'It helps to ask.',
  }));
  return {
    id: s.id,
    kind: 'habit',
    name: `${a} ${b}`,
    layer: s.layer ?? 'expert',
    tier: s.tier ?? 2,
    one_line: s.words.join(', ') + '.',
    tags: rest,
    when_to_use: [`${a} and ${b}.`],
    when_not: [(s.notWords ?? []).join(', ') || 'no.'],
    key_ideas: ['One idea.', 'Two ideas.'],
    misconceptions: ['A misreading.'],
    criteria: s.depth === 'map' ? [] : criteria,
    question_stems: { what: ['What is it?'] },
    pitfalls: [],
    levels: { novice: 'Begins.', competent: 'Goes on.', expert: 'Goes far.' },
    examples: [],
    links: { comes_after: s.comesAfter ?? [], works_with: s.worksWith ?? [], general_moves: (s.moves ?? []).map((card) => ({ card, adds: 'It adds a plain step.', reviewed: false })) },
    provenance: { origin: 'model_drafted', reviewed: false, source_skill: 'stub' },
    depth: s.depth ?? 'teaching',
  };
}

export function topicCard(id: string, words: string[], worksWith: string[]) {
  return {
    id,
    kind: 'topic',
    name: words.slice(0, 2).join(' '),
    what_it_is: words.join(', ') + '.',
    why_business_cares: 'It is so.',
    usual_positions: ['One way.', 'The other.'],
    what_to_ask: ['Is it?', 'Why so?'],
    pitfalls: [{ sign: 'A sign.', remedy: 'A remedy.' }],
    check_questions: ['Is it so?'],
    glossary: [{ term: 'term', meaning: 'meaning' }],
    links: { works_with: worksWith },
    provenance: { origin: 'model_drafted', reviewed: false, source_skill: 'stub' },
  };
}

/**
 * n teaching-depth habit cards and n/10 topic cards, the same for the same seed: varied tiers, about a
 * quarter universal, trigger words drawn so some are common and some rare, comes_after and works_with
 * links among them, expert cards' general moves naming universal ones (a few popular, most rare), and topic cards whose works_with names some habits.
 */
export function stubCards(n: number, seed: number): object[] {
  const rng = seeded(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(rng() * list.length)];
  // Weight 1/(rank+1): the first pool words are common, the last ones rare.
  const weights = POOL.map((_, i) => 1 / (i + 1));
  const total = weights.reduce((x, y) => x + y, 0);
  const word = () => {
    let r = rng() * total;
    for (let i = 0; i < POOL.length; i++) if ((r -= weights[i]) < 0) return POOL[i];
    return POOL[POOL.length - 1];
  };
  const words = (k: number) => {
    const out = new Set<string>();
    while (out.size < k) out.add(word());
    return [...out];
  };
  const id = (i: number) => `stub-${String(i).padStart(3, '0')}`;
  const layers = Array.from({ length: n }, () => (rng() < 0.25 ? 'universal' : 'expert') as 'universal' | 'expert');
  const universal = layers.flatMap((l, i) => (l === 'universal' ? [id(i)] : []));
  // A few popular general moves, named by many expert cards; the rest rare.
  const popular = universal.slice(0, 3);
  const moves = () => {
    if (universal.length === 0 || rng() < 0.5) return [];
    return [rng() < 0.3 && popular.length > 0 ? pick(popular) : pick(universal)];
  };
  const cards: object[] = [];
  for (let i = 0; i < n; i++) {
    const others = (k: number, below = n) => {
      const out = new Set<string>();
      for (let t = 0; t < k && below > 0; t++) {
        const j = Math.floor(rng() * below);
        if (j !== i) out.add(id(j));
      }
      return [...out];
    };
    cards.push(
      habitCard({
        id: id(i),
        layer: layers[i],
        moves: layers[i] === 'expert' ? moves() : [],
        tier: pick([1, 2, 3] as const),
        words: words(4 + Math.floor(rng() * 3)),
        notWords: words(2),
        worksWith: others(Math.floor(rng() * 3)),
        comesAfter: others(rng() < 0.4 ? 1 : 0, i),
        criteria: 1 + Math.floor(rng() * 3),
      }),
    );
  }
  for (let j = 0; j < Math.floor(n / 10); j++) {
    const named = new Set<string>();
    const k = 2 + Math.floor(rng() * 3);
    while (named.size < Math.min(k, n)) named.add(id(Math.floor(rng() * n)));
    cards.push(topicCard(`stub-topic-${j}`, words(4), [...named]));
  }
  return cards;
}

/**
 * Content from these cards alone. The loader needs exactly one scenario with a sample: the frozen one,
 * its point moved onto the first teaching-depth habit card here. An optional lead's order gives the set
 * closing habits (closes_with, other_side).
 */
export function stubContent(cards: object[], order?: { habits?: string[]; closes_with?: string | null; other_side?: string | null }): Content {
  return loadContent(stubRaw(cards, order));
}

/** stubContent's raw form: the same cards, the moved sample and the optional order, unloaded. */
export function stubRaw(cards: object[], order?: { habits?: string[]; closes_with?: string | null; other_side?: string | null }): RawContent {
  const host = cards.find((c) => (c as { kind: string; depth?: string }).kind === 'habit' && (c as { depth: string }).depth === 'teaching') as
    | { id: string; criteria: { id: string }[] }
    | undefined;
  if (!host) throw new Error('stubContent needs one teaching-depth habit card');
  const sample = rawTestContent().scenarios.find((s) => (s as { sample?: unknown }).sample) as { points: { habit: string; target: string }[] };
  const moved = { ...sample, points: sample.points.map((p) => ({ ...p, habit: host.id, target: host.criteria[0].id })) };
  return { cards, scenarios: [moved], ...(order ? { order: { habits: [], closes_with: null, other_side: null, ...order } } : {}) };
}
