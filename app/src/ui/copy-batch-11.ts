/**
 * Copy batch 11: the notices page (M4 Task 8): M135, the Public Reasoning Mapper's acknowledgement, and M136, the page's heading;
 * and two accessible names (M4 Task 9, the design session's ruling (a)): M137, the read-back button's name while its read is open,
 * and M138, the words before a shortened place's full name on the map.
 * Final: marked by the lead, 2026-12-02 (doc 3fe3e8f7, rev 19: every row "OK", no text changed; his words, "Marked - all ok").
 * One constant per line, each with its number. M135 describes the method and links it; it says nothing about where these particular
 * habits came from.
 */

/** M135. The notices page: the acknowledgement of the method, with its link on the Mapper's name. */
export const MAPPER_ACK = 'The method behind the habit map comes from the Public Reasoning Mapper.';

/** Part of M135, not a line of its own: the words of it that are the link, so M135 is the single source. */
export const MAPPER_ACK_LINK = 'Public Reasoning Mapper';

/** M136. The notices page, and Settings' link to it: the heading. */
export const NOTICES_HEADING = 'Notices';

/** M137. The read-back's button, its accessible name while the read is open (closed, it is "Show the read for {habit}"). */
export const HIDE_THE_READ = (habit: string) => `Hide the read for ${habit}`;

/**
 * M138. The map, a place whose name is shortened on the drawing: in its accessible name only, never drawn, before the full name.
 * The name reads: the drawn form, the state (when one is shown), M138, then the full name.
 */
export const FULL_NAME = 'full name:';
