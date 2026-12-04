/**
 * Copy batch 5: M3's lines for progress, the habit map, teach-back, past sessions and the replay (M1 to M78).
 * Final: marked by the lead, 2026-11-27. The design session builds his copy-marking page from this file and batch 6.
 * One constant per line, each with its number; a line with a {field} is a function of exactly its fields.
 * The picker's eleven reasons (E1 to E11) are re-exported so his edits land in one file; the engine keeps the constants.
 */

export { REASON } from '@/engine/picker';

/** M1. Home, under "Habits you've practiced". */
export const SEE_MAP = 'See your habit map';

/** M2. Home, counts line, none taught back. */
export const COUNTS_NONE_TAUGHT = (p: number, r: number) => `${p} practiced, ${r} repeated, none taught back yet.`;

/** M3. Home, counts line, some taught back. */
export const COUNTS_TAUGHT = (p: number, r: number, t: number) => `${p} practiced, ${r} repeated, ${t} taught back.`;

/** M4. Map heading. */
export const MAP_HEADING = 'Your habit map';

/** M5. Map, standing line (PRD §6.7). */
export const AI_READING_LINE = "This is the AI mentor's reading of your answers.";

/** M6. Map, upper layer. */
export const LAYER_EXPERT = "The expert's habits";

/** M7. Map, lower layer. */
export const LAYER_GENERAL = 'General reasoning moves';

/** M8. Map, tier 3 (PRD §6.8). */
export const TIER_3 = 'Deciding what a situation needs';

/** M9. Map, tier 2 (PRD §6.8). */
export const TIER_2 = 'Working with people and situations';

/** M10. Map, tier 1 (PRD §6.8). */
export const TIER_1 = 'Core moves and deal knowledge';

/** M11. Map, filter group's name. */
export const FILTER_GROUP = 'Show habits from';

/** M12. Filter option. */
export const FILTER_ALL = 'All';

/** M13. Filter option. */
export const FILTER_EXPERT = "An expert's work";

/** M14. Filter option. */
export const FILTER_RESEARCH = 'Published research';

/** M15. Filter option. */
export const FILTER_AI = 'Drafted by an AI model';

/** M16. View switch. */
export const VIEW_MAP = 'Map';

/** M17. View switch. */
export const VIEW_LIST = 'List';

/** M18. A habit with no record. */
export const NOT_MET_YET = 'Not met yet';

/**
 * M19. State names (PRD §6.7): met, practised, repeated and taught_back are its four names; `none` is M18 (`NOT_MET_YET`).
 * Keyed on the literal union, not on `HabitState`, which gains `taught_back` only in Task 2.
 */
export const STATE_LABEL: Record<'none' | 'met' | 'practised' | 'repeated' | 'taught_back', string> = {
  none: NOT_MET_YET,
  met: 'Met',
  practised: 'Practiced',
  repeated: 'Repeated',
  taught_back: 'Taught back',
};

/** M20. Panel, cross-map heading. */
export const PANEL_BUILDS_ON = 'General moves it builds on';

/** M21. Panel, one link. */
export const PANEL_ADDS = (adds: string) => `What the expert's habit adds: ${adds}`;

/** M22. Panel, evidence heading. */
export const PANEL_EVIDENCE = 'Your evidence';

/** M23. Panel, no evidence. */
export const PANEL_NO_EVIDENCE = 'No evidence yet. This habit has not come up in your sessions.';

/** M24. Evidence row, its scenario is gone. */
export const EVIDENCE_SCENARIO_GONE = 'A scenario you deleted';

/** M25. Evidence row, an own scenario. */
export const EVIDENCE_OWN = (title: string) => `Your own: ${title}`;

/** M26. Panel, topic cards heading (Q6). */
export const PANEL_TOPIC_CARDS = 'Deal knowledge it works with';

/** M27. Panel, open the card in full. */
export const PANEL_READ_CARD = 'Read the whole card';

/** M28. Panel. */
export const PANEL_CLOSE = 'Close';

/** M29. Map hint (changed for Q6). */
export const MAP_HINT = 'Choose a habit or a deal knowledge card to read it. A habit also shows your evidence.';

/** M30. Map's name for a screen reader (changed for Q6). */
export const MAP_LABEL = (n: number, t: number) => `Habit map: ${n} habits in two layers, and ${t} deal knowledge cards`;

/** M31. Panel, offer. */
export const TEACH_OFFER = 'Teach it back';

/** M32. Panel, before Repeated. */
export const TEACH_NOT_YET_OPEN = 'Teach-back opens once this habit is Repeated.';

/** M33. Teach-back, the ask. */
export const TEACH_ASK = (habit: string) =>
  `Explain ${habit} to a first-year, as you would at their desk: when you would use it, and when you would not. Keep it to 150 words.`;

/** M34. Teach-back, counter. */
export const TEACH_COUNTER = (n: number) => `${n} of 150 words`;

/** M35. Teach-back, over the limit. */
export const TEACH_OVER = 'That is over 150 words. Cut it down to send it.';

/** M36. Teach-back, send. */
export const TEACH_SEND = 'Send to the first-year';

/** M37. Teach-back, waiting. */
export const TEACH_WAITING = 'The first-year is reading your explanation…';

/** M38. Teach-back, speaker. */
export const TEACH_SPEAKER = 'A first-year (simulated)';

