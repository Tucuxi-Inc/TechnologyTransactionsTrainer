// The facts a written point relies on, and the colleague giving the ones the learner did not ask for (Task 20's real run, rulings
// R-T20-1 and R-T20-2): a point whose notices and reveal rest on facts nobody asked for is given them free, and only the deciding fact
// costs a follow-up. Made-up content on the frozen test scenario only.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { lessScenario } from '@/engine/fixtures/less-scenario';
import { nextPoint, nextStep, openPoint, pressHelp, pressUnsure, submitAnswer } from '@/engine/analyse';
import { practised } from '@/engine/progress';
import { WORTH_PRESSING } from '@/engine/less-point';
import { reliedOn, RELIES_WORDS_MIN, withRelied } from '@/engine/generate-checks';
import { adviseFactsDue, factsDue, giveBeforeAdvise, givenFacts, startSession, toAnalyse, type PointState, type SessionState } from '@/engine/session';
import { routeCell, routeTable } from '@/engine/reflect';
import { submitDraft } from '@/engine/advise';
import { ScriptedProvider } from '@/provider/scripted';

const content = testContent();
/** Reflect's line for a fact given before Advise, as the screen passes it (copy batch 2, B5). */
const BEFORE = 'Not asked. {name} gave it before Advise.';

/** The written Friday scenario with what its points and good points rely on set by hand. */
function relying(points: (string[] | undefined)[], advise?: string[]): Scenario {
  const base = writtenScenario('g-relied');
  return ScenarioSchema.parse({
    ...base,
    points: base.points.map((p, i) => (points[i] === undefined ? p : { ...p, relies: points[i] })),
    advise: { ...base.advise, ...(advise ? { relies: advise } : {}) },
  });
}
const factOf = (sc: Scenario, id: string) => sc.facts.find((f) => f.id === id)!;
const at = (sc: Scenario, asked: SessionState['asked'] = [], current = 0): SessionState => {
  const c = content.withScenarios([sc]);
  const st = openPoint(toAnalyse({ ...startSession(sc, 'guided', 1, 'sess'), asked }, 2), c, 3);
  return current === 0 ? st : { ...st, current };
};
const colleague = (st: SessionState, i = 0) => st.points[i].turns.filter((t) => t.role === 'colleague').map((t) => t.text);
const MISS = { specifics: [0, 1, 2].map(() => ({ shown: false, quote: '' })), gap: 'missing_idea', touched: [], placement: 'novice' };

