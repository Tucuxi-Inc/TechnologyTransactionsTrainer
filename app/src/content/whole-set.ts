// The whole bundled set, every card and scenario and the order file, read at once (never the orchestration file): for the suite's
// whole-set test only. The app never imports this (it reads the catalog), and scripts/check-bundle.mjs
// fails a dist/ that holds it.
import { ORDER_FILE, rawFromModules } from '@/content/load';
import type { RawContent } from '@/content/load';

/** In any bundle that includes this module; scripts/check-bundle.mjs fails a dist/ that holds it. */
export const WHOLE_SET_MARKER = 'ttt-whole-set-5c19';

export function wholeSetRaw(): RawContent {
  const cards = import.meta.glob(['../../../cards/*.json', '!../../../cards/_order.json', '!../../../cards/orchestration.json'], { eager: true, import: 'default' });
  const scenarios = import.meta.glob('../../../scenarios/*.json', { eager: true, import: 'default' });
  const order = import.meta.glob('../../../cards/_order.json', { eager: true, import: 'default' });
  const raw = rawFromModules(cards, scenarios, order);
  if (raw.cards.length === 0 || raw.scenarios.length === 0) throw new Error(`${WHOLE_SET_MARKER}: no cards or no scenarios found beside ${ORDER_FILE}`);
  return raw;
}
