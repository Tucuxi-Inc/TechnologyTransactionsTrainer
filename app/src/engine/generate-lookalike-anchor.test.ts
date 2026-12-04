// A look-alike that keeps its cast is given no anchor line, and its first point, pressed in full where the earlier point did less,
// is told what the call was and that the habit is now done in full. Test content and made-up words only; no model is called.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import { MOVES } from '@/content/depth';
import type { PointKind } from '@/content/depth';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { roomOf } from '@/engine/budget';
import { CONTEXT_SAYS } from '@/engine/context';
import {
  assembleScenario, colleagueFor, CONTRAST_QUESTION, contrastNotices, contrastSecond, EARLIER_VERB, EARLIER_CALL_MAX, pointPrompt, POINT_KEYS, SITUATION_KEYS, situationFrom, situationPrompt,
} from '@/engine/generate';
import type { SituationReply, WrittenPoint } from '@/engine/generate';
import { anchorChoice, anchorLine } from '@/engine/generate-checks';
import { castOf } from '@/engine/look-alike';
import type { GeneratePlan, Target } from '@/engine/picker';
import { LENS_LINE } from '@/engine/variety';
import pin from '@/engine/fixtures/situation-before-context.json';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const points = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const clone = <T,>(x: T): T => structuredClone(x);
const count = (hay: string, needle: string) => hay.split(needle).length - 1;

const COMPANY = 'Larkspur Routing';
const EARLIER_ID = 'g-157';
const ORCHARD = 'zq42orchard';
const base = pin.plans.guided as GeneratePlan;
const LESS_CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const BACK = { dimension: 'leverage', from: 'ours_weak', to: 'even' } as const;
const orchard: NonNullable<Target['depth']> = { level: 'concede', statement: ORCHARD, tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'expert', placed: false };

/** The earlier scenario as this app stores one, its why-now point a "do less" point (or not), recording its cast. */
function earlierScenario(less: boolean, over: Partial<Scenario> = {}): Scenario {
  const s = situationFrom({ ...clone(reply), company: COMPANY }, colleagueFor(EARLIER_ID), base.dealType).situation;
  const targets = base.targets.map((t, i) => (i === 1 && less ? { ...t, depth: orchard } : { ...t }));
  const plan: GeneratePlan = { ...base, targets, context: LESS_CONTEXT };
  const written = assembleScenario(s, points, plan, EARLIER_ID, 'm', content);
  return { ...written, id: 'g-earlier', context: { ...LESS_CONTEXT }, ...over };
}
/** The stored depth of the earlier scenario's why-now point, made over: its kind and the words of its call (made up). */
function withStoredCall(s: Scenario, level: PointKind, words: string): Scenario {
  const out = clone(s);
  const at = out.points.findIndex((p) => p.habit === 'why-now');
  const d = out.points[at].depth as Record<string, unknown> | undefined;
  if (d === undefined) throw new Error('the earlier point holds no depth');
  const rest = { ...d } as Record<string, unknown>;
  delete rest.does; delete rest.insteadSays; delete rest.instead; delete rest.givesUp; delete rest.noteForLater; delete rest.keepsAnAsk;
  out.points[at].depth = (level === 'lightly'
    ? { ...rest, level, does: words }
    : { ...rest, level, instead: MOVES[level][0], insteadSays: words, givesUp: 'A made-up loss.', noteForLater: 'A made-up watch.' }) as never;
  return out;
}

/** The look-alike's plan: its anchor (why-now) first and pressed in full, the fact turned back, the earlier scenario held. */
function backPlan(extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const [who, why, offer] = base.targets;
  return {
    ...base, kind: 'contrast_pair', contrastWith: 'g-earlier', anchor: 'why-now', targets: [{ ...why }, { ...who }, { ...offer }],
    lenses: [base.lenses[1], base.lenses[0], base.lenses[2]], context: { ...LESS_CONTEXT, leverage: 'even' }, flip: { ...BACK }, ...extra,
  };
}
const heldLess = (call = 'raise it only if asked later', level: PointKind = 'concede') => content.withScenarios([withStoredCall(earlierScenario(true), level, call)]);
const noCast = (c: Content) => c.withScenarios([{ ...c.scenario('g-earlier'), company: undefined }]);
const situation = () => situationFrom({ ...clone(reply), company: COMPANY }, colleagueFor(EARLIER_ID), base.dealType).situation;
const slot = (q: { user: string }) => q.user.slice(q.user.lastIndexOf('\nPOINT\n') + '\nPOINT\n'.length);
const firstPoint = (plan: GeneratePlan, c: Content) => pointPrompt({ plan, content: c, situation: situation(), index: 0, earlier: [] });

