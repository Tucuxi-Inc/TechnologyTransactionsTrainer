import { describe, expect, test } from 'vitest';
import { answersOn, findQuote, isUnsure, pointOrdinal, words } from '@/engine/quote';

describe('the quote check', () => {
  test('case, spacing and punctuation are ignored, and the learner’s own words come back', () => {
    const a = 'Honestly — SUPPORT takes the first call,  and finance pays.';
    const q = findQuote('support takes the first call and finance pays', [a])!;
    expect(q.text).toBe('SUPPORT takes the first call,  and finance pays');
    expect(a.slice(q.start, q.end)).toBe(q.text);
    expect(q.answer).toBe(0);
  });
  test('keeps the longest run of at least three words; two shared words are not enough', () => {
    const a = 'We could offer a higher cap for data breaches at a stated number.';
    expect(findQuote('a higher cap for breaches', [a])!.text).toBe('a higher cap for');
    expect(findQuote('higher cap', [a])).toBeNull();
  });
  test('a paraphrase is not a quote', () => {
    expect(findQuote('the learner proposes raising the limit for breaches', ['We could offer a higher cap for data breaches.'])).toBeNull();
  });
  test('an answer under six words is quoted whole when the model’s words are in it', () => {
    expect(findQuote('finance', ['Finance.'])!.text).toBe('Finance.');
    expect(findQuote('Dana', ['Ask Dana'])!.text).toBe('Ask Dana');
    expect(findQuote('the platform team', ['The customer'])).toBeNull();
    expect(findQuote('no', ['Yes'])).toBeNull();
  });
  test('a short answer is never matched by a longer quote that merely contains its words', () => {
    // After "No.", a claim quoting a sentence with "no" in it is not the learner's words.
    const longAnswer = 'Dana gets the commission at signature and support handles the calls afterwards.';
    expect(findQuote('there is no way Dana is paid for the aftermath', ['No.', longAnswer])).toBeNull();
    expect(findQuote('finance pays while Dana is paid for the signature', ['Finance.'])).toBeNull();
    // With three consecutive words in the long answer, the match is there and only there.
    const q = findQuote('no way Dana gets the commission', ['No.', longAnswer])!;
    expect(q.answer).toBe(1);
    expect(q.text).toBe('Dana gets the commission');
  });
  test('the short-answer rule stops at six words', () => {
    // Five words: a two-word quote from it matches the whole answer.
    expect(findQuote('Dana about', ['Ask Dana about the fees.'])!.text).toBe('Ask Dana about the fees.');
    // Six words: the same two-word overlap is under the three-word run, so nothing.
    expect(findQuote('Dana about', ['Ask Dana about the annual fees.'])).toBeNull();
  });
  test('a span never begins or ends on an apostrophe or a quotation mark', () => {
    const a = "She said 'support pays the bill' and then 'finance'";
    const q = findQuote('support pays the bill', [a])!;
    expect(q.text).toBe('support pays the bill');
    expect(a.slice(q.start, q.end)).toBe('support pays the bill');
    const b = '’Finance’';
    const short = findQuote('finance', [b])!;
    // A whole short answer is still the whole answer, trimmed.
    expect(short.text).toBe(b);
    expect(words("'support' “pays” bill’")).toEqual([
      { word: 'support', start: 1, end: 8 },
      { word: 'pays', start: 11, end: 15 },
      { word: 'bill', start: 17, end: 21 },
    ]);
    // An apostrophe inside a word stays in it and is dropped from the word compared.
    expect(words("Dana's")).toEqual([{ word: 'danas', start: 0, end: 6 }]);
  });
  test('a combining mark belongs to its word', () => {
    const decomposed = 'the résumé was sent';
    expect(words(decomposed).map((w) => decomposed.slice(w.start, w.end))).toEqual(['the', 'résumé', 'was', 'sent']);
    // A span that ends on the accented word keeps its last mark.
    const q = findQuote('read the whole résumé', ['Finance read the whole résumé today.'])!;
    expect(q.text).toBe('read the whole résumé');
  });
  test('searches every answer on the point and says which one', () => {
    expect(findQuote('only usage logs in the account', ['No.', 'There are only usage logs in the account, nothing else.'])!.answer).toBe(1);
  });
  test('a quote at the end of a 1,500-character answer comes back with exact offsets', () => {
    const tail = 'keep a stated number on it';
    const a = `${'filler words here '.repeat(82)}and ${tail}`.slice(-1500);
    const q = findQuote(tail, [a])!;
    expect(a.length).toBe(1500);
    expect(a.slice(q.start, q.end)).toBe(tail);
    expect(q.end).toBe(1500);
  });
  test('an empty quote matches nothing', () => {
    expect(findQuote('', ['Finance.'])).toBeNull();
    expect(findQuote(' — ', ['Finance.'])).toBeNull();
  });
  test('a whole short answer counts as its own length, so a longer whole answer beats an earlier shorter one', () => {
    const q = findQuote('finance', ['Finance', 'finance pays the bill'])!;
    expect(q.answer).toBe(1);
    expect(q.text).toBe('finance pays the bill');
  });
  test('a tie in words goes to the earlier answer whichever kind of match each is', () => {
    const run = 'yes the cap is fixed here and more words';
    const whole = 'The cap is fixed';
    expect(findQuote('the cap is fixed', [run, whole])!.answer).toBe(0);
    expect(findQuote('the cap is fixed', [whole, run])!.answer).toBe(0);
    expect(findQuote('the cap is fixed', [whole, run])!.text).toBe(whole);
  });
  test('a tie within one answer goes to the earlier position', () => {
    const a = 'one two three and four five six';
    expect(findQuote('one two three four five six', [a])!.text).toBe('one two three');
  });
  test('isUnsure matches the button’s words however typed, and nothing longer', () => {
    for (const t of ["I'm not sure", 'im not sure.', '  I’M NOT SURE!  ']) expect(isUnsure(t)).toBe(true);
    expect(isUnsure("I'm not sure, maybe finance")).toBe(false);
  });
  test('answersOn keeps typed answers in order and skips I’m not sure presses and mentor turns', () => {
    const turns = [
      { role: 'mentor' as const, text: 'What would you do?', kind: 'question' as const },
      { role: 'learner' as const, text: 'Ask finance first.' },
      { role: 'mentor' as const, text: 'Why finance?', kind: 'nudge' as const },
      { role: 'learner' as const, text: 'I’m not sure.' },
      { role: 'mentor' as const, text: 'Think about who pays.', kind: 'smaller' as const },
      { role: 'learner' as const, text: 'Because finance pays the bill.' },
    ];
    expect(answersOn({ turns })).toEqual(['Ask finance first.', 'Because finance pays the bill.']);
  });
});

test('a point\'s place is a word to the sixth, then a number with its English suffix', () => {
  expect([0, 1, 2, 3, 4, 5].map(pointOrdinal)).toEqual(['first', 'second', 'third', 'fourth', 'fifth', 'sixth']);
  const nth = (n: number) => pointOrdinal(n - 1);
  expect([7, 8, 10, 11, 12, 13, 14, 20, 21, 22, 23, 24, 101, 102, 103, 111, 112, 113, 121, 1001].map(nth)).toEqual([
    '7th', '8th', '10th', '11th', '12th', '13th', '14th', '20th', '21st', '22nd', '23rd', '24th', '101st', '102nd', '103rd', '111th', '112th', '113th', '121st', '1001st',
  ]);
});
