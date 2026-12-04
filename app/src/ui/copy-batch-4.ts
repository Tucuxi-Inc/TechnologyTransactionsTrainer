/**
 * Copy batch 4: the one line written for the confirmed placement of a depth statement (the design session's W1). Final: the lead marked it
 * "ok" as written (2026-11-26). The engine writes the source line, so the text itself sits beside MODEL_PLACED in engine/less-point.ts (the
 * engine takes nothing from ui/); this file re-exports it, and the lead's edit is made at that one constant.
 */

/**
 * W1. Said in place of MODEL_PLACED when a model matched the expert's statement to this habit and the expert confirmed the match:
 * on the source line, and on the closing line of a point pressed in full.
 */
export { MODEL_PLACED_CONFIRMED } from '@/engine/less-point';
