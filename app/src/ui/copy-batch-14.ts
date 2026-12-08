/**
 * Copy batch 14: the lines the triage screens (draft triage, Tasks 16 to 21) show that batch 13 does not hold: M262 to M325. The start's
 * Cancel and Send, the line naming where a question or a document will go, the notice's heading, the reading's wait and Try again, the
 * names of a party's and a fact's boxes, the triage delete's two answers, the way back to Home, the line on a step a later build
 * adds, and the third door's failure line (Task 16); the way on to the sort, the way back from the context opened again, the document's
 * name, the pickers' empty choice and a deal's missing side (Task 17); the sort's save, its line while the mentor looks at a call, the
 * undoable's reason and what of it is still needed, the overall advice's save, its sentence count and what it still needs, and the line when
 * the mentor's reading stopped, and a row not yet saved at Done sorting (Task 18); the way on to reflect, depth with none left, a
 * revised call saved, and reflect's lines on the calls, the presses, what moved and finishing (Task 19, M292 to M300); an issue's edit
 * and removal, the keyboard quote, the notice's count of calls and a start that could not be kept, and a depth session whose place could not be read (Task 21, M301 to M314); the depth reading's edit, an issue with no call at Done sorting,
 * the lines after a new triage is removed at its first notice, and Settings' export line (the lead's Task 21 rulings, M315 to M321); a
 * typed question's count of calls, and a triage's session opened in a version without the triage (Task 21's second wave, M322 and M323), and the press's answer still needed (the lead's
 * ruling on Keep my call, M324), and a triage's session whose triage is gone or cannot be read (ruling R39, M325). The upload
 * notice itself is the lead's legal text (src/legal/upload.ts), not this batch.
 * Final: marked by the lead, 2026-12-07 (doc 65dc1564, rev 103; his words, "Yes, mark them all Final").
 */

/** M262. The start screen: back to Home, nothing stored. */
export const START_CANCEL = 'Cancel';

/** M263. The start screen: the question's button, which opens the notice (as Bring my own's "Send to the mentor"). */
export const QUESTION_SEND = 'Send to the mentor';

/** M264. The start screen, under the question box: where the question will go (as Bring my own's line). */
export const QUESTION_DESTINATION = (provider: string, model: string): string => `Your question will be sent to ${provider}, model ${model}.`;

/** M265. The upload notice: its heading. The body is the lead's legal text. */
export const NOTICE_HEADING = 'Before your document is sent';

/** M266. The upload notice, under the lead's text: where the document will go, by the provider and the model. */
export const DOCUMENT_DESTINATION = (provider: string, model: string): string => `Your document will be sent to ${provider}, model ${model}.`;

/** M267. Read and correct, while the mentor reads the document or the question. */
export const READING_TRIAGE = 'The mentor is reading…';

/** M268. Read and correct, after a reading failed: ask again. */
export const READ_TRY_AGAIN = 'Try again';

/** M269. Read and correct, an agreement: the name of one party's two boxes. */
export const PARTY_GROUP = (n: number | string): string => `Party ${n}`;

/** M270. Read and correct, a typed question: the name of one fact's box. */
export const FACT_BOX = (n: number | string): string => `Fact ${n}`;

/** M271. Home: the delete's second step, the answer that deletes (beside M147's line). */
export const DELETE_TRIAGE_CONFIRM = 'Yes, delete it';

/** M272. Home: the delete's second step, the answer that keeps the triage. */
export const KEEP_TRIAGE = 'Keep it';

/** M273. The triage: back to Home. What the learner did is saved as they go. */
export const TRIAGE_TO_HOME = 'Back to Home';

/** M274. The triage, on a step this build does not have yet (the feature is built in steps; it is not on in a release). */
export const STEP_LATER = 'This step is not in this build yet.';

/** M275. Home, under the third door: it could not be opened (the provider could not be read). */
export const TRIAGE_FAILED = "That couldn't be opened. Try again.";

/** M276. The sweep, once the learner said they are done: on to the sort. */
export const TO_SORT = 'Go on to the sort';

/** M277. The context, opened again from the rail (M189): back to the step the learner was on. The context is saved as they go. */
export const CONTEXT_BACK = 'Go back to where you were';

/** M278. The sweep, a document: the accessible name of the document the learner selects words in. */
export const DOCUMENT_LABEL = 'Your document';

/** M279. The sweep: the empty choice of the area and fact pickers, before the learner picks one. */
export const CHOOSE_ONE = 'Choose one';

