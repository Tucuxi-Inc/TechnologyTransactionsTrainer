import { describe, expect, test } from 'vitest';
import { CONCESSIONS, MOVES, decoyFits, fullBasis, keepsSomething, kindOf, outranks, packDepth, unpackDepth, usable } from '@/content/depth';
import type { DepthEntry, DepthLevel } from '@/content/depth';
import type { CallFrom, Instead, Tag } from '@/content/depth';
import { INSTEAD } from '@/content/context-poles';
import type { Context } from '@/content/context-poles';

const tag = (dimension: string, pole: string) => ({ dimension, pole }) as Tag;
function entry(id: string, level: DepthLevel, call: CallFrom, tags: Tag[] = [], instead?: Instead): DepthEntry {
  return { id, level, ...(instead ? { instead } : {}), tags, call, detail: call, placed: false };
}

describe('which statements can make a point', () => {
  test("a model's concede is not usable, a model's lightly is, a confirmed model's concede is", () => {
    const modelConcede = entry('a', 'none', 'model', [], 'accept');
    const modelLightly = entry('b', 'lightly', 'model');
    const confirmedConcede = entry('c', 'none', 'confirmed', [], 'sign');
    expect(usable([modelConcede, modelLightly, confirmedConcede]).map((e) => e.id)).toEqual(['b', 'c']);
  });

  test('every move that has a kind is usable, and no other is', () => {
    for (const instead of INSTEAD) {
      const got = usable([entry('x', 'none', 'expert', [], instead)]).length === 1;
      expect(got).toBe(kindOf({ level: 'none', instead }) !== null);
    }
    expect([...CONCESSIONS]).toEqual(['accept', 'sign', 'do_not_raise', 'trade']);
  });

  test('a statement in full is never usable, and an expert lightly always is', () => {
    expect(usable([entry('f', 'full', 'expert'), entry('l', 'lightly', 'expert')]).map((e) => e.id)).toEqual(['l']);
  });

  test('a statement of his whose move is to proceed is usable, a model\'s is not, and one whose move is "other" is not', () => {
    const proceed = entry('p', 'none', 'expert', [{ dimension: 'time', pole: 'short' }], 'proceed');
    expect(usable([proceed]).map((e) => e.id)).toEqual(['p']);
    expect(usable([entry('m', 'none', 'model', [], 'proceed')])).toEqual([]);
    expect(usable([entry('o', 'none', 'expert', [], 'other')])).toEqual([]);
    expect(usable([entry('n', 'none', 'expert')])).toEqual([]);
  });
});

describe('the kinds of a point', () => {
  test('each move has one kind and "other", "comply" and "walk away" have none', () => {
    const owners = new Map<string, string[]>();
    for (const [kind, moves] of Object.entries(MOVES)) for (const m of moves) owners.set(m, [...(owners.get(m) ?? []), kind]);
    for (const instead of INSTEAD) {
      const kinds = owners.get(instead) ?? [];
      expect(kinds.length, instead).toBeLessThanOrEqual(1);
      expect(kindOf({ level: 'none', instead }), instead).toBe(kinds[0] ?? null);
    }
    for (const instead of ['other', 'comply', 'walk_away'] as const) expect(kindOf({ level: 'none', instead })).toBeNull();
    expect(kindOf({ level: 'none' })).toBeNull();
    expect(kindOf({ level: 'full' })).toBeNull();
    expect(kindOf({ level: 'full', instead: 'accept' })).toBeNull();
    expect(kindOf({ level: 'lightly' })).toBe('lightly');
    expect(kindOf({ level: 'none', instead: 'accept' })).toBe('concede');
    expect(kindOf({ level: 'none', instead: 'proceed' })).toBe('go_ahead');
    expect(kindOf({ level: 'none', instead: 'defer' })).toBe('defer');
    expect(kindOf({ level: 'none', instead: 'hold_firm' })).toBe('hold');
    expect(kindOf({ level: 'none', instead: 'flag_and_proceed' })).toBe('escalate');
    expect(MOVES.concede).toBe(CONCESSIONS);
  });
});

