// A leaf: the words the finished view of an own session shares with the stages that make them. It imports nothing, so a
// screen that only reads what was stored can use them without reaching the stages' code (the stages import them from
// here and re-export them under their own names).

/** Home's control that opens a finished session on the learner's own scenario. */
export const OPEN_OWN = 'Open'; // approved by the lead, 2026-11-24

/** Home's control that resumes an unfinished session on the learner's own scenario, as Pick up does. */
export const CONTINUE_OWN = 'Continue'; // approved by the lead, 2026-11-24

/** The heading over the learner's own text, shown as it was sent. */
export const OWN_TEXT_HEADING = 'Your text, as sent'; // approved by the lead, 2026-11-24
/** The heading over the mentor's reading. */
export const OWN_READING_HEADING = "The mentor's reading"; // approved by the lead, 2026-11-24
/** The heading over the facts the reading says the text states: the model's lines, never presented as the learner's. */
export const STATED_HEADING = 'What the mentor reads in your text';

export const RAISED_HEADING = 'Questions you raised';
export const COUNSEL_HEADING = 'Questions an experienced counsel would ask';
export const FIND_OUT_HEADING = 'To find out';
export const HYPOTHETICAL_HEADING = 'A hypothetical, proposed by the AI mentor';
/** Drafts for the lead: what the lists say when they are empty, and the reply box's name. */
export const NO_RAISED = 'You raised no questions in Frame this time.';
export const NO_FIND_OUT = 'You marked nothing to find out this time.';
export const HYPOTHETICAL_LABEL = 'Your reply to the hypothetical';

export const WHAT_YOU_KNOW = 'What you know';
export const TO_FIND_OUT = 'To find out';

/** The label of the box a written advice goes in, and the heading it has when shown. */
export const OWN_DRAFT_LABEL = 'Your advice';

/** The read-back's heading, and the heading over what moved on the map. */
export const READ_BACK_HEADING = 'Your session, read back';
export const MOVED_HEADING = 'What moved on your map';

export const STANDING_LINE = "Feedback here is written by an AI model working from an expert's reviewed habits. It is not legal advice.";
export const STANDING_LINE_DRAFT =
  'Feedback here is written by an AI model working from draft teaching material that has not yet been reviewed by an expert. It is not legal advice.';
/** The standing line that is true of the content: reviewed habits only when everything is reviewed. */
export const standingLineFor = (allReviewed: boolean): string => (allReviewed ? STANDING_LINE : STANDING_LINE_DRAFT);
