import { loadContent } from '@/content/load';
import { wholeSetRaw } from '@/content/whole-set';
import { testContent, testDepth } from '@/test-content';
import type { Content } from '@/content/load';
import { POINT_CAPS } from '@/content/schema';
import type { Level, Scenario } from '@/content/schema';
import { ORCHESTRATION, PICKER } from '@/config/thresholds';
import type { Context } from '@/content/context-poles';
import { decoyFits, depthEntriesOf, fullBasis, kindOf, usable, type DepthEntry, type DepthIndex } from '@/content/depth';
import type { PointKind } from '@/content/depth';
import { allContexts, contextFor } from '@/engine/context';
import { flipOf } from '@/engine/less';
import { depthBlockOf } from '@/engine/less-point';
import type { Evidence, HabitRecord } from '@/engine/progress';
import { practised } from '@/engine/progress';
import { DEAL_TYPES, INDUSTRIES, LENSES } from '@/engine/variety';
import { rawTestContent } from '@/test-content';
import { habitCard, seeded, stubCards, stubContent, topicCard } from '@/engine/fixtures/stub-cards';
import { recordedCases, recordedContents, recordedHistory } from '@/engine/fixtures/plans-before-less';
import before from '@/engine/fixtures/plans-before-less.json';
import { contrastCases, contrastContent, contrastHistory, EARLIER_ID, earlierWithoutContext, placeCalls, unplaced } from '@/engine/fixtures/contrast-before-flip';
import contrastBefore from '@/engine/fixtures/contrast-before-flip.json';
import { cardTakesAgain, criterionFor, orderChain, pickLookAlike, pickNext, REASON, shortlist } from '@/engine/picker';
import type { GeneratePlan, PickInput, Plan, Target } from '@/engine/picker';

// The context draw, watched: the picker's own calls of contextFor, with what each was given. Its behavior is the module's own.
vi.mock('@/engine/context', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/context')>();
  return { ...actual, contextFor: vi.fn(actual.contextFor) };
});

const frozen = testContent();
/** The frozen content with no depth index: the picker as it was before a "do less" point. */
const noDepth = loadContent(rawTestContent());
const stubs = stubContent(stubCards(300, 7));

function input(over: Partial<PickInput> = {}): PickInput {
  return { content: frozen, level: 'guided', habits: [], finished: [], rng: seeded(1), ...over };
}

const ev = (over: Partial<Evidence> = {}): Evidence => ({
  sessionId: 's1', scenarioId: 'friday-signature', at: 1, outcome: 'unaided', help: [], quote: '', ...over,
});
const practisedOnce = (habit: string, scenarioId: string): HabitRecord => ({ habit, state: 'practised', evidence: [ev({ scenarioId })] });
const met = (habit: string, sessionId = 'old', at = 0): HabitRecord => ({
  habit, state: 'met', evidence: [ev({ sessionId, at, outcome: 'shown', help: ['nudge', 'smaller'] })],
});
const repeated = (habit: string): HabitRecord => ({
  habit, state: 'repeated', evidence: [ev({ scenarioId: 'a', sessionId: 'r1' }), ev({ scenarioId: 'b', sessionId: 'r2', at: 2 })],
});
const zero = () => 0;
/** The chain is ordered by the picker's rules, so the anchor is found by its reason, not by its place. */
const ANCHOR_REASONS: string[] = [REASON.again, REASON.fresh, REASON.met, REASON.fill];
const anchorOf = (p: Plan | null) => p!.targets.find((t) => ANCHOR_REASONS.includes(t.reason))!;
const ids = (p: Plan | null) => p!.targets.map((t) => t.habit);

test('seeds at the level come before any generated scenario', () => {
  expect(pickNext(input({ finished: [] }))).toMatchObject({ source: 'seed', scenarioId: 'friday-signature' });
  const seed = frozen.scenario('friday-signature');
  expect(pickNext(input())!.targets).toEqual(seed.points.map((p) => ({ habit: p.habit, criterion: p.target, reason: REASON.seed })));
  expect(pickNext(input({ finished: ['friday-signature'] }))?.source).toBe('generate');
});

test('at a level with no seed the picker plans a written scenario at once', () => {
  expect(frozen.seeds('independent')).toEqual([]);
  expect(frozen.seeds('supported')).toEqual([]);
  expect(pickNext(input({ level: 'independent', finished: [] }))?.source).toBe('generate');
  expect(pickNext(input({ level: 'supported', finished: [] }))?.source).toBe('generate');
});

test('with seedsFirst off a seed is never planned', () => {
  for (let s = 0; s < 20; s++) expect(pickNext(input({ rng: seeded(s) }), false)?.source).toBe('generate');
});

test("a written plan names its anchor: always one of its targets, the one taken as the anchor; a seed plan is unchanged", () => {
  let checked = 0;
  for (const content of [frozen, stubs]) {
    for (const level of ['guided', 'supported', 'independent'] as Level[]) {
      for (let s = 0; s < 30; s++) {
        const habits = s % 3 === 0 ? [] : [practisedOnce(content.teachable()[s % content.teachable().length].id, 'friday-signature')];
        for (const p of [pickNext(input({ content, level, habits, rng: seeded(s) }), false), pickLookAlike(input({ content, level, habits, rng: seeded(s) }))]) {
          if (p?.source !== 'generate') continue;
          expect(p.targets.map((t) => t.habit)).toContain(p.anchor);
          expect(p.anchor).toBe(anchorOf(p).habit);
          checked++;
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(150);
  const seed = pickNext(input());
  expect(seed?.source).toBe('seed');
  expect(seed).not.toHaveProperty('anchor');
});

test('a habit practiced once is the anchor, as a contrast pair or a case that breaks the usual', () => {
  const p = pickNext(input({ finished: ['friday-signature'], habits: [practisedOnce('why-now', 'friday-signature')] })) as GeneratePlan;
  expect(anchorOf(p)).toMatchObject({ habit: 'why-now', reason: REASON.again });
  expect(p.kind).toBe('contrast_pair');
  expect(p.contrastWith).toBe('friday-signature');
  // Practised on a scenario the content no longer has: a case that breaks the usual, nothing to contrast with.
  const gone = pickNext(input({ finished: ['friday-signature'], habits: [practisedOnce('why-now', 'retired')] })) as GeneratePlan;
  expect(anchorOf(gone)).toMatchObject({ habit: 'why-now', reason: REASON.again });
  expect(gone.kind).toBe('breaks_usual');
  expect(gone.contrastWith).toBeNull();
});

test('while the look-alike card shows (skipAgain), the door passes over a habit practiced once; with nothing else to serve, it is still served (finding (h))', () => {
  const habits = [practisedOnce('why-now', 'friday-signature')];
  for (let s = 0; s < 40; s++) {
    const p = pickNext(input({ finished: ['friday-signature'], habits, rng: seeded(s), skipAgain: true })) as GeneratePlan;
    expect(anchorOf(p).reason, String(s)).not.toBe(REASON.again);
    expect(p.anchor, String(s)).not.toBe('why-now');
    expect(p.kind, String(s)).not.toBe('contrast_pair');
    // Without the card, the same draws serve the habit practiced once.
    expect((pickNext(input({ finished: ['friday-signature'], habits, rng: seeded(s) })) as GeneratePlan).anchor, String(s)).toBe('why-now');
  }
  // Every teachable habit practiced once: no other class has anything, so the door still gives one.
  const all = frozen.teachable().map((c) => practisedOnce(c.id, 'friday-signature'));
  const only = pickNext(input({ finished: ['friday-signature'], habits: all, skipAgain: true })) as GeneratePlan;
  expect(anchorOf(only).reason).toBe(REASON.again);
});

test('the card skips the habits practiced once only when the habit it offers is one of them (review 2, M-3)', () => {
  const once = practisedOnce('why-now', 'friday-signature');
  const repeated: HabitRecord = { ...practisedOnce('offer-a-yes-if', 'friday-signature'), state: 'repeated' };
  expect(cardTakesAgain([once, repeated], 'why-now')).toBe(true);
  // A repeated habit, owed a look-alike after a "do less" session: the card is not the way to the habits practiced once.
  expect(cardTakesAgain([once, repeated], 'offer-a-yes-if')).toBe(false);
  expect(cardTakesAgain([once], 'who-else-is-affected')).toBe(false);
  expect(cardTakesAgain([once], null)).toBe(false);
});

test('a habit not yet met is the anchor before one already met, and one met before one practiced', () => {
  const at = (habits: HabitRecord[]) => anchorOf(pickNext(input({ finished: ['friday-signature'], habits, rng: seeded(3) })));
  expect(at([met('why-now'), repeated('offer-a-yes-if')])).toMatchObject({ habit: 'who-else-is-affected', reason: REASON.fresh });
  expect(at([met('why-now'), repeated('offer-a-yes-if'), repeated('who-else-is-affected')])).toMatchObject({ habit: 'why-now', reason: REASON.met });
  expect(at([repeated('why-now'), repeated('offer-a-yes-if'), repeated('who-else-is-affected')]).reason).toBe(REASON.fill);
});

// Small hand-built sets. rng always 0 takes the first of every draw, as if PICKER.drawFrom were 1.
const pad = (n: number) => Array.from({ length: n }, (_, i) => habitCard({ id: `z-pad-${i}`, words: [`${'abcdefghij'[i]}padword`, `${'abcdefghij'[i]}padmore`] }));

test('a companion linked to the anchor outranks one that only shares words, which outranks one that shares nothing', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern', 'quiver', 'nutmeg'] }),
    habitCard({ id: 'b-none', tier: 2, words: ['granite', 'hollow'] }),
    habitCard({ id: 'c-words', tier: 2, words: ['lantern', 'quiver', 'nutmeg', 'velvet'] }),
    habitCard({ id: 'd-linked', tier: 2, words: ['juniper', 'mantle'], worksWith: ['aaa-anchor'] }),
    ...pad(8),
  ]);
  const p = pickNext({ content, level: 'supported', habits: [], finished: [], rng: zero })!;
  expect(ids(p)).toEqual(['aaa-anchor', 'd-linked', 'c-words', 'b-none']);
  expect(p.targets.map((t) => t.reason)).toEqual([REASON.fresh, REASON.linked, REASON.fits, REASON.wide]);
});

test('a card whose "when not" matches the situation is ranked below one that is otherwise its equal', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern', 'quiver'] }),
    habitCard({ id: 'b-not', tier: 2, words: ['lantern', 'quiver', 'velvet'], notWords: ['harbor'] }),
    habitCard({ id: 'c-plain', tier: 2, words: ['lantern', 'quiver', 'velvet'], notWords: ['cobble'] }),
    ...pad(8),
  ]);
  const p = pickNext({ content, level: 'guided', habits: [], finished: [], rng: zero })!;
  expect(ids(p)).toEqual(['aaa-anchor', 'c-plain', 'b-not']);
});

test('a word every card shares gives no relevance', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['common', 'harbor'] }),
    habitCard({ id: 'b-alone', tier: 2, words: ['common', 'granite'] }),
    habitCard({ id: 'c-shares', tier: 2, words: ['common', 'velvet'] }),
    ...pad(8).map((c) => ({ ...c, tags: [...c.tags, 'common'] })),
  ]);
  expect(content.index().weight('common')).toBe(0);
  const entry = content.index().entries.find((e) => e.id === 'c-shares')!;
  expect(content.index().relevance(entry, ['common'], PICKER.notWeight)).toBe(0);
  expect(shortlist(content, 'common', 3).map((s) => s.score)).toEqual([0, 0, 0]);
  // Ranked as one that shares nothing: their order alone decides.
  const p = pickNext({ content, level: 'guided', habits: [], finished: [], rng: zero })!;
  expect(ids(p)).toEqual(['aaa-anchor', 'b-alone', 'c-shares']);
});

test('a habit met in the last five sessions gives way to an equal one that was not', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern', 'quiver'] }),
    habitCard({ id: 'b-recent', tier: 2, words: ['lantern', 'quiver', 'velvet'] }),
    habitCard({ id: 'c-equal', tier: 2, words: ['lantern', 'quiver', 'velvet'] }),
    ...pad(8),
  ]);
  const first = (habits: HabitRecord[]) => ids(pickNext({ content, level: 'guided', habits, finished: [], rng: zero }))[1];
  // Both met, in sessions older than the last five: equal, so the earlier in order comes first.
  const later = [0, 1, 2, 3, 4].map((i) => met(`z-pad-${i}`, `later-${i}`, 20 + i));
  expect(first([met('b-recent', 'old-b', 0), met('c-equal', 'old-c', 1), ...later])).toBe('b-recent');
  // b-recent met again in the learner's last session: it gives way.
  expect(first([met('b-recent', 'last', 30), met('c-equal', 'old-c', 1), ...later])).toBe('c-equal');
  // Five later sessions push it out of the recent window: equal again.
  const after = [0, 1, 2, 3, 4].map((i) => met(`z-pad-${i}`, `after-${i}`, 40 + i));
  expect(first([met('b-recent', 'last', 30), met('c-equal', 'old-c', 1), ...after])).toBe('b-recent');
});

/** Five later sessions on padding cards, so an older session falls out of the recent window. */
const laterSessions = () => [0, 1, 2, 3, 4].map((i) => met(`z-pad-${i}`, `later-${i}`, 20 + i));

test('a companion not yet met is taken before a more relevant one already met, as long as it is relevant at all', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern', 'quiver', 'nutmeg'] }),
    habitCard({ id: 'b-strong', tier: 2, words: ['harbor', 'lantern', 'quiver', 'nutmeg'] }),
    habitCard({ id: 'c-weak', tier: 2, words: ['harbor', 'granite', 'hollow', 'cobble'] }),
    ...pad(8),
  ]);
  const index = content.index();
  const e = (id: string) => index.entries.find((x) => x.id === id)!;
  const query = e('aaa-anchor').words;
  expect(index.relevance(e('b-strong'), query)).toBeGreaterThan(index.relevance(e('c-weak'), query));
  expect(index.relevance(e('c-weak'), query)).toBeGreaterThan(0);
  const p = pickNext({ content, level: 'guided', habits: [met('b-strong', 'old', 0), ...laterSessions()], finished: [], rng: zero })!;
  expect(ids(p)).toEqual(['aaa-anchor', 'c-weak', 'b-strong']);
});

test('an irrelevant unmet card does not displace a relevant met one', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern', 'quiver'] }),
    habitCard({ id: 'b-none', tier: 2, words: ['granite', 'hollow'] }),
    habitCard({ id: 'c-met', tier: 2, words: ['lantern', 'quiver', 'velvet'] }),
    ...pad(8),
  ]);
  const p = pickNext({ content, level: 'guided', habits: [met('c-met', 'old', 0), ...laterSessions()], finished: [], rng: zero })!;
  // The relevant met card first; with nothing relevant left, the first class with any card: not yet met.
  expect(ids(p)).toEqual(['aaa-anchor', 'c-met', 'b-none']);
  // Taken with a score of zero: it does not "apply here", it widens the range.
  expect(p.targets.map((t) => t.reason)).toEqual([REASON.fresh, REASON.fits, REASON.wide]);
});

