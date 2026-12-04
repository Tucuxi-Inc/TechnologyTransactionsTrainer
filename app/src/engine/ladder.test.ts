import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Rung } from '@/content/schema';
import { nextStep, openPoint, skipPoint, type Input, type Reading } from '@/engine/analyse';
import { ENDING_FOR_MODEL, ENDING_TEXT, RUNG_NAME, OPEN_TO_PRACTICE, capPlacement, ending, fixedReason, isCredited, lessFixedReason, LESS_COMPETENT_REASON, LESS_NOVICE_REASON, type Closing, type Ending } from '@/engine/ladder';
import { startSession, toAnalyse, type PointState } from '@/engine/session';
import { LESS_EXPERT_REASONS, LESS_LEVELS } from '@/engine/less-point';
import type { PointKind } from '@/content/depth';

const content = testContent();
const s = content.scenario('friday-signature');
const fresh = (): PointState => ({ followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [] });

const X = { answer: 0, start: 0, end: 1, text: 'x' };
/** A reading as nextStep sees it: `shows` follows the ticks the app could back. */
const ticks = (found: (typeof X | null)[], gap: Reading['gap']): Reading => ({
  shows: found.map((f) => f !== null),
  found,
  gap,
  touched: [],
  placement: 'expert',
  dropped: 0,
  carriedKey: null,
});
const hit = ticks([X, null, null], 'incomplete');
const hitWith1 = ticks([X, X, null], 'none');
const miss = ticks([null, null, null], 'missing_idea');
const reading = (r: Reading): Input => ({ kind: 'reading', reading: r });
const reply = (supplies: boolean): Input => ({ kind: 'reply', supplies });
const help = (h: 'show' | 'smaller' | 'nudge'): Input => ({ kind: 'help', help: h });
const unsure: Input = { kind: 'unsure' };

const RUNGS: Rung[] = ['novice', 'competent', 'expert'];
const rank = (r: Rung) => RUNGS.indexOf(r);

/** Drives the real machine from a fresh point. */
function run(press: number | undefined, inputs: Input[] | 'skip' | 'skip-pressed'): PointState {
  let point = fresh();
  if (inputs === 'skip' || inputs === 'skip-pressed') {
    if (inputs === 'skip-pressed') point = nextStep(point, reading(hit), press)!.point;
    let st = openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
    st = { ...st, points: st.points.map((p, i) => (i === st.current ? { ...point, turns: p.turns } : p)) };
    return skipPoint(st, content, 4).points[0];
  }
  for (const input of inputs) {
    const step = nextStep(point, input, press);
    if (!step) throw new Error('input after the point was done');
    point = step.point;
  }
  return point;
}

const paths: [name: string, press: number | undefined, inputs: Input[] | 'skip' | 'skip-pressed', ceiling: Rung | null][] = [
  ['credited first time, no press', undefined, [reading(hit)], 'expert'],
  ['credited first time, pressed specific shown', 1, [reading(hitWith1)], 'expert'],
  ['pressed, reply supplies', 1, [reading(hit), reply(true)], 'competent'],
  ['pressed, reply does not', 1, [reading(hit), reply(false)], 'competent'],
  ['pressed, then I’m not sure', 1, [reading(hit), unsure], 'competent'],
  ['pressed, then Show me', 1, [reading(hit), help('show')], 'competent'],
  ['nudge then credited', undefined, [reading(miss), reading(hit)], 'competent'],
  ['Make it smaller then credited', undefined, [help('smaller'), reading(hit)], 'competent'],
  ['nudge, credited, pressed, replied', 1, [reading(miss), reading(hit), reply(true)], 'competent'],
  ['Show me at once', undefined, [help('show')], null],
  ['three misses, revealed', undefined, [reading(miss), reading(miss), reading(miss)], null],
  ['three I’m not sures, revealed', undefined, [unsure, unsure, unsure], null],
  ['moved on after could-not-assess', undefined, 'skip', null],
  ['moved on while pressed', 1, 'skip-pressed', 'competent'],
  ['still open', undefined, [reading(miss)], null],
];

