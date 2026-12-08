// A habit's evidence as its panel lists it: one row per piece, newest first, with its scenario's title where the scenario can
// still be read (null where it cannot: the panel says M24, or M85 when the read failed), whether it is the learner's own, how it
// ended, and the quote as kept.
import type { Evidence, HabitRecord } from '@/engine/progress';
import { evidenceRows } from './evidence';

const DAY = 24 * 60 * 60 * 1000;
const ev = (sessionId: string, scenarioId: string, at: number, outcome: Evidence['outcome'], quote: string): Evidence => ({
  sessionId, scenarioId, at, outcome, help: [], quote,
});
const record: HabitRecord = {
  habit: 'stub-h',
  state: 'practised',
  evidence: [
    ev('s-1', 'stub-a', 1 * DAY, 'unaided', 'the first words'),
    ev('s-3', 'stub-own', 3 * DAY, 'with_help', 'the third words'),
    ev('s-2', 'stub-gone', 2 * DAY, null, ''),
    ev('s-4', 'stub-unread', 4 * DAY, 'shown', 'the fourth words'),
  ],
};
const titles = new Map([
  ['stub-a', { title: 'Stub scenario A', own: false }],
  ['stub-own', { title: 'A text of my own', own: true }],
]);

test('rows are newest first, each with its title, own flag, outcome, quote and session', () => {
  expect(evidenceRows(record, titles, new Set(['stub-unread']))).toEqual([
    { at: 4 * DAY, scenarioId: 'stub-unread', title: null, unreadable: true, own: false, outcome: 'shown', quote: 'the fourth words', sessionId: 's-4' },
    { at: 3 * DAY, scenarioId: 'stub-own', title: 'A text of my own', unreadable: false, own: true, outcome: 'with_help', quote: 'the third words', sessionId: 's-3' },
    { at: 2 * DAY, scenarioId: 'stub-gone', title: null, unreadable: false, own: false, outcome: null, quote: '', sessionId: 's-2' },
    { at: 1 * DAY, scenarioId: 'stub-a', title: 'Stub scenario A', unreadable: false, own: false, outcome: 'unaided', quote: 'the first words', sessionId: 's-1' },
  ]);
});

test('a habit with no record has no rows, and the record is not changed', () => {
  expect(evidenceRows(undefined, titles)).toEqual([]);
  const before = JSON.stringify(record);
  evidenceRows(record, titles);
  expect(JSON.stringify(record)).toBe(before);
});

test('evidenceRows names a triage row as triage and gives it the triage title', () => {
  const r: HabitRecord = {
    habit: 'h', state: 'practised',
    evidence: [{ sessionId: 'triage:t1:i1', scenarioId: 'triage:t1', at: 5, outcome: 'unaided', help: [], quote: 'my reason', source: 'triage' }],
  };
  const rows = evidenceRows(r, new Map([['triage:t1', { title: 'Northwind services agreement', own: true }]]));
  expect(rows).toEqual([
    { at: 5, scenarioId: 'triage:t1', title: 'Northwind services agreement', unreadable: false, own: true, outcome: 'unaided', quote: 'my reason', sessionId: 'triage:t1:i1', kind: 'triage' },
  ]);
});

test('a session evidence row is unchanged by this (kind session: no kind key, never triage)', () => {
  const rows = evidenceRows(record, titles);
  expect(rows.length).toBe(record.evidence.length);
  expect(rows.every((x) => x.kind !== 'triage' && !('kind' in x))).toBe(true);
});