const mapUniversal = (id: string) => habitCard({ id, layer: 'universal', depth: 'map', words: [`${id.replace(/[^a-z]/g, '')}word`] });

test('a companion directly linked to the anchor outranks one that only shares a popular move', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor'], moves: ['u-pop'] }),
    habitCard({ id: 'b-pop', tier: 2, words: ['granite'], moves: ['u-pop'] }),
    habitCard({ id: 'c-linked', tier: 2, words: ['hollow'], worksWith: ['aaa-anchor'] }),
    ...pad(8).map((c) => habitCard({ id: c.id, words: [c.name.split(' ')[0]], moves: ['u-pop'] })),
    mapUniversal('u-pop'),
  ]);
  const p = pickNext({ content, level: 'guided', habits: [], finished: [], rng: zero })!;
  expect(ids(p)).toEqual(['aaa-anchor', 'c-linked', 'b-pop']);
  expect(p.targets[2].reason).toBe(REASON.linked);
});

test('sharing a rare move outranks sharing nothing', () => {
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor'], moves: ['u-rare'] }),
    habitCard({ id: 'b-none', tier: 2, words: ['granite'] }),
    habitCard({ id: 'c-rare', tier: 2, words: ['hollow'], moves: ['u-rare'] }),
    ...pad(8),
    mapUniversal('u-rare'),
  ]);
  const p = pickNext({ content, level: 'guided', habits: [], finished: [], rng: zero })!;
  expect(ids(p)).toEqual(['aaa-anchor', 'c-rare', 'b-none']);
  expect(p.targets[1].reason).toBe(REASON.linked);
});

const metAt = (habit: string, ats: number[]): HabitRecord => ({
  habit, state: 'met', evidence: ats.map((at, i) => ev({ sessionId: `${habit}-${i}`, at, outcome: 'shown', help: ['nudge', 'smaller'] })),
});

test('with two habits practiced once, the anchor is the first in order, never a draw', () => {
  const habits = [practisedOnce('why-now', 'friday-signature'), practisedOnce('who-else-is-affected', 'friday-signature')];
  // An rng that would take the second of any draw.
  const p = pickNext(input({ finished: ['friday-signature'], habits, rng: () => 0.99 }))!;
  // Equal evidence, equal time: order() decides, and who-else-is-affected comes before why-now.
  expect(frozen.order().habits.indexOf('who-else-is-affected')).toBeLessThan(frozen.order().habits.indexOf('why-now'));
  expect(anchorOf(p)).toMatchObject({ habit: 'who-else-is-affected', reason: REASON.again });
});

test('inside an anchor class: fewest evidence first, then the oldest last evidence, then order()', () => {
  const anchor = (habits: HabitRecord[]) => anchorOf(pickNext(input({ finished: ['friday-signature'], habits, rng: zero }))).habit;
  // order(): offer-a-yes-if, who-else-is-affected, why-now. All three met, so the met class holds them all.
  expect(frozen.order().habits).toEqual(['offer-a-yes-if', 'who-else-is-affected', 'why-now']);
  // Only the evidence count differs from order: the fewest wins.
  expect(anchor([metAt('offer-a-yes-if', [1, 1, 1]), metAt('who-else-is-affected', [1, 1]), metAt('why-now', [1])])).toBe('why-now');
  // Equal counts; only the last evidence differs: the oldest wins.
  expect(anchor([metAt('offer-a-yes-if', [5]), metAt('who-else-is-affected', [9]), metAt('why-now', [3])])).toBe('why-now');
  expect(anchor([metAt('offer-a-yes-if', [5]), metAt('who-else-is-affected', [3]), metAt('why-now', [9])])).toBe('who-else-is-affected');
  // All equal: order() decides.
  expect(anchor([metAt('offer-a-yes-if', [5]), metAt('who-else-is-affected', [5]), metAt('why-now', [5])])).toBe('offer-a-yes-if');
});

describe('the topic', () => {
  const habits = () => [
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern'] }),
    habitCard({ id: 'b-other', tier: 2, words: ['granite', 'hollow'] }),
    ...pad(8),
  ];
  const topicsOf = (cards: object[]) => (pickNext({ content: stubContent(cards), level: 'guided', habits: [], finished: [], rng: zero }) as GeneratePlan).topics;

  test('a topic that names the anchor is chosen over a more word-relevant one that does not', () => {
    expect(topicsOf([...habits(), topicCard('t-words', ['harbor', 'lantern', 'meadow'], ['b-other']), topicCard('t-named', ['cobble', 'velvet'], ['aaa-anchor'])])).toEqual(['t-named']);
  });

  test('with no topic naming the anchor, the most word-relevant topic is chosen', () => {
    expect(topicsOf([...habits(), topicCard('t-other', ['cobble', 'velvet'], ['b-other']), topicCard('t-words', ['harbor', 'lantern', 'meadow'], ['b-other'])])).toEqual(['t-words']);
  });

  test('with no topic cards, a plan has no topic', () => {
    expect(topicsOf(habits())).toEqual([]);
  });
});

describe('the chain rules count the anchor', () => {
  // The anchor is the only card not met, so it is the anchor; every companion candidate is met.
  const others = (ids: string[]) => ids.map((id) => met(id));

  test('a universal anchor leaves no room for a universal companion', () => {
    const content = stubContent([
      habitCard({ id: 'aaa-expert', tier: 1, words: ['granite'] }),
      habitCard({ id: 'u-anchor', layer: 'universal', tier: 1, words: ['harbor', 'lantern'] }),
      habitCard({ id: 'u-other', layer: 'universal', tier: 1, words: ['harbor', 'lantern'], worksWith: ['u-anchor'] }),
      ...pad(8),
    ]);
    const p = pickNext({ content, level: 'supported', habits: others(['aaa-expert', 'u-other', ...pad(8).map((c) => c.id)]), finished: [], rng: zero })!;
    expect(anchorOf(p).habit).toBe('u-anchor');
    expect(ids(p)).not.toContain('u-other');
    expect(p.targets).toHaveLength(POINT_CAPS.supported);
  });

  test('at guided a tier 3 anchor leaves no room for a tier 3 companion', () => {
    const content = stubContent([
      habitCard({ id: 'aaa-host', tier: 1, words: ['granite'] }),
      habitCard({ id: 'b-anchor', tier: 3, words: ['harbor', 'lantern'] }),
      habitCard({ id: 'c-tier3', tier: 3, words: ['harbor', 'lantern'], worksWith: ['b-anchor'] }),
      ...pad(8),
    ]);
    const p = pickNext({ content, level: 'guided', habits: others(['aaa-host', 'c-tier3', ...pad(8).map((c) => c.id)]), finished: [], rng: zero })!;
    expect(anchorOf(p).habit).toBe('b-anchor');
    expect(ids(p)).not.toContain('c-tier3');
    expect(p.targets).toHaveLength(POINT_CAPS.guided);
    // At supported the tier rule does not apply: the linked tier 3 card is the first companion.
    const s = pickNext({ content, level: 'supported', habits: others(['aaa-host', 'c-tier3', ...pad(8).map((c) => c.id)]), finished: [], rng: zero })!;
    expect(ids(s)).toContain('c-tier3');
  });

  test('two universal companions are never taken together, nor two tier 3 at guided', () => {
    const content = stubContent([
      habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern'] }),
      // The two universal cards are the most relevant; the two tier 3 cards come next.
      habitCard({ id: 'u-one', layer: 'universal', tier: 1, words: ['harbor', 'lantern'], worksWith: ['aaa-anchor'] }),
      habitCard({ id: 'u-two', layer: 'universal', tier: 1, words: ['harbor', 'lantern'], worksWith: ['aaa-anchor'] }),
      habitCard({ id: 'c-three', tier: 3, words: ['harbor', 'cobble', 'velvet'], worksWith: ['aaa-anchor'] }),
      habitCard({ id: 'd-three', tier: 3, words: ['lantern', 'cobble', 'velvet'], worksWith: ['aaa-anchor'] }),
      ...pad(8),
    ]);
    const sup = ids(pickNext({ content, level: 'supported', habits: [], finished: [], rng: zero }));
    expect(sup).toHaveLength(POINT_CAPS.supported);
    expect(sup.filter((id) => id.startsWith('u-'))).toHaveLength(1);
    // With the universal cards met, the tier 3 cards lead the companions at guided: only one is taken.
    const gui = ids(pickNext({ content, level: 'guided', habits: others(['u-one', 'u-two']), finished: [], rng: zero }));
    expect(gui).toHaveLength(POINT_CAPS.guided);
    expect(gui).toContain('c-three');
    expect(gui.filter((id) => id.endsWith('-three'))).toHaveLength(1);
  });
});

test('a contrast pair is planned exactly when there is an earlier scenario to contrast with', () => {
  let contrast = 0;
  let other = 0;
  for (let s = 0; s < 500; s++) {
    const rng = seeded(s);
    const habits: HabitRecord[] = [];
    for (const id of frozen.order().habits) {
      const r = rng();
      if (r < 0.25) habits.push(practisedOnce(id, 'friday-signature'));
      else if (r < 0.4) habits.push(practisedOnce(id, 'retired'));
      else if (r < 0.6) habits.push(met(id));
    }
    const p = pickNext(input({ finished: ['friday-signature'], habits, rng })) as GeneratePlan;
    expect(p.kind === 'contrast_pair').toBe(p.contrastWith !== null);
    if (p.contrastWith) contrast++;
    else other++;
  }
  expect(contrast).toBeGreaterThan(50);
  expect(other).toBeGreaterThan(50);
});

test('a shared move does not add to a direct link', () => {
  // u-teach is directly linked by the anchor's general move, and also shares that move with it;
  // c-works is linked by works_with. Equal relevance (none): equal scores, so order() decides.
  const content = stubContent([
    habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor'], moves: ['u-teach'] }),
    habitCard({ id: 'c-works', tier: 2, words: ['granite'], worksWith: ['aaa-anchor'] }),
    habitCard({ id: 'u-teach', layer: 'universal', tier: 1, words: ['hollow'] }),
    ...pad(8),
  ]);
  const index = content.index();
  const e = (id: string) => index.entries.find((x) => x.id === id)!;
  expect(e('aaa-anchor').linked.has('u-teach')).toBe(true);
  expect(index.sharedMoves(e('aaa-anchor'), e('u-teach'))).toBeGreaterThan(0);
  expect(content.order().habits.indexOf('c-works')).toBeLessThan(content.order().habits.indexOf('u-teach'));
  const p = pickNext({ content, level: 'guided', habits: [], finished: [], rng: zero })!;
  expect(ids(p)).toEqual(['aaa-anchor', 'c-works', 'u-teach']);
});

/** Random histories over the stubs, from a seeded rng. */
function randomHabits(content: Content, rng: () => number): HabitRecord[] {
  const out: HabitRecord[] = [];
  for (const c of content.teachable()) {
    const r = rng();
    if (r < 0.6) continue;
    const state = r < 0.75 ? 'met' : r < 0.9 ? 'practised' : 'repeated';
    const n = state === 'repeated' ? 2 : 1;
    out.push({
      habit: c.id,
      state,
      evidence: Array.from({ length: n }, (_, i) =>
        ev({ sessionId: `h${Math.floor(rng() * 12)}`, scenarioId: `g${i}`, at: Math.floor(rng() * 100), outcome: state === 'met' ? 'shown' : 'unaided' }),
      ),
    });
  }
  return out;
}

const LEVELS: Level[] = ['guided', 'supported', 'independent'];

test('never more targets than the level allows; at most one universal habit; at guided at most one tier 3 habit', () => {
  for (let s = 0; s < 200; s++) {
    const rng = seeded(1000 + s);
    const level = LEVELS[s % 3];
    const p = pickNext({ content: stubs, level, habits: randomHabits(stubs, rng), finished: [], rng })!;
    const cards = p.targets.map((t) => stubs.habit(t.habit));
    expect(p.targets).toHaveLength(POINT_CAPS[level]);
    expect(new Set(ids(p)).size).toBe(p.targets.length);
    expect(cards.filter((c) => c.layer === 'universal').length).toBeLessThanOrEqual(1);
    if (level === 'guided') expect(cards.filter((c) => c.tier === 3).length).toBeLessThanOrEqual(PICKER.guidedTier3);
  }
});

test('with fewer cards than the level allows, the chain holds what there is', () => {
  const p = pickNext(input({ level: 'independent' }))!;
  expect(p.targets).toHaveLength(frozen.teachable().length);
});

test('a map-depth card is never a target', () => {
  const raw = stubCards(120, 11).map((c, i) => ((c as { kind: string }).kind === 'habit' && i % 2 === 1 ? { ...c, depth: 'map', criteria: [] } : c));
  const content = stubContent(raw);
  const map = new Set(content.habits().filter((c) => c.depth === 'map').map((c) => c.id));
  expect(map.size).toBeGreaterThan(50);
  for (let s = 0; s < 100; s++) {
    const rng = seeded(s);
    const habits = [...map].slice(0, 20).map((h) => practisedOnce(h, 'x')).concat(randomHabits(content, rng));
    for (const p of [pickNext({ content, level: LEVELS[s % 3], habits, finished: [], rng }), pickLookAlike({ content, level: 'guided', habits, finished: [], rng })]) {
      for (const t of p?.targets ?? []) expect(map.has(t.habit)).toBe(false);
    }
  }
});

test('a reason is recorded for every habit chosen', () => {
  for (let s = 0; s < 60; s++) {
    const rng = seeded(s);
    const plan = pickNext({ content: stubs, level: LEVELS[s % 3], habits: randomHabits(stubs, rng), finished: [], rng })!;
    for (const t of plan.targets) expect(Object.values(REASON)).toContain(t.reason);
  }
});

test('a target carries the criterion that comes next for that habit', () => {
  const card = frozen.habit('why-now');
  expect(criterionFor(card, [])).toBe(card.criteria[0].id);
  expect(criterionFor(card, [practisedOnce('why-now', 'x')])).toBe(card.criteria[1].id);
  expect(criterionFor(card, [repeated('why-now')])).toBe(card.criteria[0].id);
  const p = pickNext(input({ finished: ['friday-signature'], habits: [practisedOnce('why-now', 'friday-signature')] }))!;
  expect(anchorOf(p).criterion).toBe(card.criteria[1].id);
});

test('the same input and the same rng give the same plan', () => {
  for (let s = 0; s < 20; s++) {
    const habits = randomHabits(stubs, seeded(500 + s));
    const a = pickNext({ content: stubs, level: LEVELS[s % 3], habits, finished: [], rng: seeded(s) });
    const b = pickNext({ content: stubs, level: LEVELS[s % 3], habits, finished: [], rng: seeded(s) });
    expect(a).toEqual(b);
  }
  // And a different rng can give a different plan: the draw is real.
  const plans = new Set(Array.from({ length: 10 }, (_, s) => JSON.stringify(pickNext({ content: stubs, level: 'supported', habits: [], finished: [], rng: seeded(s) }))));
  expect(plans.size).toBeGreaterThan(1);
});

