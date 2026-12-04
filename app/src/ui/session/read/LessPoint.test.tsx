// What the learner sees on a point where an experienced counsel does less than the whole habit (the point has `depth`),
// and on a point pressed in full that asks the neutral question (it has `ask`). Hand-built scenarios and states: nothing in
// the app produces such points yet. Made-up statements on the frozen test cards.
import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PointKind } from '@/content/depth';
import { ScenarioSchema, type Point, type PointDepth, type Scenario } from '@/content/schema';
import { openPoint } from '@/engine/analyse';
import { AFTER_QUESTION_REASON, WHOLE_ONLY_REASON, WHOLE_ONLY_TEXT } from '@/engine/ladder';
import { ABOVE_LADDER, depthSourceLine, fullHere, LESS_LEVELS, lessReveal, WORTH_PRESSING } from '@/engine/less-point';
import type { QuoteSpan } from '@/engine/quote';
import { readBackRows } from '@/engine/readback';
import { startSession, toAnalyse, type PointState, type SessionState } from '@/engine/session';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { content as seedContent, freshStore, mount, store } from '../session-test-kit';
import { GotRight } from './GotRight';
import { ReadCard } from './ReadCard';
import { panelRows, pointView, sessionReadInput } from './view';

const CTX = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' } as const;
const NOTICES = [
  { label: 'Made the call to sign as it stands', text: 'Sign the order form as it stands and leave the breach term alone.' },
  { label: 'Gave the reason in this deal', text: 'This buyer is the only one this quarter, so pressing the term would cost the deal.' },
  { label: 'Said what the company gives up', text: 'The company gives up any say over breach costs, to raise at renewal.' },
];
const REASON = 'This buyer is the only one this quarter, so pressing the breach term would cost the order.';
const BASE = { statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false, tags: [{ dimension: 'leverage', pole: 'ours_weak' }] } as const;
const MOVE = { insteadSays: 'Signs the form as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise the breach term at renewal' };
const INSTEAD: Record<Exclude<PointKind, 'lightly'>, string> = { concede: 'sign', go_ahead: 'proceed', defer: 'defer', hold: 'hold_firm', escalate: 'escalate' };
const depthOf = (kind: PointKind, over: Partial<PointDepth> = {}): PointDepth =>
  (kind === 'lightly'
    ? { ...BASE, level: 'lightly', does: 'Asks one question about the breach term and leaves the rest alone', ...over }
    : { ...BASE, ...MOVE, level: kind, instead: INSTEAD[kind], ...over }) as PointDepth;

/** Friday signature, written: point 0 a "do less" point of `kind`, point 1 asks the neutral question, point 2 as it was. */
function lessScenario(kind: PointKind = 'concede', over: Partial<PointDepth> = {}, id = 'g-less'): Scenario {
  const base = writtenScenario(id);
  return ScenarioSchema.parse({
    ...base,
    context: CTX,
    points: [{ ...base.points[0], notices: NOTICES, reveal: REASON, depth: depthOf(kind, over) }, { ...base.points[1], ask: {} }, base.points[2]],
  });
}

const SC = lessScenario();
const SPEC = SC.points[0];
const CARD = seedContent.habit(SPEC.habit);
const CRIT = CARD.criteria.find((c) => c.id === SPEC.target)!;

const WHOLE_WORDS = 'bring them in before we agree';
const WHOLE = `Support and finance carry this after the sale, so I would ${WHOLE_WORDS} to anything.`;
const KEY = 'sign the order form as it stands';
const WHY = 'this buyer is the only one this quarter';
const CALL = `I would ${KEY}, because ${WHY}.`;
const spanIn = (answers: string[], answer: number, part: string): QuoteSpan => {
  const start = answers[answer].indexOf(part);
  if (start < 0) throw new Error(`"${part}" is not in answer ${answer}`);
  return { answer, start, end: start + part.length, text: part };
};
const ACK = 'You brought support and finance in before agreeing.';
const learner = (text: string) => ({ role: 'learner' as const, text });
const mentor = (kind: NonNullable<PointState['turns'][number]['kind']>, text: string) => ({ role: 'mentor' as const, kind, text });
const blank = (): PointState => ({ followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [] });

