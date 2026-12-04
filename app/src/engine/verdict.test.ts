import { describe, expect, test } from 'vitest';
import { givesVerdict } from '@/engine/verdict';

// Ruling P-8: opening judgements of an answer as a whole. The exact list is pinned in own/stages.test.ts.
const TERMINAL = ['this is strong', 'that is strong', "that's strong"];
const PLAIN = ['strong answer', 'strong reply', 'strong draft', 'excellent answer'];
const BEFORE_HYPHEN = ['good work', 'great work', 'nice work', 'excellent work', 'strong work'];
const variants = (phrase: string) => [phrase, phrase.toUpperCase(), phrase.replace(/^./, (c) => c.toUpperCase()), phrase.replace(/'/g, '’')];

describe('the opening judgements are verdicts, in any case and with either apostrophe', () => {
  test.each([...TERMINAL, ...PLAIN, ...BEFORE_HYPHEN])('%s', (phrase) => {
    for (const x of variants(phrase)) {
      expect(givesVerdict(`${x}. It names the fee.`)).toBe(true);
      expect(givesVerdict(`The note. ${x}!`)).toBe(true);
      expect(givesVerdict(x)).toBe(true);
    }
  });
});

describe('"this is strong", "that is strong" and "that\'s strong" are verdicts only when nothing but punctuation or the end follows (M8)', () => {
  test.each(TERMINAL)('%s', (phrase) => {
    for (const after of ['.', '!', ',', ';', ':', '?', ' .', '”', ' — it names the fee', '\n']) expect(givesVerdict(`The note: ${phrase}${after}`)).toBe(true);
    for (const after of [' - you led', ' -- you led', '**', ' (and clear)', '…', "'", '\n\n']) expect(givesVerdict(`${phrase}${after}`)).toBe(true);
    expect(givesVerdict(`**${phrase}**`)).toBe(true);
    expect(givesVerdict(`${phrase}-arm tactics here.`)).toBe(false);
    for (const x of ['leverage here', 'about the cap', 'on the indemnity', 'and clear']) expect(givesVerdict(`${phrase} ${x}`)).toBe(false);
    expect(givesVerdict(`The renewal clause: ${phrase} leverage here.`)).toBe(false);
  });
});

describe('a line break after the phrase ends it: a verdict, whatever the next line opens with', () => {
  test.each(TERMINAL)('%s', (phrase) => {
    for (const x of variants(phrase)) {
      expect(givesVerdict(`${x}\nIt names the fee.`), x).toBe(true);
      expect(givesVerdict(`${x}  \nIt names the fee.`), x).toBe(true);
      expect(givesVerdict(`${x}\r\nIt names the fee.`), x).toBe(true);
    }
    // A space and a letter on the same line is still prose about a clause.
    expect(givesVerdict(`${phrase} leverage\nhere.`)).toBe(false);
  });
});

test('"stronger" is not the phrase: a note on a revised draft is not a verdict', () => {
  expect(givesVerdict('This is stronger than the first draft.')).toBe(false);
  expect(givesVerdict("That's stronger than the first draft.")).toBe(false);
  expect(givesVerdict('That is strongest where it names the fee.')).toBe(false);
});

describe('the "work" phrases are not matched before a hyphen and a letter (M8)', () => {
  test.each(BEFORE_HYPHEN)('%s', (phrase) => {
    expect(givesVerdict(`The ${phrase}-around is a patch.`)).toBe(false);
    expect(givesVerdict(`The ${phrase}-in-progress note.`)).toBe(false);
    expect(givesVerdict(`${phrase} on the draft.`)).toBe(true);
  });
});

test('"strong answer", "strong reply", "strong draft" and "excellent answer" are matched anywhere, as before', () => {
  for (const phrase of PLAIN) expect(givesVerdict(`It is a ${phrase} to the audit request.`)).toBe(true);
});

test('the bare word is prose', () => {
  for (const x of ['a strong indemnity', 'your strongest point of leverage', 'a strong case for the cap', 'strongly worded', 'the strong form of the clause']) expect(givesVerdict(x)).toBe(false);
});

// Task 13: five more phrases that judge the reply as a whole. Each ends the way "this is strong" does.
const FIVE = ['this is very strong', 'this is excellent', 'your reply is strong', 'this is a strong start', 'this is strong enough to send'];

describe('five more opening judgements are verdicts, at the start of a note and inside one', () => {
  test.each(FIVE)('%s', (phrase) => {
    for (const x of variants(phrase)) {
      expect(givesVerdict(`${x}.`), x).toBe(true);
      expect(givesVerdict(`${x}. It names the fee.`), x).toBe(true);
      expect(givesVerdict(`The note on the cap. ${x}!`), x).toBe(true);
      expect(givesVerdict(`${x}\nIt names the fee.`), x).toBe(true);
      expect(givesVerdict(`Before the cap: ${x} — it names the fee`), x).toBe(true);
    }
  });
  test('the five end the way "this is strong" does: prose about a clause is not a verdict', () => {
    for (const x of [
      'this is excellent leverage for the renewal', 'your reply is stronger than the first draft', 'this is a strong starting position',
      'this is very strong language for a mutual clause', 'this is strong enough protection',
      'your reply is strong on the fee', 'this is very strong leverage',
    ]) expect(givesVerdict(x), x).toBe(false);
  });
});

describe('"this is strong enough to send" and "this is a strong start" say the whole judgement, so words after them are still a verdict (fix round 1)', () => {
  test('a verdict with words after it', () => {
    for (const x of [
      'This is strong enough to send to Dana.', 'this is strong enough to send to the client', 'This is a strong start on the hard part.',
      'This is a strong start and a clear one',
    ]) expect(givesVerdict(x), x).toBe(true);
  });
  test('refused by design: "this is strong enough to send a signal" is a verdict; the cost is one re-ask on a rare sentence about a clause', () => {
    expect(givesVerdict('this is strong enough to send a signal')).toBe(true);
    expect(givesVerdict('this is a strong start on the cap')).toBe(true);
  });
  test('a letter or digit directly after the last word still stops the match', () => {
    for (const x of ['this is a strong starting position', 'this is strong enough protection', 'this is strong enough to sendable']) expect(givesVerdict(x), x).toBe(false);
  });
});
