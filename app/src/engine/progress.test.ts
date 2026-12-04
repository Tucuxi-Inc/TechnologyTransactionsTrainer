import { describe, expect, test, vi } from 'vitest';
import { testContent } from '@/test-content';
import { ScenarioSchema, type PointDepth } from '@/content/schema';
import { applySession, mapMoves, practised, type HabitRecord } from '@/engine/progress';
import type { QuoteSpan } from '@/engine/quote';
import { openStore } from '@/store/db';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { startSession, type Help, type Outcome, type PointState, type SessionState, type Turn } from '@/engine/session';

const content = testContent();
const s = content.scenario('friday-signature');
const sample = content.sampleScenario();
const H = s.points.map((p) => p.habit);

const point = (outcome: Outcome | null, help: Help[] = [], turns: Turn[] = []): PointState => ({
  followUps: help.length as 0 | 1 | 2,
  help,
  outcome,
  done: outcome !== null,
  pending: false,
  turns,
});
const said = (text: string): Turn => ({ role: 'learner', text });

function session(points: (PointState | null)[], over: Partial<SessionState> = {}, scenario = s): SessionState {
  const st = startSession(scenario, 'guided', 1, over.id ?? 'sess');
  return { ...st, points: st.points.map((p, i) => points[i] ?? p), updatedAt: 50, ...over };
}
const rec = (records: HabitRecord[], habit: string) => records.find((r) => r.habit === habit);