describe('capPlacement over every way a point can end', () => {
  test.each(paths)('%s', (_name, press, inputs, ceiling) => {
    const point = run(press, inputs);
    for (const proposed of RUNGS) {
      const got = capPlacement(point, proposed);
      if (ceiling === null) expect(got).toBeNull();
      else {
        expect(got).not.toBeNull();
        expect(rank(got!)).toBeLessThanOrEqual(rank(ceiling));
        expect(rank(got!)).toBeLessThanOrEqual(rank(proposed));
      }
    }
    expect(capPlacement(point, null)).toBeNull();
  });
});

test('a placement below the cap is kept', () => {
  const pressed = run(1, [reading(hit), reply(true)]);
  expect(capPlacement(pressed, 'novice')).toBe('novice');
  expect(capPlacement(pressed, 'competent')).toBe('competent');
  expect(capPlacement(run(undefined, [reading(hit)]), 'expert')).toBe('expert');
  expect(capPlacement(run(undefined, [reading(hit)]), 'novice')).toBe('novice');
});

describe('ending and the fixed reason follow how the point ended', () => {
  const closed = (over: Partial<Closing>): Closing => ({ done: true, outcome: 'unaided', followUps: 0, pressed: undefined, ...over });
  const cases: [Ending | null, Closing][] = [
    ['unaided', closed({})],
    ['unaided_pressed', closed({ pressed: true })],
    ['with_help', closed({ outcome: 'with_help', followUps: 1 })],
    ['with_help_pressed', closed({ outcome: 'with_help', followUps: 1, pressed: true })],
    ['shown', closed({ outcome: 'shown', followUps: 2 })],
    ['moved_on', closed({ outcome: null })],
    [null, closed({ done: false, outcome: null })],
  ];
  test.each(cases)('%s', (expected, p) => {
    expect(ending(p)).toBe(expected);
  });

  test('texts and reasons', () => {
    expect(ENDING_TEXT).toEqual({
      unaided: 'Found unaided',
      unaided_pressed: 'Found, one further question',
      with_help: 'Found with help',
      with_help_pressed: 'Found with help, one further question',
      shown: 'Shown',
      moved_on: 'Moved on, not assessed',
    });
    expect(RUNG_NAME).toEqual({ novice: 'Novice', competent: 'Competent', expert: 'Expert' });
    expect(OPEN_TO_PRACTICE).toBe('Open to practice again');
    expect(ENDING_FOR_MODEL).toEqual({
      unaided: 'The answer reached the key idea at the first ask, with no help.',
      unaided_pressed:
        'The answer reached the key idea at the first ask, with no help. It left out one specific, so the mentor is asking one more question about that specific.',
      with_help: "The answer reached the key idea after the mentor's follow-up.",
      with_help_pressed:
        "The answer reached the key idea after the mentor's follow-up. It left out one specific, so the mentor is asking one more question about that specific.",
      shown: 'The learner was shown the answer.',
      moved_on: 'The point was not assessed.',
    });
    expect(fixedReason(closed({}))).toBe('This answer reached the key idea with no further question.');
    // Pressed after an unaided answer: the key idea came at the first ask; the extra question came after it.
    expect(fixedReason(closed({ pressed: true }))).toBe(
      'This answer reached the key idea with no further question. The mentor asked one more question for a specific it left out, so it reads as Competent at most.',
    );
    expect(fixedReason(closed({ outcome: 'with_help', followUps: 1 }))).toBe(
      'This answer reached the key idea after a further question, so it reads as Competent at most.',
    );
    expect(fixedReason(closed({ outcome: 'with_help', followUps: 1, pressed: true }))).toBe(
      'This answer reached the key idea after a further question, and the mentor asked one more for a specific it left out, so it reads as Competent at most.',
    );
    expect(fixedReason(closed({ outcome: 'shown' }))).toBeNull();
    expect(fixedReason(closed({ outcome: null }))).toBeNull();
    expect(fixedReason(closed({ done: false, outcome: null }))).toBeNull();
    for (const p of [closed({}), closed({ pressed: true }), closed({ outcome: 'with_help', followUps: 1 }), closed({ outcome: 'with_help', followUps: 1, pressed: true })]) {
      expect(fixedReason(p)).not.toMatch(/you are/i);
    }
  });
});

