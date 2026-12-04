import { describe, expect, test } from 'vitest';
import { ContentError, loadContent, rawFromModules } from '@/content/load';
import type { RawContent } from '@/content/load';
import { STOP_WORDS } from '@/content/index-cards';
import { wholeSetRaw } from '@/content/whole-set';
import { rawTestContent, testContent } from '@/test-content';
import { OWN_TEXT_MAX, PointSchema, ScenarioSchema } from '@/content/schema';

const fx = testContent();

describe('frozen test fixtures', () => {
  test('the frozen test fixtures load', () => {
    expect(fx.scenario('friday-signature').points).toHaveLength(3);
    expect(fx.sampleScenario().id).toBe('uptime-promise');
    expect(fx.seeds('guided').map((s) => s.id)).toContain('friday-signature');
  });

  test('seeds leave out the sample scenario', () => {
    expect(fx.seeds('guided').map((s) => s.id)).not.toContain('uptime-promise');
    expect(fx.seeds('supported')).toEqual([]);
  });

  test('card lookups return the right kind', () => {
    expect(fx.habit('why-now').kind).toBe('habit');
    expect(fx.card('liability-caps').kind).toBe('topic');
    expect(() => fx.habit('liability-caps')).toThrow();
    expect(() => fx.card('nope')).toThrow();
    expect(() => fx.scenario('nope')).toThrow();
  });

  test('every fixture is marked unreviewed', () => {
    const ids = ['who-else-is-affected', 'why-now', 'offer-a-yes-if', 'liability-caps'];
    for (const id of ids) expect(fx.card(id).provenance.reviewed).toBe(false);
    for (const id of ['friday-signature', 'uptime-promise']) expect(fx.scenario(id).reviewed).toBe(false);
  });

  test('every fixture card names "draft" as its source, not an internal skill id', () => {
    for (const id of ['who-else-is-affected', 'why-now', 'offer-a-yes-if', 'liability-caps']) {
      expect(fx.card(id).provenance.source_skill).toBe('draft');
    }
  });

  test('the sample speaks US English: who do they call, not ring', () => {
    const text = JSON.stringify(fx.sampleScenario());
    expect(text).not.toMatch(/\bring\?/);
    expect(text).toContain('who do they call?');
  });

  test('the sample\'s hit line ends as a statement, since nothing answers a question there before the closing line', () => {
    const hit = fx.sampleScenario().sample!.answers.find((a) => a.kind === 'hit')!;
    expect(hit.mentor.trim().endsWith('?')).toBe(false);
  });

  test('the frozen test content is not all reviewed', () => {
    expect(fx.allReviewed()).toBe(false);
  });

  test('the friday-signature point on who-else-is-affected carries the specified smaller step', () => {
    const card = fx.habit('who-else-is-affected');
    const point = fx.scenario('friday-signature').points[0];
    expect(point.habit).toBe('who-else-is-affected');
    const crit = card.criteria.find((c) => c.id === point.target)!;
    expect(crit.smaller_steps).toContain('If there is a breach next year, who gets the first phone call, and who writes the check?');
    expect(point.notices[0].text.toLowerCase()).toContain('support');
    expect(point.notices[0].text.toLowerCase()).toContain('finance');
  });

  test('the yes-if point is decided by the idea of a condition, not by one particular term', () => {
    // The key notice decides how the point ends. When it named one answer (a higher stated cap),
    // real models read every other conditional yes as a miss. The stated number is a later notice,
    // and the mentor presses on it instead.
    const point = fx.scenario('friday-signature').points[2];
    expect(point.habit).toBe('offer-a-yes-if');
    const [{ text: key }] = point.notices;
    expect(key.toLowerCase()).toContain('condition');
    expect(key).not.toMatch(/\bcap\b|\bnumber\b|\bsum\b/i);
  });

  test('the yes-if point presses on one idea, the stated number, with a scripted question and telling line', () => {
    const point = fx.scenario('friday-signature').points[2];
    const press = point.press!;
    const pressed = point.notices[press.notice].text;
    expect(press.notice).toBeGreaterThanOrEqual(1);
    expect(pressed).toMatch(/stated limit, a number/);
    // One idea only, so a reader cannot mark it shown, or not shown, for something else in the
    // sentence. "Higher for data breaches" was a second idea: it got an answer that kept the
    // standard cap pressed for a number it had already given.
    expect(pressed).not.toMatch(/usage logs|this afternoon|higher/i);
    expect(pressed).toMatch(/never removed/);
    expect((press.question.match(/\?/g) ?? []).length).toBe(1);
    expect(press.question.trim().endsWith('?')).toBe(true);
    // It asks for the pressed idea itself, so a short reply can supply it.
    expect(press.question).toMatch(/what number/i);
    expect(press.tell).not.toMatch(/\?/);
    expect(press.tell).toMatch(/number|sum|multiple/i);
  });

  test('a press must name a notice that exists and is not the key one', () => {
    const base = fx.scenario('friday-signature').points[2];
    const withNotice = (notice: number) => PointSchema.safeParse({ ...base, press: { ...base.press!, notice } });
    expect(withNotice(1).success).toBe(true);
    expect(withNotice(base.notices.length - 1).success).toBe(true);
    expect(withNotice(0).success).toBe(false);
    expect(withNotice(base.notices.length).success).toBe(false);
    expect(withNotice(1.5).success).toBe(false);
    expect(PointSchema.safeParse({ ...base, press: { notice: 1, question: '', tell: 'x' } }).success).toBe(false);
    expect(PointSchema.safeParse({ ...base, press: { notice: 1, question: 'x?', tell: '' } }).success).toBe(false);
    const { press: _none, ...plain } = base;
    expect(PointSchema.safeParse(plain).success).toBe(true);
  });

  test('a press is short enough that its prompts always fit: an over-long one fails to load, not at the learner’s turn', () => {
    const base = fx.scenario('friday-signature').points[2];
    const withPress = (over: object) => PointSchema.safeParse({ ...base, press: { ...base.press!, ...over } });
    expect(withPress({ question: `${'q'.repeat(299)}?` }).success).toBe(true);
    expect(withPress({ question: `${'q'.repeat(300)}?` }).success).toBe(false);
    expect(withPress({ tell: 't'.repeat(600) }).success).toBe(true);
    expect(withPress({ tell: 't'.repeat(601) }).success).toBe(false);
  });

  // Mentor voice: everything the mentor says or the learner is shown as the mentor's teaching.
  // Colleague voice (ask.text, brief, facts[].text) and topic-card definitions are out of scope.
  const habitIds = ['who-else-is-affected', 'why-now', 'offer-a-yes-if'];
  const scenarioIds = ['friday-signature', 'uptime-promise'];

  function mentorCopy() {
    const all: { where: string; text: string }[] = [];
    const add = (where: string, text: string) => all.push({ where, text });
    const questions: { where: string; text: string }[] = [];
    const q = (where: string, text: string) => { add(where, text); questions.push({ where, text }); };

    for (const id of habitIds) {
      const c = fx.habit(id);
      for (const [k, v] of [['one_line', c.one_line]] as const) add(`${id}.${k}`, v);
      c.when_to_use.forEach((s, i) => add(`${id}.when_to_use.${i}`, s));
      c.when_not.forEach((s, i) => add(`${id}.when_not.${i}`, s));
      c.key_ideas.forEach((s, i) => add(`${id}.key_ideas.${i}`, s));
      c.misconceptions.forEach((s, i) => add(`${id}.misconceptions.${i}`, s));
      c.examples.forEach((s, i) => add(`${id}.examples.${i}`, s));
      c.pitfalls.forEach((p, i) => { add(`${id}.pitfalls.${i}.sign`, p.sign); add(`${id}.pitfalls.${i}.remedy`, p.remedy); });
      add(`${id}.levels.novice`, c.levels.novice); add(`${id}.levels.competent`, c.levels.competent); add(`${id}.levels.expert`, c.levels.expert);
      for (const [w, stems] of Object.entries(c.question_stems)) stems!.forEach((s, i) => q(`${id}.question_stems.${w}.${i}`, s));
      for (const cr of c.criteria) {
        add(`${id}.${cr.id}.statement`, cr.statement);
        add(`${id}.${cr.id}.reasoning`, cr.reasoning);
        q(`${id}.${cr.id}.nudge`, cr.nudge);
        cr.smaller_steps.forEach((s, i) => q(`${id}.${cr.id}.smaller_steps.${i}`, s));
      }
    }
    for (const id of scenarioIds) {
      const s = fx.scenario(id);
      s.points.forEach((p, i) => {
        q(`${id}.points.${i}.question`, p.question);
        p.notices.forEach((n, j) => add(`${id}.points.${i}.notices.${j}`, n.text));
        add(`${id}.points.${i}.reveal`, p.reveal);
        if (p.press) {
          q(`${id}.points.${i}.press.question`, p.press.question);
          add(`${id}.points.${i}.press.tell`, p.press.tell);
        }
      });
      s.suggestions.forEach((g) => q(`${id}.suggestions.${g.id}`, g.text));
      s.advise.good_points.forEach((g, i) => add(`${id}.advise.good_points.${i}`, g));
      add(`${id}.variant.why`, s.variant.why);
      for (const f of s.facts) add(`${id}.facts.${f.id}.why`, f.why);
      if (s.sample) {
        const m = s.sample;
        m.answers.forEach((a, i) => q(`${id}.sample.answers.${i}.mentor`, a.mentor));
        q(`${id}.sample.nudge`, m.nudge);
        q(`${id}.sample.smaller.question`, m.smaller.question);
        m.smaller.answers.forEach((a, i) => q(`${id}.sample.smaller.answers.${i}.mentor`, a.mentor));
        add(`${id}.sample.reveal`, m.reveal);
        add(`${id}.sample.closing`, m.closing);
      }
    }
    return { all, questions };
  }

  test('no mentor-voice string says wrong, incorrect or offers generic praise', () => {
    const { all } = mentorCopy();
    expect(all.length).toBeGreaterThan(100);
    const banned = /\b(wrong|incorrect|great job|good job|good thinking|well done|excellent|nice work)\b/i;
    expect(all.filter((c) => banned.test(c.text)).map((c) => c.where)).toEqual([]);
  });

  test('no mentor-voice question, nudge or smaller step holds more than one question mark', () => {
    const { questions } = mentorCopy();
    expect(questions.length).toBeGreaterThan(20);
    expect(questions.filter((c) => (c.text.match(/\?/g) ?? []).length > 1).map((c) => c.where)).toEqual([]);
  });

  test('the mentor-voice checks cover the press on the yes-if point', () => {
    const { all, questions } = mentorCopy();
    expect(questions.map((c) => c.where)).toContain('friday-signature.points.2.press.question');
    expect(all.map((c) => c.where)).toContain('friday-signature.points.2.press.tell');
  });
});