describe('applySession', () => {
  test.each<[string, PointState, string]>([
    ['unaided', point('unaided'), 'practised'],
    ['nudge only', point('with_help', ['nudge']), 'practised'],
    ['nudge and smaller', point('with_help', ['nudge', 'smaller']), 'met'],
    ['smaller only', point('with_help', ['smaller']), 'met'],
    ['shown', point('shown', ['nudge', 'smaller']), 'met'],
  ])('%s', (_n, p, expected) => {
    expect(rec(applySession([], session([p]), s), H[0])!.state).toBe(expected);
  });

  test('unaided → practised; nudge only → practised; nudge and smaller → met; shown → met (all together)', () => {
    const out = applySession([], session([point('unaided'), point('with_help', ['nudge', 'smaller']), point('shown')]), s);
    expect(out.map((r) => [r.habit, r.state])).toEqual([
      [H[0], 'practised'],
      [H[1], 'met'],
      [H[2], 'met'],
    ]);
  });

  test('the same habit practised in a second scenario is repeated; twice in one scenario is not', () => {
    const first = applySession([], session([point('unaided')], { id: 'a' }), s);
    expect(rec(first, H[0])!.state).toBe('practised');
    const again = applySession(first, session([point('unaided')], { id: 'b' }), s);
    expect(rec(again, H[0])!.state).toBe('practised');

    const other = { ...s, id: 'another-scenario' };
    const second = applySession(first, session([point('with_help', ['nudge'])], { id: 'c', scenarioId: other.id }), other);
    expect(rec(second, H[0])!.state).toBe('repeated');
    expect(rec(second, H[0])!.evidence).toHaveLength(2);
  });

  test('a habit practiced unaided on the seed and again on a written scenario is repeated; twice on one written scenario is not', () => {
    const written = writtenScenario('g-written');
    expect(written.id).not.toBe(s.id);
    expect(written.points[0].habit).toBe(H[0]);
    const done = (id: string, scenario: typeof s) => ({ ...session([point('unaided')], { id, scenarioId: scenario.id }, scenario), stage: 'done' as const });

    const onSeed = applySession([], done('seed-1', s), s);
    expect(rec(onSeed, H[0])!.state).toBe('practised');
    const across = applySession(onSeed, done('written-1', written), written);
    expect(rec(across, H[0])!.state).toBe('repeated');
    expect(rec(across, H[0])!.evidence.map((e) => e.scenarioId)).toEqual([s.id, written.id]);

    const once = applySession([], done('written-1', written), written);
    const twice = applySession(once, done('written-2', written), written);
    expect(rec(twice, H[0])!.state).toBe('practised');
    expect(rec(twice, H[0])!.evidence).toHaveLength(2);
  });

  test('two points on the same habit in one session do not make it repeated', () => {
    const twice = { ...s, points: [s.points[0], { ...s.points[1], habit: H[0] }, s.points[2]] };
    const out = applySession([], session([point('unaided'), point('unaided')]), twice);
    expect(rec(out, H[0])!.state).toBe('practised');
    expect(rec(out, H[0])!.evidence).toHaveLength(1);
  });

  test('a touched habit outside the chain is met and no more', () => {
    const out = applySession([], session([], { touched: ['some-other-habit'] }), s);
    expect(rec(out, 'some-other-habit')).toEqual({
      habit: 'some-other-habit',
      state: 'met',
      evidence: [{ sessionId: 'sess', scenarioId: s.id, at: 50, outcome: null, help: [], quote: '' }],
    });
  });

  test('the sample scenario earns nothing', () => {
    const st = session([point('unaided'), point('unaided'), point('unaided')], { touched: ['x'] }, sample);
    expect(applySession([], st, sample)).toEqual([]);
    const existing: HabitRecord[] = [{ habit: 'h', state: 'met', evidence: [] }];
    expect(applySession(existing, st, sample)).toEqual(existing);
  });

  test('a point with no outcome (could not assess) adds evidence but does not practise', () => {
    const left = point(null, [], [{ role: 'mentor', text: 'q' }, said('my try')]);
    const out = applySession([], session([left]), s);
    expect(rec(out, H[0])).toEqual({
      habit: H[0],
      state: 'met',
      evidence: [{ sessionId: 'sess', scenarioId: s.id, at: 50, outcome: null, help: [], quote: 'my try' }],
    });
  });

  test('a point opened with only the mentor question is met, with an empty quote', () => {
    const opened = point(null, [], [{ role: 'mentor', text: 'q' }]);
    const out = applySession([], session([opened]), s);
    expect(rec(out, H[0])).toEqual({
      habit: H[0],
      state: 'met',
      evidence: [{ sessionId: 'sess', scenarioId: s.id, at: 50, outcome: null, help: [], quote: '' }],
    });
  });

  test('a point whose only learner turn is "I\'m not sure" is met, with an empty quote', () => {
    const unsureOnly = point(null, [], [{ role: 'mentor', text: 'q' }, { role: 'learner', text: "I'm not sure" }]);
    const r = rec(applySession([], session([unsureOnly]), s), H[0])!;
    expect(r.state).toBe('met');
    expect(r.evidence[0]).toMatchObject({ outcome: null, quote: '' });
  });

  test('a point closed by "Move on" (done, no outcome) is met with its evidence', () => {
    const skipped: PointState = { ...point(null, [], [{ role: 'mentor', text: 'q' }, said('my try')]), done: true };
    const out = applySession([], session([skipped]), s);
    expect(rec(out, H[0])).toEqual({
      habit: H[0],
      state: 'met',
      evidence: [{ sessionId: 'sess', scenarioId: s.id, at: 50, outcome: null, help: [], quote: 'my try' }],
    });
  });

  test('a done point with no outcome and no turns contributes nothing', () => {
    const empty: PointState = { ...point(null, [], []), done: true };
    expect(applySession([], session([empty]), s)).toEqual([]);
  });

  test('a point that was never opened (no turns) contributes nothing', () => {
    expect(applySession([], session([point(null, [], [])]), s)).toEqual([]);
  });

  test('on a pressed point the quote is the answer that earned the credit, not the reply to the press', () => {
    const turns: Turn[] = [
      { role: 'mentor', kind: 'question', text: 'q' },
      said('a first try'),
      { role: 'mentor', kind: 'nudge', text: 'n' },
      said('Yes, if the contract confirms no personal data.'),
      { role: 'mentor', kind: 'acknowledge', text: 'A condition.' },
      { role: 'mentor', kind: 'press', text: 'What number?' },
      said('It could be anything, I suppose.'),
      { role: 'mentor', kind: 'tell', text: 'Put a number on it.' },
    ];
    const pressed: PointState = { ...point('with_help', ['nudge'], turns), pressed: true };
    const e = rec(applySession([], session([null, null, pressed]), s), H[2])!.evidence[0];
    expect(e).toMatchObject({ outcome: 'with_help', help: ['nudge'], quote: 'Yes, if the contract confirms no personal data.' });
    // Still waiting on the reply: the same answer is the evidence, with no outcome yet.
    const open: PointState = { ...point(null, [], turns.slice(0, 6)), pressed: true };
    expect(rec(applySession([], session([null, null, open]), s), H[2])!.evidence[0]).toMatchObject({
      outcome: null,
      quote: 'Yes, if the contract confirms no personal data.',
    });
  });

  test('the quote is the last answer, skips "I\'m not sure", and is cut to 200 characters', () => {
    const turns = [said('early'), said('y'.repeat(300)), said("I'm not sure")];
    const e = rec(applySession([], session([point('unaided', [], turns)]), s), H[0])!.evidence[0];
    expect(e.quote).toHaveLength(200);
    expect(e.quote.endsWith('…')).toBe(true);
    expect(e.quote.startsWith('yyy')).toBe(true);
    const short = rec(applySession([], session([point('unaided', [], [said('short one')])]), s), H[0])!.evidence[0];
    expect(short.quote).toBe('short one');
    const none = rec(applySession([], session([point('shown')]), s), H[0])!.evidence[0];
    expect(none.quote).toBe('');
  });

  test('applying the same session twice does not add evidence twice or change the result', () => {
    const st = session([point('unaided'), point('shown')], { touched: ['extra'] });
    const once = applySession([], st, s);
    const twice = applySession(once, st, s);
    expect(twice).toEqual(once);
    expect(rec(twice, H[0])!.evidence).toHaveLength(1);
  });

  test('a habit never goes down: a later shown session leaves practised alone', () => {
    const a = applySession([], session([point('unaided')], { id: 'a' }), s);
    const b = applySession(a, session([point('shown')], { id: 'b' }), s);
    expect(rec(b, H[0])!.state).toBe('practised');
    expect(rec(b, H[0])!.evidence).toHaveLength(2);
    const stored: HabitRecord[] = [{ habit: H[0], state: 'repeated', evidence: [] }];
    expect(rec(applySession(stored, session([point('shown')], { id: 'c' }), s), H[0])!.state).toBe('repeated');
  });

  test('never mutates its inputs and keeps records for other habits', () => {
    const other: HabitRecord = { habit: 'unrelated', state: 'practised', evidence: [{ sessionId: 'z', scenarioId: 'q', at: 1, outcome: 'unaided', help: [], quote: 'k' }] };
    const records = [other];
    const st = session([point('unaided')]);
    const recSnap = structuredClone(records);
    const stSnap = structuredClone(st);
    const out = applySession(records, st, s);
    expect(records).toEqual(recSnap);
    expect(st).toEqual(stSnap);
    expect(out).toContainEqual(other);
    expect(out).toHaveLength(2);
  });

  test('only done points contribute: an unfinished point with an outcome-less state and no turns is skipped', () => {
    const out = applySession([], session([point('unaided')]), s);
    expect(out.map((r) => r.habit)).toEqual([H[0]]);
  });
});

