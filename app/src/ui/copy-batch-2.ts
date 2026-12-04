/**
 * Copy batch 2: the five lines written for Task 20's fixes (ruling R-T20-2, option B of the placement sentence), kept together so
 * the lead's edits land as one change to this file. Final: the lead marked all five "ok" as written (2026-11-26). One constant per line, each
 * with its number and where it shows.
 */

/**
 * B1. A read's reason, when the cap and not the answer set the rung: the key idea came after a further question (the point's
 * ending "with help"). Shown in place of the model's sentence, which is not used then.
 */
export const CAP_AFTER_HELP = 'This answer shows the habit, but it reached the key idea after a further question, so it reads as Competent at most.';

/** B2. A read's reason, when the cap set the rung: the key idea came at the first ask, and the mentor asked one more for a specific. */
export const CAP_AFTER_PRESS =
  'This answer reached the key idea with no further question, but the mentor asked one more for a specific it left out, so it reads as Competent at most.';

/** B3. A read's reason, when the cap set the rung: the key idea came after a further question, and the mentor asked one more for a specific. */
export const CAP_AFTER_BOTH =
  'This answer reached the key idea after a further question, and the mentor asked one more for a specific it left out, so it reads as Competent at most.';

/**
 * B4. Advise, above the line that asks for the note, when the colleague gives the facts the good points rely on that the learner did
 * not have: then each fact as the colleague's own turn. `{name}` is the colleague's name as the scenario holds it.
 */
export const BEFORE_ADVISE = 'Before you write, {name} adds what your note will need:';

/** B5. Reflect, the "You" cell of a fact the learner did not ask for and the colleague gave before Advise. */
export const GIVEN_BEFORE_ADVISE_CELL = 'Not asked. {name} gave it before Advise.';

/** A line with the colleague's name put in as it stands (a function, so a name holding `$&` is not read as a pattern). */
export const withName = (line: string, name: string): string => line.replace('{name}', () => name);