describe('reliedOn: the facts a written text relies on', () => {
  const s = {
    title: 'Partnership: Echo',
    ask: { name: 'Dana', role: 'Sales lead', text: 'Can we sign the partnership with Echo this week?' },
    brief: 'You are counsel at Larkspur. Echo wants a partnership on pricing.',
    facts: [
      { id: 'f-who', word: 'who' as const, text: "Echo's chief financial officer is pushing for fixed pricing and exclusivity.", matters: 'yes' as const, why: '', who_knows: '' },
      { id: 'f-what', word: 'what' as const, text: 'Echo asks for an eighteen-month exclusivity across Northern markets.', matters: 'most' as const, why: '', who_knows: '' },
      { id: 'f-how', word: 'how' as const, text: 'Larkspur prices on a sliding scale; a fixed price would cost about 12% of margin.', matters: 'yes' as const, why: '', who_knows: '' },
    ],
  };

  test(`a text holding ${RELIES_WORDS_MIN} of a fact's own words relies on it; one word alone does not`, () => {
    expect(reliedOn(['The chief officer wants this settled.'], s)).toEqual(['f-who']);
    expect(reliedOn(['The officer wants this settled.'], s)).toEqual([]);
  });

  test('a word another fact holds, or the told text holds, is no fact\'s own', () => {
    // "exclusivity" and "fixed" stand in two facts; "pricing" and "partnership" in the brief.
    expect(reliedOn(['The exclusivity is fixed, and pricing matters for the partnership.'], s)).toEqual([]);
    // "Larkspur" is the brief's: with "prices", one word of the fact's own.
    expect(reliedOn(['Larkspur prices it.'], s)).toEqual([]);
  });

  test('a figure of the fact, or a name of its own written as a name, is enough alone', () => {
    expect(reliedOn(['Giving up 12% is too much.'], s)).toEqual(['f-how']);
    expect(reliedOn(['The Northern question decides it.'], s)).toEqual(['f-what']);
    // The same word in lower case is not that name.
    expect(reliedOn(['The northern question decides it.'], s)).toEqual([]);
  });

  test('a figure two facts share names neither, as a shared word does (review L4)', () => {
    const shared = { ...s, facts: [...s.facts.slice(0, 2), { ...s.facts[2], text: `${s.facts[2].text} The CFO's limit is $50,000.` }].map((f, i) => (i === 0 ? { ...f, text: `${f.text} Anything over $50,000 needs a board vote.` } : f)) };
    expect(reliedOn(['Anything over $50,000 is out.'], shared)).toEqual([]);
    // Held by one fact alone, it names that fact.
    expect(reliedOn(['Giving up 12% is too much.'], shared)).toEqual(['f-how']);
  });

  test('every fact relied on is named, in the scenario\'s order, from all the texts together', () => {
    expect(reliedOn(['A sliding scale beats 12%.', 'The chief financial officer pushes.', 'An eighteen-month window across Northern markets.'], s)).toEqual(['f-who', 'f-what', 'f-how']);
  });

  test('withRelied sets each point\'s, from its notices and reveal, and the good points\', and the scenario still loads', () => {
    const sc = writtenScenario('g-relied');
    const out = withRelied(sc);
    out.points.forEach((p, i) => expect(p.relies).toEqual(reliedOn([...sc.points[i].notices.flatMap((n) => [n.label, n.text]), sc.points[i].reveal], sc)));
    expect(out.advise.relies).toEqual(reliedOn(sc.advise.good_points, sc));
    expect(ScenarioSchema.safeParse(out).success).toBe(true);
  });

  test('a fact id that is not the scenario\'s is refused when a scenario loads', () => {
    const sc = writtenScenario('g-relied');
    expect(ScenarioSchema.safeParse({ ...sc, points: sc.points.map((p, i) => (i === 1 ? { ...p, relies: ['f-nowhere'] } : p)) }).success).toBe(false);
    expect(ScenarioSchema.safeParse({ ...sc, advise: { ...sc.advise, relies: ['f-nowhere'] } }).success).toBe(false);
  });
});

