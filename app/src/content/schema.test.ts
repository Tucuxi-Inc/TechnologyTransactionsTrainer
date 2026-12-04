import { describe, expect, test } from 'vitest';
import { HabitCardSchema, LinkSchema, POINT_CAPS, PointSchema, ScenarioSchema, TopicCardSchema } from '@/content/schema';
import { rawTestContent } from '@/test-content';

const words = ['who', 'what', 'when', 'where', 'why', 'how'] as const;

function scenario(over: Record<string, unknown> = {}) {
  return {
    id: 's', title: 'S', kind: 'routine', level: 'guided',
    sizing: { stakes: 1, complexity: 1, reversibility: 1, time: 1 },
    ask: { name: 'A', role: 'R', text: 't' }, brief: 'b',
    suggestions: words.map((w) => ({ id: `s-${w}`, word: w, text: 'x', fact: `f-${w}` })),
    facts: words.map((w) => ({ id: `f-${w}`, text: 'x', word: w, matters: 'no', why: 'w', who_knows: 'k' })),
    points: [{ habit: 'h', target: 'c1', question: 'q', notices: [{ label: 'l', text: 'n' }], reveal: 'r' }],
    topics: [], advise: { audience: 'a', good_points: ['g'] },
    variant: { changed_fact: 'c', still_holds: true, why: 'w' },
    source: 'seed', reviewed: false,
    ...over,
  };
}

function habit(over: Record<string, unknown> = {}) {
  return {
    id: 'h', kind: 'habit', name: 'H', layer: 'expert', tier: 1, one_line: 'o', tags: [],
    when_to_use: ['u'], when_not: ['n'], key_ideas: ['k1', 'k2'], misconceptions: ['m'],
    criteria: [{ id: 'c1', statement: 's', nudge: 'n', smaller_steps: ['q?'], reasoning: 'r' }],
    question_stems: { why: ['w?'] }, pitfalls: [], levels: { novice: 'a', competent: 'b', expert: 'c' },
    examples: [], links: { comes_after: [], works_with: [], general_moves: [] },
    provenance: { origin: 'model_drafted', reviewed: false, source_skill: 'MC1' },
    depth: 'teaching',
    ...over,
  };
}

describe('schemas', () => {
  test('a valid scenario and habit card parse', () => {
    expect(ScenarioSchema.safeParse(scenario()).success).toBe(true);
    expect(HabitCardSchema.safeParse(habit()).success).toBe(true);
  });

  test("a reviewed scenario keeps who reviewed it and when, and an empty name or date is refused", () => {
    const parsed = ScenarioSchema.parse(scenario({ reviewed: true, reviewer: 'R', reviewed_on: '2026-11-26' }));
    expect(parsed.reviewer).toBe('R');
    expect(parsed.reviewed_on).toBe('2026-11-26');
    expect(ScenarioSchema.safeParse(scenario({ reviewer: '' })).success).toBe(false);
    expect(ScenarioSchema.safeParse(scenario({ reviewed_on: '' })).success).toBe(false);
  });

  test('a point with no notices is rejected', () => {
    expect(PointSchema.safeParse({ habit: 'h', target: 'c1', question: 'q', notices: [], reveal: 'r' }).success).toBe(false);
  });

  test('a point with more than three notices is rejected', () => {
    expect(PointSchema.safeParse({ habit: 'h', target: 'c1', question: 'q', notices: ['a', 'b', 'c', 'd'].map((x) => ({ label: x, text: x })), reveal: 'r' }).success).toBe(false);
  });

  test('sizing outside 0–3 is rejected', () => {
    expect(ScenarioSchema.safeParse(scenario({ sizing: { stakes: 4, complexity: 1, reversibility: 1, time: 1 } })).success).toBe(false);
    expect(ScenarioSchema.safeParse(scenario({ sizing: { stakes: -1, complexity: 1, reversibility: 1, time: 1 } })).success).toBe(false);
  });

  test('a scenario needs exactly one suggestion per question word', () => {
    const six = scenario().suggestions as { id: string; word: string; text: string; fact: string }[];
    expect(ScenarioSchema.safeParse(scenario({ suggestions: six.slice(0, 5) })).success).toBe(false);
    const twoWho = six.map((s, i) => (i === 1 ? { ...s, word: 'who' } : s));
    expect(ScenarioSchema.safeParse(scenario({ suggestions: twoWho })).success).toBe(false);
  });

  test('a teaching-depth habit card needs at least one criterion; map depth needs none', () => {
    expect(HabitCardSchema.safeParse(habit({ criteria: [] })).success).toBe(false);
    expect(HabitCardSchema.safeParse(habit({ depth: 'map', criteria: [] })).success).toBe(true);
  });

  test('a card has at most six criteria and each has one or two smaller steps', () => {
    const c = (i: number, steps: string[] = ['q?']) => ({ id: `c${i}`, statement: 's', nudge: 'n', smaller_steps: steps, reasoning: 'r' });
    expect(HabitCardSchema.safeParse(habit({ criteria: [1, 2, 3, 4, 5, 6, 7].map((i) => c(i)) })).success).toBe(false);
    expect(HabitCardSchema.safeParse(habit({ criteria: [c(1, [])] })).success).toBe(false);
    expect(HabitCardSchema.safeParse(habit({ criteria: [c(1, ['a', 'b', 'c'])] })).success).toBe(false);
  });
});