/** M280. The context, a draft agreement: what is still needed before the sweep, as M187 says it for a product. */
export const SIDE_NEEDED = 'Still needed: which side you are on.';

/** M281. The sort: an issue's save. Nothing is saved while M227 or M283 finds something still needed. */
export const SAVE_CALL = 'Save this call';

/** M282. The sort, a product: the reason under M218 (spec §6.10: "Yes or no, with the learner's reason"). */
export const UNDO_REASON_LABEL = 'Why, in your own words';

/** M283. The sort, a product: what is still needed when M218 is not answered (it is asked first). M227's other lines are batch 13's. */
export const UNDOABLE_NEEDED = 'Still needed: whether it can be undone.';

/** M284. The sort: an issue's call was saved. */
export const CALL_SAVED = 'Saved.';

/** M285. The sort: while the mentor looks at a call just saved, before any press. */
export const PRESSING = 'The mentor is looking at your call…';

/** M286. The sort, a product: the overall advice's save. */
export const SAVE_ADVICE = 'Save my advice';

/** M287. The sort, a product: the overall advice's sentence count, beside M237's limit. */
export const ADVICE_SENTENCES = (count: number | string, max: number | string): string => `${count} of ${max} sentences`;

/** M288. The sort, a product: Done sorting before the overall advice is chosen. */
export const ADVICE_NEEDED = 'Still needed: your overall advice to the team.';

/** M289. The sweep and the sort: the mentor's background reading of the document stopped on a failure; Try again (M268) goes on. */
export const READING_STOPPED = "The mentor's reading of the document stopped. You can keep going, or try again.";

/** M290. The sort, a product: what is still needed when M218 is answered with no reason under M282 (spec §6.10: "with the learner's reason"). */
export const UNDO_REASON_NEEDED = 'Still needed: why it can or cannot be undone.';

/** M291. The sort: Done sorting while a row has changes not yet saved, one line per such row, named by its issue. Nothing moves on. */
export const UNSAVED_CALL = (title: string): string => `Still needed: save your call on "${title}", or it will not be kept.`;

/** M292. Depth: on to reflect. The issues and their depth sessions stay as they are. */
export const TO_REFLECT = 'Go on to reflect';

/** M293. Depth: every issue in the learner's order has gone into depth, so none is offered. */
export const DEPTH_NONE_LEFT = 'Every issue on your list has been taken into depth.';

/** M294. Depth: a call revised after its depth session was saved, and the habit map moved with it. */
export const REVISE_SAVED = 'Your revised call is saved, and your habit map with it.';

/** M295. Reflect, under M249: how many calls of one kind the learner made (the call's own name, as the sort shows it). */
export const READBACK_CALL_COUNT = (call: string, count: number | string): string => `${call}: ${count}`;

/** M296. Reflect, under M250: the mentor pressed on none of the learner's calls. */
export const READBACK_NO_PRESS = 'The mentor did not press on any of your calls.';

/** M297. Reflect, under M251: one habit that moved, from its state before the triage (M18 when it had none) to its state now. */
export const READBACK_MOVE = (habit: string, before: string, after: string): string => `${habit}: ${before} to ${after}`;

/** M298. Reflect, under M251: nothing on the habit map moved with this triage. */
export const READBACK_NOTHING_MOVED = 'Nothing on your habit map moved with this triage.';

/** M299. Reflect: finish the triage. The issues list stays, to export; nothing is sent. */
export const FINISH_TRIAGE = 'Finish this triage';

/** M300. Reflect, once finished. */
export const TRIAGE_FINISHED = 'This triage is finished. Your issues list stays here to export.';

/** M301. The sweep and the sort: edit one issue (its title; in the sweep, its quote). The issue's title follows in its accessible name. */
export const EDIT_ISSUE = 'Edit';

/** M302. Editing an issue: keep the change. */
export const SAVE_ISSUE_EDIT = 'Save the change';

/** M303. Editing an issue in the sweep: its quote becomes the words now selected in the document. */
export const USE_SELECTED_WORDS = 'Use the words now selected';

/** M304. The sweep and the sort: take one issue off the list (asked once more first). */
export const REMOVE_ISSUE = 'Remove';

/** M305. The ask before an issue is removed. */
export const REMOVE_ISSUE_ASK = (title: string): string => `Remove "${title}" from your list? Your call on it goes with it.`;

/** M306. The ask before an issue is removed: yes. ("Keep it", M272, keeps it.) */
export const REMOVE_ISSUE_CONFIRM = 'Yes, remove it';