/** Today's lines, word for word. */
const OLD_NOTICES = (said: string) =>
  `This question asks what is different from the earlier situation. The key notice is the one fact that differs here: ${said} The second notice is what that changes about how to go at this habit here. The third is one thing that stays the same.`;
const NEW_NOTICES = (call: string, verb: string, said: string) =>
  `This question asks what is different from the earlier situation. Earlier the call was: ${call}. Here the habit is done in full. The key notice is the one fact that differs here, in this deal's terms: ${said} The second notice is what that changes: what was ${verb} before is now done in full, said in this deal's terms. The third is one thing that stays the same.`;

/** The longest the first point's slot gets (measured below), of the slot's 1,500. */
const WORST_POINT_SLOT = 1054;
const SENTENCE = 'Build the situation so that this is true of it';

describe('a look-alike that keeps its cast is told no anchor line', () => {
  const ids = (() => {
    let x = 20260924;
    return Array.from({ length: 300 }, () => `g-${(x = (Math.imul(x, 1103515245) + 12345) >>> 0) % 100000}`);
  })();
  const kept = content.withScenarios([earlierScenario(false)]);
  const lines = content.habit('why-now').when_to_use.map((l) => l.trim()).filter((l) => l !== '');

  test('a look-alike that keeps its cast is told no anchor line, for every id (and the same plan with no cast always is)', () => {
    const plan = backPlan();
    expect(castOf(plan, kept)).not.toBeNull();
    expect(castOf(plan, noCast(kept))).toBeNull();
    expect(new Set(ids).size).toBeGreaterThanOrEqual(200);
    for (const id of ids) {
      const { system, user } = situationPrompt(plan, kept, id);
      expect(`${system}\n${user}`, id).not.toContain(SENTENCE);
      for (const l of lines) expect(`${system}\n${user}`, `${id}: ${l}`).not.toContain(l);
      expect(anchorLine(plan, kept, id), id).toBeNull();
      expect(anchorChoice(plan, kept, id), id).toBeNull();
      // With no cast, always the sentence, with this id's line.
      const bare = noCast(kept);
      const without = situationPrompt(plan, bare, id);
      const line = anchorLine(plan, bare, id);
      expect(line, id).not.toBeNull();
      expect(`${without.system}\n${without.user}`, id).toContain(`${SENTENCE}: "${line}"`);
    }
  });

  test('the colleague\'s line ends where the sentence was, with no empty line and no dangling punctuation', () => {
    for (const plan of [backPlan(), backPlan({ targets: [{ ...backPlan().targets[0], depth: orchard }, ...backPlan().targets.slice(1)], flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' }, context: LESS_CONTEXT })]) {
      const { user } = situationPrompt(plan, kept, 'g-9');
      const row = user.split('\n').find((l) => l.startsWith(SITUATION_KEYS.colleague))!;
      expect(row.endsWith(`${SITUATION_KEYS.roleFits}.`)).toBe(true);
      expect(user).not.toMatch(/\n\n\n|: ""|"\s*"|\s\.\s/);
    }
  });

  test('a look-alike with no cast, a plan with no flip, and any other scenario are told their line as before', () => {
    const id = 'g-9';
    const bare = noCast(kept);
    const line = anchorLine(backPlan(), bare, id)!;
    expect(situationPrompt(backPlan(), bare, id).user).toContain(`${SENTENCE}: "${line}"`);
    const { flip: _f, ...unflipped } = backPlan();
    expect(anchorLine({ ...unflipped, contrastWith: null, kind: 'routine' }, kept, id)).not.toBeNull();
    expect(anchorLine(backPlan({ contrastWith: 'not-held' }), kept, id)).not.toBeNull();
    // A plan with a cast and no flip is not written as a look-alike: its line stays.
    expect(anchorLine(unflipped, kept, id)).not.toBeNull();
  });

  test('every other use of the line sees none for a look-alike that keeps its cast', () => {
    // The runner records the line the writer was given: none here.
    expect(anchorChoice(backPlan(), kept, 'g-9')).toBeNull();
    expect(anchorChoice(backPlan(), noCast(kept), 'g-9')).not.toBeNull();
  });
});

describe("the first point of a look-alike turned to \"in full\" after a \"do less\" point", () => {
  const said = CONTEXT_SAYS.leverage.even;

  test('is told the earlier call in the earlier statement\'s own words and that the habit is now done in full', () => {
    const c = heldLess('raise it only if asked later', 'concede');
    const { user } = firstPoint(backPlan(), c);
    expect(count(user, NEW_NOTICES('raise it only if asked later', 'conceded', said))).toBe(1);
    expect(slot({ user })).toContain(`\n${NEW_NOTICES('raise it only if asked later', 'conceded', said)}`);
    expect(user).not.toContain(OLD_NOTICES(said));
  });

  test('says each kind\'s verb, the call from the field of its kind, with no stop doubled', () => {
    const verbs: Record<PointKind, string> = { lightly: 'done lightly', concede: 'conceded', go_ahead: 'skipped', defer: 'left for later', hold: 'left closed', escalate: "passed to the risk's owner" };
    for (const kind of Object.keys(verbs) as PointKind[]) {
      const c = heldLess('settle for a short note.', kind);
      const { user } = firstPoint(backPlan(), c);
      expect(user, kind).toContain(NEW_NOTICES('settle for a short note', verbs[kind], said));
      expect(user, kind).not.toContain('..');
    }
  });

  test('every kind has a verb', () => {
    for (const kind of ['lightly', ...Object.keys(MOVES)] as PointKind[]) expect(typeof EARLIER_VERB[kind], kind).toBe('string');
    expect(Object.keys(EARLIER_VERB).sort()).toEqual(['concede', 'defer', 'escalate', 'go_ahead', 'hold', 'lightly']);
  });

  test('the question is the device\'s fixed one and says neither call', () => {
    const call = 'raise it only if asked later';
    const q = firstPoint(backPlan(), heldLess(call, 'concede'));
    expect(slot(q)).toContain(`${POINT_KEYS.written}: "${CONTRAST_QUESTION}"`);
    expect(CONTRAST_QUESTION).not.toContain(call);
    expect(CONTRAST_QUESTION.toLowerCase()).not.toContain('in full');
    expect(CONTRAST_QUESTION.toLowerCase()).not.toContain('earlier the call');
    expect(count(q.user, CONTRAST_QUESTION)).toBe(1);
  });

  test('the lines for a call cut at the longest still fit the point slot, with the longest verb and the longest sentence', () => {
    // Every lens line, every kind's verb (each given a call as long as the limit allows, which only "lightly" can hold), every turned fact.
    const longCall = `${'a'.repeat(EARLIER_CALL_MAX)} tail`;
    let worst = 0;
    for (const kind of Object.keys(EARLIER_VERB) as PointKind[]) {
      const c = heldLess(longCall, kind);
      for (const lens of Object.keys(LENS_LINE) as (keyof typeof LENS_LINE)[]) {
        for (const dim of Object.keys(CONTEXT_SAYS) as (keyof typeof CONTEXT_SAYS)[]) {
          for (const [to, sentence] of Object.entries(CONTEXT_SAYS[dim] as Record<string, string>)) {
            const plan = backPlan({ flip: { dimension: dim, from: 'x', to } as never, context: { ...LESS_CONTEXT, [dim]: to } as Context, lenses: [lens, lens, lens] });
            const q = firstPoint(plan, c);
            expect(q.user, `${dim} ${to}`).toContain(sentence);
            worst = Math.max(worst, slot(q).length);
          }
        }
      }
    }
    // Measured at the longest lens line, the longest verb, the longest sentence and a call at the limit: see the report for the number.
    expect(worst).toBeLessThanOrEqual(roomOf('point'));
    expect(worst).toBe(WORST_POINT_SLOT);
  });

  test('a call longer than the limit is cut at a word and ends with one full stop, no ellipsis', () => {
    const call = Array.from({ length: 40 }, (_, i) => `wording${i}`).join(' ');
    expect(call.length).toBeGreaterThan(220);
    const { user } = firstPoint(backPlan(), heldLess(call, 'concede'));
    const told = /Earlier the call was: (.*)\. Here the habit is done in full\./.exec(user)![1];
    expect(told.length).toBeLessThanOrEqual(EARLIER_CALL_MAX);
    expect(call.startsWith(told)).toBe(true);
    expect(call[told.length]).toBe(' ');
    expect(told).not.toMatch(/[…]|\.$/);
    expect(user).toContain(`Earlier the call was: ${told}. Here the habit is done in full.`);
    expect(user).not.toContain('….');
    expect(user).not.toContain('..');
  });

  test('a call at or under the limit is given whole, and one that ends in a full stop gives one', () => {
    const exact = `${'a'.repeat(EARLIER_CALL_MAX - 1)}x`;
    expect(exact.length).toBe(EARLIER_CALL_MAX);
    expect(firstPoint(backPlan(), heldLess(exact, 'concede')).user).toContain(`Earlier the call was: ${exact}. Here the habit`);
    expect(firstPoint(backPlan(), heldLess('settle for a short note.', 'concede')).user).toContain('Earlier the call was: settle for a short note. Here the habit');
    expect(firstPoint(backPlan(), heldLess('settle for a short note', 'concede')).user).toContain('Earlier the call was: settle for a short note. Here the habit');
  });

  test('where the earlier point was not a "do less" point, the lines are what they were', () => {
    const c = content.withScenarios([earlierScenario(false)]);
    const q = firstPoint(backPlan(), c);
    expect(q.user).toContain(OLD_NOTICES(said));
    expect(q.user).not.toContain('Earlier the call was');
    expect(q.user).not.toContain('done in full');
  });

  test('a scenario stored before depth was recorded on a point is told the earlier wording', () => {
    const stored = clone(withStoredCall(earlierScenario(true), 'concede', 'a call'));
    for (const p of stored.points) delete (p as { depth?: unknown }).depth;
    const q = firstPoint(backPlan(), content.withScenarios([stored]));
    expect(q.user).toContain(OLD_NOTICES(said));
    expect(q.user).not.toContain('Earlier the call was');
  });

  test('no flip, a look-alike whose own anchor point does less, and a plan with no earlier scenario held, are told what they were', () => {
    const c = heldLess();
    const { flip: _f, ...unflipped } = backPlan();
    expect(firstPoint(unflipped, c).user).not.toContain('This question asks what is different');
    const less = backPlan({ targets: [{ ...backPlan().targets[0], depth: orchard }, ...backPlan().targets.slice(1)], flip: { dimension: 'leverage', from: 'even', to: 'ours_weak' }, context: LESS_CONTEXT });
    const q = firstPoint(less, c);
    expect(q.user).toContain(contrastSecond(CONTEXT_SAYS.leverage.ours_weak));
    expect(q.user).not.toContain('Earlier the call was');
    const unheld = firstPoint(backPlan({ contrastWith: 'not-held' }), c);
    expect(unheld.user).toContain(OLD_NOTICES(said));
    expect(contrastNotices(said)).toBe(OLD_NOTICES(said));
  });

  test('other points of the look-alike carry none of it', () => {
    const c = heldLess();
    for (const index of [1, 2]) {
      const q = pointPrompt({ plan: backPlan(), content: c, situation: situation(), index, earlier: [CONTRAST_QUESTION, points[0].question].slice(0, index) });
      expect(q.user).not.toContain('Earlier the call was');
    }
  });
});