test('no lens repeats within a plan that has no "do less" point (the stub content has no depth index)', () => {
  for (let s = 0; s < 60; s++) {
    const rng = seeded(s);
    const p = pickNext({ content: stubs, level: LEVELS[s % 3], habits: randomHabits(stubs, rng), finished: [], rng }) as GeneratePlan;
    expect(p.targets.some((t) => t.depth !== undefined)).toBe(false);
    expect(p.lenses).toHaveLength(p.targets.length);
    expect(new Set(p.lenses).size).toBe(p.lenses.length);
    for (const l of p.lenses) expect(LENSES).toContain(l);
  }
});

test('pickLookAlike is null until a habit is practiced once, and null again once it is repeated', () => {
  expect(pickLookAlike(input())).toBeNull();
  expect(pickLookAlike(input({ habits: [met('why-now')] }))).toBeNull();
  const once = pickLookAlike(input({ finished: ['friday-signature'], habits: [practisedOnce('why-now', 'friday-signature')] })) as GeneratePlan;
  expect(once.source).toBe('generate');
  expect(anchorOf(once)).toMatchObject({ habit: 'why-now', reason: REASON.again });
  expect(once.kind).toBe('contrast_pair');
  expect(pickLookAlike(input({ habits: [repeated('why-now')] }))).toBeNull();
});

test('pickLookAlike gives an unfinished seed that holds the habit when the seed is a contrast or breaks the usual', () => {
  const seed = frozen.scenario('friday-signature');
  const habits = [practisedOnce('why-now', 'uptime-promise')];
  // The frozen seed is routine: not a look-alike.
  expect(pickLookAlike(input({ habits }))?.source).toBe('generate');
  for (const kind of ['contrast_pair', 'breaks_usual'] as const) {
    const content = { ...frozen, seeds: (l: Level) => (l === 'guided' ? [{ ...seed, kind }] : []) };
    expect(pickLookAlike(input({ content, habits }))).toMatchObject({ source: 'seed', scenarioId: seed.id });
    // Finished: no longer offered.
    expect(pickLookAlike(input({ content, habits, finished: [seed.id] }))?.source).toBe('generate');
  }
});

test('nothing to teach: pickNext is null only with no seed left and no teachable habit', () => {
  const empty = { ...frozen, teachable: () => [] };
  expect(pickNext(input({ content: empty }))?.source).toBe('seed');
  expect(pickNext(input({ content: empty, finished: ['friday-signature'] }))).toBeNull();
});

/** Folds one session's evidence into the records the way the app does: never lowers a state. */
function fold(records: HabitRecord[], habit: string, e: Evidence): HabitRecord[] {
  const rank = { met: 0, practised: 1, repeated: 2, taught_back: 3 } as const;
  const have = records.find((r) => r.habit === habit);
  const evidence = [...(have?.evidence ?? []), e];
  const scenarios = new Set(evidence.filter(practised).map((x) => x.scenarioId)).size;
  const derived = scenarios >= 2 ? 'repeated' : scenarios === 1 ? 'practised' : 'met';
  const state = have && rank[have.state] > rank[derived] ? have.state : derived;
  return [...records.filter((r) => r !== have), { habit, state, evidence }];
}

/** Sixty sessions at supported on the 300 stubs; returns what was targeted. */
function simulate(content: Content, sessions = 60, seed = 42) {
  const rng = seeded(seed);
  let habits: HabitRecord[] = [];
  const finished: string[] = [];
  const plans: Plan[] = [];
  for (let i = 0; i < sessions; i++) {
    const plan = pickNext({ content, level: 'supported', habits, finished, rng })!;
    plans.push(plan);
    const scenarioId = plan.source === 'seed' ? plan.scenarioId : `gen-${i}`;
    for (const t of plan.targets) {
      const outcome = rng() < 2 / 3 ? 'unaided' : 'shown';
      habits = fold(habits, t.habit, ev({ sessionId: `s${i}`, scenarioId, at: i, outcome, help: outcome === 'shown' ? ['nudge', 'smaller'] : [] }));
    }
    finished.push(scenarioId);
  }
  return plans;
}

test('over sixty simulated sessions on three hundred cards the picker ranges across the set', () => {
  const plans = simulate(stubs);
  const count = new Map<string, number>();
  for (const p of plans) for (const t of p.targets) count.set(t.habit, (count.get(t.habit) ?? 0) + 1);
  expect(count.size).toBeGreaterThanOrEqual(150);
  expect(Math.max(...count.values())).toBeLessThanOrEqual(3);
  const cards = [...count.keys()].map((h) => stubs.habit(h));
  for (const tier of [1, 2, 3]) expect(cards.some((c) => c.tier === tier)).toBe(true);
  for (const layer of ['expert', 'universal']) expect(cards.some((c) => c.layer === layer)).toBe(true);
  for (let i = 1; i < plans.length; i++) {
    const before = new Set(ids(plans[i - 1]));
    for (const t of plans[i].targets) {
      if (before.has(t.habit)) expect(t.reason === REASON.again && t === anchorOf(plans[i])).toBe(true);
    }
  }
});

