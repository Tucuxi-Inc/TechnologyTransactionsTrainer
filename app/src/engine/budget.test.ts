import { describe, expect, test } from 'vitest';
import { assemble, BudgetError, CHARS_PER_TOKEN, MAX_ANSWER_CHARS, roomOf, SLOTS, trimModelText } from '@/engine/budget';

describe('assemble', () => {
  test('a part over its cap throws', () => {
    expect(() => assemble({ answer: 'x'.repeat(SLOTS.answer * CHARS_PER_TOKEN + 1) })).toThrow(BudgetError);
    expect(() => assemble({ role: 'x'.repeat(SLOTS.role * CHARS_PER_TOKEN + 1) })).toThrow(BudgetError);
    expect(() => assemble({ answer: 'x'.repeat(SLOTS.answer * CHARS_PER_TOKEN) })).not.toThrow();
  });

  test('role and card go to the system text, the rest to the user text', () => {
    const p = assemble({ role: 'R', card: 'C', scenario: 'S', point: 'P', conversation: 'V', answer: 'A' });
    expect(p.system).toContain('R');
    expect(p.system).toContain('C');
    expect(p.system).not.toMatch(/[SPVA]\b/);
    for (const t of ['S', 'P', 'V', 'A']) expect(p.user).toContain(t);
  });

  test('conversation keeps only the newest lines that fit', () => {
    const cap = SLOTS.conversation * CHARS_PER_TOKEN;
    const lines = Array.from({ length: 100 }, (_, i) => `${String(i).padStart(3, '0')} ${'x'.repeat(76)}`);
    const { user } = assemble({ conversation: lines.join('\n') });
    const kept = user.split('\n').filter((l) => /^\d{3} /.test(l));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.join('\n').length).toBeLessThanOrEqual(cap);
    expect(kept.at(-1)).toBe(lines[99]);
    expect(kept).toEqual(lines.slice(100 - kept.length));
    expect(kept.length).toBeLessThan(100);
    // one more line would not have fit
    expect(lines.slice(100 - kept.length - 1).join('\n').length).toBeGreaterThan(cap);
  });

  test('a single conversation line longer than the slot is dropped, not truncated', () => {
    const { user } = assemble({ conversation: 'x'.repeat(SLOTS.conversation * CHARS_PER_TOKEN + 1) });
    expect(user).not.toContain('xxx');
  });

  test('the slots are fixed at these caps', () => {
    expect(SLOTS).toEqual({ role: 800, card: 1200, scenario: 1500, point: 500, conversation: 800, answer: 600 });
  });

  test('MAX_ANSWER_CHARS fits the answer slot', () => {
    expect(MAX_ANSWER_CHARS).toBeLessThanOrEqual(SLOTS.answer * CHARS_PER_TOKEN);
  });
});

