import type { Content } from '@/content/load';
import type { Card, Level, TopicCard } from '@/content/schema';
import type { Help, Outcome, PointState, SessionState } from '@/engine/session';
import { DEFAULT_SETTINGS, type LevelEvent, type Settings } from '@/store/db';
import { testContent } from '@/test-content';
import { adjustment, glossaryOn, glossTerms, withLevel } from './levels';

const LEVELS: Level[] = ['guided', 'supported', 'independent'];

describe('adjusting the level', () => {
  /** The time every level event in these tests is made at; sessions are finished before it unless told otherwise. */
  const CHANGE_AT = 1_000_000;
  let clock = 0;
  let n = 0;
  beforeEach(() => {
    clock = 0;
    n = 0;
  });
  const point = (outcome: Outcome | null, help: Help[] = [], drifted?: number[]): PointState =>
    ({ followUps: 0, help, outcome, done: outcome !== null, pending: false, turns: [], ...(drifted ? { drifted } : {}) }) as PointState;
  /** A finished session of these points, finished after every session made before it. */
  const session = (points: PointState[], at = ++clock): SessionState => {
    clock = Math.max(clock, at);
    return { id: `s${++n}`, scenarioId: 'x', level: 'supported', stage: 'done', points, updatedAt: at } as unknown as SessionState;
  };
  /** `k` of `of` points shown, the rest unaided. */
  const shown = (k: number, of: number, at?: number) =>
    session(Array.from({ length: of }, (_, i) => point(i < k ? 'shown' : 'unaided')), at);
  /** Every point practised: unaided, one nudge, and a smaller question drift chose in place of the nudge. */
  const little = (at?: number) => session([point('unaided'), point('with_help', ['nudge']), point('with_help', ['smaller'], [0])], at);
  const event = (why: LevelEvent['why'], at = CHANGE_AT): LevelEvent => ({ at, from: 'guided', to: 'supported', why, seen: true });
  const at = (level: Level, levelHistory: LevelEvent[] = [], lessDeclined: string | null = null) => ({ level, levelHistory, lessDeclined });

  test('more than half shown in two sessions running raises support by one level, once', () => {
    expect(adjustment([shown(2, 3), shown(2, 3)], at('supported'))).toEqual({ kind: 'raise', to: 'guided' });
    expect(adjustment([shown(2, 3), shown(2, 3)], at('supported', [event('raised')]))).toBeNull(); // the window restarts at the change
    expect(adjustment([shown(3, 3), shown(3, 3)], at('independent'))).toEqual({ kind: 'raise', to: 'supported' });
    // After a change, the window needs two new sessions of its own: one is not enough, two are.
    const before = [shown(2, 3), shown(2, 3)];
    const one = shown(2, 3, CHANGE_AT + 1);
    expect(adjustment([...before, one], at('supported', [event('raised')]))).toBeNull();
    expect(adjustment([...before, one, shown(2, 3, CHANGE_AT + 2)], at('supported', [event('raised')]))).toEqual({ kind: 'raise', to: 'guided' });
    // Any change of level restarts it, a choice too.
    expect(adjustment(before, at('supported', [event('chosen')]))).toBeNull();
  });

  test('exactly half shown does not raise', () => {
    expect(adjustment([shown(2, 4), shown(2, 4)], at('supported'))).toBeNull();
    expect(adjustment([shown(3, 4), shown(2, 4)], at('supported'))).toBeNull();
    expect(adjustment([shown(3, 5), shown(3, 5)], at('supported'))).toEqual({ kind: 'raise', to: 'guided' });
  });

  test('one such session, or two with a different one between them, does nothing', () => {
    expect(adjustment([shown(2, 3)], at('supported'))).toBeNull();
    expect(adjustment([shown(2, 3), shown(0, 3), shown(2, 3)], at('supported'))).toBeNull();
    expect(adjustment([little()], at('guided'))).toBeNull();
    expect(adjustment([little(), shown(2, 3), little()], at('guided'))).toBeNull();
    // The newest two are what count, by when they finished, whatever order they are handed in.
    const [a, b, c] = [shown(2, 3), shown(2, 3), shown(0, 3)];
    expect(adjustment([c, a, b], at('supported'))).toBeNull();
  });

  test("every point unaided or with one nudge in two sessions running offers less, and only the learner's yes changes the level", () => {
    expect(adjustment([little(), little()], at('guided'))).toEqual({ kind: 'offer_less', to: 'supported' });
    expect(adjustment([little(), little()], at('supported'))).toEqual({ kind: 'offer_less', to: 'independent' });
    // One smaller question (not drift's), or two nudges, is more than little help.
    expect(adjustment([little(), session([point('unaided'), point('with_help', ['smaller'])])], at('guided'))).toBeNull();
    expect(adjustment([little(), session([point('unaided'), point('with_help', ['nudge', 'nudge'])])], at('guided'))).toBeNull();
    expect(adjustment([little(), session([point('unaided'), point('shown', ['nudge', 'smaller'])])], at('guided'))).toBeNull();
  });

  test('help asked for that only handed over facts counts as the help it was asked as (finding (e))', () => {
    const handed = (asked: Help[], help: Help[] = []): PointState => ({ ...point('with_help', help), handedHelp: asked });
    // One nudge asked for is little help, as a nudge said is.
    expect(adjustment([little(), session([point('unaided'), handed(['nudge'])])], at('guided'))).toEqual({ kind: 'offer_less', to: 'supported' });
    // A nudge asked for and one said is more than little help. So is a 'smaller' in handedHelp: the device now records each such
    // press as a nudge (M-6), but one stored by the build before is read as it says.
    expect(adjustment([little(), session([point('unaided'), handed(['smaller'])])], at('guided'))).toBeNull();
    expect(adjustment([little(), session([point('unaided'), handed(['nudge'], ['nudge'])])], at('guided'))).toBeNull();
  });

  test('a declined offer is not made again until another session finishes', () => {
    const run = [little(), little()];
    const declined = at('guided', [], run[1].id);
    expect(adjustment(run, declined)).toBeNull();
    // Declined at an older session: the offer stands.
    expect(adjustment(run, at('guided', [], run[0].id))).toEqual({ kind: 'offer_less', to: 'supported' });
    expect(adjustment([...run, little()], declined)).toEqual({ kind: 'offer_less', to: 'supported' });
    // A declined offer never holds back a raise.
    expect(adjustment([...run, shown(2, 3), shown(2, 3)], at('supported', [], run[1].id))).toEqual({ kind: 'raise', to: 'guided' });
  });

  test('guided is never raised and independent is never offered less', () => {
    expect(adjustment([shown(3, 3), shown(3, 3)], at('guided'))).toBeNull();
    expect(adjustment([little(), little()], at('independent'))).toBeNull();
  });

  test('sessions stored before M2 count toward adjustment by their outcomes alone', () => {
    // Points with no drifted field and sessions with no field newer than M1's: outcome and help decide.
    const old = (outcomes: Outcome[], help: Help[][] = []) =>
      ({ id: `old${++n}`, scenarioId: 'x', stage: 'done', updatedAt: ++clock, points: outcomes.map((o, i) => ({ outcome: o, help: help[i] ?? [], done: true })) }) as unknown as SessionState;
    expect(adjustment([old(['shown', 'shown', 'unaided']), old(['shown', 'shown'])], at('supported'))).toEqual({ kind: 'raise', to: 'guided' });
    expect(adjustment([old(['unaided', 'with_help'], [[], ['nudge']]), old(['unaided'])], at('guided'))).toEqual({ kind: 'offer_less', to: 'supported' });
    expect(adjustment([old(['unaided', 'with_help'], [[], ['smaller']]), old(['unaided'])], at('guided'))).toBeNull();
  });

  test('a point with no outcome counts toward neither, and a session with no outcome at all counts toward nothing', () => {
    // Two of three counted points shown: a raise, though two more points have no outcome.
    const shownWithOpen = () => session([point('shown'), point('shown'), point('unaided'), point(null), point(null)]);
    expect(adjustment([shownWithOpen(), shownWithOpen()], at('supported'))).toEqual({ kind: 'raise', to: 'guided' });
    // Every counted point practised: the offer, though one point has no outcome.
    const littleWithOpen = () => session([point('unaided'), point('with_help', ['nudge']), point(null)]);
    expect(adjustment([littleWithOpen(), littleWithOpen()], at('guided'))).toEqual({ kind: 'offer_less', to: 'supported' });
    // Nothing counted in one of the two: neither.
    const open = () => session([point(null), point(null)]);
    expect(adjustment([shown(3, 3), open()], at('supported'))).toBeNull();
    expect(adjustment([little(), open()], at('guided'))).toBeNull();
    expect(adjustment([little(), session([])], at('guided'))).toBeNull();
  });

  test('withLevel records each change with its reason; only a raise waits to be seen', () => {
    const s: Settings = { ...DEFAULT_SETTINGS, level: 'supported', levelHistory: [event('chosen', 5)] };
    expect(withLevel(s, 'guided', 'raised', 9)).toEqual({
      level: 'guided',
      levelHistory: [event('chosen', 5), { at: 9, from: 'supported', to: 'guided', why: 'raised', seen: false }],
    });
    expect(withLevel(s, 'independent', 'accepted_less', 9).levelHistory.at(-1)).toEqual({ at: 9, from: 'supported', to: 'independent', why: 'accepted_less', seen: true });
    expect(withLevel(s, 'guided', 'chosen', 9).levelHistory.at(-1)).toEqual({ at: 9, from: 'supported', to: 'guided', why: 'chosen', seen: true });
    // The settings handed in are not changed.
    expect(s.levelHistory).toHaveLength(1);
  });
});

