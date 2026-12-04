// Task 63 (ruling R-BL): the points are written in the order shown, and the "do less" point's writer is shown the reveal of each point shown
// before it, in the design session's line, verbatim. What each point is given by its place, the line's exact text, what is left out for room
// and where that is recorded, the preflight, and the sizes against each cap. Test content and made-up plans only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import { assemble, CHARS_PER_TOKEN, BudgetError, roomOf, SLOTS } from '@/engine/budget';
import {
  earlierRevealsFit, generateScenario, LESS_EARLIER_LINE, LESS_POINT_LOAN, lessEarlierLine, OTHER_POINT_KEYS, pointPrompt, pointRevealsShown,
} from '@/engine/generate';
import type { Attempt, Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { QUESTION_MAX, REVEAL_MAX } from '@/engine/generate-shape';
import type { GeneratePlan, Target } from '@/engine/picker';
import type { Lens } from '@/engine/variety';
import { LENSES } from '@/engine/variety';
import type { Provider, StructuredRequest } from '@/provider/types';
import { ScriptedProvider } from '@/provider/scripted';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import pin from '@/engine/fixtures/point-before-depth.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const fixturePoints = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const ID = 'g-157';
const base = situationPin.plans.guided as GeneratePlan; // targets: Who else is affected, Why now, Offer a yes-if
const NAMES = ['Who else is affected', 'Why now', 'Offer a yes-if'];
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
type Depth = NonNullable<Target['depth']>;
const depthOf = (level: Depth['level'], statement: string, extra: Partial<Depth> = {}): Depth => ({ level, statement, tags: [], call: 'expert', detail: 'expert', placed: false, ...extra }) as Depth;
const orchard = depthOf('concede', 'zq42orchard', { tags: [{ dimension: 'leverage', pole: 'ours_weak' }] });
const lantern = depthOf('lightly', 'zq44lantern', { call: 'model', detail: 'model' });
const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";
const situation = pin.situation as unknown as Situation;
const cap = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

/** The line, typed here by hand from the brief (the design session's words): the app's template must be it, byte for byte. */
const BRIEF_LINE = 'Earlier in this session the learner did the usual work on this deal: {earlier reveals}. Where that bears on this point, say why on this deal less is right, without calling the earlier work wrong.';
const LINE_HEAD = 'Earlier in this session the learner did the usual work on this deal: ';
const AFTER_HEAD = 'An earlier point of this session settled "';

function lessPlan(at: number, depth: Depth = at === 2 ? lantern : orchard): GeneratePlan {
  return { ...base, level: 'guided', targets: base.targets.map((t, i) => (i === at ? { ...t, depth } : { ...t })), context: CONTEXT };
}
/** The fixture's point for a habit, the "do less" one with the reason as the reveal. */
const pointOf = (habit: string, plan: GeneratePlan, reveals: Record<string, string> = {}): WrittenPoint => {
  const at = NAMES.indexOf(habit);
  const own = plan.targets[at].depth === undefined ? fixturePoints[at] : { ...fixturePoints[at], reveal: REASON_HERE };
  return reveals[habit] === undefined ? own : { ...own, reveal: reveals[habit] };
};
interface Sent { habit: string; user: string; system: string }
/** A provider that answers the fit call and the situation as fixed, and each point by the habit its card names; keeps every point request, in order. */
function answering(plan: GeneratePlan, reveals: Record<string, string> = {}): { p: Provider; sent: Sent[] } {
  const sent: Sent[] = [];
  const p: Provider = {
    id: 'scripted', model: 'scripted', listModels: async () => ({ ok: true, value: [] }), text: async () => ({ ok: false, reason: 'provider', message: 'no text' }),
    structured: async <T,>(r: StructuredRequest<T>) => {
      let value: unknown;
      if (r.purpose === 'fit') value = { deal_type: base.dealType, topic: 'Liability caps' };
      else if (r.purpose === 'generate_scenario') value = reply;
      // The review pass after the points (Task 68) keeps the reveal: it is no point request.
      else if (r.purpose === 'review_reveal') value = { keep: true };
      // The clash check after the situation (Task 69) passes it: it is no point request.
      else if (r.purpose === 'clash_check') value = { verdict: 'pass', clash: '', where: '' };
      else {
        const habit = NAMES.find((n) => r.system.includes(`Habit: ${n}`))!;
        sent.push({ habit, user: r.user, system: r.system });
        value = pointOf(habit, plan, reveals);
      }
      const parsed = r.schema.safeParse(value);
      return parsed.success ? { ok: true as const, value: parsed.data as T } : { ok: false as const, reason: 'unusable' as const, message: 'does not match' };
    },
  };
  return { p, sent };
}
const pointPart = (user: string) => user.slice(user.lastIndexOf('\nPOINT\n') + '\nPOINT\n'.length);
const lineIn = (user: string) => pointPart(user).split('\n').filter((l) => l.startsWith(LINE_HEAD));
const afterIn = (user: string) => pointPart(user).split('\n').filter((l) => l.startsWith(AFTER_HEAD));

describe('the line of the earlier reveals is the design session\'s, verbatim', () => {
  test('the template is the brief\'s line byte for byte, and the placeholder is the only one', () => {
    expect(LESS_EARLIER_LINE).toBe(BRIEF_LINE);
    expect(LESS_EARLIER_LINE.split('{earlier reveals}')).toHaveLength(2);
  });

  test('each reveal is given whole, in the order given, each in double quotes, joined by "; "', () => {
    const r = ['First reveal, with a comma.', 'Second; with a semicolon.', 'Third "quoted" $& $1 words.'];
    expect(lessEarlierLine(r)).toBe(`${LINE_HEAD}"First reveal, with a comma."; "Second; with a semicolon."; "Third "quoted" $& $1 words.". Where that bears on this point, say why on this deal less is right, without calling the earlier work wrong.`);
    expect(lessEarlierLine(r.slice(0, 1))).toBe(BRIEF_LINE.replace('{earlier reveals}', '"First reveal, with a comma."'));
  });
});

describe('what each point is given, by where it is shown (Task 63)', () => {
  test.each([0, 1, 2])('the "do less" point at place %i: the points are written in the order shown; only it holds the line, with every earlier reveal; a point before it holds neither line; every point after it the AFTER line', async (at) => {
    const plan = lessPlan(at);
    const { p, sent } = answering(plan);
    const attempts: Attempt[] = [];
    const out = await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok, out.ok ? '' : out.message).toBe(true);
    expect(sent.map((s) => s.habit)).toEqual(NAMES);
    for (const [i, s] of sent.entries()) {
      const whole = `${s.system}\n${s.user}`;
      if (i === at) {
        // The earlier points' reveals, as they were written, in the order shown; none where it is first (no line at all).
        const earlier = NAMES.slice(0, at).map((n) => pointOf(n, plan).reveal);
        expect(lineIn(s.user), `point ${i}`).toEqual(at === 0 ? [] : [lessEarlierLine(earlier)]);
        expect(afterIn(s.user), `point ${i}`).toEqual([]);
      } else {
        expect(whole, `point ${i}`).not.toContain(LINE_HEAD);
        expect(afterIn(s.user), `point ${i}`).toHaveLength(i > at ? 1 : 0);
      }
    }
    // Recorded on each attempt of the "do less" point given the line, by the plan's index; on no other attempt.
    const points = attempts.filter((a) => a.step === 'point');
    // The anchor (who-else-is-affected) is the plan's first point, so wherever the "do less" point has a point before it, the anchor's reveal is shown.
    for (const a of points) expect(a.earlierReveals ?? null, `n ${a.n}`).toEqual(a.n === at + 1 && at > 0 ? { shown: Array.from({ length: at }, (_, k) => k), leftOut: [], shownCount: at, leftOutCount: 0, anchorShown: true } : null);
  });

  test('the "do less" point first: no point of the plan is given the line, in any request', async () => {
    const plan = lessPlan(0);
    const { p, sent } = answering(plan);
    await generateScenario(p, plan, content, ID);
    expect(sent.length).toBeGreaterThanOrEqual(3);
    for (const s of sent) expect(`${s.system}\n${s.user}`).not.toContain(LINE_HEAD);
  });

  test('the line follows the angle and comes before the questions already asked; the "do less" point\'s other instructions are what they were', () => {
    const plan = lessPlan(2);
    const earlier = [fixturePoints[0].question, fixturePoints[1].question];
    const reveals = [fixturePoints[0].reveal, fixturePoints[1].reveal];
    const withLine = pointPrompt({ plan, content, situation, index: 2, earlier, reveals });
    const without = pointPrompt({ plan, content, situation, index: 2, earlier });
    // The system text (role and card) is the same; the point part gains the line, after the angle's line and before the questions' heading.
    expect(withLine.system).toBe(without.system);
    const lines = pointPart(withLine.user).split('\n');
    expect(lines[0].startsWith('Angle for the question: ')).toBe(true);
    expect(lines[1]).toBe(lessEarlierLine(reveals));
    expect(lines[2].startsWith('Questions already asked at earlier points')).toBe(true);
    expect(pointPart(without.user).split('\n').filter((l) => l !== lines[1]).length).toBe(pointPart(without.user).split('\n').length);
    // A point in full is never given the line, whatever it is offered.
    const full = pointPrompt({ plan: lessPlan(0), content, situation, index: 2, earlier, reveals });
    expect(full.user).not.toContain(LINE_HEAD);
    expect(full).toEqual(pointPrompt({ plan: lessPlan(0), content, situation, index: 2, earlier }));
  });

  test('OTHER_POINT_KEYS is unchanged: the AFTER line alone', () => {
    expect(Object.keys(OTHER_POINT_KEYS)).toEqual(['after']);
  });
});

