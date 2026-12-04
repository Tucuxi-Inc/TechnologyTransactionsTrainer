import { testContent } from '@/test-content';
import { startSession, type PointState } from '@/engine/session';
import type { QuoteSpan } from '@/engine/quote';
import { alsoTouched, capReason, CARRIED_ROW, habitCardName, panelRows, pointView, sampleReadInput, sessionReadInput, QUOTE_SHOWN_CHARS, type ReadInput } from './view';
import { CAP_AFTER_BOTH, CAP_AFTER_HELP, CAP_AFTER_PRESS } from '@/ui/copy-batch-2';
import { AFTER_QUESTION_REASON, WHOLE_ONLY_REASON } from '@/engine/ladder';
import { sampleChoose, sampleHelp, sampleStart } from '@/engine/sample';
import { ENDING_TEXT, endingText, fixedReason, lessFixedReason, LESS_COMPETENT_REASON, LESS_NOVICE_REASON, OPEN_TO_PRACTICE } from '@/engine/ladder';
import { LESS_EXPERT_REASONS } from '@/engine/less-point';
import { lessScenario } from '@/engine/fixtures/less-scenario';
import type { Scenario } from '@/content/schema';
import { ownSessionPlaced } from '@/engine/fixtures/own-session-placed';
import { ownAt, ownContent, ownScenario, withOwn } from '@/engine/own/own-test-kit';

const LABELS = ['Named a condition for agreeing', 'Kept the cap a stated number', 'Gave Dana something she can take to Northwind today'];

/** The span of `part` inside `answers[answer]`, as the quote check would return it. */
function span(answers: string[], answer: number, part: string): QuoteSpan {
  const start = answers[answer].indexOf(part);
  if (start < 0) throw new Error(`"${part}" is not in answer ${answer}`);
  return { answer, start, end: start + part.length, text: part };
}

/** Credited, unless said otherwise, when the key notice is found: as a session's point is. */
function input(over: Partial<ReadInput>): ReadInput {
  const merged = { labels: LABELS, answers: [], found: [null, null, null], closed: false, shownToYou: false, placement: null, reason: null, acks: [], ...over };
  return { credited: merged.found[0] != null, unread: false, ...merged };
}

test('an open row carries no label', () => {
  const answers = ['Yes, we can lift the cap for data breaches if the contract says so.'];
  const v = pointView(input({ answers, found: [span(answers, 0, 'we can lift the cap for data breaches if'), null, null] }));
  const open = v.rows.filter((r) => r.kind === 'open');
  expect(open).toEqual([{ kind: 'open', remaining: 2 }]);
  expect(Object.keys(open[0])).not.toContain('label');
  // Nowhere in the open view is an unfound label.
  expect(JSON.stringify(v)).not.toContain(LABELS[1]);
  expect(JSON.stringify(v)).not.toContain(LABELS[2]);
  expect(v.count).toBe('1 of 3 found');

  // Closed, every label is there: the unfound ones say Not yet, or Shown to you after a reveal.
  const closed = pointView(input({ answers, found: [span(answers, 0, 'we can lift the cap for data breaches if'), null, null], closed: true }));
  expect(closed.rows.slice(1)).toEqual([
    { kind: 'missed', label: LABELS[1], note: 'Not yet' },
    { kind: 'missed', label: LABELS[2], note: 'Not yet' },
  ]);
  const shown = pointView(input({ answers, found: [null, null, null], closed: true, shownToYou: true }));
  expect(shown.rows.map((r) => (r.kind === 'missed' ? r.note : r.kind))).toEqual(['Shown to you', 'Shown to you', 'Shown to you']);
});