describe('cross-reference checks', () => {
  const base = () => {
    // who-else-is-affected and liability-caps first; the other two because its links name them.
    const cards = ['who-else-is-affected', 'liability-caps', 'why-now', 'offer-a-yes-if']
      .map((id) => JSON.parse(JSON.stringify(fx.card(id))));
    const sc = JSON.parse(JSON.stringify(fx.scenario('uptime-promise')));
    return { cards, sc };
  };

  test('a consistent set loads', () => {
    const { cards, sc } = base();
    expect(() => loadContent({ cards, scenarios: [sc] })).not.toThrow();
  });

  test('every problem is reported at once', () => {
    const { cards, sc } = base();
    sc.points = [
      { ...sc.points[0], habit: 'no-such-habit' },
      { ...sc.points[0], target: 'no-such-criterion' },
    ];
    sc.suggestions[0].fact = 'no-such-fact';
    sc.topics = ['who-else-is-affected'];
    let err: unknown;
    try { loadContent({ cards, scenarios: [sc] }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ContentError);
    expect((err as ContentError).problems).toHaveLength(4);
  });

  test('a schema failure is reported with its file and does not stop other checks', () => {
    const { cards, sc } = base();
    const bad = { ...JSON.parse(JSON.stringify(sc)), id: 'second', sizing: { stakes: 9, complexity: 1, reversibility: 1, time: 1 } };
    let err: unknown;
    try { loadContent({ cards, scenarios: [sc, bad] }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ContentError);
    expect((err as ContentError).problems.some((p) => p.includes('sizing'))).toBe(true);
  });

  test('exactly one scenario must carry a sample', () => {
    const { cards, sc } = base();
    const none = { ...sc }; delete none.sample;
    expect(() => loadContent({ cards, scenarios: [none] })).toThrow(ContentError);
    const two = { ...sc, id: 'again' };
    expect(() => loadContent({ cards, scenarios: [sc, two] })).toThrow(ContentError);
  });

  test('a suggestion and its fact must share a question word', () => {
    const { cards, sc } = base();
    sc.suggestions[0].fact = sc.facts.find((f: { word: string }) => f.word !== sc.suggestions[0].word).id;
    let err: unknown;
    try { loadContent({ cards, scenarios: [sc] }); } catch (e) { err = e; }
    expect((err as ContentError).problems).toHaveLength(1);
  });

  test('a point on a map-depth habit card is rejected', () => {
    const { cards, sc } = base();
    cards[0].depth = 'map';
    let err: unknown;
    try { loadContent({ cards, scenarios: [sc] }); } catch (e) { err = e; }
    expect((err as ContentError).problems).toEqual([expect.stringContaining('teaching depth')]);
  });

  test('allReviewed is true only when every card and every scenario is reviewed', () => {
    const reviewed = () => {
      const { cards, sc } = base();
      for (const c of cards) c.provenance.reviewed = true;
      sc.reviewed = true;
      return { cards, sc };
    };
    const all = reviewed();
    expect(loadContent({ cards: all.cards, scenarios: [all.sc] }).allReviewed()).toBe(true);
    const oneCard = reviewed();
    oneCard.cards[1].provenance.reviewed = false;
    expect(loadContent({ cards: oneCard.cards, scenarios: [oneCard.sc] }).allReviewed()).toBe(false);
    const theScenario = reviewed();
    theScenario.sc.reviewed = false;
    expect(loadContent({ cards: theScenario.cards, scenarios: [theScenario.sc] }).allReviewed()).toBe(false);
  });

  describe('links between cards', () => {
    // A universal-layer card for general moves to name: a frozen habit card with one change of id and layer.
    const universal = (id = 'u-made-up') => {
      const u = JSON.parse(JSON.stringify(fx.habit('why-now')));
      u.id = id; u.layer = 'universal'; u.depth = 'map';
      u.links = { comes_after: [], works_with: [], general_moves: [] };
      return u;
    };
    const problemsOf = (cards: any[], sc: any): string[] => {
      try { loadContent({ cards, scenarios: [sc] }); } catch (e) { if (e instanceof ContentError) return e.problems; throw e; }
      return [];
    };
    const card = (cards: any[], id: string) => cards.find((c) => c.id === id);
    const move = (to: string, reviewed = true) => ({ card: to, adds: 'A made-up sentence.', reviewed });

    test('the frozen links all resolve', () => {
      const { cards, sc } = base();
      expect(problemsOf(cards, sc)).toEqual([]);
    });

    test.each([
      ['comes_after', 'who-else-is-affected'],
      ['works_with', 'who-else-is-affected'],
      ['works_with', 'liability-caps'],
    ])('%s on %s naming a card that is not loaded is a problem naming the card and the id', (list, id) => {
      const { cards, sc } = base();
      card(cards, id).links[list] = ['no-such-card'];
      expect(problemsOf(cards, sc)).toEqual([expect.stringMatching(new RegExp(`^card ${id}: links\\.${list} names no-such-card,`))]);
    });

    test('a habit card\'s comes_after and works_with must name habit cards; a topic card\'s works_with may name either kind', () => {
      const habitToTopic = base();
      card(habitToTopic.cards, 'why-now').links.comes_after = ['liability-caps'];
      card(habitToTopic.cards, 'why-now').links.works_with = ['liability-caps'];
      expect(problemsOf(habitToTopic.cards, habitToTopic.sc)).toEqual([
        expect.stringContaining('card why-now: links.comes_after names liability-caps'),
        expect.stringContaining('card why-now: links.works_with names liability-caps'),
      ]);
      const topicToBoth = base();
      const topic2 = { ...JSON.parse(JSON.stringify(fx.card('liability-caps'))), id: 'second-topic', links: { works_with: [] } };
      card(topicToBoth.cards, 'liability-caps').links.works_with = ['why-now', 'second-topic'];
      expect(problemsOf([...topicToBoth.cards, topic2], topicToBoth.sc)).toEqual([]);
    });

    test('a general move must name a loaded universal-layer habit card', () => {
      const ok = base();
      card(ok.cards, 'why-now').links.general_moves = [move('u-made-up')];
      expect(problemsOf([...ok.cards, universal()], ok.sc)).toEqual([]);

      const missing = base();
      card(missing.cards, 'why-now').links.general_moves = [move('u-not-loaded')];
      expect(problemsOf([...missing.cards, universal()], missing.sc)).toEqual([
        expect.stringMatching(/^card why-now: links\.general_moves names u-not-loaded,/),
      ]);

      const expert = base();
      card(expert.cards, 'why-now').links.general_moves = [move('offer-a-yes-if')];
      expect(problemsOf(expert.cards, expert.sc)).toEqual([
        expect.stringMatching(/^card why-now: links\.general_moves names offer-a-yes-if,.*universal/),
      ]);

      const topic = base();
      card(topic.cards, 'why-now').links.general_moves = [move('liability-caps')];
      expect(problemsOf(topic.cards, topic.sc)).toEqual([expect.stringMatching(/^card why-now: links\.general_moves names liability-caps,/)]);
    });

    test('general moves on a universal-layer card are a problem', () => {
      const { cards, sc } = base();
      const u = universal(); const v = universal('u-other');
      u.links.general_moves = [move('u-other')];
      expect(problemsOf([...cards, u, v], sc)).toEqual([expect.stringMatching(/^card u-made-up: .*general_moves.*universal/)]);
    });

    test.each([
      ['why-now', 'comes_after'],
      ['why-now', 'works_with'],
      ['liability-caps', 'works_with'],
    ])('%s naming itself in %s is a problem', (id, list) => {
      const { cards, sc } = base();
      card(cards, id).links[list] = [id];
      expect(problemsOf(cards, sc)).toEqual([expect.stringMatching(new RegExp(`^card ${id}: links\\.${list} names the card itself`))]);
    });

    test('a universal card naming itself in general_moves is a problem about itself, not only about general moves', () => {
      const { cards, sc } = base();
      const u = universal();
      u.links.general_moves = [move('u-made-up')];
      expect(problemsOf([...cards, u], sc)).toContainEqual(expect.stringMatching(/^card u-made-up: links\.general_moves names the card itself/));
    });

    test('allReviewed is false when one general move is unreviewed and everything else is reviewed', () => {
      const reviewed = (moveReviewed: boolean) => {
        const { cards, sc } = base();
        const all = [...cards, universal()];
        for (const c of all) c.provenance.reviewed = true;
        sc.reviewed = true;
        card(all, 'why-now').links.general_moves = [move('u-made-up', moveReviewed)];
        return loadContent({ cards: all, scenarios: [sc] }).allReviewed();
      };
      expect(reviewed(true)).toBe(true);
      expect(reviewed(false)).toBe(false);
    });
  });

  test('the sample script must point at a real point', () => {
    const { cards, sc } = base();
    sc.sample.point = 5;
    expect(() => loadContent({ cards, scenarios: [sc] })).toThrow(ContentError);
  });

  test('a sample answer naming a notice the point lacks is a content problem', () => {
    const { cards, sc } = base();
    sc.sample.answers[0].shows = [0, 3];
    let err: unknown;
    try { loadContent({ cards, scenarios: [sc] }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ContentError);
    expect((err as ContentError).problems.some((p) => p.includes('shows'))).toBe(true);
  });

  test('a smaller-step sample answer naming a notice the point lacks is a content problem', () => {
    const { cards, sc } = base();
    sc.sample.smaller.answers[0].shows = [0, 3];
    let err: unknown;
    try { loadContent({ cards, scenarios: [sc] }); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(ContentError);
    expect((err as ContentError).problems).toEqual([expect.stringContaining('sample.smaller.answers.0.shows names a notice')]);
  });

  describe('a label must not give itself away in the point’s own text', () => {
    const planted = (where: (sc: any, card: any, label: string) => void) => {
      const { cards, sc } = base();
      const point = sc.points[0];
      const label = point.notices[1].label;
      const card = cards.find((c: { id: string }) => c.id === point.habit);
      where(sc, card, label.toUpperCase());
      let err: unknown;
      try { loadContent({ cards, scenarios: [sc] }); } catch (e) { err = e; }
      return { err, label };
    };
    test.each<[string, (sc: any, card: any, label: string) => void]>([
      ['the question', (sc, _c, l) => { sc.points[0].question = `${sc.points[0].question} Think: ${l}.`; }],
      ['the press question', (sc, _c, l) => { sc.points[0].press = { notice: 1, question: `What about ${l}?`, tell: 'A telling line.' }; }],
      ['the criterion’s nudge', (sc, c, l) => { c.criteria.find((x: { id: string }) => x.id === sc.points[0].target).nudge = `Consider: ${l}.`; }],
      ['a smaller step', (sc, c, l) => { const crit = c.criteria.find((x: { id: string }) => x.id === sc.points[0].target); crit.smaller_steps = [crit.smaller_steps[0], `And ${l}?`]; }],
    ])('in %s, case-insensitive, is a content problem that names the label', (_where, plant) => {
      const { err, label } = planted(plant);
      expect(err).toBeInstanceOf(ContentError);
      expect((err as ContentError).problems).toEqual([expect.stringContaining(`"${label}"`)]);
    });
    test('the frozen test scenarios pass', () => {
      expect(() => loadContent(rawTestContent())).not.toThrow();
    });
  });
});

describe('frozen test labels', () => {
  test('every frozen test point labels every notice', () => {
    for (const sc of [fx.scenario('friday-signature'), fx.sampleScenario()])
      for (const p of sc.points) for (const n of p.notices) expect(n.label.trim()).not.toBe('');
  });
});

describe('bundled content and test content', () => {
  // The only test that reads the whole bundled set at once: reviewed content will replace it. The app
  // never loads the set whole (it fetches a card's body when a session uses it), so this is where the
  // complete set is still checked before a learner depends on it.
  test('the whole bundled set loads', () => {
    const raw = wholeSetRaw();
    expect(raw.cards.length).toBeGreaterThan(0);
    const c = loadContent(raw);
    expect(c.sampleScenario().sample).toBeDefined();
    // Every card loads, sample-only ones too (topics() lists only those a written scenario may lean on).
    const ids = raw.cards.map((x) => (x as { id: string }).id);
    expect(new Set(ids).size).toBe(raw.cards.length);
    for (const id of ids) expect(c.card(id).id).toBe(id);
    expect(c.habits().length + c.topics().length + ids.filter((id) => c.card(id).kind === 'topic' && c.sampleOnly(id)).length).toBe(raw.cards.length);
  });

  test('test content is its own frozen set', () => {
    const raw = rawTestContent();
    const ids = (items: unknown[]) => items.map((i) => (i as { id: string }).id).sort();
    expect(ids(raw.cards)).toEqual(['liability-caps', 'offer-a-yes-if', 'who-else-is-affected', 'why-now']);
    expect(ids(raw.scenarios)).toEqual(['friday-signature', 'uptime-promise']);
    const c = testContent();
    expect(c.scenario('friday-signature').points).toHaveLength(3);
    expect(raw.scenarios.filter((s) => (s as { sample?: unknown }).sample)).toHaveLength(1);
    expect(c.sampleScenario().id).toBe('uptime-promise');
  });
});

describe('content the picker and the generator can ask', () => {
  const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
  const frozenCards = () => ['who-else-is-affected', 'liability-caps', 'why-now', 'offer-a-yes-if'].map((id) => clone(fx.card(id))) as any[];
  const sample = () => clone(fx.scenario('uptime-promise')) as any;
  const problemsOf = (raw: RawContent): string[] => {
    try { loadContent(raw); } catch (e) { if (e instanceof ContentError) return e.problems; throw e; }
    return [];
  };
  const order = (habits: string[], closes_with: string | null = null, other_side: string | null = null) => ({ habits, closes_with, other_side });

  /** An own scenario built from friday-signature: one notice per point, no press, no suggestions or facts. */
  const ownScenario = (over: Record<string, unknown> = {}) => {
    const fs = clone(fx.scenario('friday-signature')) as any;
    return {
      ...fs,
      id: 'own-made-up',
      source: 'own',
      own: {
        text: 'A made-up situation at a made-up company.',
        restated: 'A made-up restatement.',
        stated: ['A made-up fact.'],
        counsel: [{ word: 'who', question: 'Who else is affected?', why: 'A made-up reason.' }],
        hypothetical: 'Suppose the date moved.',
      },
      suggestions: [],
      facts: [],
      points: fs.points.map((p: any) => ({ habit: p.habit, target: p.target, question: p.question, notices: [p.notices[0]], reveal: p.reveal })),
      reviewed: false,
      ...over,
    };
  };

  describe('order', () => {
    test('with no order file the order is expert before universal, by tier, then id', () => {
      expect(fx.order()).toEqual({ habits: ['offer-a-yes-if', 'who-else-is-affected', 'why-now'], ranked: 0, closesWith: null, otherSide: null });
      const cards = frozenCards();
      const set = (id: string, layer: string, tier: number) => Object.assign(cards.find((c) => c.id === id), { layer, tier });
      set('offer-a-yes-if', 'universal', 1);
      set('why-now', 'expert', 3);
      set('who-else-is-affected', 'expert', 2);
      expect(loadContent({ cards, scenarios: [sample()] }).order().habits).toEqual(['who-else-is-affected', 'why-now', 'offer-a-yes-if']);
    });

    test('the lead\'s order comes first and unlisted teaching habits follow', () => {
      const c = loadContent({ cards: frozenCards(), scenarios: [sample()], order: order(['why-now'], 'offer-a-yes-if', 'who-else-is-affected') });
      expect(c.order()).toEqual({ habits: ['why-now', 'offer-a-yes-if', 'who-else-is-affected'], ranked: 1, closesWith: 'offer-a-yes-if', otherSide: 'who-else-is-affected' });
    });

    test.each([
      ['a map-depth card', 'why-now', (cards: any[]) => { cards.find((c) => c.id === 'why-now').depth = 'map'; }],
      ['a topic card', 'liability-caps', () => {}],
      ['a missing id', 'no-such-card', () => {}],
    ])('an order naming %s is a content problem', (_what, id, change) => {
      const cards = frozenCards();
      change(cards);
      const problems = problemsOf({ cards, scenarios: [sample()], order: order([id]) });
      expect(problems).toEqual([expect.stringContaining(id)]);
      expect(problems[0]).toMatch(/^order:/);
    });

    test('an id listed twice, or a closes_with or other_side that is not a teaching habit, is a content problem', () => {
      expect(problemsOf({ cards: frozenCards(), scenarios: [sample()], order: order(['why-now', 'why-now']) }))
        .toEqual([expect.stringMatching(/^order: .*why-now.*twice/)]);
      expect(problemsOf({ cards: frozenCards(), scenarios: [sample()], order: order([], 'liability-caps', 'nope') }))
        .toEqual([expect.stringMatching(/^order: closes_with .*liability-caps/), expect.stringMatching(/^order: other_side .*nope/)]);
      const malformed = problemsOf({ cards: frozenCards(), scenarios: [sample()], order: { habits: [] } });
      expect(malformed.length).toBeGreaterThan(0);
      for (const p of malformed) expect(p).toMatch(/^order: /);
    });

    test('the order file is not loaded as a card', () => {
      const card = clone(fx.card('why-now'));
      const theOrder = order(['why-now']);
      const raw = rawFromModules(
        { '../../../cards/why-now.json': card, '../../../cards/_order.json': theOrder },
        { '../../../scenarios/uptime-promise.json': sample() },
        { '../../../cards/_order.json': theOrder },
      );
      expect(raw.cards).toEqual([card]);
      expect(raw.order).toEqual(theOrder);
      expect(rawFromModules({ '../../../cards/why-now.json': card }, {}, {}).order).toBeUndefined();
    });
  });

  test('teachable is every teaching-depth habit card, in order, and nothing else decides it', () => {
    const cards = frozenCards();
    const map = { ...clone(fx.habit('why-now')), id: 'map-made-up', depth: 'map', links: { comes_after: [], works_with: [], general_moves: [] } };
    cards.find((c) => c.id === 'why-now').provenance.reviewed = true;
    const c = loadContent({ cards: [...cards, map], scenarios: [sample()], order: order(['why-now', 'who-else-is-affected']) });
    expect(c.teachable().map((h) => h.id)).toEqual(['why-now', 'who-else-is-affected', 'offer-a-yes-if']);
    expect(c.teachable().map((h) => h.id)).toEqual(c.order().habits);
    // An unreviewed teaching card is taught: there is no review gate.
    expect(c.teachable().filter((h) => !h.provenance.reviewed).map((h) => h.id)).toEqual(['who-else-is-affected', 'offer-a-yes-if']);
    expect(c.habits().map((h) => h.id).sort()).toEqual(['map-made-up', 'offer-a-yes-if', 'who-else-is-affected', 'why-now']);
    expect(c.topics().map((t) => t.id)).toEqual(['liability-caps']);
  });

  describe('one scenario check', () => {
    const broken: [string, (s: any) => void][] = [
      ['an unknown habit', (s) => { s.points[0].habit = 'no-such-habit'; }],
      ['a map-depth habit', (s) => { s.points[1].habit = 'map-made-up'; }],
      ['an unknown target', (s) => { s.points[1].target = 'no-such-criterion'; }],
      ['a label in the question', (s) => { s.points[0].question = `${s.points[0].question} ${s.points[0].notices[1].label}?`; }],
      ['an unknown topic', (s) => { s.topics = ['no-such-topic']; }],
    ];
    const map = () => ({ ...clone(fx.habit('why-now')), id: 'map-made-up', depth: 'map', links: { comes_after: [], works_with: [], general_moves: [] } });

    test.each(broken)('check reports for one scenario exactly what loading it reports: %s', (_what, breakIt) => {
      const s = clone(fx.scenario('friday-signature')) as any;
      breakIt(s);
      const cards = [...frozenCards(), map()];
      const loaded = loadContent({ cards, scenarios: [sample()] });
      const found = loaded.check(s);
      expect(found.length).toBeGreaterThan(0);
      expect(problemsOf({ cards, scenarios: [sample(), s] })).toEqual(found);
    });

    test('check finds nothing in a scenario that loads', () => {
      expect(fx.check(fx.scenario('friday-signature'))).toEqual([]);
    });

    test('check passes an own scenario whose points name teaching-depth habits and their criteria', () => {
      const own = ScenarioSchema.parse(ownScenario());
      expect(fx.check(own)).toEqual([]);
      const off = ScenarioSchema.parse(ownScenario({ points: [{ ...own.points[0], target: 'no-such-criterion' }] }));
      expect(fx.check(off)).toEqual([expect.stringContaining('no-such-criterion')]);
    });
  });

  test('withScenarios() answers for an extra scenario, never lists it as a seed, and a bundled id wins', () => {
    const extra = ScenarioSchema.parse({ ...clone(fx.scenario('friday-signature')), id: 'extra-made-up', source: 'generated' });
    const clash = ScenarioSchema.parse({ ...clone(fx.scenario('friday-signature')), title: 'A made-up other title' });
    const c = fx.withScenarios([extra, clash]);
    expect(c.scenario('extra-made-up')).toEqual(extra);
    expect(c.scenario('friday-signature').title).toBe(fx.scenario('friday-signature').title);
    expect(c.seeds('guided').map((s) => s.id)).toEqual(fx.seeds('guided').map((s) => s.id));
    expect(() => fx.scenario('extra-made-up')).toThrow();
    expect(c.teachable()).toEqual(fx.teachable());
    expect(c.sampleScenario()).toEqual(fx.sampleScenario());
  });

  describe('the scenario format admits own scenarios', () => {
    const seed = () => clone(fx.scenario('friday-signature')) as any;
    test('a seed still needs six suggestions, one per question word; an own scenario has none', () => {
      expect(ScenarioSchema.safeParse(seed()).success).toBe(true);
      expect(ScenarioSchema.safeParse({ ...seed(), suggestions: seed().suggestions.slice(0, 5) }).success).toBe(false);
      expect(ScenarioSchema.safeParse({ ...seed(), suggestions: [] }).success).toBe(false);
      expect(ScenarioSchema.safeParse({ ...seed(), source: 'generated', suggestions: [] }).success).toBe(false);
      expect(ScenarioSchema.safeParse(ownScenario()).success).toBe(true);
      expect(ScenarioSchema.safeParse(ownScenario({ suggestions: seed().suggestions })).success).toBe(false);
    });

    test.each<[string, Record<string, unknown> | ((s: any) => void)]>([
      ['without its own block', (s) => { delete s.own; }],
      ['with a fact', (s) => { s.facts = [clone(fx.scenario('friday-signature')).facts[0]]; }],
      ['with two notices on a point', (s) => { s.points[0].notices = fx.scenario('friday-signature').points[0].notices.slice(0, 2); }],
      ['with a press', (s) => { s.points[2].press = { notice: 0, question: 'What number?', tell: 'A number.' }; }],
      ['with a sample', (s) => { s.sample = clone(fx.sampleScenario().sample); s.sample.point = 0; }],
      ['marked reviewed', (s) => { s.reviewed = true; }],
    ])('an own scenario %s is refused', (_what, change) => {
      const s = ownScenario();
      expect(ScenarioSchema.safeParse(s).success).toBe(true);
      (change as (s: any) => void)(s);
      expect(ScenarioSchema.safeParse(s).success).toBe(false);
    });

    test('a press on an own point is refused whatever notice it names', () => {
      // With one notice a point has no notice a press may name (PointSchema), so the own rule's
      // "no press" is implied as well as stated; this pins the outcome, not which rule gives it.
      const s = ownScenario();
      s.points[0].notices = [s.points[0].notices[0]];
      const r = ScenarioSchema.safeParse({ ...s, points: [{ ...s.points[0], press: { notice: 1, question: 'What number?', tell: 'A number.' } }] });
      expect(r.success).toBe(false);
      expect(r.error!.issues.some((i) => /press/.test(i.message))).toBe(true);
    });

    test('a seed carrying an own block is refused', () => {
      expect(ScenarioSchema.safeParse({ ...seed(), own: ownScenario().own }).success).toBe(false);
      expect(ScenarioSchema.safeParse({ ...seed(), source: 'generated', own: ownScenario().own }).success).toBe(false);
    });

    test('the own block caps what the learner sent at OWN_TEXT_MAX', () => {
      const withText = (text: string) => ScenarioSchema.safeParse(ownScenario({ own: { ...ownScenario().own, text } })).success;
      expect(withText('x'.repeat(OWN_TEXT_MAX))).toBe(true);
      expect(withText('x'.repeat(OWN_TEXT_MAX + 1))).toBe(false);
    });
  });

  describe('the selection index', () => {
    /** A teaching habit card with the given trigger text; everything else from why-now, links cleared. */
    const habitCard = (id: string, text: { name?: string; one_line?: string; when_to_use?: string[]; when_not?: string[]; tags?: string[] } = {}, links: any = {}) => ({
      ...clone(fx.habit('why-now')),
      id,
      name: text.name ?? `Card ${id}`,
      one_line: text.one_line ?? 'Plain.',
      when_to_use: text.when_to_use ?? ['Plain.'],
      when_not: text.when_not ?? ['Plain.'],
      tags: text.tags ?? [],
      links: { comes_after: [], works_with: [], general_moves: [], ...links },
    });
    /** The sample's habit, its links cleared so the made-up cards stand alone. */
    const anchor = () => ({ ...clone(fx.habit('who-else-is-affected')), links: { comes_after: [], works_with: [], general_moves: [] } });
    const universal = { ...habitCard('u-made-up'), layer: 'universal', depth: 'map' };
    const three = () => [
      habitCard('alpha', { name: 'Escrow source code', one_line: 'Release triggers matter.', when_to_use: ['Vendor insolvency looms'], when_not: ['Hosted software only'], tags: ['escrow', 'plain'] }, { works_with: ['beta'], general_moves: [{ card: 'u-made-up', adds: 'x', reviewed: false }] }),
      habitCard('beta', { name: 'Hosted uptime', one_line: 'Service credits rarely compensate.', when_to_use: ['Hosted software outages'] }),
      habitCard('gamma', { name: 'Gamma', one_line: 'Quiet.' }, { comes_after: ['beta'], general_moves: [{ card: 'u-made-up', adds: 'x', reviewed: false }] }),
    ];
    const topic = { ...clone(fx.card('liability-caps')), links: { works_with: ['beta', 'gamma'] } };

    test('the index has one entry per teachable card, with its trigger words, its "when not" words, its links in both directions and the topics that name it', () => {
      const c = loadContent({ cards: [anchor(), universal, ...three(), topic], scenarios: [sample()] });
      const index = c.index();
      expect(index.entries.map((e) => e.id)).toEqual(c.teachable().map((h) => h.id));
      expect(index.entries.map((e) => e.id).sort()).toEqual(['alpha', 'beta', 'gamma', 'who-else-is-affected']);
      const entry = (id: string) => index.entries.find((e) => e.id === id)!;
      expect([...entry('alpha').words].sort()).toEqual(['code', 'escrow', 'insolv', 'looms', 'matter', 'plain', 'releas', 'source', 'trigge', 'vendor'].sort());
      expect([...entry('alpha').notWords].sort()).toEqual(['hosted', 'softwa']);
      expect(entry('alpha')).toMatchObject({ layer: 'expert', tier: 2 });
      // alpha names beta; gamma comes after beta. alpha and gamma only share a general move: not linked.
      expect([...entry('alpha').linked].sort()).toEqual(['beta']);
      expect([...entry('beta').linked].sort()).toEqual(['alpha', 'gamma']);
      expect([...entry('gamma').linked].sort()).toEqual(['beta']);
      expect([...entry('alpha').moves]).toEqual(['u-made-up']);
      expect([...entry('beta').moves]).toEqual([]);
      expect([...entry('who-else-is-affected').linked]).toEqual([]);
      expect([...entry('beta').topics]).toEqual(['liability-caps']);
      expect([...entry('alpha').topics]).toEqual([]);
      expect(c.index()).toBe(index);
    });

    test('an expert card and the teachable universal card its general move names are linked both ways; at map depth, nothing', () => {
      const expert = habitCard('delta', {}, { general_moves: [{ card: 'u-teach', adds: 'x', reviewed: false }] });
      const teach = { ...habitCard('u-teach'), layer: 'universal' };
      const linkedOf = (u: any) => {
        const index = loadContent({ cards: [anchor(), expert, u], scenarios: [sample()] }).index();
        return (id: string) => [...(index.entries.find((e) => e.id === id)?.linked ?? [])];
      };
      const atTeaching = linkedOf(teach);
      expect(atTeaching('delta')).toEqual(['u-teach']);
      expect(atTeaching('u-teach')).toEqual(['delta']);
      const index = loadContent({ cards: [anchor(), expert, teach], scenarios: [sample()] }).index();
      expect([...index.entries.find((e) => e.id === 'u-teach')!.moves]).toEqual(['u-teach']);
      expect([...index.entries.find((e) => e.id === 'delta')!.moves]).toEqual(['u-teach']);
      const atMap = linkedOf({ ...teach, depth: 'map' });
      expect(atMap('delta')).toEqual([]);
      expect(atMap('u-teach')).toEqual([]);
    });

    test('cards that only share a general move are not in each other\'s linked set, and sharedMoves is higher for a rare move than for a popular one', () => {
      const mapUniversal = (id: string) => ({ ...habitCard(id), layer: 'universal', depth: 'map' });
      const moves = (...ids: string[]) => ({ general_moves: ids.map((card) => ({ card, adds: 'x', reviewed: false })) });
      const c = loadContent({
        cards: [
          anchor(), mapUniversal('u-rare'), mapUniversal('u-pop'),
          habitCard('p1', {}, moves('u-rare', 'u-pop')), habitCard('p2', {}, moves('u-rare', 'u-pop')),
          habitCard('p3', {}, moves('u-pop')), habitCard('p4', {}, moves('u-pop')),
        ],
        scenarios: [sample()],
      });
      const index = c.index();
      const e = (id: string) => index.entries.find((x) => x.id === id)!;
      expect(index.entries).toHaveLength(5);
      for (const id of ['p1', 'p2', 'p3', 'p4']) expect([...e(id).linked]).toEqual([]);
      // u-rare: 2 of 5 entries; u-pop: 4 of 5. p1 and p2 share both: the rarer counts.
      expect(index.sharedMoves(e('p1'), e('p2'))).toBeCloseTo(1 - Math.log(2) / Math.log(5), 12);
      expect(index.sharedMoves(e('p2'), e('p1'))).toBeCloseTo(1 - Math.log(2) / Math.log(5), 12);
      expect(index.sharedMoves(e('p3'), e('p4'))).toBeCloseTo(1 - Math.log(4) / Math.log(5), 12);
      expect(index.sharedMoves(e('p1'), e('p3'))).toBeCloseTo(1 - Math.log(4) / Math.log(5), 12);
      expect(index.sharedMoves(e('p1'), e('p2'))).toBeGreaterThan(index.sharedMoves(e('p3'), e('p4')));
      expect(index.sharedMoves(e('p1'), e('who-else-is-affected'))).toBe(0);
      expect(index.sharedMoves(e('p1'), e('p1'))).toBe(0);
    });

    test('an accented word and its plain form are one stem; an accented letter does not split a word', () => {
      const index = fx.index();
      expect(index.stems('café')).toEqual(index.stems('cafe'));
      expect(index.stems('Résumé naïve façade')).toEqual(['resume', 'naive', 'facade']);
      expect(index.stems('Société générale')).toEqual(['societ', 'genera']);
    });

    test('stems are lower case, four letters or more, without stop words, cut to six letters', () => {
      const index = fx.index();
      expect(index.stems('When the Vendor would SHIP software, with an API')).toEqual(['vendor', 'ship', 'softwa']);
      for (const w of ['when', 'that', 'with', 'from', 'this', 'have']) expect(STOP_WORDS.has(w)).toBe(true);
    });

    test('a word every card uses weighs nothing, and a word one card uses weighs most', () => {
      const c = loadContent({ cards: [anchor(), universal, ...three(), topic], scenarios: [sample()] });
      const index = c.index();
      const n = index.entries.length;
      expect(n).toBe(4);
      // plain: alpha's tags, beta's and gamma's text; hosted: beta's trigger and alpha's "when not".
      expect(index.weight('plain')).toBe(Math.log(4 / 3));
      expect(index.weight('hosted')).toBe(Math.log(4 / 2));
      expect(index.weight('escrow')).toBe(Math.log(4));
      expect(index.weight('escrow')).toBeGreaterThan(index.weight('hosted'));
      expect(index.weight('nowhere')).toBe(0);
      const all = loadContent({ cards: [{ ...anchor(), name: 'Card shared' }, habitCard('beta'), habitCard('gamma')], scenarios: [sample()] }).index();
      expect(all.weight('card')).toBe(0);
    });

    test('relevance rises with shared rare words and falls with words shared with "when not"', () => {
      const c = loadContent({ cards: [anchor(), universal, ...three(), topic], scenarios: [sample()] });
      const index = c.index();
      const alpha = index.entries.find((e) => e.id === 'alpha')!;
      const rel = (q: string, w?: number) => index.relevance(alpha, index.stems(q), w);
      expect(rel('a quiet morning')).toBe(0);
      expect(rel('escrow')).toBeCloseTo(index.weight('escrow') / Math.sqrt(alpha.words.size));
      expect(rel('escrow escrow')).toBeCloseTo(rel('escrow'));
      expect(rel('plain')).toBeGreaterThan(0);
      expect(rel('escrow')).toBeGreaterThan(rel('plain'));
      expect(rel('escrow vendor')).toBeGreaterThan(rel('escrow'));
      expect(rel('escrow hosted')).toBeCloseTo(rel('escrow') - 0.5 * index.weight('hosted') / Math.sqrt(alpha.notWords.size));
      expect(rel('escrow hosted', 1)).toBeLessThan(rel('escrow hosted'));
      expect(rel('escrow hosted', 0)).toBeCloseTo(rel('escrow'));
      const empty = { ...alpha, words: new Set<string>() };
      expect(index.relevance(empty, ['escrow'])).toBe(0);
    });

    test('three hundred cards load and index in under a second', () => {
      const words = ['escrow', 'uptime', 'privacy', 'licence', 'audit', 'pricing', 'renewal', 'liability', 'indemnity', 'warranty', 'support', 'security'];
      const cards = Array.from({ length: 300 }, (_, i) => ({
        ...habitCard(`made-up-${String(i).padStart(3, '0')}`, {
          name: `Habit ${words[i % 12]} ${words[(i * 7) % 12]}`,
          one_line: `Consider ${words[(i * 5) % 12]} before ${words[(i * 3) % 12]}.`,
          when_to_use: [`Deals involving ${words[(i * 11) % 12]}`],
          when_not: [`Matters about ${words[(i + 1) % 12]}`],
        }, { works_with: i > 0 ? [`made-up-${String(i - 1).padStart(3, '0')}`] : [] }),
        tier: (i % 3) + 1,
        layer: i % 4 === 0 ? 'universal' : 'expert',
      }));
      const start = performance.now();
      const c = loadContent({ cards: [anchor(), ...cards], scenarios: [sample()] });
      const index = c.index();
      expect(performance.now() - start).toBeLessThan(1000);
      expect(index.entries).toHaveLength(301);
    });
  });
});
