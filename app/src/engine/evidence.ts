// A habit's evidence as its panel on the map lists it (M3 Task 5). Pure: a record and its scenarios' titles in, rows out.
import type { HabitRecord } from '@/engine/progress';
import type { Outcome } from '@/engine/session';

/** One piece of evidence, as a row: when, on which scenario, how its point ended, and the learner's words as kept. */
export interface EvidenceRow {
  at: number;
  scenarioId: string;
  /** The scenario's title; null when no scenario is there to name (the panel says M24), or it could not be read (M85). */
  title: string | null;
  /** The scenario's record could not be read just now (the store's read rejected): title is null, and the panel says M85. */
  unreadable: boolean;
  /** The scenario is the learner's own (M25). False when it is gone. */
  own: boolean;
  /** How the point ended; null for a point closed without one, or a habit touched outside the chain: no outcome words are shown. */
  outcome: Outcome | null;
  /** The learner's words, as kept; '' when a delete blanked them. */
  quote: string;
  sessionId: string;
  /** Where it came from: 'triage' for a triage's call. Absent on a session's row (a session, as before), so a session row is unchanged. */
  kind?: 'session' | 'triage';
}

/**
 * The record's evidence, newest first (a tie keeps the record's order), each with its scenario's title and whether it is the
 * learner's own, from `titles`; a scenario not in `titles` has a null title, and is `unreadable` when it is in `unreadable`.
 * No record: no rows. The record is not changed.
 */
export function evidenceRows(
  r: HabitRecord | undefined,
  titles: ReadonlyMap<string, { title: string; own: boolean }>,
  unreadable: ReadonlySet<string> = new Set(),
): EvidenceRow[] {
  if (!r) return [];
  return r.evidence
    .map((e) => {
      const t = titles.get(e.scenarioId);
      return {
        at: e.at, scenarioId: e.scenarioId, title: t?.title ?? null, unreadable: t === undefined && unreadable.has(e.scenarioId),
        own: t?.own ?? false, outcome: e.outcome, quote: e.quote, sessionId: e.sessionId,
        ...(e.source === 'triage' ? { kind: 'triage' as const } : {}),
      };
    })
    .sort((a, b) => b.at - a.at);
}