describe('mapMoves', () => {
  test('mapMoves gives the state before this session and after it, and the sample moves nothing', () => {
    // H[0] was practised elsewhere; this session meets it again (shown): it stays.
    // H[1] was met before; one nudge now practises it. H[2] is new to the map. A touched habit off the chain is new too.
    const earlier = applySession([], session([point('unaided'), point('shown')], { id: 'earlier', scenarioId: 'another' }), { ...s, id: 'another' });
    expect(earlier.map((r) => [r.habit, r.state])).toEqual([
      [H[0], 'practised'],
      [H[1], 'met'],
    ]);
    const unrelated: HabitRecord = { habit: 'unrelated', state: 'repeated', evidence: [] };
    const records = [...earlier, unrelated];
    const st = session([point('shown', ['nudge', 'smaller']), point('with_help', ['nudge']), point('unaided')], { touched: ['off-chain'] });
    const moves = mapMoves(records, st, s);
    expect(moves).toEqual([
      { habit: H[0], before: 'practised', after: 'practised' },
      { habit: H[1], before: 'met', after: 'practised' },
      { habit: H[2], before: null, after: 'practised' },
      { habit: 'off-chain', before: null, after: 'met' },
    ]);
    // "Before" is the state without this session's evidence, even once the session has been applied.
    expect(mapMoves(applySession(records, st, s), st, s)).toEqual(moves);
    // A second practised scenario repeats the habit.
    const again = mapMoves(applySession(records, st, s), session([point('unaided')], { id: 'third', scenarioId: 'yet-another' }), { ...s, id: 'yet-another' });
    expect(again).toEqual([{ habit: H[0], before: 'practised', after: 'repeated' }]);
    // A point never opened moves nothing.
    expect(mapMoves([], session([]), s)).toEqual([]);
    // The sample earns nothing, so it moves nothing.
    const sampleState = session([point('unaided'), point('unaided'), point('unaided')], { touched: ['x'] }, sample);
    expect(mapMoves(records, sampleState, sample)).toEqual([]);
    // Pure: its inputs are left as they were.
    expect(records).toEqual([...earlier, unrelated]);
  });
});

