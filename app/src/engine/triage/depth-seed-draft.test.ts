// The depth seed of a draft's fight or trade carries the learner's ask and fallback, with a draft's own labels (Task 21, finding A9);
// and every fixed label the seed uses by name is there (Task 19 minor: a missing one would read "undefined").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEPTH_SEED_LABELS, depthSeed } from './depth';
import { PRODUCT_TRIAGE, TRIAGE } from './triage-test-kit';

test("a draft's trade carries what the learner would ask the other side for and settle for, under a draft's labels", () => {
  const cap = TRIAGE.issues[0];
  expect(cap.call).toBe('trade');
  const seed = depthSeed(TRIAGE, cap.id);
  expect(seed).toContain(`${DEPTH_SEED_LABELS['draft.ask']} ${cap.ask}`);
  expect(seed).toContain(`${DEPTH_SEED_LABELS['draft.fallback']} ${cap.fallback}`);
  // Not the product's wording.
  expect(seed).not.toContain(DEPTH_SEED_LABELS.ask);
  expect(seed).not.toContain(DEPTH_SEED_LABELS.fallback);
}); // fails if callParts carries the ask and fallback for the product lens only

test('a draft issue accepted or let go carries no ask or fallback, and a product issue keeps its own labels', () => {
  const accepted = { ...TRIAGE, issues: TRIAGE.issues.map((i) => (i.id === 'i1' ? { ...i, call: 'accept' as const } : i)) };
  expect(depthSeed(accepted, 'i1')).not.toContain(DEPTH_SEED_LABELS['draft.ask']);
  const product = PRODUCT_TRIAGE.issues.find((i) => i.ask.trim() !== '');
  if (product) expect(depthSeed(PRODUCT_TRIAGE, product.id)).toContain(`${DEPTH_SEED_LABELS.ask} ${product.ask}`);
});

test('every fixed label depth.ts reads by name is in DEPTH_SEED_LABELS, and is words', () => {
  const src = readFileSync(join(import.meta.dirname, 'depth.ts'), 'utf8');
  const named = [...src.matchAll(/L\['([a-zA-Z.]+)'\]|L\.([a-zA-Z]+)\b/g)].map((m) => m[1] ?? m[2]);
  expect(named).toEqual(expect.arrayContaining(['side.label', 'audience.label', 'sector.label', 'stage.label', 'call.label', 'draft.ask']));
  const missing = named.filter((k) => typeof DEPTH_SEED_LABELS[k] !== 'string' || DEPTH_SEED_LABELS[k].trim() === '');
  expect(missing).toEqual([]);
}); // fails if a label read by name (a *.label key, say) is taken out of DEPTH_SEED_LABELS
