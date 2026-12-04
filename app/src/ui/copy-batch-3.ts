/**
 * Copy batch 3: the lines written for paid run 3's findings 1 and 4 (ruling R-T20-3, R4), kept together so the lead's edits land as one
 * change to this file. Final: the lead marked C1, C2 and C3 "ok" as written (2026-11-26); the alternative to C1 is not used. One constant
 * per line, each with its number and where it shows.
 */

/**
 * C1. Reflect, the "Did it matter in this case?" cell of a question the learner did not ask and was not given the answer to: before the
 * why, the fact the question would have uncovered (`RouteRow.uncovered`; every other fact the why rests on is in `RouteRow.unseen`, each with C2). `{fact text}` is the fact as the scenario holds it.
 */
export const WOULD_HAVE_TOLD = 'It would have told you: {fact text}';

/** C2. The same cell: each further fact the why rests on that the learner never saw, one line each, after C1 (or alone). */
export const ALSO_RESTS_ON = 'It also rests on: {fact text}';

/**
 * C3. A closed point's read: in place of "Not yet", under the label of a notice that was not counted because it rested on a fact the
 * learner had not been given, shown only once the point ended in "Show me" or the learner has the fact. Never while the point is open.
 */
export const NOT_COUNTED_NOTE = 'Not counted: it rests on a fact you were not given.';

/** A line with a fact's text put in as it stands (a function, so a text holding `$&` is not read as a pattern). */
export const withFact = (line: string, fact: string): string => line.replace('{fact text}', () => fact);