// How deep a point was: a "do less" point (its scenario point has `depth`) leaves its kind on the evidence, and `call` when the
// call's key notice was found on it. Made-up statements on the frozen test cards.
describe('the depth of a point, on its evidence', () => {
  const NOTICES = [
    { label: 'Made the call to sign as it stands', text: 'Sign the order form as it stands and leave the breach term alone.' },
    { label: 'Gave the reason in this deal', text: 'This buyer is the only one this quarter, so pressing the term would cost the deal.' },
    { label: 'Said what the company gives up', text: 'The company gives up any say over breach costs, to raise at renewal.' },
  ];
  const DEPTH: PointDepth = {
    level: 'concede', statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false,
    tags: [{ dimension: 'leverage', pole: 'ours_weak' }], instead: 'sign', insteadSays: 'Signs the form as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise the breach term at renewal',
  };
  const base = writtenScenario('g-less-progress');
  const less = ScenarioSchema.parse({
    ...base,
    context: { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' },
    points: [{ ...base.points[0], notices: NOTICES, reveal: 'This buyer is the only one this quarter.', depth: DEPTH }, base.points[1], base.points[2]],
  });
  const span = (answer: number, text: string): QuoteSpan => ({ answer, start: 0, end: text.length, text });
  const mentor = (text: string, kind: Turn['kind']): Turn => ({ role: 'mentor', text, kind });
  const WHOLE = 'I would bring support and finance in before we agree to anything.';
  const CALL = 'Sign it as it stands: this buyer is the only one this quarter.';
  const AFTER = 'We give up any say over breach costs and raise it at renewal.';
  /** The call made in the first answer. */
  const callFirst = (): PointState => ({ ...point('unaided', [], [said(CALL)]), read: { found: [span(0, CALL), null, null], placement: 'competent', reason: null, dropped: 0, whole: null } });
  /** The whole habit first, the neutral question, then the call, then the further question and its reply. */
  const callAfterNeutral = (): PointState => ({
    ...point('unaided', [], [said(WHOLE), mentor('Before going further…', 'press'), said(CALL), mentor('One more…', 'acknowledge'), said(AFTER)]),
    wholeAsked: true, pressed: true,
    read: { found: [span(1, CALL), null, null], placement: 'competent', reason: null, dropped: 0, whole: span(0, WHOLE) },
  });
  /** The whole habit, the neutral question, and the call never made. */
  const wholeOnly = (): PointState => ({
    ...point('unaided', [], [said(WHOLE), mentor('Before going further…', 'press'), said('I would still press it.')]),
    wholeAsked: true, wholeOnly: true,
    read: { found: [null, null, null], placement: 'competent', reason: null, dropped: 0, whole: span(0, WHOLE) },
  });
  const evidenceOf = (records: HabitRecord[], habit: string) => rec(records, habit)!.evidence.at(-1)!;

  test('a point done in full leaves no depth on its evidence', () => {
    const out = applySession([], session([point('unaided', [], [said(WHOLE)]), point('unaided', [], [said(CALL)])], {}, less), less);
    for (const habit of [less.points[0].habit, less.points[1].habit]) expect(Object.hasOwn(evidenceOf(out, habit), 'depth')).toBe(habit === less.points[0].habit);
    const e = evidenceOf(out, less.points[1].habit);
    expect(Object.hasOwn(e, 'depth')).toBe(false);
    expect(Object.hasOwn(e, 'call')).toBe(false);
    // The scenario done in full, the same points: no depth on any evidence.
    const full = applySession([], session([point('unaided', [], [said(WHOLE)]), point('unaided', [], [said(CALL)])]), s);
    for (const r of full) for (const ev of r.evidence) expect(Object.keys(ev).filter((k) => k === 'depth' || k === 'call')).toEqual([]);
  });

  test('a conceded point leaves its depth, and the call when the call was found', () => {
    const habit = less.points[0].habit;
    expect(evidenceOf(applySession([], session([callFirst()], {}, less), less), habit)).toMatchObject({ depth: 'concede', call: true });
    expect(evidenceOf(applySession([], session([callAfterNeutral()], {}, less), less), habit)).toMatchObject({ depth: 'concede', call: true });
    const whole = evidenceOf(applySession([], session([wholeOnly()], {}, less), less), habit);
    expect(whole.depth).toBe('concede');
    expect(Object.hasOwn(whole, 'call')).toBe(false);
    // A key notice found only at an earlier point is not the call made here.
    const carried: PointState = { ...callFirst(), read: { ...callFirst().read!, found: [{ ...span(0, CALL), from: 0 }, null, null] } };
    expect(Object.hasOwn(evidenceOf(applySession([], session([carried], {}, less), less), habit), 'call')).toBe(false);
    // Opened and not closed: its depth, no call.
    const open: PointState = { ...point(null, [], [said(WHOLE)]), read: { found: [null, null, null], placement: null, reason: null, dropped: 0, whole: null } };
    const e = evidenceOf(applySession([], session([open], {}, less), less), habit);
    expect(e).toMatchObject({ depth: 'concede', outcome: null });
    expect(Object.hasOwn(e, 'call')).toBe(false);
  });

  test('a finished point that does less records its statement\'s id in the habit\'s evidence, and nothing else of the statement', () => {
    const habit = less.points[0].habit;
    for (const p of [callFirst(), callAfterNeutral(), wholeOnly()]) {
      const records = applySession([], session([p, point('unaided', [], [said(WHOLE)])], {}, less), less);
      const e = evidenceOf(records, habit);
      expect(e.statement).toBe(DEPTH.statement);
      // The fields an evidence entry has, and the id beside the kind: no other field of the statement.
      expect(Object.keys(e).filter((k) => !['sessionId', 'scenarioId', 'at', 'outcome', 'help', 'quote', 'depth', 'call', 'statement'].includes(k))).toEqual([]);
      // None of its words, whose call it is, its tags or what is done instead: in no evidence of the session.
      const all = JSON.stringify(records);
      for (const words of [DEPTH.when, DEPTH.insteadSays!, DEPTH.givesUp!, DEPTH.noteForLater!, 'ours_weak', 'leverage', '"expert"', '"sign"']) expect(all, words).not.toContain(words);
      // A point done in full beside it carries no id.
      expect(Object.hasOwn(evidenceOf(records, less.points[1].habit), 'statement')).toBe(false);
    }
  });

  test('the quote is the answer that made the call when it came after the neutral question', () => {
    expect(evidenceOf(applySession([], session([callAfterNeutral()], {}, less), less), less.points[0].habit).quote).toBe(CALL);
  });

  test('the quote where the whole habit was done and the call never made is as before', () => {
    // Today's rule: the last answer before the mentor's press, here the neutral question.
    expect(evidenceOf(applySession([], session([wholeOnly()], {}, less), less), less.points[0].habit).quote).toBe(WHOLE);
    expect(evidenceOf(applySession([], session([callFirst()], {}, less), less), less.points[0].habit).quote).toBe(CALL);
  });

  test('the whole habit done on such a point counts as practiced', () => {
    const out = applySession([], session([wholeOnly()], {}, less), less);
    const r = rec(out, less.points[0].habit)!;
    expect(practised(r.evidence[0])).toBe(true);
    expect(r.state).toBe('practised');
  });

  test('export and import keep both fields', async () => {
    vi.stubGlobal('indexedDB', undefined);
    try {
      const store = await openStore();
      const records = applySession([], session([callAfterNeutral(), wholeOnly()], {}, less), less);
      expect(records.flatMap((r) => r.evidence.map((e) => [e.depth, e.call, e.statement]))).toContainEqual(['concede', true, DEPTH.statement]);
      await store.saveHabits(records);
      const file = JSON.parse(JSON.stringify(await store.exportAll()));
      await store.eraseAll();
      expect(await store.getHabits()).toEqual([]);
      await store.importAll(file);
      expect(await store.getHabits<HabitRecord>()).toEqual(records);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
