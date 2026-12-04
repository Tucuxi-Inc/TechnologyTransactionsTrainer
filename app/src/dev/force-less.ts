/**
 * DEVELOPMENT ONLY. Home's pick, redrawn until the plan holds a point where less is the call (a "do less" point), or one that
 * rests on a statement the page's address names: `?less=force`, or `?less=force&statement=<id>` (the id as the orchestration file
 * gives it). Nothing else of the address is read, `less` with any other value asks nothing, and a `statement` without `less=force`
 * asks nothing. Nothing is written to the address, and no learner-visible text mentions any of it.
 *
 * Reached only through a dynamic `import()` behind `import.meta.env.DEV` (Home.tsx), so a production bundle holds none of this
 * code: `scripts/check-bundle.mjs` looks for FORCE_LESS_MARKER in every built file and fails the build that holds it.
 *
 * The picker is not bent. `pickNext` is called as Home calls it, with the same content, level, habits and finished list and a
 * seeded generator in place of Math.random: seed 1, 2, 3, ... in that order, so the same cards, level and history always give the
 * same plan, which can be worked out beforehand with no model (the seed taken is in the development record). No call to any model
 * is made and no request of any kind: this file reaches no provider.
 *
 * The histories tried, in order, FORCE_TRIES draws on each at most:
 *  1. the stored one, as the page holds it;
 *  2. only when a statement is named and some card holds it, a PRACTICE history for that statement's habit (below): the habit
 *     practised in full twice and one other habit practised once, which is the anchor, so that the picker carries the statement on
 *     a companion under the other habit's "when to use" line, as it carries a drawn point; the other habit is chosen by a stated
 *     rule (`companionAnchors`), and a plan whose "do less" point is on its anchor is never taken from it.
 * The practice history is passed to `pickNext` and written nowhere: this module is given no store and returns nothing for one to
 * keep. When no draw gives the plan asked for, the pick is the ordinary one (`rng`, Home's Math.random), and the record says so,
 * with why the practice history could not carry the statement (`notCarried`).
 *
 * What was done is kept in the development record of the plan (`noteForcedPick`, store/attempt-record.ts).
 */
import type { Selection } from '@/content/catalog';
import { ORCHESTRATION, PICKER } from '@/config/thresholds';
import { depthEntriesOf, kindOf, usable } from '@/content/depth';
import { POINT_CAPS } from '@/content/schema';
import type { Level } from '@/content/schema';
import { castOf } from '@/engine/look-alike';
import { pickNext } from '@/engine/picker';
import type { GeneratePlan, Plan } from '@/engine/picker';
import type { Evidence, HabitRecord } from '@/engine/progress';
import { noteForcedPick } from '@/store/attempt-record';
import type { ForcedPick } from '@/store/attempt-record';

/** A string of this module alone, which the bundle check looks for in every built file (scripts/check-bundle.mjs). */
export const FORCE_LESS_MARKER = 'ttt-force-less-dev-6e1b';

/** The most draws made on one history: seeds 1 to FORCE_TRIES. Over both histories, twice this at most (and the one ordinary pick). */
export const FORCE_TRIES = 100;

/**
 * A small seeded generator (0 <= n < 1; the same sequence for the same seed): the one the picker's tests use
 * (`seeded` in engine/fixtures/stub-cards.ts, a file for tests only, so it is written again here; a test holds the two equal).
 */