/** The point after the whole habit, the neutral question open. */
const wholeAsked = (spec: Point = SPEC): PointState => ({
  ...blank(),
  wholeAsked: true,
  turns: [mentor('question', spec.question), learner(WHOLE), mentor('acknowledge', ACK), mentor('press', WORTH_PRESSING)],
  read: { found: [null, null, null], placement: 'expert', reason: null, dropped: 0, whole: spanIn([WHOLE], 0, WHOLE_WORDS) },
});
/** Closed on the whole habit: the reply to the neutral question did not make the call, and the reveal was told. */
const wholeOnly = (spec: Point = SPEC): PointState => {
  const asked = wholeAsked(spec);
  return { ...asked, done: true, outcome: 'unaided', wholeOnly: true, turns: [...asked.turns, learner('I would still press it.'), mentor('tell', lessReveal(spec))] };
};
/** The call made at once, with its reason. */
const callFound = (): PointState => ({
  ...blank(),
  done: true,
  outcome: 'unaided',
  turns: [mentor('question', SPEC.question), learner(CALL), mentor('acknowledge', 'You chose to sign as it stands.')],
  read: { found: [spanIn([CALL], 0, KEY), spanIn([CALL], 0, WHY), null], placement: 'competent', reason: null, dropped: 0, whole: null },
});
/** The whole habit first, then the call after the neutral question. */
const callAfterQuestion = (): PointState => {
  const answers = [WHOLE, CALL];
  const asked = wholeAsked();
  return {
    ...asked,
    done: true,
    outcome: 'unaided',
    pressed: true,
    turns: [...asked.turns, learner(CALL), mentor('acknowledge', 'You chose to sign as it stands.')],
    read: { ...asked.read!, found: [spanIn(answers, 1, KEY), spanIn(answers, 1, WHY), null], placement: 'competent' },
  };
};
/** Shown after two follow-ups. */
const shown = (): PointState => ({
  ...blank(),
  done: true,
  outcome: 'shown',
  followUps: 2,
  help: ['nudge', 'nudge'],
  turns: [mentor('question', SPEC.question), learner('I am not certain.'), mentor('reveal', lessReveal(SPEC))],
  read: { found: [null, null, null], placement: null, reason: null, dropped: 0, whole: null },
});

const readList = () => screen.getByRole('list', { name: 'What this answer showed' });
const ladderList = () => screen.queryByRole('list', { name: 'Where this answer sits for this habit' });
/** The ladder's section: the element that holds its heading (it has no role of its own). */
const ladderGroup = () => screen.getByRole('heading', { name: 'Where this answer sits for this habit' }).parentElement!;
const follows = (a: Element, b: Element) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
const rowTexts = () => within(readList()).getAllByRole('listitem').map((li) => li.textContent);

/** The read card of a point, as a stage draws it, with its reasoning row opened when it has one (unless `open` is false). */
async function renderRead(point: PointState, spec: Point = SPEC, open = true) {
  const input = sessionReadInput(point, spec);
  if (!input) throw new Error('no read to show');
  const view = pointView(input);
  const r = render(
    <ReadCard view={view} card={seedContent.habit(spec.habit)} spec={spec}>
      {input.acks.length > 0 && <GotRight texts={input.acks} />}
    </ReadCard>,
  );
  const row = screen.queryByRole('button', { name: 'The reasoning behind this question' });
  if (row && open) await userEvent.setup().click(row);
  return { ...r, view };
}

