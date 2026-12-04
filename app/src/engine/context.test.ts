import { describe, expect, test } from 'vitest';
import { CONTEXT_POLES } from '@/content/context-poles';
import type { Context, Dimension } from '@/content/context-poles';
import { clearsBreach, kindOf, unpackDepth } from '@/content/depth';
import type { CallFrom, DepthEntry, DepthIndex, DepthLevel, Instead, Tag } from '@/content/depth';
import { CONTEXT_SAYS, allContexts, breachesOfFull, contextFor, contradictsFull, holds, sizingOf, turned, turnedFor } from '@/engine/context';
import { packedDepth } from 'virtual:ttt-card-index';
import type { Target } from '@/engine/picker';

const tag = (dimension: string, pole: string) => ({ dimension, pole }) as Tag;
function entry(id: string, level: DepthLevel, call: CallFrom, tags: Tag[] = [], instead?: Instead): DepthEntry {
  return { id, level, ...(instead ? { instead } : {}), tags, call, detail: call === 'expert' ? 'expert' : 'model', placed: false };
}
function target(habit: string, e?: DepthEntry): Target {
  return {
    habit, criterion: 'c', reason: 'r',
    ...(e ? { depth: { level: kindOf(e) ?? 'concede', statement: e.id, tags: e.tags, call: e.call, detail: e.detail, placed: e.placed } } : {}),
  } as Target;
}
const DIMS = Object.keys(CONTEXT_POLES) as Dimension[];
/** 40 rng values spread over [0, 1). */
const sweep = Array.from({ length: 40 }, (_, i) => i / 40);
const fixedRng = (v: number) => () => v;
function counting(v: number) {
  const calls = { n: 0 };
  return { calls, rng: () => (calls.n++, v) };
}