test('on a point where less is the call, the reason shown when the model’s is not shown is the device’s line for the rung', () => {
  const sc = lessScenario();
  const spec = sc.points[0];
  const answers = ['I would sign the order form as it stands, because this buyer is the only one this quarter.'];
  const key = span(answers, 0, 'sign the order form as it stands');
  const closed = (placement: 'novice' | 'competent' | 'expert', over: Partial<PointState> = {}): PointState => ({
    followUps: 1, help: ['nudge'], outcome: 'with_help', done: true, pending: false, factGiven: true,
    turns: [{ role: 'learner', text: answers[0] }],
    read: { found: [key, null, null], placement, reason: null, dropped: 0, whole: span(answers, 0, 'I would sign') },
    ...over,
  });
  const fresh = { followUps: 0 as const, help: [] as PointState['help'], outcome: 'unaided' as const };
  // Uncapped Novice after a further question: its own line, not the line that says Competent at most.
  expect(sessionReadInput(closed('novice'), spec)!.reason).toBe(LESS_NOVICE_REASON);
  // Expert, lowered by the further question: the cap's line (copy batch 2, B1).
  expect(sessionReadInput(closed('expert'), spec)!.reason).toBe(CAP_AFTER_HELP);
  // Uncapped Competent, after a further question or not: its own line.
  expect(sessionReadInput(closed('competent'), spec)!.reason).toBe(LESS_COMPETENT_REASON);
  expect(sessionReadInput(closed('competent', fresh), spec)!.reason).toBe(LESS_COMPETENT_REASON);
  // Uncapped Expert, found with no further question: the line of the point's own kind.
  expect(sessionReadInput(closed('expert', fresh), spec)!.reason).toBe(LESS_EXPERT_REASONS[spec.depth!.level]);
  // A capped rung keeps its "Competent at most" line, whatever the rung.
  for (const rung of ['novice', 'competent'] as const) {
    expect(sessionReadInput(closed(rung, { wholeOnly: true }), spec)!.reason).toBe(fixedReason(closed(rung, { wholeOnly: true })));
  }
  // Every combination of rung and cap, with the model's reason absent (cut, grading and none all store null): the device's line is
  // one of the rung's lines and never the other rung's; and a kept model reason wins, except where the cap set the rung, where the
  // cap's line stands (copy batch 2).
  for (const rung of ['novice', 'competent', 'expert'] as const) {
    for (const over of [fresh, {}, { wholeOnly: true as const }]) {
      const point = closed(rung, over);
      const shown = sessionReadInput(point, spec)!;
      expect(shown.reason, `${rung} ${JSON.stringify(over)}`).toBe(capReason(point, rung) ?? lessFixedReason(point, rung, spec.depth!.level));
      const withModel = { ...point, read: { ...point.read!, reason: 'Kept whole.' } };
      expect(sessionReadInput(withModel, spec)!.reason).toBe(capReason(point, rung) ?? 'Kept whole.');
    }
  }
  // The model's own reason, when kept, is shown instead.
  expect(sessionReadInput(closed('novice', { read: { found: [key, null, null], placement: 'novice', reason: 'Kept whole.', dropped: 0, whole: null } }), spec)!.reason).toBe('Kept whole.');
  // A point with no depth is as it was: the fixed line.
  const plain = testContent().scenario('friday-signature').points[2];
  expect(sessionReadInput(closed('novice'), plain)!.reason).toBe(fixedReason(closed('novice')));
});

test('ticks are numbered in the order found', () => {
  const answers = ['Gave her a date she can take today, and a condition: only if the account holds no personal data.', 'Keep it at three times the annual fees.'];
  // Notice 2 sits earlier in the first answer than notice 0; notice 1 is in the second answer.
  const found = [span(answers, 0, 'only if the account holds no personal data'), span(answers, 1, 'three times the annual fees'), span(answers, 0, 'a date she can take today')];
  const v = pointView(input({ answers, found }));
  const ticks = v.rows.filter((r) => r.kind === 'found');
  expect(ticks.map((r) => [r.n, r.label])).toEqual([
    [1, LABELS[2]],
    [2, LABELS[0]],
    [3, LABELS[1]],
  ]);
  expect(v.rows).toHaveLength(3);
  expect(v.count).toBe('3 of 3 found');
  expect(v.plural).toBe(true);
  expect(v.marks.map((m) => [m.answer, m.numbers])).toEqual([
    [0, [1]],
    [0, [2]],
    [1, [3]],
  ]);
});

test('overlapping spans become one mark with both numbers', () => {
  const answers = ['Yes if the contract confirms the account never holds personal data, only usage logs.'];
  const a = span(answers, 0, 'Yes if the contract confirms');
  const b = span(answers, 0, 'the contract confirms the account never holds personal data');
  const v = pointView(input({ answers, found: [a, null, b] }));
  expect(v.marks).toEqual([{ answer: 0, start: a.start, end: b.end, numbers: [1, 2] }]);
  // Spans that only touch stay two marks.
  const c = span(answers, 0, 'Yes if the');
  const d = span(answers, 0, ' contract confirms the');
  expect(pointView(input({ answers, found: [c, d, null] })).marks).toHaveLength(2);
});

