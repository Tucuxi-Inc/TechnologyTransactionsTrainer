/**
 * Copy batch 7: map lines added after batch 5 was marked: M83, M84 (Task 4's review), M85 (Task 5's review), M79 to M82 and M86
 * (Task 17, the 3D view), M87 to M89 (Task 7's review, teach-back).
 * Final: marked by the lead, 2026-11-27 (doc a9f6b64d, rev 29: every row "ok", no text changed).
 * M82 re-marked by the lead, 2026-11-27: "Drag to tilt" became "Drag to turn".
 * One constant per line, each with its number.
 */

/** M83. Map, a filter that leaves nothing to show. */
export const MAP_FILTER_EMPTY = 'No habits or cards from this source.';

/** M84. Map, the layout or the records could not be read. */
export const MAP_FAILED = 'Your habit map could not be opened.';

/** M85. Evidence row, its scenario could not be read. */
export const SCENARIO_UNREADABLE = 'A scenario that could not be read';

/** M86. Map, the 3D view's chunk could not be loaded. */
export const MAP_3D_FAILED = 'The 3D view could not be loaded, so this is the flat map.';

/** M79. View switch, third option (Task 17). */
export const VIEW_3D = '3D';

/** M80. 3D view, the zoom-out control (Task 17). */
export const MAP3D_WHOLE = 'See the whole map';

/** M81. 3D view, the canvas's name for a screen reader (Task 17). */
export const MAP3D_LABEL = 'A 3D drawing of your habit map. The flat map and the list show the same places and work with a keyboard.';

/** M82. 3D view, the hint under it (Task 17). */
export const MAP3D_HINT = 'Drag to turn. Choose a place to go to it.';

/** M87. Teach-back, the reading could not be saved. */
export const TEACH_SAVE_FAILED = 'This teach-back could not be saved in this browser, so your map does not show it yet. Try again.';

/** M88. Teach-back, the answer's counter. */
export const TEACH_ANSWER_COUNT = (n: number) => `${n} of 120 words`;

/** M89. Teach-back, the provider declined the first-year's question. */
export const TEACH_FIRST_YEAR_REFUSED = 'The provider declined to answer that. Try again, or change your explanation.';
