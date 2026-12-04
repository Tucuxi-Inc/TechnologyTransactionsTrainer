// The trigger marks as the app holds them at run time: the map the build serves with the card index, and how one card's
// list is read. Type imports only from the schema module, so the orchestration schema and check stay out of the browser
// (the build side is trigger-marks.ts; scripts/check-bundle.mjs fails a dist/ that holds the schema's own words).
import type { TriggerMark } from './orchestration.ts';

/** By habit card id: a mark (or null, unmarked) for each of its when_to_use lines, in the card's order. */
export type TriggerMarks = Readonly<Record<string, readonly (TriggerMark | null)[]>>;

/** The marks a card's own lines carry in `marks`, or null: none listed, or a list that is not one per line. */
export function marksForLines(marks: TriggerMarks | undefined, cardId: string, lineCount: number): readonly (TriggerMark | null)[] | null {
  if (marks === undefined || !Object.hasOwn(marks, cardId)) return null;
  const list = marks[cardId];
  return Array.isArray(list) && list.length === lineCount ? list : null;
}
