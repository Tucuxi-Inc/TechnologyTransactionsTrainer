// The index the app's own build serves at start (vite-card-index.ts).
declare module 'virtual:ttt-card-index' {
  import type { CompactCard } from '@/content/compact';
  /** One compact entry per card in cards/ (never _order.json or orchestration.json). */
  export const compact: CompactCard[];
  /** The full cards the sample scenario names, raw: held from the start so the sample needs no fetch. */
  export const eager: unknown[];
  /** The trigger marks of cards/orchestration.json, when it is there and passes its check; {} otherwise. Nothing else of that file. */
  export const marks: import('@/content/marks').TriggerMarks;
  /** The depth index of cards/orchestration.json (ids, tags, whose call; no text), packed, when it is there and passes its check; {} otherwise. unpackDepth reads it. */
  export const packedDepth: import('@/content/depth').PackedDepth;
  /** By habit card id: a dynamic import of that habit's depth statements (module id encoded), each its own chunk. {} when the index is. */
  export const depthBodies: Record<string, () => Promise<{ default: Record<string, import('@/content/depth').DepthProse> }>>;
  /** By card id: a mark of the card's content in this build (its body and its depth statements, hashed); the same content gives the same mark in every build. */
  export const stamps: Record<string, string>;
  /** The tests' frozen content's depth index and prose, for the end-to-end build only; a normal build never references them. */
  export const testDepth: import('@/content/depth').DepthIndex;
  export const testDepthProse: import('@/content/depth').DepthProseByHabit;
}
