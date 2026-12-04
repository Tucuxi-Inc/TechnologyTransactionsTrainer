// The frozen content's raw form, for the app's tests and its end-to-end build (content/load.ts reads it
// only under VITE_E2E). It imports nothing from content/load.ts but a type, so there is no import cycle.
// Top level holds only imports, constants and function declarations: nothing runs on import.
//
// The JSON beside this file is a frozen copy of the drafts the tests were written against. Never change
// its content. When the card or scenario format gains a required field, make the same format edit here
// and in the public cards/ and scenarios/ files.
import type { RawContent } from '@/content/load';

/** In any bundle that includes this module; scripts/check-bundle.mjs fails a production dist/ that holds it. */
export const TEST_CONTENT_MARKER = 'ttt-test-content-7f3a';

export function rawTestContent(): RawContent {
  const cards = import.meta.glob('./cards/*.json', { eager: true, import: 'default' });
  const scenarios = import.meta.glob('./scenarios/*.json', { eager: true, import: 'default' });
  const raw = { cards: Object.values(cards), scenarios: Object.values(scenarios) };
  if (raw.cards.length === 0 || raw.scenarios.length === 0) throw new Error(`${TEST_CONTENT_MARKER}: the frozen test content is missing`);
  return raw;
}

/**
 * The frozen content's orchestration file (./orchestration.json): made-up depth statements on the test cards, no pattern and
 * no trigger mark. Raw: the unit tests build its index with depthFrom (testContent() does), and the end-to-end build is given
 * the index the build made of it (vite-card-index.ts), since no run-time module may read it with the schema.
 */
export function rawTestOrchestration(): unknown {
  const found = Object.values(import.meta.glob('./orchestration.json', { eager: true, import: 'default' }));
  if (found.length !== 1) throw new Error(`${TEST_CONTENT_MARKER}: the frozen test orchestration file is missing`);
  return found[0];
}
