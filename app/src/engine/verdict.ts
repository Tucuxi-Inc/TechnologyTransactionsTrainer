/**
 * What the mentor never says, for every kind of session: the device's lists. They never reach a prompt. This module
 * imports nothing, so any check may use it without a cycle.
 */

/** "wrong" or "incorrect" as whole words, in any case: words the mentor never says. */
export const SAYS_WRONG = /\b(wrong|incorrect)\b/i;

/**
 * Verdict phrases (rulings T26-m, T26-n): each says the learner's answer is right, which no one has judged. Matched
 * without case, as whole words, with either apostrophe and any spacing between words. Where they are refused today:
 * every text of an own session the device checks; a follow-up's wording (the card's own line takes its place); and the
 * margin note in every kind of session. Where they are not read: a written or bundled session's acknowledgements, its
 * last note (the changed-fact note) and its narrative. The bare words "right" and "correct" are not on it ("the right to
 * audit", "correct the record"), nor "correctly", "accurate" or "accurately", which ordinary legal prose uses.
 */
export const VERDICT_PHRASES: readonly string[] = [
  'you are right', "you're right", 'you are correct', "you're correct", 'that is right', "that's right", 'that is correct',
  "that's correct", 'exactly right', 'spot on', 'good point', 'great point', 'well done', 'good answer', 'great answer',
  // An opening judgement of the answer as a whole (ruling P-8). Not the bare word: "a strong indemnity" is prose.
  'this is strong', 'that is strong', "that's strong", 'strong answer', 'strong work', 'strong reply', 'strong draft', 'good work', 'great work',
  'nice work', 'excellent work', 'excellent answer',
  // Task 13: five more judgements of the reply as a whole, each ending the way "this is strong" does.
  'this is very strong', 'this is excellent', 'your reply is strong', 'this is a strong start', 'this is strong enough to send',
];
const asPattern = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/'/g, "['’]").replace(/ /g, '\\s+');
/**
 * Phrases that are a verdict only when the end follows, a line break, or any character that is not a letter or a digit (a
 * hyphen joined to a letter excepted) ("This is strong." yes; "this is strong\nIt names the fee." yes; "this is strong
 * leverage here" is prose about a clause; "This is stronger than the first draft." is not the phrase), and phrases that
 * are not matched before a hyphen and a letter ("the good work-around"). Every other phrase is matched as whole words, among them "this is a strong start" and "this is strong enough to send", which say the whole judgement, so words after them do not make them prose.
 */
const ONLY_BEFORE_PUNCTUATION = new Set([
  'this is strong', 'that is strong', "that's strong",
  'this is very strong', 'this is excellent', 'your reply is strong',
]);
const NOT_BEFORE_HYPHEN = new Set(['good work', 'great work', 'nice work', 'excellent work', 'strong work']);
const patternOf = (phrase: string): string =>
  ONLY_BEFORE_PUNCTUATION.has(phrase)
    ? `${asPattern(phrase)}(?=\\s*$|[^\\S\\n]*\\n|(?![\\p{L}\\p{N}\\s])(?!-\\p{L})|\\s+(?![\\p{L}\\p{N}\\s])(?!-\\p{L}))`
    : `${asPattern(phrase)}\\b${NOT_BEFORE_HYPHEN.has(phrase) ? '(?!-\\p{L})' : ''}`;
const VERDICT = new RegExp(`\\b(?:${VERDICT_PHRASES.map(patternOf).join('|')})`, 'iu');
/** Whether text gives a verdict on the learner's answer: one of VERDICT_PHRASES. */
export const givesVerdict = (text: string): boolean => VERDICT.test(text);
