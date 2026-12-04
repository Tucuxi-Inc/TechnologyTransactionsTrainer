/**
 * Copy batch 12: a look-alike's label and title (M4, finding (h)). M139, the label that names both models when a look-alike was built on a
 * scenario another model wrote; M140 and M141, a look-alike's two title forms.
 * Final: marked by the lead, 2026-12-03 (doc c920a58b, rev 3: label A, title C; his words, "Marked it - A and C").
 * One line per number. The engine writes the title, so M140 and M141 sit beside TITLE_FORM in engine/generate-shape.ts (the engine takes
 * nothing from ui/); this file re-exports them, and the lead's edit is made at those constants.
 */

/**
 * M139. Under the title of a written scenario built on an earlier one, when the two were written by different models (both recorded):
 * in place of the one-model line. When they are the same, or the earlier model is not recorded, the one-model line stands.
 */
export const BUILT_ON_EARLIER_LINE = (model: string, earlier: string): string =>
  `This scenario, its questions and its checklist were written by AI models (${model}, building on one by ${earlier}). No expert has reviewed them.`;

/** M140. A look-alike's title: the earlier scenario's deal type and other side, with the ending that marks it as the look-alike. */
export { SECOND_LOOK_TITLE_FORM } from '@/engine/generate-shape';

/** M141. A look-alike's title when the other side's name is not usable: the deal type and the colleague's name, with the same ending. */
export { SECOND_LOOK_FALLBACK_FORM } from '@/engine/generate-shape';
