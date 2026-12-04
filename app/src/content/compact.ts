// What selection reads of a card, and nothing else. The app's Vite plugin (vite-card-index.ts) builds the
// index at start with compactOf, and the loader indexes a full card through it too, so "what selection
// reads" is defined here once. It imports nothing but types, so the Vite config can bundle it.
import type { Card, Provenance } from './schema.ts';

export interface CompactCard {
  id: string;
  kind: 'habit' | 'topic';
  name: string;
  /** The card's file name in cards/. */
  file: string;
  provenance: Provenance;
  /** Present, and true, only on a sample-only card (schema.ts): selection leaves it out. Absent otherwise. */
  sample_only?: true;
  // habit
  layer?: 'expert' | 'universal';
  tier?: 1 | 2 | 3;
  depth?: 'map' | 'teaching';
  one_line?: string;
  when_to_use?: string[];
  when_not?: string[];
  tags?: string[];
  criteria?: { id: string }[];
  links: { comes_after?: string[]; works_with: string[]; general_moves?: { card: string; reviewed: boolean }[] };
  // topic
  what_it_is?: string;
  what_to_ask?: string[];
}

/** The lead's teaching order, in cards/: never a card. */
export const ORDER_FILE = '_order.json';
/** The expert's orchestration file, in cards/: never a card. The app takes only its trigger marks, at build time (trigger-marks.ts). */
export const ORCHESTRATION_FILE = 'orchestration.json';
/** True for a file name in cards/ that holds a card: a .json file that is neither the order file nor the orchestration file. */
export const isCardFile = (name: string): boolean => name.endsWith('.json') && name !== ORDER_FILE && name !== ORCHESTRATION_FILE;

/** What may be taught: a teaching-depth habit card that is not sample-only. */
export const isTeaching = (c: CompactCard | undefined): boolean => c?.kind === 'habit' && c.depth === 'teaching' && c.sample_only !== true;

export function compactOf(card: Card, file: string): CompactCard {
  const { id, name, provenance } = card;
  // Only when set, so the index of a card without the flag is what it was before the flag existed.
  const flag = card.sample_only === true ? { sample_only: true as const } : {};
  if (card.kind === 'topic') {
    return {
      id, kind: 'topic', name, file, provenance, ...flag,
      what_it_is: card.what_it_is,
      what_to_ask: [...card.what_to_ask],
      links: { works_with: [...card.links.works_with] },
    };
  }
  return {
    id, kind: 'habit', name, file, provenance, ...flag,
    layer: card.layer,
    tier: card.tier,
    depth: card.depth,
    one_line: card.one_line,
    when_to_use: [...card.when_to_use],
    when_not: [...card.when_not],
    tags: [...card.tags],
    criteria: card.criteria.map((c) => ({ id: c.id })),
    links: {
      comes_after: [...card.links.comes_after],
      works_with: [...card.links.works_with],
      general_moves: card.links.general_moves.map((m) => ({ card: m.card, reviewed: m.reviewed })),
    },
  };
}

/** The ids of the cards a scenario names: its points' habits, then its topics, each once. */
export function cardIdsOf(s: { points: { habit: string }[]; topics: string[] }): string[] {
  return [...new Set([...s.points.map((p) => p.habit), ...s.topics])];
}

/**
 * The ids of the cards the sample scenario names, from raw scenarios (nothing here is validated): the
 * cards held from the start, so the sample needs no fetch. Empty when no scenario carries a sample.
 */
export function sampleCardIds(scenarios: unknown[]): string[] {
  const sample = scenarios.find((s) => (s as { sample?: unknown } | null)?.sample) as
    | { points?: { habit: string }[]; topics?: string[] }
    | undefined;
  if (!sample) return [];
  return cardIdsOf({ points: Array.isArray(sample.points) ? sample.points : [], topics: Array.isArray(sample.topics) ? sample.topics : [] });
}
