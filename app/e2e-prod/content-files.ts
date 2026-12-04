// The content beside the app, read from disk for the production-build tests: no Playwright here, so a unit test can hold
// the listing to the app's own rule. A card file is a .json file in cards/ that is neither the order file nor the
// orchestration file: the rule of isCardFile in src/content/compact.ts, which the unit test compares this with.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const NOT_CARDS = new Set(['_order.json', 'orchestration.json']);

/** Every card in `content`/cards, or every scenario in `content`/scenarios, parsed, in file-name order. */
export function contentJson(content: string, dir: 'cards' | 'scenarios'): unknown[] {
  return readdirSync(join(content, dir))
    .filter((n) => n.endsWith('.json') && !(dir === 'cards' && NOT_CARDS.has(n)))
    .sort()
    .map((n) => JSON.parse(readFileSync(join(content, dir, n), 'utf8')));
}
