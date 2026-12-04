// Task 49: a point too long for the mentor's reading prompt is refused with a line that names what to shorten and by how much, in the form the
// length refusals have. What counts towards the point part of that prompt, the line as the model reads it, and that a text cut to the target
// makes the part fit. Made-up statements and cards only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import type { Content } from '@/content/load';
import { CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { feedback, FEEDBACK_HEAD, pointFindings } from '@/engine/generate';
import type { Situation, WrittenPoint } from '@/engine/generate';
import { shortenReading } from '@/engine/generate-checks';
import { CONTRAST_QUESTION } from '@/engine/generate-shape';
import type { Point } from '@/content/schema';
import type { GeneratePlan, Target } from '@/engine/picker';
import { wordsOf } from '@/engine/shorten';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import pin from '@/engine/fixtures/point-before-depth.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const fixturePoints = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const ORCHARD = 'zq42orchard'; // why-now, concede (sign): keeps nothing
const base = situationPin.plans.guided as GeneratePlan;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
type Depth = NonNullable<Target['depth']>;
const orchard: Depth = { level: 'concede', statement: ORCHARD, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };
const situation = pin.situation as unknown as Situation;
const lessPlan = (depth: Depth): GeneratePlan => ({ ...base, level: 'guided', targets: base.targets.map((t, i) => (i === 1 ? { ...t, depth } : { ...t })), context: CONTEXT });
/** The card's criterion is what the whole habit's entry says; at its longest (500 once cut) it takes the most of the point part. */
const wide = (c: Content): Content => ({ ...c, habit: (id: string) => { const h = c.habit(id); return { ...h, criteria: h.criteria.map((x) => ({ ...x, statement: `${'c'.repeat(499)}.` })) }; } });
const asTrade: Content = { ...content, depthProse: (id: string) => (id === ORCHARD ? { ...content.depthProse!(id)!, instead: 'trade' as const } : content.depthProse!(id)) };
const cap = SLOTS.point * CHARS_PER_TOKEN;
const w = fixturePoints[1];
const pointOf = (question: number, key: number, second: number, third: number): WrittenPoint => ({
  ...w, question: `${'q'.repeat(question - 1)}?`, key: { ...w.key, text: 'k'.repeat(key) }, second: { ...w.second, text: 's'.repeat(second) }, third: { ...w.third!, text: 't'.repeat(third) },
});
// The point checked is the plan's second (target 1): a finding names the plan's index (Task 60).
const DOES_NOT_FIT = /^points\.1: the reading prompt does not fit/;
const findingsOf = (point: WrittenPoint, c: Content = wide(content), plan: GeneratePlan = lessPlan(orchard)) => pointFindings({ point, target: 1, situation, plan, content: c, kept: [] }).filter((f) => DOES_NOT_FIT.test(f.problem));
const LINE = (field: string, length: number, target: number) =>
  `- ${field}: this was ${length} characters; write it in at most ${target} characters (about ${wordsOf(target)} words), so that the whole point fits the mentor's prompt.`;
/** How far the point part is over its room for a point, as the assembler says it (the same words the problem keeps). */
const overOf = (found: { problem: string }[]): number =>
  Math.max(...found.map((f) => {
    const m = /The point part is (\d+) characters; its cap is (\d+)\./.exec(f.problem)!;
    return Number(m[1]) - Number(m[2]);
  }));
/** What the brief says: the length less the overflow and a margin of a sixth of it (at least 20), rounded down to a ten. */
const targetFor = (length: number, over: number): number => Math.floor((length - over - Math.max(20, Math.ceil(over / 6))) / 10) * 10;

describe('a point too long for the reading prompt is told what to shorten', () => {
  test('the longest of the texts the part carries is named, with its length and a target, in the form of the length refusals', () => {
    // A third notice of 300 over a question of 200 and two notices of 200: the third is the longest and the part is over by a few characters.
    const point = pointOf(200, 200, 200, 300);
    const found = findingsOf(point);
    // The reading is built twice, with every notice found and with none; each refusal is a problem, and the worse one sets the target.
    expect(found.length).toBeGreaterThan(0);
    const over = overOf(found);
    expect(over).toBeGreaterThan(0);
    // The problem keeps its first words, so the runner's records still read.
    expect(found.map((f) => f.problem)).toContain(`points.1: the reading prompt does not fit: The point part is ${cap + over} characters; its cap is ${cap}.`);
    for (const f of found) expect(f.problem).toMatch(/^points\.1: the reading prompt does not fit: The point part is \d+ characters; its cap is 1500\.$/);
    expect(feedback(found)).toBe(`${FEEDBACK_HEAD}\n${LINE("the third notice's text", 300, targetFor(300, over))}`);
  });

  test('a text cut to the target makes the part fit; the named one is the longest of those that count', () => {
    for (const [name, point, field, at] of [
      ['a third notice', pointOf(200, 200, 200, 300), "the third notice's text", 'third'],
      ['a key notice', pointOf(200, 300, 200, 200), "the first notice's text", 'key'],
      ['a second notice', pointOf(200, 200, 300, 200), "the second notice's text", 'second'],
      ['the question', pointOf(300, 200, 200, 200), 'the question', 'question'],
    ] as const) {
      const found = findingsOf(point);
      expect(found.length, name).toBeGreaterThan(0);
      const told = feedback(found)!;
      expect(told.split('\n'), name).toHaveLength(2);
      expect(told, name).toContain(`- ${field}: this was 300 characters; write it in at most `);
      const target = Number(/in at most (\d+) characters/.exec(told)![1]);
      expect(target, name).toBe(targetFor(300, overOf(found)));
      // Cut to the target, the part fits: nothing else is refused for the length.
      const cut: WrittenPoint = at === 'question' ? { ...point, question: `${'q'.repeat(target - 1)}?` } : { ...point, [at]: { ...point[at], text: 'x'.repeat(target) } };
      expect(findingsOf(cut), name).toEqual([]);
      // And the named text shrinks the part one for one: a text cut by the target's length less ten is not enough alone only if the target were wrong.
      expect(overOf(found) - (300 - target), name).toBeLessThan(0);
    }
  });

  test('three notice texts each within their limit of 300 that together overflow the part by 17 are refused with a line the model is shown', () => {
    let point: WrittenPoint | null = null;
    for (let n = 1; n <= 300 && point === null; n++) {
      const f = findingsOf(pointOf(120, 250, 250, n));
      if (f.length > 0 && overOf(f) === 17) point = pointOf(120, 250, 250, n);
    }
    expect(point, 'a third notice length gives an overflow of exactly 17').not.toBeNull();
    const found = findingsOf(point!);
    // Every refusal of it carries what the model is told: nothing is left with `says` null.
    expect(found.every((f) => f.says !== null)).toBe(true);
    const told = feedback(found)!;
    expect(told).toContain(FEEDBACK_HEAD);
    const m = /^- the (first|second) notice's text: this was 250 characters; write it in at most (\d+) characters/m.exec(told);
    expect(m, told).not.toBeNull();
    const target = Number(m![2]);
    expect(target).toBe(targetFor(250, 17));
    const key = m![1] === 'first';
    const cut: WrittenPoint = key ? { ...point!, key: { ...point!.key, text: 'x'.repeat(target) } } : { ...point!, second: { ...point!.second, text: 'x'.repeat(target) } };
    expect(findingsOf(cut)).toEqual([]);
  });

  test('a reveal and the labels do not count towards the part, so they are never named', () => {
    // The reveal is the longest text of the point, and the part is over by the notices alone.
    const point = { ...pointOf(200, 200, 200, 300), reveal: 'r'.repeat(300) };
    const told = feedback(findingsOf(point))!;
    expect(told).toContain("the third notice's text");
    expect(told).not.toContain('reveal');
    expect(told).not.toContain('label');
    // Neither the reveal nor a label moves the part: the same notices with a short reveal give the same overflow.
    expect(overOf(findingsOf(point))).toBe(overOf(findingsOf({ ...point, reveal: 'Short.' })));
  });

  test('where no text can be cut to a target that fits, the model is told nothing of it, as before', () => {
    const point = pointOf(200, 200, 200, 300);
    const huge = { ...point, third: { ...point.third!, text: 'word '.repeat(400) } };
    const found = findingsOf(huge);
    expect(found.length).toBeGreaterThan(0);
    expect(feedback(found)).toBeNull();
    expect(found.every((f) => f.says === null)).toBe(true);
  });

  test('the device\'s own question is never named: the model cannot change it', () => {
    // The device's question (139 characters) is longer than every notice here; the longest text the model can change is named instead.
    const point = { question: CONTRAST_QUESTION, notices: [100, 110, 90].map((n) => ({ label: 'Saw a thing', text: 'n'.repeat(n) })) } as unknown as Point;
    expect(shortenReading(point, 'points.0', 30)).toEqual({
      field: 'points.0.notices.1.text',
      says: `this was 110 characters; write it in at most ${targetFor(110, 30)} characters (about ${wordsOf(targetFor(110, 30))} words), so that the whole point fits the mentor's prompt.`,
    });
    // A model's question of that length is the longest and is named.
    expect(shortenReading({ ...point, question: 'q'.repeat(139) }, 'points.0', 30)?.field).toBe('points.0.question');
    // Where the cut needed leaves under 40 characters, nothing is named.
    expect(shortenReading(point, 'points.0', 60)).toBeNull();
  });

  const NO_ROOM = /the point part has no room for the entry for doing none of it/;
  const trade = wide(asTrade);
  const tradeFindings = (point: WrittenPoint) => pointFindings({ point, target: 1, situation, plan: lessPlan(orchard), content: trade, kept: [] }).filter((f) => DOES_NOT_FIT.test(f.problem));

  const lineOf = (told: string | null) => /^- the (question|first notice's text|second notice's text|third notice's text): this was (\d+) characters; write it in at most (\d+) characters/m.exec(told ?? '');

  test('the entry refusal alone shows the model one line, and a text cut to its target gives the entry its room', () => {
    // The shortest third notice at which the entry has no room while the reading itself still builds.
    let n = 1;
    let found: ReturnType<typeof findingsOf> = [];
    for (; n <= 300; n++) {
      found = tradeFindings(pointOf(200, 200, 200, n));
      if (found.length > 0 && found.every((f) => NO_ROOM.test(f.problem))) break;
    }
    expect(found.length, 'a point is found whose part has no room for the entry').toBeGreaterThan(0);
    expect(found.every((f) => NO_ROOM.test(f.problem)), `only the entry refusal fires at ${n}: ${found.map((f) => f.problem).join(' | ')}`).toBe(true);
    // The problem is recorded as it was.
    for (const f of found) expect(f.problem).toBe('points.1: the reading prompt does not fit: the point part has no room for the entry for doing none of it');
    const told = feedback(found)!;
    expect(told.split('\n')).toHaveLength(2);
    const m = lineOf(told)!;
    expect(m, told).not.toBeNull();
    const target = Number(m[3]);
    const point = pointOf(200, 200, 200, n);
    const cut: WrittenPoint = m[1] === 'question' ? { ...point, question: `${'q'.repeat(target - 1)}?` } : { ...point, key: { ...point.key, text: 'x'.repeat(target) } };
    expect(m[1] === 'question' || m[1].startsWith('first'), told).toBe(true);
    expect(tradeFindings(cut)).toEqual([]);
  });

  test('where both refusals fire the model is shown exactly one line, the stricter target, and meeting it clears both', () => {
    for (const third of [280, 300]) {
      const found = tradeFindings(pointOf(200, 200, 200, third));
      const reading = found.filter((f) => !NO_ROOM.test(f.problem));
      expect(reading.length, `${third}: the reading does not fit`).toBeGreaterThan(0);
      expect(found.filter((f) => NO_ROOM.test(f.problem)).length, `${third}: the entry has no room`).toBeGreaterThan(0);
      // Both problems are recorded as they were.
      expect(found.map((f) => f.problem)).toContain('points.1: the reading prompt does not fit: the point part has no room for the entry for doing none of it');
      const told = feedback(found)!;
      const lines = told.split('\n');
      console.info(`both refusals, third notice of ${third}: ${lines[1]}`);
      expect(lines, String(third)).toHaveLength(2);
      const m = lineOf(told)!;
      expect(m, told).not.toBeNull();
      // The same text for every finding, and a target stricter than the reading's own.
      expect(new Set(found.map((f) => `${f.field}|${f.says}`)).size, String(third)).toBe(1);
      const target = Number(m[3]);
      expect(target, String(third)).toBeLessThan(targetFor(third, overOf(reading)));
      const point = pointOf(200, 200, 200, third);
      const cut: WrittenPoint = m[1] === 'question' ? { ...point, question: `${'q'.repeat(target - 1)}?` } : m[1].startsWith('first') ? { ...point, key: { ...point.key, text: 'x'.repeat(target) } } : m[1].startsWith('second') ? { ...point, second: { ...point.second, text: 'x'.repeat(target) } } : { ...point, third: { ...point.third!, text: 'x'.repeat(target) } };
      expect(tradeFindings(cut), String(third)).toEqual([]);
    }
  });

  test('a point in full has no entry to make room for: nothing is refused and nothing is named', () => {
    const point = pointOf(200, 200, 200, 200);
    expect(findingsOf(point, wide(content), base)).toEqual([]);
  });
});