/** M39. Teach-back, answer box. */
export const TEACH_ANSWER_BOX = 'Your answer';

/** M40. Teach-back, send answer. */
export const TEACH_SEND_ANSWER = 'Send your answer';

/** M41. Teach-back, credited. */
export const TEACH_CREDITED =
  "Taught back. Your explanation covered when to use it and when not, and your answer took up the first-year's question.";

/** M42. Teach-back, card's words (Q4). */
export const TEACH_CARD_WORDS = 'Words taken straight from the card are not counted. Say it your own way.';

/** M43. Teach-back, not yet. */
export const TEACH_NOT_YET = 'Not taught back yet.';

/** M44. Not yet, "when" missing. */
export const TEACH_WHEN_MISSING = 'Your explanation did not yet say when you would use it.';

/** M45. Not yet, "when not" missing. */
export const TEACH_WHEN_NOT_MISSING = 'Your explanation did not yet say when you would not.';

/** M46. Not yet, the answer. */
export const TEACH_ANSWER_MISSING = "Your answer did not yet take up the first-year's question.";

/** M47. Teach-back, standing line. */
export const TEACH_STANDING = 'The first-year and the mentor here are written by an AI model. Nothing here is legal advice.';

/** M48. Teach-back, leave. */
export const TEACH_LEAVE = 'Back to the map';

/** M49. Reflect, a habit just Repeated (Q5). */
export const REFLECT_NOW_REPEATED = (habit: string) => `${habit} is now Repeated. You can teach it back from your habit map.`;

/** M50. Home, list heading. */
export const PAST_SESSIONS_HEADING = 'Past sessions';

/** M51. Past sessions, empty. */
export const PAST_SESSIONS_EMPTY = 'No finished sessions yet.';

/** M52. Past sessions, a row's second line. */
export const PAST_SESSION_FINISHED = (date: string) => `Finished ${date}`;

/** M53. Replay heading (PRD §6.8 piece 3). */
export const REPLAY_HEADING = 'What the mentor did';

/** M54. Reflect and finished view, link. */
export const REPLAY_LINK = 'See what the mentor chose, on the map';

/** M55. Replay, lead line. */
export const REPLAY_LEAD = 'The mentor chose these habits for this session, in this order:';

/** M56. Replay, no plan stored. */
export const REPLAY_NO_PLAN = 'No reason was recorded for this session.';

/** M57. Replay, own scenario. */
export const REPLAY_OWN = 'The reasons here were written by an AI model from your text.';

/** M58. Replay, before any session. */
export const REPLAY_BEFORE_ANY = 'After your first session, this shows which habits the mentor chose, in what order, and why.';

/** M59. Map, the topic band and its list group (Q6). */
export const TOPIC_BAND = 'Deal knowledge';

/** M60. A topic node's name for a screen reader (Q6). */
export const TOPIC_NODE_LABEL = (topic: string) => `${topic}, deal knowledge`;

/** M61. Topic panel, the habits its card names (Q6). */
export const TOPIC_PANEL_HABITS = 'Habits it works with';

/** M62. Topic panel, the topics its card names (Q6). */
export const TOPIC_PANEL_RELATED = 'Related deal knowledge';

/** M63. Topic panel, why no progress (Q6). */
export const TOPIC_NO_PROGRESS = 'Deal knowledge is not read from your answers, so it shows no progress here.';

/** M64. Topic card, heading (Q6). */
export const CARD_WHAT_IT_IS = 'What it is';

/** M65. Topic card, heading (Q6). */
export const CARD_WHY_BUSINESS_CARES = 'Why the business cares';

/** M66. Topic card, heading (Q6). */
export const CARD_USUAL_POSITIONS = 'Usual positions';

/** M67. Topic card, heading (Q6). */
export const CARD_WHAT_TO_ASK = 'What to ask';

/** M68. Topic and habit card, heading. */
export const CARD_PITFALLS = 'Pitfalls';

/** M69. Topic card, heading (Q6). */
export const CARD_CHECK_QUESTIONS = 'Check questions';

/** M70. Topic card, heading (Q6). */
export const CARD_TERMS = 'Terms';

/** M71. Habit card in full, heading. */
export const CARD_WHEN_TO_USE = 'When to use it';

/** M72. Habit card in full, heading. */
export const CARD_WHEN_NOT_TO = 'When not to';

/** M73. Habit card in full, heading. */
export const CARD_KEY_IDEAS = 'Key ideas';

/** M74. Habit card in full, heading. Says "wrong": a card heading, not a verdict on an answer; the copy page flags it for the lead. */
export const CARD_WRONG_TURNS = 'Usual wrong turns';

/** M75. Habit card in full, heading (its criteria's statements). */
export const CARD_WHAT_TO_LOOK_FOR = 'What to look for';

/** M76. Habit card in full, heading. */
export const CARD_EXAMPLES = 'Examples';

/** M77. Evidence row from a touch outside the chain (Q10, Task 16b; built only if 16a passes). */
export const EVIDENCE_OUTSIDE_CHAIN = "Came up in your answer outside this session's chain.";

/** M78. Own scenario, the reading's topic line (Q1, Task 12). */
export const OWN_TOPIC_LINE = (name: string) => `From the topic card ${name}.`;
