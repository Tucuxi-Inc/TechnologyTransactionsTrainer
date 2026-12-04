import { readFileSync } from 'node:fs';
import { testContent } from '@/test-content';
import type { Scenario } from '@/content/schema';
import { LEVEL_FOR, TERMS_VERSION, sampleAnswers, sampleChoose, sampleHelp, sampleStart, type SampleState } from './sample';

const s: Scenario = testContent().sampleScenario();
const sc = s.sample!;
const texts = (st: SampleState) => st.lines.map((l) => l.text);
const ans = (kind: string) => sc.answers.find((a) => a.kind === kind)!;

test('starts on the scripted point question', () => {
  const st = sampleStart(s);
  expect(st.step).toBe('question');
  expect(texts(st)).toEqual([s.points[sc.point].question]);
});

test('hit closes with the mentor’s line; partial nudges; unsure goes to the smaller question; then the reveal', () => {
  const hit = sampleChoose(sampleStart(s), s, ans('hit').label);
  expect(hit.step).toBe('closed');
  expect(texts(hit)).toContain(ans('hit').mentor);
  expect(texts(hit).at(-1)).toBe(sc.closing);
  expect(texts(hit)).not.toContain(sc.reveal);

  const partial = sampleChoose(sampleStart(s), s, ans('partial').label);
  expect(partial.step).toBe('nudged');
  expect(texts(partial).at(-1)).toBe(ans('partial').mentor);

  const unsure = sampleChoose(sampleStart(s), s, ans('unsure').label);
  expect(unsure.step).toBe('smaller');
  expect(texts(unsure).at(-1)).toBe(sc.smaller.question);

  const smallerHit = sampleChoose(unsure, s, sc.smaller.answers.find((a) => a.kind === 'hit')!.label);
  expect(smallerHit.step).toBe('closed');
  expect(texts(smallerHit).slice(-2)).toEqual([sc.reveal, sc.closing]);
  const smallerUnsure = sampleChoose(unsure, s, sc.smaller.answers.find((a) => a.kind === 'unsure')!.label);
  expect(smallerUnsure.step).toBe('closed');
  expect(texts(smallerUnsure).slice(-2)).toEqual([sc.reveal, sc.closing]);
});

test('a second partial answer moves to the smaller question, never a third follow-up', () => {
  const nudged = sampleChoose(sampleStart(s), s, ans('partial').label);
  const again = sampleChoose(nudged, s, ans('partial').label);
  expect(again.step).toBe('smaller');
  expect(texts(again).at(-1)).toBe(sc.smaller.question);
});

test('the help buttons follow the same ladder', () => {
  const nudged = sampleHelp(sampleStart(s), s, 'nudge');
  expect(nudged.step).toBe('nudged');
  expect(texts(nudged).at(-1)).toBe(sc.nudge);
  const smaller = sampleHelp(nudged, s, 'nudge');
  expect(smaller.step).toBe('smaller');
  expect(texts(sampleHelp(sampleStart(s), s, 'smaller')).at(-1)).toBe(sc.smaller.question);
  expect(sampleHelp(smaller, s, 'smaller').step).toBe('closed');
});

test('"Show me" from any step reaches the reveal and closes', () => {
  const steps = [
    sampleStart(s),
    sampleHelp(sampleStart(s), s, 'nudge'),
    sampleHelp(sampleStart(s), s, 'smaller'),
  ];
  expect(steps.map((x) => x.step)).toEqual(['question', 'nudged', 'smaller']);
  for (const st of steps) {
    const shown = sampleHelp(st, s, 'show');
    expect(shown.step).toBe('closed');
    expect(texts(shown).slice(-2)).toEqual([sc.reveal, sc.closing]);
  }
});

test('a closed script ignores further input', () => {
  const closed = sampleHelp(sampleStart(s), s, 'show');
  expect(sampleHelp(closed, s, 'nudge')).toBe(closed);
  expect(sampleChoose(closed, s, ans('hit').label)).toBe(closed);
});

test('the mentor’s lines come only from the script and the point', () => {
  const allowed = new Set([
    s.points[sc.point].question, sc.nudge, sc.smaller.question, sc.reveal, sc.closing,
    ...sc.answers.flatMap((a) => [a.label, a.mentor]),
    ...sc.smaller.answers.flatMap((a) => [a.label, a.mentor]),
  ]);
  const st = sampleChoose(sampleHelp(sampleStart(s), s, 'smaller'), s, sc.smaller.answers[1].label);
  for (const t of texts(st)) expect(allowed.has(t)).toBe(true);
});

test('starting points map to levels', () => {
  expect(LEVEL_FOR).toEqual({ student: 'guided', new_lawyer: 'guided', not_lawyer: 'guided', practising: 'supported' });
  expect(TERMS_VERSION).toBe('2026-12-03');
});

