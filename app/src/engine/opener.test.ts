import { describe, expect, test } from 'vitest';
import { givesVerdict } from '@/engine/verdict';
import { LIKED_HOW, MIN_LEFT, PRAISE_ONLY, ADVERB_FIRST, HOLD_BACK_CHARS, holdBackOpener, withoutPraiseOpener } from '@/engine/opener';

const kept = (note: string) => expect(withoutPraiseOpener(note)).toEqual({ text: note, trimmed: false });

describe('withoutPraiseOpener', () => {
  test.each([
    ['I like how you led with the decision in one line.', 'You led with the decision in one line.'],
    ['I really like how you named the renewal date as the risk.', 'You named the renewal date as the risk.'],
    ['i love that you asked who signs the order form.', 'You asked who signs the order form.'],
    ['I appreciate the way you tied the fee to the date. It names the cost.', 'You tied the fee to the date. It names the cost.'],
    ['You correctly identified the renewal date as the risk.', 'You identified the renewal date as the risk.'],
    ['you wisely kept the ask to one line, then gave the reason.', 'You kept the ask to one line, then gave the reason.'],
    ['Great job. The draft puts the ask first and gives one reason.', 'The draft puts the ask first and gives one reason.'],
    ['Good catch here! The draft puts the ask first and gives one reason.', 'The draft puts the ask first and gives one reason.'],
    ['Nice start on this. The draft puts the ask first and gives one reason.', 'The draft puts the ask first and gives one reason.'],
    ["I like how you're thinking about who carries the risk after signing.", "You're thinking about who carries the risk after signing."],
    ['I really like how you are tying the fee to the date.', 'You are tying the fee to the date.'],
    ["i appreciate the way you've kept the ask to one line.", "You've kept the ask to one line."],
    ['I love that you have put the decision first, in one line.', 'You have put the decision first, in one line.'],
    ["I like how you\u2019re naming who signs the order form.", "You\u2019re naming who signs the order form."],
    ["You've correctly identified the renewal date as the risk.", "You've identified the renewal date as the risk."],
    ['you have cleverly kept the ask to one line, then the reason.', 'You have kept the ask to one line, then the reason.'],
  ])('a form is trimmed: %s', (note, expected) => {
    expect(withoutPraiseOpener(note)).toEqual({ text: expected, trimmed: true });
  });

  test('leading white space is allowed, and the rest of the note is byte for byte what it was', () => {
    const rest = 'You led with the decision;  the reason\nfollows in "two" lines.   ';
    expect(withoutPraiseOpener(`  \nI like how you ${rest.slice(4)}`).text).toBe(rest);
    expect(withoutPraiseOpener(`Good catch. ${rest}`).text).toBe(rest);
  });

  test('a note that only mentions liking something later is left alone', () => {
    kept('The draft leads with the decision. I like how you named the date.');
    kept('Your draft names the date. You correctly identified the risk.');
    kept('Notice that I like how you ended it, which is the point.');
    kept('Reading "Great job" is how a colleague might answer, but this draft names the fee and the date.');
  });

  test('"you\'re", "you\'ve" and "you have" forms are at the very start only, and a verb-less one is kept', () => {
    kept("The draft is good. I like how you're thinking about the date.");
    kept("Your draft: you've correctly identified the renewal date as the risk.");
    kept("You've. Correctly identified the renewal date as the risk.");
    kept("You've been correctly placed to name the renewal date as the risk.");
  });

  test('the adverb form never breaks its sentence: a conjunction or a comma after the adverb leaves the note as written', () => {
    kept('You correctly and promptly flagged the term.');
    kept('You rightly or wrongly flagged the term in the draft.');
    kept("You've wisely but late flagged the term in the draft.");
    kept('You correctly, in my view, flagged the term.');
    expect(withoutPraiseOpener('You correctly flagged the term.').text).toBe('You flagged the term.');
    // A word that only begins like a conjunction is a word.
    expect(withoutPraiseOpener('You correctly ordered the terms by risk.').text).toBe('You ordered the terms by risk.');
  });

  test('"You correctly" is trimmed only before a word at the start', () => {
    kept('Your answer correctly identified the renewal date as the risk.');
    kept('The note says you correctly identified the renewal date as the risk.');
    kept('You correctly. 12 days.');
    kept('You were correctly placed to name the renewal date as the risk.');
    expect(withoutPraiseOpener('You rightly named the renewal date as the risk.').text).toBe('You named the renewal date as the risk.');
  });

  test('a praise sentence alone is kept, and one followed by another sentence is dropped', () => {
    kept('Great job.');
    kept('Great job here!');
    expect(withoutPraiseOpener('Great job. The draft names the fee and the date.').trimmed).toBe(true);
    // More than praise in the first sentence: not a praise sentence.
    kept('Great job naming the fee. The draft also names the date.');
    kept('Good catch, and the date is the risk. The draft names the fee.');
  });

  test('a verdict phrase is left for the verdict check, whatever form it takes', () => {
    for (const note of ['This is strong. The draft names the fee and the date.', 'Well done. The draft names the fee and the date.', 'Good point. The draft names the fee and the date.', 'Great work. The draft names the fee and the date.']) {
      expect(givesVerdict(note), note).toBe(true);
      kept(note);
    }
  });

  test('a note is never trimmed twice', () => {
    const once = withoutPraiseOpener('I like how you correctly identified the renewal date as the risk.');
    expect(once).toEqual({ text: 'You correctly identified the renewal date as the risk.', trimmed: true });
    expect(withoutPraiseOpener('Great job. Great catch. The draft names the fee and the date.').text).toBe('Great catch. The draft names the fee and the date.');
    expect(withoutPraiseOpener('Great job. Nice start. The draft names the fee and the date.').text).toBe('Nice start. The draft names the fee and the date.');
  });

  test('what is left always starts with a capital and is never under twenty characters', () => {
    expect(MIN_LEFT).toBe(20);
    expect(withoutPraiseOpener('Good catch. the draft names the fee and the date.').text).toBe('The draft names the fee and the date.');
    // Nineteen characters left: kept as written. Twenty: trimmed.
    const left = (n: number) => `You ${'a'.repeat(n - 5)}.`;
    expect(left(19)).toHaveLength(19);
    expect(left(20)).toHaveLength(20);
    kept(`I like how you ${left(19).slice(4)}`);
    expect(withoutPraiseOpener(`I like how you ${left(20).slice(4)}`).trimmed).toBe(true);
    kept(`Great job. ${left(19)}`);
    expect(withoutPraiseOpener(`Great job. ${left(20)}`).trimmed).toBe(true);
    // What is left must open with a letter.
    kept('Great job. 12 days is the notice period in Section 4.');
    kept('Great job. "Quoted words" open what is left of this note.');
    kept('Great job. ');
    kept('');
  });

  test('the patterns are exported for the tests that name them', () => {
    expect(LIKED_HOW.test('I like how you x')).toBe(true);
    expect(ADVERB_FIRST.test('You nicely x')).toBe(true);
    expect(PRAISE_ONLY.test('Great job here.')).toBe(true);
    expect(PRAISE_ONLY.test('Great job naming it.')).toBe(false);
  });
});

