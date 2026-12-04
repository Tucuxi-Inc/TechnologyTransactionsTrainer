import { describe, expect, test } from 'vitest';
import { DEVICE } from '@/config/thresholds';
import { deviceRead, drift, HEDGES, showsStatement, unsureRead, type DeviceRead } from '@/engine/device-read';
import type { HabitCard } from '@/content/schema';
import { testContent } from '@/test-content';

// Invented statements. Content words (four letters or more, not stop words), by first five letters:
// renew, notic, reach, finan, team, deadl: six.
const IDEA = 'Every renewal notice reaches the finance team before the deadline.';

const read = (over: Partial<DeviceRead> = {}): DeviceRead => ({ ideas: [false, false], misconceptions: [false], hedges: 0, unsure: false, ...over });
const unsure = (): DeviceRead => read({ unsure: true });

describe('showsStatement', () => {
  test('an answer that uses a key idea’s words shows it; one that does not, does not', () => {
    // Three of six: exactly half, and more than the two-word floor.
    expect(showsStatement(IDEA, 'Finance should get the renewal notices early.')).toBe(true);
    // Two of six: the floor is met, the share is not.
    expect(showsStatement(IDEA, 'Finance gets the renewal.')).toBe(false);
    expect(showsStatement(IDEA, 'Support takes the first call.')).toBe(false);
  });

  test('words are compared by their first five letters, and short words and stop words are not content', () => {
    // "renewals", "noticed", "financial" share the first five letters of the statement's words.
    expect(showsStatement(IDEA, 'renewals noticed financial')).toBe(true);
    // Every one of the statement's words under four letters, or on the stop list, is in this answer, and none of its content words.
    expect(showsStatement(IDEA, 'every before the')).toBe(false);
  });

  test('a four-letter content word meets its plural, either way round (R-M2-1, M-2)', () => {
    // Statement words: team, desk, owns: three, each four letters.
    expect(showsStatement('Each team desk owns.', 'The teams and their desks.')).toBe(true);
    expect(showsStatement('Teams keep desks.', 'One team, one desk.')).toBe(true);
    // Five letters still decide a longer word: "focus" meets "focused".
    expect(showsStatement('Focus early, review later.', 'They focused early.')).toBe(true);
  });

  test('one content word in common is never enough, however short the statement', () => {
    expect(DEVICE.ideaMinWords).toBe(2);
    expect(showsStatement('Deadlines.', 'The deadlines matter.')).toBe(false);
    expect(showsStatement('Deadlines slip.', 'The deadlines slip.')).toBe(true);
  });
});

describe('deviceRead', () => {
  const card = testContent().habit('who-else-is-affected');

  test('one entry per key idea and per misconception, a hedge count, and never unsure for a typed answer', () => {
    const r = deviceRead(card, 'I think maybe nobody. Maybe.');
    expect(r.ideas).toHaveLength(card.key_ideas.length);
    expect(r.misconceptions).toHaveLength(card.misconceptions.length);
    // "maybe" twice is one phrase; "i think" once.
    expect(r.hedges).toBe(2);
    expect(r.unsure).toBe(false);
  });

  test('each idea and misconception is read with showsStatement', () => {
    const answer = card.key_ideas[1];
    const r = deviceRead(card, answer);
    expect(r.ideas).toEqual(card.key_ideas.map((k) => showsStatement(k, answer)));
    expect(r.ideas[1]).toBe(true);
    const wrong = deviceRead(card, card.misconceptions[0]);
    expect(wrong.misconceptions[0]).toBe(true);
  });

  test('a hedge phrase counts only where its words stand together', () => {
    expect(HEDGES).toEqual(expect.arrayContaining(['maybe', 'probably', 'i think', 'i guess', 'not sure', 'unclear']));
    expect(deviceRead(card, 'Thinking about it, I would ask.').hedges).toBe(0);
    expect(deviceRead(card, 'I am not sure; it is unclear, probably.').hedges).toBe(3);
  });

  test('an "I\'m not sure" turn shows nothing and is unsure', () => {
    const r = unsureRead(card as HabitCard);
    expect(r).toEqual({ ideas: card.key_ideas.map(() => false), misconceptions: card.misconceptions.map(() => false), hedges: 0, unsure: true });
  });
});

describe('drift', () => {
  test('a hedged answer that shows the key idea is not drift by itself', () => {
    expect(drift([read({ ideas: [true, true], hedges: 1 }), read({ ideas: [true, true], hedges: 1 }), read({ ideas: [true, true], hedges: 1 })])).toBe(false);
  });

  test('ideas falling away across three turns is drift; two turns never are', () => {
    const all = read({ ideas: [true, true] });
    const half = read({ ideas: [true, false] });
    const none = read();
    expect(drift([all, half, none])).toBe(true);
    // At most `fall` times the first: half of all is drift, exactly.
    expect(drift([all, all, half])).toBe(true);
    expect(drift([all, none])).toBe(false);
    expect(drift([all])).toBe(false);
    expect(drift([])).toBe(false);
    // Above `fall` times the first is not.
    const three = (n: number) => read({ ideas: [0, 1, 2].map((i) => i < n) });
    expect(drift([three(3), three(3), three(2)])).toBe(false);
    // A first turn that showed nothing has nothing to fall from.
    expect(drift([none, all, none])).toBe(false);
    // Only the last `window` turns count: an earlier fall is not drift now.
    expect(drift([all, none, none, none])).toBe(false);
  });

  test('ideas falling counts only turns on the same point; uncertainty counts the session (R-M2-1)', () => {
    const allA = read({ ideas: [true, true] });
    const noneB = read({ ideas: [false, false, false] });
    // Two answers showing all of card A's ideas on point 0, then a first miss on point 1 (card B): not drift.
    expect(drift([allA, allA, noneB], [noneB])).toBe(false);
    // The same three turns, all on one point: drift.
    expect(drift([allA, allA, noneB], [allA, allA, noneB])).toBe(true);
    // Uncertainty rising across points is still drift.
    expect(drift([read({ hedges: 0 }), read({ hedges: 1 }), unsure()], [unsure()])).toBe(true);
  });

  test('three turns of rising uncertainty ending in "I\'m not sure" is drift', () => {
    expect(drift([read({ hedges: 0 }), read({ hedges: 1 }), unsure()])).toBe(true);
    // Not strictly rising.
    expect(drift([read({ hedges: 1 }), read({ hedges: 1 }), unsure()])).toBe(false);
    expect(drift([unsure(), unsure(), unsure()])).toBe(false);
    // Rising, but ending under `hedgesHigh`.
    expect(drift([read({ hedges: 0 }), read({ hedges: 0.5 }), read({ hedges: 1 })])).toBe(false);
    // Rising and ending at `hedgesHigh` from hedges alone.
    expect(drift([read({ hedges: 0 }), read({ hedges: 1 }), read({ hedges: 2 })])).toBe(true);
    expect(drift([read({ hedges: 1 }), unsure()])).toBe(false);
  });
});