describe('the glossary follows the level until the learner chooses', () => {
  test('with no choice: on at guided and supported, off at independent', () => {
    expect(LEVELS.map((l) => glossaryOn({ glossaryChoice: null }, l))).toEqual([true, true, false]);
  });
  test('a choice wins both ways, at every level', () => {
    for (const l of LEVELS) {
      expect(glossaryOn({ glossaryChoice: true }, l)).toBe(true);
      expect(glossaryOn({ glossaryChoice: false }, l)).toBe(false);
    }
  });
});

/** An invented topic card holding only a glossary; the rest is filler the schema asks for. */
const topic = (id: string, glossary: TopicCard['glossary']): TopicCard => ({
  id,
  kind: 'topic',
  name: `Topic ${id}`,
  what_it_is: 'What it is.',
  why_business_cares: 'Why it matters.',
  usual_positions: ['One.', 'Two.'],
  what_to_ask: ['One?', 'Two?'],
  pitfalls: [{ sign: 'A sign.', remedy: 'A remedy.' }],
  check_questions: ['A check?'],
  glossary,
  links: { works_with: [] },
  provenance: { origin: 'model_drafted', reviewed: false, source_skill: 'draft' },
});

const contentOf = (cards: Card[]): Pick<Content, 'card'> => ({
  card(id) {
    const c = cards.find((x) => x.id === id);
    if (!c) throw new Error(`No card with id ${id}`);
    return c;
  },
});