describe('a slot that uses the room of slots left empty', () => {
  const room = (s: keyof typeof SLOTS) => SLOTS[s] * CHARS_PER_TOKEN;
  const lend = { to: 'conversation', from: ['point', 'answer'] } as const;

  test('roomOf is the slot\'s own room plus the room of each slot lent to it, each counted once', () => {
    expect(roomOf('conversation')).toBe(room('conversation'));
    expect(roomOf('conversation', ['point', 'answer'])).toBe(room('conversation') + room('point') + room('answer'));
    expect(roomOf('conversation', ['point', 'point', 'conversation'])).toBe(room('conversation') + room('point'));
  });

  test('a conversation longer than its own room is kept whole in the room lent to it, printed once under its own heading', () => {
    const text = `lead\n${'x'.repeat(room('conversation') + room('point'))}\ntail`;
    expect(assemble({ conversation: text }).user).not.toContain('xxx');
    const { user } = assemble({ scenario: 'S', conversation: text }, { lend });
    expect(user).toBe(`SCENARIO\nS\n\nRECENT CONVERSATION\n${text}`);
    expect(user).not.toContain('POINT');
    expect(user).not.toContain('LEARNER');
  });

  test('beyond the room lent, the conversation still keeps only the newest lines that fit', () => {
    const all = roomOf('conversation', ['point', 'answer']);
    // Exactly the room: kept whole. One character more: the older line goes.
    expect(assemble({ conversation: `lead\n${'x'.repeat(all - 5)}` }, { lend }).user).toBe(`RECENT CONVERSATION\nlead\n${'x'.repeat(all - 5)}`);
    expect(assemble({ conversation: `lead\n${'x'.repeat(all - 4)}` }, { lend }).user).toBe(`RECENT CONVERSATION\n${'x'.repeat(all - 4)}`);
  });

  test('a lent slot that holds text is refused, and nothing is assembled', () => {
    expect(() => assemble({ conversation: 'c', point: 'p' }, { lend })).toThrow(BudgetError);
    expect(() => assemble({ conversation: 'c', answer: 'a' }, { lend })).toThrow(/answer/);
    // A slot cannot be lent to itself.
    expect(() => assemble({ conversation: 'c' }, { lend: { to: 'conversation', from: ['conversation'] } })).toThrow(BudgetError);
    // An empty lent slot is empty, as assemble reads it.
    expect(assemble({ conversation: 'c', point: '' }, { lend }).user).toBe('RECENT CONVERSATION\nc');
  });

  test('a slot that throws over its cap is held to the room lent to it, and no more', () => {
    const over = 'x'.repeat(room('answer') + room('point'));
    expect(() => assemble({ answer: over })).toThrow(BudgetError);
    expect(assemble({ answer: over }, { lend: { to: 'answer', from: ['point'] } }).user).toBe(`LEARNER\n${over}`);
    expect(() => assemble({ answer: `${over}x` }, { lend: { to: 'answer', from: ['point'] } })).toThrow(BudgetError);
  });

  test('several loans, each to its own slot: each slot is held to its own room and loan; a slot borrowing twice, lent twice, or lent while it borrows throws', () => {
    const scenario = 's'.repeat(room('scenario') + room('point'));
    const conversation = 'c'.repeat(room('conversation') + room('answer'));
    const both = [{ to: 'scenario', from: ['point'] }, { to: 'conversation', from: ['answer'] }] as const;
    expect(assemble({ scenario, conversation }, { lend: both }).user).toBe(`SCENARIO\n${scenario}\n\nRECENT CONVERSATION\n${conversation}`);
    expect(() => assemble({ scenario: `${scenario}x` }, { lend: both })).toThrow(BudgetError);
    // In either order: each slot finds its own loan.
    expect(assemble({ scenario }, { lend: [...both].reverse() }).user).toBe(`SCENARIO\n${scenario}`);
    // One loan in a list is that loan, alone.
    expect(assemble({ scenario }, { lend: [both[0]] })).toEqual(assemble({ scenario }, { lend: both[0] }));
    expect(assemble({ scenario: 's' }, { lend: [] })).toEqual(assemble({ scenario: 's' }));
    expect(() => assemble({ point: 'p' }, { lend: [{ to: 'point', from: ['answer'] }, { to: 'point', from: ['scenario'] }] })).toThrow(/borrows twice/);
    expect(() => assemble({ point: 'p', conversation: 'c' }, { lend: [{ to: 'point', from: ['answer'] }, { to: 'conversation', from: ['answer'] }] })).toThrow(/lent twice/);
    expect(() => assemble({ point: 'p', conversation: 'c' }, { lend: [{ to: 'point', from: ['answer'] }, { to: 'conversation', from: ['point'] }] })).toThrow(/lent while it borrows/);
  });
});

describe('trimModelText', () => {
  test('text within the limit is returned trimmed and whole', () => {
    expect(trimModelText('  One. Two.  ', 10)).toBe('One. Two.');
  });
  test('longer text is cut after the last sentence end within the limit, keeping a closing quote', () => {
    expect(trimModelText('He said "go." Then more words here.', 20)).toBe('He said "go."');
  });
  test('a full stop inside a number is not a sentence end', () => {
    expect(trimModelText('Version 3.5 is out and more words follow here', 20)).toBe('Version 3.5 is out…');
  });
  test('with no sentence end it is cut at a word boundary with an ellipsis, within the limit', () => {
    const out = trimModelText('alpha beta gamma delta', 12);
    expect(out).toBe('alpha beta…');
    expect(out.length).toBeLessThanOrEqual(12);
  });
  test('a space just past the limit never lets the ellipsis overrun it', () => {
    const out = trimModelText('alpha beta gamma', 10);
    expect(out).toBe('alpha…');
    expect(out.length).toBeLessThanOrEqual(10);
  });
  test('one unbroken word is cut hard with an ellipsis, within the limit', () => {
    expect(trimModelText('x'.repeat(30), 10)).toBe(`${'x'.repeat(9)}…`);
  });
});