describe('the least a card must hold, by kind and depth', () => {
  // Each case is a valid frozen card or scenario with one change.
  const raw = rawTestContent();
  const frozenCard = (id: string) => structuredClone((raw.cards as any[]).find((c) => c.id === id));
  const frozenScenario = (id: string) => structuredClone((raw.scenarios as any[]).find((s) => s.id === id));
  const habitWith = (depth: 'map' | 'teaching', change: (c: any) => void = () => {}) => {
    const c = frozenCard('why-now'); c.depth = depth; change(c); return HabitCardSchema.safeParse(c);
  };
  const topicWith = (change: (c: any) => void = () => {}) => {
    const c = frozenCard('liability-caps'); change(c); return TopicCardSchema.safeParse(c);
  };
  const failsAt = (r: ReturnType<typeof HabitCardSchema.safeParse> | ReturnType<typeof TopicCardSchema.safeParse>, path: string) =>
    !r.success && r.error.issues.some((i) => i.path.join('.') === path);

  test('the frozen cards pass unchanged, at both depths', () => {
    expect(habitWith('teaching').success).toBe(true);
    expect(habitWith('map').success).toBe(true);
    expect(topicWith().success).toBe(true);
  });

  test.each(['map', 'teaching'] as const)('a habit card at %s depth needs a one line, a when-to-use, a when-not and all three levels', (depth) => {
    expect(failsAt(habitWith(depth, (c) => { c.one_line = ''; }), 'one_line')).toBe(true);
    expect(failsAt(habitWith(depth, (c) => { c.when_to_use = []; }), 'when_to_use')).toBe(true);
    expect(failsAt(habitWith(depth, (c) => { c.when_not = []; }), 'when_not')).toBe(true);
    expect(failsAt(habitWith(depth, (c) => { c.levels.novice = ''; }), 'levels.novice')).toBe(true);
    expect(failsAt(habitWith(depth, (c) => { c.levels.competent = ''; }), 'levels.competent')).toBe(true);
    expect(failsAt(habitWith(depth, (c) => { c.levels.expert = ''; }), 'levels.expert')).toBe(true);
  });

  test('a teaching-depth habit card needs two key ideas, a misconception and a question stem; a map-depth card needs none of them', () => {
    const oneIdea = (c: any) => { c.key_ideas = c.key_ideas.slice(0, 1); };
    const noMisconception = (c: any) => { c.misconceptions = []; };
    const noStemAnywhere = (c: any) => { c.question_stems = { why: [], what: [] }; };
    expect(failsAt(habitWith('teaching', oneIdea), 'key_ideas')).toBe(true);
    expect(failsAt(habitWith('teaching', noMisconception), 'misconceptions')).toBe(true);
    expect(failsAt(habitWith('teaching', noStemAnywhere), 'question_stems')).toBe(true);
    expect(failsAt(habitWith('teaching', (c) => { c.question_stems = {}; }), 'question_stems')).toBe(true);
    // One stem under any word is enough.
    expect(habitWith('teaching', (c) => { c.question_stems = { whether: ['Whether to wait?'] }; }).success).toBe(true);
    for (const change of [oneIdea, noMisconception, noStemAnywhere]) expect(habitWith('map', change).success).toBe(true);
  });

  test('a topic card needs what it is, why the business cares, two usual positions, two questions to ask, and one each of pitfalls, check questions and glossary', () => {
    expect(failsAt(topicWith((c) => { c.what_it_is = ''; }), 'what_it_is')).toBe(true);
    expect(failsAt(topicWith((c) => { c.why_business_cares = ''; }), 'why_business_cares')).toBe(true);
    expect(failsAt(topicWith((c) => { c.usual_positions = c.usual_positions.slice(0, 1); }), 'usual_positions')).toBe(true);
    expect(failsAt(topicWith((c) => { c.what_to_ask = c.what_to_ask.slice(0, 1); }), 'what_to_ask')).toBe(true);
    expect(failsAt(topicWith((c) => { c.pitfalls = []; }), 'pitfalls')).toBe(true);
    expect(failsAt(topicWith((c) => { c.check_questions = []; }), 'check_questions')).toBe(true);
    expect(failsAt(topicWith((c) => { c.glossary = []; }), 'glossary')).toBe(true);
    expect(topicWith((c) => { c.usual_positions = c.usual_positions.slice(0, 2); c.what_to_ask = c.what_to_ask.slice(0, 2); }).success).toBe(true);
  });

  test('a topic card carries links.works_with: required, and empty is accepted', () => {
    expect(failsAt(topicWith((c) => { delete c.links; }), 'links')).toBe(true);
    expect(failsAt(topicWith((c) => { c.links = {}; }), 'links.works_with')).toBe(true);
    expect(topicWith((c) => { c.links = { works_with: [] }; }).success).toBe(true);
    expect(topicWith((c) => { c.links = { works_with: ['why-now'] }; }).success).toBe(true);
  });

  test('a general move needs its card, what it adds and whether it was reviewed', () => {
    const move = { card: 'u-made-up', adds: 'A made-up sentence.', reviewed: false };
    expect(LinkSchema.safeParse(move).success).toBe(true);
    expect(habitWith('teaching', (c) => { c.links.general_moves = [move]; }).success).toBe(true);
    const { reviewed: _r, ...unmarked } = move;
    expect(failsAt(habitWith('teaching', (c) => { c.links.general_moves = [unmarked]; }), 'links.general_moves.0.reviewed')).toBe(true);
    expect(failsAt(habitWith('teaching', (c) => { c.links.general_moves = [{ ...move, adds: '' }]; }), 'links.general_moves.0.adds')).toBe(true);
    expect(failsAt(habitWith('teaching', (c) => { c.links.general_moves = [{ ...move, card: '' }]; }), 'links.general_moves.0.card')).toBe(true);
  });

  test('a scenario holds at most POINT_CAPS[level] points', () => {
    expect(POINT_CAPS).toEqual({ guided: 3, supported: 4, independent: 6 });
    const withPoints = (level: string, n: number) => {
      const s = frozenScenario('friday-signature');
      s.level = level;
      s.points = Array.from({ length: n }, (_, i) => s.points[i % s.points.length]);
      return ScenarioSchema.safeParse(s);
    };
    for (const [level, cap] of Object.entries(POINT_CAPS)) {
      expect(withPoints(level, cap).success).toBe(true);
      const over = withPoints(level, cap + 1);
      expect(!over.success && over.error.issues.some((i) => i.path.join('.') === 'points')).toBe(true);
    }
    expect(withPoints('guided', 4).success).toBe(false);
    expect(withPoints('independent', 6).success).toBe(true);
  });
});