describe('the reason for pressing in full', () => {
  const ctx = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'new', watching: 'unwatched' } as unknown as Context;
  const holdsHere = [tag('stakes', 'high')];
  const notHere = [tag('stakes', 'low')];
  test("is the expert's statement that holds here before a model's, and none when none holds", () => {
    const model = entry('m1', 'full', 'model', holdsHere);
    const expert = entry('e2', 'full', 'expert', holdsHere);
    const confirmed = entry('c3', 'full', 'confirmed', holdsHere);
    expect(fullBasis([model, expert, confirmed], ctx)?.id).toBe('e2');
    expect(fullBasis([model, confirmed, expert], ctx)?.id).toBe('c3');
    expect(fullBasis([model], ctx)?.id).toBe('m1');
    expect(fullBasis([entry('e1', 'full', 'expert', notHere), model], ctx)?.id).toBe('m1');
    expect(fullBasis([entry('e1', 'full', 'expert', notHere), entry('e2', 'full', 'expert', [...holdsHere, tag('time', 'short')])], ctx)).toBeNull();
    expect(fullBasis([], ctx)).toBeNull();
  });
  test('where an in-full statement clears a breach it is the basis shown, and elsewhere the basis is what it was', () => {
    const less = entry('l1', 'lightly', 'expert', [tag('stakes', 'high')]);
    const plain = entry('e1', 'full', 'expert', [tag('time', 'ample')]);
    const nested = entry('e2', 'full', 'expert', [tag('stakes', 'high'), tag('time', 'ample')]);
    // Nothing that does less holds: the first of his that holds, as before.
    expect(fullBasis([plain, nested], ctx)?.id).toBe('e1');
    // The statement that does less holds and the nested statement clears it: that one, wherever it stands in the index.
    expect(fullBasis([plain, less, nested], ctx)?.id).toBe('e2');
    expect(fullBasis([nested, plain, less], ctx)?.id).toBe('e2');
    // A model's statement is no basis over his, and clears nothing.
    expect(fullBasis([entry('m1', 'full', 'model', [tag('stakes', 'high'), tag('time', 'ample')]), plain, less], ctx)?.id).toBe('e1');
    // Equal tags clear nothing: as before.
    expect(fullBasis([plain, less, entry('e3', 'full', 'expert', [tag('stakes', 'high')])], ctx)?.id).toBe('e1');
    // More tags on other facts clear nothing: as before.
    expect(fullBasis([plain, less, entry('e4', 'full', 'expert', [tag('time', 'ample'), tag('resources', 'ample')])], ctx)?.id).toBe('e1');
    // The statement that does less does not hold here: as before.
    expect(fullBasis([plain, entry('l2', 'lightly', 'expert', [tag('stakes', 'low')]), nested], ctx)?.id).toBe('e1');
    // Where the nested statement does not hold, it cannot be the basis.
    expect(fullBasis([plain, less, nested], { ...ctx, time: 'short' } as Context)).toBeNull();
  });
  test('an entry with no tag never holds, and only a full statement counts', () => {
    expect(fullBasis([entry('e', 'full', 'expert', [])], ctx)).toBeNull();
    expect(fullBasis([entry('l', 'lightly', 'expert', holdsHere), entry('n', 'none', 'expert', holdsHere, 'accept')], ctx)).toBeNull();
  });
});

describe('which statement outranks which', () => {
  const t = (n: number): Tag[] => [tag('stakes', 'low'), tag('time', 'short'), tag('leverage', 'even')].slice(0, n);
  test("the expert's outranks a model's; of two of his, the one naming more", () => {
    expect(outranks(entry('a', 'lightly', 'expert', t(1)), entry('b', 'lightly', 'model', t(3)))).toBe(true);
    expect(outranks(entry('a', 'lightly', 'confirmed', t(1)), entry('b', 'lightly', 'model', t(3)))).toBe(true);
    expect(outranks(entry('b', 'lightly', 'model', t(3)), entry('a', 'lightly', 'expert', t(1)))).toBe(false);
    expect(outranks(entry('a', 'lightly', 'expert', t(2)), entry('b', 'lightly', 'confirmed', t(1)))).toBe(true);
    expect(outranks(entry('a', 'lightly', 'confirmed', t(1)), entry('b', 'lightly', 'expert', t(2)))).toBe(false);
    expect(outranks(entry('a', 'lightly', 'model', t(2)), entry('b', 'lightly', 'model', t(1)))).toBe(true);
  });
  test('equal tags, or nothing to tell them apart, outrank nothing', () => {
    expect(outranks(entry('a', 'lightly', 'expert', t(2)), entry('b', 'lightly', 'expert', t(2)))).toBe(false);
    expect(outranks(entry('a', 'lightly', 'model', t(2)), entry('b', 'lightly', 'model', t(2)))).toBe(false);
  });
});