describe('room: whole reveals are left out from the earliest, and the record says which', () => {
  /** A reveal of `n` characters, of words, ending with a full stop. */
  const words = (n: number, w = 'word') => `${`${w} `.repeat(Math.ceil(n / (w.length + 1))).slice(0, n - 1).trimEnd()}.`.padEnd(n, 'x');

  test('earlierRevealsFit: every reveal where they fit; otherwise the earliest left out whole; never a reveal cut; no reveal, no line', () => {
    const r = [words(300, 'aa'), words(300, 'bb'), words(300, 'cc')];
    const all = lessEarlierLine(r).length;
    expect(earlierRevealsFit(r, all)).toEqual({ line: lessEarlierLine(r), shown: [0, 1, 2], leftOut: [], anchorShown: null });
    expect(earlierRevealsFit(r, all - 1)).toEqual({ line: lessEarlierLine(r.slice(1)), shown: [1, 2], leftOut: [0], anchorShown: null });
    expect(earlierRevealsFit(r, lessEarlierLine(r.slice(2)).length)).toEqual({ line: lessEarlierLine(r.slice(2)), shown: [2], leftOut: [0, 1], anchorShown: null });
    expect(earlierRevealsFit([], 10)).toEqual({ line: null, shown: [], leftOut: [], anchorShown: null });
    // Even the latest alone does not fit: the budget's error, naming both sizes.
    const latest = lessEarlierLine(r.slice(2)).length;
    expect(() => earlierRevealsFit(r, latest - 1)).toThrow(BudgetError);
    expect(() => earlierRevealsFit(r, latest - 1)).toThrow(`${latest} characters with the latest reveal alone; the room for it is ${latest - 1}`);
  });

  /** A plan of six points (the independent level's), the "do less" point at `at`, every point on one lens. */
  const sixPlan = (at: number, depth: Depth = lantern, lens: Lens = 'evidence'): GeneratePlan => {
    const [who, why, offer] = base.targets;
    const six = [who, why, offer, who, why, offer];
    return { ...base, level: 'independent', context: CONTEXT, lenses: six.map(() => lens), targets: six.map((x, i) => (i === at ? { ...x, depth } : { ...x })) };
  };
  const longQuestions = (n: number) => Array.from({ length: n }, (_, k) => `${'Which of the terms would you raise first with them, and why that one '.repeat(5).slice(0, QUESTION_MAX - 3)} ${k}?`);
  const questionLines = (user: string) => pointPart(user).split('\n').filter((l) => l.startsWith('- '));

  test('in the prompt: reveals that do not fit together are left out whole, the latest kept where no reveal is the anchor\'s; the point part borrows the answer slot', () => {
    // Five points before, every question at its longest, every reveal at its longest: only one fits. The "do less" point is the anchor's
    // point itself here (the plan's only point on the anchor habit), so no reveal offered is the anchor's, and the latest is kept.
    const reveals = ['aa', 'bb', 'cc', 'dd', 'ee'].map((w) => words(REVEAL_MAX, w));
    const [who, why, offer] = base.targets;
    const noAnchor: GeneratePlan = { ...sixPlan(5), anchor: offer.habit, targets: [who, why, who, why, who, { ...offer, depth: lantern }].map((x) => ({ ...x })) };
    const a = { plan: noAnchor, content, situation, index: 5, earlier: longQuestions(5), reveals };
    expect(pointRevealsShown(a)).toEqual({ line: lessEarlierLine([reveals[4]]), shown: [4], leftOut: [0, 1, 2, 3], anchorShown: null });
    const { user } = pointPrompt(a);
    expect(user).toContain(`"${reveals[4]}"`);
    for (const w of ['aa aa', 'bb bb', 'cc cc', 'dd dd']) expect(user).not.toContain(w);
    // Over the point slot's own room, within it with the answer slot lent.
    expect(pointPart(user).length).toBeGreaterThan(cap('point'));
    expect(pointPart(user).length).toBeLessThanOrEqual(roomOf('point', ['answer']));
    // Without the loan the same point part is not assembled (the budget's error); with it, it is (Task 63 review, R1-b).
    expect(() => assemble({ point: pointPart(user) })).toThrow(BudgetError);
    expect(() => assemble({ point: pointPart(user) }, { lend: [LESS_POINT_LOAN] })).not.toThrow();
  });

  describe('which reveals are kept where not all fit (ruling R-BM): the anchor\'s first, then the latest, then backwards; shown in the order shown', () => {
    // Plans of six points [who, why, offer, who, why, offer]; the anchor is who-else-is-affected (the first point) unless said otherwise.
    const at = (n: number, w: string) => words(n, w);
    test('the anchor\'s reveal is kept though it is the earliest, then the latest; the others dropped; the line holds them in the order shown', () => {
      // Five earlier reveals of 700 beside five questions at their longest: room for two (anchor + latest), not three.
      const reveals = ['aa', 'bb', 'cc', 'dd', 'ee'].map((w) => at(700, w));
      const a = { plan: sixPlan(5), content, situation, index: 5, earlier: longQuestions(5), reveals };
      const r = pointRevealsShown(a)!;
      expect(r.shown).toEqual([0, 4]);
      expect(r.leftOut).toEqual([1, 2, 3]);
      expect(r.anchorShown).toBe(true);
      expect(r.line).toBe(lessEarlierLine([reveals[0], reveals[4]]));
    });

    test('then backwards from the latest: with room for three, the anchor, the latest and the one before it', () => {
      // Five reveals of 500 beside five questions at their longest: room for three, not four.
      const reveals = ['aa', 'bb', 'cc', 'dd', 'ee'].map((w) => at(500, w));
      const a = { plan: sixPlan(5), content, situation, index: 5, earlier: longQuestions(5), reveals };
      const r = pointRevealsShown(a)!;
      expect(r.shown).toEqual([0, 3, 4]);
      expect(r.leftOut).toEqual([1, 2]);
      expect(r.line).toBe(lessEarlierLine([reveals[0], reveals[3], reveals[4]]));
    });

    test('the unit: the anchor\'s place in the middle is kept first; passed over only where it alone does not fit; no anchor: from the latest', () => {
      const r = ['aa', 'bb', 'cc', 'dd'].map((w) => at(300, w));
      const two = lessEarlierLine(r.slice(0, 2)).length;
      expect(earlierRevealsFit(r, two, 1)).toMatchObject({ shown: [1, 3], leftOut: [0, 2], anchorShown: true });
      expect(earlierRevealsFit(r, two, null)).toMatchObject({ shown: [2, 3], leftOut: [0, 1], anchorShown: null });
      // An anchor's reveal too long to fit alone is passed over, and the priority goes on from the latest.
      const long = [at(900, 'aa'), ...r.slice(1)];
      expect(earlierRevealsFit(long, two, 0)).toMatchObject({ shown: [2, 3], leftOut: [0, 1], anchorShown: false });
    });

    test('the anchor\'s point shown after the "do less" point, or the "do less" point is the anchor\'s point itself: the priority starts at the latest', () => {
      const reveals = ['aa', 'bb', 'cc', 'dd', 'ee'].map((w) => at(800, w));
      const earlier = [fixturePoints[0].question, fixturePoints[1].question, fixturePoints[2].question, fixturePoints[0].question, fixturePoints[1].question];
      const [who, why, offer] = base.targets;
      // The "do less" point is the anchor's point itself: the plan's only (so first) point on the anchor habit.
      const itself = { ...sixPlan(5), anchor: offer.habit, targets: [who, why, who, why, who, { ...offer, depth: lantern }].map((x) => ({ ...x })) };
      expect(pointRevealsShown({ plan: itself, content, situation, index: 5, earlier, reveals })).toMatchObject({ shown: [3, 4], leftOut: [0, 1, 2], anchorShown: null });
      // The anchor's point is shown after the "do less" point (the plan's first point on the anchor habit is its last).
      const after = { ...sixPlan(4), anchor: who.habit, targets: [why, offer, why, offer, { ...offer, depth: lantern }, who].map((x) => ({ ...x })) };
      expect(pointRevealsShown({ plan: after, content, situation, index: 4, earlier: longQuestions(4), reveals: reveals.slice(0, 4) })).toMatchObject({ shown: [2, 3], leftOut: [0, 1], anchorShown: null });
    });

    test('a "do less" point on the anchor\'s habit after the real anchor point: the anchor point\'s reveal is still kept first (Task 63 review, R2-a)', () => {
      // [who (the anchor's point, plan index 0), why, offer, who ("do less")]: the "do less" point's habit is the anchor's, but it is not the anchor's point.
      const own = { ...sixPlan(3), targets: sixPlan(3).targets.map((x, i) => (i === 3 ? { ...x, depth: lantern } : { ...x, depth: undefined })) };
      expect(own.targets[3].habit).toBe(own.anchor);
      const reveals = ['aa', 'bb', 'cc'].map((w) => at(900, w));
      const earlier = longQuestions(3);
      expect(pointRevealsShown({ plan: own, content, situation, index: 3, earlier, reveals })).toMatchObject({ shown: [0, 2], leftOut: [1], anchorShown: true });
      // And another point on the anchor habit before the "do less" point does not stand in for the anchor's point: [who, why, who, offer ("do less")]
      // with the anchor's point (0) given up, the reveals offered are of points 1 and 2; point 2 is on the habit, not the anchor's point.
      const [who, why, offer] = base.targets;
      const twice = { ...sixPlan(3), targets: [who, why, who, { ...offer, depth: lantern }, why, offer].map((x) => ({ ...x })) };
      expect(pointRevealsShown({ plan: twice, content, situation, index: 3, earlier: earlier.slice(0, 2), reveals: reveals.slice(0, 2), revealsAt: [1, 2] })).toMatchObject({ anchorShown: null });
    });

    test('with a point given up before it, the anchor\'s reveal is found by the plan\'s index of each point kept (`revealsAt`), not by its place among them', () => {
      // The reveals offered for points 1, 3 and 4 (point 0, the anchor's, and point 2 given up): none is the anchor's point's, so from the
      // latest. Point 3 is on the anchor's habit but is not the anchor's point (plan index 0): it neither stands in for it nor is kept first.
      const reveals = ['bb', 'dd', 'ee'].map((w) => at(900, w));
      const r = pointRevealsShown({ plan: sixPlan(5), content, situation, index: 5, earlier: longQuestions(3), reveals, revealsAt: [1, 3, 4] })!;
      expect(r).toMatchObject({ shown: [1, 2], leftOut: [0], anchorShown: null });
    });

    test('through the writer: a point given up before the anchor\'s; the anchor\'s reveal is still found, and the counts and the flag are recorded on the attempt', async () => {
      const [who, why, offer] = base.targets;
      const plan: GeneratePlan = { ...base, level: 'guided', context: CONTEXT, anchor: who.habit, lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], targets: [{ ...why }, { ...who }, { ...offer, depth: lantern }] };
      const bad = { purpose: 'generate_point', reply: { nonsense: true } } as const;
      const sp = new ScriptedProvider([
        { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } }, { purpose: 'generate_scenario', reply },
        bad, bad, bad, { purpose: 'generate_point', reply: fixturePoints[0] }, { purpose: 'generate_point', reply: { ...fixturePoints[2], reveal: REASON_HERE } },
      ]);
      const attempts: Attempt[] = [];
      const out = await generateScenario(sp, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
      expect(out.ok, out.ok ? '' : out.message).toBe(true);
      const less = attempts.filter((a) => a.step === 'point' && a.n === 3);
      expect(less.length).toBeGreaterThan(0);
      // The one reveal offered is point 1's (the plan's index), the anchor's: shown, and flagged so.
      for (const a of less) expect(a.earlierReveals).toEqual({ shown: [1], leftOut: [], shownCount: 1, leftOutCount: 0, anchorShown: true });
    });
  });

  test('the questions already asked are given to the "do less" point\'s writer exactly as without the line: the same lines, cut by the same share as at any point', () => {
    for (const before of [1, 2, 3, 5]) {
      for (const reveal of [350, 450, REVEAL_MAX]) {
        const earlier = longQuestions(before);
        const reveals = Array.from({ length: before }, (_, k) => words(reveal, String.fromCharCode(97 + k).repeat(2)));
        const withLine = pointPrompt({ plan: sixPlan(before), content, situation, index: before, earlier, reveals }).user;
        const without = pointPrompt({ plan: sixPlan(before), content, situation, index: before, earlier }).user;
        expect(questionLines(withLine), `${before} at ${reveal}`).toEqual(questionLines(without));
        // And as a point in full at that place with the same angle is given them.
        const full = pointPrompt({ plan: { ...sixPlan(before), targets: sixPlan(before).targets.map(({ depth: _d, ...x }) => x) }, content, situation, index: before, earlier }).user;
        expect(questionLines(withLine), `${before} at ${reveal}: as a point in full`).toEqual(questionLines(full));
      }
    }
    // A question that fits its share is given whole, never cut.
    const short = [fixturePoints[0].question, fixturePoints[1].question];
    const user = pointPrompt({ plan: lessPlan(2), content, situation, index: 2, earlier: short, reveals: [words(REVEAL_MAX, 'aa'), words(REVEAL_MAX, 'bb')] }).user;
    expect(questionLines(user)).toEqual(short.map((q) => `- ${q}`));
  });

  test('through the writer: the reveals shown are recorded on the "do less" point\'s attempt, by the plan\'s index; two at their longest fit after the loan', async () => {
    const plan = lessPlan(2);
    const long = { 'Who else is affected': words(REVEAL_MAX - 2, 'early'), 'Why now': words(REVEAL_MAX - 2, 'later') };
    const { p, sent } = answering(plan, long);
    const attempts: Attempt[] = [];
    const out = await generateScenario(p, plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    expect(out.ok, out.ok ? '' : out.message).toBe(true);
    const less = attempts.filter((a) => a.step === 'point' && a.n === 3);
    expect(less.length).toBeGreaterThan(0);
    // The anchor (who-else-is-affected) is the plan's first point: its reveal is among those shown.
    for (const a of less) expect(a.earlierReveals).toEqual({ shown: [0, 1], leftOut: [], shownCount: 2, leftOutCount: 0, anchorShown: true });
    const asked = sent.find((s) => s.habit === 'Offer a yes-if')!.user;
    expect(lineIn(asked)).toEqual([lessEarlierLine([long['Who else is affected'], long['Why now']])]);
    expect(pointPart(asked).length).toBeGreaterThan(cap('point'));
  });
});