/** Nothing of a closed "do less" read: no sentence above any ladder, no line of the call's ladder, no reveal, no source line, no whole-habit row. */
function expectNothingOfLess(text: string, spec: Point = SPEC) {
  for (const s of Object.values(ABOVE_LADDER)) expect(text).not.toContain(s);
  for (const levels of Object.values(LESS_LEVELS)) for (const line of Object.values(levels)) expect(text).not.toContain(line);
  for (const line of lessReveal(spec).split('\n')) expect(text).not.toContain(line);
  expect(text).not.toContain('experienced counsel');
  expect(text).not.toContain(depthSourceLine(spec.depth!));
  expect(text).not.toContain(WHOLE_ONLY_TEXT);
  expect(text).not.toContain(WHOLE_ONLY_REASON);
}

describe('the read card of a point where less is the call', () => {
  test('while the point is open nothing says less is the call', async () => {
    // Open after a miss and a follow-up: the open read, and nothing else.
    const missed: PointState = {
      ...blank(),
      followUps: 1,
      help: ['nudge'],
      turns: [mentor('question', SPEC.question), learner('I am not certain what matters here yet.'), mentor('nudge', 'A follow-up.')],
      read: { found: [null, null, null], placement: null, reason: null, dropped: 0, whole: null },
    };
    const { container, view, unmount } = await renderRead(missed);
    expect(view.less).toBeNull();
    expect(view.whole).toBeNull();
    expect(screen.getByText('0 of 3 found')).toBeInTheDocument();
    expect(rowTexts()).toEqual(['Three more things to find']);
    expect(ladderList()).toBeNull();
    expectNothingOfLess(container.textContent ?? '');
    unmount();

    // A read input that carries the whole habit and the call's kind is still drawn as an open point while it is open.
    const asOpen = sessionReadInput(wholeOnly(), SPEC)!;
    const open = pointView({ ...asOpen, closed: false });
    expect(open.less).toBeNull();
    expect(open.whole).toBeNull();
    expect(open.rows).toEqual([{ kind: 'open', remaining: 3 }]);
    const again = render(<ReadCard view={open} card={CARD} spec={SPEC} />);
    expectNothingOfLess(again.container.textContent ?? '');
  });

  test('a whole-habit answer shows the sentence above the ladder, the card\'s ladder at Competent at most, and the row for the full habit with the learner\'s words', async () => {
    const { container } = await renderRead(wholeOnly());
    const text = container.textContent ?? '';
    const list = ladderList()!;
    // The sentence is a paragraph inside the section the ladder's heading names, before the list: read in order, once.
    const above = screen.getByText(ABOVE_LADDER.concede);
    expect(above.tagName).toBe('P');
    expect(ladderGroup()).toContainElement(above);
    expect(ladderGroup()).toContainElement(list);
    expect(follows(above, list)).toBe(true);
    expect(list).not.toHaveAttribute('aria-describedby');
    expect(list).toHaveAccessibleName('Where this answer sits for this habit');
    // The card's own levels, placed at Competent, and the device's reason.
    for (const line of Object.values(CARD.levels)) expect(within(list).getByText(line)).toBeInTheDocument();
    for (const line of Object.values(LESS_LEVELS.concede)) expect(text).not.toContain(line);
    expect(list.querySelector('[aria-current]')!.textContent).toContain('Competent');
    expect(screen.getByText(WHOLE_ONLY_REASON)).toBeInTheDocument();
    // Every unfound row was told; the full habit is one row more, with the learner's words.
    expect(rowTexts()).toEqual([
      `${NOTICES[0].label}Shown to you`,
      `${NOTICES[1].label}Shown to you`,
      `${NOTICES[2].label}Shown to you`,
      `${WHOLE_ONLY_TEXT}${WHOLE_WORDS}`,
    ]);
    expect(within(readList()).getAllByRole('listitem')[3].querySelector('q')!.textContent).toBe(WHOLE_WORDS);
    // No "what an expert adds"; the reasoning row holds the reveal of the call, never the card's reasoning; whose call it is
    // is one muted line under the ladder's reason.
    expect(screen.queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    expect(text).not.toContain(CRIT.reasoning);
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === lessReveal(SPEC))).toBeInTheDocument();
    const source = screen.getByText(depthSourceLine(SPEC.depth!));
    expect(depthSourceLine(SPEC.depth!)).toBe("This call is the expert's own.");
    expect(ladderGroup()).toContainElement(source);
    expect(follows(screen.getByText(WHOLE_ONLY_REASON), source)).toBe(true);
    expect(source).toHaveStyle({ color: 'var(--muted)' });
  });

  test('an answer that makes the call shows the ladder of the call and no sentence above it', async () => {
    const first = await renderRead(callFound());
    const list = ladderList()!;
    for (const line of Object.values(LESS_LEVELS.concede)) expect(within(list).getByText(line)).toBeInTheDocument();
    for (const line of Object.values(CARD.levels)) expect(first.container.textContent).not.toContain(line);
    for (const s of Object.values(ABOVE_LADDER)) expect(first.container.textContent).not.toContain(s);
    expect(list).not.toHaveAttribute('aria-describedby');
    expect(list.querySelector('[aria-current]')!.textContent).toContain('Competent');
    expect(first.container.textContent).not.toContain(WHOLE_ONLY_TEXT);
    expect(screen.queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    expect(screen.getByText(depthSourceLine(SPEC.depth!))).toBeInTheDocument();
    expect(rowTexts().slice(-1)).toEqual([`${NOTICES[2].label}Not yet`]);
    first.unmount();

    // After the whole habit and the neutral question: the call's ladder, the device's reason, and the whole habit's row still there.
    const after = await renderRead(callAfterQuestion());
    for (const line of Object.values(LESS_LEVELS.concede)) expect(within(ladderList()!).getByText(line)).toBeInTheDocument();
    for (const s of Object.values(ABOVE_LADDER)) expect(after.container.textContent).not.toContain(s);
    expect(screen.getByText(AFTER_QUESTION_REASON)).toBeInTheDocument();
    expect(rowTexts().at(-1)).toBe(`${WHOLE_ONLY_TEXT}${WHOLE_WORDS}`);
    expect(screen.getByText('2 of 3 found')).toBeInTheDocument();
  });

  test('a shown point reads as any shown point, with the reveal of the call below', async () => {
    const { container } = await renderRead(shown());
    for (const line of Object.values(CARD.levels)) expect(within(ladderList()!).getByText(line)).toBeInTheDocument();
    expect(screen.getByText('Not placed. Open to practice again.')).toBeInTheDocument();
    for (const s of Object.values(ABOVE_LADDER)) expect(container.textContent).not.toContain(s);
    expect(rowTexts().every((t) => t!.endsWith('Shown to you'))).toBe(true);
    expect(container.textContent).not.toContain(WHOLE_ONLY_TEXT);
    expect(screen.queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === lessReveal(SPEC))).toBeInTheDocument();
    expect(screen.getByText(depthSourceLine(SPEC.depth!))).toBeInTheDocument();
  });

  test.each(['lightly', 'concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const)('each kind shows its own sentence above the ladder (%s)', async (kind) => {
    const sc = lessScenario(kind);
    const spec = sc.points[0];
    const whole = await renderRead(wholeOnly(spec), spec);
    expect(screen.getByText(ABOVE_LADDER[kind])).toBeInTheDocument();
    for (const [k, s] of Object.entries(ABOVE_LADDER)) if (k !== kind) expect(whole.container.textContent).not.toContain(s);
    whole.unmount();
    const call: PointState = { ...callFound(), turns: [mentor('question', spec.question), ...callFound().turns.slice(1)] };
    const made = await renderRead(call, spec);
    expect(within(ladderList()!).getByText(LESS_LEVELS[kind].expert)).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.tagName === 'P' && el.textContent === lessReveal(spec))).toBeInTheDocument();
    made.unmount();
  });

  test('a point resting on a model\'s statement says so beside the call, without the reasoning row being opened', async () => {
    const sc = lessScenario('lightly', { call: 'model', detail: 'model' });
    const spec = sc.points[0];
    const line = 'An AI model drafted this call. The expert has not reviewed it.';
    expect(depthSourceLine(spec.depth!)).toBe(line);
    const call: PointState = { ...callFound(), turns: [mentor('question', spec.question), ...callFound().turns.slice(1)] };
    for (const point of [wholeOnly(spec), call, shown()]) {
      const { unmount, view } = await renderRead(point, spec, false);
      expect(screen.getByRole('button', { name: 'The reasoning behind this question' })).toHaveAttribute('aria-expanded', 'false');
      // In the ladder's section, its last line, under the reason (or the unplaced line).
      const source = screen.getByText(line);
      const section = ladderGroup();
      expect(section).toContainElement(source);
      expect(section.lastElementChild).toBe(source);
      expect(follows(ladderList()!, source)).toBe(true);
      expect(follows(screen.getByText(view.reason ?? 'Not placed. Open to practice again.'), source)).toBe(true);
      expect(source).toHaveStyle({ color: 'var(--muted)' });
      unmount();
    }
    // Placed by a model: said too.
    const placed = lessScenario('concede', { placed: true }).points[0];
    const { unmount } = await renderRead(wholeOnly(placed), placed, false);
    expect(screen.getByText("This call is the expert's own. An AI model matched it to this habit.")).toBeInTheDocument();
    unmount();
  });

  test('a ladder on a point with no depth has the markup it had', async () => {
    const plain: Point = { ...SPEC, depth: undefined };
    for (const point of [callFound(), shown()]) {
      const { unmount } = await renderRead(point, plain, false);
      const heading = screen.getByRole('heading', { name: 'Where this answer sits for this habit' });
      const wrapper = heading.parentElement!;
      expect(wrapper.tagName).toBe('DIV');
      expect(wrapper).not.toHaveAttribute('role');
      expect(wrapper).not.toHaveAttribute('aria-labelledby');
      expect(screen.queryByRole('group')).toBeNull();
      const list = ladderList()!;
      expect(list.parentElement).toBe(wrapper);
      expect(list).toHaveAttribute('aria-labelledby', heading.id);
      expect(list).not.toHaveAttribute('aria-describedby');
      expect(list).toHaveAccessibleName('Where this answer sits for this habit');
      unmount();
    }
  });

  test('the source line is on the page once', async () => {
    for (const point of [wholeOnly(), callFound(), shown()]) {
      const { unmount } = await renderRead(point);
      expect(screen.getByRole('button', { name: 'The reasoning behind this question' })).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getAllByText(depthSourceLine(SPEC.depth!))).toHaveLength(1);
      unmount();
    }
  });

  test('on a point where less was the call the reasoning row shows no pitfalls', async () => {
    expect(CARD.pitfalls.length).toBeGreaterThan(0);
    for (const point of [wholeOnly(), callFound(), shown()]) {
      const { container, unmount } = await renderRead(point);
      expect(screen.queryByRole('heading', { name: 'Pitfalls' })).toBeNull();
      for (const p of CARD.pitfalls) {
        expect(container.textContent).not.toContain(p.sign);
        expect(container.textContent).not.toContain(p.remedy);
      }
      // What it practices and the key ideas stay.
      expect(screen.getByRole('heading', { name: 'What this point practices' })).toBeInTheDocument();
      expect(screen.getByText(CRIT.statement)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Key ideas' })).toBeInTheDocument();
      for (const k of CARD.key_ideas) expect(screen.getByText(k)).toBeInTheDocument();
      unmount();
    }
  });

  test('on any other point it shows what it showed', async () => {
    // The same point, the same states, with no depth: the scenario's answer, key ideas and pitfalls, and no source line.
    const plain: Point = { ...SPEC, depth: undefined };
    for (const point of [callFound(), shown()]) {
      const { container, unmount } = await renderRead(point, plain);
      expect(screen.getByRole('heading', { name: 'Pitfalls' })).toBeInTheDocument();
      for (const p of CARD.pitfalls) {
        expect(screen.getByText(p.sign)).toBeInTheDocument();
        expect(screen.getByText(p.remedy)).toBeInTheDocument();
      }
      expect(screen.getByRole('heading', { name: 'Key ideas' })).toBeInTheDocument();
      expect(screen.getByText(plain.reveal)).toBeInTheDocument();
      expect(container.textContent).not.toContain(depthSourceLine(SPEC.depth!));
      unmount();
    }
  });

  test('the count stays out of three', async () => {
    // One of the three found earlier, then the whole habit: one row more, outside the count.
    const answers = [`${WHY} matters. ${WHOLE}`];
    const point: PointState = {
      ...wholeOnly(),
      turns: [mentor('question', SPEC.question), learner(answers[0]), mentor('acknowledge', ACK), mentor('press', WORTH_PRESSING), learner('Still.'), mentor('tell', lessReveal(SPEC))],
      read: { found: [null, spanIn(answers, 0, WHY), null], placement: 'expert', reason: null, dropped: 0, whole: spanIn(answers, 0, WHOLE_WORDS) },
    };
    const { view } = await renderRead(point);
    expect(view.count).toBe('1 of 3 found');
    expect(screen.getByText('1 of 3 found')).toBeInTheDocument();
    expect(rowTexts()).toHaveLength(4);
    expect(rowTexts().filter((t) => t!.includes(WHOLE_ONLY_TEXT))).toHaveLength(1);
    // The whole habit's row carries no number and its words are not marked as a tick.
    const row = within(readList()).getAllByRole('listitem')[3];
    expect(row.querySelector('[data-n]')).toBeNull();
    expect(view.marks.flatMap((m) => m.numbers)).toEqual([1]);
  });

  test('the panel says the full habit was done, and where it was placed; every other ending keeps its text', () => {
    const base = startSession(SC, 'guided', 1, 'x');
    const c = seedContent.withScenarios([SC]);
    const status = (points: PointState[], current = 2) => panelRows({ ...base, stage: 'analyse', points, current }, c).map((r) => r.status);
    const rest = [{ ...blank(), done: true, outcome: 'shown' as const, followUps: 2 as const }, blank()];
    expect(status([wholeOnly(), ...rest])[0]).toBe(`${WHOLE_ONLY_TEXT} · Competent`);
    expect(WHOLE_ONLY_TEXT).toBe('Did the full habit');
    expect(status([callFound(), ...rest])[0]).toBe('Found unaided · Competent');
    expect(status([callAfterQuestion(), ...rest])[0]).toBe('Found, one further question · Competent');
    expect(status([shown(), ...rest])[0]).toBe('Shown · Open to practice again');
    expect(status([wholeAsked(), blank(), blank()], 0)[0]).toBe('In progress, 0 of 3 found');
  });
});