describe('labelled notices and the sample\'s scripted read', () => {
  const files = rawTestContent().scenarios as any[];
  const raw = (id: string) => structuredClone(files.find((f) => f.id === id));

  test('a notice must carry a label beside its text; a bare string is refused', () => {
    const bad = raw('friday-signature'); bad.points[0].notices[0] = 'Support and finance carry this.';
    expect(ScenarioSchema.safeParse(bad).success).toBe(false);
    const bare = raw('friday-signature'); delete bare.points[0].notices[0].label;
    expect(ScenarioSchema.safeParse(bare).success).toBe(false);
    const empty = raw('friday-signature'); empty.points[0].notices[1].label = '  ';
    expect(ScenarioSchema.safeParse(empty).success).toBe(false);
  });

  test('labels on one point must differ', () => {
    const dup = raw('friday-signature');
    dup.points[0].notices[1].label = dup.points[0].notices[0].label;
    const r = ScenarioSchema.safeParse(dup);
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues.some((i) => i.path.join('.') === 'points.0.notices')).toBe(true);
  });

  test('a sample hit shows the key notice and carries a placement and a reason; an unsure answer shows nothing', () => {
    const ok = raw('uptime-promise');
    expect(ScenarioSchema.safeParse(ok).success).toBe(true);
    const mutate = (f: (a: any[]) => void) => { const s = raw('uptime-promise'); f(s.sample.answers); return ScenarioSchema.safeParse(s).success; };
    expect(mutate((a) => { a[0].shows = [1, 2]; })).toBe(false);
    expect(mutate((a) => { delete a[0].placement; })).toBe(false);
    expect(mutate((a) => { delete a[0].why; })).toBe(false);
    expect(mutate((a) => { a[1].shows = [0]; })).toBe(false);
    expect(mutate((a) => { a[1].placement = 'novice'; })).toBe(false);
    expect(mutate((a) => { a[2].shows = [1]; })).toBe(false);
    const smaller = raw('uptime-promise'); smaller.sample.smaller.answers[0].placement = 'expert';
    expect(ScenarioSchema.safeParse(smaller).success).toBe(false);
    const smallerUnsure = raw('uptime-promise'); smallerUnsure.sample.smaller.answers[1].shows = [1];
    expect(ScenarioSchema.safeParse(smallerUnsure).success).toBe(false);
  });

  test('sample answers refuse unknown keys, as smaller-step answers do', () => {
    const top = raw('uptime-promise'); top.sample.answers[1].extra = 'x';
    expect(ScenarioSchema.safeParse(top).success).toBe(false);
    const smaller = raw('uptime-promise'); smaller.sample.smaller.answers[0].extra = 'x';
    expect(ScenarioSchema.safeParse(smaller).success).toBe(false);
  });
});

