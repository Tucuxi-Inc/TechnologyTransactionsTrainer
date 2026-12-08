// How many calls working through a triage takes, counted on the device before anything is sent (draft triage, Task 21, finding A4).
// Engine code: no UI, no call. The upload notice shows it, so a learner whose provider counts each call knows what the reading costs.
import { GUIDED_COACH_MAX } from './coach';
import { issueChunks } from './issues';
import type { Triage } from './types';

/** Room for the press: at most one per issue, and ten issues pressed is a full sort. */
export const PRESS_ALLOWANCE = 10;

/**
 * The calls a triage takes: at least the reading of its structure (one call) and the mentor's reading of each part (`issueChunks`, one
 * call each); at most that and room for the coach's questions (GUIDED_COACH_MAX) and the press (PRESS_ALLOWANCE). A re-ask on a reply
 * the device turns away is a call too, and is not counted here: this is the work, not its worst case.
 */
export function callsEstimate(t: Pick<Triage, 'source'>): { low: number; high: number } {
  const low = 1 + issueChunks(t).length;
  return { low, high: low + GUIDED_COACH_MAX + PRESS_ALLOWANCE };
}
