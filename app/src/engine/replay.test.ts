// What the mentor did (M3 Task 9): the habits a session's scenario chains, in its order, each with the reason its plan recorded.
// On the frozen test content only: no real card id is named.
import { ownAt, ownScenario, TARGETS } from '@/engine/own/own-test-kit';
import { REASON, type Target } from '@/engine/picker';
import { replayOf } from '@/engine/replay';
import { startSession } from '@/engine/session';
import { testContent } from '@/test-content';

const seed = () => testContent().scenario('friday-signature');
const targetsOf = (reasons: (string | undefined)[]): Target[] =>
  seed().points.flatMap((p, i) => (reasons[i] === undefined ? [] : [{ habit: p.habit, criterion: p.target, reason: reasons[i]! }]));

test('the steps follow the scenario\'s points in order, each with the reason its plan holds', () => {
  const s = seed();
  // The plan is held in another order than the points: each step is matched by its habit, never by the plan's place.
  const plan = targetsOf([REASON.fresh, REASON.linked, REASON.closes]).reverse();
  const r = replayOf(s, startSession(s, 'guided', 1, 'sess', plan));
  expect(r.byModel).toBe(false);
  expect(r.steps).toEqual([
    { order: 1, habit: s.points[0].habit, reason: REASON.fresh },
    { order: 2, habit: s.points[1].habit, reason: REASON.linked },
    { order: 3, habit: s.points[2].habit, reason: REASON.closes },
  ]);
});

test('a session with no plan has every step with no reason', () => {
  const s = seed();
  const r = replayOf(s, startSession(s, 'guided', 1, 'sess'));
  expect(r.steps.map((x) => x.habit)).toEqual(s.points.map((p) => p.habit));
  expect(r.steps.every((x) => x.reason === null)).toBe(true);
});

test('a plan that does not name a habit, or holds a reason that is not one of the picker\'s, leaves that step with no reason', () => {
  const s = seed();
  const plan = targetsOf([REASON.seed, undefined, 'some text the picker never wrote']);
  const r = replayOf(s, startSession(s, 'guided', 1, 'sess', plan));
  expect(r.steps.map((x) => x.reason)).toEqual([REASON.seed, null, null]);
});

test('a reason stored by its key is shown as its text, never as the key', () => {
  const s = seed();
  const plan = targetsOf(['seed', 'otherSide', 'fresh']);
  const r = replayOf(s, startSession(s, 'guided', 1, 'sess', plan));
  expect(r.steps.map((x) => x.reason)).toEqual([REASON.seed, REASON.otherSide, REASON.fresh]);
});

test("an own session's reasons are the model's, verbatim, and marked byModel", () => {
  const own = ownScenario();
  const written = TARGETS.map((t, i) => ({ ...t, reason: `The text says something that calls for step ${i + 1}.` }));
  const r = replayOf(own, { ...ownAt('reflect', own), plan: written });
  expect(r.byModel).toBe(true);
  expect(r.steps.map((x) => x.reason)).toEqual(own.points.map((p) => written.find((t) => t.habit === p.habit)!.reason));
  // A blank reason is none.
  const blank = replayOf(own, { ...ownAt('reflect', own), plan: TARGETS.map((t) => ({ ...t, reason: '  ' })) });
  expect(blank.steps.every((x) => x.reason === null)).toBe(true);
});