describe('the contexts', () => {
  test('there are 576 contexts and no two are the same', () => {
    const all = allContexts();
    expect(all).toHaveLength(576);
    expect(new Set(all.map((c) => JSON.stringify(c))).size).toBe(576);
    for (const c of all) for (const d of DIMS) expect((CONTEXT_POLES[d] as readonly string[]).includes(c[d])).toBe(true);
  });
  test('the order is fixed, and each call gives a fresh array', () => {
    const a = allContexts();
    const b = allContexts();
    expect(a).not.toBe(b);
    expect(a[0]).not.toBe(b[0]);
    expect(a).toEqual(b);
    expect(a[0]).toEqual({ stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' });
    expect(a[1]).toEqual({ ...a[0], watching: 'in_line' });
    expect(a[2]).toEqual({ ...a[0], watching: 'outlier' });
    expect(a[575]).toEqual({ stakes: 'high', complexity: 'high', reversibility: 'hard', time: 'ample', leverage: 'ours_strong', resources: 'ample', relationship: 'ongoing', watching: 'outlier' });
    a[0].stakes = 'high';
    expect(allContexts()[0].stakes).toBe('low');
  });
});

describe('holds', () => {
  const c = allContexts()[0];
  test('a statement with no tag never holds', () => {
    for (const x of allContexts()) expect(holds([], x)).toBe(false);
  });
  test('every tag has to hold', () => {
    expect(holds([tag('stakes', 'low')], c)).toBe(true);
    expect(holds([tag('stakes', 'low'), tag('time', 'short')], c)).toBe(true);
    expect(holds([tag('stakes', 'low'), tag('time', 'ample')], c)).toBe(false);
    expect(holds([tag('stakes', 'high')], c)).toBe(false);
  });
});

describe('what a pole says', () => {
  test('each pole has a sentence, none holds "so", "therefore" or "should"', () => {
    let n = 0;
    for (const d of DIMS) {
      const says = CONTEXT_SAYS[d] as Record<string, string>;
      expect(Object.keys(says).sort()).toEqual([...CONTEXT_POLES[d]].sort());
      for (const [pole, s] of Object.entries(says)) {
        n++;
        expect(s.trim().length, `${d}.${pole}`).toBeGreaterThan(10);
        expect(s, `${d}.${pole}`).not.toMatch(/\b(so|therefore|should|must|because)\b/i);
        expect(s.endsWith('.'), `${d}.${pole}`).toBe(true);
      }
    }
    expect(n).toBe(18);
  });
  test('the three given sentences are word for word', () => {
    expect(CONTEXT_SAYS.leverage.ours_weak).toBe('The other side holds the leverage: the company needs this more than they do.');
    expect(CONTEXT_SAYS.watching.outlier).toBe('What the company is asked to do here is watched, and it would make the company an outlier that those watching would notice.');
    expect(CONTEXT_SAYS.time.short).toBe('The company has very little time: an answer is needed within days.');
    expect(CONTEXT_SAYS.relationship.one_off).toBe('This is a one-time deal, and the company does not expect to deal with the other side again.');
    expect(CONTEXT_SAYS.watching.unwatched).toBe('Nobody outside the deal is watching what the company is asked to do here.');
    expect(CONTEXT_SAYS.watching.in_line).toBe('What the company is asked to do here is watched, and it is in line with what others do.');
  });
  test('each pair of the three poles of who is watching plainly excludes the other', () => {
    const s = CONTEXT_SAYS.watching;
    const poles = ['unwatched', 'in_line', 'outlier'] as const;
    expect([...CONTEXT_POLES.watching]).toEqual([...poles]);
    // What each one says, and what none of the others says.
    const marks = { unwatched: /nobody/i, in_line: /in line with what others do/i, outlier: /an outlier/i } as const;
    for (const p of poles) {
      expect(s[p], p).toMatch(marks[p]);
      for (const q of poles) if (q !== p) expect(s[q], `${q} must not say what ${p} says`).not.toMatch(marks[p]);
    }
    // Watched or not is told in the words themselves: the unwatched one says nobody is watching, the other two say it is watched.
    expect(s.unwatched).not.toMatch(/\bis watched\b/);
    expect(s.in_line).toMatch(/\bis watched\b/);
    expect(s.outlier).toMatch(/\bis watched\b/);
    expect(new Set(poles.map((p) => s[p])).size).toBe(3);
  });
});

describe('sizing', () => {
  test('the sizing follows the context on the four it shares', () => {
    const base: Context = allContexts()[0];
    expect(sizingOf(base)).toEqual({ stakes: 1, complexity: 1, reversibility: 1, time: 3 });
    for (const c of allContexts()) {
      expect(sizingOf(c)).toEqual({
        stakes: c.stakes === 'high' ? 3 : 1,
        complexity: c.complexity === 'high' ? 3 : 1,
        reversibility: c.reversibility === 'hard' ? 3 : 1,
        time: c.time === 'short' ? 3 : 1,
      });
    }
  });
});

describe('drawing a context', () => {
  test('the context makes every chosen statement true', () => {
    const a = entry('a', 'lightly', 'expert', [tag('stakes', 'low'), tag('leverage', 'even')]);
    const b = entry('b', 'none', 'confirmed', [tag('time', 'short'), tag('watching', 'outlier')], 'accept');
    const depth: DepthIndex = { h1: [a], h2: [b] };
    const seen = new Set<string>();
    for (const v of sweep) {
      const { context, conflicts } = contextFor({ depth, targets: [target('h1', a), target('h2', b)], rng: fixedRng(v) });
      expect(conflicts).toBe(0);
      expect(holds(a.tags, context)).toBe(true);
      expect(holds(b.tags, context)).toBe(true);
      seen.add(JSON.stringify(context));
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  test('it never makes true a statement that outranks the one chosen', () => {
    const chosen = entry('c', 'lightly', 'model', [tag('complexity', 'high')]);
    const outranking = entry('o', 'full', 'expert', [tag('stakes', 'high')]);
    const sameLevel = entry('s', 'lightly', 'expert', [tag('time', 'short')]);
    const lower = entry('l', 'none', 'model', [tag('leverage', 'even')], 'accept');
    const depth: DepthIndex = { h: [chosen, outranking, sameLevel, lower] };
    const seen = { time: new Set<string>(), leverage: new Set<string>() };
    for (const v of sweep) {
      const { context, conflicts } = contextFor({ depth, targets: [target('h', chosen)], rng: fixedRng(v) });
      expect(conflicts).toBe(0);
      expect(context.stakes).toBe('low');
      expect(context.complexity).toBe('high');
      seen.time.add(context.time);
      seen.leverage.add(context.leverage);
    }
    // A statement of the same level, or one that does not outrank, is no reason to refuse a context.
    expect(seen.time.size).toBe(2);
    expect(seen.leverage.size).toBe(3);
  });

  test('a breach that cannot be avoided is counted, and nothing outranked by the chosen one is', () => {
    const chosen = entry('c', 'lightly', 'model', [tag('stakes', 'high')]);
    const outranking = entry('o', 'full', 'expert', [tag('stakes', 'high')]);
    const { context, conflicts } = contextFor({ depth: { h: [chosen, outranking] }, targets: [target('h', chosen)], rng: fixedRng(0.5) });
    expect(conflicts).toBe(1);
    expect(context.stakes).toBe('high');
    // Of two of his, the one naming more outranks: the context then keeps clear of it (here, by not being short of time).
    const his1 = entry('h1', 'none', 'expert', [tag('stakes', 'high')], 'accept');
    const his2 = entry('h2', 'lightly', 'confirmed', [tag('stakes', 'high'), tag('time', 'short')]);
    for (const v of sweep) {
      expect(contextFor({ depth: { h: [his1, his2] }, targets: [target('h', his1)], rng: fixedRng(v) }).context.time).toBe('ample');
      const free = contextFor({ depth: { h: [his1, his2] }, targets: [target('h', his2)], rng: fixedRng(v) });
      expect(free.conflicts).toBe(0);
      expect(free.context.time).toBe('short');
    }
  });

  test('a chosen statement not in the index is weighed by the target\'s own call and tags', () => {
    const outranking = entry('o', 'full', 'expert', [tag('stakes', 'high')]);
    const t = target('h', entry('ghost', 'lightly', 'model', [tag('complexity', 'high')]));
    for (const v of sweep) expect(contextFor({ depth: { h: [outranking] }, targets: [t], rng: fixedRng(v) }).context.stakes).toBe('low');
  });

  test("on a point done in full it avoids the expert's own \"less\" statements and ignores a model's", () => {
    const hisLightly = entry('a', 'lightly', 'expert', [tag('stakes', 'high')]);
    const hisProceed = entry('b', 'none', 'confirmed', [tag('time', 'short')], 'proceed');
    const modelLightly = entry('c', 'lightly', 'model', [tag('complexity', 'high')]);
    const full = entry('d', 'full', 'expert', [tag('leverage', 'even')]);
    const depth: DepthIndex = { h: [hisLightly, hisProceed, modelLightly, full] };
    const seen = { complexity: new Set<string>(), leverage: new Set<string>() };
    for (const v of sweep) {
      const { context, conflicts } = contextFor({ depth, targets: [target('h')], rng: fixedRng(v) });
      expect(conflicts).toBe(0);
      expect(context.stakes).toBe('low');
      expect(context.time).toBe('ample');
      seen.complexity.add(context.complexity);
      seen.leverage.add(context.leverage);
    }
    expect(seen.complexity.size).toBe(2);
    expect(seen.leverage.size).toBe(3);
  });

  test('a habit absent from the index has no entries to breach', () => {
    const { conflicts } = contextFor({ depth: {}, targets: [target('nowhere')], rng: fixedRng(0.3) });
    expect(conflicts).toBe(0);
  });

  test("with a flip's base fixed, only what the chosen statement needs differs", () => {
    const a = entry('a', 'lightly', 'expert', [tag('stakes', 'high')]);
    const { stakes: _s, ...rest } = allContexts()[100];
    void _s;
    for (const v of sweep) {
      const { context, conflicts } = contextFor({ depth: { h: [a] }, targets: [target('h', a)], fixed: rest, rng: fixedRng(v) });
      expect(conflicts).toBe(0);
      expect(context).toEqual({ ...rest, stakes: 'high' });
    }
  });

  test('statements that cannot hold together are reported as such', () => {
    const a = entry('a', 'lightly', 'expert', [tag('stakes', 'low')]);
    const b = entry('b', 'lightly', 'expert', [tag('stakes', 'high')]);
    const hisOther = entry('x', 'lightly', 'expert', [tag('time', 'short')]);
    const full = target('h3');
    const { calls, rng } = counting(0.4);
    const r = contextFor({ depth: { h1: [a], h2: [b], h3: [hisOther] }, targets: [target('h1', a), target('h2', b), full], fixed: { leverage: 'even' }, rng });
    expect(r.conflicts).toBe(Infinity);
    expect(calls.n).toBe(1);
    // A lawful context all the same: the fixed fact holds, and his statement of the point done in full is avoided.
    expect(r.context.leverage).toBe('even');
    expect(r.context.time).toBe('ample');
    expect(allContexts().some((c) => JSON.stringify(c) === JSON.stringify(r.context))).toBe(true);
  });

  test('a fixed fact and a chosen statement that disagree are reported as such', () => {
    const a = entry('a', 'lightly', 'expert', [tag('stakes', 'high')]);
    const r = contextFor({ depth: { h: [a] }, targets: [target('h', a)], fixed: { stakes: 'low' }, rng: fixedRng(0) });
    expect(r.conflicts).toBe(Infinity);
    expect(r.context.stakes).toBe('low');
  });

  test('a chosen statement with no tag asks nothing of the context', () => {
    const a = entry('a', 'lightly', 'expert', []);
    const seen = new Set<string>();
    for (const v of sweep) {
      const { context, conflicts } = contextFor({ depth: { h: [a] }, targets: [target('h', a)], rng: fixedRng(v) });
      expect(conflicts).toBe(0);
      seen.add(context.stakes);
    }
    expect(seen.size).toBe(2);
  });

  test("the chosen statement's level is the target's own, not the index entry's", () => {
    // The index lists the chosen id as 'full'; the target says lightly. An expert 'full' entry that outranks must still be avoided.
    const chosenInIndex = entry('c', 'full', 'model', [tag('complexity', 'high')]);
    const outranking = entry('o', 'full', 'expert', [tag('stakes', 'high')]);
    const t = target('h', entry('c', 'lightly', 'model', [tag('complexity', 'high')]));
    for (const v of sweep) {
      const r = contextFor({ depth: { h: [chosenInIndex, outranking] }, targets: [t], rng: fixedRng(v) });
      expect(r.context.stakes).toBe('low');
      expect(r.conflicts).toBe(0);
    }
    // And a concede target is level none, so an expert 'lightly' outranking it is avoided while a 'none' one is not.
    const c2 = entry('c2', 'lightly', 'model', [], 'accept');
    const t2 = target('h2', entry('c2', 'none', 'model', [tag('complexity', 'high')], 'accept'));
    const hisNone = entry('n', 'none', 'expert', [tag('time', 'short')], 'accept');
    const hisLightly = entry('l', 'lightly', 'expert', [tag('stakes', 'high')]);
    for (const v of sweep) {
      const r = contextFor({ depth: { h2: [c2, hisNone, hisLightly] }, targets: [t2], rng: fixedRng(v) });
      expect(r.context.stakes).toBe('low');
    }
  });

  test('a fixed fact no context satisfies gives Infinity, one rng call, and no throw', () => {
    const a = entry('a', 'lightly', 'expert', [tag('stakes', 'low')]);
    const { calls, rng } = counting(0.5);
    const r = contextFor({ depth: { h: [a] }, targets: [target('h', a)], fixed: { stakes: 'nonsense' } as unknown as Partial<Context>, rng });
    expect(r.conflicts).toBe(Infinity);
    expect(calls.n).toBe(1);
    expect(allContexts().some((c) => JSON.stringify(c) === JSON.stringify(r.context))).toBe(true);
  });

  test('exactly one rng call, and the same rng gives the same context', () => {
    const a = entry('a', 'lightly', 'expert', [tag('stakes', 'low')]);
    const args = { depth: { h: [a] }, targets: [target('h', a)] };
    const one = counting(0.77);
    const first = contextFor({ ...args, rng: one.rng });
    expect(one.calls.n).toBe(1);
    expect(contextFor({ ...args, rng: fixedRng(0.77) })).toEqual(first);
    // A draw of 0.9999 stays inside the list.
    expect(() => contextFor({ ...args, rng: fixedRng(0.9999999) })).not.toThrow();
  });
});

describe('a point of any not-at-all kind', () => {
  test('is treated as not at all: the context leaves out a statement of his of another level that outranks it', () => {
    const moves: [string, Instead][] = [['concede', 'accept'], ['go_ahead', 'proceed'], ['defer', 'defer'], ['hold', 'hold_firm'], ['escalate', 'escalate']];
    for (const [, instead] of moves) {
      const chosen = entry('chosen', 'none', 'expert', [tag('stakes', 'high')], instead);
      const outranking = entry('o', 'lightly', 'expert', [tag('stakes', 'high'), tag('time', 'short')]);
      const sameLevel = entry('s', 'none', 'expert', [tag('stakes', 'high'), tag('time', 'short')], 'accept');
      for (const v of sweep) {
        const { context, conflicts } = contextFor({ depth: { h: [chosen, outranking, sameLevel] }, targets: [target('h', chosen)], rng: fixedRng(v) });
        expect(context.stakes).toBe('high');
        expect(context.time, instead).toBe('ample');
        expect(conflicts).toBe(0);
      }
    }
  });

  test('a statement of his whose move is to proceed still counts against a point done in full', () => {
    const proceed = entry('p', 'none', 'expert', [tag('time', 'short')], 'proceed');
    for (const v of sweep) {
      const { context, conflicts } = contextFor({ depth: { h: [proceed] }, targets: [{ habit: 'h', criterion: 'c', reason: 'r' }], rng: fixedRng(v) });
      expect(context.time).toBe('ample');
      expect(conflicts).toBe(0);
    }
  });
});

describe('the pole a fact turns to', () => {
  const TWO_POLE = DIMS.filter((d) => CONTEXT_POLES[d].length === 2);
  const poleList = (d: Dimension) => CONTEXT_POLES[d] as readonly string[];
  const EVERY: Context = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'ample', leverage: 'ours_weak', resources: 'ample', relationship: 'one_off', watching: 'unwatched' };

  test('a two-pole fact turns as before, whatever the habit holds in full: the other pole, in every dimension, from either pole', () => {
    expect(TWO_POLE.length).toBe(6);
    for (const d of TWO_POLE) {
      for (const pole of poleList(d)) {
        const other = poleList(d).find((p) => p !== pole)!;
        const base = { ...EVERY, [d]: pole } as Context;
        // Statements in full of every call, naming every pole of the dimension, with and without a tag that holds, and none at all.
        const named = (id: string, call: CallFrom, p: string, extra: Tag[]) => entry(id, 'full', call, [tag(d, p), ...extra]);
        const holdsHere = tag('relationship', base.relationship);
        const failsHere = tag('relationship', base.relationship === 'one_off' ? 'ongoing' : 'one_off');
        const sets: DepthEntry[][] = [
          [],
          [named('a', 'expert', other, [])],
          [named('a', 'model', other, [holdsHere]), named('b', 'expert', pole, [])],
          [named('a', 'expert', other, [failsHere]), named('b', 'confirmed', other, [holdsHere])],
          [named('a', 'expert', pole, [holdsHere]), entry('b', 'lightly', 'expert', [tag(d, other)]), entry('c', 'none', 'expert', [tag(d, other)], 'sign')],
        ];
        for (const entries of sets) expect(turnedFor(entries, base, tag(d, pole)), `${d} ${pole}`).toBe(turned(d, pole as never));
      }
    }
  });

  test('leverage: the pole an in-full statement names, other than the tag\'s own, whose other tags hold; his before a model\'s, index order within each; else turned', () => {
    const base: Context = { ...EVERY, leverage: 'ours_weak', stakes: 'high' };
    const weak = tag('leverage', 'ours_weak');
    const strong = entry('s1', 'full', 'expert', [tag('leverage', 'ours_strong')]);
    expect(turnedFor([], base, weak)).toBe('even');
    expect(turnedFor([strong], base, weak)).toBe('ours_strong');
    // Another tag of the statement must hold in the earlier situation.
    expect(turnedFor([entry('s2', 'full', 'expert', [tag('leverage', 'ours_strong'), tag('stakes', 'low')])], base, weak)).toBe('even');
    expect(turnedFor([entry('s2', 'full', 'expert', [tag('leverage', 'ours_strong'), tag('stakes', 'high')])], base, weak)).toBe('ours_strong');
    // Only a statement in full names it.
    expect(turnedFor([entry('s3', 'lightly', 'expert', [tag('leverage', 'ours_strong')]), entry('s4', 'none', 'expert', [tag('leverage', 'ours_strong')], 'sign')], base, weak)).toBe('even');
    // The tag's own pole is no turn.
    expect(turnedFor([entry('s5', 'full', 'expert', [tag('leverage', 'ours_weak')])], base, weak)).toBe('even');
    // His (confirmed too) before a model's, whatever the order; index order within each.
    const modelEven = entry('m1', 'full', 'model', [tag('leverage', 'even')]);
    expect(turnedFor([modelEven, strong], base, weak)).toBe('ours_strong');
    expect(turnedFor([modelEven, entry('c1', 'full', 'confirmed', [tag('leverage', 'even')]), strong], base, weak)).toBe('even');
    expect(turnedFor([strong, entry('c1', 'full', 'confirmed', [tag('leverage', 'even')])], base, weak)).toBe('ours_strong');
    // A pole that is not one of the dimension's (a malformed entry) is never turned to: the pole `turned` gives.
    expect(turnedFor([entry('s6', 'full', 'expert', [tag('leverage', 'sideways')])], base, weak)).toBe('even');
    expect(turnedFor([entry('s6', 'full', 'expert', [tag('leverage', 'sideways')]), strong], base, weak)).toBe('ours_strong');
    // Who is watching likewise, from the middle pole.
    expect(turnedFor([entry('w1', 'full', 'expert', [tag('watching', 'unwatched')])], { ...base, watching: 'in_line' }, tag('watching', 'in_line'))).toBe('unwatched');
    expect(turnedFor([], { ...base, watching: 'in_line' }, tag('watching', 'in_line'))).toBe('outlier');
  });
});

describe('a point pressed in full where a statement that does less and an in-full statement both hold', () => {
  const ctx: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'ongoing', watching: 'unwatched' };
  const less = entry('less', 'lightly', 'expert', [tag('stakes', 'high')]);
  const outside: Context = { ...ctx, stakes: 'low' };

  test('a statement that does less and holds does not contradict in full where an in-full statement of his whose tags hold its tags inside them holds too', () => {
    const nested = entry('full', 'full', 'expert', [tag('stakes', 'high'), tag('time', 'ample')]);
    expect(breachesOfFull([less, nested], ctx)).toBe(0);
    expect(contradictsFull([less, nested], ctx)).toBe(false);
    expect(breachesOfFull([nested, less], ctx)).toBe(0);
    // A confirmed model's statement is his; a "none" statement that does less is cleared the same way.
    expect(breachesOfFull([entry('n', 'none', 'expert', [tag('stakes', 'high')], 'accept'), entry('c', 'full', 'confirmed', [tag('stakes', 'high'), tag('time', 'ample')])], ctx)).toBe(0);
    // Only the statement that is cleared: another that does less and is not held inside it still breaches.
    const other = entry('other', 'lightly', 'expert', [tag('resources', 'ample')]);
    expect(breachesOfFull([less, other, nested], ctx)).toBe(1);
    // The in-full statement must hold here: where one of its tags does not, the breach stands.
    expect(breachesOfFull([less, nested], { ...ctx, time: 'short' })).toBe(1);
    expect(breachesOfFull([less, nested], outside)).toBe(0);
  });

  test('an in-full statement with more tags on other facts clears nothing', () => {
    const elsewhere = entry('full', 'full', 'expert', [tag('time', 'ample'), tag('resources', 'ample')]);
    expect(breachesOfFull([less, elsewhere], ctx)).toBe(1);
    expect(contradictsFull([less, elsewhere], ctx)).toBe(true);
    // The same dimension at the other pole is not the same tag.
    const otherPole = entry('full', 'full', 'expert', [tag('stakes', 'low'), tag('time', 'ample')]);
    expect(breachesOfFull([less, otherPole], ctx)).toBe(1);
    // Two tags that do less, one of them outside the in-full statement: not held inside it.
    const two = entry('two', 'lightly', 'expert', [tag('stakes', 'high'), tag('leverage', 'even')]);
    expect(breachesOfFull([two, entry('full', 'full', 'expert', [tag('stakes', 'high'), tag('time', 'ample'), tag('resources', 'ample')])], ctx)).toBe(1);
  });

  test('on equal tags the one that does less governs, as before', () => {
    const same = entry('full', 'full', 'expert', [tag('stakes', 'high')]);
    expect(breachesOfFull([less, same], ctx)).toBe(1);
    expect(contradictsFull([less, same], ctx)).toBe(true);
    // The same set in another order is the same set.
    const two = entry('two', 'lightly', 'expert', [tag('stakes', 'high'), tag('time', 'ample')]);
    expect(breachesOfFull([two, entry('full', 'full', 'expert', [tag('time', 'ample'), tag('stakes', 'high')])], ctx)).toBe(1);
    // Fewer tags in full than the one that does less is no nesting either.
    expect(breachesOfFull([two, entry('f2', 'full', 'expert', [tag('stakes', 'high')])], ctx)).toBe(1);
  });

  test("a model's in-full statement never overrides his", () => {
    const model = entry('full', 'full', 'model', [tag('stakes', 'high'), tag('time', 'ample')]);
    expect(breachesOfFull([less, model], ctx)).toBe(1);
    expect(contradictsFull([less, model], ctx)).toBe(true);
    // And a model's statement that does less is no breach in the first place, whatever is in full.
    expect(breachesOfFull([entry('m', 'lightly', 'model', [tag('stakes', 'high')])], ctx)).toBe(0);
  });

  test('the contexts lawful for the habit in full are the old ones and those where the nested in-full statement holds', () => {
    const nested = entry('full', 'full', 'expert', [tag('stakes', 'high'), tag('time', 'ample')]);
    const lawful = allContexts().filter((c) => !contradictsFull([less, nested], c));
    const before = allContexts().filter((c) => !contradictsFull([less], c));
    expect(lawful.length).toBeGreaterThan(before.length);
    for (const c of before) expect(lawful).toContainEqual(c);
    expect(lawful.filter((c) => c.stakes === 'high').every((c) => c.time === 'ample')).toBe(true);
    expect(outside.stakes).toBe('low');
  });
});

describe('over the real index', () => {
  /** The rule before this task: every statement of his that does less and holds is a breach. */
  const oldBreaches = (entries: readonly DepthEntry[], c: Context) => entries.filter((e) => (e.level === 'lightly' || e.level === 'none') && e.call !== 'model' && holds(e.tags, c)).length;

  // Derived from the index, not pinned: the card tool's exports keep confirming statements, which changes how many pairs the
  // rule touches (96 on 1 habit before export 16deda29, 192 on 2 after). What must hold whatever the count: the rule only removes
  // breaches; it clears one exactly where an in-full statement of his that holds the other's tags inside its own is true with it;
  // and it is not vacuous on the real index (at least one pair cleared, and at least one made lawful in full), which is what this
  // test exists to show. Should an export ever leave no nested pair, that is a change to the rule's reach worth a look, not a
  // count to retype.
  test('over the real index the nested rule removes only breaches, clears one exactly where a nested in-full statement of his holds, and makes in full lawful somewhere', () => {
    const index = unpackDepth(packedDepth);
    const contexts = allContexts();
    expect(contexts).toHaveLength(576);
    let cleared = 0;
    let lawful = 0;
    const his = (e: DepthEntry) => e.call !== 'model';
    for (const entries of Object.values(index)) {
      const fulls = entries.filter((e) => e.level === 'full' && his(e));
      const lessers = entries.filter((e) => (e.level === 'lightly' || e.level === 'none') && his(e));
      for (const c of contexts) {
        const before = oldBreaches(entries, c);
        const after = breachesOfFull(entries, c);
        // The rule only ever removes breaches.
        expect(after).toBeLessThanOrEqual(before);
        // The breaches removed are exactly the statements doing less that a nested in-full statement, true here, holds.
        const covered = lessers.filter((e) => holds(e.tags, c) && fulls.some((f) => holds(f.tags, c) && clearsBreach(f, e))).length;
        expect(before - after).toBe(covered);
        if (after < before) cleared++;
        // The old rule gave a breach and the new gives none: in full is lawful here where it was not.
        if (before > 0 && after === 0) lawful++;
      }
    }
    expect(cleared).toBeGreaterThan(0);
    expect(lawful).toBeGreaterThan(0);
    expect(lawful).toBeLessThanOrEqual(cleared);
  });
});
