// Tests only. Since Task 63 the writer asks for the points in the order they are shown, the plan's (Task 60 asked for the "do less" points
// first); a scripted provider answers in the order it is asked, so a script written in the plan's order is already in the order of writing.

/** The plan's indexes in the order the points are written: the plan's own. */
export function writingOrder(plan: { targets: readonly { depth?: unknown }[] }): number[] {
  return plan.targets.map((_, i) => i);
}

/** Something per target of the plan, given in the plan's order, in the order the points are written (the same order). */
export function inWritingOrder<T>(plan: { targets: readonly { depth?: unknown }[] }, byTarget: readonly T[]): T[] {
  return writingOrder(plan).map((i) => byTarget[i]);
}