describe('the packed form carries the marks of the lead\'s review', () => {
  test('packing and unpacking keep the new fields and leave them out where unset', () => {
    const plain = entry('plain', 'lightly', 'expert');
    const reworded: DepthEntry = { ...entry('rw', 'lightly', 'confirmed'), reworded: true };
    const mine: DepthEntry = { ...entry('mine', 'none', 'expert', [tag('time', 'short')], 'defer'), detail: 'confirmed', detailReworded: true };
    const modelDetail: DepthEntry = { ...entry('md', 'none', 'expert', [], 'sign'), detail: 'model' };
    const full: DepthEntry = { ...entry('f', 'full', 'confirmed'), reworded: true, placed: true };
    const index = { h: [plain, reworded, mine, modelDetail, full] };
    const packed = packDepth(index) as Record<string, string[][]>;
    // Nothing is carried where it is unset or at its usual value: the plain entry is four cells, and so is a confirmed call whose detail is confirmed but for 'r'.
    expect(packed.h[0]).toEqual(['plain', 'lightly', 'expert', '']);
    expect(packed.h[1]).toEqual(['rw', 'lightly', 'confirmed', '', 'r']);
    expect(packed.h[2].slice(4).sort()).toEqual(['R', 'd:confirmed']);
    expect(packed.h[3].slice(4)).toEqual(['d:model']);
    expect(packed.h[4].slice(4).sort()).toEqual(['p', 'r']);
    const back = unpackDepth(JSON.parse(JSON.stringify(packed)));
    expect(back.h).toStrictEqual(index.h);
    // An entry without the marks comes back without the keys, not with them undefined.
    for (const e of [back.h[0], back.h[3]]) {
      expect(Object.hasOwn(e, 'reworded')).toBe(false);
      expect(Object.hasOwn(e, 'detailReworded')).toBe(false);
    }
  });

  test('a confirmed call whose detail is not confirmed is refused on unpack, with a detail flag of any value; a model or expert call may carry a different detail', () => {
    for (const flag of ['d:expert', 'd:confirmed', 'd:model']) {
      expect(() => unpackDepth({ h: [['a', 'lightly', 'confirmed', '', flag]] }), `confirmed call ${flag}`).toThrow(/depth index/);
    }
    expect(unpackDepth({ h: [['a', 'lightly', 'confirmed', '']] }).h[0].detail).toBe('confirmed');
    expect(unpackDepth({ h: [['a', 'lightly', 'model', '', 'd:expert']] }).h[0].detail).toBe('expert');
    expect(() => unpackDepth({ h: [['a', 'lightly', 'model', '', 'd:confirmed']] }), 'a model call never has a confirmed detail').toThrow(/depth index/);
    expect(unpackDepth({ h: [['a', 'lightly', 'expert', '', 'd:confirmed']] }).h[0].detail).toBe('confirmed');
  });

  test('an unknown detail or flag is refused, not guessed', () => {
    for (const flag of ['d', 'd:', 'd:someone', 'r!', 'x']) {
      expect(() => unpackDepth({ h: [['a', 'lightly', 'expert', '', flag]] }), flag).toThrow(/depth index/);
    }
    expect(unpackDepth({ h: [['a', 'lightly', 'expert', '', 'd:model']] }).h[0].detail).toBe('model');
  });
});

describe('where a statement still keeps something (keepsSomething)', () => {
  test('true for every lightly; for trade; for accept only where the statement carries the mark; false for sign, do_not_raise and every other move', () => {
    expect(keepsSomething(entry('l', 'lightly', 'expert'))).toBe(true);
    expect(keepsSomething(entry('l', 'lightly', 'model'))).toBe(true);
    expect(keepsSomething(entry('t', 'none', 'expert', [], 'trade'))).toBe(true);
    expect(keepsSomething({ ...entry('a', 'none', 'expert', [], 'accept'), keepsAnAsk: true })).toBe(true);
    expect(keepsSomething(entry('a', 'none', 'expert', [], 'accept'))).toBe(false);
    expect(keepsSomething(entry('s', 'none', 'expert', [], 'sign'))).toBe(false);
    expect(keepsSomething(entry('d', 'none', 'expert', [], 'do_not_raise'))).toBe(false);
    // The mark never makes another move keep something.
    for (const instead of INSTEAD.filter((x) => x !== 'accept' && x !== 'trade')) {
      expect(keepsSomething({ ...entry('m', 'none', 'expert', [], instead), keepsAnAsk: true }), instead).toBe(false);
    }
    // A statement in full keeps nothing it is asked about.
    expect(keepsSomething(entry('f', 'full', 'expert'))).toBe(false);
  });

  test('a stored point\'s depth, whose level is its kind, is read the same way', () => {
    expect(keepsSomething({ level: 'lightly' })).toBe(true);
    expect(keepsSomething({ level: 'concede', instead: 'trade' })).toBe(true);
    expect(keepsSomething({ level: 'concede', instead: 'accept', keepsAnAsk: true })).toBe(true);
    expect(keepsSomething({ level: 'concede', instead: 'accept' })).toBe(false);
    expect(keepsSomething({ level: 'concede', instead: 'sign' })).toBe(false);
    expect(keepsSomething({ level: 'defer', instead: 'defer' })).toBe(false);
  });

  test('the mark is packed as the flag k and unpacked, only where it is set, and only on an accepting statement', () => {
    const marked: DepthEntry = { ...entry('m', 'none', 'expert', [], 'accept'), keepsAnAsk: true };
    const plain = entry('p', 'none', 'expert', [], 'accept');
    const packed = packDepth({ h: [marked, plain] }) as Record<string, string[][]>;
    expect(packed.h[0].slice(4)).toEqual(['k']);
    expect(packed.h[1].slice(4)).toEqual([]);
    const back = unpackDepth(JSON.parse(JSON.stringify(packed)));
    expect(back.h).toStrictEqual([marked, plain]);
    expect(Object.hasOwn(back.h[1], 'keepsAnAsk')).toBe(false);
    for (const level of ['lightly', 'full', 'none:sign', 'none:trade']) {
      expect(() => unpackDepth({ h: [['a', level, 'expert', '', 'k']] }), level).toThrow(/depth index/);
    }
  });
});

