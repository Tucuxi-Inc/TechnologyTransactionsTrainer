// The end-to-end pin `withoutLessOrAsk` (e2e/helpers.ts) keeps a written plan free of a "do less" point and of the neutral
// question by moving every draw of the page to DRAW_FLOOR or above. That holds only while every rate it holds off is at most the
// floor: this says so by name, where a raised rate would otherwise show up as an end-to-end flow timing out at random.
import { describe, expect, test } from 'vitest';
import { ORCHESTRATION } from '@/config/thresholds';
import { DRAW_FLOOR } from '../../e2e/draw-floor';

describe('the end-to-end pin', () => {
  test('every rate the end-to-end pin holds off is at or under its floor', () => {
    const rates = { ...Object.fromEntries(Object.entries(ORCHESTRATION.lessRate).map(([level, r]) => [`lessRate.${level}`, r])), askOnFullRate: ORCHESTRATION.askOnFullRate };
    expect(Object.keys(rates).sort()).toEqual(['askOnFullRate', 'lessRate.guided', 'lessRate.independent', 'lessRate.supported']);
    for (const [name, rate] of Object.entries(rates)) expect(rate, `${name} is above the pin's floor ${DRAW_FLOOR}: withoutLessOrAsk (e2e/helpers.ts) no longer holds it off`).toBeLessThanOrEqual(DRAW_FLOOR);
    expect(DRAW_FLOOR).toBeGreaterThan(0);
    expect(DRAW_FLOOR).toBeLessThan(1);
  });
});
