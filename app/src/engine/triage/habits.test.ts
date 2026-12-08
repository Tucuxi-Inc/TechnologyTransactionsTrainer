// Choosing the habits an issue is coached against from the deal's context (draft triage, Task 8). A hand-built depth index over
// the test catalog; no provider.
import { describe, expect, test } from 'vitest';
import { catalogOf } from '@/content/catalog';
import type { CallFrom, DepthEntry, DepthIndex, DepthLevel, Tag } from '@/content/depth';
import { shortlist } from '@/engine/picker';
import { testContent } from '@/test-content';
import { CALL_LEVEL, contextHabits, habitsForIssue, holdsIn } from './habits';

const weak: Tag = { dimension: 'leverage', pole: 'ours_weak' };
const strong: Tag = { dimension: 'leverage', pole: 'ours_strong' };
const high: Tag = { dimension: 'stakes', pole: 'high' };
const hard: Tag = { dimension: 'reversibility', pole: 'hard' };

const entry = (id: string, level: DepthLevel, tags: Tag[], call: CallFrom = 'expert'): DepthEntry => ({
  id, level, tags, call, detail: call, placed: false, ...(level === 'none' ? { instead: 'sign' as const } : {}),
});

const sel = catalogOf(testContent());
const habitIds = sel.teachable().map((t) => t.id);
const idx = (depth: DepthIndex) => ({ ...sel, depth: () => depth });

describe('holdsIn', () => {
  test("is false when a tag's dimension is unset", () => expect(holdsIn([weak], {})).toBe(false));
  test('is true only when every tag is set and equal', () => {
    expect(holdsIn([weak, high], { leverage: 'ours_weak', stakes: 'high' })).toBe(true);
    expect(holdsIn([weak, high], { leverage: 'ours_weak' })).toBe(false);
    expect(holdsIn([weak], { leverage: 'ours_strong' })).toBe(false);
  });
  test('no tags never holds', () => expect(holdsIn([], { leverage: 'ours_weak' })).toBe(false));
});

describe('contextHabits', () => {
  const c = { leverage: 'ours_weak', stakes: 'high' } as const;

  test('his lightly statement holding beats a model in-full one', () => {
    const m = contextHabits({ h: [entry('m-full', 'full', [weak], 'model'), entry('his-light', 'lightly', [weak])] }, c);
    expect(m.get('h')).toEqual({ habit: 'h', level: 'lightly', statement: 'his-light' });
  });

  test('his in-full statement that clears a holding lesser one wins', () => {
    const m = contextHabits({ h: [entry('light', 'lightly', [weak]), entry('full', 'full', [weak, high])] }, c);
    expect(m.get('h')).toEqual({ habit: 'h', level: 'full', statement: 'full' });
  });

  test('an in-full statement with the same tags clears nothing, so the lesser one wins', () => {
    const m = contextHabits({ h: [entry('full', 'full', [weak]), entry('light', 'lightly', [weak])] }, c);
    expect(m.get('h')?.statement).toBe('light');
  });

  test("a model's in-full statement does not clear his lesser one", () => {
    const m = contextHabits({ h: [entry('light', 'lightly', [weak]), entry('mfull', 'full', [weak, high], 'model')] }, c);
    expect(m.get('h')?.statement).toBe('light');
  });

  test("a model's statement counts only when none of his holds", () => {
    const only = contextHabits({ h: [entry('m', 'none', [weak], 'model')] }, c);
    expect(only.get('h')).toEqual({ habit: 'h', level: 'none', statement: 'm' });
    const both = contextHabits({ h: [entry('m', 'none', [weak], 'model'), entry('his', 'full', [high])] }, c);
    expect(both.get('h')?.statement).toBe('his');
  });

  test('a statement of his that does not hold leaves the model one to count', () => {
    const m = contextHabits({ h: [entry('his', 'lightly', [strong]), entry('m', 'none', [weak], 'model')] }, c);
    expect(m.get('h')?.statement).toBe('m');
  });

  test('a habit with nothing holding is absent', () => {
    expect(contextHabits({ h: [entry('x', 'full', [strong])], g: [entry('y', 'full', [])] }, c).size).toBe(0);
  });
});

describe('habitsForIssue', () => {
  const text = 'cap on liability and who else is affected after the sale';

  test('gives at most two teachable habits ranked by the issue text', () => {
    const got = habitsForIssue(idx({}), {}, text);
    const ranked = shortlist(sel, text, 12).map((s) => s.id).filter((id) => habitIds.includes(id));
    expect(got).toHaveLength(2);
    expect(got.map((p) => p.habit)).toEqual(ranked.slice(0, 2));
    expect(habitsForIssue(idx({}), {}, text, 1)).toHaveLength(1);
  });

  test('defaults a habit with no holding statement to in full with no statement', () => {
    for (const p of habitsForIssue(idx({}), {}, text)) expect(p).toEqual({ habit: p.habit, level: 'full', statement: null });
  });

  test('keeps only teachable habits', () => {
    const [first] = habitsForIssue(idx({}), {}, text);
    const without = { ...idx({}), teachable: () => sel.teachable().filter((t) => t.id !== first.habit) };
    expect(habitsForIssue(without, {}, text).map((p) => p.habit)).not.toContain(first.habit);
  });

  test('changing leverage changes the level and not the habits', () => {
    const [a] = habitsForIssue(idx({}), {}, text);
    const depth: DepthIndex = { [a.habit]: [entry('w', 'lightly', [weak]), entry('s', 'none', [strong])] };
    const w = habitsForIssue(idx(depth), { leverage: 'ours_weak' }, text);
    const s = habitsForIssue(idx(depth), { leverage: 'ours_strong' }, text);
    expect(w.map((p) => p.habit)).toEqual(s.map((p) => p.habit));
    expect(w.find((p) => p.habit === a.habit)?.level).toBe('lightly');
    expect(s.find((p) => p.habit === a.habit)?.level).toBe('none');
  });

  test('walk-away, value and leverage are read from reversibility, stakes and leverage', () => {
    const [a] = habitsForIssue(idx({}), {}, text);
    const depth: DepthIndex = { [a.habit]: [entry('hh', 'lightly', [hard, high])] };
    expect(habitsForIssue(idx(depth), { reversibility: 'hard', stakes: 'high' }, text)[0].level).toBe('lightly');
    expect(habitsForIssue(idx(depth), { reversibility: 'easy', stakes: 'high' }, text)[0].level).toBe('full');
  });
});

test('CALL_LEVEL maps each call to its depth', () => {
  expect(CALL_LEVEL).toEqual({ fight: 'full', trade: 'lightly', accept: 'none', let_go: 'none' });
});