/** A small seeded generator, so a failure repeats. */
const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

describe('holdBackOpener', () => {
  const FORMS = [
    'I like how you led with the decision in one line. ',
    "I really appreciate the way you're naming who signs. ",
    "I love that you've put the date first. ",
    'You correctly identified the renewal date as the risk. ',
    "You've nicely kept the ask to one line. ",
    'Great job. ', 'Good catch here! ', 'Well done. ', 'This is strong. ', '', '  \n', 'I like how it reads. ',
  ];
  const BODY = [
    'The draft puts the ask first and gives one reason. ', 'It names the fee. ', 'Section 4 sets the notice at 30 days. ', 'Which would you raise first? ',
    'x', 'Notice runs 30 days, and the fee is due on signing, which the draft leaves out. ', 'U.S. law applies to the renewal. ',
  ];
  const sample = (rand: () => number): string => {
    const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
    let t = pick(FORMS);
    for (let n = Math.floor(rand() * 5); n >= 0; n--) t += pick(BODY);
    return rand() < 0.5 ? t.trimEnd() : t;
  };
  /** Feed `text` in `chunks` and return what was emitted, checking the hold as it goes. */
  const feed = (_text: string, chunks: string[]) => {
    const out: string[] = [];
    const hold = holdBackOpener((d) => out.push(d))!;
    let got = '';
    for (const c of chunks) {
      hold.onText(c);
      got += c;
      if (got.trimStart().length < HOLD_BACK_CHARS) expect(out.join(''), `nothing before ${HOLD_BACK_CHARS} characters: ${JSON.stringify(got)}`).toBe('');
    }
    hold.end();
    return out.join('');
  };

  test('holds 80 characters; the chunks emitted, joined, equal the trimmed whole, whatever the cut', () => {
    expect(HOLD_BACK_CHARS).toBe(80);
    const rand = seeded(7);
    const texts = [...FORMS.flatMap((f) => BODY.map((b) => f + b + BODY[1])), ...Array.from({ length: 150 }, () => sample(rand))];
    for (const text of texts) {
      const want = withoutPraiseOpener(text).text;
      // Every position, in two chunks; and one character at a time.
      for (let i = 0; i <= text.length; i++) expect(feed(text, [text.slice(0, i), text.slice(i)]), JSON.stringify([text, i])).toBe(want);
      expect(feed(text, [...text])).toBe(want);
      // Random chunks.
      const chunks: string[] = [];
      for (let at = 0; at < text.length; ) { const n = 1 + Math.floor(rand() * 40); chunks.push(text.slice(at, at + n)); at += n; }
      expect(feed(text, chunks)).toBe(want);
    }
  });

  test('a note under 80 characters is shown when the stream ends, and nothing at all gives nothing', () => {
    const out: string[] = [];
    const hold = holdBackOpener((d) => out.push(d))!;
    hold.onText('I like how you named the fee in one line.');
    expect(out).toEqual([]);
    hold.end();
    expect(out.join('')).toBe('You named the fee in one line.');
    const none: string[] = [];
    const empty = holdBackOpener((d) => none.push(d))!;
    empty.end();
    expect(none).toEqual([]);
    expect(holdBackOpener(undefined)).toBeUndefined();
  });

  test('80 holds every form\'s longest opener and the twenty characters the floor needs', () => {
    const longest = ['I particularly appreciate the way you have ', "You've astutely ", 'Excellent thinking on this! '];
    for (const o of longest) expect(o.length + MIN_LEFT).toBeLessThanOrEqual(HOLD_BACK_CHARS);
  });

  test('white space before the note does not use up the hold', () => {
    const text = `${' '.repeat(100)}I like how you named the fee in one line, and then the date as well.`;
    expect(feed(text, [...text])).toBe(withoutPraiseOpener(text).text);
  });
});

describe('holdBackOpener, dropped', () => {
  test('a dropped stream emits nothing it was holding and nothing after; a completed one emits everything', () => {
    const out: string[] = [];
    const hold = holdBackOpener((d) => out.push(d))!;
    hold.onText('I like how you named the fee in one line, and then the date.');
    expect(out).toEqual([]);
    hold.end({ discard: true });
    hold.onText('more text that arrives late');
    hold.end();
    expect(out).toEqual([]);
    // After the hold is released, a drop stops what comes next.
    const released: string[] = [];
    const h2 = holdBackOpener((d) => released.push(d))!;
    h2.onText(`You ${'named the fee. '.repeat(8)}`);
    const before = released.join('');
    expect(before).not.toBe('');
    h2.end({ discard: true });
    h2.onText('and then more.');
    expect(released.join('')).toBe(before);
    const whole: string[] = [];
    const h3 = holdBackOpener((d) => whole.push(d))!;
    h3.onText('I like how you named the fee in one line.');
    h3.end();
    expect(whole.join('')).toBe('You named the fee in one line.');
  });
});