// ---- A context, and a point where less is the call -------------------------------------------------------------------
import { CONTEXT_POLES, INSTEAD } from '@/content/context-poles';
import { CONCESSIONS, MOVES } from '@/content/depth';
import { ContextSchema, PointDepthSchema, TagSchema } from '@/content/schema';
import { TagSchema as OrchestrationTagSchema } from '@/content/orchestration';
import { ORCHESTRATION } from '@/config/thresholds';

const three = [{ label: 'a', text: 'a' }, { label: 'b', text: 'b' }, { label: 'c', text: 'c' }];
const lightlyDepth = (over: Record<string, unknown> = {}) => ({
  level: 'lightly', statement: 's1', when: 'w', call: 'expert', detail: 'expert', placed: false,
  tags: [{ dimension: 'stakes', pole: 'low' }], does: 'asks for little', ...over,
});
const concedeDepth = (over: Record<string, unknown> = {}) => ({
  level: 'concede', statement: 's2', when: 'w', call: 'expert', detail: 'expert', placed: false,
  tags: [], instead: 'accept', insteadSays: 'take it as it is', givesUp: 'a protection', noteForLater: 'watch the renewal', ...over,
});
const lessPoint = (depth: Record<string, unknown> | undefined, over: Record<string, unknown> = {}) => ({
  habit: 'h', target: 'c1', question: 'q', notices: three, reveal: 'r', ...(depth ? { depth } : {}), ...over,
});
const aContext = () => Object.fromEntries(Object.entries(CONTEXT_POLES).map(([d, poles]) => [d, poles[0]]));
const messages = (r: { success: boolean; error?: { issues: { message: string }[] } }) => (r.success ? [] : r.error!.issues.map((i) => i.message));
const refusedWith = (r: { success: boolean; error?: { issues: { message: string }[] } }, words: RegExp) => {
  expect(r.success).toBe(false);
  expect(messages(r).join(' | ')).toMatch(words);
};

