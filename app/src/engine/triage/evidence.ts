// A triage's calls as habit-map evidence, the device-built read-back, and the triage's place in the evidence panel (draft triage,
// Task 12; spec §6.7). Pure; engine code: it imports no UI and makes no model call.
import { stateFrom, type Evidence, type HabitRecord, type HabitState, type MapMove } from '@/engine/progress';
import type { Outcome } from '@/engine/session';
import type { Issue, Triage } from './types';

/** The scenario id of a whole triage: one triage is one scenario toward "repeated", however many calls it holds. */
export const TRIAGE_SCENARIO = (triageId: string): string => `triage:${triageId}`;
/** The triage a scenario id names when it is a triage's (TRIAGE_SCENARIO); null for any other scenario id. */
export const triageIdOf = (scenarioId: string): string | null =>
  scenarioId.startsWith('triage:') && scenarioId.length > 'triage:'.length ? scenarioId.slice('triage:'.length) : null;
/** The session id of one issue's evidence, so a revised call replaces its own entry. */
export const triageSession = (triageId: string, issueId: string): string => `triage:${triageId}:${issueId}`;

/** How a call ended: shown when Show me was pressed, with help when any help was, unaided otherwise. */
export function outcomeOf(issue: Issue): Outcome {
  if (issue.help.includes('show')) return 'shown';
  return issue.help.length > 0 ? 'with_help' : 'unaided';
}

const RANK: Record<HabitState, number> = { met: 0, practised: 1, repeated: 2, taught_back: 3 };
const QUOTE_CHARS = 200;
/** The first `n` UTF-16 units of `s`, one fewer when the cut would split a surrogate pair (Task 21: a lone half is not text). */
export function cutWhole(s: string, n: number): string {
  if (s.length <= n) return s;
  const last = s.charCodeAt(n - 1);
  return s.slice(0, last >= 0xd800 && last <= 0xdbff ? n - 1 : n);
}

const hasCall = (i: Issue): boolean => i.call !== null && i.reason.trim() !== '';

function evidenceOf(t: Triage, i: Issue): Evidence {
  return {
    sessionId: triageSession(t.id, i.id),
    scenarioId: TRIAGE_SCENARIO(t.id),
    at: t.updatedAt,
    outcome: outcomeOf(i),
    help: i.help.filter((h): h is Exclude<typeof h, 'show'> => h !== 'show'),
    quote: cutWhole(i.reason, QUOTE_CHARS),
    source: 'triage',
  };
}

/**
 * The habit records without this triage's evidence that no longer stands (Task 21): an entry whose issue was removed from the list, or
 * whose call or reason was cleared since, or that sits under a habit the issue no longer holds. A record that lost an entry has its state
 * worked out again from what is left (`stateFrom`; taught back stays). One left with no evidence at all is updated, not dropped: the
 * store keeps habit records by habit and has no way to drop one (`saveHabits` puts what it is given), so a record left out here would
 * keep its old evidence. It is kept with no evidence and marked `emptied`, which the store reads as no record: the habit is not met
 * again (Task 21's second wave). Records this triage gave nothing to are as they were. Pure.
 */
export function pruneTriage(records: HabitRecord[], t: Triage): HabitRecord[] {
  const scenario = TRIAGE_SCENARIO(t.id);
  const standing = new Map(t.issues.filter(hasCall).map((i) => [triageSession(t.id, i.id), new Set(i.habits)]));
  const out: HabitRecord[] = [];
  for (const r of records) {
    const evidence = r.evidence.filter((e) => e.scenarioId !== scenario || standing.get(e.sessionId)?.has(r.habit) === true);
    if (evidence.length === r.evidence.length) out.push({ ...r, evidence: [...r.evidence] });
    else if (r.state === 'taught_back') out.push({ ...r, evidence });
    else if (evidence.length === 0) out.push({ ...r, evidence, state: stateFrom(evidence), emptied: true });
    else out.push({ ...r, evidence, state: stateFrom(evidence) });
  }
  return out;
}

/**
 * Folds a triage's calls into the habit records, after `pruneTriage` drops the entries that no longer stand. Pure; one evidence per habit of each issue with a call and a reason; idempotent per
 * session id (a revised call replaces its own entry, never adds a second); the state is `stateFrom`'s rule, and never goes down.
 */
export function applyTriage(records: HabitRecord[], t: Triage): HabitRecord[] {
  const out = pruneTriage(records, t);
  for (const issue of t.issues) {
    if (!hasCall(issue)) continue;
    const e = evidenceOf(t, issue);
    for (const habit of new Set(issue.habits)) {
      const i = out.findIndex((r) => r.habit === habit);
      const have = i >= 0 ? out[i].evidence : [];
      const at = have.findIndex((x) => x.sessionId === e.sessionId);
      const evidence = at >= 0 ? have.map((x, k) => (k === at ? e : x)) : [...have, e];
      const prior = i >= 0 ? out[i].state : 'met';
      const derived = stateFrom(evidence);
      const next: HabitRecord = { ...(i >= 0 ? out[i] : {}), habit, state: RANK[derived] >= RANK[prior] ? derived : prior, evidence };
      if (i >= 0) out[i] = next;
      else out.push(next);
    }
  }
  return out;
}

/**
 * What this triage moves on the map: each habit it gives evidence for, in the issues' order, with its state before the triage (its own
 * evidence left out, so this can be computed before or after `applyTriage`) and after. A hidden habit has no move.
 */
export function triageMoves(before: HabitRecord[], t: Triage, hidden: (habit: string) => boolean = () => false): MapMove[] {
  const prior: HabitRecord[] = [];
  for (const r of before) {
    const evidence = r.evidence.filter((e) => e.scenarioId !== TRIAGE_SCENARIO(t.id));
    if (evidence.length === r.evidence.length || r.state === 'taught_back') prior.push({ ...r, evidence });
    else if (evidence.length > 0) prior.push({ ...r, evidence, state: stateFrom(evidence) });
  }
  const after = applyTriage(prior, t);
  const order = [...new Set(t.issues.filter(hasCall).flatMap((i) => i.habits))];
  const moves: MapMove[] = [];
  for (const habit of order) {
    if (hidden(habit)) continue;
    const now = after.find((r) => r.habit === habit);
    if (!now) continue;
    moves.push({ habit, before: prior.find((r) => r.habit === habit)?.state ?? null, after: now.state });
  }
  return moves;
}

/**
 * The read-back, built on the device from the record alone: the calls made and how many of each, and where the mentor pressed, with
 * the learner's reply and whether the call stood (kept when the call now is the call at the press; a press with no record of its call reads kept).
 */
export function readBack(t: Triage): { calls: number; byCall: Record<string, number>; pressed: { issueId: string; question: string; reply: string | null; kept: boolean }[] } {
  const byCall: Record<string, number> = {};
  let calls = 0;
  const pressed: { issueId: string; question: string; reply: string | null; kept: boolean }[] = [];
  for (const i of t.issues) {
    if (i.call !== null) {
      calls++;
      byCall[i.call] = (byCall[i.call] ?? 0) + 1;
    }
    if (i.press !== null) pressed.push({ issueId: i.id, question: i.press.question, reply: i.press.reply, kept: i.press.callAtPress === undefined ? true : i.call === i.press.callAtPress });
  }
  return { calls, byCall, pressed };
}
