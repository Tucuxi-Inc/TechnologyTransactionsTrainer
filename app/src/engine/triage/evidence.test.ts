// A triage's calls as habit-map evidence, and the device-built read-back (Task 12; spec §6.7).
import type { HabitRecord } from '@/engine/progress';
import { anIssue, TRIAGE } from './triage-test-kit';
import { applyTriage, outcomeOf, readBack, triageMoves, triageSession, TRIAGE_SCENARIO } from './evidence';
import type { Issue, Triage } from './types';

const withIssues = (issues: Issue[], over: Partial<Triage> = {}): Triage => ({ ...TRIAGE, issues, order: issues.map((i) => i.id), ...over });
const called = (id: string, over: Partial<Issue> = {}): Issue =>
  anIssue({ id, title: `Issue ${id}`, call: 'trade', reason: `reason ${id}`, habits: ['why-now'], ...over });

test('each call with a reason gives evidence on its habits, marked as from a triage', () => {
  const t = withIssues([called('a', { habits: ['h1', 'h2'], help: ['nudge'] }), called('b', { reason: '' }), called('c', { call: null })]);
  const out = applyTriage([], t);
  expect(out.map((r) => r.habit).sort()).toEqual(['h1', 'h2']);
  expect(out[0].evidence).toEqual([
    { sessionId: triageSession(t.id, 'a'), scenarioId: TRIAGE_SCENARIO(t.id), at: t.updatedAt, outcome: 'with_help', help: ['nudge'], quote: 'reason a', source: 'triage' },
  ]);
  expect(out[0].state).toBe('practised');
});

test('applying the same triage twice changes nothing; a revised call replaces its entry', () => {
  const t = withIssues([called('a')]);
  const once = applyTriage([], t);
  expect(applyTriage(once, t)).toEqual(once);
  const revised = withIssues([called('a', { reason: 'a better reason', help: ['nudge', 'smaller'] })], { updatedAt: 9_000 });
  const again = applyTriage(once, revised);
  expect(again[0].evidence).toHaveLength(1);
  expect(again[0].evidence[0]).toMatchObject({ quote: 'a better reason', at: 9_000, outcome: 'with_help', help: ['nudge', 'smaller'] });
  expect(again[0].state).toBe('practised'); // never lowered
  expect(once[0].evidence[0].quote).toBe('reason a'); // input untouched
});

test('Show me makes the outcome shown and one nudge keeps it practised', () => {
  expect(outcomeOf(called('a', { help: ['show'] }))).toBe('shown');
  expect(outcomeOf(called('a', { help: ['nudge', 'show'] }))).toBe('shown');
  expect(outcomeOf(called('a', { help: ['smaller'] }))).toBe('with_help');
  expect(outcomeOf(called('a'))).toBe('unaided');
  const shown = applyTriage([], withIssues([called('a', { help: ['show'] })]));
  expect(shown[0].evidence[0].help).toEqual([]);
  expect(shown[0].state).toBe('met');
  expect(applyTriage([], withIssues([called('a', { help: ['nudge'] })]))[0].state).toBe('practised');
});

test('two triages make a habit repeated; one triage with ten calls does not', () => {
  const ten = withIssues(Array.from({ length: 10 }, (_, i) => called(`i${i}`)));
  const one = applyTriage([], ten);
  expect(one[0].evidence).toHaveLength(10);
  expect(one[0].state).toBe('practised');
  const two = applyTriage(one, { ...withIssues([called('z')]), id: 'tri-other' });
  expect(two[0].state).toBe('repeated');
});

test('triageMoves lists each habit moved, before and after, and skips hidden ones', () => {
  const t = withIssues([called('a', { habits: ['h1', 'h2'] })]);
  expect(triageMoves([], t)).toEqual([
    { habit: 'h1', before: null, after: 'practised' },
    { habit: 'h2', before: null, after: 'practised' },
  ]);
  expect(triageMoves([], t, (h) => h === 'h2').map((m) => m.habit)).toEqual(['h1']);
  const applied = applyTriage([], t);
  expect(triageMoves(applied, t)).toEqual(triageMoves([], t)); // "before" leaves this triage's own evidence out
  const prior: HabitRecord[] = [{ habit: 'h1', state: 'practised', evidence: [{ sessionId: 's', scenarioId: 'other', at: 1, outcome: 'unaided', help: [], quote: '' }] }];
  expect(triageMoves(prior, t)[0]).toEqual({ habit: 'h1', before: 'practised', after: 'repeated' });
});

test('readBack: a call changed after the press, with no depth work, is not kept; one held is; a press with no record reads kept', () => {
  const pr = (callAtPress?: 'fight' | 'trade') => ({ question: 'q', weighs: 'w', reply: null, at: 1, ...(callAtPress ? { callAtPress } : {}) });
  const t = withIssues([
    called('held', { call: 'fight', press: pr('fight') }),
    called('changed', { call: 'trade', press: pr('fight') }),
    called('old', { call: 'trade', press: pr() }),
  ]);
  expect(readBack(t).pressed.map((p) => [p.issueId, p.kept])).toEqual([['held', true], ['changed', false], ['old', true]]);
});

test('readBack counts the calls, lists the presses and whether each call was kept', () => {
  const t = withIssues([
    called('a', { call: 'fight' }),
    called('b', { call: 'trade', press: { question: 'What here?', weighs: 'x', reply: 'Because.', at: 1 } }),
    called('c', { call: 'trade', press: { question: 'And here?', weighs: 'y', reply: null, at: 2, callAtPress: 'fight' } }),
    called('d', { call: null }),
  ]);
  expect(readBack(t)).toEqual({
    calls: 3,
    byCall: { fight: 1, trade: 2 },
    pressed: [
      { issueId: 'b', question: 'What here?', reply: 'Because.', kept: true },
      { issueId: 'c', question: 'And here?', reply: null, kept: false }, // called trade, was fight at the press
    ],
  });
});
