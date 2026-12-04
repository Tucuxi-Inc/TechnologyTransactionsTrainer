/**
 * Copy batch 8: the 3D map's live layer and its controls (M3 Task 18): M90 to M92 (the live view in a session), M93 to M97 (the
 * replay's steps), M98 and M99 (the 3D view's two looks) and M100 (turning).
 * Final: marked by the lead, 2026-11-27.
 * One constant per line, each with its number.
 */

/** M90. Session, the stage rail's control that opens the live view. */
export const LIVE_OPEN = 'Watch it on the map';

/** M91. Live view, its close. */
export const LIVE_CLOSE = 'Close the map';

/** M92. Live view on the flat map, the current point's place in words. */
export const LIVE_NOW = (habit: string) => `Now: ${habit}`;

/** M93. Replay, play. */
export const REPLAY_PLAY = 'Play';

/** M94. Replay, pause. */
export const REPLAY_PAUSE = 'Pause';

/** M95. Replay, a step back. */
export const REPLAY_PREVIOUS = 'Previous step';

/** M96. Replay, a step on. */
export const REPLAY_NEXT = 'Next step';

/** M97. Replay, where it is. */
export const REPLAY_STEP_OF = (n: number | string, total: number | string) => `Step ${n} of ${total}`;

/** M98. 3D view, the look by layer (the lead's own). */
export const MODE_TIERS = 'Layers';

/** M99. 3D view, the look by the learner's states. */
export const MODE_PROGRESS = 'Your progress';

/** M100. 3D view, auto-rotate off: the control that turns it on. */
export const ROTATE_ON = 'Turn slowly';

/** M100. 3D view, auto-rotate on: the control that turns it off. */
export const ROTATE_OFF = 'Stop turning';