describe('the loan: only a "do less" point given the line borrows the answer slot, and never past it (Task 63 review, F1)', () => {
  test('a "do less" point shown first, and every point in full, are assembled with no loan: a point part over the point slot is still refused', () => {
    // The same over-long point part: refused for a point with no line, held for the "do less" point with one.
    const plan = lessPlan(2);
    const earlier = [fixturePoints[0].question, fixturePoints[1].question];
    const big = 'q'.repeat(QUESTION_MAX);
    const many = Array.from({ length: 40 }, () => big);
    // A point in full with forty questions: its share keeps the part within the point slot (the cut rule) and no loan is taken.
    expect(pointPart(pointPrompt({ plan, content, situation, index: 1, earlier: many }).user).length).toBeLessThanOrEqual(cap('point'));
    // The "do less" point with no reveal offered: no line, no loan; with reveals: the line, and the loan.
    const bare = pointPrompt({ plan, content, situation, index: 2, earlier });
    expect(pointPart(bare.user).length).toBeLessThanOrEqual(cap('point'));
    expect(pointRevealsShown({ plan, content, situation, index: 2, earlier })).toBeNull();
  });

  test('the line never takes more than the point slot and the answer slot together, and the whole prompt stays within the sum of its slots', () => {
    for (const before of [1, 2, 3, 5]) {
      const [who, why, offer] = base.targets;
      const six = [who, why, offer, who, why, offer];
      const plan: GeneratePlan = { ...base, level: 'independent', context: CONTEXT, lenses: six.map(() => 'evidence' as Lens), targets: six.map((x, i) => (i === before ? { ...x, depth: lantern } : { ...x })) };
      // Reveals of every length from one word to the longest: the point part is within its loan every time.
      for (const n of [10, 300, 600, 899, REVEAL_MAX]) {
        const a = { plan, content, situation, index: before, earlier: Array.from({ length: before }, () => `${'q'.repeat(QUESTION_MAX - 1)}?`), reveals: Array.from({ length: before }, () => `${'r'.repeat(n - 1)}.`) };
        const { system, user } = pointPrompt(a);
        expect(pointPart(user).length).toBeLessThanOrEqual(roomOf('point', ['answer']));
        const all = roomOf('role') + roomOf('card') + roomOf('scenario') + roomOf('point') + roomOf('answer');
        expect(system.length + user.length - '\n\nSCENARIO\n\nPOINT\n'.length).toBeLessThanOrEqual(all);
      }
    }
  });

  test('a re-ask of a "do less" point whose line takes the loan keeps the loan: the first ask whole, then the refused reply shown', async () => {
    const plan = lessPlan(2);
    const long = (w: string) => `${`${w} `.repeat(200).slice(0, REVEAL_MAX - 2).trimEnd()}.`;
    const p0 = { ...fixturePoints[0], reveal: long('early') };
    const p1 = { ...fixturePoints[1], reveal: long('later') };
    const less = pointOf('Offer a yes-if', plan);
    const { third: _gone, ...two } = less;
    const sp = new ScriptedProvider([
      { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } }, { purpose: 'generate_scenario', reply },
      { purpose: 'generate_point', reply: p0 }, { purpose: 'generate_point', reply: p1 }, { purpose: 'generate_point', reply: two }, { purpose: 'generate_point', reply: less },
    ]);
    const out = await generateScenario(sp, plan, content, ID);
    expect(out.ok, out.ok ? '' : out.message).toBe(true);
    const [first, again] = sp.calls.filter((c) => c.purpose === 'generate_point').slice(2);
    expect(pointPart(first.user).length).toBeGreaterThan(cap('point'));
    expect(again.user.startsWith(`${first.user}\n\nRECENT CONVERSATION\n`)).toBe(true);
    expect(again.system).toBe(first.system);
  });

  test('wherever a "do less" point\'s prompt fits without the line, it fits with the latest reveal at its longest: the loan always holds it (so the preflight\'s line form refuses no plan the rest of whose prompt fits)', () => {
    // Hand-made plans with 0 to 5 earlier "do less" points (each adding an AFTER line to the last point's slot: not plans the picker makes),
    // the last a "do less" point with every earlier question at its longest.
    const [who, why, offer] = base.targets;
    let held = 0;
    for (let k = 0; k <= 5; k++) {
      const targets: Target[] = [...Array.from({ length: 5 }, (_, i) => ({ ...[who, why, offer][i % 3], ...(i < k ? { depth: lantern } : {}) })), { ...offer, depth: orchard }];
      const plan: GeneratePlan = { ...base, level: 'independent', context: CONTEXT, lenses: targets.map(() => 'evidence' as Lens), targets };
      const earlier = Array.from({ length: 5 }, () => `${'q'.repeat(QUESTION_MAX - 1)}?`);
      let fits = true;
      try {
        pointPrompt({ plan, content, situation, index: 5, earlier });
      } catch {
        fits = false;
      }
      if (!fits) continue;
      held++;
      expect(() => pointPrompt({ plan, content, situation, index: 5, earlier, reveals: [`${'r'.repeat(REVEAL_MAX - 1)}.`] }), `${k} earlier "do less" points`).not.toThrow();
    }
    expect(held).toBeGreaterThanOrEqual(3);
  });
});