describe('glossTerms', () => {
  test("every term of the scenario's topic cards, longest first", () => {
    const c = contentOf([
      topic('a', [{ term: 'Gizmo', meaning: 'A small device.' }, { term: 'Widget cover', meaning: 'A lid for a widget.' }]),
      topic('b', [{ term: 'Sprocket', meaning: 'A toothed wheel.' }]),
    ]);
    const terms = glossTerms(c, { topics: ['a', 'b'] });
    expect(terms.map((t) => t.term)).toEqual(['Widget cover', 'Sprocket', 'Gizmo']);
    expect(terms.find((t) => t.term === 'Sprocket')!.meaning).toBe('A toothed wheel.');
    // Never shorter after longer.
    for (let i = 1; i < terms.length; i++) expect(terms[i].term.length).toBeLessThanOrEqual(terms[i - 1].term.length);
  });

  test('a term two cards define is listed once, with the first card\'s meaning, whatever its case', () => {
    const c = contentOf([
      topic('a', [{ term: 'Gizmo', meaning: 'First meaning.' }]),
      topic('b', [{ term: 'gizmo', meaning: 'Second meaning.' }, { term: 'Sprocket', meaning: 'A toothed wheel.' }]),
    ]);
    const terms = glossTerms(c, { topics: ['a', 'b'] });
    expect(terms.filter((t) => t.term.toLowerCase() === 'gizmo')).toEqual([{ term: 'Gizmo', meaning: 'First meaning.' }]);
    expect(terms).toHaveLength(2);
  });

  test('only topic cards the scenario names; no topic, no terms; an id with no card adds nothing', () => {
    const c = contentOf([topic('a', [{ term: 'Gizmo', meaning: 'A small device.' }]), topic('b', [{ term: 'Sprocket', meaning: 'A toothed wheel.' }])]);
    expect(glossTerms(c, { topics: ['b'] }).map((t) => t.term)).toEqual(['Sprocket']);
    expect(glossTerms(c, { topics: [] })).toEqual([]);
    expect(glossTerms(c, { topics: ['missing', 'a'] }).map((t) => t.term)).toEqual(['Gizmo']);
  });

  test("a habit card named among the topics adds nothing: only a topic card's glossary is read", () => {
    const content = testContent();
    const habitId = content.scenario('friday-signature').points[0].habit;
    expect(glossTerms(content, { topics: [habitId] })).toEqual([]);
  });

  test("the test scenario's terms are its topic card's", () => {
    const content = testContent();
    const s = content.scenario('friday-signature');
    const card = content.card(s.topics[0]) as TopicCard;
    expect(new Set(glossTerms(content, s).map((t) => t.term))).toEqual(new Set(card.glossary.map((g) => g.term)));
  });
});