test('a learner line chosen as an answer carries the answer flag; "I\'m not sure" does not', () => {
  const unsure = sc.answers.find((a) => a.kind === 'unsure')!;
  const a = sampleChoose(sampleStart(s), s, ans('partial').label);
  const b = sampleChoose(a, s, unsure.label);
  const learnerLines = b.lines.filter((l) => l.role === 'learner');
  expect(learnerLines).toEqual([
    { role: 'learner', text: ans('partial').label, answer: true },
    { role: 'learner', text: unsure.label },
  ]);
  expect(b.answers).toEqual([ans('partial').label]);
});

test('the sample imports nothing from provider/', () => {
  expect(readFileSync('src/engine/sample.ts', 'utf8')).not.toMatch(/provider\//);
});

test('from the nudged step, a hit closes and an unsure answer goes to the smaller question', () => {
  const nudged = sampleHelp(sampleStart(s), s, 'nudge');
  const hit = sampleChoose(nudged, s, ans('hit').label);
  expect(hit.step).toBe('closed');
  expect(texts(hit).slice(-2)).toEqual([ans('hit').mentor, sc.closing]);
  const unsure = sampleChoose(nudged, s, ans('unsure').label);
  expect(unsure.step).toBe('smaller');
  expect(texts(unsure).at(-1)).toBe(sc.smaller.question);
});

test('no control is a no-op, and every path closes within three presses', () => {
  const helps = ['nudge', 'smaller', 'show'] as const;
  const next = (st: SampleState): SampleState[] => [
    ...helps.map((h) => sampleHelp(st, s, h)),
    ...sampleAnswers(st, s).map((a) => sampleChoose(st, s, a.label)),
  ];
  const walk = (st: SampleState, depth: number): void => {
    if (st.step === 'closed') return;
    expect(depth).toBeLessThan(3);
    const out = next(st);
    expect(out.length).toBeGreaterThanOrEqual(5);
    for (const n of out) {
      expect(n.step === st.step && n.lines.length === st.lines.length).toBe(false);
      expect(n.lines.length).toBeGreaterThan(st.lines.length);
      walk(n, depth + 1);
    }
  };
  walk(sampleStart(s), 0);
  // the help ladder named in the ruling: at the smaller step both nudge and smaller reveal
  const smaller = sampleHelp(sampleStart(s), s, 'smaller');
  expect(sampleHelp(smaller, s, 'nudge').step).toBe('closed');
  expect(sampleHelp(smaller, s, 'smaller').step).toBe('closed');
});

test('a scripted hit ticks the specifics its script names, quoting the button\'s own words', () => {
  const st = sampleStart(s);
  expect(st).toMatchObject({ followUps: 0, outcome: null, answers: [], found: [null, null, null], placement: null });

  // "I'm not sure" is no answer: nothing is quoted from it.
  const unsure = sampleChoose(st, s, ans('unsure').label);
  expect(unsure.answers).toEqual([]);
  expect(unsure.found).toEqual([null, null, null]);

  // A partial answer is an answer, and ticks what its script shows (here, nothing).
  const partial = sampleChoose(st, s, ans('partial').label);
  expect(partial.answers).toEqual([ans('partial').label]);
  expect(partial.found).toEqual([null, null, null]);

  // The hit after it: each notice the script names is ticked with the whole label as the quote, from answer 1.
  const hit = sampleChoose(partial, s, ans('hit').label);
  const label = ans('hit').label;
  expect(hit.answers).toEqual([ans('partial').label, label]);
  expect(hit.found).toEqual(
    [0, 1, 2].map((i) => (ans('hit').shows.includes(i) ? { answer: 1, start: 0, end: label.length, text: label } : null)),
  );

  // On the smaller step: only the notices the smaller hit names, and a tick already found is never re-quoted.
  const small = sc.smaller.answers.find((a) => a.kind === 'hit')!;
  const smaller = sampleChoose(sampleHelp(sampleStart(s), s, 'smaller'), s, small.label);
  expect(smaller.found).toEqual(
    [0, 1, 2].map((i) => (small.shows.includes(i) ? { answer: 0, start: 0, end: small.label.length, text: small.label } : null)),
  );
  const first = { answer: 0, start: 0, end: 5, text: 'first' };
  const already: SampleState = { ...sampleHelp(sampleStart(s), s, 'smaller'), answers: ['first'], found: [null, first, null] };
  const again = sampleChoose(already, s, small.label);
  expect(again.found[1]).toBe(first);
  expect(again.found[2]).toEqual({ answer: 1, start: 0, end: small.label.length, text: small.label });
});

test('after a reveal the sample places nothing', () => {
  const paths = [
    sampleHelp(sampleStart(s), s, 'show'),
    sampleHelp(sampleHelp(sampleStart(s), s, 'nudge'), s, 'show'),
    sampleChoose(sampleHelp(sampleStart(s), s, 'smaller'), s, sc.smaller.answers.find((a) => a.kind === 'hit')!.label),
    sampleChoose(sampleHelp(sampleStart(s), s, 'smaller'), s, sc.smaller.answers.find((a) => a.kind === 'unsure')!.label),
  ];
  for (const st of paths) {
    expect(st.step).toBe('closed');
    expect(st.outcome).toBe('shown');
    expect(st.placement).toBeNull();
  }
});
