// A triage's evidence that no longer stands leaves the habit map (Task 21): an issue removed (finding A3), or a call cleared or its
// reason emptied since it was counted (Task 12 minor). Pure.
import { applyTriage, pruneTriage, triageSession } from './evidence';
import { TRIAGE } from './triage-test-kit';
import type { Triage } from './types';

const sessionsOf = (records: ReturnType<typeof applyTriage>) => records.flatMap((r) => r.evidence.map((e) => `${r.habit}:${e.sessionId}`));
const CAP_ENTRY = `why-now:${triageSession(TRIAGE.id, 'i1')}`;

test("an issue taken off the list leaves the map: its entry goes, and the record's state is worked out from what is left", () => {
  const before = applyTriage([], TRIAGE);
  expect(sessionsOf(before)).toContain(CAP_ENTRY);
  const removed: Triage = { ...TRIAGE, issues: TRIAGE.issues.filter((i) => i.id !== 'i1'), order: ['i2'] };
  const after = pruneTriage(before, removed);
  expect(sessionsOf(after)).not.toContain(CAP_ENTRY);
  expect(after.find((r) => r.habit === 'why-now')).toMatchObject({ evidence: [], state: 'met' });
  // And applyTriage on the triage as it now stands does not bring it back.
  expect(sessionsOf(applyTriage(before, removed))).not.toContain(CAP_ENTRY);
}); // fails if applyTriage keeps entries for issues no longer on the list

test('a call cleared, or its reason emptied, since it was counted leaves the map too; a call still standing stays', () => {
  const before = applyTriage([], TRIAGE);
  const cleared: Triage = { ...TRIAGE, issues: TRIAGE.issues.map((i) => (i.id === 'i1' ? { ...i, reason: '  ' } : i)) };
  expect(sessionsOf(applyTriage(before, cleared))).not.toContain(CAP_ENTRY);
  expect(sessionsOf(applyTriage(before, TRIAGE))).toContain(CAP_ENTRY);
});

test("another scenario's evidence, and a taught-back state, are left as they were", () => {
  const other = { sessionId: 's-1', scenarioId: 'seed-1', at: 1, outcome: 'unaided' as const, help: [], quote: 'x' };
  const records = applyTriage([{ habit: 'why-now', state: 'taught_back', evidence: [other] }], TRIAGE);
  const removed: Triage = { ...TRIAGE, issues: [], order: [] };
  expect(pruneTriage(records, removed)).toEqual([{ habit: 'why-now', state: 'taught_back', evidence: [other] }]);
});
