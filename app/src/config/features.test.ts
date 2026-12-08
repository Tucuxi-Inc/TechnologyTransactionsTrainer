import { expect, test } from 'vitest';
import { TRIAGE_ENABLED } from './features';

test('TRIAGE_ENABLED is false under vitest, where no VITE_TTT_TRIAGE is set', () => {
  expect(import.meta.env.VITE_TTT_TRIAGE).toBeUndefined();
  expect(TRIAGE_ENABLED).toBe(false);
});