test('a long quote is shown as its first 300 characters cut at a word, and stays a prefix of the span', () => {
  const long = Array.from({ length: 80 }, (_, i) => `word${i}`).join(' ');
  const answers = [long];
  const v = pointView(input({ answers, found: [span(answers, 0, long), null, null] }));
  const row = v.rows[0];
  if (row.kind !== 'found') throw new Error('expected a tick');
  expect(row.quote.endsWith('…')).toBe(true);
  const shown = row.quote.slice(0, -1);
  expect(shown.length).toBeLessThanOrEqual(QUOTE_SHOWN_CHARS);
  expect(long.startsWith(shown)).toBe(true);
  expect(long[shown.length]).toBe(' ');
  // The mark still covers the whole span.
  expect(v.marks[0]).toMatchObject({ start: 0, end: long.length });
});

describe('the reason where the cap, not the answer, set the rung (copy batch 2, B1 to B3)', () => {
  const closed = (over: Partial<PointState>): PointState => ({ followUps: 0, help: [], outcome: 'unaided', done: true, pending: false, turns: [], ...over });
  test.each<[string, Partial<PointState>, string]>([
    ['after a further question: B1', { followUps: 1, help: ['nudge'], outcome: 'with_help' }, CAP_AFTER_HELP],
    ['after the press alone: B2', { pressed: true }, CAP_AFTER_PRESS],
    ['after both: B3', { followUps: 1, help: ['nudge'], outcome: 'with_help', pressed: true }, CAP_AFTER_BOTH],
    ['the whole habit where less was the call: as it stood', { wholeOnly: true }, WHOLE_ONLY_REASON],
    ['the call after the neutral question: as it stood', { wholeAsked: true, pressed: true }, AFTER_QUESTION_REASON],
  ])('%s', (_name, over, line) => {
    expect(capReason(closed(over), 'expert')).toBe(line);
    // The two whole-habit closes belong to a "do less" point, whose read the earlier test reads.
    if (over.wholeOnly || over.wholeAsked) return;
    // Shown on the read whatever the model wrote.
    const spec = testContent().scenario('friday-signature').points[2];
    const point = closed({
      ...over,
      turns: [{ role: 'learner', text: 'Yes, if the cap is higher.' }],
      read: { found: [{ answer: 0, start: 0, end: 3, text: 'Yes' }, null, null], placement: 'expert', reason: 'It would move up by adding a condition.', dropped: 0 },
    });
    expect(sessionReadInput(point, spec)!.reason).toBe(line);
  });

  test('where the cap did not lower the rung, nothing: the model\'s reason or the device\'s stands', () => {
    expect(capReason(closed({ followUps: 1, help: ['nudge'], outcome: 'with_help' }), 'competent')).toBeNull();
    expect(capReason(closed({}), 'expert')).toBeNull();
    expect(capReason(closed({ pressed: true }), null)).toBeNull();
  });
});

