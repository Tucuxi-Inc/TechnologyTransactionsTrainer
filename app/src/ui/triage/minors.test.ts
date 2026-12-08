// Task 21's fix wave, two small device checks (Task 17 and Task 12 minors): a section number is held by its text only when the text
// starts with that number itself, not with a longer clause number that begins with it; and a habit's quote is never cut through a
// surrogate pair.
import { applyTriage, cutWhole } from '@/engine/triage/evidence';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { numberApart } from './DocumentView';

test('a section numbered "9" whose text starts "9.2 Fees" does not hold its own number: the number is shown apart', () => {
  expect(numberApart({ number: '9', text: '9.2 Fees are due monthly.' })).toBe(true);
  expect(numberApart({ number: '9', text: '9. Fees are due monthly.' })).toBe(false);
  expect(numberApart({ number: '9', text: '9 Fees are due monthly.' })).toBe(false);
  expect(numberApart({ number: '9.2', text: '9.2 Fees are due monthly.' })).toBe(false);
  expect(numberApart({ number: '9', text: '91 days' })).toBe(true);
}); // fails if "9" is taken as present in "9.2"

test('a quote is cut short of a surrogate pair it would split, and kept whole otherwise', () => {
  const pair = '\u{1F600}';
  expect(cutWhole(`${'a'.repeat(199)}${pair}`, 200)).toBe('a'.repeat(199));
  expect(cutWhole(`${'a'.repeat(198)}${pair}`, 200)).toBe(`${'a'.repeat(198)}${pair}`);
  expect(cutWhole('short', 200)).toBe('short');
  // Through the evidence a triage writes: no lone half at the end.
  const reason = `${'a'.repeat(199)}${pair} and more`;
  const t: Triage = { ...TRIAGE, issues: TRIAGE.issues.map((i) => (i.call !== null ? { ...i, reason } : i)) };
  const quotes = applyTriage([], t).flatMap((r) => r.evidence.map((e) => e.quote));
  expect(quotes.length).toBeGreaterThan(0);
  for (const q of quotes) expect(q).toBe('a'.repeat(199));
}); // fails if the cut splits the pair