describe('the colleague gives the facts a point relies on that the learner did not ask for (Task 20)', () => {
  const WORDED = 'Who else would carry this once Dana says yes?';
  test('after the first answer misses, each unasked fact in the scenario\'s order, then the follow-up it would have had: free (R-T20-2)', async () => {
    const sc = relying([['f-why', 'f-who']]);
    const c = content.withScenarios([sc]);
    const p = new ScriptedProvider([{ purpose: 'read_answer', reply: MISS }, { purpose: 'follow_up', reply: { text: WORDED } }]);
    const { state } = await submitAnswer(at(sc), c, 'We should look at the dates.', p, 5);
    const pt = state.points[0];
    expect(pt.turns.slice(-3, -1)).toEqual([
      { role: 'colleague', text: factOf(sc, 'f-who').text },
      { role: 'colleague', text: factOf(sc, 'f-why').text },
    ]);
    // The point's own follow-up, as a miss with no facts gets it.
    expect(pt.turns.at(-1)).toMatchObject({ role: 'mentor', kind: 'nudge' });
    // One follow-up, the nudge itself: the facts took none, and are not the deciding fact's mark.
    expect(pt).toMatchObject({ followUps: 1, help: ['nudge'], gave: ['f-who', 'f-why'], done: false });
    expect(pt.factGiven).toBeUndefined();
    // Nothing is given twice.
    expect(colleague(pressUnsure(state, c, 6))).toHaveLength(2);
  });

  /** A point's state with what the free facts added taken out: the colleague's turns and `gave`. */
  const bare = (st: SessionState) => st.points.map(({ gave: _g, ...p }) => ({ ...p, turns: p.turns.filter((t) => t.role !== 'colleague') }));
  type Move = 'unsure' | 'nudge' | 'smaller' | 'show';
  const play = (sc: Scenario, moves: readonly Move[], start = at(sc)) => {
    const c = content.withScenarios([sc]);
    return moves.reduce((st, m, i) => (m === 'unsure' ? pressUnsure(st, c, 5 + i) : pressHelp(st, c, m, 5 + i)), start);
  };

  test.each<[string, Move[]]>([
    ['"I\'m not sure" three times: the ladder is not shortened (nudge, smaller, reveal)', ['unsure', 'unsure', 'unsure']],
    ['"Make it smaller" first: the line asked for is said, not pre-empted', ['smaller', 'unsure', 'unsure']],
    ['the nudge button first', ['nudge', 'nudge', 'nudge']],
    ['"Show me" first', ['show']],
  ])('%s; the facts come with the first step, and every step is the one it would have been', (_name, moves) => {
    const sc = relying([['f-who', 'f-how']]);
    const withFacts = play(sc, moves);
    const without = play(relying([[]]), moves);
    expect(bare(withFacts)).toEqual(bare(without));
    // The facts stand right after the first press's own turn, before the first line said.
    const turns = withFacts.points[0].turns;
    const first = turns.findIndex((t) => t.role === 'colleague');
    expect(turns.slice(first, first + 3).map((t) => t.role)).toEqual(['colleague', 'colleague', 'mentor']);
    expect(turns.filter((t) => t.role === 'colleague').map((t) => t.text)).toEqual([factOf(sc, 'f-who').text, factOf(sc, 'f-how').text]);
  });

  test('credited after the facts and one nudge, the point counts as practised: the one-nudge allowance is not spent on the facts', async () => {
    const sc = relying([['f-who']]);
    const c = content.withScenarios([sc]);
    const SAID = 'Support takes the first call and finance pays.';
    const hit = { specifics: [{ shown: true, quote: 'Support takes the first call' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'expert' };
    // "I'm not sure" until the card's nudge has been said: once, since the facts come with it.
    let helped = pressUnsure(at(sc), c, 5);
    if (!helped.points[0].turns.some((t) => t.kind === 'nudge')) helped = pressUnsure(helped, c, 6);
    const { state } = await submitAnswer(helped, c, SAID, new ScriptedProvider([{ purpose: 'read_answer', reply: hit }, { purpose: 'acknowledge', reply: 'You named who carries it.' }]), 6);
    const pt = state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'with_help', help: ['nudge'], followUps: 1 });
    expect(practised({ outcome: pt.outcome, help: pt.help })).toBe(true);
  });

  test('after the carried ask, the card\'s lines are all still to come: the carried path\'s follow-ups are not used up', async () => {
    const EARLIER = 'Support takes the first call and finance pays.';
    const start = (sc: Scenario) => {
      const c = content.withScenarios([sc]);
      const st = toAnalyse(startSession(sc, 'guided', 1, 'sess'), 2);
      const done = { ...st.points[0], done: true, outcome: 'shown' as const, followUps: 2 as const, help: ['nudge' as const, 'smaller' as const], turns: [{ role: 'learner' as const, text: EARLIER }] };
      return openPoint({ ...st, current: 1, points: st.points.map((p, i) => (i === 0 ? done : p)) }, c, 3);
    };
    const carried = { specifics: [{ shown: true, quote: 'Support takes the first call' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'missing_idea', touched: [], placement: 'novice' };
    const run = async (sc: Scenario) => {
      const c = content.withScenarios([sc]);
      const { state } = await submitAnswer(start(sc), c, 'Friday is the deadline.', new ScriptedProvider([{ purpose: 'read_answer', reply: carried }]), 5);
      return pressUnsure(state, c, 6);
    };
    const sc = relying([undefined, ['f-how']]);
    const withFacts = await run(sc);
    const without = await run(relying([]));
    expect(withFacts.points[1].carriedAsked).toBe(true);
    // The facts come with the carried ask itself: the learner's answer, the fact, then the carried ask.
    expect(withFacts.points[1].turns.slice(1, 4).map((t) => t.role)).toEqual(['learner', 'colleague', 'mentor']);
    expect(withFacts.points[1].turns[3].text).toContain('counts here too');
    expect(colleague(withFacts, 1)).toEqual([factOf(sc, 'f-how').text]);
    expect(bare(withFacts)).toEqual(bare(without));
    // The carried ask, then a card line: one follow-up of the two is left, as without the facts.
    expect(withFacts.points[1]).toMatchObject({ followUps: 2, done: false });
    expect(withFacts.points[1].turns.at(-1)?.kind).toBe('smaller');
  });

  test('a fact the learner asked for in Frame is not given; with every fact asked the point goes as before', () => {
    const sc = relying([['f-who', 'f-why']]);
    const c = content.withScenarios([sc]);
    const one = pressUnsure(at(sc, [{ question: 'Who else?', fact: 'f-who', reply: factOf(sc, 'f-who').text }]), c, 5);
    expect(colleague(one)).toEqual([factOf(sc, 'f-why').text]);
    const both = pressUnsure(at(sc, [
      { question: 'Who else?', fact: 'f-who', reply: 'x' },
      { question: 'Why Friday?', fact: 'f-why', reply: 'y' },
    ]), c, 5);
    expect(colleague(both)).toEqual([]);
    expect(both.points[0].factGiven).toBeUndefined();
    expect(both.points[0].turns.at(-1)?.kind).toBe('nudge');
  });

  test('a point with nothing it relies on, or a scenario stored before this, gives nothing', () => {
    for (const sc of [relying([[]]), writtenScenario('g-old')]) {
      const st = pressUnsure(at(sc), content.withScenarios([sc]), 5);
      expect(colleague(st)).toEqual([]);
      expect(st.points[0].turns.at(-1)?.kind).toBe('nudge');
    }
  });

  test('a fact given at one point is not given again at a later one, and each is listed with the point that gave it', () => {
    const sc = relying([['f-who'], ['f-who', 'f-how']]);
    const c = content.withScenarios([sc]);
    let st = pressUnsure(at(sc), c, 5);
    st = { ...st, points: st.points.map((p, i) => (i === 0 ? { ...p, done: true, outcome: 'shown' as const } : p)) };
    st = pressUnsure(nextPoint(st, c, 6), c, 7);
    expect(st.current).toBe(1);
    expect(colleague(st, 1)).toEqual([factOf(sc, 'f-how').text]);
    expect(givenFacts(st, sc)).toEqual([{ fact: factOf(sc, 'f-who'), point: 1 }, { fact: factOf(sc, 'f-how'), point: 2 }]);
    // Reflect tells each the way it tells the deciding fact given at a point.
    const row = routeTable(st, sc).find((r) => r.word === 'how')!;
    expect(routeCell(row, BEFORE)).toBe('Not asked. Dana gave it at point 2.');
    expect(st.asked).toEqual([]);
  });

  test('the Advise note\'s writer is told a relied-on fact given at a point, as it is told one found in Frame', async () => {
    const sc = relying([['f-how']]);
    const st = pressUnsure(at(sc), content.withScenarios([sc]), 5);
    const p = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'n' } }]);
    await submitDraft({ ...st, stage: 'advise' }, sc, 'my draft', p, 10);
    expect(p.calls[0].user).toContain(factOf(sc, 'f-how').text.slice(0, 30));
  });

  test('on a "do less" point the fact its statement turns on comes first, then the ones it relies on, each once', () => {
    const base = lessScenario('f-who');
    const sc = ScenarioSchema.parse({ ...base, points: base.points.map((p, i) => (i === 0 ? { ...p, relies: ['f-why', 'f-who'] } : p)) });
    const st = at(sc);
    expect(factsDue(st, sc, 0).map((f) => f.id)).toEqual(['f-who', 'f-why']);
    const unsure = pressUnsure(st, content.withScenarios([sc]), 5);
    expect(colleague(unsure)).toEqual([factOf(sc, 'f-who').text, factOf(sc, 'f-why').text]);
    expect(unsure.points[0]).toMatchObject({ factGiven: true, gave: ['f-who', 'f-why'] });
  });
});

