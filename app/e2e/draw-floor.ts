/**
 * The floor of the end-to-end pin `withoutLessOrAsk` (helpers.ts): it moves every Math.random of the page into [DRAW_FLOOR, 1).
 * A rate the picker draws against (`rng() < rate`) then never holds when it is at most this floor. A unit test
 * (src/engine/e2e-pin.test.ts) holds every rate the pin relies on to it, so a raised rate fails by name, not as a flaky run.
 */
export const DRAW_FLOOR = 0.5;
