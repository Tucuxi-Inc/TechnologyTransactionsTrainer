import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { failedOnLengthAlone, readReply as readReplyOf, tidy, unwrapFence } from './reply-text';
import type { ReadReply } from './reply-text';

/** As the providers read a reply that was NOT cut off: they pass `cut: false`. A caller that passes nothing is tested apart. */
const readReply = <T,>(text: string, schema: z.ZodType<T>, opts: { cut?: boolean } = { cut: false }): ReadReply<T> => readReplyOf(text, schema, opts);

const FENCE = '```';
const schema = z.object({ a: z.number(), note: z.string().overwrite(tidy).min(1).max(10) });
const good = '{"a":1,"note":"hello"}';

describe('the unwrap: a reply wholly inside one fenced block', () => {
  test('a reply wholly inside one fence is read as its inside is', () => {
    const r = readReply(`${FENCE}\n${good}\n${FENCE}`, schema);
    expect(r).toEqual({ ok: true, value: { a: 1, note: 'hello' }, unwrapped: true });
    // the same value a bare reply gives
    const bare = readReply(good, schema);
    expect(bare.ok && r.ok && bare.value).toEqual(r.ok && r.value);
  });

  test('white space at the ends of the reply, and a fence on one line with the closing, are fine', () => {
    expect(readReply(`  \n${FENCE}\n${good}\n${FENCE}\n\n `, schema)).toMatchObject({ ok: true, unwrapped: true });
    expect(readReply(`${FENCE}\r\n${good}\r\n${FENCE}`, schema)).toMatchObject({ ok: true, unwrapped: true });
    expect(readReply(`${FENCE}\n${good}${FENCE}`, schema)).toMatchObject({ ok: true, unwrapped: true });
  });

  test('with a language word and without', () => {
    for (const lang of ['', 'json', 'JSON', 'json5', 'jsonc']) {
      expect(readReply(`${FENCE}${lang}\n${good}\n${FENCE}`, schema), lang).toMatchObject({ ok: true, unwrapped: true });
    }
  });

  test('two fenced blocks are refused, each holding an object', () => {
    expect(readReply(`${FENCE}json\n${good}\n${FENCE}\n${FENCE}json\n${good}\n${FENCE}`, schema)).toEqual({ ok: false, parsed: false });
    expect(unwrapFence(`${FENCE}\n${good}\n${FENCE}\n\n${FENCE}\n${good}\n${FENCE}`)).toEqual({ text: `${FENCE}\n${good}\n${FENCE}\n\n${FENCE}\n${good}\n${FENCE}`, unwrapped: false });
  });

  test('a fence that holds no object is refused, closed or not', () => {
    expect(readReply(`${FENCE}json\nhello there\n${FENCE}`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`Here you go:\n${FENCE}\nno object at all\n${FENCE}\nDone.`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`${FENCE}json\n{"a":1,"no`, schema)).toEqual({ ok: false, parsed: false });
  });

  test('JSON inside the fence that does not parse is refused and not repaired', () => {
    // a trailing comma, a single-quoted key, a cut-off object
    for (const inside of ['{"a":1,"note":"hello",}', "{'a':1,'note':'hello'}", '{"a":1,"note":"hel']) {
      expect(readReply(`${FENCE}json\n${inside}\n${FENCE}`, schema), inside).toEqual({ ok: false, parsed: false });
    }
  });

  test('a text over its limit inside the fence is refused as a bare one is', () => {
    const long = '{"a":1,"note":"this note is far too long"}';
    const fenced = readReply(`${FENCE}json\n${long}\n${FENCE}`, schema);
    const bare = readReply(long, schema);
    expect(fenced).toEqual(bare);
    expect(fenced).toMatchObject({ ok: false, parsed: true, issues: [{ path: 'note', code: 'too_big', maximum: 10, length: 'this note is far too long'.length }] });
  });

  test('a bare reply is read exactly as before: no mark, and no change to what is read', () => {
    const r = readReply(good, schema);
    expect(r).toEqual({ ok: true, value: { a: 1, note: 'hello' } });
    expect('unwrapped' in r).toBe(false);
    expect(readReply(`  ${good}\n`, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' } });
    // a fence's backticks inside a bare reply's own text are not a fence
    const quoted = z.object({ s: z.string() });
    expect(readReply('{"s":"```json\\nx\\n```"}', quoted)).toEqual({ ok: true, value: { s: '```json\nx\n```' } });
  });

  test('a long run of white space, or of backticks, is answered at once and read as before', () => {
    const spaces = ' '.repeat(12_000);
    expect(unwrapFence(`${FENCE}\n${spaces}x`).unwrapped).toBe(false);
    expect(readReply(`${FENCE}\n${spaces}x`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(spaces, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`${FENCE}json\n${good}${spaces}${FENCE}`, schema)).toMatchObject({ ok: true, unwrapped: true });
    const ticks = '`'.repeat(12_000);
    expect(unwrapFence(ticks).unwrapped).toBe(false);
    expect(readReply(ticks, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`${FENCE}\n${ticks}`, schema)).toEqual({ ok: false, parsed: false });
    // a reply that is a fence of nothing is a fence, and its inside does not parse
    expect(unwrapFence(`${FENCE}\n${FENCE}`)).toEqual({ text: '', unwrapped: true });
  });

  test('a fence holding nothing is refused', () => {
    expect(readReply(`${FENCE}\n${FENCE}`, schema)).toEqual({ ok: false, parsed: false });
  });

  test('JSON with a fence inside a string is one object with words round it, and is read as that object', () => {
    const r = readReply(`${FENCE}json\n{"s":"a ${FENCE} b"}\n${FENCE}`, z.object({ s: z.string() }));
    expect(r).toEqual({ ok: true, value: { s: `a ${FENCE} b` }, among: true });
  });
});

describe('one valid object with words round it, or one fenced block with a stray end, is read', () => {
  // A stray closing brace after the object, inside the one fence: the shape a model's last line sometimes takes.
  test('a reply that is one fenced block holding the object and a stray closing brace is read, marked among and never unwrapped', () => {
    expect(readReply(`${FENCE}json\n${good}\n}\n${FENCE}`, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
    expect(readReply(`${FENCE}\n{\n  "a": 1,\n  "note": "hello"\n}\n}\n${FENCE}`, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
  });

  test('a fence closed by two backticks holds one object with words round it, and is read among words', () => {
    expect(readReply(`${FENCE}json\n${good}\n\`\``, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
  });

  test('words, one valid object, words: read as that object, marked among, with no unwrapped mark', () => {
    for (const text of [`Sure. ${good} Done.`, `Here you go:\n${good}`, `${good}\nHope that helps.`, `Here is the JSON:\n${FENCE}json\n${good}\n${FENCE}`, `${FENCE}json\n${good}\n${FENCE}\nHope that helps.`, `${FENCE}json\n${good}`, `Sure.\n${FENCE}\n${good}\n${FENCE}\nDone.`]) {
      const r = readReply(text, schema);
      expect(r, text).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
      expect('unwrapped' in r).toBe(false);
    }
  });

  test('braces in the words, before or after, do not stop the object being found; braces and quotes inside its strings do not end it', () => {
    expect(readReply(`Use {braces} like so: ${good} {and again`, schema)).toMatchObject({ ok: true, value: { a: 1 } });
    expect(readReply(`An open { first. ${good}`, schema)).toMatchObject({ ok: true, value: { a: 1 } });
    expect(readReply('Note: {"a":2,"note":"a } b \\" {"} end', schema)).toMatchObject({ ok: true, value: { a: 2, note: 'a } b " {' } });
  });

  test('two objects are refused, even where both would pass', () => {
    expect(readReply(`${good} and then ${good}`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`First: ${good}\nSecond: {"a":2,"note":"other"}`, schema)).toEqual({ ok: false, parsed: false });
  });

  test('an object that fails the schema is refused as a reply with words round it always was: not parsed, no issues', () => {
    const r = readReply(`Sure. {"a":"one","note":"hello"} Done.`, schema);
    expect(r).toEqual({ ok: false, parsed: false });
    expect(readReply(`Sure. {"a":1,"note":"far too long a note"} Done.`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`Sure. {"a":1,"note":"far too long a note"} Done.`, schema)).not.toHaveProperty('refusedForLength');
  });

  test('nothing inside an object is repaired or picked out: a broken outer object holding a good inner one is refused', () => {
    expect(readReply(`Sure. {"wrap": ${good},} Done.`, z.object({ a: z.number(), note: z.string() }))).toEqual({ ok: false, parsed: false });
    expect(readReply(`Sure. {"a":1,"note":"hello",} Done.`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`Sure. {'a':1,'note':'hello'} Done.`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`Sure. {"a":1,"note":"hel`, schema)).toEqual({ ok: false, parsed: false });
  });

  test('only an object is taken from words: a list or a bare value is not', () => {
    expect(readReply('Sure. [1,2,3] Done.', z.any())).toEqual({ ok: false, parsed: false });
    expect(readReply('Sure. 42 Done.', z.any())).toEqual({ ok: false, parsed: false });
  });

  test('a bare reply is read byte for byte as before, whether it passes, fails its schema, or is not JSON', () => {
    expect(readReply(good, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' } });
    expect(readReply('{"a":"one","note":"hello"}', schema)).toEqual({ ok: false, parsed: true, issues: [{ path: 'a', code: 'invalid_type' }] });
    expect(readReply('{"a":1,"note":"far too long a note"}', schema)).toMatchObject({ ok: false, parsed: true, refusedForLength: { a: 1, note: 'far too long a note' } });
    expect(readReply('plain words', schema)).toEqual({ ok: false, parsed: false });
    expect(readReply('', schema)).toEqual({ ok: false, parsed: false });
  });

  test('the places an object is looked for from are few: one object after forty open braces in words is found, after sixty it is not', () => {
    expect(readReply(`${'{ '.repeat(40)}${good}`, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
    expect(readReply(`${'{ '.repeat(60)}${good}`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply('{'.repeat(200_000), schema)).toEqual({ ok: false, parsed: false });
  });

  test('a broken try BEFORE the one complete object is a restart and is read past; the unclosed or closed broken one that FOLLOWS it refuses the reply', () => {
    expect(readReply(`{"a":1,"note":"he",}\nThe JSON must be complete, here it is in full:\n${good}`, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
    // after it: a later attempt that failed means the earlier one was not the answer
    expect(readReply(`${good}\nbut better: {"a":2,"note":"real",}`, schema)).toEqual({ ok: false, parsed: false });
    expect(readReply(`${good}\nbut better: {"a":2,"no`, schema)).toEqual({ ok: false, parsed: false });
    // braces round words, after the object, are not a broken try
    expect(readReply(`${good}\nsee {the schema} and {below`, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
  });

  test('an object inside an object that never closes is not the reply, whatever the schema takes', () => {
    const inner = z.object({ x: z.number() });
    expect(readReply('{"a":1,"note":"hello","sub":{"x":1}', inner)).toEqual({ ok: false, parsed: false });
    expect(readReply(`{"wrap": ${good}, "more": "cut`, schema)).toEqual({ ok: false, parsed: false });
    // an unclosed brace that does not look like an object (words) does not stop an object after it being read
    expect(readReply(`An open { first, then ${good}`, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' }, among: true });
  });

  test('a reply cut off is never read from among words: with `cut`, only the whole text is read', () => {
    expect(readReply(`Sure. ${good} Done.`, schema, { cut: true })).toEqual({ ok: false, parsed: false });
    expect(readReply(`${FENCE}json\n${good}\n}\n${FENCE}`, schema, { cut: true })).toEqual({ ok: false, parsed: false });
    // a cut reply that is read as a whole is read as before: bare, or wholly one fence
    expect(readReply(good, schema, { cut: true })).toEqual({ ok: true, value: { a: 1, note: 'hello' } });
    expect(readReply(`${FENCE}json\n${good}\n${FENCE}`, schema, { cut: true })).toEqual({ ok: true, value: { a: 1, note: 'hello' }, unwrapped: true });
    // and the same replies are read where the caller says they were not cut
    expect(readReply(`Sure. ${good} Done.`, schema, { cut: false })).toMatchObject({ ok: true, among: true });
    // a caller that says nothing gets the strict reading of before: nothing is ever read from among words
    for (const text of [`Sure. ${good} Done.`, `${FENCE}json\n${good}\n}\n${FENCE}`, `Here:\n${good}`]) {
      expect(readReplyOf(text, schema), text).toEqual({ ok: false, parsed: false });
      expect(readReplyOf(text, schema, {}), text).toEqual({ ok: false, parsed: false });
    }
    expect(readReplyOf(good, schema)).toEqual({ ok: true, value: { a: 1, note: 'hello' } });
  });
});

describe('what a refusal says', () => {
  test('the length is of the tidied text, as the schema checked it, and names no text', () => {
    // 6 words of 2 letters, with runs of white space between: raw 40, tidied 17 > 10
    const messy = 'ab   cd\n\n\n ef  gh ij  kl';
    const r = readReply(JSON.stringify({ a: 1, note: messy }), schema);
    expect(r).toMatchObject({ ok: false, parsed: true });
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(r.issues).toEqual([{ path: 'note', code: 'too_big', maximum: 10, length: tidy(messy).length }]);
    expect(JSON.stringify(r.issues)).not.toContain('ab');
  });

  test('the length is the one the schema checked: the tidied text for a schema that tidies, the text itself for one that does not', () => {
    const messy = 'ab   cd\n\n\n ef  gh ij  kl';
    const plain = z.object({ note: z.string().max(10) });
    const r = readReply(JSON.stringify({ note: messy }), plain);
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(r.issues).toEqual([{ path: 'note', code: 'too_big', maximum: 10, length: messy.length }]);
    // a schema that only trims checked the text with its inner runs of white space
    const trimmed = z.object({ note: z.string().trim().max(10) });
    const t = readReply(JSON.stringify({ note: `  ${messy}  ` }), trimmed);
    if (t.ok || !t.parsed) throw new Error('unreachable');
    expect(t.issues[0].length).toBe(messy.length);
    // the tidying schema's length is not the plain one
    expect(tidy(messy).length).not.toBe(messy.length);
  });

  test('a path segment the schema does not name (a key the model wrote) is not carried on an issue', () => {
    const rec = z.object({ map: z.record(z.string(), z.string().max(2)), list: z.array(z.string().max(2)) });
    const r = readReply(JSON.stringify({ map: { 'SECRET-KEY-from-the-model': 'toolong' }, list: ['toolong'] }), rec);
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(r.issues.map((i) => i.path)).toEqual(['map.*', 'list.0']);
    expect(JSON.stringify(r.issues)).not.toContain('SECRET');
  });

  test('a text that is long only before tidying is not refused, so no length is reported', () => {
    expect(readReply(JSON.stringify({ a: 1, note: `ab${' '.repeat(40)}cd` }), schema)).toMatchObject({ ok: true });
  });

  test('a kind that is wrong or a key that is missing is an issue with no length', () => {
    const r = readReply('{"a":"x"}', schema);
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(r.issues.map((i) => i.path).sort()).toEqual(['a', 'note']);
    for (const i of r.issues) expect('length' in i).toBe(false);
  });

  test('at most twelve issues ride on a refusal', () => {
    const many = z.object({ list: z.array(z.string().max(1)) });
    const r = readReply(JSON.stringify({ list: Array.from({ length: 30 }, () => 'toolong') }), many);
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(r.issues).toHaveLength(12);
    expect(r.issues[0]).toEqual({ path: 'list.0', code: 'too_big', maximum: 1, length: 7 });
  });
});

/** The schema's own issues for a reply, as `failedOnLengthAlone` is given them. */
const issuesOf = <T,>(s: z.ZodType<T>, value: unknown) => {
  const r = s.safeParse(value, { reportInput: true });
  if (r.success) throw new Error('the made-up reply was accepted');
  return r.error.issues;
};

describe('a reply that failed on length alone', () => {
  const shape = z.object({ note: z.string().overwrite(tidy).max(5), list: z.array(z.string()).max(1), n: z.number().max(1), kind: z.literal('x') });
  const ok = { note: 'ok', list: ['a'], n: 1, kind: 'x' };

  test('one text over its limit is length alone', () => {
    expect(failedOnLengthAlone(issuesOf(shape, { ...ok, note: 'far too long' }))).toBe(true);
  });

  test('several texts over their limits, and a text in a list, are length alone', () => {
    const many = z.object({ a: z.string().max(1), list: z.array(z.string().max(1)) });
    expect(failedOnLengthAlone(issuesOf(many, { a: 'xx', list: ['yy', 'zz'] }))).toBe(true);
  });

  test('a list with too many items is not', () => {
    expect(failedOnLengthAlone(issuesOf(shape, { ...ok, list: ['a', 'b'] }))).toBe(false);
  });

  test('a number over its maximum is not', () => {
    expect(failedOnLengthAlone(issuesOf(shape, { ...ok, n: 9 }))).toBe(false);
  });

  test('a missing key is not', () => {
    const { kind: _gone, ...without } = ok;
    expect(failedOnLengthAlone(issuesOf(shape, without))).toBe(false);
  });

  test('a wrong kind is not', () => {
    expect(failedOnLengthAlone(issuesOf(shape, { ...ok, n: 'one' }))).toBe(false);
    expect(failedOnLengthAlone(issuesOf(shape, { ...ok, kind: 'y' }))).toBe(false);
  });

  test('a key the schema does not name is not', () => {
    expect(failedOnLengthAlone(issuesOf(shape.strict(), { ...ok, extra: 1 }))).toBe(false);
  });

  test("a rule of the schema's own is not", () => {
    const rule = z.object({ note: z.string().max(5) }).superRefine((_v, ctx) => ctx.addIssue({ code: 'custom', message: 'no' }));
    expect(failedOnLengthAlone(issuesOf(rule, { note: 'ok' }))).toBe(false);
  });

  test('one issue of another kind beside a text over its limit is not', () => {
    expect(failedOnLengthAlone(issuesOf(shape, { ...ok, note: 'far too long', n: 'one' }))).toBe(false);
    expect(failedOnLengthAlone(issuesOf(shape, { ...ok, note: 'far too long', list: ['a', 'b'] }))).toBe(false);
  });

  test('no issue at all is not', () => {
    expect(failedOnLengthAlone([])).toBe(false);
  });

  test('the reading carries the parsed reply for length alone, and for nothing else', () => {
    const long = { ...ok, note: 'far too long' };
    const r = readReply(JSON.stringify(long), shape);
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(r.refusedForLength).toEqual(long);
    // a fenced reply the rule takes is read as its inside
    expect(readReply(`${FENCE}json\n${JSON.stringify(long)}\n${FENCE}`, shape)).toMatchObject({ ok: false, parsed: true, refusedForLength: long });
    // another kind of refusal, alone or beside a length, carries nothing
    for (const bad of [{ ...ok, n: 9 }, { ...ok, note: 'far too long', n: 9 }, { ...ok, note: 'far too long', kind: 'y' }]) {
      const o = readReply(JSON.stringify(bad), shape);
      expect(o).toMatchObject({ ok: false, parsed: true });
      expect('refusedForLength' in o).toBe(false);
    }
    // a reply that did not parse, or a fence the rule does not take, carries nothing
    expect(readReply('not json', shape)).toEqual({ ok: false, parsed: false });
    expect(readReply(`Here:\n${FENCE}json\n${JSON.stringify(long)}\n${FENCE}`, shape)).toEqual({ ok: false, parsed: false });
  });

  test('a kind of issue past the twelfth still makes the refusal not length alone', () => {
    const many = z.object({ list: z.array(z.string().max(1)), k: z.number() });
    const r = readReply(JSON.stringify({ list: Array.from({ length: 14 }, () => 'toolong'), k: 'x' }), many);
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(r.issues).toHaveLength(12);
    expect(r.issues.every((i) => i.code === 'too_big')).toBe(true);
    expect('refusedForLength' in r).toBe(false);
  });

  test('the issues still name no text of the reply', () => {
    const r = readReply(JSON.stringify({ ...ok, note: 'SECRETLY long' }), shape);
    if (r.ok || !r.parsed) throw new Error('unreachable');
    expect(JSON.stringify(r.issues)).not.toContain('SECRET');
  });
});