describe('nextStep: only a "do less" point\'s deciding fact is a follow-up (R-T20-2), each guard on its own', () => {
  const missed = { kind: 'reading' as const, reading: { shows: [false, false, false], found: [null, null, null], gap: 'missing_idea' as const, touched: [], placement: 'novice' as const, dropped: 0, carriedKey: null } };
  const ladder = { smallerSteps: 1, drift: false };
  const fresh = (over: Partial<PointState> = {}): PointState => ({ followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [], ...over });

  test('a fact due on a point that is not "do less" is no step of its own: the point takes its ordinary follow-up', () => {
    const step = nextStep(fresh(), missed, undefined, ladder, { factDue: true })!;
    expect(step).toMatchObject({ say: 'nudge', point: { followUps: 1, help: ['nudge'] } });
    expect(step.fact).toBeUndefined();
    expect(step.point.factGiven).toBeUndefined();
    // On a "do less" point the same due fact is the step.
    expect(nextStep(fresh(), missed, undefined, ladder, { less: true, factDue: true })).toMatchObject({ say: 'nudge', fact: true, point: { factGiven: true } });
  });

  test('a mark of a given fact on a point that is not "do less" does not hide its nudge: the next line is the one after it', () => {
    // The nudge said, with a `factGiven` mark that is no deciding fact's: the next follow-up is the smaller step, not the nudge again.
    const step = nextStep(fresh({ followUps: 1, help: ['nudge'], factGiven: true }), missed, undefined, ladder, {})!;
    expect(step.say).toBe('smaller');
    // On a "do less" point the mark does hide the first entry: the fact's follow-up is not the nudge, which is still to come.
    expect(nextStep(fresh({ followUps: 1, help: ['nudge'], factGiven: true }), missed, undefined, ladder, { less: true })!.say).toBe('nudge');
  });
});