describe('sizes against each cap, with one, two, three and five earlier points (Task 63 review, F1)', () => {
  test('role, card, scenario and point part within their caps (the point part within its loan), the anchor\'s reveal always whole; how many reveals are shown at 350, 450 and the longest', () => {
    // Plans of six points (the independent level's), the "do less" point after one, two, three or five points; every earlier question at its
    // longest (300), every earlier reveal at the length named; both kinds; every lens it may have.
    const [who, why, offer] = base.targets;
    const six = [who, why, offer, who, why, offer];
    type Row = { role: number[]; card: number[]; scenario: number[]; point: number[]; lent: number[]; total: number[]; shown: number[] };
    const sizes: Record<string, Row> = {};
    for (const before of [1, 2, 3, 5]) {
      for (const reveal of [350, 450, REVEAL_MAX]) {
        for (const depth of [orchard, lantern]) {
          for (const lens of LENSES.filter((l) => l !== 'depth') as Lens[]) {
            const plan: GeneratePlan = {
              ...base, level: 'independent', context: CONTEXT, lenses: six.map(() => lens),
              targets: six.map((t, i) => (i === before ? { ...t, depth } : { ...t })),
            };
            const a = { plan, content, situation, index: before, earlier: Array.from({ length: before }, () => `${'q'.repeat(QUESTION_MAX - 1)}?`), reveals: Array.from({ length: before }, (_, k) => `${String.fromCharCode(97 + k).repeat(reveal - 1)}.`) };
            const { system, user } = pointPrompt(a);
            const role = system.slice(0, system.indexOf('\n\nHabit: '));
            const card = system.slice(role.length + 2);
            const scenario = user.slice('SCENARIO\n'.length, user.indexOf('\n\nPOINT\n'));
            const point = pointPart(user);
            const s = (sizes[`${before}|${reveal}`] ??= { role: [], card: [], scenario: [], point: [], lent: [], total: [], shown: [] });
            s.role.push(role.length);
            s.card.push(card.length);
            s.scenario.push(scenario.length);
            s.point.push(point.length);
            s.lent.push(Math.max(0, point.length - cap('point')));
            s.total.push(role.length + card.length + scenario.length + point.length);
            s.shown.push(pointRevealsShown(a)!.shown.length);
            expect(role.length).toBeLessThanOrEqual(cap('role'));
            expect(card.length).toBeLessThanOrEqual(cap('card'));
            expect(scenario.length).toBeLessThanOrEqual(cap('scenario'));
            expect(point.length).toBeLessThanOrEqual(roomOf('point', ['answer']));
            expect(point.length - cap('point')).toBeLessThanOrEqual(cap('answer'));
            // The anchor's reveal (the plan's first point, who-else-is-affected) is always given whole (ruling R-BM), and the latest with it
            // wherever two fit; also where the "do less" point is on the anchor's habit (place 3), for it is not the anchor's point (R2-a).
            expect(pointRevealsShown(a)!.anchorShown).toBe(true);
            expect(point).toContain(`"${a.reveals[0]}"`);
            if (pointRevealsShown(a)!.shown.length >= 2) expect(point).toContain(`"${a.reveals[before - 1]}"`);
          }
        }
      }
    }
    const range = (xs: number[]) => (Math.min(...xs) === Math.max(...xs) ? `${xs[0]}` : `${Math.min(...xs)}-${Math.max(...xs)}`);
    const line = Object.entries(sizes).map(([k, s]) => {
      const [n, r] = k.split('|');
      return `${n} earlier, reveals ${r}: shown ${range(s.shown)}; role ${range(s.role)}/${cap('role')}, card ${range(s.card)}/${cap('card')}, scenario ${range(s.scenario)}/${cap('scenario')}, point ${range(s.point)}/${cap('point')}+${cap('answer')}, answer lent ${range(s.lent)}, total ${range(s.total)}`;
    });
    console.info(`the "do less" point's prompt with the line of the earlier reveals:\n${line.join('\n')}`);
    // At the longest a reveal may be, one fits after the loan beside five questions at their longest; two where fewer questions are before it.
    expect(Math.max(...sizes[`5|${REVEAL_MAX}`].shown)).toBe(1);
    expect(Math.min(...sizes[`1|${REVEAL_MAX}`].shown)).toBe(1);
    expect(Math.min(...sizes[`2|${REVEAL_MAX}`].shown)).toBe(2);
  });
});