describe('the device’s reason line on a point where less is the call', () => {
  const NOVICE = 'This answer made the call without giving the reason in this context, so it reads as Novice.';
  const COMPETENT = 'This answer made the call and gave the reason in this context, so it reads as Competent.';
  const EXPERT: Record<PointKind, string> = {
    lightly: 'This answer made the call, gave the reason in this context, and said what is given up and what to watch, so it reads as Expert.',
    concede: 'This answer made the call, gave the reason in this context, and said what is given up and what to watch, so it reads as Expert.',
    go_ahead: 'This answer made the call, gave the reason in this context, and said what is accepted by not doing it, so it reads as Expert.',
    defer: 'This answer made the call, gave the reason in this context, and said what would bring it back, so it reads as Expert.',
    hold: 'This answer made the call, gave the reason in this context, and said what would change that, so it reads as Expert.',
    escalate: 'This answer made the call, gave the reason in this context, and said who owns the risk and what they need in order to decide, so it reads as Expert.',
  };
  const kinds = Object.keys(EXPERT) as PointKind[];
  const credit = (over: Partial<Closing> = {}): Closing => ({ done: true, outcome: 'unaided', followUps: 0, ...over });

  test('an uncapped Novice, Competent and Expert each have their own line, even after a further question', () => {
    expect(LESS_NOVICE_REASON).toBe(NOVICE);
    expect(LESS_COMPETENT_REASON).toBe(COMPETENT);
    expect(lessFixedReason(credit(), 'novice', 'concede')).toBe(NOVICE);
    // The run that showed it: Novice after the colleague's fact, which counts as a follow-up. Not "Competent at most".
    expect(lessFixedReason(credit({ outcome: 'with_help', followUps: 1 }), 'novice', 'concede')).toBe(NOVICE);
    expect(lessFixedReason(credit(), 'competent', 'concede')).toBe(COMPETENT);
    expect(lessFixedReason(credit({ outcome: 'with_help', followUps: 1 }), 'competent', 'concede')).toBe(COMPETENT);
    expect(lessFixedReason(credit({ pressed: true }), 'competent', 'concede')).toBe(COMPETENT);
    for (const kind of kinds) expect(lessFixedReason(credit(), 'expert', kind), kind).toBe(EXPERT[kind]);
  });

  test('for every kind the Expert reason line and the Expert ladder line name the same thing', () => {
    expect(Object.keys(LESS_EXPERT_REASONS).sort()).toEqual(Object.keys(LESS_LEVELS).sort());
    for (const kind of Object.keys(LESS_LEVELS) as PointKind[]) {
      const onLadder = /, and says (.+)\.$/.exec(LESS_LEVELS[kind].expert)?.[1];
      const inReason = /, and said (.+), so it reads as Expert\.$/.exec(LESS_EXPERT_REASONS[kind])?.[1];
      expect(onLadder, kind).toBeDefined();
      expect(inReason, kind).toBe(onLadder);
      expect(LESS_EXPERT_REASONS[kind], kind).toBe(EXPERT[kind]);
    }
  });

  test('a capped rung keeps the line it had', () => {
    for (const closing of [credit({ outcome: 'with_help', followUps: 1 }), credit({ pressed: true }), credit({ wholeOnly: true }), credit({ wholeAsked: true, pressed: true })]) {
      expect(capPlacement(closing, 'expert')).toBe('competent');
      expect(lessFixedReason(closing, 'expert', 'concede')).toBe(fixedReason(closing));
    }
    // Whole-only and the neutral question keep their lines whatever the rung.
    for (const rung of ['novice', 'competent'] as const) {
      expect(lessFixedReason(credit({ wholeOnly: true }), rung, 'concede')).toBe(fixedReason(credit({ wholeOnly: true })));
      expect(lessFixedReason(credit({ wholeAsked: true, pressed: true }), rung, 'concede')).toBe(fixedReason(credit({ wholeAsked: true, pressed: true })));
    }
  });

  test('a point that was not placed has no line, and no line ends in an ellipsis', () => {
    for (const rung of ['novice', 'competent', 'expert'] as const) {
      expect(lessFixedReason(credit({ outcome: 'shown' }), rung, 'concede')).toBeNull();
      expect(lessFixedReason(credit({ done: false, outcome: null }), rung, 'concede')).toBeNull();
    }
    expect([NOVICE, COMPETENT, ...Object.values(EXPERT)].join('')).not.toContain('…');
  });
});