describe('the whole habit done on a "do less" point (the R-H branch, review M2): the facts it relies on come free before the neutral question', () => {
  const WHOLE_WORDS = 'bring them in before we agree';
  const WHOLE = `Support and finance carry this after the sale, so I would ${WHOLE_WORDS} to anything.`;
  const ACK = 'You brought support and finance in before agreeing.';
  const whole = (shownRelies: string[], asked: SessionState['asked'] = []) => {
    const base = lessScenario('f-who');
    const sc = ScenarioSchema.parse({ ...base, points: base.points.map((p, i) => (i === 0 ? { ...p, relies: shownRelies } : p)) });
    const reply = { specifics: [false, false, false, true].map((v) => ({ shown: v, quote: v ? WHOLE_WORDS : '' })), gap: 'none', touched: [], placement: 'expert' };
    return submitAnswer(at(sc, asked), content.withScenarios([sc]), WHOLE, new ScriptedProvider([{ purpose: 'read_answer', reply }, { purpose: 'acknowledge', reply: ACK }]), 5).then((r) => ({ sc, pt: r.state.points[0] }));
  };

  test('the deciding fact not asked: it, then the relied-on facts, between the acknowledgement and the neutral question; no follow-up', async () => {
    const { sc, pt } = await whole(['f-how']);
    expect(pt.turns.slice(-4)).toEqual([
      { role: 'mentor', kind: 'acknowledge', text: ACK },
      { role: 'colleague', text: factOf(sc, 'f-who').text },
      { role: 'colleague', text: factOf(sc, 'f-how').text },
      { role: 'mentor', kind: 'press', text: WORTH_PRESSING },
    ]);
    expect(pt).toMatchObject({ followUps: 0, help: [], wholeAsked: true, factGiven: true, gave: ['f-who', 'f-how'] });
  });

  test('the deciding fact asked in Frame, a relied-on fact not: that fact alone, free; before Task 20 nothing was given here', async () => {
    const { sc, pt } = await whole(['f-how'], [{ question: 'Who else?', fact: 'f-who', reply: 'x' }]);
    expect(pt.turns.slice(-3)).toEqual([
      { role: 'mentor', kind: 'acknowledge', text: ACK },
      { role: 'colleague', text: factOf(sc, 'f-how').text },
      { role: 'mentor', kind: 'press', text: WORTH_PRESSING },
    ]);
    expect(pt).toMatchObject({ followUps: 0, help: [], wholeAsked: true, gave: ['f-how'] });
    expect(pt.factGiven).toBeUndefined();
  });
});