describe('where the neutral question may be asked as a decoy on a point pressed in full (hands-on finding (k); ruling A+B)', () => {
  const HERE = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'ample', leverage: 'ours_weak', resources: 'ample', relationship: 'ongoing', watching: 'unwatched' } as Context;
  const full = entry('full-high', 'full', 'expert', [tag('stakes', 'high')]);

  test('A: never where a statement of his doing less holds here, cleared or not; a model\'s, or one that does not hold, does not stop it', () => {
    expect(decoyFits([full], HERE)).toBe(true);
    for (const call of ['expert', 'confirmed'] as const) {
      expect(decoyFits([full, entry('less', 'lightly', call, [tag('relationship', 'ongoing')])], HERE), call).toBe(false);
      expect(decoyFits([full, entry('none', 'none', call, [tag('relationship', 'ongoing')], 'sign')], HERE), call).toBe(false);
    }
    // Cleared under rule (ii) (a confirmed in-full statement holding its tag and one more) still stops it: the two pull both ways.
    const clearing = entry('full-clears', 'full', 'confirmed', [tag('reversibility', 'hard'), tag('relationship', 'ongoing')]);
    const less = entry('less', 'lightly', 'expert', [tag('relationship', 'ongoing')]);
    expect(fullBasis([clearing, less], HERE)?.id).toBe('full-clears');
    expect(decoyFits([clearing, less], HERE)).toBe(false);
    expect(decoyFits([full, entry('model-less', 'lightly', 'model', [tag('relationship', 'ongoing')])], HERE)).toBe(true);
    expect(decoyFits([full, entry('elsewhere', 'lightly', 'expert', [tag('relationship', 'one_off')])], HERE)).toBe(true);
    expect(decoyFits([full, entry('untagged', 'lightly', 'expert')], HERE)).toBe(true);
  });

  test('B: in a flipped look-alike, only where the reason names the turned fact at its turned pole', () => {
    const flip = { dimension: 'leverage', to: 'ours_weak' } as const;
    expect(decoyFits([full], HERE, flip)).toBe(false);
    expect(decoyFits([entry('weak', 'full', 'expert', [tag('leverage', 'ours_weak')]), full], HERE, flip)).toBe(true);
    // The dimension at the other pole does not hold here, so it is no reason; with no reason at all, no decoy.
    expect(decoyFits([entry('strong', 'full', 'expert', [tag('leverage', 'ours_strong')])], HERE, flip)).toBe(false);
    expect(decoyFits([], HERE, flip)).toBe(false);
    // The reason is fullBasis's own: his before a model's, so a model's naming the flip does not count where his does not.
    expect(decoyFits([full, entry('model-weak', 'full', 'model', [tag('leverage', 'ours_weak')])], HERE, flip)).toBe(false);
    // The pole is read, not only the dimension (review M1): a reason naming leverage at a pole other than the turned one is none.
    const strongHere = { ...HERE, leverage: 'ours_strong' } as Context;
    expect(fullBasis([entry('strong', 'full', 'expert', [tag('leverage', 'ours_strong')])], strongHere)?.id).toBe('strong');
    expect(decoyFits([entry('strong', 'full', 'expert', [tag('leverage', 'ours_strong')])], strongHere, flip)).toBe(false);
  });
});
