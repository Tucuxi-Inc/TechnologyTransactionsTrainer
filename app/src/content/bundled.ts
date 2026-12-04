// The app's own catalog. The index (a compact entry per card, and the full cards the sample names) comes
// from the build itself, through the plugin in vite-card-index.ts; every other card's body is its own
// chunk, fetched from the app's own origin when a session first uses it, and so are a habit's depth statements: the index
// holds their ids and tags only.
import { compact, depthBodies, eager, marks, packedDepth, stamps, testDepth, testDepthProse } from 'virtual:ttt-card-index';
import { buildCatalog, catalogOf } from '@/content/catalog';
import type { Catalog } from '@/content/catalog';
import { loadContent, rawFromModules } from '@/content/load';
import { unpackDepth } from '@/content/depth';
import type { DepthIndex } from '@/content/depth';
import { rawTestContent } from '@/test-content/raw';

let made: Catalog | null = null;

/** Built once per page, so a body fetched once is kept for the life of the page. */
export function bundledCatalog(): Catalog {
  if (made) return made;
  // The end-to-end build runs on the tests' frozen content, everything loaded. Inside the flag, so a
  // normal build carries none of it (scripts/check-bundle.mjs fails if it does).
  // Its depth index and statements are the ones the build made of the frozen orchestration file (no run-time module reads it).
  if (import.meta.env.VITE_E2E === '1') return (made = catalogOf(loadContent(rawTestContent(), { depth: testDepth, depthProse: testDepthProse })));
  const scenarios = import.meta.glob('../../../scenarios/*.json', { eager: true, import: 'default' });
  const order = import.meta.glob('../../../cards/_order.json', { eager: true, import: 'default' });
  // Lazy: one chunk per card, none of it in the entry chunk. Neither the order file nor the orchestration file is a card,
  // and the orchestration file is never in the build: its trigger marks come with the index.
  const bodies = import.meta.glob(['../../../cards/*.json', '!../../../cards/_order.json', '!../../../cards/orchestration.json'], { import: 'default' });
  const byFile = new Map(Object.entries(bodies).map(([path, get]) => [path.split('/').pop()!, get]));
  const raw = rawFromModules({}, scenarios, order);
  // Unpacked once. A packed index this app cannot read is not guessed at: no index, and the app runs as it did without one.
  let depth: DepthIndex = {};
  try {
    depth = unpackDepth(packedDepth);
  } catch (e) {
    console.warn(String((e as Error).message));
  }
  made = buildCatalog({
    compact,
    eager,
    scenarios: raw.scenarios,
    order: raw.order,
    marks,
    depth,
    stamps,
    // Lazy: one chunk per habit, none of it in the entry chunk.
    fetchDepth: (habit) => (Object.hasOwn(depthBodies, habit) ? depthBodies[habit]().then((m) => m.default) : Promise.reject(new Error(`No depth statements for ${habit} in this build`))),
    fetchCard: (file) => {
      const get = byFile.get(file);
      return get ? get() : Promise.reject(new Error(`No card file ${file} in this build`));
    },
  });
  return made;
}