describe('a point where less was the call and the answer did the whole habit', () => {
  const LESS = { less: true };
  const whole: Reading = { ...miss, whole: X };
  /** Drives the machine on a "do less" point from a fresh one. */
  const runLess = (inputs: Input[]): PointState => {
    let point = fresh();
    for (const input of inputs) point = nextStep(point, input, undefined, undefined, LESS)!.point;
    return point;
  };
  const wholeOnlyPaths: [string, Input[]][] = [
    ['the whole habit, then a reply without the call', [reading(whole), reading(miss)]],
    ['the whole habit, then I\'m not sure', [reading(whole), unsure]],
    ['the whole habit, then Show me', [reading(whole), help('show')]],
    ['a nudge, the whole habit, then a reply without the call', [reading(miss), reading(whole), reading(miss)]],
  ];

  test('a whole-only credit is never placed above Competent', () => {
    for (const [name, inputs] of wholeOnlyPaths) {
      const point = runLess(inputs);
      expect(point.wholeOnly, name).toBe(true);
      expect(point.done, name).toBe(true);
      expect(isCredited(point), name).toBe(true);
      expect(capPlacement(point, 'expert'), name).toBe('competent');
      expect(capPlacement(point, 'competent'), name).toBe('competent');
      expect(capPlacement(point, 'novice'), name).toBe('novice');
      expect(fixedReason(point), name).toBe('This answer did the full habit where the call was to do less, so it reads as Competent at most.');
    }
    // The closing as a stored point holds it, with no follow-up and no press.
    expect(capPlacement({ done: true, outcome: 'unaided', followUps: 0, wholeOnly: true }, 'expert')).toBe('competent');
  });

  test('the cap never raises a proposal', () => {
    const closings: Closing[] = [
      ...wholeOnlyPaths.map(([, inputs]) => runLess(inputs)),
      runLess([reading(whole), reading(hit)]),
      { done: true, outcome: 'unaided', followUps: 0, wholeOnly: true },
      { done: true, outcome: 'with_help', followUps: 2, wholeOnly: true },
      { done: true, outcome: 'unaided', followUps: 0, asked: true },
      { done: true, outcome: 'unaided', followUps: 0 },
      { done: true, outcome: 'unaided', followUps: 0, pressed: true },
    ];
    for (const point of closings) {
      for (const proposed of RUNGS) {
        const got = capPlacement(point, proposed);
        expect(got).not.toBeNull();
        expect(rank(got!)).toBeLessThanOrEqual(rank(proposed));
      }
    }
  });

  test('a reply that makes the call after the question is pressed, Competent at most, and never whole-only', () => {
    const point = runLess([reading(whole), reading(hit)]);
    expect(point).toMatchObject({ done: true, outcome: 'unaided', pressed: true });
    expect(point.wholeOnly).toBeUndefined();
    expect(ending(point)).toBe('unaided_pressed');
    expect(capPlacement(point, 'expert')).toBe('competent');
    // The reason under the ladder says what happened; the panel's short ending is as for any pressed point.
    const said = 'This answer did the whole habit and then, when the mentor asked how hard the point was worth pressing, made the call, so it reads as Competent at most.';
    expect(fixedReason(point)).toBe(said);
    expect(fixedReason(runLess([reading(miss), reading(whole), reading(hit)]))).toBe(said);
    expect(fixedReason(point)).not.toMatch(/no further question|left out/);
    expect(ENDING_TEXT[ending(point)!]).toBe('Found, one further question');
    // A pressed point that never did the whole habit keeps its own line.
    expect(fixedReason({ done: true, outcome: 'unaided', followUps: 0, pressed: true })).toMatch(/^This answer reached the key idea with no further question/);
  });
});
