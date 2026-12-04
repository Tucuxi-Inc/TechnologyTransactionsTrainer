// A test helper: a catalog built from raw content as the app's own build builds one (a compact entry per
// card, the sample's cards held from the start), with a fetchCard the test can watch and break. Tests only.
import { buildCatalog, type Catalog } from '@/content/catalog';
import { compactOf, sampleCardIds } from '@/content/compact';
import type { RawContent } from '@/content/load';
import { CardSchema } from '@/content/schema';

export interface RawCatalog {
  catalog: Catalog;
  /** Every file fetchCard was asked for, in order. */
  fetched: string[];
}

/** The file each card is kept in. */
export const fileOf = (id: string) => `${id}.json`;

/**
 * `fetchCard` answers a file with a copy of the raw card it holds; `fetchCard` given here may replace it,
 * and is handed the default to fall back on.
 */
export function catalogFromRaw(
  raw: RawContent,
  fetchCard?: (file: string, fallback: (file: string) => Promise<unknown>) => Promise<unknown>,
): RawCatalog {
  const byFile = new Map(raw.cards.map((c) => [fileOf((c as { id: string }).id), c]));
  const fetched: string[] = [];
  const plain = async (file: string) => {
    const c = byFile.get(file);
    if (c === undefined) throw new Error(`no file ${file}`);
    return JSON.parse(JSON.stringify(c));
  };
  const sample = new Set(sampleCardIds(raw.scenarios));
  const catalog = buildCatalog({
    compact: raw.cards.map((c) => {
      const card = CardSchema.parse(c);
      return compactOf(card, fileOf(card.id));
    }),
    scenarios: raw.scenarios,
    order: raw.order,
    eager: raw.cards.filter((c) => sample.has((c as { id: string }).id)),
    fetchCard: (file) => {
      fetched.push(file);
      return fetchCard ? fetchCard(file, plain) : plain(file);
    },
  });
  return { catalog, fetched };
}