/** M307. The sweep: opens the way to quote without a mouse (a section, then the words it runs from and to). */
export const QUOTE_PICKER = 'Choose words to quote with the keyboard';

/** M308. The keyboard quote: which section. */
export const QUOTE_SECTION_LABEL = 'Section';

/** M309. The keyboard quote: the sentence the quote starts at. */
export const QUOTE_FROM_LABEL = 'From';

/** M310. The keyboard quote: the sentence the quote ends at. */
export const QUOTE_TO_LABEL = 'To';

/** M311. The keyboard quote: take the words chosen as the issue's quote. */
export const QUOTE_TAKE = 'Quote these words';

/**
 * M312. The upload notice, under where the document will go: how many calls working through it takes, counted on the device (the
 * reading of its structure, the mentor's reading of each part, and room for the coach's and the press's questions).
 */
export const CALLS_ESTIMATE = (low: number | string, high: number | string, provider: string): string =>
  `Working through this document takes about ${low} to ${high} calls to ${provider}. Each call counts toward your use of ${provider}, as any other would.`;

/** M313. The start screen: a document read, or a question typed, that could not be kept on this device. Nothing was sent. */
export const NOT_KEPT = "That couldn't be kept on this device. Nothing was sent. Try again.";

/** M314. The depth step: an issue's depth session whose place could not be read from this device. Continue opens it, to try again. */
export const DEPTH_UNREAD = "Where this session stands couldn't be read on this device.";

/** M315. Depth, after "Not quite": the box holding the text the mentor reads for this issue, for the learner to change. */
export const DEPTH_EDIT_LABEL = 'The text the mentor reads for this issue';

/** M316. Depth, after "Not quite": what the box holds. The mentor's reading is not in it. */
export const DEPTH_EDIT_LINE = 'Change it so it says what you mean. The mentor reads it again; nothing it wrote is in this text.';

/** M317. Depth, after "Not quite": the edited text goes to the mentor's reading again. */
export const DEPTH_READ_AGAIN = 'Read it again';

/** M318. The sort: Done sorting while an issue has no call, one line per such issue, named by its title. Nothing moves on. */
export const NO_CALL = (title: string): string => `Still needed: make a call on "${title}".`;

/** M319. Home, after Go back at the first notice of a new upload: the triage and its document went; nothing was sent. */
export const DOCUMENT_REMOVED = 'Your document was removed from this device. Nothing was sent.';

/** M320. Home, after Go back at the first notice of a new typed question: the triage and its question went; nothing was sent. */
export const QUESTION_REMOVED = 'Your question was removed from this device. Nothing was sent.';

/** M321. Settings, under Export everything, where the triage is on: the export holds uploaded documents and their triages. */
export const EXPORT_HOLDS_TRIAGES = 'Export everything includes the documents you uploaded and their triages.';

/**
 * M322. A typed question's notice, under its body: how many calls working through the question takes, counted on the device (the
 * reading of the question, the mentor's reading of it, and room for the coach's and the press's questions). M312's line, for a question.
 */
export const QUESTION_CALLS_ESTIMATE = (low: number | string, high: number | string, provider: string): string =>
  `Working through this question takes about ${low} to ${high} calls to ${provider}. Each call counts toward your use of ${provider}, as any other would.`;

/**
 * M323. A session that came from a triage, opened in a version of the app without the triage (it arrived in an imported file): it is
 * not continued, and nothing was sent. The way back is TRIAGE_TO_HOME (M273).
 */
export const DEPTH_NEEDS_TRIAGE =
  'This session came from working through a draft or question. Continuing it needs a version of the app with that turned on. Nothing was sent.';

/**
 * M324. The sort, under the mentor's press, while the answer box is empty: why Keep my call and Change my call cannot be pressed yet (the
 * lead's ruling on "Keep my call" with an empty reply: "Yes, require a reason").
 */
export const PRESS_REPLY_NEEDED = 'Still needed: your answer to the mentor, before you keep or change your call.';

/**
 * M325. A session that came from a triage whose triage is not on this device, or cannot be read (it arrived that way in an imported
 * file): it is not continued, and nothing was sent, in any version of the app (ruling R39). The way back is TRIAGE_TO_HOME (M273).
 */
export const DEPTH_TRIAGE_GONE =
  "This session came from working through a draft or question that isn't on this device or couldn't be read, so it can't be continued. Nothing was sent.";