test('with three hundred cards a plan takes under 50 ms and the picker sends nothing to any model', () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  try {
    const rng = seeded(9);
    const habits = randomHabits(stubs, rng);
    expect(stubs.teachable().length).toBe(300);
    // The median of 21 plans after one warm-up: one collector pause on a busy machine is not the picker's time.
    pickNext({ content: stubs, level: 'supported', habits, finished: [], rng });
    const times: number[] = [];
    for (let s = 0; s < 21; s++) {
      const t0 = performance.now();
      pickNext({ content: stubs, level: LEVELS[s % 3], habits, finished: [], rng });
      times.push(performance.now() - t0);
    }
    expect(times.sort((a, b) => a - b)[10]).toBeLessThan(50);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

test('shortlist returns the n most relevant cards to a text, best first, and never an excluded one', () => {
  const content = stubContent([
    habitCard({ id: 'a-two', words: ['harbor', 'lantern', 'granite'] }),
    habitCard({ id: 'b-none', words: ['cobble', 'velvet'] }),
    habitCard({ id: 'c-one', words: ['harbor', 'mantle', 'nutmeg'] }),
    habitCard({ id: 'd-three', words: ['harbor', 'lantern', 'quiver'] }),
    ...pad(8),
  ]);
  const text = 'A harbor lantern and a quiver.';
  const list = shortlist(content, text, 3);
  expect(list.map((x) => x.id)).toEqual(['d-three', 'a-two', 'c-one']);
  const scores = list.map((x) => x.score);
  expect([...scores].sort((a, b) => b - a)).toEqual(scores);
  const query = content.index().stems(text);
  for (const x of list) expect(x.score).toBe(content.index().relevance(content.index().entries.find((e) => e.id === x.id)!, query, PICKER.notWeight));
  expect(shortlist(content, text, 3, new Set(['d-three'])).map((x) => x.id)).toEqual(['a-two', 'c-one', 'b-none']);
  expect(shortlist(content, text, 100)).toHaveLength(content.teachable().length);
});

describe('the order of a generated chain', () => {
  const tierOf = (c: Content, id: string) => c.habit(id).tier;
  const closing = { closes_with: 'zz-check', other_side: 'zz-other' };
  /** A set with an anchor, linked companions of each tier, padding and the two closing habits. */
  const cards = () => [
    habitCard({ id: 'aaa-anchor', tier: 3, words: ['harbor', 'lantern', 'quiver'] }),
    habitCard({ id: 'b-two', tier: 2, words: ['harbor', 'lantern', 'velvet'], worksWith: ['aaa-anchor'] }),
    habitCard({ id: 'c-one', tier: 1, words: ['harbor', 'quiver', 'cobble'], worksWith: ['aaa-anchor'] }),
    habitCard({ id: 'd-three', tier: 3, words: ['lantern', 'quiver', 'nutmeg'], worksWith: ['aaa-anchor'] }),
    habitCard({ id: 'e-two', tier: 2, words: ['granite', 'hollow'], worksWith: ['aaa-anchor'] }),
    habitCard({ id: 'f-one', tier: 1, words: ['juniper', 'mantle'], worksWith: ['aaa-anchor'] }),
    habitCard({ id: 'zz-check', tier: 2, words: ['meadow', 'pepper'] }),
    habitCard({ id: 'zz-other', tier: 2, words: ['river', 'willow'] }),
    ...pad(6),
  ];
  const plan = (level: Level, order?: { closes_with?: string | null; other_side?: string | null }, set: object[] = cards()) =>
    pickNext({ content: stubContent(set, order), level, habits: [], finished: [], rng: zero }) as GeneratePlan;
  const target = (habit: string): Target => ({ habit, criterion: 'c1', reason: 'r' });

  test('core and situational habits come before a habit that decides what the situation needs', () => {
    const everyOtherMet = stubContent(cards()).teachable().filter((c) => c.id !== 'aaa-anchor').map((c) => met(c.id));
    const p = pickNext({ content: stubContent(cards()), level: 'supported', habits: everyOtherMet, finished: [], rng: zero }) as GeneratePlan;
    const content = stubContent(cards());
    // The anchor is tier 3 and was picked first; it now follows every tier 1 and 2 habit.
    expect(p.targets).toHaveLength(POINT_CAPS.supported);
    expect(tierOf(content, p.targets[0].habit)).not.toBe(3);
    expect(anchorOf(p).habit).toBe('aaa-anchor');
    const tiers = p.targets.map((t) => (tierOf(content, t.habit) === 3 ? 1 : 0));
    expect(tiers).toEqual([...tiers].sort());
    expect(ids(p).indexOf('aaa-anchor')).toBeGreaterThan(0);
  });

  test('comes_after breaks a tie and never reorders across the tier groups', () => {
    const content = stubContent([
      habitCard({ id: 'a-late', tier: 2, words: ['harbor'], comesAfter: ['b-early'] }),
      habitCard({ id: 'b-early', tier: 2, words: ['granite'] }),
      habitCard({ id: 'c-two', tier: 2, words: ['hollow'], comesAfter: ['d-three'] }),
      habitCard({ id: 'd-three', tier: 3, words: ['velvet'] }),
      ...pad(8),
    ]);
    const order = (list: string[]) => orderChain(list.map(target), content).map((t) => t.habit);
    // Same class: the one named goes first.
    expect(order(['a-late', 'b-early'])).toEqual(['b-early', 'a-late']);
    // Different classes: the tier group decides, whatever comes_after says.
    expect(order(['d-three', 'c-two'])).toEqual(['c-two', 'd-three']);
    // The tie-break holds inside the picker's plan too.
    const p = pickNext({ content, level: 'supported', habits: [], finished: [], rng: zero }) as GeneratePlan;
    for (const [late, early] of [['a-late', 'b-early']]) {
      if (ids(p).includes(late) && ids(p).includes(early)) expect(ids(p).indexOf(early)).toBeLessThan(ids(p).indexOf(late));
    }
    expect(ids(p).includes('a-late') && ids(p).includes('b-early')).toBe(true);
  });

  test('at four points the chain closes with the confidence check; at three it does not', () => {
    const four = plan('supported', closing);
    expect(four.targets).toHaveLength(4);
    expect(four.targets[3]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
    expect(criterionFor(stubContent(cards(), closing).habit('zz-check'), [])).toBe(four.targets[3].criterion);
    // Three points (guided): no slot is kept; the check is not named as the chain's close.
    const three = plan('guided', closing);
    expect(three.targets).toHaveLength(3);
    expect(three.targets.map((t) => t.reason)).not.toContain(REASON.closes);
    expect(ids(three)).not.toContain('zz-check');
    // At four the other side is not used either.
    expect(four.targets.map((t) => t.reason)).not.toContain(REASON.otherSide);
    expect(ids(four)).not.toContain('zz-other');
  });

  test('at six points the other side comes just before the confidence check', () => {
    const six = plan('independent', closing);
    expect(six.targets).toHaveLength(6);
    expect(six.targets[5]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
    expect(six.targets[4]).toMatchObject({ habit: 'zz-other', reason: REASON.otherSide });
    expect(six.targets.filter((t) => t.reason === REASON.closes || t.reason === REASON.otherSide)).toHaveLength(2);
    // The body is chosen for the four slots that remain, and is still ordered by tier.
    const content = stubContent(cards(), closing);
    const body = six.targets.slice(0, 4).map((t) => (tierOf(content, t.habit) === 3 ? 1 : 0));
    expect(body).toEqual([...body].sort());
    // With only the confidence check named, six points hold five body habits and the check.
    const only = plan('independent', { closes_with: 'zz-check' });
    expect(only.targets).toHaveLength(6);
    expect(only.targets[5].habit).toBe('zz-check');
    expect(only.targets.map((t) => t.reason)).not.toContain(REASON.otherSide);
  });

  test('with no closing habits named, every slot is body', () => {
    for (const level of LEVELS) {
      const p = pickNext({ content: frozen, level, habits: [], finished: ['friday-signature'], rng: zero }) as GeneratePlan;
      expect(p.targets).toHaveLength(Math.min(POINT_CAPS[level], frozen.teachable().length));
      expect(frozen.order().closesWith).toBeNull();
      expect(p.targets.map((t) => t.reason)).not.toContain(REASON.closes);
      expect(p.targets.map((t) => t.reason)).not.toContain(REASON.otherSide);
    }
    const p = plan('independent');
    expect(p.targets).toHaveLength(6);
    expect(p.targets.map((t) => t.reason)).not.toContain(REASON.closes);
  });

  test('a comes_after cycle does not hang: the picked order stands', () => {
    const content = stubContent([
      habitCard({ id: 'a-cyc', tier: 2, words: ['harbor'], comesAfter: ['b-cyc'] }),
      habitCard({ id: 'b-cyc', tier: 2, words: ['granite'], comesAfter: ['a-cyc'] }),
      habitCard({ id: 'c-free', tier: 2, words: ['hollow'] }),
      ...pad(8),
    ]);
    expect(orderChain(['a-cyc', 'b-cyc'].map(target), content).map((t) => t.habit)).toEqual(['a-cyc', 'b-cyc']);
    expect(orderChain(['b-cyc', 'a-cyc'].map(target), content).map((t) => t.habit)).toEqual(['b-cyc', 'a-cyc']);
    const p = pickNext({ content, level: 'supported', habits: [], finished: [], rng: zero })!;
    expect(p.targets.length).toBe(POINT_CAPS.supported);
  });

  test('orderChain orders a hand-built list, moves the closing habits last, and never adds a target', () => {
    const content = stubContent(cards(), closing);
    const out = orderChain(['zz-check', 'aaa-anchor', 'zz-other', 'b-two'].map(target), content).map((t) => t.habit);
    expect(out).toEqual(['b-two', 'aaa-anchor', 'zz-other', 'zz-check']);
    // Closing habits absent: none added.
    expect(orderChain(['aaa-anchor', 'c-one'].map(target), content).map((t) => t.habit)).toEqual(['c-one', 'aaa-anchor']);
    expect(orderChain([], content)).toEqual([]);
    // The targets are carried unchanged and the input is not mutated.
    const input = [{ habit: 'aaa-anchor', criterion: 'cX', reason: 'mine' }, target('c-one')];
    const copy = JSON.parse(JSON.stringify(input));
    expect(orderChain(input, content)[1]).toEqual(input[0]);
    expect(input).toEqual(copy);
  });

  test('a closing habit that is the anchor is not added again and keeps no slot', () => {
    const only = [habitCard({ id: 'zz-check', tier: 2, words: ['harbor', 'lantern'] }), ...cards().filter((c) => (c as { id: string }).id !== 'zz-check')];
    const content = stubContent(only, closing);
    // Only zz-check is unmet, so it is the anchor.
    const habits = content.teachable().filter((c) => c.id !== 'zz-check').map((c) => met(c.id));
    const p = pickNext({ content, level: 'supported', habits, finished: [], rng: zero }) as GeneratePlan;
    expect(p.targets[3].habit).toBe('zz-check');
    expect(p.targets[3].reason).toBe(REASON.fresh);
    expect(ids(p).filter((h) => h === 'zz-check')).toHaveLength(1);
    expect(p.targets).toHaveLength(4);
  });

  test('a closing habit that is already a good body pick is not chosen twice', () => {
    const set = cards().map((c) => ((c as { id: string }).id === 'zz-check' ? habitCard({ id: 'zz-check', tier: 2, words: ['harbor', 'lantern', 'quiver'], worksWith: ['aaa-anchor'] }) : c));
    const p = plan('supported', closing, set);
    expect(new Set(ids(p)).size).toBe(4);
    expect(p.targets[3]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
  });

  test('a universal closing habit does not count toward the one universal habit, nor is it refused by it; the body keeps the limit', () => {
    const universal = (id: string, words: string[]) => habitCard({ id, layer: 'universal', tier: 2, words });
    const set = cards().map((c) => {
      const id = (c as { id: string }).id;
      return id === 'zz-check' ? universal('zz-check', ['meadow', 'pepper']) : id === 'zz-other' ? universal('zz-other', ['river', 'willow']) : c;
    });
    // Two universal companions, the most relevant: the body takes one of them beside the universal check, never both.
    const withU = [
      ...set,
      habitCard({ id: 'u-comp', layer: 'universal', tier: 1, words: ['harbor', 'lantern', 'quiver'], worksWith: ['aaa-anchor'] }),
      habitCard({ id: 'u-comp2', layer: 'universal', tier: 1, words: ['harbor', 'lantern', 'quiver'], worksWith: ['aaa-anchor'] }),
    ];
    const content = stubContent(withU, closing);
    const bodyUniversal = (p: GeneratePlan) =>
      p.targets.filter((t) => t.habit !== 'zz-check' && t.habit !== 'zz-other' && content.habit(t.habit).layer === 'universal');
    const p = plan('supported', closing, withU);
    expect(p.targets).toHaveLength(4);
    expect(p.targets[3]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
    expect(bodyUniversal(p)).toHaveLength(1);
    // At six both universal closing habits are held, the other side before the check, and the body still has one universal habit.
    const six = plan('independent', closing, withU);
    expect(six.targets).toHaveLength(6);
    expect(six.targets[4]).toMatchObject({ habit: 'zz-other', reason: REASON.otherSide });
    expect(six.targets[5]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
    expect(bodyUniversal(six)).toHaveLength(1);
    // A universal anchor: the universal check is not refused; it still closes the chain, and no universal companion is taken.
    const content2 = stubContent([habitCard({ id: 'u-anchor', layer: 'universal', tier: 1, words: ['harbor', 'lantern'] }), ...withU], closing);
    const habits = content2.teachable().filter((c) => c.id !== 'u-anchor').map((c) => met(c.id));
    const q = pickNext({ content: content2, level: 'supported', habits, finished: [], rng: zero }) as GeneratePlan;
    expect(anchorOf(q).habit).toBe('u-anchor');
    expect(q.targets).toHaveLength(4);
    expect(q.targets[3]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
    expect(ids(q)).not.toContain('u-comp');
    expect(ids(q)).not.toContain('u-comp2');
  });

  test('at supported the other side holds no slot: universal, it is body and counts toward the one universal habit', () => {
    const universal = (id: string, words: string[], worksWith: string[] = []) => habitCard({ id, layer: 'universal', tier: 2, words, worksWith });
    // The other side is universal and the most relevant companion; a second universal companion is next.
    const set = cards().map((c) => {
      const id = (c as { id: string }).id;
      return id === 'zz-other' ? universal('zz-other', ['harbor', 'lantern', 'quiver'], ['aaa-anchor']) : c;
    });
    const withU = [...set, universal('u-comp', ['harbor', 'lantern'], ['aaa-anchor'])];
    const content = stubContent(withU, closing);
    const bodyUniversal = (p: GeneratePlan) => p.targets.filter((t) => t.habit !== 'zz-check' && content.habit(t.habit).layer === 'universal');
    const p = plan('supported', closing, withU);
    expect(p.targets).toHaveLength(4);
    expect(p.targets[3]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
    // The other side is taken, as body: so the second universal companion is not.
    expect(ids(p)).toContain('zz-other');
    expect(p.targets.find((t) => t.habit === 'zz-other')!.reason).not.toBe(REASON.otherSide);
    expect(ids(p)).not.toContain('u-comp');
    expect(bodyUniversal(p)).toHaveLength(1);
    // The other side as the anchor at supported: body, so no universal companion joins it.
    const content2 = stubContent([universal('zz-other', ['harbor', 'lantern']), ...set.filter((c) => (c as { id: string }).id !== 'zz-other'), universal('u-comp', ['harbor', 'lantern', 'quiver'], ['zz-other'])], closing);
    const habits = content2.teachable().filter((c) => c.id !== 'zz-other').map((c) => met(c.id));
    const q = pickNext({ content: content2, level: 'supported', habits, finished: [], rng: zero }) as GeneratePlan;
    expect(anchorOf(q).habit).toBe('zz-other');
    expect(q.targets).toHaveLength(4);
    expect(ids(q)).not.toContain('u-comp');
    // At independent the same set holds both closing habits in their slots, and the body takes its one universal companion.
    const six = plan('independent', closing, withU);
    expect(six.targets[4]).toMatchObject({ habit: 'zz-other', reason: REASON.otherSide });
    expect(six.targets[5]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
    expect(ids(six)).toContain('u-comp');
  });

  test('pickLookAlike orders and closes its chain too', () => {
    const content = stubContent(cards(), closing);
    const habits = [practisedOnce('aaa-anchor', 'gone')];
    const p = pickLookAlike({ content, level: 'supported', habits, finished: [], rng: zero }) as GeneratePlan;
    expect(p.targets).toHaveLength(4);
    expect(p.targets[3]).toMatchObject({ habit: 'zz-check', reason: REASON.closes });
  });
});

describe('a new learner has no history, and ties are not broken by id', () => {
  const FINISHED = ['friday-signature'];
  /** The anchors of 300 new learners at a level, and every habit their plans touch. */
  function crowd(content: Content, level: Level, finished: string[]) {
    const anchors = new Map<string, number>();
    const touched = new Set<string>();
    for (let s = 0; s < 300; s++) {
      const p = pickNext({ content, level, habits: [], finished, rng: seeded(1000 + s) }) as GeneratePlan;
      const a = anchorOf(p).habit;
      anchors.set(a, (anchors.get(a) ?? 0) + 1);
      for (const t of p.targets) touched.add(t.habit);
    }
    return { anchors, touched };
  }
  /** The cards of the first layer-and-tier group that the lead's order does not name (expert before universal, tier 1 first). */
  function firstGroup(content: Content) {
    const { habits, ranked } = content.order();
    const named = new Set(habits.slice(0, ranked));
    const rest = content.teachable().filter((c) => !named.has(c.id));
    const key = (c: { layer: string; tier: number }) => (c.layer === 'expert' ? 0 : 1) * 10 + c.tier;
    const first = Math.min(...rest.map(key));
    return rest.filter((c) => key(c) === first);
  }
  function spread(content: Content, finished: string[]) {
    const group = firstGroup(content);
    for (const level of ['guided', 'supported', 'independent'] as Level[]) {
      const { anchors, touched } = crowd(content, level, finished);
      expect(anchors.size, level).toBeGreaterThanOrEqual(Math.min(group.length, 60));
      expect([...anchors.keys()].every((id) => group.some((c) => c.id === id)), level).toBe(true);
      // A weighted draw gives its first of k candidates 5/15 of the draws; no anchor is taken more than three times a fair share.
      expect(Math.max(...anchors.values()), level).toBeLessThanOrEqual(3 * (300 / group.length));
      expect(touched.size, level).toBeGreaterThanOrEqual(2 * anchors.size);
      // 30 is the most habits the plans touched when ties fell by id (measured before this fix).
      expect(touched.size, level).toBeGreaterThan(30);
    }
  }

  test('three hundred new learners do not all start from the same few habits', () => {
    const whole = loadContent(wholeSetRaw());
    expect(whole.order().ranked).toBe(0);
    spread(whole, FINISHED);
  }, 30000);

  test('three hundred new learners do not all start from the same few habits, on the stub cards', () => {
    const content = stubContent(stubCards(300, 7));
    spread(content, content.seeds('guided').map((x) => x.id));
  }, 30000);

  test("a lead's order still decides among the cards it names", () => {
    const cards = [
      habitCard({ id: 'aa-x', tier: 1, words: ['harbor', 'lantern'] }), habitCard({ id: 'bb-x', tier: 1, words: ['granite', 'hollow'] }),
      habitCard({ id: 'cc-x', tier: 1, words: ['velvet', 'cobble'] }),
    ];
    const content = stubContent(cards, { habits: ['cc-x', 'aa-x', 'bb-x'] });
    expect(content.order().ranked).toBe(3);
    const take = (r: number) => anchorOf(pickNext({ content, level: 'guided', habits: [], finished: [], rng: () => r })).habit;
    // The weights are 3, 2, 1 of 6 over the lead's order; the shuffle's own rng() call is the same r.
    expect(take(0)).toBe('cc-x');
    expect(take(0.49)).toBe('cc-x');
    expect(take(0.5)).toBe('aa-x');
    expect(take(0.83)).toBe('aa-x');
    expect(take(0.84)).toBe('bb-x');
    for (let s = 0; s < 100; s++) {
      expect(['cc-x', 'aa-x', 'bb-x']).toContain(anchorOf(pickNext({ content, level: 'guided', habits: [], finished: [], rng: seeded(s) })).habit);
    }
  });

  test("a lead's order orders ties and nothing more: unnamed cards can still be drawn", () => {
    const cards = [
      habitCard({ id: 'zz-a', tier: 1, words: ['harbor', 'lantern'] }), habitCard({ id: 'zz-b', tier: 1, words: ['granite', 'hollow'] }),
      habitCard({ id: 'zz-c', tier: 1, words: ['velvet', 'cobble'] }), ...pad(8),
    ];
    const content = stubContent(cards, { habits: ['zz-b', 'zz-c', 'zz-a'] });
    const group = firstGroup(content);
    const counts = new Map<string, number>();
    for (let s = 0; s < 300; s++) {
      const a = anchorOf(pickNext({ content, level: 'guided', habits: [], finished: [], rng: seeded(s) })).habit;
      counts.set(a, (counts.get(a) ?? 0) + 1);
    }
    const n = (id: string) => counts.get(id) ?? 0;
    const top = [...counts].sort((x, y) => y[1] - x[1])[0][0];
    expect(top).toBe('zz-b');
    expect(n('zz-b')).toBeGreaterThan(n('zz-c'));
    expect(n('zz-c')).toBeGreaterThan(n('zz-a'));
    expect(n('zz-a') + n('zz-b') + n('zz-c')).toBeGreaterThanOrEqual(0.7 * 300);
    // The lead's order orders ties only: unnamed cards are still drawn (about 60 of the 300 are expected).
    expect(300 - n('zz-a') - n('zz-b') - n('zz-c')).toBeGreaterThan(0);
    for (const id of counts.keys()) if (!['zz-a', 'zz-b', 'zz-c'].includes(id)) expect(group.map((c) => c.id)).toContain(id);
  });

  test("a card the lead's order names comes before a better-placed card it does not name", () => {
    const cards = [
      habitCard({ id: 'u-named', layer: 'universal', tier: 3, words: ['harbor', 'lantern'] }),
      ...['e1', 'e2', 'e3', 'e4'].map((id, i) => habitCard({ id: `${id}-x`, layer: 'expert', tier: 1, words: [`${'klmn'[i]}wordone`, `${'klmn'[i]}wordtwo`] })),
      ...pad(6),
    ];
    const content = stubContent(cards, { habits: ['u-named'] });
    const counts = new Map<string, number>();
    for (let s = 0; s < 300; s++) {
      const a = anchorOf(pickNext({ content, level: 'guided', habits: [], finished: [], rng: seeded(s) })).habit;
      counts.set(a, (counts.get(a) ?? 0) + 1);
    }
    expect([...counts].sort((x, y) => y[1] - x[1])[0][0]).toBe('u-named');
  });

  test("the anchor's tie shuffle uses one rng call", () => {
    const calls = (content: Content, habits: HabitRecord[] = []) => {
      const r = seeded(5);
      let n = 0;
      const plan = pickNext({ content, level: 'guided', habits, finished: [], rng: () => (n++, r()) }) as GeneratePlan;
      return { plan, n };
    };
    const small = stubContent([habitCard({ id: 'aaa-anchor', tier: 1, words: ['harbor', 'lantern'] }), ...pad(8)]);
    const big = stubContent(stubCards(300, 7));
    const a = calls(small);
    const b = calls(big);
    // Every call a plan makes, in its order: the tie shuffle (1), the anchor's draw (1, none for an anchor
    // practiced once), the topic's draw (1 when there is a topic), one per companion, the kind (1, none for
    // an anchor practiced once), the industry, the deal type, and lenses.length - 1 for the lens shuffle.
    const expected = (c: { plan: GeneratePlan }, again: boolean) =>
      1 + (again ? 0 : 1) + (c.plan.topics.length > 0 ? 1 : 0) + (c.plan.targets.length - 1) + (again ? 0 : 1) + 2 + (LENSES.length - 1);
    expect(a.n).toBe(expected(a, false));
    expect(b.n).toBe(expected(b, false));
    // An anchor practiced once is taken with no draw, and still costs the one shuffle call.
    const again = calls(small, [practisedOnce('aaa-anchor', 'gone')]);
    expect(again.n).toBe(expected(again, true));
  });

  test('the same seed gives the same plan', () => {
    for (const content of [loadContent(wholeSetRaw()), stubs]) {
      for (const level of ['guided', 'independent'] as Level[]) {
        const run = () => pickNext({ content, level, habits: [], finished: FINISHED, rng: seeded(1234) });
        expect(run()).toEqual(run());
      }
    }
  });
});

// When less is the call (orchestration by context): the frozen content's depth index holds made-up statements on the test cards.
describe('a point where less is the call, and the context', () => {
  const recorded = before as unknown as Record<string, { calls: number; plan: Plan | null }>;
  const contents = recordedContents();
  /** Every teachable habit of the frozen content practiced once in full, the oldest first. */
  const allInFull = (): HabitRecord[] => frozen.teachable().map((c, i) => ({ habit: c.id, state: 'practised', evidence: [ev({ sessionId: `s${i}`, scenarioId: `g${i}`, at: i })] }));
  const lessOf = (p: Plan | null) => (p?.targets ?? []).filter((t) => t.depth !== undefined);

  test('with no depth index the plan is the one made before', () => {
    // Recorded from the picker as it stood before this change (plans-before-less.json), on content with no depth index: the
    // same plan for the same rng, and not one rng call more.
    const cases = recordedCases();
    expect(cases.length).toBe(Object.keys(recorded).length);
    for (const c of cases) {
      const content = contents[c.content];
      expect(content.depth()).toEqual({});
      const r = seeded(c.seed);
      let calls = 0;
      const pick = { content, level: c.level, habits: recordedHistory(content, c.history), finished: c.finished, rng: () => (calls++, r()) };
      const plan = (c.fn === 'next' ? pickNext(pick) : pickLookAlike(pick)) ?? null;
      expect(JSON.parse(JSON.stringify(plan)), c.name).toEqual(recorded[c.name].plan);
      expect(calls, c.name).toBe(recorded[c.name].calls);
    }
    expect(Object.values(recorded).filter((x) => x.plan?.source === 'generate').length).toBeGreaterThan(40);
  });

  test('the chosen statement\'s mark that it keeps something goes to the point\'s target, and is absent where the statement has none', () => {
    const { index, prose } = testDepth();
    const mark = (marked: boolean) => {
      const idx = Object.fromEntries(Object.entries(index).map(([h, es]) => [h, es.map((e) => (e.id === 'zq42orchard' ? { ...e, instead: 'accept' as const, ...(marked ? { keepsAnAsk: true as const } : {}) } : e))]));
      const pr = Object.fromEntries(Object.entries(prose).map(([h, ws]) => [h, Object.fromEntries(Object.entries(ws).map(([id, w]) => [id, id === 'zq42orchard' ? { ...w, instead: 'accept' as const } : w]))]));
      return loadContent(rawTestContent(), { depth: idx, depthProse: pr });
    };
    for (const marked of [true, false]) {
      const content = mark(marked);
      let seen = 0;
      for (let s = 0; s < 400 && seen < 3; s++) {
        const p = pickNext({ content, level: LEVELS[s % 3], habits: allInFull(), finished: ['friday-signature', 'uptime-promise'], rng: seeded(s) });
        for (const t of lessOf(p).filter((x) => x.depth!.statement === 'zq42orchard')) {
          seen++;
          expect(t.depth!.keepsAnAsk, `marked ${marked}`).toBe(marked ? true : undefined);
          expect('keepsAnAsk' in t.depth!, `marked ${marked}`).toBe(marked);
        }
      }
      expect(seen, `marked ${marked}`).toBeGreaterThan(0);
    }
  });

  test('the context makes the chosen statement true', () => {
    let tagged = 0;
    for (let s = 0; s < 300; s++) {
      for (const p of [
        pickNext({ content: frozen, level: LEVELS[s % 3], habits: allInFull(), finished: ['friday-signature', 'uptime-promise'], rng: seeded(s) }),
        pickLookAlike({ content: frozen, level: LEVELS[s % 3], habits: allInFull(), finished: [], rng: seeded(s) }),
      ]) {
        if (p?.source !== 'generate') continue;
        expect(p.context).toBeDefined();
        const [less] = lessOf(p);
        expect(less).toBeDefined();
        const entry = depthEntriesOf(frozen.depth(), less.habit).find((e) => e.id === less.depth!.statement)!;
        expect(less.depth!.tags).toEqual(entry.tags);
        if (entry.tags.length > 0) tagged++;
        expect(entry.tags.every((t) => p.context![t.dimension] === t.pole), `${less.habit} ${entry.id}`).toBe(true);
      }
    }
    expect(tagged).toBeGreaterThan(100);
  });

  test('the same input and rng give the same plan', () => {
    const plans = new Set<string>();
    for (let s = 0; s < 40; s++) {
      for (const habits of [[], allInFull()]) {
        const run = () => pickNext({ content: frozen, level: LEVELS[s % 3], habits, finished: ['friday-signature', 'uptime-promise'], rng: seeded(s) });
        const a = run();
        expect(a).toEqual(run());
        plans.add(JSON.stringify(a));
      }
    }
    // And different rngs give different plans: the draws are the rng's, not fixed.
    expect(plans.size).toBeGreaterThan(20);
  });

  test('with a depth index every written plan has a context, and its rng calls are the old ones and four more', () => {
    for (let s = 0; s < 60; s++) {
      const r = seeded(s);
      let calls = 0;
      const p = pickNext({ content: frozen, level: LEVELS[s % 3], habits: allInFull(), finished: ['friday-signature'], rng: () => (calls++, r()) }) as GeneratePlan;
      expect(p.source).toBe('generate');
      expect(p.context).toBeDefined();
      // The old ones (the shuffle, the anchor's draw for an anchor not practiced once, the topic's, one per companion, the kind
      // for an anchor not practiced once, the industry, the deal type, the lens shuffle), then: due, the statement, the ask,
      // the context; and, last, the "do less" point's place where the plan has one (Task 63). Every anchor here is practiced once; a
      // companion taken because it is due draws nothing.
      const companions = p.targets.length - 1 - lessOf(p).filter((t) => t.habit !== p.anchor).length;
      expect(calls).toBe(1 + (p.topics.length > 0 ? 1 : 0) + companions + 2 + (LENSES.length - 1) + 4 + (lessOf(p).length > 0 ? 1 : 0));
    }
  });

  // Every teachable habit of the frozen content practiced in full in two scenarios: none is practiced once, so the anchor is drawn
  // among the repeated ones, and every one of them may be the anchor.
  const allRepeated = (): HabitRecord[] => frozen.teachable().map((c, i) => ({ habit: c.id, state: 'repeated', evidence: [ev({ sessionId: `r${i}a`, scenarioId: `ga${i}`, at: i }), ev({ sessionId: `r${i}b`, scenarioId: `gb${i}`, at: 10 + i })] }));
  /** The second habit practiced once (it is the anchor, taken in order), the others repeated. */
  const oneOnce = (): HabitRecord[] => allRepeated().map((r, i) => (i === 1 ? { ...r, state: 'practised' as const, evidence: r.evidence.slice(0, 1) } : r));
  const recorder = (s: number) => {
    const r = seeded(s);
    const values: number[] = [];
    return { values, rng: () => { const v = r(); values.push(v); return v; } };
  };
  const at = <T,>(list: readonly T[], v: number) => list[Math.min(list.length - 1, Math.floor(v * list.length))];

  test('the rng calls are those of the head comment and a later draw is what it was', () => {
    // A point due (the third session, none met), drawn statement first: on the anchor, its habit having replaced the one drawn
    // (every habit repeated), or on a companion (the anchor practiced once, taken in order). The calls, in the head comment's order:
    // the tie shuffle; the anchor's draw (none for one practiced once); the topic; due, the statement, the ask; one per companion
    // drawn (none for the companion carrying the point); the kind (none for one practiced once); the industry; the deal type; the lens
    // shuffle; the context. The industry and the deal type are the values at those places.
    const seen = { anchor: 0, companion: 0 };
    for (const [history, once] of [[allRepeated, false], [oneOnce, true]] as const) {
      for (let s = 0; s < 90; s++) {
        const { values, rng } = recorder(s);
        const p = pickNext({ content: frozen, level: LEVELS[s % 3], habits: history(), finished: ['friday-signature', 'uptime-promise'], rng }) as GeneratePlan;
        const [less] = lessOf(p);
        expect(less, String(s)).toBeDefined();
        if (less.habit === p.anchor) seen.anchor++;
        else seen.companion++;
        const companions = p.targets.length - 1 - (less.habit !== p.anchor ? 1 : 0);
        const topic = p.topics.length > 0 ? 1 : 0;
        const industryAt = 1 + (once ? 0 : 1) + topic + 3 + companions + (once ? 0 : 1);
        // The context, then the "do less" point's place, last of all (Task 63): the value the plan records as the draw that set it.
        expect(values.length, String(s)).toBe(industryAt + 2 + (LENSES.length - 1) + 1 + 1);
        expect(p.lessPlace?.draw, String(s)).toBe(values.at(-1));
        expect(p.industry).toBe(at(INDUSTRIES, values[industryAt]));
        expect(p.dealType).toBe(at(DEAL_TYPES, values[industryAt + 1]));
      }
    }
    expect(seen.anchor).toBeGreaterThan(30);
    expect(seen.companion).toBeGreaterThan(30);
  });

  test("when the statement's habit becomes the anchor, the plan is the one whatever habit the anchor's own draw chose", () => {
    // Every habit repeated, so each may be the anchor: the point's statement decides it, and the anchor's draw (the second call)
    // is set aside; the topic's value is drawn again for the new anchor, so the plan is the same for any value of the anchor's draw.
    let swapped = 0;
    for (let s = 0; s < 60; s++) {
      const plans = [0.01, 0.3, 0.55, 0.8, 0.99].map((w) => {
        const r = seeded(s);
        let n = 0;
        const rng = () => { const v = r(); return n++ === 1 ? w : v; };
        const p = pickNext({ content: frozen, level: LEVELS[s % 3], habits: allRepeated(), finished: ['friday-signature', 'uptime-promise'], rng }) as GeneratePlan;
        // The anchor the draw alone gives: the plan made with no depth index for the same first draws.
        const q = seeded(s);
        let m = 0;
        const plain = pickNext({ content: noDepth, level: LEVELS[s % 3], habits: allRepeated(), finished: ['friday-signature', 'uptime-promise'], rng: () => { const v = q(); return m++ === 1 ? w : v; } }) as GeneratePlan;
        return { p, drawnAnchor: plain.anchor };
      });
      for (const { p } of plans) expect(p, String(s)).toEqual(plans[0].p);
      expect(lessOf(plans[0].p).map((t) => t.habit)).toEqual([plans[0].p.anchor]);
      if (plans.some((x) => x.drawnAnchor !== plans[0].p.anchor)) swapped++;
    }
    expect(swapped).toBeGreaterThan(30);
  });

  test.each([true, false])('over two thousand plans the share with a point that asks the neutral question is within three points of its rate, with a "do less" point: %s', (withLess) => {
    // With: the third session, none met, every habit practiced in full (forced). Without: nobody practiced in full.
    // The rate is over the plans with a point where the decoy fits (finding (k), A+B): a plan with none never asks it.
    let asked = 0;
    let open = 0;
    for (let s = 0; s < 2000; s++) {
      const p = pickNext({ content: frozen, level: LEVELS[s % 3], habits: withLess ? allInFull() : [], finished: ['friday-signature', 'uptime-promise'], rng: seeded(20_000 + s) }) as GeneratePlan;
      expect(lessOf(p).length).toBe(withLess ? 1 : 0);
      const ask = p.targets.filter((t) => t.ask !== undefined);
      expect(ask.length).toBeLessThanOrEqual(1);
      const fitting = p.targets.find((t) => t.depth === undefined && decoyFits(depthEntriesOf(frozen.depth(), t.habit), p.context!));
      if (fitting === undefined) {
        expect(ask, String(s)).toEqual([]);
        continue;
      }
      open++;
      if (ask.length === 0) continue;
      asked++;
      // The first target without depth where the decoy fits, with the statement in full that holds here, when one does.
      expect(ask[0]).toBe(fitting);
      const basis = fullBasis(depthEntriesOf(frozen.depth(), ask[0].habit), p.context!);
      expect(ask[0].ask).toEqual(basis ? { basis: { statement: basis.id, call: basis.call, placed: basis.placed } } : {});
    }
    expect(open).toBeGreaterThan(1000);
    expect(Math.abs(asked / open - ORCHESTRATION.askOnFullRate)).toBeLessThan(0.03);
  });

  test('no plan asks it on a point that has depth', () => {
    let both = 0;
    for (let s = 0; s < 600; s++) {
      for (const p of [
        pickNext({ content: frozen, level: LEVELS[s % 3], habits: allInFull(), finished: ['friday-signature', 'uptime-promise'], rng: seeded(s) }),
        pickLookAlike({ content: frozen, level: LEVELS[s % 3], habits: allInFull(), finished: [], rng: seeded(s) }),
      ]) {
        for (const t of p?.targets ?? []) expect(t.depth !== undefined && t.ask !== undefined, t.habit).toBe(false);
        if (p?.targets.some((t) => t.ask) && lessOf(p).length > 0) both++;
      }
    }
    expect(both).toBeGreaterThan(50);
  });
});

describe('a look-alike is the earlier situation with one fact turned', () => {
  const recorded = contrastBefore as unknown as Record<string, { calls: number; plan: Plan | null }>;
  const EARLIER: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'ample', leverage: 'even', resources: 'ample', relationship: 'ongoing', watching: 'unwatched' };
  const ANCHOR = 'why-now';
  const entriesOf = (habit: string) => depthEntriesOf(frozen.depth(), habit);
  const lessOf = (p: Plan | null) => (p?.targets ?? []).filter((t) => t.depth !== undefined);
  /** The stored depth of a point made on the anchor's statement `id`, as the writer stores it. */
  const pointDepth = (id: string) => {
    const e = entriesOf(ANCHOR).find((x) => x.id === id)!;
    return depthBlockOf({ level: kindOf(e)!, statement: e.id, tags: [...e.tags], call: e.call, detail: e.detail, placed: e.placed }, frozen.depthProse!(e.id)!);
  };
  /** What a written scenario records of its plan (since the look-alike keeps them): an industry and a deal type. */
  const RECORDED = { industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain' } as const;
  /**
   * The frozen content holding the earlier written scenario: with `context` (none: as written before contexts), its point on the
   * anchor in full or done less on `less`. One written in a context records its plan's industry and deal type (`recorded`; null:
   * stored before it did).
   */
  function heldWith(context: Context | undefined, less?: string, recorded: { industry: string; deal_type: string; company?: string; other_side?: string; topics?: string[] } | null = RECORDED): Content {
    const s = earlierWithoutContext(frozen);
    const points = s.points.map((p) => (p.habit === ANCHOR && less ? { ...p, depth: pointDepth(less) } : p));
    return frozen.withScenarios([{ ...s, points, ...(context ? { context, ...(recorded ?? {}) } : {}) }]);
  }
  /** The anchor practiced once on the earlier scenario (in full, or on its "do less" point), and nothing else on the map. */
  const onceOn = (less?: PointKind, more: HabitRecord[] = []): HabitRecord[] => [
    { habit: ANCHOR, state: 'practised', evidence: [ev({ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, ...(less ? { depth: less, call: true as const } : {}) })] },
    ...more,
  ];
  const pick = (content: Content, habits: HabitRecord[], s: number, rng: () => number = seeded(s)) =>
    ((s % 2 === 0 ? pickNext : pickLookAlike)({ content, level: LEVELS[s % 3], habits, finished: ['friday-signature', 'uptime-promise', EARLIER_ID], rng }) as GeneratePlan);
  const DIMS = Object.keys(EARLIER) as (keyof Context)[];
  const changed = (a: Context, b: Context) => DIMS.filter((d) => a[d] !== b[d]);

  test('the new context is the earlier one with that fact turned and nothing else', () => {
    let flipped = 0;
    let plain = 0;
    allContexts().forEach((base, i) => {
      const content = heldWith(base);
      const r = seeded(i);
      let calls = 0;
      const p = pick(content, onceOn(), i, () => (calls++, r()));
      expect(p.source).toBe('generate');
      expect(p.anchor).toBe(ANCHOR);
      expect([p.kind, p.contrastWith]).toEqual(['contrast_pair', EARLIER_ID]);
      const want = flipOf(entriesOf(ANCHOR), base, 'full');
      if (want === null) {
        plain++;
        expect(p.flip, JSON.stringify(base)).toBeUndefined();
        return;
      }
      flipped++;
      expect(p.flip).toEqual(want.flip);
      // The earlier situation, that one fact turned, and nothing else.
      expect(p.context).toEqual({ ...base, [want.flip.dimension]: want.flip.to });
      expect(changed(base, p.context!)).toEqual([want.flip.dimension]);
      expect(p.context![want.flip.dimension]).not.toBe(base[want.flip.dimension]);
      // The anchor is the "do less" point, on the statement the flip makes true, and the plan's only one; its point comes first.
      expect(p.targets[0].habit).toBe(ANCHOR);
      expect(lessOf(p).map((t) => [t.habit, t.depth!.statement])).toEqual([[ANCHOR, want.entry!.id]]);
      expect(want.entry!.tags.every((t) => p.context![t.dimension] === t.pole)).toBe(true);
      // Its rng calls are those of the head comment: no new draw (the statement is the flip's, the context one call), and the "do less"
      // point's place, last (Task 63), made though this point is the look-alike's first and keeps its place: the value is set aside.
      expect(calls).toBe(1 + (p.topics.length > 0 ? 1 : 0) + (p.targets.length - 1) + 2 + (LENSES.length - 1) + 4 + 1);
      expect(p.lessPlace).toMatchObject({ at: 0, among: 0 });
    });
    expect(flipped).toBeGreaterThan(100);
    expect(plain).toBeGreaterThan(50);
  });

  test('after a point done less, the flip turns its fact back and the habit is done in full', () => {
    for (const [statement, kind, dimension, from, to] of [['zq42orchard', 'concede', 'leverage', 'ours_weak', 'even'], ['zq43kiln', 'go_ahead', 'time', 'short', 'ample']] as const) {
      const id = entriesOf(ANCHOR).find((e) => e.id.endsWith(statement))!.id;
      const earlier = { ...EARLIER, [dimension]: from } as Context;
      const content = heldWith(earlier, id);
      for (let s = 0; s < 60; s++) {
        const p = pick(content, onceOn(kind), s);
        expect([p.kind, p.contrastWith, p.anchor]).toEqual(['contrast_pair', EARLIER_ID, ANCHOR]);
        expect(p.flip).toEqual({ dimension, from, to });
        expect(p.context).toEqual({ ...earlier, [dimension]: to });
        // In full: the anchor's point, first, carries no statement.
        expect(p.targets[0].habit).toBe(ANCHOR);
        expect(p.targets[0].depth).toBeUndefined();
      }
      // Even when a "do less" point is due and the anchor could carry one: the learner also did the earlier scenario's point in
      // full, in another session of it, so the habit is practiced in full and still practiced once.
      // A second line of defence: the picker keeps the anchor out of the "do less" loop when the flip leaves it in full. The first is
      // flipOf's own rule (less.test.ts, "after a point done less, a flip whose turned context makes another "do less" statement
      // true is not taken"): no statement of his doing less is true in the turned context, so one chosen for the anchor would be
      // dropped there anyway, and this guard cannot be broken on its own.
      const both = { ...EARLIER, [dimension]: from } as Context;
      const again: HabitRecord[] = [{
        habit: ANCHOR, state: 'practised',
        evidence: [ev({ sessionId: 's-full', scenarioId: EARLIER_ID, at: 5 }), ev({ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, depth: kind, call: true })],
      }];
      for (let s = 0; s < 30; s++) {
        const r = seeded(s);
        let calls = 0;
        const p = pick(heldWith(both, id), again, s, () => (calls++ === 2 ? 0 : r()));
        expect(p.flip).toEqual({ dimension, from, to });
        expect(p.context).toEqual({ ...both, [dimension]: to });
        expect(p.targets[0].habit).toBe(ANCHOR);
        expect(p.targets[0].depth, String(s)).toBeUndefined();
      }
    }
  });

  describe('after a session with a "do less" point, that habit\'s look-alike with a turned fact is offered first', () => {
    const OTHER = 'offer-a-yes-if';
    const ID = () => entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    /** The earlier situation, in which the "do less" statement's fact holds (leverage ours_weak): turning it back is lawful. */
    const WEAK = { ...EARLIER, leverage: 'ours_weak' } as Context;
    /** The other habit, practiced once, earlier and in full on a scenario with no context: ahead of the anchor in the ordinary order. */
    const otherOnce: HabitRecord = { habit: OTHER, state: 'practised', evidence: [ev({ sessionId: 's-other', scenarioId: 'friday-signature', at: 1 })] };
    const habits = (): HabitRecord[] => [otherOnce, ...onceOn('concede')];
    const look = (content: Content, h: HabitRecord[], finished: string[], s: number, rng: () => number = seeded(s)) =>
      pickLookAlike({ content, level: LEVELS[s % 3], habits: h, finished, rng }) as GeneratePlan;
    const LAST = ['friday-signature', EARLIER_ID];

    test('the ordinary order would take the other habit (the setup is a real choice)', () => {
      for (let s = 0; s < 20; s++) expect(look(heldWith(WEAK, ID()), habits(), ['friday-signature'], s).anchor).toBe(OTHER);
    });

    test('the habit of the last session\'s "do less" point is offered first, by the turn back to full, when it is lawful', () => {
      for (let s = 0; s < 60; s++) {
        const p = look(heldWith(WEAK, ID()), habits(), LAST, s);
        expect([p.source, p.anchor, p.contrastWith]).toEqual(['generate', ANCHOR, EARLIER_ID]);
        // What flipOf gives for that statement: the fact turned back to the pole the habit in full names; the anchor is in full.
        expect(p.flip).toEqual(flipOf(entriesOf(ANCHOR), WEAK, { statement: ID() })!.flip);
        expect(p.context).toEqual({ ...WEAK, [p.flip!.dimension]: p.flip!.to });
        expect(p.targets[0]).toMatchObject({ habit: ANCHOR });
        expect(p.targets[0].depth).toBeUndefined();
      }
    });

    test('a taught-back habit owes its look-alike as a repeated one does', () => {
      const held = (state: 'repeated' | 'taught_back'): HabitRecord[] => [
        otherOnce,
        { habit: ANCHOR, state, evidence: [ev({ sessionId: 'a', scenarioId: 'g-x', at: 3 }), ev({ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, depth: 'concede', call: true })] },
      ];
      for (let s = 0; s < 40; s++) {
        const p = look(heldWith(WEAK, ID()), held('repeated'), LAST, s);
        expect([p.source, p.anchor, p.contrastWith], String(s)).toEqual(['generate', ANCHOR, EARLIER_ID]);
        expect(look(heldWith(WEAK, ID()), held('taught_back'), LAST, s), String(s)).toEqual(p);
      }
    });

    test('when its look-alike is not lawful the ordinary order stands, with the same draws', () => {
      const cases: [string, Content, HabitRecord[]][] = [
        ['the earlier scenario records no cast', heldWith(WEAK, ID(), null), habits()],
        ['the earlier scenario has no context', heldWith(undefined, ID()), habits()],
        ['no turn is found: the statement\'s fact does not hold in the earlier situation', heldWith(EARLIER, ID()), habits()],
        ['the habit is repeated and the turn is not lawful', heldWith(WEAK, ID(), null), [otherOnce, { habit: ANCHOR, state: 'repeated', evidence: [ev({ sessionId: 'a', scenarioId: 'g-x', at: 3 }), ev({ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, depth: 'concede', call: true })] }]],
      ];
      for (const [name, content, h] of cases) {
        for (let s = 0; s < 20; s++) {
          let calls = 0;
          const counted = seeded(s);
          const p = look(content, h, LAST, s, () => (calls++, counted()));
          let ordinary = 0;
          const base = seeded(s);
          // The ordinary order: the same inputs with the last session not a "do less" one.
          const q = look(content, h, ['friday-signature'], s, () => (ordinary++, base()));
          expect(p, name).toEqual(q);
          expect(calls, name).toBe(ordinary);
          expect(p.anchor, name).toBe(OTHER);
        }
      }
    });

    test('after a session with no "do less" point the pick is what it was', () => {
      const content = heldWith(WEAK);
      for (let s = 0; s < 20; s++) {
        const h = [otherOnce, ...onceOn()];
        const p = look(content, h, LAST, s);
        expect(p.anchor).toBe(OTHER);
        expect(p).toEqual(look(content, h, ['friday-signature'], s));
      }
    });

    /** A history of the anchor: practiced once or repeated, with its latest practice on the earlier scenario, done less or in full. */
    const anchorRecord = (repeatedState: boolean, less: boolean): HabitRecord => ({
      habit: ANCHOR, state: repeatedState ? 'repeated' : 'practised',
      evidence: [
        ...(repeatedState ? [ev({ sessionId: 's-old', scenarioId: 'g-old', at: 3 })] : []),
        ev({ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, ...(less ? { depth: 'concede' as const, call: true as const } : {}) }),
      ],
    });
    /**
     * The habit is repeated through two older scenarios the content holds, and its "do less" point on the last scenario left no
     * practiced evidence (closed by "Show me": shown with every help): its latest practiced scenario is an older one.
     */
    const leftNoPractice: HabitRecord = {
      habit: ANCHOR, state: 'repeated',
      evidence: [
        ev({ sessionId: 's-old-1', scenarioId: 'friday-signature', at: 3 }),
        ev({ sessionId: 's-old-2', scenarioId: 'uptime-promise', at: 4 }),
        ev({ sessionId: 's-earlier', scenarioId: EARLIER_ID, at: 10, outcome: 'shown', help: ['nudge', 'smaller'], depth: 'concede', call: true }),
      ],
    };

    test('a "repeated" habit is offered a look-alike only when its point in the immediately preceding finished session was a "do less" point and the turn is lawful; in every other case a "repeated" habit is offered none, as before', () => {
      const rng = seeded(4141);
      const seen = { exception: 0, none: 0, other: 0, noPractice: 0 };
      for (let i = 0; i < 600; i++) {
        const pickOf = <T,>(xs: readonly T[]) => xs[Math.floor(rng() * xs.length)];
        const repeatedState = rng() < 0.7;
        const lessInScenario = rng() < 0.6;       // the held scenario's point on the anchor is a "do less" point
        const cast = pickOf(['recorded', 'recorded', 'none'] as const);
        const context = pickOf([WEAK, EARLIER, undefined] as const);
        const later = pickOf(['none', 'one-ordinary'] as const);    // an ordinary session after the "do less" one
        const withOther = rng() < 0.5;
        const content = heldWith(context, lessInScenario ? ID() : undefined, cast === 'recorded' ? RECORDED : null);
        // The point on the last scenario left no practiced evidence: the habit is repeated through older scenarios.
        const noPractice = repeatedState && lessInScenario && rng() < 0.4;
        const h = [...(withOther ? [otherOnce] : []), noPractice ? leftNoPractice : anchorRecord(repeatedState, lessInScenario)];
        const finished = ['friday-signature', EARLIER_ID, ...(later === 'one-ordinary' ? ['uptime-promise'] : [])];
        const level = LEVELS[i % 3];
        const p = pickLookAlike({ content, level, habits: h, finished, rng: seeded(i) }) as GeneratePlan | null;
        // The two conditions, read independently of the picker: the last finished scenario is the one with the "do less" point on the
        // anchor, and a turn back to full is found for its statement (cast recorded, context held, flipOf finds a turn).
        const lawful = lessInScenario && cast === 'recorded' && context !== undefined && flipOf(entriesOf(ANCHOR), context, { statement: ID() }) !== null;
        const lastWasLess = later === 'none' && !noPractice;
        if (noPractice) seen.noPractice++;
        if (repeatedState) {
          if (lastWasLess && lawful) {
            seen.exception++;
            expect(p?.anchor).toBe(ANCHOR);
            expect(p!.flip).toBeDefined();
            expect(p!.targets[0].depth).toBeUndefined();
          } else {
            // Never one on the repeated habit; and with nothing practiced once, none at all.
            if (withOther) { seen.other++; expect(p?.anchor).toBe(OTHER); } else { seen.none++; expect(p).toBeNull(); }
          }
        } else if (p && lastWasLess && lawful) {
          expect(p.anchor).toBe(ANCHOR);
        }
        // For every plan, whatever the history: one on a repeated habit has both conditions.
        if (p && p.anchor === ANCHOR && repeatedState) expect(lastWasLess && lawful).toBe(true);
      }
      expect(seen.exception).toBeGreaterThan(10);
      expect(seen.none).toBeGreaterThan(10);
      expect(seen.other).toBeGreaterThan(10);
      expect(seen.noPractice).toBeGreaterThan(10);
    });

    test('a "do less" point that left no practised evidence gives its habit no look-alike', () => {
      const content = heldWith(WEAK, ID());
      for (let s = 0; s < 20; s++) {
        // Alone: nothing practiced once, so none at all.
        expect(pickLookAlike({ content, level: LEVELS[s % 3], habits: [leftNoPractice], finished: LAST, rng: seeded(s) })).toBeNull();
        // With another habit practiced once: that one, never the repeated habit.
        expect((pickLookAlike({ content, level: LEVELS[s % 3], habits: [otherOnce, leftNoPractice], finished: LAST, rng: seeded(s) }) as GeneratePlan).anchor).toBe(OTHER);
      }
    });

    test('named cases: the "do less" session is not the last one; the turn is not lawful; the habit is repeated for other reasons', () => {
      const less = anchorRecord(true, true);
      const full = anchorRecord(true, false);
      // One ordinary session after the "do less" one: no exception.
      expect(pickLookAlike({ content: heldWith(WEAK, ID()), level: 'guided', habits: [less], finished: [...LAST, 'uptime-promise'], rng: seeded(1) })).toBeNull();
      // The last session had a "do less" point, the earlier scenario records no cast (turnOf gives null): none.
      expect(pickLookAlike({ content: heldWith(WEAK, ID(), null), level: 'guided', habits: [less], finished: LAST, rng: seeded(1) })).toBeNull();
      // Repeated for other reasons, the last session had no "do less" point: none.
      expect(pickLookAlike({ content: heldWith(WEAK), level: 'guided', habits: [full], finished: LAST, rng: seeded(1) })).toBeNull();
      // And the exception itself.
      expect((pickLookAlike({ content: heldWith(WEAK, ID()), level: 'guided', habits: [less], finished: LAST, rng: seeded(1) }) as GeneratePlan).anchor).toBe(ANCHOR);
    });

    test('the recorded histories (no "do less" point in the last session): no look-alike is on a repeated habit, as before', () => {
      const contents = recordedContents();
      for (const c of recordedCases().filter((x) => x.fn === 'lookAlike')) {
        const content = contents[c.content];
        const h = recordedHistory(content, c.history);
        const p = pickLookAlike({ content, level: c.level, habits: h, finished: c.finished, rng: seeded(c.seed) });
        if (p?.source === 'generate') expect(h.find((r) => r.habit === p.anchor)?.state, c.name).toBe('practised');
      }
    });

    test('the same draws give the same plan', () => {
      for (let s = 0; s < 20; s++) {
        expect(look(heldWith(WEAK, ID()), habits(), LAST, s)).toEqual(look(heldWith(WEAK, ID()), habits(), LAST, s));
      }
    });
  });

  /** A learner who has met a point where less was the call (on another habit), so nothing is forced: the level's rate decides. */
  const metElsewhere: HabitRecord = { habit: 'offer-a-yes-if', state: 'met', evidence: [ev({ sessionId: 's-met', scenarioId: 'uptime-promise', at: 5, outcome: 'shown', help: ['nudge', 'smaller'], depth: 'lightly' })] };
  /** An rng whose due draw (the third call: the tie shuffle, the topic, then lessDue) returns `due`; every other draw the seed's. */
  const dueAt = (s: number, due: number, count: { n: number } = { n: 0 }) => {
    const r = seeded(s);
    return () => (count.n++ === 2 ? due : r());
  };
  const finishedAll = ['friday-signature', 'uptime-promise', EARLIER_ID];

  test.each(LEVELS)('over two thousand look-alike plans, for a learner who has met such a point and whose earlier scenario is held with a context and a point in full, the share with a "do less" point is within three points of the level\'s rate (%s)', (level) => {
    const content = heldWith(EARLIER);
    expect(flipOf(entriesOf(ANCHOR), EARLIER, 'full')).not.toBeNull();
    let withLess = 0;
    for (let s = 0; s < 2000; s++) {
      const p = pickLookAlike({ content, level, habits: onceOn(undefined, [metElsewhere]), finished: finishedAll, rng: seeded(30_000 + s) }) as GeneratePlan;
      expect(p.anchor).toBe(ANCHOR);
      if (lessOf(p).length > 0) withLess++;
    }
    console.info(`look-alike at ${level}: ${withLess} of 2000 with a "do less" point (rate ${ORCHESTRATION.lessRate[level]})`);
    expect(Math.abs(withLess / 2000 - ORCHESTRATION.lessRate[level])).toBeLessThan(0.03);
  });

  test.each(LEVELS)('the same for plans from "Give me a scenario" (%s)', (level) => {
    const content = heldWith(EARLIER);
    let withLess = 0;
    for (let s = 0; s < 2000; s++) {
      const p = pickNext({ content, level, habits: onceOn(undefined, [metElsewhere]), finished: finishedAll, rng: seeded(50_000 + s) }) as GeneratePlan;
      expect(p.anchor).toBe(ANCHOR);
      if (lessOf(p).length > 0) withLess++;
    }
    console.info(`give me a scenario at ${level}: ${withLess} of 2000 with a "do less" point (rate ${ORCHESTRATION.lessRate[level]})`);
    expect(Math.abs(withLess / 2000 - ORCHESTRATION.lessRate[level])).toBeLessThan(0.03);
  });

  test('a learner who has not met one is given one by the look-alike, by a flip when one exists', () => {
    const content = heldWith(EARLIER);
    for (let s = 0; s < 60; s++) {
      // Even with the due draw above every rate: the look-alike forces it while none has been met.
      const p = pickLookAlike({ content, level: LEVELS[s % 3], habits: onceOn(), finished: [EARLIER_ID], rng: dueAt(s, 0.99) }) as GeneratePlan;
      expect(p.flip, String(s)).toEqual(flipOf(entriesOf(ANCHOR), EARLIER, 'full')!.flip);
      expect(lessOf(p).map((t) => t.habit)).toEqual([ANCHOR]);
    }
  });

  test('when not due, the plan is the contrast pair made before, and the rng calls are those the head comment lists', () => {
    const withContext = heldWith(EARLIER);
    const without = heldWith(undefined);
    for (let s = 0; s < 60; s++) {
      for (const fn of [pickNext, pickLookAlike]) {
        const runs = [withContext, without].map((content) => {
          const count = { n: 0 };
          const p = fn({ content, level: LEVELS[s % 3], habits: onceOn(undefined, [metElsewhere]), finished: finishedAll, rng: dueAt(s, 0.99, count) }) as GeneratePlan;
          return { p, calls: count.n };
        });
        // No flip and no "do less" point: the plan an earlier scenario with no context gives (the path contrast-before-flip.json records).
        expect(runs[0].p.flip).toBeUndefined();
        expect(lessOf(runs[0].p)).toEqual([]);
        expect([runs[0].p.kind, runs[0].p.contrastWith]).toEqual(['contrast_pair', EARLIER_ID]);
        expect(runs[0].p).toEqual(runs[1].p);
        // The tie shuffle, the topic, the three, one per companion, no kind (practiced once), industry and deal type, the lens shuffle, the context.
        expect(runs[0].calls).toBe(1 + (runs[0].p.topics.length > 0 ? 1 : 0) + 3 + (runs[0].p.targets.length - 1) + 2 + (LENSES.length - 1) + 1);
        expect(runs[0].calls).toBe(runs[1].calls);
      }
    }
  });

  test('after a point done less the turn back to full is taken whatever the rate says', () => {
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    const content = heldWith({ ...EARLIER, leverage: 'ours_weak' }, id);
    for (let s = 0; s < 60; s++) {
      for (const due of [0, 0.99]) {
        const p = pick(content, onceOn('concede'), s, dueAt(s, due));
        expect(p.flip, `${s} ${due}`).toEqual({ dimension: 'leverage', from: 'ours_weak', to: 'even' });
        expect(p.targets[0]).toMatchObject({ habit: ANCHOR });
        expect(p.targets[0].depth).toBeUndefined();
      }
    }
  });

  test('with no clear tag there is no flip and the plan is the pair made before', () => {
    // The earlier situation made both of the anchor's "do less" statements true; turning the conceded one's fact back leaves the
    // other (on a short time) true, and it has no other fact to turn: no flip.
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    const both = { ...EARLIER, leverage: 'ours_weak', time: 'short' } as Context;
    expect(flipOf(entriesOf(ANCHOR), both, { statement: id })).toBeNull();
    const content = heldWith(both, id);
    const without = heldWith(undefined, id);
    for (let s = 0; s < 60; s++) {
      const runs = [content, without].map((c) => {
        const r = seeded(s);
        let calls = 0;
        return { p: pick(c, onceOn('concede'), s, () => (calls++, r())), calls: () => calls };
      });
      expect(runs[0].p.flip).toBeUndefined();
      expect([runs[0].p.kind, runs[0].p.contrastWith]).toEqual(['contrast_pair', EARLIER_ID]);
      // The pair the same input makes when the earlier scenario has no context: the same plan, the same rng calls.
      expect(runs[0].p).toEqual(runs[1].p);
      expect(runs[0].calls()).toBe(runs[1].calls());
    }
  });

  test('a flip gives the anchor a "do less" point only once the habit is practiced in full as often as a "do less" point needs', () => {
    const settings = ORCHESTRATION as { fullFirst: number };
    const before = settings.fullFirst;
    try {
      for (const fullFirst of [1, 2]) {
        settings.fullFirst = fullFirst;
        for (let s = 0; s < 30; s++) {
          // Practiced in full once, on the earlier scenario, in a context where a flip exists.
          const p = pick(heldWith(EARLIER), onceOn(), s);
          if (fullFirst === 1) {
            expect(p.flip, String(s)).toBeDefined();
            expect(lessOf(p).map((t) => t.habit)).toEqual([ANCHOR]);
          } else {
            expect(p.flip, String(s)).toBeUndefined();
            expect(lessOf(p).map((t) => t.habit), String(s)).not.toContain(ANCHOR);
          }
        }
      }
    } finally {
      settings.fullFirst = before;
    }
  });

  test('the neutral question goes as a decoy only on the first point pressed in full where its verdict cannot pull against the scenario (finding (k), A+B)', () => {
    // Plans over every context the earlier scenario can have been written in (flipped look-alikes when a flip exists), and plain
    // next plans: wherever the question is asked, it is on the first point pressed in full, not the flipped anchor, where decoyFits holds.
    const fits = (p: GeneratePlan, t: Target) => decoyFits(entriesOf(t.habit), p.context!, p.flip ? { dimension: p.flip.dimension, to: p.flip.to } : undefined);
    let asked = 0;
    let byB = 0;
    let skipped = 0;
    const plans: GeneratePlan[] = [];
    allContexts().forEach((base, i) => {
      if (i % 3 !== 0) return;
      for (const s of [i, i + 1]) plans.push(pick(heldWith(base), onceOn(), s));
    });
    const inFull = (): HabitRecord[] => frozen.teachable().map((c, i) => ({ habit: c.id, state: 'practised', evidence: [ev({ sessionId: `s${i}`, scenarioId: `g${i}`, at: i })] }));
    for (let s = 0; s < 600; s++) plans.push(pickNext({ content: frozen, level: LEVELS[s % 3], habits: inFull(), finished: ['friday-signature', 'uptime-promise'], rng: seeded(30_000 + s) }) as GeneratePlan);
    for (const p of plans) {
      const open = p.targets.filter((t) => t.depth === undefined && !(p.flip !== undefined && t.habit === p.anchor));
      // Points rule B alone turns away: A would allow them, the flip does not.
      if (p.flip) byB += open.filter((t) => decoyFits(entriesOf(t.habit), p.context!) && !fits(p, t)).length;
      const at = p.targets.findIndex((t) => t.ask !== undefined);
      if (at < 0) continue;
      asked++;
      expect(fits(p, p.targets[at]), p.targets[at].habit).toBe(true);
      expect(p.targets[at]).toBe(open.find((t) => fits(p, t)));
      if (open[0] !== p.targets[at]) skipped++;
    }
    // Both rules have work to do here: some plans ask on a later point than the first pressed in full (A), and flipped plans
    // have points that only B turns away, so a picker that left the flip out would ask on one of them.
    expect(asked).toBeGreaterThan(20);
    expect(skipped).toBeGreaterThan(0);
    expect(byB).toBeGreaterThan(0);
  });

  test('a flipped look-alike asks the neutral question where a point\'s reason in full names the turned fact at its turned pole (review I3)', () => {
    // The earlier situation held at ours_weak, so the look-alike turns leverage to even. The frozen content, with an in-full statement
    // of his on every other habit whose reason is leverage even, read first.
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    const base = heldWith({ ...EARLIER, leverage: 'ours_weak' }, id);
    const index = base.depth();
    // One habit's reason names another fact that holds here (stakes high), not the turned one: A allows it, B turns it away. It is
    // the first point after the anchor in these plans, so the question goes past it.
    const OFF = 'who-else-is-affected';
    const reason = (h: string): DepthEntry => ({
      id: `zz-even-${h}`, level: 'full', tags: [h === OFF ? { dimension: 'stakes', pole: 'high' } : { dimension: 'leverage', pole: 'even' }], call: 'expert', detail: 'expert', placed: false,
    });
    const reasoned: DepthIndex = Object.fromEntries(Object.entries(index).map(([h, es]) => [h, h === ANCHOR ? es : [reason(h), ...es]]));
    const content: Content = { ...base, depth: () => reasoned };
    const flipAt = (p: GeneratePlan) => ({ dimension: p.flip!.dimension, to: p.flip!.to });
    let asked = 0;
    let fitCount = 0;
    let passedByB = 0;
    for (let s = 0; s < 300; s++) {
      const p = pick(content, onceOn('concede'), s);
      expect(p.flip).toBeDefined();
      const fitting = p.targets.findIndex((t, i) => i > 0 && t.depth === undefined && decoyFits(depthEntriesOf(reasoned, t.habit), p.context!, flipAt(p)));
      const at = p.targets.findIndex((t) => t.ask !== undefined);
      if (at >= 0) asked++;
      if (fitting >= 0) fitCount++;
      // Asked where it fits (on the first such point), and only where the draw asks it at all.
      if (at >= 0) expect(at, String(s)).toBe(fitting);
      // The first point A allows but B turns away (its reason does not name the turned fact): asked past it (review 2, M-8).
      const byA = p.targets.findIndex((t, i) => i > 0 && t.depth === undefined && decoyFits(depthEntriesOf(reasoned, t.habit), p.context!));
      if (at >= 0 && byA >= 0 && byA !== at) passedByB++;
    }
    // Measured: a point fits on most plans, the draw asks on some of them, and on some B passes over the first point A allows, so a
    // picker that left the flip out would ask there.
    expect(fitCount).toBeGreaterThan(200);
    expect(asked).toBeGreaterThan(0);
    expect(passedByB).toBeGreaterThan(0);
  });

  test('the neutral question is never put on the anchor of a flipped pair', () => {
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    const content = heldWith({ ...EARLIER, leverage: 'ours_weak' }, id);
    let asked = 0;
    let open = 0;
    for (let s = 0; s < 600; s++) {
      const p = pick(content, onceOn('concede'), s);
      expect(p.flip).toBeDefined();
      expect(p.targets[0].habit).toBe(ANCHOR);
      expect(p.targets[0].ask, String(s)).toBeUndefined();
      // On the first other point pressed in full where the decoy fits (finding (k), A+B), if any.
      const flip = { dimension: p.flip!.dimension, to: p.flip!.to };
      const fitting = p.targets.findIndex((t, i) => i > 0 && t.depth === undefined && decoyFits(entriesOf(t.habit), p.context!, flip));
      if (p.targets.some((t, i) => i > 0 && t.depth === undefined)) open++;
      const at = p.targets.findIndex((t) => t.ask !== undefined);
      if (at < 0) continue;
      asked++;
      expect(at).toBe(fitting);
    }
    // Here no in-full reason of any other point names the turned leverage (rule B), so the question is never asked as a decoy.
    expect(open).toBeGreaterThan(500);
    expect(asked).toBe(0);
  });

  test('a "do less" point the fixed context cannot hold is dropped, and the context drawn again is the fixed one', () => {
    // After a point done less, the flipped context is fixed. A companion practiced in full has usable statements (on scarce
    // resources and a short time, and on low stakes), none of them true of it: when a "do less" point is due on it, it is dropped.
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    const content = heldWith({ ...EARLIER, leverage: 'ours_weak' }, id);
    const fixed = EARLIER;
    for (const e of usable(entriesOf('offer-a-yes-if'))) expect(e.tags.every((t) => fixed[t.dimension] === t.pole), e.id).toBe(false);
    const companion: HabitRecord = { habit: 'offer-a-yes-if', state: 'repeated', evidence: [ev({ sessionId: 'c1', scenarioId: 'a', at: 1 }), ev({ sessionId: 'c2', scenarioId: 'b', at: 2 })] };
    let dropped = 0;
    for (let s = 0; s < 60; s++) {
      // The due draw (the third: after the tie shuffle and the topic) made to hold; every other draw the seed's own.
      const r = seeded(s);
      let calls = 0;
      const due = () => (calls++ === 2 ? 0 : r());
      vi.mocked(contextFor).mockClear();
      const p = pick(content, onceOn('concede', [companion]), s, due);
      const drawn = vi.mocked(contextFor).mock.calls.map(([a]) => a);
      expect(p.topics.length).toBe(1);
      expect(p.flip).toEqual({ dimension: 'leverage', from: 'ours_weak', to: 'even' });
      // A lawful context: the fixed one, and no point whose statement it contradicts.
      expect(p.context).toEqual(fixed);
      expect(lessOf(p)).toEqual([]);
      for (const a of drawn) expect(a.fixed).toEqual(fixed);
      if (!p.targets.some((t) => t.habit === 'offer-a-yes-if')) continue;
      // The companion's statement was chosen, could not hold, and was dropped: the context was drawn twice, the second time with
      // no "do less" point, and it is the plan's own.
      dropped++;
      expect(drawn.map((a) => a.targets.filter((t) => t.depth !== undefined).map((t) => t.habit))).toEqual([['offer-a-yes-if'], []]);
      expect(p.targets).toEqual(drawn[1].targets.map((t) => (t.habit === ANCHOR ? t : expect.objectContaining({ habit: t.habit }))));
    }
    expect(dropped).toBeGreaterThan(20);
  });

  test("a flipped look-alike has the earlier scenario's industry, deal type and topics", () => {
    // After a point in full (a flip to a "do less" point) and after a point done less (the turn back): over many draws, the plan's
    // industry, deal type and topics are the earlier scenario's, never a fresh draw. Its topics here are none, where a fresh draw
    // always finds the content's one topic.
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    const recorded = { industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain', topics: [] as string[] };
    expect(frozen.topics().length).toBeGreaterThan(0);
    for (const [content, habits] of [[heldWith(EARLIER, undefined, recorded), onceOn()], [heldWith({ ...EARLIER, leverage: 'ours_weak' }, id, recorded), onceOn('concede')]] as const) {
      const industries = new Set<string>();
      for (let s = 0; s < 120; s++) {
        const p = pick(content, habits, s);
        expect(p.flip, String(s)).toBeDefined();
        expect([p.industry, p.dealType, p.topics], String(s)).toEqual([recorded.industry, recorded.deal_type, []]);
        industries.add(p.industry);
      }
      expect([...industries]).toEqual([recorded.industry]);
    }
    // The earlier scenario's own topic, when it has one.
    for (let s = 0; s < 30; s++) expect(pick(heldWith(EARLIER), onceOn(), s).topics).toEqual(earlierWithoutContext(frozen).topics);
  });

  test('the rng calls of a flipped plan are those of the head comment, and a later draw is what it was', () => {
    const recorded = { industry: 'IoT platform', deal_type: 'data processing agreement', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain', topics: [] as string[] };
    const content = heldWith(EARLIER, undefined, recorded);
    for (let s = 0; s < 120; s++) {
      const r = seeded(s);
      const values: number[] = [];
      const p = pick(content, onceOn(), s, () => {
        const v = r();
        values.push(v);
        return v;
      });
      expect(p.flip).toBeDefined();
      // The tie shuffle, the topic (made though the plan takes the earlier scenario's), the three, one per companion, no kind
      // (practiced once), the industry and the deal type (made and set aside), the lens shuffle, the context, and the "do less" point's
      // place where the plan has one (Task 63; here the anchor's, the look-alike's first point: set aside).
      const topicCall = frozen.topics().length > 0 ? 1 : 0;
      const place = p.targets.some((t) => t.depth !== undefined) ? 1 : 0;
      expect(values.length).toBe(1 + topicCall + 3 + (p.targets.length - 1) + 2 + (LENSES.length - 1) + 1 + place);
      // The lens shuffle reads the calls after the industry and the deal type, exactly where it read them before: the same lenses
      // as a shuffle made from those values.
      const shuffle = values.slice(values.length - 1 - place - (LENSES.length - 1), values.length - 1 - place);
      const lenses = [...LENSES];
      for (let i = lenses.length - 1, k = 0; i > 0; i--, k++) {
        const j = Math.floor(shuffle[k] * (i + 1));
        [lenses[i], lenses[j]] = [lenses[j], lenses[i]];
      }
      // As shuffled, but for a "do less" point that drew "how far": it takes the first lens left over (this plan has fewer than six points).
      const less = p.targets.findIndex((t) => t.depth !== undefined);
      const expected = lenses.slice(0, p.targets.length);
      if (less >= 0 && expected[less] === 'depth') expected[less] = lenses[p.targets.length];
      expect(p.lenses).toEqual(expected);
      // The same rng over an earlier scenario that records another industry and deal type: every other part of the plan the same.
      const other = pick(heldWith(EARLIER, undefined, { industry: 'gaming company', deal_type: 'joint venture', company: 'Larkspur Routing', other_side: 'Tidewell Cold Chain', topics: [] }), onceOn(), s);
      expect([other.industry, other.dealType]).toEqual(['gaming company', 'joint venture']);
      expect({ ...other, industry: p.industry, dealType: p.dealType }).toEqual(p);
    }
  });

  test('an earlier scenario that recorded no industry gives no flip and the contrast pair made before', () => {
    // Written in a context before a scenario recorded its industry and deal type: the look-alike cannot be the same situation, so it
    // is not built as one. After a point in full and after a point done less: the plan, and every rng call, of the same earlier
    // scenario held with no context.
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    for (const [context, less, habits] of [[EARLIER, undefined, onceOn()], [{ ...EARLIER, leverage: 'ours_weak' } as Context, id, onceOn('concede')]] as const) {
      expect(flipOf(entriesOf(ANCHOR), context, less ? { statement: less } : 'full')).not.toBeNull();
      for (let s = 0; s < 60; s++) {
        const runs = [heldWith(context, less, null), heldWith(undefined, less)].map((c) => {
          const r = seeded(s);
          let calls = 0;
          return { p: pick(c, habits, s, () => (calls++, r())), calls: () => calls };
        });
        expect(runs[0].p.flip, String(s)).toBeUndefined();
        expect([runs[0].p.kind, runs[0].p.contrastWith]).toEqual(['contrast_pair', EARLIER_ID]);
        expect(runs[0].p).toEqual(runs[1].p);
        expect(runs[0].calls()).toBe(runs[1].calls());
      }
    }
  });

  test('an earlier scenario that records no other side or no company gives no turned fact, and one of the learner\'s own gives none', () => {
    // As above, where the earlier scenario records its industry and deal type and lacks a name (or is the learner's own): the contrast
    // pair made before, with every rng call of the same earlier scenario held with no context.
    const id = entriesOf(ANCHOR).find((e) => e.id.endsWith('zq42orchard'))!.id;
    // A name of white space only records no name (the one rule, look-alike.ts `recordsCast`, shared with the writer's cast).
    const without = (hide: 'company' | 'other_side' | 'own' | 'blank_company' | 'blank_other_side' | 'blank_deal_type') => (context: Context | undefined, less?: string): Content => {
      const held = heldWith(context, less);
      const s = held.scenario(EARLIER_ID);
      const blank = '  \n\t ';
      const changed = hide === 'own' ? { ...s, source: 'own' as const }
        : hide === 'blank_company' ? { ...s, company: blank }
          : hide === 'blank_other_side' ? { ...s, other_side: blank }
            : hide === 'blank_deal_type' ? { ...s, deal_type: blank }
              : { ...s, [hide]: undefined };
      return frozen.withScenarios([changed as Scenario]);
    };
    for (const hide of ['company', 'other_side', 'own', 'blank_company', 'blank_other_side', 'blank_deal_type'] as const) {
      for (const [context, less, habits] of [[EARLIER, undefined, onceOn()], [{ ...EARLIER, leverage: 'ours_weak' } as Context, id, onceOn('concede')]] as const) {
        for (let s = 0; s < 40; s++) {
          const run = (c: Content) => {
            const r = seeded(s);
            let calls = 0;
            return { p: pick(c, habits, s, () => (calls++, r())), calls: () => calls };
          };
          const named = run(without(hide)(context, less));
          const plain = run(heldWith(undefined, less));
          expect(named.p.flip, `${hide} ${s}`).toBeUndefined();
          expect(named.p).toEqual(plain.p);
          expect(named.calls()).toBe(plain.calls());
        }
      }
    }
    // With both names recorded, the same earlier scenario gives a flip.
    expect(pick(heldWith(EARLIER), onceOn(), 1).flip).toBeDefined();
  });

  test('an earlier scenario with no context gives the contrast pair made before', () => {
    // Recorded from the picker as it stood before a look-alike could turn a fact (contrast-before-flip.json): the earlier written
    // scenario held with no context gives the same plan for the same rng, and not one rng call more.
    const content = contrastContent();
    const cases = contrastCases();
    expect(cases.length).toBe(Object.keys(recorded).length);
    // Task 29 chooses a "do less" point's statement by kind first, so on why-now (his concede and go ahead, a model's "lightly")
    // four recorded points rest on another of its statements, and their context follows it: everything else, and every rng call,
    // is as recorded.
    // The lenses are read apart (Task 53): a "do less" point is never given the angle about how far, so its lens may differ from the recorded one.
    // Task 63: the "do less" point's place is drawn last, one call more, so each plan is read apart from that place (`unplaced`).
    const restOf = (p: Plan | null) => JSON.parse(JSON.stringify(p && p.source === 'generate' ? { ...unplaced(p), context: undefined, lenses: undefined, targets: unplaced(p).targets.map(({ depth: _d, ask: _a, ...t }) => t) } : p));
    const moved: string[] = [];
    const decoyMoved: string[] = [];
    for (const c of cases) {
      const r = seeded(c.seed);
      let calls = 0;
      const input = { content, level: c.level, habits: contrastHistory(content, c.habit), finished: c.finished, rng: () => (calls++, r()) };
      const plan = (c.fn === 'next' ? pickNext(input) : pickLookAlike(input)) ?? null;
      expect(calls, c.name).toBe(recorded[c.name].calls + placeCalls(plan));
      if (plan?.source === 'generate') expect(plan.flip).toBeUndefined();
      // Task 53: a "do less" point is never given the angle about how far, so its lens may differ from the recorded one; every other lens is as recorded.
      if (plan?.source === 'generate') {
        const was = (recorded[c.name].plan as GeneratePlan).lenses;
        expect(plan.lenses, c.name).toHaveLength(plan.targets.length);
        plan.targets.forEach((t, i) => {
          // Every lens is as recorded, but a "do less" point's that was "how far": that one is another angle no other point has.
          if (t.depth !== undefined && was[i] === 'depth') {
            expect(plan.lenses[i], c.name).not.toBe('depth');
            expect(plan.lenses.filter((l) => l === plan.lenses[i]), c.name).toHaveLength(1);
          } else expect(plan.lenses[i], c.name).toBe(was[i]);
        });
      }
      // Finding (k), A+B: the neutral question's decoy is read apart. Where it is asked, it is on the first point pressed in full where
      // decoyFits holds; where the recorded plan had it on a point that does not fit, it has moved or gone (listed below).
      if (plan?.source === 'generate') {
        const rec = recorded[c.name].plan as GeneratePlan;
        const asked = (p: GeneratePlan) => p.targets.find((t) => t.ask !== undefined)?.habit ?? null;
        const fitting = plan.targets.find((t) => t.depth === undefined && decoyFits(depthEntriesOf(frozen.depth(), t.habit), plan.context!));
        if (asked(plan) !== null) expect(asked(plan), c.name).toBe(fitting?.habit);
        // The draw is the same, so where the recorded plan asked it and a point fits, it is asked there (review M3); where it did
        // not move, its basis is as recorded (review I2).
        if (asked(rec) !== null && fitting !== undefined) expect(asked(plan), c.name).toBe(fitting.habit);
        if (asked(rec) === null) expect(asked(plan), c.name).toBeNull();
        if (asked(plan) !== null && asked(plan) === asked(rec)) {
          expect(plan.targets.find((t) => t.ask)!.ask, c.name).toEqual(rec.targets.find((t) => t.ask)!.ask);
        }
        if (asked(plan) !== asked(rec)) {
          decoyMoved.push(c.name);
          expect(asked(rec), c.name).not.toBeNull();
          expect(decoyFits(depthEntriesOf(frozen.depth(), asked(rec)!), plan.context!), c.name).toBe(false);
        }
      }
      const noAsk = (p: unknown) => {
        const x = JSON.parse(JSON.stringify(unplaced(p)));
        return x && Array.isArray(x.targets) ? { ...x, targets: x.targets.map(({ ask: _a, ...t }: Target) => t) } : x;
      };
      const unlensed = (p: unknown) => JSON.stringify({ ...noAsk(p), lenses: undefined });
      if (unlensed(plan) === unlensed(recorded[c.name].plan)) continue;
      moved.push(c.name);
      expect(restOf(plan), c.name).toEqual(restOf(recorded[c.name].plan));
      const was = (recorded[c.name].plan as GeneratePlan).targets.filter((t) => t.depth !== undefined).map((t) => t.habit);
      const now = lessOf(plan);
      expect(now.map((t) => t.habit)).toEqual(was);
      for (const t of now) {
        const e = usable(depthEntriesOf(frozen.depth(), t.habit)).find((x) => x.id === t.depth!.statement)!;
        expect(e, c.name).toBeDefined();
        expect(e.tags.every((g) => (plan as GeneratePlan).context![g.dimension] === g.pole)).toBe(true);
      }
    }
    expect(moved).toEqual(['look-alike 0', 'next 1', 'look-alike 9', 'look-alike 11']);
    expect(decoyMoved).toEqual(['look-alike 3', 'look-alike 4', 'look-alike 7', 'next 8', 'look-alike 8', 'next 10', 'look-alike 14', 'look-alike 16']);
    expect(Object.values(recorded).filter((x) => x.plan?.source === 'generate' && (x.plan as GeneratePlan).kind === 'contrast_pair').length).toBeGreaterThan(25);
  });
});