describe('a point where less is the call, on the session screen', () => {
  const c = seedContent.withScenarios([SC]);
  const FACT = SC.facts.find((f) => f.id === 'f-who')!;
  beforeEach(async () => {
    await freshStore();
    await store.saveScenario(SC);
  });
  const at0 = (point: PointState): SessionState => {
    const st = openPoint(toAnalyse(startSession(SC, 'guided', 1, 'sess'), 2), c, 3);
    return { ...st, points: st.points.map((p, i) => (i === 0 ? point : p)) };
  };
  const readCard = () => screen.getByRole('region', { name: "The mentor's read" });

  test('while the neutral question is open the page says nothing about whether less was the call', async () => {
    const asked = wholeAsked();
    const { view } = await mount(at0(asked));
    // The open read, as before the question: the count, and what is left as a number of open rows.
    expect(within(readCard()).getByText('0 of 3 found')).toBeInTheDocument();
    expect(rowTexts()).toEqual(['Three more things to find']);
    expect(ladderList()).toBeNull();
    // The question is the mentor's, and there is somewhere to answer it.
    const q = screen.getByText(WORTH_PRESSING);
    expect(q).toHaveAttribute('data-speaker', 'mentor');
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toBeEnabled();
    expectNothingOfLess(view.container.textContent ?? '');
    expect(within(screen.getByRole('list', { name: 'This session' })).getAllByRole('listitem')[0].textContent).toContain('In progress, 0 of 3 found');
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
  });

  test('while the neutral question is open on a point pressed in full the page says nothing about it either', async () => {
    const st = openPoint(toAnalyse(startSession(SC, 'guided', 1, 'sess'), 2), c, 3);
    const typed = 'Friday is the quarter end, so the date belongs to the sales target.';
    const credited: PointState = {
      ...blank(),
      asked: true,
      turns: [mentor('question', SC.points[1].question), learner(typed), mentor('acknowledge', 'You tied Friday to the quarter end.'), mentor('press', WORTH_PRESSING)],
      read: { found: [spanIn([typed], 0, 'Friday is the quarter end'), null, null], placement: 'expert', reason: null, dropped: 0 },
    };
    const shownFirst: PointState = { ...blank(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'] };
    const { view } = await mount({ ...st, current: 1, points: [shownFirst, credited, st.points[2]] });
    expect(screen.getByText(WORTH_PRESSING)).toHaveAttribute('data-speaker', 'mentor');
    expect(within(readCard()).getByText('1 of 3 found')).toBeInTheDocument();
    expect(ladderList()).toBeNull();
    expect(view.container.textContent).not.toContain(fullHere(SC.points[1]));
  });

  test("the colleague's turn is drawn as the colleague's", async () => {
    // Given before the neutral question, and as the first follow-up after a miss.
    const before = wholeAsked();
    before.turns = [...before.turns.slice(0, 3), { role: 'colleague', text: FACT.text }, before.turns[3]];
    const asFollowUp: PointState = {
      ...blank(),
      followUps: 1,
      help: ['nudge'],
      factGiven: true,
      turns: [mentor('question', SPEC.question), learner('I am not certain what matters here yet.'), { role: 'colleague', text: FACT.text }, mentor('nudge', SPEC.question)],
      read: { found: [null, null, null], placement: null, reason: null, dropped: 0, whole: null },
    };
    for (const point of [{ ...before, factGiven: true as const }, asFollowUp]) {
      const { view } = await mount(at0(point));
      const line = view.container.querySelector('[data-speaker="colleague"]')!;
      expect(line).not.toBeNull();
      expect(line.textContent).toBe(`${SC.ask.name} (simulated)${FACT.text}`);
      for (const bubble of view.container.querySelectorAll('[data-speaker="learner"]')) expect(bubble.textContent).not.toContain(FACT.text);
      // In the order it was said: after the learner's answer, before the mentor's question that follows it.
      const answer = screen.getByText(point === asFollowUp ? 'I am not certain what matters here yet.' : WHOLE);
      expect(answer.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      const next = point === asFollowUp ? screen.getAllByText(SPEC.question).at(-1)! : screen.getByText(WORTH_PRESSING);
      expect(line.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      view.unmount();
    }
  });

  test('a closed point shows its read on the stage as the read card does, and its reveal as the mentor\'s', async () => {
    const { view } = await mount(at0(wholeOnly()));
    const card = readCard();
    expect(within(card).getByText(ABOVE_LADDER.concede)).toBeInTheDocument();
    expect(within(card).getByText(WHOLE_ONLY_REASON)).toBeInTheDocument();
    expect(within(card).queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    const told = [...view.container.querySelectorAll('[data-speaker="mentor"]')].find((e) => e.textContent === lessReveal(SPEC));
    expect(told).toBeDefined();
    expect(within(screen.getByRole('list', { name: 'This session' })).getAllByRole('listitem')[0].textContent).toContain(`${WHOLE_ONLY_TEXT} · Competent`);
  });

  test('a point pressed in full that was asked the neutral question closes with the mentor\'s line, and its read is what it would be without the question', async () => {
    const st = openPoint(toAnalyse(startSession(SC, 'guided', 1, 'sess'), 2), c, 3);
    const typed = 'Friday is the quarter end, so the date belongs to the sales target.';
    const tell = fullHere(SC.points[1]);
    const closed: PointState = {
      ...blank(),
      asked: true,
      done: true,
      outcome: 'unaided',
      turns: [mentor('question', SC.points[1].question), learner(typed), mentor('acknowledge', 'You tied Friday to the quarter end.'), mentor('press', WORTH_PRESSING), learner('Hard, it is the quarter.'), mentor('tell', `You weighed holding back here. ${tell}`)],
      read: { found: [spanIn([typed], 0, 'Friday is the quarter end'), null, null], placement: 'expert', reason: null, dropped: 0 },
    };
    const shownFirst: PointState = { ...blank(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'] };
    const { view } = await mount({ ...st, current: 1, points: [shownFirst, closed, st.points[2]] });
    const line = [...view.container.querySelectorAll('[data-speaker="mentor"]')].find((e) => e.textContent === `You weighed holding back here. ${tell}`);
    expect(line).toBeDefined();
    view.unmount();
    // The same read card as the point would have without the question.
    const spec = SC.points[1];
    const plain = { ...spec, ask: undefined };
    const { asked: _a, ...without } = closed;
    const a = await renderRead(closed, spec);
    const withText = a.container.textContent;
    a.unmount();
    // Every turn kept, the reply included: only the question's mark and the point's `ask` are taken away.
    const b = await renderRead(without, plain);
    expect(withText).toBe(b.container.textContent);
  });

  test('Read Back shows the same as the stage', async () => {
    const reflect: SessionState = { ...at0(wholeOnly()), stage: 'reflect', narrative: null, current: 2 };
    reflect.points = [wholeOnly(), callFound() as PointState, { ...blank(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'] }];
    // Point 1 is credited on a read of its own notices.
    reflect.points[1] = { ...callFound(), turns: [mentor('question', SC.points[1].question), learner(CALL)], read: { found: [spanIn([CALL], 0, KEY), null, null], placement: 'expert', reason: null, dropped: 0 } };
    expect(readBackRows(reflect, c)[0].ended).toBe(WHOLE_ONLY_TEXT);
    expect(readBackRows(reflect, c)[0].words).toBe(WHOLE_WORDS);
    const { user } = await mount(reflect);
    const table = screen.getByRole('table', { name: 'Your session, read back' });
    const first = within(table).getAllByRole('row')[1];
    expect(first.textContent).toContain(WHOLE_ONLY_TEXT);
    expect(first.textContent).toContain('Competent');
    await user.click(within(table).getAllByRole('button', { name: /^Show the read for / })[0]);
    const read = screen.getAllByRole('region').find((r) => r.getAttribute('aria-label')?.startsWith("The mentor's read for "))!;
    expect(within(read).getByText(ABOVE_LADDER.concede)).toBeInTheDocument();
    expect(within(read).getByText(WHOLE_ONLY_REASON)).toBeInTheDocument();
    expect(within(read).queryByRole('region', { name: 'What an expert adds' })).toBeNull();
    expect(within(within(read).getByRole('list', { name: 'What this answer showed' })).getAllByRole('listitem').at(-1)!.textContent).toBe(`${WHOLE_ONLY_TEXT}${WHOLE_WORDS}`);
    await user.click(within(read).getByRole('button', { name: 'The reasoning behind this question' }));
    expect(within(read).getByText(depthSourceLine(SPEC.depth!))).toBeInTheDocument();
  });
});