describe('sessionReadInput', () => {
  const content = testContent();
  const spec = content.scenario('friday-signature').points[2];
  const base: PointState = { followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [{ role: 'mentor', kind: 'question', text: spec.question }] };
  const said = 'Yes, if the contract confirms the account never holds personal data.';
  const withAnswer: PointState = { ...base, turns: [...base.turns, { role: 'learner', text: said }] };
  const tick = { answer: 0, start: 5, end: 30, text: said.slice(5, 30) };

  test('a credit with no read, or with found[0] null, gives no read to show', () => {
    expect(sessionReadInput(withAnswer, spec)).toBeNull();
    const credited: PointState = { ...withAnswer, done: true, outcome: 'unaided' };
    expect(sessionReadInput(credited, spec)).toBeNull();
    const legacy: PointState = { ...credited, read: { found: [null, null, null], placement: 'expert', reason: null, dropped: 0 } };
    expect(sessionReadInput(legacy, spec)).toBeNull();
    const pressedLegacy: PointState = { ...withAnswer, pressed: true, read: { found: [null, null, null], placement: null, reason: null, dropped: 0 } };
    expect(sessionReadInput(pressedLegacy, spec)).toBeNull();
    // A miss with nothing found yet still has a read to show.
    const miss: PointState = { ...withAnswer, read: { found: [null, null, null], placement: null, reason: null, dropped: 0 } };
    expect(sessionReadInput(miss, spec)).not.toBeNull();
  });

  test('carries the labels, the typed answers, the acknowledgements, and a capped placement with its reason', () => {
    const point: PointState = {
      ...withAnswer,
      followUps: 1,
      help: ['nudge'],
      done: true,
      outcome: 'with_help',
      turns: [...withAnswer.turns, { role: 'learner', text: "I'm not sure" }, { role: 'mentor', kind: 'acknowledge', text: 'A condition Northwind can meet.' }],
      read: { found: [tick, null, null], placement: 'expert', reason: null, dropped: 0 },
    };
    const r = sessionReadInput(point, spec)!;
    expect(r.labels).toEqual(spec.notices.map((n) => n.label));
    expect(r.answers).toEqual([said]);
    expect(r.acks).toEqual(['A condition Northwind can meet.']);
    expect(r.closed).toBe(true);
    expect(r.shownToYou).toBe(false);
    expect(r.placement).toBe('competent');
    // Placed Expert, lowered by the help: the cap's line (copy batch 2, B1).
    expect(r.reason).toBe(CAP_AFTER_HELP);
    const shown = sessionReadInput({ ...point, outcome: 'shown', read: { ...point.read!, found: [null, null, null] } }, spec)!;
    expect(shown.shownToYou).toBe(true);
    expect(shown.placement).toBeNull();
  });

  test('a point closed without credit and with no read is shown with an empty read, built for display', () => {
    const labels = spec.notices.map((n) => n.label);
    const shown: PointState = { ...base, done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'] };
    expect(sessionReadInput(shown, spec)).toEqual({
      labels, answers: [], found: [null, null, null], closed: true, credited: false, unread: true, shownToYou: true, placement: null, reason: null, acks: [],
    });
    const view = pointView(sessionReadInput(shown, spec)!);
    expect(view.count).toBe('0 of 3 found');
    expect(view.rows).toEqual(labels.map((label) => ({ kind: 'missed', label, note: 'Shown to you' })));
    expect(view.credited).toBe(false);
    // Moved on without a reveal: Not yet, and the answer typed is kept for the standing line.
    const moved: PointState = { ...withAnswer, done: true, outcome: null };
    const m = pointView(sessionReadInput(moved, spec)!);
    expect(m.rows.map((r) => (r.kind === 'missed' ? r.note : r.kind))).toEqual(['Not yet', 'Not yet', 'Not yet']);
    expect(sessionReadInput(moved, spec)!.answers).toEqual([said]);
    // Still open with no read: nothing to show yet.
    expect(sessionReadInput(base, spec)).toBeNull();
  });
});

describe('panelRows', () => {
  const content = testContent();
  const s = content.scenario('friday-signature');
  const names = s.points.map((p) => content.habit(p.habit).name);
  const open: PointState = { followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [] };
  const said = 'Support takes the first call and finance pays.';
  const tick = { answer: 0, start: 0, end: 7, text: 'Support' };
  const answered: PointState = { ...open, turns: [{ role: 'learner', text: said }] };
  const rows = (points: PointState[], current: number) => panelRows({ ...startSession(s, 'guided', 1, 'x'), stage: 'analyse', points, current }, content);

  test('a point is named once it is done or read, and says how it ended', () => {
    // A placed point is capped: a further question keeps it at Competent at most.
    const pressed: PointState = { ...answered, done: true, outcome: 'unaided', pressed: true, read: { found: [tick, null, null], placement: 'expert', reason: null, dropped: 0 } };
    const shown: PointState = { ...open, done: true, outcome: 'shown', followUps: 2 };
    const movedOn: PointState = { ...open, done: true, outcome: null };
    expect(rows([pressed, shown, movedOn], 2)).toEqual([
      { title: names[0], status: 'Found, one further question · Competent', current: false },
      { title: names[1], status: 'Shown · Open to practice again', current: false },
      { title: names[2], status: 'Moved on, not assessed', current: true },
    ]);
  });

  test('an open point is unnamed until read; later points are still to come', () => {
    expect(rows([open, open, open], 0)).toEqual([
      { title: 'Point 1', status: 'In progress', current: true },
      { title: 'Point 2', status: 'Still to come', current: false },
      { title: 'Point 3', status: 'Still to come', current: false },
    ]);
    const read: PointState = { ...answered, read: { found: [null, tick, null], placement: null, reason: null, dropped: 0 } };
    expect(rows([read, open, open], 0)[0]).toEqual({ title: names[0], status: 'In progress, 1 of 3 found', current: true });
  });

  test('a habit whose card cannot be found is never shown by its raw id', () => {
    const st = { ...startSession(s, 'guided', 1, 'x'), stage: 'analyse' as const, touched: ['liability-caps-gone', 'why-now'] };
    // A touched id with no card adds nothing; one in the chain is not "also" touched.
    expect(alsoTouched(st, content)).toEqual([]);
    const other = content.habit('who-else-is-affected');
    const elsewhere = { ...content, scenario: () => ({ ...s, points: s.points.slice(1) }) };
    expect(alsoTouched({ ...st, touched: ['no-such-habit', other.id] }, elsewhere)).toEqual([other.name]);
    // A point whose habit has no card is titled by its number.
    const missing = { ...content, scenario: () => ({ ...s, points: s.points.map((p, i) => (i === 0 ? { ...p, habit: 'no-such-habit' } : p)) }) };
    const done: PointState = { ...open, done: true, outcome: 'shown', followUps: 2 };
    expect(panelRows({ ...startSession(s, 'guided', 1, 'x'), stage: 'analyse', points: [done, open, open], current: 1 }, missing)[0].title).toBe('Point 1');
    expect(habitCardName(content, 'no-such-habit')).toBeNull();
  });

  test("the panel's line ends at how the point went", () => {
    // An own session, as one was stored before the lead's ruling: two points placed, with a sentence each, and one shown.
    const st = ownSessionPlaced('reflect', ownScenario(), ownAt('reflect'));
    const own = withOwn();
    expect(st.points.map((p) => p.read?.placement ?? null)).toEqual(['expert', null, 'competent']);
    const panel = panelRows({ ...st, stage: 'analyse', current: 2 }, own);
    // How each point went, and nothing after it but the line a shown point has always had.
    expect(panel.map((r) => r.status)).toEqual([ENDING_TEXT.unaided, `${ENDING_TEXT.shown} · ${OPEN_TO_PRACTICE}`, ENDING_TEXT.with_help]);
    for (const [i, r] of panel.entries()) expect(r.status, `point ${i + 1}`).toBe(i === 1 ? `${endingText(st.points[i])} · ${OPEN_TO_PRACTICE}` : endingText(st.points[i]));
    // The same points on a written scenario keep their rung: the source decides, not what was stored.
    const written: Scenario = { ...ownScenario(), source: 'generated', own: undefined };
    const asWritten = panelRows({ ...st, stage: 'analyse', current: 2 }, ownContent.withScenarios([written]));
    expect(asWritten.map((r) => r.status)).toEqual([`${ENDING_TEXT.unaided} · Expert`, `${ENDING_TEXT.shown} · ${OPEN_TO_PRACTICE}`, `${ENDING_TEXT.with_help} · Competent`]);
  });
});

describe('the sample', () => {
  const content = testContent();
  const s = content.sampleScenario();
  const sc = s.sample!;
  const hit = sc.answers.find((a) => a.kind === 'hit')!;

  test("the sample's placement is the script's, capped by how the sample went", () => {
    // Unaided: the script's placement and its own why.
    const unaided = sampleChoose(sampleStart(s), s, hit.label);
    expect(unaided).toMatchObject({ outcome: 'unaided', followUps: 0 });
    expect(unaided.placement).toBe(hit.placement);
    const a = sampleReadInput(unaided, s);
    expect(a).toMatchObject({ placement: hit.placement, reason: hit.why, closed: true, shownToYou: false, acks: [hit.mentor] });

    // After a nudge: with help, so the script's Expert is capped to Competent, and the reason is the cap's own.
    expect(hit.placement).toBe('expert');
    const nudged = sampleChoose(sampleHelp(sampleStart(s), s, 'nudge'), s, hit.label);
    expect(nudged).toMatchObject({ outcome: 'with_help', followUps: 1 });
    expect(nudged.placement).toBe('competent');
    const b = sampleReadInput(nudged, s);
    expect(b.placement).toBe('competent');
    // The cap set the rung, so the sample says what a session says there (copy batch 2, B1).
    expect(b.reason).toBe(CAP_AFTER_HELP);
    expect(b.reason).not.toBe(hit.why);

    // A reveal: shown, nothing placed, no reason, nothing got right.
    const shown = sampleReadInput(sampleHelp(sampleStart(s), s, 'show'), s);
    expect(shown).toMatchObject({ placement: null, reason: null, shownToYou: true, acks: [] });
    expect(shown.labels).toEqual(s.points[sc.point].notices.map((n) => n.label));
  });
});

describe('a tick carried forward from an earlier point', () => {
  const EARLIER = 'We should keep the cap a stated number whatever she offers.';
  const carried: QuoteSpan = { answer: 0, start: 10, end: 38, text: EARLIER.slice(10, 38), from: 1 };

  test('a carried row says where it was raised and marks nothing in this answer', () => {
    const answers = ['Yes, if the contract confirms no personal data, and Dana can take that today.'];
    const key = span(answers, 0, 'if the contract confirms no personal data');
    const third = span(answers, 0, 'Dana can take that today');
    const v = pointView(input({ answers, found: [key, carried, third] }));
    // The carried row has the learner's earlier words and the line, and no number; the count includes it.
    expect(v.rows).toEqual([
      { kind: 'found', n: 1, label: LABELS[0], quote: key.text },
      { kind: 'found', n: 2, label: LABELS[2], quote: third.text },
      { kind: 'found', label: LABELS[1], quote: carried.text, carried: { point: 1 } },
    ]);
    expect(v.count).toBe('3 of 3 found');
    // Marks are for words in this answer: none for the carried span.
    expect(v.marks).toEqual([
      { answer: 0, start: key.start, end: key.end, numbers: [1] },
      { answer: 0, start: third.start, end: third.end, numbers: [2] },
    ]);
    expect(CARRIED_ROW(0)).toBe('Carried forward: you raised this at the first point.');
    expect(CARRIED_ROW(1)).toBe('Carried forward: you raised this at the second point.');
    expect([2, 3, 4, 5].map(CARRIED_ROW)).toEqual(['third', 'fourth', 'fifth', 'sixth'].map((o) => `Carried forward: you raised this at the ${o} point.`));
  });

  test('a carried tick is never shown as "Not yet"', () => {
    const answers = ['Yes, if the contract confirms no personal data.'];
    const key = span(answers, 0, 'if the contract confirms no personal data');
    for (const over of [{ closed: true }, { closed: true, shownToYou: true }, { closed: false }]) {
      const v = pointView(input({ answers, found: [key, carried, null], ...over }));
      const row = v.rows.find((r) => r.kind !== 'open' && r.label === LABELS[1]);
      expect(row).toEqual({ kind: 'found', label: LABELS[1], quote: carried.text, carried: { point: 1 } });
      expect(v.count).toBe('2 of 3 found');
    }
    // A carried key on a point that was then shown: found, from the earlier point, never "Shown to you".
    const shown = pointView(input({ answers, found: [{ ...carried, from: 0 }, null, null], closed: true, shownToYou: true, credited: false }));
    expect(shown.rows[0]).toEqual({ kind: 'found', label: LABELS[0], quote: carried.text, carried: { point: 0 } });
    expect(shown.rows.slice(1).map((r) => (r.kind === 'missed' ? r.note : r.kind))).toEqual(['Shown to you', 'Shown to you']);
    expect(shown.marks).toEqual([]);
  });

  test('a read stored before this shows as before', () => {
    // A span with no `from`, as every span stored before carrying existed: a numbered, marked row with no carried field.
    const answers = ['Yes, if the contract confirms no personal data.'];
    const key = span(answers, 0, 'if the contract confirms no personal data');
    const v = pointView(input({ answers, found: [key, null, null], closed: true }));
    expect(v.rows[0]).toEqual({ kind: 'found', n: 1, label: LABELS[0], quote: key.text });
    expect(Object.keys(v.rows[0])).not.toContain('carried');
    expect(v.marks).toEqual([{ answer: 0, start: key.start, end: key.end, numbers: [1] }]);
    const content = testContent();
    const spec = content.scenario('friday-signature').points[2];
    const stored = JSON.parse(JSON.stringify({
      followUps: 0, help: [], outcome: 'unaided', done: true, pending: false,
      turns: [{ role: 'mentor', kind: 'question', text: spec.question }, { role: 'learner', text: answers[0] }],
      read: { found: [key, null, null], placement: 'expert', reason: null, dropped: 0 },
    })) as PointState;
    const sv = pointView(sessionReadInput(stored, spec)!);
    expect(sv.rows[0]).toEqual({ kind: 'found', n: 1, label: spec.notices[0].label, quote: key.text });
    expect(sv.count).toBe('1 of 3 found');
  });
});
