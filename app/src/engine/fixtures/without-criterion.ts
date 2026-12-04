/**
 * The pinned situation prompt as a "do less" target's line now reads (Task 50): the habit named, no criterion's statement.
 * The "do less" target of the test plans is the habit "Why now".
 */
export const withoutCriterion = (system: string): string => system.replace(/^- Why now: .*$/m, '- Why now');