describe('a context and a point where less is the call', () => {
  test('the two tag schemas accept and refuse the same tags', () => {
    const good = Object.entries(CONTEXT_POLES).flatMap(([dimension, poles]) => poles.map((pole) => ({ dimension, pole })));
    expect(good).toHaveLength(18);
    const bad: unknown[] = [
      { dimension: 'stakes', pole: 'ours_weak' }, { dimension: 'leverage', pole: 'low' }, { dimension: 'nope', pole: 'low' },
      { dimension: 'stakes' }, { pole: 'low' }, { dimension: 'stakes', pole: 'low', extra: 1 }, 'stakes:low', null, 3, {},
      { dimension: 'time', pole: 'Short' },
    ];
    for (const t of [...good, ...bad]) expect(TagSchema.safeParse(t).success, JSON.stringify(t)).toBe(OrchestrationTagSchema.safeParse(t).success);
    for (const t of good) expect(TagSchema.safeParse(t).success).toBe(true);
    for (const t of bad) expect(TagSchema.safeParse(t).success).toBe(false);
  });

  test('a context holds a pole of its own list for every dimension, and nothing else', () => {
    expect(ContextSchema.safeParse(aContext()).success).toBe(true);
    const { stakes: _s, ...missing } = aContext() as Record<string, string>;
    void _s;
    expect(ContextSchema.safeParse(missing).success).toBe(false);
    expect(ContextSchema.safeParse({ ...aContext(), stakes: 'ours_weak' }).success).toBe(false);
    expect(ContextSchema.safeParse({ ...aContext(), extra: 'x' }).success).toBe(false);
  });

  test('a point may carry a statement where less is the call, lightly or conceded', () => {
    expect(PointSchema.safeParse(lessPoint(lightlyDepth())).success).toBe(true);
    expect(PointSchema.safeParse(lessPoint(concedeDepth())).success).toBe(true);
    expect(PointDepthSchema.safeParse({ ...lightlyDepth(), fact: 'f-who' }).success).toBe(true);
    expect(PointDepthSchema.safeParse({ ...lightlyDepth(), fact: '' }).success).toBe(false);
  });

  test("a concede whose call is a model's is refused", () => {
    refusedWith(PointSchema.safeParse(lessPoint(concedeDepth({ call: 'model', detail: 'model' }))), /rests on/i);
    expect(PointSchema.safeParse(lessPoint(concedeDepth({ call: 'confirmed', detail: 'confirmed' }))).success).toBe(true);
    expect(PointSchema.safeParse(lessPoint(lightlyDepth({ call: 'model', detail: 'model' }))).success).toBe(true);
  });

  test('a concede whose move is not a concession is refused, and each concession is accepted', () => {
    for (const instead of INSTEAD) {
      const r = PointSchema.safeParse(lessPoint(concedeDepth({ instead })));
      if ((CONCESSIONS as readonly string[]).includes(instead)) expect(r.success, instead).toBe(true);
      else refusedWith(r, /concede/i);
    }
    expect(PointSchema.safeParse(lessPoint(concedeDepth({ instead: 'nonsense' }))).success).toBe(false);
  });

  test('keepsAnAsk is allowed only on a concede whose move is accept, and only as true; a point stored without it loads', () => {
    expect(PointDepthSchema.safeParse(concedeDepth({ instead: 'accept', keepsAnAsk: true })).success).toBe(true);
    expect(PointDepthSchema.safeParse(concedeDepth({ instead: 'accept' })).success).toBe(true);
    expect(PointSchema.safeParse(lessPoint(concedeDepth({ instead: 'accept', keepsAnAsk: true }))).success).toBe(true);
    refusedWith(PointDepthSchema.safeParse(concedeDepth({ instead: 'accept', keepsAnAsk: false })), /true/);
    for (const instead of INSTEAD.filter((x) => x !== 'accept')) {
      const kind = (['concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const).find((k) => (MOVES[k] as readonly string[]).includes(instead));
      if (kind === undefined) continue;
      refusedWith(PointDepthSchema.safeParse(concedeDepth({ level: kind, instead, keepsAnAsk: true })), /keepsAnAsk/);
    }
    refusedWith(PointDepthSchema.safeParse(lightlyDepth({ keepsAnAsk: true })), /keepsAnAsk|Unrecognized/);
  });

  test("a point's kind must be the kind of its move", () => {
    const kinds = ['concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const;
    for (const kind of kinds) {
      for (const instead of INSTEAD) {
        const r = PointDepthSchema.safeParse(concedeDepth({ level: kind, instead }));
        if ((MOVES[kind] as readonly string[]).includes(instead)) expect(r.success, `${kind} ${instead}`).toBe(true);
        else {
          refusedWith(r, new RegExp(kind));
          expect(messages(r).join(' ')).toContain(instead);
        }
      }
    }
    refusedWith(PointDepthSchema.safeParse(concedeDepth({ level: 'concede', instead: 'proceed' })), /concede/);
    expect(PointDepthSchema.safeParse(concedeDepth({ level: 'sprint' })).success).toBe(false);
  });

  test('no kind but "lightly" rests on a model\'s call', () => {
    for (const [kind, instead] of [['concede', 'accept'], ['go_ahead', 'proceed'], ['defer', 'defer'], ['hold', 'hold_firm'], ['escalate', 'escalate']]) {
      refusedWith(PointDepthSchema.safeParse(concedeDepth({ level: kind, instead, call: 'model', detail: 'model' })), /rests on/i);
      expect(PointDepthSchema.safeParse(concedeDepth({ level: kind, instead, call: 'confirmed', detail: 'confirmed' })).success, kind).toBe(true);
      expect(PointDepthSchema.safeParse(concedeDepth({ level: kind, instead, call: 'expert' })).success, kind).toBe(true);
    }
    expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'model', detail: 'model' })).success).toBe(true);
  });

  test('a scenario stored with "concede" before this task still loads', () => {
    const stored = scenario({ context: aContext(), points: [lessPoint(concedeDepth())] });
    const parsed = ScenarioSchema.parse(stored);
    expect(parsed.points[0].depth?.level).toBe('concede');
    expect(Object.keys(ScenarioSchema.parse(scenario())).sort()).toEqual(Object.keys(scenario()).sort());
  });

  test("a model's call has a model's or the expert's detail, a confirmed call has a confirmed detail, an expert's call may have any of the three", () => {
    const calls: [string, string[]][] = [['model', ['model', 'expert']], ['confirmed', ['confirmed']], ['expert', ['expert', 'confirmed', 'model']]];
    for (const [call, ok] of calls) {
      for (const detail of ['expert', 'confirmed', 'model']) {
        expect(PointDepthSchema.safeParse(lightlyDepth({ call, detail })).success, `${call} call, ${detail} detail`).toBe(ok.includes(detail));
        expect(PointDepthSchema.safeParse(concedeDepth({ call, detail })).success, `concede ${call} call, ${detail} detail`).toBe(ok.includes(detail) && call !== 'model');
      }
    }
    refusedWith(PointDepthSchema.safeParse(lightlyDepth({ call: 'model', detail: 'confirmed' })), /model's call never has a confirmed detail/);
    refusedWith(PointDepthSchema.safeParse(lightlyDepth({ call: 'confirmed', detail: 'model' })), /confirmed call has a confirmed detail/);
    refusedWith(PointDepthSchema.safeParse(lightlyDepth({ call: 'confirmed', detail: 'expert' })), /confirmed call has a confirmed detail/);
  });

  test('reworded only with a confirmed call, and detailReworded only with a confirmed detail', () => {
    for (const call of ['expert', 'model']) {
      const detail = call === 'model' ? 'model' : 'expert';
      refusedWith(PointDepthSchema.safeParse(lightlyDepth({ call, detail, reworded: true })), /reworded.*confirmed call/);
    }
    expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'confirmed', detail: 'confirmed', reworded: true })).success).toBe(true);
    expect(PointDepthSchema.safeParse(concedeDepth({ call: 'confirmed', detail: 'confirmed', reworded: true })).success).toBe(true);
    for (const detail of ['expert', 'model']) refusedWith(PointDepthSchema.safeParse(lightlyDepth({ call: 'expert', detail, detailReworded: true })), /detailReworded.*confirmed detail/);
    expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'expert', detail: 'confirmed', detailReworded: true })).success).toBe(true);
    // A confirmed call's detail is confirmed, so both marks may stand together; neither takes anything but true.
    expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'confirmed', detail: 'confirmed', reworded: true, detailReworded: true })).success).toBe(true);
    for (const k of ['reworded', 'detailReworded']) for (const v of [false, 'yes', 1]) expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'confirmed', detail: 'confirmed', [k]: v })).success, `${k} ${String(v)}`).toBe(false);
  });

  test('a point stored before these marks still loads', () => {
    for (const d of [lightlyDepth(), lightlyDepth({ call: 'model', detail: 'model' }), lightlyDepth({ call: 'expert', detail: 'model' }), concedeDepth(), concedeDepth({ detail: 'model' })]) {
      const parsed = PointSchema.parse(lessPoint(d));
      expect(parsed.depth).toStrictEqual(d);
      expect(Object.hasOwn(parsed.depth!, 'reworded')).toBe(false);
      expect(Object.hasOwn(parsed.depth!, 'detailReworded')).toBe(false);
    }
  });

  test('ask.basis takes reworded, only as true, and a basis stored before it still loads', () => {
    const basis = { statement: 's', when: 'w', call: 'confirmed', placed: false };
    const ask = (b: Record<string, unknown>) => PointSchema.safeParse({ habit: 'h', target: 'c1', question: 'q', notices: three, reveal: 'r', ask: { basis: b } });
    expect(ask(basis).success).toBe(true);
    expect(ask({ ...basis, reworded: true }).success).toBe(true);
    expect(ask({ ...basis, reworded: false }).success).toBe(false);
    // A basis has no detail, so its detail marks are refused.
    expect(ask({ ...basis, detailReworded: true }).success).toBe(false);
    expect(ask({ ...basis, detail: 'confirmed' }).success).toBe(false);
    refusedWith(ask({ ...basis, call: 'expert', reworded: true }), /reworded.*confirmed call/);
  });

  test('lightly carries does and none of the four, concede the four and no does', () => {
    for (const k of ['instead', 'insteadSays', 'givesUp', 'noteForLater']) expect(PointDepthSchema.safeParse(lightlyDepth({ [k]: 'accept' })).success, k).toBe(false);
    const { does: _d, ...noDoes } = lightlyDepth();
    void _d;
    expect(PointDepthSchema.safeParse(noDoes).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ does: '' })).success).toBe(false);
    expect(PointDepthSchema.safeParse(concedeDepth({ does: 'x' })).success).toBe(false);
    for (const k of ['instead', 'insteadSays', 'givesUp', 'noteForLater']) {
      const { [k]: _gone, ...rest } = concedeDepth() as Record<string, unknown>;
      void _gone;
      expect(PointDepthSchema.safeParse(rest).success, k).toBe(false);
    }
  });

  test('the fields are bounded and the block is strict', () => {
    expect(PointDepthSchema.safeParse(lightlyDepth({ when: 'x'.repeat(240) })).success).toBe(true);
    expect(PointDepthSchema.safeParse(lightlyDepth({ when: 'x'.repeat(241) })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ when: '' })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ does: 'x'.repeat(241) })).success).toBe(false);
    expect(PointDepthSchema.safeParse(concedeDepth({ insteadSays: 'x'.repeat(80) })).success).toBe(true);
    expect(PointDepthSchema.safeParse(concedeDepth({ insteadSays: 'x'.repeat(81) })).success).toBe(false);
    expect(PointDepthSchema.safeParse(concedeDepth({ givesUp: 'x'.repeat(241) })).success).toBe(false);
    expect(PointDepthSchema.safeParse(concedeDepth({ noteForLater: 'x'.repeat(241) })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ statement: '' })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'someone' })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ detail: 'someone' })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ level: 'full' })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ extra: 1 })).success).toBe(false);
  });

  test('no dimension is tagged twice on one statement', () => {
    const twice = [{ dimension: 'stakes', pole: 'low' }, { dimension: 'stakes', pole: 'high' }];
    refusedWith(PointDepthSchema.safeParse(lightlyDepth({ tags: twice })), /twice|once|same dimension/i);
    expect(PointDepthSchema.safeParse(lightlyDepth({ tags: [{ dimension: 'stakes', pole: 'low' }, { dimension: 'time', pole: 'short' }] })).success).toBe(true);
  });

  test('a point with depth has exactly three notices', () => {
    for (const notices of [three.slice(0, 1), three.slice(0, 2)]) refusedWith(PointSchema.safeParse(lessPoint(lightlyDepth(), { notices })), /three notices/i);
    expect(PointSchema.safeParse(lessPoint(lightlyDepth(), { notices: three })).success).toBe(true);
    // A point without depth keeps its one to three.
    expect(PointSchema.safeParse(lessPoint(undefined, { notices: three.slice(0, 1) })).success).toBe(true);
  });

  test('a point with depth has no press', () => {
    const press = { notice: 1, question: 'q?', tell: 't' };
    refusedWith(PointSchema.safeParse(lessPoint(lightlyDepth(), { press })), /press/i);
    expect(PointSchema.safeParse(lessPoint(undefined, { press })).success).toBe(true);
  });

  test('a scenario holds at most the set number of points with depth', () => {
    const many = Array.from({ length: ORCHESTRATION.lessPerSession + 1 }, (_, i) => lessPoint(lightlyDepth({ statement: `s${i}` }), { habit: `h${i}` }));
    refusedWith(ScenarioSchema.safeParse(scenario({ context: aContext(), points: many })), /at most/i);
    expect(ScenarioSchema.safeParse(scenario({ context: aContext(), points: many.slice(0, ORCHESTRATION.lessPerSession) })).success).toBe(true);
  });

  test('a scenario with a point that has depth has a context', () => {
    refusedWith(ScenarioSchema.safeParse(scenario({ points: [lessPoint(lightlyDepth())] })), /context/i);
    expect(ScenarioSchema.safeParse(scenario({ context: aContext(), points: [lessPoint(lightlyDepth())] })).success).toBe(true);
  });

  test('a context alone is accepted, and a bad one is not', () => {
    expect(ScenarioSchema.safeParse(scenario({ context: aContext() })).success).toBe(true);
    expect(ScenarioSchema.safeParse(scenario({ context: { ...aContext(), time: 'never' } })).success).toBe(false);
  });

  test('a flip names a dimension and two different poles of it', () => {
    const ok = { dimension: 'leverage', from: 'ours_weak', to: 'ours_strong' };
    expect(ScenarioSchema.safeParse(scenario({ flipped: ok })).success).toBe(true);
    refusedWith(ScenarioSchema.safeParse(scenario({ flipped: { ...ok, to: 'ours_weak' } })), /different/i);
    refusedWith(ScenarioSchema.safeParse(scenario({ flipped: { ...ok, to: 'high' } })), /pole/i);
    refusedWith(ScenarioSchema.safeParse(scenario({ flipped: { ...ok, from: 'low' } })), /pole/i);
    expect(ScenarioSchema.safeParse(scenario({ flipped: { ...ok, dimension: 'nope' } })).success).toBe(false);
    expect(ScenarioSchema.safeParse(scenario({ flipped: { ...ok, extra: 1 } })).success).toBe(false);
    expect(ScenarioSchema.safeParse(scenario({ flipped: { dimension: 'leverage', from: 'ours_weak' } })).success).toBe(false);
  });

  test('a scenario written with its deciding circumstance in the brief says so: "brief" only, optional, and only beside a context', () => {
    expect(ScenarioSchema.safeParse(scenario({ context: aContext(), deciding_in: 'brief' })).success).toBe(true);
    // Absent, as on every scenario stored before it, it is accepted and stays absent.
    const parsed = ScenarioSchema.parse(scenario({ context: aContext() }));
    expect('deciding_in' in parsed).toBe(false);
    expect(ScenarioSchema.safeParse(scenario({ context: aContext(), deciding_in: 'fact' })).success).toBe(false);
    refusedWith(ScenarioSchema.safeParse(scenario({ deciding_in: 'brief' })), /context/i);
  });

  test('a scenario and a plan without a context are accepted as before', () => {
    const raw = scenario();
    const parsed = ScenarioSchema.parse(raw);
    expect(Object.keys(parsed).sort()).toEqual(Object.keys(raw).sort());
    expect(Object.keys(parsed.points[0]).sort()).toEqual(Object.keys((raw.points as object[])[0]).sort());
    expect('context' in parsed || 'flipped' in parsed || 'depth' in parsed.points[0]).toBe(false);
  });

  test('a stored point\'s words are trimmed before their length is checked', () => {
    for (const k of ['statement', 'when', 'fact']) expect(PointDepthSchema.safeParse(lightlyDepth({ [k]: '   ' })).success, k).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ does: '  ' })).success).toBe(false);
    expect(PointDepthSchema.safeParse(lightlyDepth({ when: ` ${'x'.repeat(240)} ` })).success).toBe(true);
  });

  test("a model's call may carry the expert's own detail", () => {
    expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'model', detail: 'expert' })).success).toBe(true);
    expect(PointSchema.safeParse(lessPoint(lightlyDepth({ call: 'model', detail: 'expert' }))).success).toBe(true);
    // A confirmed call still has a confirmed detail, whatever else it carries.
    expect(PointDepthSchema.safeParse(lightlyDepth({ call: 'confirmed', detail: 'expert' })).success).toBe(false);
  });

  test("a model's call never carries a confirmed detail", () => {
    for (const mk of [lightlyDepth, (o: Record<string, unknown>) => concedeDepth({ level: 'go_ahead', instead: 'proceed', ...o })]) {
      expect(PointDepthSchema.safeParse(mk({ call: 'model', detail: 'confirmed' })).success).toBe(false);
    }
    refusedWith(PointDepthSchema.safeParse(lightlyDepth({ call: 'model', detail: 'confirmed' })), /confirmed detail/);
  });

  test("a flip's end is the scenario's own pole on that dimension", () => {
    const flip = { dimension: 'leverage', from: 'ours_weak', to: 'ours_strong' };
    expect(ScenarioSchema.safeParse(scenario({ flipped: flip, context: { ...aContext(), leverage: 'ours_strong' } })).success).toBe(true);
    refusedWith(ScenarioSchema.safeParse(scenario({ flipped: flip, context: { ...aContext(), leverage: 'even' } })), /flip|context/i);
  });

  test('the thresholds hold the values given', () => {
    expect(ORCHESTRATION.lessPerSession).toBe(1);
    expect(ORCHESTRATION.lessRate).toEqual({ guided: 1 / 5, supported: 1 / 3, independent: 1 / 2 });
    expect(ORCHESTRATION.fullFirst).toBe(1);
    expect(ORCHESTRATION.firstContrastFrom).toBe(3);
    expect(ORCHESTRATION.decidingShown).toEqual({ guided: 'brief', supported: 'fact', independent: 'fact' });
    expect(ORCHESTRATION.askOnFullRate).toBe(1 / 3);
    expect('askBeforeTelling' in ORCHESTRATION).toBe(false);
  });

  describe('a point that asks the neutral question', () => {
    const basis = (over: Record<string, unknown> = {}) => ({ statement: 's9', when: 'w', call: 'expert', placed: false, ...over });
    const askPoint = (ask: unknown, over: Record<string, unknown> = {}) => lessPoint(undefined, { ask, ...over });
    const pressNotice = { notice: 1, question: 'q', tell: 't' };

    test('has no depth and no press, and a scenario has at most one', () => {
      expect(PointSchema.safeParse(askPoint({})).success).toBe(true);
      expect(PointSchema.safeParse(askPoint({ basis: basis() })).success).toBe(true);
      refusedWith(PointSchema.safeParse(askPoint({}, { depth: lightlyDepth() })), /ask/i);
      refusedWith(PointSchema.safeParse(askPoint({}, { press: pressNotice })), /ask/i);
      const one = askPoint({});
      const two = scenario({ points: [one, { ...one, target: 'c2', notices: [{ label: 'z', text: 'z' }] }] });
      expect(ScenarioSchema.safeParse(scenario({ points: [one] })).success).toBe(true);
      refusedWith(ScenarioSchema.safeParse(two), /at most one/i);
      const withOther = scenario({ points: [one, lessPoint(undefined, { target: 'c2', notices: [{ label: 'z', text: 'z' }] })] });
      expect(ScenarioSchema.safeParse(withOther).success).toBe(true);
    });

    test('a basis is trimmed, bounded and strict, and needs the scenario to carry its context', () => {
      expect(PointSchema.safeParse(askPoint({ basis: basis({ when: 'x'.repeat(240) }) })).success).toBe(true);
      expect(PointSchema.safeParse(askPoint({ basis: basis({ when: ` ${'x'.repeat(240)} ` }) })).success).toBe(true);
      for (const bad of [basis({ when: 'x'.repeat(241) }), basis({ when: '   ' }), basis({ statement: ' ' }), basis({ call: 'nobody' }), basis({ placed: 'no' }), basis({ extra: 1 })]) {
        expect(PointSchema.safeParse(askPoint({ basis: bad })).success).toBe(false);
      }
      expect(PointSchema.safeParse(askPoint({ extra: 1 })).success).toBe(false);
      refusedWith(ScenarioSchema.safeParse(scenario({ points: [askPoint({ basis: basis() })] })), /context/i);
      expect(ScenarioSchema.safeParse(scenario({ points: [askPoint({ basis: basis() })], context: aContext() })).success).toBe(true);
      expect(ScenarioSchema.safeParse(scenario({ points: [askPoint({})] })).success).toBe(true);
    });
  });
});