export function seededDraws(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What the address asks: null when nothing is asked; else the statement named, or null for any "do less" point. */
export function askedLess(search: string): { statement: string | null } | null {
  const params = new URLSearchParams(search);
  if (params.get('less') !== 'force') return null;
  const statement = params.get('statement');
  return { statement: statement === null || statement === '' ? null : statement };
}

/** The habit whose statements (the depth index, built from the orchestration file) hold this id; null when no card does. */
function habitOf(content: Selection, statement: string): string | null {
  for (const [habit, entries] of Object.entries(content.depth())) if (entries.some((e) => e.id === statement)) return habit;
  return null;
}

/**
 * The shape of a plan's "do less" point, as the app gives one (null: the plan has none):
 *  - 'companion': its habit is not the plan's anchor (a drawn point, nearly always);
 *  - 'look_alike': its habit is the anchor, and the plan is a look-alike that keeps its earlier scenario's cast (`castOf`), which the
 *    writer is given in place of any anchor line (`anchorChoice` gives none);
 *  - 'anchor': its habit is the anchor and the situation is built on one of that habit's own "when to use" lines. A forced path never
 *    runs this shape.
 */
export type PlanShape = 'companion' | 'look_alike' | 'anchor';
export function planShape(plan: GeneratePlan, content: Pick<Selection, 'scenario'>): PlanShape | null {
  const less = plan.targets.find((t) => t.depth !== undefined);
  if (less === undefined) return null;
  if (less.habit !== plan.anchor) return 'companion';
  return castOf(plan, content) !== null ? 'look_alike' : 'anchor';
}

/**
 * The habits that may be the OTHER habit of a practice history (`companionHistory`) for a "do less" point on `statement`, a statement
 * of `habit`, at `level`, in the order they are tried; or why none may. Shared by the runner's forced plans (forcedPlan,
 * scripts/ttt-suite/src/controller.ts), so the page and the runner make the one history. No draw of the picker's and no model.
 *
 * On a practice history the other habit is the anchor (practised once: the picker's class 'again', taken first and alone), and
 * `habit` is repeated, so it can only be a companion. Whether the picker can carry the statement on it there is decided by the
 * picker's own rules (engine/picker.ts, `generate`), each read here as it is there:
 *  - the statement is one a point may be made of (`usable`, content/depth.ts);
 *  - the chain: with the other habit as anchor and the level's closing habits taken as the picker takes them (POINT_CAPS,
 *    `order().closesWith` from 4 points, `otherSide` from 6, each kept only where the chain's rules allow), `habit` is not already in
 *    it, the rules allow it (no second universal habit; at guided no more than PICKER.guidedTier3 tier 3 habits) and room is left;
 *  - the draw: `chooseLess` (engine/less.ts) takes a kind, then among that kind's statements his before a model's. The statements in
 *    the draw are those of the habits practised in full: `habit`'s and the other habit's. So for a model's statement the other
 *    habit holds no usable statement of his of the same kind (nor may `habit`), or the draw never reaches it.
 * The order is the picker's own for anchor candidates of one class with the same history (`anchorClasses`, engine/picker.ts): those
 * the lead's order names first, in that order; then the expert layer before the universal; then tier ascending; what is still tied
 * is ordered by a seeded shuffle (`seededDraws(seed)`) of the content's teachable order.
 */
export function companionAnchors(content: Selection, level: Level, habit: string, statement: string, seed: number): { anchors: string[] } | { refused: string } {
  const teachable = content.teachable();
  const card = teachable.find((c) => c.id === habit);
  const depth = content.depth();
  const own = usable(depthEntriesOf(depth, habit));
  const asked = own.find((e) => e.id === statement);
  if (card === undefined || asked === undefined) return { refused: `${habit}/${statement} is never made a "do less" point: it is not a statement a point may be made of on a teachable habit` };
  const kind = kindOf(asked)!;
  if (asked.call === 'model' && own.some((e) => kindOf(e) === kind && e.call !== 'model')) {
    return { refused: `${habit}/${statement} is never drawn on this history: ${habit} holds a statement of his of the same kind, which the picker's draw takes before a model's` };
  }
  const size = POINT_CAPS[level];
  const { closesWith, otherSide } = content.order();
  const closes = size >= 4 ? closesWith : null;
  const other = size >= 6 && otherSide !== closes ? otherSide : null;
  type Card = (typeof teachable)[number];
  const fits = (chain: Card[], c: Card) => !chain.some((x) => x.id === c.id)
    && !(c.layer === 'universal' && chain.some((x) => x.layer === 'universal'))
    && !(level === 'guided' && c.tier === 3 && chain.filter((x) => x.tier === 3).length >= PICKER.guidedTier3);
  const why = { closing: 0, chain: 0, draw: 0 };
  const ranked: Card[] = [];
  for (const c of teachable) {
    if (c.id === habit) continue;
    const chain: Card[] = [c];
    for (const id of [closes, other]) {
      if (id === null || id === c.id) continue;
      const k = teachable.find((x) => x.id === id);
      if (k && fits(chain, k)) chain.push(k);
    }
    if (chain.some((x) => x.id === habit)) { why.closing++; continue; }
    if (!fits(chain, card) || size - (chain.length - 1) - 1 <= 0) { why.chain++; continue; }
    // The other habit's statements are in the draw only when it is practised in full as often as the picker needs (fullPracticed).
    const theirs = ORCHESTRATION.fullFirst <= 1 ? usable(depthEntriesOf(depth, c.id)) : [];
    if (asked.call === 'model' && theirs.some((e) => kindOf(e) === kind && e.call !== 'model')) { why.draw++; continue; }
    ranked.push(c);
  }
  if (ranked.length === 0) {
    if (why.closing > 0 && why.chain === 0 && why.draw === 0) return { refused: `${habit} closes every plan at the ${level} level (the closing habits are taken in full before any companion), so no history carries a "do less" point on it as a companion` };
    return { refused: `no other habit lets the picker carry ${habit}/${statement} as a companion at the ${level} level: ${why.closing} put ${habit} among the closing habits, ${why.chain} leave no room or break the chain's rules, ${why.draw} hold a statement of his of the same kind, which the draw takes first` };
  }
  // A seeded shuffle of the teachable order, so what the picker's keys leave tied is taken in a stated, repeatable order naming no card.
  const rng = seededDraws(seed);
  const order = ranked.map((r) => r.id);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const place = new Map(order.map((id, i) => [id, i]));
  const { habits: lead, ranked: named } = content.order();
  const rank = new Map(lead.slice(0, named).map((id, i) => [id, i]));
  const byLead = (c: Card) => rank.get(c.id) ?? Infinity;
  ranked.sort((a, b) => (byLead(a) === byLead(b) ? 0 : byLead(a) < byLead(b) ? -1 : 1)
    || (a.layer === 'expert' ? 0 : 1) - (b.layer === 'expert' ? 0 : 1) || a.tier - b.tier
    || place.get(a.id)! - place.get(b.id)!);
  return { anchors: ranked.map((r) => r.id) };
}

/**
 * The practice history with `anchor` as the other habit (`prefix` names its made scenarios and sessions): what a learner who has done
 * these sessions would hold, by the picker's own rules (engine/progress.ts, engine/less.ts):
 *  - `habit` practised in full, unaided, twice, each time on a scenario of its own: its state is 'repeated' (two practised scenarios),
 *    `fullPracticed` is true, so it may be a "do less" point, and it is in the anchor's class 'fill', never taken while a habit
 *    practised once is there;
 *  - `anchor` practised in full, unaided, once, later: 'practised', the class 'again', so it is the anchor;
 *  - no evidence carries a `depth`: `metLess` is false and no statement counts as met, so with `scenarios` (the made scenarios, oldest
 *    first) among the finished ones a "do less" point is due (`lessDue`, from ORCHESTRATION.firstContrastFrom - 1 sessions);
 *  - every made scenario's id is one no content holds (`content.scenario` refuses it), so no earlier scenario is kept and no look-alike
 *    is made of it (`earlierOf`, `turnOf`).
 * (`criterionFor` reads the number of evidence: the anchor's second criterion, the habit's third.)
 */
export function companionHistory(content: Pick<Selection, 'scenario'>, habit: string, anchor: string, prefix: string): { habits: HabitRecord[]; scenarios: string[] } {
  const one = (h: string, n: number, at: number): Evidence => ({ sessionId: `${prefix}-${h}-${n}`, scenarioId: `${prefix}-${h}-${n}`, at, outcome: 'unaided', help: [], quote: '' });
  const full = Math.max(2, ORCHESTRATION.fullFirst);
  const habits: HabitRecord[] = [
    { habit, state: 'repeated', evidence: Array.from({ length: full }, (_, n) => one(habit, n + 1, n + 1)) },
    { habit: anchor, state: 'practised', evidence: [one(anchor, 1, full + 1)] },
  ];
  const scenarios = habits.flatMap((r) => r.evidence.map((e) => e.scenarioId));
  for (const id of scenarios) {
    let held = true;
    try {
      content.scenario(id);
    } catch {
      held = false;
    }
    if (held) throw new Error(`a made scenario's id, ${id}, is one the content holds`);
  }
  return { habits, scenarios };
}

/**
 * The practice history for a statement of one habit, with `anchor` as the other habit: `companionHistory`, and as finished every
 * reviewed scenario of the level (with `PICKER.seedsFirst` the picker offers the first unfinished seed before it plans anything),
 * then the made scenarios, padded to ORCHESTRATION.firstContrastFrom - 1 sessions. Written nowhere.
 */
function practiceHistory(content: Selection, level: Level, habit: string, anchor: string): { habits: HabitRecord[]; finished: string[] } {
  const { habits, scenarios } = companionHistory(content, habit, anchor, 'practice');
  const finished = [...content.seeds(level).map((s) => s.id), ...scenarios];
  for (let n = 0; finished.length < ORCHESTRATION.firstContrastFrom - 1; n++) finished.push(`practice-finished-${n}`);
  return { habits, finished };
}

/**
 * The pick for Home's door when the address asks for a "do less" point; null when it asks nothing (Home then picks as it always
 * does). `plan` is null only where the ordinary pick is (nothing to teach). The plan carries, in the development record, what was done.
 */
export function forcedPick(a: { search: string; content: Selection; level: Level; habits: HabitRecord[]; finished: string[]; rng: () => number; skipAgain?: boolean }): { plan: Plan | null; forced: ForcedPick } | null {
  // Home's skipAgain (finding (h)) goes to every pick on the learner's own history, so the pick is still what Home would make (review 2,
  // M-4). A practice history is made here, not the learner's: no card shows over it.
  const skip = a.skipAgain ? { skipAgain: true } : {};
  const asked = askedLess(a.search);
  if (asked === null) return null;
  const habit = asked.statement === null ? null : habitOf(a.content, asked.statement);
  const known = asked.statement === null || habit !== null;

  let tries = 0;
  // Plans whose "do less" point was the one asked for but in the shape no forced path runs (planShape 'anchor'), on the stored history.
  let passedOver: ForcedPick['passedOver'] = null;
  /**
   * Seeds 1, 2, 3, ... on one history (`historyAt(seed)`): the first whose plan holds a "do less" point (resting on the named
   * statement, if one is) in a shape the app gives one: on a companion, or on the anchor of a look-alike that keeps its cast
   * (planShape). A plan with the point on its anchor and the anchor's own line is passed over (`stored`: counted in the record).
   */
  const draw = (historyAt: (seed: number) => { habits: HabitRecord[]; finished: string[] }, stored: boolean): { plan: Plan; seed: number } | null => {
    for (let seed = 1; seed <= FORCE_TRIES; seed++) {
      tries++;
      const history = historyAt(seed);
      const plan = pickNext({ content: a.content, level: a.level, habits: history.habits, finished: history.finished, rng: seededDraws(seed), ...(stored ? skip : {}) });
      // A reviewed scenario is given whatever is drawn (and nothing at all when nothing is teachable): no seed changes that.
      if (plan === null || plan.source !== 'generate') return null;
      const less = plan.targets.find((t) => t.depth !== undefined);
      if (less === undefined || (asked.statement !== null && less.depth!.statement !== asked.statement)) continue;
      if (planShape(plan, a.content) === 'anchor') {
        if (stored) passedOver = { shape: 'anchor', first: passedOver?.first ?? seed, count: (passedOver?.count ?? 0) + 1 };
        continue;
      }
      return { plan, seed };
    }
    return null;
  };

  let given: { plan: Plan; seed: number; history: 'stored' | 'practice'; anchor: string | null } | null = null;
  let notCarried: string | null = null;
  if (known) {
    const stored = draw(() => ({ habits: a.habits, finished: a.finished }), true);
    if (stored) given = { ...stored, history: 'stored', anchor: null };
    else if (habit !== null) {
      // The practice history: the named habit repeated, and another habit, practised once, the anchor; the other habits are tried in
      // turn, one per draw, in companionAnchors' order (its shuffle seeded by the first seed). None that can carry it: no draw is made.
      const others = companionAnchors(a.content, a.level, habit, asked.statement!, 1);
      if ('refused' in others) notCarried = others.refused;
      else {
        const anchors = others.anchors;
        const anchorAt = (seed: number) => anchors[(seed - 1) % anchors.length];
        const practice = draw((seed) => practiceHistory(a.content, a.level, habit, anchorAt(seed)), false);
        if (practice) given = { ...practice, history: 'practice', anchor: anchorAt(practice.seed) };
        else notCarried = `the picker did not carry ${habit}/${asked.statement} as a companion in ${FORCE_TRIES} draws, with the first ${Math.min(FORCE_TRIES, anchors.length)} of ${anchors.length} other habits in turn`;
      }
    }
  }
  // With no plan asked for, the pick is what Home would have made.
  const plan = given?.plan ?? pickNext({ content: a.content, level: a.level, habits: a.habits, finished: a.finished, rng: a.rng, ...skip });
  const forced: ForcedPick = {
    statement: asked.statement, known, history: given?.history ?? null, seed: given?.seed ?? null, tries, gave: given !== null,
    anchor: given?.anchor ?? null, notCarried, passedOver,
    // The plan given, whichever it is (the ordinary pick included): the shape of its "do less" point and its kind of case.
    shape: plan?.source === 'generate' ? planShape(plan, a.content) : null,
    caseKind: plan?.source === 'generate' ? plan.kind : null,
  };
  if (plan) noteForcedPick(plan, forced);
  // Said in the console, under the marker: the person at the page sees what was done. The marker is used here, in code that runs, so
  // a bundler cannot drop it (an unused export is dropped) while keeping the rest of the module: the bundle check finds the marker
  // in whatever build holds any of this.
  console.info(`${FORCE_LESS_MARKER} the address asked for a "do less" point: ${JSON.stringify(forced)}`);
  return { plan, forced };
}
