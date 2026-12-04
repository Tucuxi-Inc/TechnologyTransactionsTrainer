// A test helper: a catalog over the frozen content as the app's own build makes one for a page (lazy bodies and depth statements,
// the sample's cards held from the start, a mark per card), with fetches the test can watch, and the network the test can take
// away. Tests only.
import { buildCatalog, type Catalog } from '@/content/catalog';
import { compactOf, sampleCardIds } from '@/content/compact';
import type { DepthIndex } from '@/content/depth';
import { CardSchema } from '@/content/schema';
import { rawTestContent, testDepth } from '@/test-content';
import { fileOf } from './raw-catalog';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

/**
 * `offline`: every fetch rejects, as with no network. `marks`: the marks of the ids given, changed (an app update that changed
 * those cards). `stamped: false`: the build gives no card a mark. `fetched` lists every card file and `depth:<habit>` asked for.
 */
export function pageCatalog(
  opts: { offline?: boolean; marks?: Record<string, string>; stamped?: boolean; /** Keys added to every body, fetched or held from the start. */ extra?: Record<string, unknown> } = {},
): { catalog: Catalog; fetched: string[]; index: DepthIndex } {
  const raw = rawTestContent();
  const { index, prose } = testDepth();
  const fetched: string[] = [];
  const sample = new Set(sampleCardIds(raw.scenarios));
  const ids = raw.cards.map((c) => (c as { id: string }).id);
  const stamps = opts.stamped === false ? undefined : Object.fromEntries(ids.map((id) => [id, opts.marks?.[id] ?? `mark-of-${id}`]));
  const catalog = buildCatalog({
    compact: raw.cards.map((c) => compactOf(CardSchema.parse(c), fileOf((c as { id: string }).id))),
    scenarios: raw.scenarios,
    eager: raw.cards.filter((c) => sample.has((c as { id: string }).id)).map((c) => ({ ...(c as object), ...opts.extra })),
    fetchCard: async (file) => {
      fetched.push(file);
      if (opts.offline) throw new TypeError('Failed to fetch');
      return { ...clone(raw.cards.find((c) => fileOf((c as { id: string }).id) === file) as object), ...opts.extra };
    },
    depth: index,
    fetchDepth: async (habit) => {
      fetched.push(`depth:${habit}`);
      if (opts.offline) throw new TypeError('Failed to fetch');
      return clone(prose[habit]);
    },
    stamps,
  });
  return { catalog, fetched, index };
}
