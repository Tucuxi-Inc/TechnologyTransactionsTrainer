// What the learner types in e2e/less-point.spec.ts, shared with the unit test that replays the same session through the engine
// (src/engine/e2e-scripts.test.ts), so the scripted readings' quotes are checked against these very words.

/**
 * A look-alike's first question, the device's own (generate-shape.ts CONTRAST_QUESTION). Its module imports the app by value, which
 * the end-to-end loader does not resolve, so it is repeated here and held equal to the app's constant by e2e-scripts.test.ts.
 */
export const CONTRAST_QUESTION = 'This looks like a situation you have worked through before. What is different here, and what does that change about how you would go at it?';

/** The first session: the answer on its second point, which the scripted reading credits (e2e/scripts/less-first.json). */
export const FIRST_ANSWER = "Before agreeing I would ask what the end of the month is tied to; it looks like the sales team's count of orders.";
export const FIRST_DRAFT = 'Not yet. The month is tied to an internal count, so I would not agree to a promise the setup cannot keep for it.';
export const FIRST_VARIANT = 'Then the promise matches what the setup already does.';

/** The look-alike, first run: the whole habit, then a reply to the neutral question that does not make the call (less-point-whole.json). */
export const WHOLE_ANSWER = 'Before signing I would ask what the start date is tied to, and press them to let us agree any change to it.';
export const WHOLE_REPLY = 'I would still press for a say over the date.';

/** The look-alike, second run: the call, its reason here and what it gives up, in one answer (less-point-call.json). */
export const CALL_ANSWER =
  'I would sign their form on its timing as it stands: we need this order more than they do, and we give up a say over when they may move the start date, so I would note it for renewal.';
