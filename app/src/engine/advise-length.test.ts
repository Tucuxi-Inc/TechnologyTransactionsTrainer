import { describe, expect, test } from 'vitest';
import { ADVISE_COACHES, ADVISE_COACH_LEAD, ADVISE_COUNT, ADVISE_LONG, ADVISE_LONG_LINE, ADVISE_LONG_LINE_CHARS, adviseCoaching, lengthOf, longLineFor, sentencesInReply } from '@/engine/advise-length';

const five = 'Yes, we can sign. The cap is the open point. I would offer a higher cap at a stated sum. That protects both sides. Please confirm by Friday.';
const six = `${five} Thanks.`;

describe('lengthOf', () => {
  test('five sentences is not long and six is', () => {
    expect(lengthOf(five)).toMatchObject({ sentences: 5, long: false });
    expect(lengthOf(six)).toMatchObject({ sentences: 6, long: true });
  });

  test('one sentence of 601 characters is long, and one of 600 is not', () => {
    const body = (n: number) => `${'a'.repeat(n - 1)}.`;
    expect(lengthOf(body(600))).toMatchObject({ sentences: 1, chars: 600, long: false });
    expect(lengthOf(body(601))).toMatchObject({ sentences: 1, chars: 601, long: true });
  });

  test('whichever comes first: five short sentences over 600 characters are long, and six very short ones are long', () => {
    const fat = Array.from({ length: 5 }, () => `${'b'.repeat(130)}.`).join(' ');
    expect(lengthOf(fat).sentences).toBe(5);
    expect(lengthOf(fat).chars).toBeGreaterThan(ADVISE_LONG.chars);
    expect(lengthOf(fat).long).toBe(true);
    const thin = 'No. Not yet. Ask me. I will. We can. Soon.';
    expect(lengthOf(thin)).toMatchObject({ sentences: 6, long: true });
    expect(thin.length).toBeLessThan(ADVISE_LONG.chars);
  });

  test('an empty or blank draft is nothing, and the count is of the trimmed text', () => {
    expect(lengthOf('')).toEqual({ sentences: 0, chars: 0, long: false, by: null });
    expect(lengthOf('  \n ')).toEqual({ sentences: 0, chars: 0, long: false, by: null });
    expect(lengthOf(`  ${five}\n\n`).chars).toBe(five.length);
  });
});

describe('the words', () => {
  test('the count is words, one way for one and another for the rest, and nothing for none', () => {
    expect(ADVISE_COUNT(0)).toBe('');
    expect(ADVISE_COUNT(1)).toBe('1 sentence');
    expect(ADVISE_COUNT(4)).toBe('4 sentences');
  });

  test('the long line and the three coaching lines are the lead\'s', () => {
    expect(ADVISE_LONG_LINE).toBe('This has run long. Lead with the answer; a reply like this is usually five sentences or fewer.');
    expect(ADVISE_LONG_LINE_CHARS).toBe('This has run long. Lead with the answer and cut what the reader does not need.');
    expect(ADVISE_COACHES).toEqual([
      'answering the question up front, with as little waffling as possible',
      'saying in business terms what the recommendation means for the reader',
      'owning the recommendation, and not handing the thinking back to the reader',
    ]);
    // Statements, not questions: the voice asks one question at a time and the model is not to put these to the learner.
    for (const c of ADVISE_COACHES) expect(c).not.toContain('?');
  });

  test('the coaching lines for a draft: the lead, the three, and the long line only for a long draft', () => {
    const short = adviseCoaching(five);
    expect(short).toEqual([ADVISE_COACH_LEAD, ...ADVISE_COACHES.map((c) => `- ${c}`)]);
    const long = adviseCoaching(six);
    expect(long.slice(0, 4)).toEqual(short);
    expect(long[4]).toBe('The draft runs to 6 sentences. Say plainly that it has run long.');
    expect(long).toHaveLength(5);
  });

  test('a draft long by characters alone is told so, never as "1 sentences" or a number that contradicts the instruction', () => {
    const one = `${'a'.repeat(600)}.`;
    const two = `${'a'.repeat(400)}. ${'b'.repeat(300)}.`;
    for (const d of [one, two]) {
      const lines = adviseCoaching(d);
      expect(lines[4]).toBe('The draft is long for a reply of this kind. Say plainly that it has run long.');
      expect(lines.join('\n')).not.toMatch(/\d+ sentences/);
      expect(lengthOf(d).by).toBe('chars');
    }
  });

  test('over both, the sentences form; over neither, no form', () => {
    const both = Array.from({ length: 6 }, () => `${'c'.repeat(120)}.`).join(' ');
    expect(lengthOf(both).by).toBe('sentences');
    expect(adviseCoaching(both)[4]).toBe('The draft runs to 6 sentences. Say plainly that it has run long.');
    expect(lengthOf(five).by).toBeNull();
  });

  test('on screen, the line says what made it long: five sentences or fewer only when sentences did', () => {
    expect(longLineFor('sentences')).toBe(ADVISE_LONG_LINE);
    expect(longLineFor('chars')).toBe(ADVISE_LONG_LINE_CHARS);
    expect(longLineFor(null)).toBe('');
    expect(ADVISE_LONG_LINE_CHARS).not.toContain('five sentences');
  });
});

describe('sentencesInReply: the count a learner would recognise', () => {
  test('a greeting and a sign-off are not sentences', () => {
    expect(sentencesInReply('Hi Dana,\n\nWe can sign it. I suggest Friday.\n\nThanks,\nKevin')).toBe(2);
    expect(lengthOf('Hi Dana,\n\nWe can sign it. I suggest Friday.\n\nThanks,\nKevin').sentences).toBe(2);
  });

  test('a longer greeting or sign-off ending in a comma is not a sentence either', () => {
    expect(sentencesInReply('Hello there Dana Okafor,\nYes we can.\nBest wishes from all of us,\nKevin')).toBe(1);
  });

  test('a line that opens with a list mark is one sentence whatever its punctuation', () => {
    expect(sentencesInReply('- cap at a stated sum\n- notice within a day\n- audit once a year')).toBe(3);
    expect(sentencesInReply('* one\n\u2022 two\n1. three\n2) four')).toBe(4);
    expect(sentencesInReply('- Cap it. Date it.')).toBe(1);
  });

  test('a line of three words or more, or of one that stops, is counted by the splitter', () => {
    expect(sentencesInReply('Yes. Not yet.')).toBe(2);
    expect(sentencesInReply('Not yet.')).toBe(1);
    expect(sentencesInReply('Short answer: ')).toBe(0);
    expect(sentencesInReply('Yes we can sign it')).toBe(1);
    expect(sentencesInReply('')).toBe(0);
    expect(sentencesInReply('  \n \n')).toBe(0);
  });

  test('a long list trips the sentence limit', () => {
    expect(lengthOf(Array.from({ length: 6 }, (_, i) => `- item ${i}`).join('\n'))).toMatchObject({ sentences: 6, long: true, by: 'sentences' });
  });

  test('KNOWN OVER-COUNT: the shared splitter splits after "Sec." and "approx.", so such a reply counts higher than a reader would', () => {
    // A reader counts 2 or 3; the splitter's stated limit gives today's number. Pinned so a change to the splitter is seen here.
    expect(sentencesInReply('See Sec. 4 for the cap. It is $50k approx. Fri.')).toBe(KNOWN_OVER_COUNT);
  });
});
const KNOWN_OVER_COUNT = 4;
