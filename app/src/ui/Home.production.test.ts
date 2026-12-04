// What Home offers a new learner on the production build's own catalog (the real cards and scenarios, not the tests'
// frozen content): no reviewed scenario at any level, so a real learner's first scenario is written, and so is their
// second. The end-to-end specs are written for that (e2e/dynamic.spec.ts, "at a level with no seed …" and "a second
// written scenario …"). The day a reviewed scenario is offered again, this fails, and those specs are to be revisited.
import { bundledCatalog } from '@/content/bundled';
import type { Level } from '@/content/schema';
import { offeredSeeds, pickLookAlike, pickNext } from '@/engine/picker';
import { LEVEL_FOR } from '@/engine/sample';

const LEVELS: Level[] = ['guided', 'supported', 'independent'];

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

test.each(LEVELS)('at %s, the production catalog offers a new learner no reviewed scenario, on Home or on the writing screen', (level) => {
  const catalog = bundledCatalog();
  expect(catalog.seeds(level).map((s) => s.id)).toEqual([]);
  // Writing's "Do a reviewed scenario again" looks here, borrowing another level's when its own has none.
  expect(offeredSeeds(catalog, level).seeds.map((s) => s.id)).toEqual([]);
  for (let i = 1; i <= 25; i++) {
    // Home's door: the first press and the second (after a first scenario finished) both write.
    expect(pickNext({ content: catalog, level, habits: [], finished: [], rng: seeded(i) })?.source).toBe('generate');
    expect(pickNext({ content: catalog, level, habits: [], finished: ['g-first'], rng: seeded(100 + i) })?.source).toBe('generate');
    expect(pickLookAlike({ content: catalog, level, habits: [], finished: [], rng: seeded(200 + i) })).toBeNull();
  }
});

test('every starting point maps to one of those levels', () => {
  expect(new Set(Object.values(LEVEL_FOR)).size).toBeGreaterThan(0);
  for (const level of Object.values(LEVEL_FOR)) expect(LEVELS).toContain(level);
});