describe('the facts the good points rely on, given before Advise (copy batch 2, B4 and B5)', () => {
  test('due: those neither asked for nor given at a point, in the order the scenario lists them', () => {
    const sc = relying([['f-how']], ['f-what', 'f-how', 'f-when']);
    const st = pressUnsure(at(sc, [{ question: 'When?', fact: 'f-when', reply: 'z' }]), content.withScenarios([sc]), 5);
    expect(adviseFactsDue(st, sc).map((f) => f.id)).toEqual(['f-what']);
  });

  test('given once: the session records them, and none is due after', () => {
    const sc = relying([], ['f-what', 'f-how']);
    const st = at(sc);
    const given = giveBeforeAdvise(st, sc);
    expect(given.adviseGiven).toEqual(['f-what', 'f-how']);
    expect(adviseFactsDue(given, sc)).toEqual([]);
    expect(giveBeforeAdvise(given, sc)).toBe(given);
    // Nothing due: the session is unchanged.
    expect(giveBeforeAdvise(at(relying([])), relying([]))).toEqual(at(relying([])));
  });

  test('moving into Advise gives them (copy batch 2, B4), free: listed as given before Advise, and the note\'s writer is told them', async () => {
    const sc = relying([], ['f-what', 'f-when']);
    const c = content.withScenarios([sc]);
    let st = at(sc, [{ question: 'When?', fact: 'f-when', reply: 'z' }]);
    st = { ...st, current: sc.points.length - 1, points: st.points.map((p) => ({ ...p, done: true, outcome: 'shown' as const })) };
    const advise = nextPoint(st, c, 9);
    expect(advise.stage).toBe('advise');
    expect(advise.adviseGiven).toEqual(['f-what']);
    // Nothing else about the session moves: no point, no follow-up, nothing asked.
    expect({ ...advise, adviseGiven: undefined, stage: st.stage, updatedAt: st.updatedAt }).toEqual({ ...st, adviseGiven: undefined });
    expect(givenFacts(advise, sc)).toEqual([{ fact: factOf(sc, 'f-what'), point: null }]);
    const row = routeTable(advise, sc).find((r) => r.word === 'what')!;
    expect(row.given).toEqual({ point: null, by: 'Dana' });
    expect(routeCell(row, BEFORE)).toBe('Not asked. Dana gave it before Advise.');
    const p = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'n' } }]);
    await submitDraft(advise, sc, 'my draft', p, 10);
    expect(p.calls[0].user).toContain(factOf(sc, 'f-what').text.slice(0, 30));
    // A scenario whose good points rely on nothing gives nothing.
    const none = relying([]);
    const plain = nextPoint({ ...at(none), current: none.points.length - 1, points: at(none).points.map((p) => ({ ...p, done: true, outcome: 'shown' as const })) }, content.withScenarios([none]), 9);
    expect(plain.adviseGiven).toBeUndefined();
  });
});
