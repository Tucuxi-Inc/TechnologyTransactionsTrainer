import type { Selection } from '@/content/catalog';
import type { IndexEntry } from '@/content/load';
import type { Context, Flip, Tag } from '@/content/context-poles';
import { decoyFits, depthEntriesOf, fullBasis, kindOf, usable } from '@/content/depth';
import type { CallFrom, DepthEntry, DetailFrom, PointKind } from '@/content/depth';
import { POINT_CAPS } from '@/content/schema';
import type { Level, Scenario } from '@/content/schema';
import { ORCHESTRATION, PICKER } from '@/config/thresholds';
import { contextFor, contradictsFull } from '@/engine/context';
import { chooseLess, flipOf, fullPracticed, lessDue, metLess, metStatements } from '@/engine/less';
import { recordsCast } from '@/engine/look-alike';
import type { HabitRecord } from '@/engine/progress';
import { practised } from '@/engine/progress';
import { DEAL_TYPES, INDUSTRIES, KINDS, LENSES } from '@/engine/variety';
import type { Lens } from '@/engine/variety';

/**
 * The picker: what to teach next, from a set of cards of any size. No model call, nothing held
 * between calls. It reads cards only through a Selection (teachable(), index(), order() and topics()),
 * which a catalog gives from each card's compact entry, so it needs no card's body, names no card and
 * assumes no count. Every draw goes through the caller's `rng`, so the same input and
 * the same rng give the same plan.
 *
 * The rng calls a plan makes, in order: one to seed the tie shuffle of the anchor's candidates (always,
 * whatever the class, whatever the number of cards); one for the anchor's weighted draw (none for an
 * anchor practiced once); one for the topic when there is one; then, only when the content's depth index
 * is not empty, three, each made whether or not it comes out true: whether a "do less" point is due
 * (lessDue), the statement it is made of and its kind (chooseLess: the one value chooses both, the kind by
 * its whole part over the kinds in the draw and the statement by what is left), and whether a point pressed
 * in full asks the neutral question (askOnFullRate); one per companion drawn (none for a companion taken
 * because a "do less" point is due on it); one for the kind of scenario (none for an anchor practiced once);
 * one each for the industry and the deal type; then the lens shuffle; then, only with a depth index, one for
 * the context (contextFor), and one more only when the chosen statement cannot hold in any context, which
 * drops it; then, last of all, one for the "do less" point's place (lessPlaced, Task 63), made only when the plan, its context drawn, still
 * has a "do less" point (also where that point is a flipped look-alike's first point, which keeps its place: the value is then set aside;
 * a flipped look-alike's "do less" companion is drawn over places 2..n, confirmed by the controller in the Task 63 review).
 * Being last, it moves no other draw. With an empty depth index a plan makes none of these calls and has no context: the plan made before.
 * A "do less" point's statement is chosen before its habit, and its habit may take the anchor's place: only a
 * habit the anchor's draw could have given (of the same class, so the kind of scenario's call is made or not
 * as it was), so the anchor's draw is made as above; when the statement's habit carries the point, that draw's value
 * does not choose the anchor, but the drawn anchor still shapes which statements are in the draw (the candidate pool is
 * built from its frame: the chain rules its habit and the closing habits set, and whether a flip leaves it in full), and
 * the topic's value, kept, draws the new anchor's topic in its place (pickTopic, no further call). No call is added or moved.
 * A look-alike that turns one fact of the earlier situation (`flip`) adds no call (after a point in full it is
 * taken only when the due draw above held; after a point done less, whatever it gave): the three draws are
 * made as above; when the flip gives the anchor its statement (flipOf, chosen by what the learner has met, no
 * draw; the statement draw's value is set aside), no companion is taken for a "do less" point, so each companion
 * is drawn (after a point done less, one may be taken, as above, never the anchor, and the anchor stays: a flip
 * is only ever on a practised-once anchor, the one habit its draw could give);
 * each companion's one draw is made among the candidates the fixed context does not contradict (none
 * left: among all of them), so narrowing adds no call; and its context is still one call (contextFor,
 * every fact fixed), and one more only when a companion's "do less" statement cannot hold in it, which
 * drops that statement. A flip is taken only when the earlier scenario records its industry, deal type, company and other side (and is not the learner's own); the
 * flipped plan's industry, deal type and topics are then the earlier scenario's, and the topic, industry and deal type
 * calls above are still made, in the same place, their results set aside: the list above stays true of it, and no
 * later draw moves.
 */

export interface Target {
  habit: string; criterion: string; reason: string;
  /** The depth statement the picker chose for a point where less is the call, by the app's id for it. */
  depth?: { level: PointKind; statement: string; tags: readonly Tag[]; call: CallFrom; detail: DetailFrom; placed: boolean; placedConfirmed?: true; reworded?: true; detailReworded?: true;
    /** The file marks that this accepting statement still keeps something to do (`keepsSomething`). */
    keepsAnAsk?: true };
  /** The point asks the neutral question, and is pressed in full. `basis`: the statement in full that holds here, when one does. */
  ask?: { basis?: { statement: string; call: CallFrom; placed: boolean; placedConfirmed?: true; reworded?: true } };
}
export type Plan =
  | { source: 'seed'; scenarioId: string; targets: Target[] }
  | { source: 'generate'; level: Level; kind: Scenario['kind']; targets: Target[]; industry: string; dealType: string;
      topics: string[]; contrastWith: string | null; lenses: Lens[];
      /**
       * The habit the plan was built around: always one of `targets[].habit`. A plan rebuilt with fewer
       * targets (a point that could not be written) keeps it; the anchor's own point is never the one dropped:
       * a scenario whose anchor's point could not be written is not kept (engine/generate.ts).
       */
      anchor: string;
      /** The facts of the situation the scenario is written in, drawn by the picker when the content has a depth index (absent when it has none); with `flip`, the one fact that differs. */
      context?: Context;
      flip?: Flip;
      /**
       * Set by the writer, never by the picker: the plan's situation could not be written with a fact telling what decides it, and
       * was written with the circumstance in the brief instead (engine/generate.ts). Every rule that depends on how the situation shows
       * it follows this, not the level's setting.
       */
      decidingIn?: 'brief';
      /** Where the "do less" point is shown and the draw that set it (`lessPlaced`); set by the picker on a plan with a "do less" point only. */
      lessPlace?: LessPlace };
/**
 * The "do less" point's place in the plan's order (`at`, from 0), the rng value that set it (`draw`) and how many places it was drawn
 * among (`among`: every place; on a flipped look-alike, every place after the first; 0 where the point is that look-alike's first point,
 * which keeps its place, the value set aside).
 */
export interface LessPlace { at: number; draw: number; among: number }
export type GeneratePlan = Extract<Plan, { source: 'generate' }>;
/** A teachable habit as selection sees it, and a topic. */
type Habit = ReturnType<Selection['teachable']>[number];
type Topic = ReturnType<Selection['topics']>[number];

export interface PickInput {
  content: Selection; level: Level; habits: HabitRecord[];
  finished: string[];            // scenario ids of finished sessions, oldest first
  rng: () => number;             // 0 <= n < 1; Math.random in the app, fixed in tests
  /**
   * The look-alike card is showing (hands-on finding (h); the design session's ruling): the door passes over the habits practiced
   * once (the `again` class), since the card is the explicit way to a look-alike. With nothing in any other class, they are still
   * served, so the door always gives something when it can. pickNext only; absent: as before.
   */
  skipAgain?: boolean;
}

export const REASON = {
  seed: 'Part of this reviewed scenario.',
  again: 'Practiced once; this is a second, different case.',
  fresh: 'Not met yet.',
  met: 'Met before, not yet practiced.',
  fill: 'Practiced before; here to fill the chain.',
  linked: 'Works with the first habit of this session.',
  topic: "Bears on this scenario's deal topic.",
  fits: 'Applies in this kind of situation.',
  wide: 'Widens the range of habits you have met.',
  closes: 'Closes the chain with a confidence check.',
  otherSide: 'Takes the other side, as a chain this long does.',
} as const;

/** Levels from least to most support. */
const SUPPORT: Level[] = ['independent', 'supported', 'guided'];

/**
 * May borrow another level's seeds: for Home's offer only. pickNext must never use it.
 *
 * The seeds this learner is offered: their own level's, or, when that level has none, the
 * nearest level's that has some, looking toward more support first.
 */
export function offeredSeeds(content: Pick<Selection, 'seeds'>, level: Level): { seeds: Scenario[]; fallback: boolean } {
  const own = content.seeds(level);
  if (own.length > 0) return { seeds: own, fallback: false };
  const at = SUPPORT.indexOf(level);
  for (let d = 1; d < SUPPORT.length; d++) {
    for (const i of [at + d, at - d]) {
      const l = SUPPORT[i];
      if (!l) continue;
      const seeds = content.seeds(l);
      if (seeds.length > 0) return { seeds, fallback: true };
    }
  }
  return { seeds: [], fallback: false };
}

/** The criterion id a new point on this card targets: the next one round, by how much evidence the habit has. */
export function criterionFor(card: Pick<Habit, 'id' | 'criteria'>, records: HabitRecord[]): string {
  const n = records.find((r) => r.habit === card.id)?.evidence.length ?? 0;
  return card.criteria[n % card.criteria.length].id;
}

/**
 * A weighted draw among the first `PICKER.drawFrom` of `ranked` (best first): weights k, k-1, …, 1
 * over the k candidates, so the first is weighted most. One rng() call. Undefined for an empty list.
 */
function draw<T>(ranked: T[], rng: () => number): T | undefined {
  const k = Math.min(ranked.length, PICKER.drawFrom);
  if (k === 0) return undefined;
  let r = rng() * ((k * (k + 1)) / 2);
  for (let i = 0; i < k; i++) {
    r -= k - i;
    if (r < 0) return ranked[i];
  }
  return ranked[k - 1];
}

const uniform = <T,>(list: readonly T[], rng: () => number): T => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

/** The sessions whose evidence makes a habit "recent": the learner's last PICKER.recentSessions, by evidence time. */
function recentHabits(records: HabitRecord[]): Set<string> {
  const latest = new Map<string, number>();
  for (const r of records) for (const e of r.evidence) latest.set(e.sessionId, Math.max(latest.get(e.sessionId) ?? -Infinity, e.at));
  const sessions = new Set([...latest].sort((a, b) => b[1] - a[1]).slice(0, PICKER.recentSessions).map(([id]) => id));
  return new Set(records.filter((r) => r.evidence.some((e) => sessions.has(e.sessionId))).map((r) => r.habit));
}

/** Where a habit stands in the learner's history: no record, or its record's state. */
type History = 'none' | 'met' | 'practised' | 'repeated';
const historyOf = (r: HabitRecord | undefined): History => (r ? (r.state === 'taught_back' ? 'repeated' : r.state) : 'none');

/** The anchor's classes, in the order they are tried, and the histories each holds. */
const ANCHOR_CLASSES = { again: ['practised'], fresh: ['none'], met: ['met'], fill: ['repeated'] } as const satisfies Record<string, readonly History[]>;
type AnchorClass = keyof typeof ANCHOR_CLASSES;

/**
 * Whether the look-alike card, offering `habit`, is the way to the habits practiced once, so the door passes over them (`skipAgain`,
 * finding (h)): only when that habit is one of them. A repeated habit owed a look-alike after a "do less" session (owedLookAlike) is
 * not, and then the door serves them as before (review 2, M-3). No card: false.
 */
export function cardTakesAgain(habits: readonly HabitRecord[], habit: string | null): boolean {
  if (habit === null) return false;
  return (ANCHOR_CLASSES.again as readonly History[]).includes(historyOf(habits.find((r) => r.habit === habit)));
}
const CLASSES = Object.keys(ANCHOR_CLASSES) as AnchorClass[];

/** The companions' classes, in the order they are tried: not met yet, met, the rest. */
const COMPANION_CLASSES: readonly (readonly History[])[] = [['none'], ['met'], ['practised', 'repeated']];
const companionClass = (h: History) => COMPANION_CLASSES.findIndex((c) => c.includes(h));

/** A shuffle key for a card: the same (seed, id) always gives the same number, whatever else is in the set. */
function shuffleKey(seed: number, id: string): number {
  let h = (0x811c9dc5 ^ seed) >>> 0;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/**
 * The teachable cards in each class by the learner's history, each class ordered for the anchor: fewest
 * evidence, then oldest last evidence, then a card the lead's order names before one it does not (the
 * named ones in the lead's order), then the unnamed by layer (expert first), tier, and a shuffle that
 * `seed` (one rng() call of the caller's) decides. Never by id.
 */
function anchorClasses(content: Selection, records: HabitRecord[], seed: number): Record<AnchorClass, Habit[]> {
  const byHabit = new Map(records.map((r) => [r.habit, r]));
  const { habits: ordered, ranked } = content.order();
  const rank = new Map(ordered.map((id, i) => [id, i]));
  const key = new Map(content.teachable().map((c) => [c.id, shuffleKey(seed, c.id)]));
  const named = (c: Habit) => (rank.get(c.id) ?? Infinity) < ranked;
  const out: Record<AnchorClass, Habit[]> = { again: [], fresh: [], met: [], fill: [] };
  for (const card of content.teachable()) {
    const h = historyOf(byHabit.get(card.id));
    const cls = CLASSES.find((c) => (ANCHOR_CLASSES[c] as readonly History[]).includes(h))!;
    out[cls].push(card);
  }
  const count = (c: Habit) => byHabit.get(c.id)?.evidence.length ?? 0;
  const last = (c: Habit) => Math.max(-Infinity, ...(byHabit.get(c.id)?.evidence.map((e) => e.at) ?? []));
  for (const cls of CLASSES) {
    out[cls].sort((a, b) =>
      count(a) - count(b) || last(a) - last(b)
      || Number(!named(a)) - Number(!named(b))
      || (named(a) ? rank.get(a.id)! - rank.get(b.id)! : 0)
      || (a.layer === 'expert' ? 0 : 1) - (b.layer === 'expert' ? 0 : 1) || a.tier - b.tier
      || key.get(a.id)! - key.get(b.id)!);
  }
  return out;
}

/** A topic's words, for relevance: its name, what it is and what to ask. */
const topicStems = (content: Selection, t: Topic) => content.index().stems([t.name, t.what_it_is, ...t.what_to_ask].join(' '));

function pickTopic(content: Selection, anchor: IndexEntry, rng: () => number): Topic | undefined {
  const all = content.topics();
  if (all.length === 0) return undefined;
  const index = content.index();
  const scored = all.map((t, i) => ({ t, i, score: index.relevance(anchor, topicStems(content, t), PICKER.notWeight) }));
  const named = scored.filter((s) => anchor.topics.has(s.t.id));
  const pool = (named.length > 0 ? named : scored).sort((a, b) => b.score - a.score || a.i - b.i);
  return draw(pool.slice(0, 3), rng)?.t;
}

/** A target's depth from the index entry chosen for it: its kind, its id, its tags and whose word it is. */
function depthOf(e: DepthEntry): NonNullable<Target['depth']> {
  return {
    level: kindOf(e)!, statement: e.id, tags: [...e.tags], call: e.call, detail: e.detail, placed: e.placed,
    ...(e.placed && e.placedConfirmed ? { placedConfirmed: true as const } : {}),
    ...(e.reworded ? { reworded: true as const } : {}), ...(e.detailReworded ? { detailReworded: true as const } : {}),
    ...(e.keepsAnAsk ? { keepsAnAsk: true as const } : {}),
  };
}

/** The earlier scenario a habit practiced once is contrasted with: its latest practiced scenario the content holds. No draw. */
function earlierOf(content: Selection, habits: HabitRecord[], habit: string): string | null {
  const record = habits.find((r) => r.habit === habit);
  const ids = (record?.evidence ?? []).filter(practised).map((e) => e.scenarioId).reverse();
  return ids.find((id) => has(content, id)) ?? null;
}

type Turned = { flip: Flip; context: Context; entry: DepthEntry | null; industry: string; dealType: string; topics: string[] };

/**
 * The look-alike as the earlier situation (`contrastWith`) with one fact turned (flipOf), or null: its rule, whole, for generate
 * and for the habit pickLookAlike considers first. No draw.
 * After a point in full, the flip makes the anchor a "do less" point: only when the session is due one (`due`: lessIsDue, the same
 * single draw: the level's rate, the look-alike's force, the forced first contrast), and once the habit is practiced in full as
 * often as one needs (`full`). Not due: no flip, and the contrast pair made before. After a point done less, the turn back to full is
 * no "do less" point and is taken whatever the rate says.
 */
function turnOf(a: { content: Selection; depth: ReturnType<Selection['depth']>; habit: string; contrastWith: string | null; due: boolean; full: boolean; met: ReturnType<typeof metStatements> }): Turned | null {
  if (a.contrastWith === null) return null;
  const earlier = a.content.scenario(a.contrastWith);
  const point = earlier.points.find((p) => p.habit === a.habit);
  const was = point?.depth ? { statement: point.depth.statement } : a.due && a.full ? ('full' as const) : null;
  // The same matter: its industry is recorded, and so is the cast it was written with (a deal type, a company and an other side, none
  // of white space only), and it is not the learner's own: the one rule of look-alike.ts `recordsCast`, which the writer's cast uses too.
  const same = earlier.industry !== undefined && recordsCast(earlier);
  // Which statement the turned fact takes, by what the learner has met (flipOf's order; no draw).
  const found = earlier.context && point && was !== null && same ? flipOf(depthEntriesOf(a.depth, a.habit), earlier.context, was, a.met) : null;
  if (!found || !earlier.context) return null;
  return {
    flip: found.flip, context: { ...earlier.context, [found.flip.dimension]: found.flip.to } as Context, entry: found.entry,
    // Its topics as the content still gives them (as a drawn topic always is).
    industry: earlier.industry!, dealType: earlier.deal_type!, topics: earlier.topics.filter((id) => a.content.topics().some((t) => t.id === id)),
  };
}

/**
 * The habit of the "do less" point in the learner's last finished session (the immediately preceding one), when that habit is
 * practiced once (among `again`) or repeated (the one exception to "a repeated habit is offered no look-alike": a "do less" point
 * is only made on a habit already practiced in full, so the habit is repeated by the session that made it), and its look-alike by a
 * turned fact is lawful by the picker's own rule (turnOf), which here can only be the turn back to full: the earlier scenario is that
 * very session's, so its point rests on a statement. Null otherwise: the ordinary order stands.
 */
function owedLookAlike(input: PickInput, again: readonly Habit[]): Habit | null {
  const { content, finished, habits } = input;
  const depth = content.depth();
  if (Object.keys(depth).length === 0 || finished.length === 0) return null;
  const last = finished[finished.length - 1];
  if (!has(content, last)) return null;
  const owed = content.scenario(last).points.find((p) => p.depth !== undefined);
  if (!owed) return null;
  const repeated = habits.some((r) => r.habit === owed.habit && historyOf(r) === 'repeated');
  const habit = again.find((h) => h.id === owed.habit) ?? (repeated ? content.teachable().find((h) => h.id === owed.habit) : undefined);
  if (!habit || earlierOf(content, habits, habit.id) !== last) return null;
  const turned = turnOf({ content, depth, habit: habit.id, contrastWith: last, due: false, full: false, met: metStatements(habits) });
  return turned === null ? null : habit;
}

/**
 * The plan for a written scenario around this anchor. `force`: a "do less" point is due whatever the rate (the look-alike,
 * until the learner has met one). `anchors`: the habits the anchor's draw could have given (pickNext's own rule: the first
 * practised-once habit alone, else the first PICKER.drawFrom of the anchor's class), among which the habit of a "do less"
 * point's statement takes the anchor's place.
 */
function generate(input: PickInput, drawnAnchor: Habit, anchorClass: AnchorClass, anchors: readonly Habit[], force = false): GeneratePlan {
  const { content, level, habits, rng } = input;
  const index = content.index();
  const teachable = content.teachable();
  const entries = new Map(index.entries.map((e) => [e.id, e]));

  // The topic's one draw. Its value is kept: where a "do less" point's habit takes the anchor's place, the same value draws
  // that anchor's topic, and no draw moves.
  let topicValue = 0;
  const drawnTopic = pickTopic(content, entries.get(drawnAnchor.id)!, () => (topicValue = rng()));
  // With a depth index, three draws, always and in this order, so that what one comes out does not move a later draw. With
  // none, no draw at all: the plan made before.
  const depth = content.depth();
  const orchestrated = Object.keys(depth).length > 0;
  const lessIsDue = orchestrated && lessDue({ level, habits, finished: input.finished, force, rng });
  const statementDraw = orchestrated ? rng() : 0;
  const askDue = orchestrated && rng() < ORCHESTRATION.askOnFullRate;
  const byHabit = new Map(habits.map((r) => [r.habit, r]));
  const met = metStatements(habits);

  /** Everything the plan is built from that follows from its anchor and topic, with no draw: made again when the anchor changes. */
  function frame(anchor: Habit, topic: Topic | undefined) {
    const anchorEntry = entries.get(anchor.id)!;

    // The earlier scenario a habit practiced once is contrasted with: its latest practiced scenario the content holds. No draw.
    const contrastWith = anchorClass === 'again' ? earlierOf(content, habits, anchor.id) : null;
    // The look-alike as the earlier situation with one fact turned (flipOf), when the earlier scenario was written in a context and
    // records its plan's industry and deal type: the same kind of deal, in the same industry, on the same topics. One that records
    // neither (written before it did) cannot be the same situation: no flip, and the contrast pair made before. Its point on the
    // habit was in full: the flip makes the statement it finds true, and the anchor is the "do less" point on it. Its point was done
    // less: the flip turns that statement's fact back, and the anchor is done in full. No draw.
    const turned = orchestrated ? turnOf({ content, depth, habit: anchor.id, contrastWith, due: lessIsDue, full: fullPracticed(byHabit.get(anchor.id)), met }) : null;
    // The topic the plan is written on, which companions are scored against: a flipped look-alike's is the earlier scenario's (its
    // draw above is made all the same and set aside, so no later draw moves).
    const turnedOn = turned;
    const onTopic = turnedOn === null ? topic : content.topics().find((t) => t.id === turnedOn.topics[0]);

    const query = new Set([...anchorEntry.words, ...(onTopic ? topicStems(content, onTopic) : [])]);
    const recent = recentHabits(habits);
    const named = new Set(onTopic?.links.works_with ?? []);
    const rank = new Map(content.order().habits.map((id, i) => [id, i]));

    const scored = teachable
      .filter((c) => c.id !== anchor.id)
      .map((c) => {
        const entry = entries.get(c.id)!;
        const fits = index.relevance(entry, query, PICKER.notWeight);
        // A shared general move counts with a direct link, discounted by how many cards share it; it never
        // adds to a direct link.
        const link = anchorEntry.linked.has(c.id) ? PICKER.linkScore : PICKER.moveScore * index.sharedMoves(anchorEntry, entry);
        const top = named.has(c.id) ? PICKER.topicScore : 0;
        const score = fits + link + top - (recent.has(c.id) ? PICKER.recentPenalty : 0);
        // Ties go link, then topic, then fits; a part of zero is never the reason. A card taken with a score
        // of zero or less does not apply here: it is taken to widen the range.
        const reason = score <= 0 ? REASON.wide
          : link > 0 && link >= top && link >= fits ? REASON.linked : top > 0 && top >= fits ? REASON.topic : REASON.fits;
        return { card: c, score, reason, cls: companionClass(historyOf(byHabit.get(c.id))) };
      })
      .sort((a, b) => b.score - a.score || (rank.get(a.card.id) ?? 0) - (rank.get(b.card.id) ?? 0));

    const chain: Habit[] = [anchor];
    const targets: Target[] = [{ habit: anchor.id, criterion: criterionFor(anchor, habits), reason: REASON_OF[anchorClass] }];
    const taken = new Set([anchor.id]);
    // The closing habits (PRD 7.3): a slot kept for each the plan's size allows and the content names.
    const size = POINT_CAPS[level];
    const closes = size >= 4 ? content.order().closesWith : null;
    const otherSide = size >= 6 && content.order().otherSide !== closes ? content.order().otherSide : null;
    // A habit that holds a closing slot at this size (the lead's ruling) neither counts toward the one universal habit nor is
    // refused by it: the limit is the body's. A closing habit the size gives no slot is body, and counts. Every other rule applies
    // to the closing habits as to any habit.
    const closer = (id: string) => id === closes || id === otherSide;
    const fitsRules = (c: Habit) => {
      if (taken.has(c.id)) return false;
      if (c.layer === 'universal' && !closer(c.id) && chain.some((x) => x.layer === 'universal' && !closer(x.id))) return false;
      if (level === 'guided' && c.tier === 3 && chain.filter((x) => x.tier === 3).length >= PICKER.guidedTier3) return false;
      return true;
    };

    // The closing slots are reserved before any companion is taken. One that is the anchor is already in the chain and keeps no
    // slot; one the rules do not allow is left out and its slot is body.
    const closing: Target[] = [];
    for (const [id, reason] of [[closes, REASON.closes], [otherSide, REASON.otherSide]] as const) {
      if (id === null || id === anchor.id) continue;
      const card = teachable.find((c) => c.id === id);
      if (!card || !fitsRules(card)) continue;
      chain.push(card);
      taken.add(card.id);
      closing.push({ habit: card.id, criterion: criterionFor(card, habits), reason });
    }
    const want = size - closing.length - 1;

    // A flipped look-alike after a point in full: the anchor is the "do less" point on the statement the flip makes true.
    if (turned?.entry) targets[0] = { ...targets[0], depth: depthOf(turned.entry) };
    return { anchor, topic, contrastWith, turned, turnedOn, scored, chain, targets, taken, fitsRules, closing, want };
  }

  let f = frame(drawnAnchor, drawnTopic);
  // The "do less" point, when due and not already the flipped look-alike's: the statement is chosen first, among every eligible
  // one (chooseLess: a kind not yet met, then a statement of it, his before a model's, by the one statement draw), and the habit
  // follows it. Eligible, as before: a statement a point may be made of (`usable`) on a habit practiced in full (fullPracticed)
  // that can carry the point in this plan: the anchor, unless a flip leaves it in full; or a companion the chain's rules allow,
  // when the plan has room for one. On the anchor when the statement is the anchor's, or when its habit is one the anchor's draw
  // could have given (`anchors`): it takes the anchor's place, and the plan is built around it, its topic drawn again from the
  // topic's own value. Otherwise on that habit, taken as a companion. Nobody eligible: none, and nothing else changes. At most
  // one in a plan (ORCHESTRATION.lessPerSession). Its reason is today's: no reason says that less is the call. Where it is taken here
  // decides nothing of where it is shown: its place is drawn once the plan is ordered (lessPlaced, Task 63).
  if (lessIsDue && f.targets[0].depth === undefined) {
    const eligible = (c: Habit) => fullPracticed(byHabit.get(c.id)) && usable(depthEntriesOf(depth, c.id)).length > 0;
    const carries = (c: Habit) => (c.id === f.anchor.id ? f.turned === null : f.fitsRules(c) && f.want > 0);
    // In index order: the habits in the content's order, each one's statements in the index's.
    const candidates = teachable.filter((c) => eligible(c) && carries(c)).flatMap((c) => usable(depthEntriesOf(depth, c.id)).map((entry) => ({ habit: c.id, card: c, entry })));
    const chosen = chooseLess(candidates, met, statementDraw);
    if (chosen !== null) {
      const c = chosen.card;
      if (c.id !== f.anchor.id && f.turned === null && anchors.some((a) => a.id === c.id)) {
        f = frame(c, pickTopic(content, entries.get(c.id)!, () => topicValue));
      }
      if (c.id === f.anchor.id) {
        f.targets[0] = { ...f.targets[0], depth: depthOf(chosen.entry) };
      } else {
        f.chain.push(c);
        f.taken.add(c.id);
        f.targets.push({ habit: c.id, criterion: criterionFor(c, habits), reason: f.scored.find((s) => s.card.id === c.id)!.reason, depth: depthOf(chosen.entry) });
      }
    }
  }
  const { anchor, topic, contrastWith, turned, turnedOn, scored, chain, targets, taken, fitsRules, closing, want } = f;

  while (targets.length - 1 < want) {
    // Companions by COMPANION_CLASSES (no record, then met, then the rest), relevance deciding inside one:
    // the first class with a fitting candidate that scores above zero; failing that, the first with any. In a flipped look-alike
    // the context is known now (every fact fixed): a companion is pressed in full, so the candidates are first those the context
    // does not contradict (`contradictsFull`, the solver's rule (ii)); with none of those, all of them, the breach tolerated.
    const fitting = scored.filter((s) => fitsRules(s.card));
    const clear = turnedOn === null ? fitting : fitting.filter((s) => !contradictsFull(depthEntriesOf(depth, s.card.id), turnedOn.context));
    const open = clear.length > 0 ? clear : fitting;
    const firstOf = (pool: typeof open) => {
      const cls = Math.min(...pool.map((s) => s.cls));
      return pool.filter((s) => s.cls === cls);
    };
    const better = open.filter((s) => s.score > 0);
    const pool = better.length > 0 ? firstOf(better) : open.length > 0 ? firstOf(open) : [];
    const next = draw(pool, rng);
    if (!next) break;
    chain.push(next.card);
    taken.add(next.card.id);
    targets.push({ habit: next.card.id, criterion: criterionFor(next.card, habits), reason: next.reason });
  }
  let ordered = orderChain([...targets, ...closing], content);
  // A flipped look-alike opens on the anchor's point: its question asks what is different.
  if (turned !== null) ordered = [...ordered.filter((t) => t.habit === anchor.id), ...ordered.filter((t) => t.habit !== anchor.id)];

  let kind: Scenario['kind'];
  if (anchorClass === 'again') {
    kind = contrastWith ? 'contrast_pair' : 'breaks_usual';
  } else {
    // Nothing to contrast with: never a contrast pair.
    kind = uniform((Object.keys(KINDS) as Scenario['kind'][]).filter((k) => k !== 'contrast_pair'), rng);
  }
  // Both drawn on every plan; a flipped look-alike sets them aside for the earlier scenario's, so no later draw moves.
  const drawnIndustry = uniform(INDUSTRIES, rng);
  const drawnDealType = uniform(DEAL_TYPES, rng);
  const industry = turned === null ? drawnIndustry : turned.industry;
  const dealType = turned === null ? drawnDealType : turned.dealType;
  const lenses: Lens[] = [...LENSES];
  for (let i = lenses.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [lenses[i], lenses[j]] = [lenses[j], lenses[i]];
  }
  // The context, with a depth index: one in which the chosen statement holds and none that would outrank it does; for a flipped
  // look-alike, the earlier situation with its one fact turned, every fact fixed. A statement that cannot hold in any such context
  // is dropped, and the context is drawn again without it.
  let context: Context | undefined;
  let lessPlace: LessPlace | null = null;
  if (orchestrated) {
    const fixed = turned?.context;
    let drawn = contextFor({ depth, targets: ordered, fixed, rng });
    if (drawn.conflicts === Infinity && ordered.some((t) => t.depth !== undefined)) {
      ordered = ordered.map(({ depth: _dropped, ...t }) => t);
      drawn = contextFor({ depth, targets: ordered, fixed, rng });
    }
    context = drawn.context;
    // The "do less" point's place (Task 63): one value, drawn here, last of all the plan's draws, so that no other draw moves, and only
    // where the plan still has a "do less" point (none was due, or its statement was dropped just above: no call, and the plan is what it was).
    if (ordered.some((t) => t.depth !== undefined)) {
      const placed = lessPlaced(ordered, rng(), turned !== null);
      ordered = placed.targets;
      lessPlace = placed.place;
    }
    // The neutral question, when its draw held: on the first point pressed in full where its verdict cannot pull against the scenario
    // (`decoyFits`: no statement of his doing less holds here, and in a flipped look-alike the reason names the turned fact), with the
    // statement in full that holds here; never on a flipped look-alike's anchor, whose question asks what is different. None fits: not asked.
    const flipped = turned !== null ? { dimension: turned.flip.dimension, to: turned.flip.to } : undefined;
    const at = askDue ? ordered.findIndex((t) => t.depth === undefined && !(turned !== null && t.habit === anchor.id) && decoyFits(depthEntriesOf(depth, t.habit), context!, flipped)) : -1;
    if (at >= 0) {
      const basis = fullBasis(depthEntriesOf(depth, ordered[at].habit), context);
      ordered[at] = { ...ordered[at], ask: basis ? { basis: { statement: basis.id, call: basis.call, placed: basis.placed, ...(basis.placed && basis.placedConfirmed ? { placedConfirmed: true as const } : {}), ...(basis.reworded ? { reworded: true as const } : {}) } } : {} };
    }
  }
  return {
    source: 'generate', level, kind, targets: ordered, industry, dealType,
    topics: turned !== null ? [...turned.topics] : topic ? [topic.id] : [], contrastWith, lenses: lensesWithoutDepthOnLess(lenses, ordered), anchor: anchor.id,
    ...(context ? { context } : {}),
    ...(turned !== null && context ? { flip: turned.flip } : {}),
    ...(lessPlace !== null ? { lessPlace } : {}),
  };
}

/**
 * Where the "do less" point is shown (Task 63, ruling R-BL), from the one value `draw` (0 <= draw < 1): its place is drawn uniformly among
 * ALL the session's places, the first included, and every other point keeps its order relative to the others. No card's `comes_after`
 * and no closing place is held against the draw: where it puts the point before a habit its card says it comes after, or away from a
 * closing place, the draw stands. On a flipped look-alike (`keepFirst`) the first point, the anchor's, which asks what is different,
 * keeps its place: where that point is the "do less" point, the value is set aside (`among` 0); otherwise the place is drawn uniformly
 * among the places after it (places 2..n). This reading was confirmed by the controller (Task 63 review, F2); the call is made last
 * either way. A plan with no "do less" target comes back as it is, with no place. No rng call is made here.
 */
export function lessPlaced(targets: readonly Target[], draw: number, keepFirst: boolean): { targets: Target[]; place: LessPlace | null } {
  const at = targets.findIndex((t) => t.depth !== undefined);
  if (at < 0) return { targets: [...targets], place: null };
  if (keepFirst && at === 0) return { targets: [...targets], place: { at: 0, draw, among: 0 } };
  const others = targets.filter((_, i) => i !== at);
  const from = keepFirst ? 1 : 0;
  const among = targets.length - from;
  const to = from + Math.min(among - 1, Math.floor(draw * among));
  return { targets: [...others.slice(0, to), targets[at], ...others.slice(to)], place: { at: to, draw, among } };
}

/**
 * The plan's lenses, one per target, from the shuffled `drawn` (all of LENSES): the first `targets.length`, as drawn, except that the angle
 * "how far this needs to be taken" is never the angle of a "do less" point (Task 53). That point takes the first of the shuffled lenses no
 * point has (a draw from the angles that remain, by the shuffle already made: no further call to the rng, so no later draw moves). With no
 * spare lens (a plan of six points, which uses all six), it takes the lens its next point drew, the point at `(at + 1) % n`, so that two
 * points share an angle and "how far" goes unused in that plan (where that next point holds "how far" too, as a plan made another way may, the
 * next point after it that does not). A plan of one point whose shuffle was not given (a plan made another way)
 * takes the first of LENSES that is not "how far". NO point other than the "do less" point ever has its lens changed, and a plan with no
 * "do less" point, or whose "do less" point drew another angle, is the plain slice.
 */
export function lensesWithoutDepthOnLess(drawn: readonly Lens[], targets: readonly Target[]): Lens[] {
  const used = drawn.slice(0, targets.length);
  const at = targets.findIndex((t) => t.depth !== undefined);
  if (at < 0 || used[at] !== 'depth') return used;
  const spare = drawn.slice(targets.length).find((l) => l !== 'depth');
  if (spare !== undefined) used[at] = spare;
  else {
    // The lens of the next point, or, where that is "how far" too (a plan made another way), of the next that is not; none: the first angle that is not.
    const walked = Array.from({ length: used.length - 1 }, (_, k) => used[(at + 1 + k) % used.length]).find((l) => l !== 'depth');
    used[at] = walked ?? LENSES.find((l) => l !== 'depth')!;
  }
  return used;
}

/**
 * Orders a chain, whatever chose it (the picker, or a model for a learner's own scenario). Pure: it moves
 * what it is given and never adds a target. The body goes tier 1 and 2 habits first, tier 3 after, the
 * picked order inside each group except that a habit a card's `links.comes_after` names goes before that
 * card when both are in the same group (a cycle leaves the group as picked). Then the other side, then
 * the confidence check, last, if they are present. Adding the closing habits is the picker's work, in
 * generate(), not this function's. Tier and comes_after are read from the selection index, so every
 * target must be a teachable habit.
 */
export function orderChain(targets: Target[], content: Pick<Selection, 'order' | 'index'>): Target[] {
  const { closesWith, otherSide } = content.order();
  const entries = new Map(content.index().entries.map((e) => [e.id, e]));
  const entry = (id: string) => {
    const e = entries.get(id);
    if (!e) throw new Error(`No teachable habit with id ${id}`);
    return e;
  };
  const body = targets.filter((t) => t.habit !== closesWith && t.habit !== otherSide);
  const group = (n: 1 | 3) => body.filter((t) => (entry(t.habit).tier === 3) === (n === 3));
  const tail = [otherSide, closesWith].flatMap((id) => targets.filter((t) => id !== null && t.habit === id));
  return [...afterEarlier(group(1), entry), ...afterEarlier(group(3), entry), ...tail];
}

/** A group with each habit after those its card says it comes after (when they are in the group); picked order breaks every other tie. */
function afterEarlier(group: Target[], entry: (id: string) => IndexEntry): Target[] {
  const inGroup = new Set(group.map((t) => t.habit));
  const before = (t: Target) => entry(t.habit).comesAfter.filter((id) => inGroup.has(id) && id !== t.habit);
  const out: Target[] = [];
  const placed = new Set<string>();
  while (out.length < group.length) {
    const next = group.find((t) => !placed.has(t.habit) && before(t).every((id) => placed.has(id)));
    if (!next) return group; // a cycle: the picked order stands
    out.push(next);
    placed.add(next.habit);
  }
  return out;
}

function has(content: Selection, scenarioId: string): boolean {
  try {
    content.scenario(scenarioId);
    return true;
  } catch {
    return false;
  }
}

function seedPlan(s: Scenario): Plan {
  return { source: 'seed', scenarioId: s.id, targets: s.points.map((p) => ({ habit: p.habit, criterion: p.target, reason: REASON.seed })) };
}

const REASON_OF: Record<AnchorClass, string> = { again: REASON.again, fresh: REASON.fresh, met: REASON.met, fill: REASON.fill };

/**
 * The next session: the first unfinished seed at the learner's own level while seedsFirst, otherwise a
 * plan for a written scenario. Null only when there is no seed to give and nothing is teachable.
 */
export function pickNext(input: PickInput, seedsFirst: boolean = PICKER.seedsFirst): Plan | null {
  const { content, level, finished, rng } = input;
  if (seedsFirst) {
    const done = new Set(finished);
    const seed = content.seeds(level).find((s) => !done.has(s.id));
    if (seed) return seedPlan(seed);
  }
  const classes = anchorClasses(content, input.habits, Math.floor(rng() * 4294967296));
  const has = (c: AnchorClass) => classes[c].length > 0;
  const cls = (input.skipAgain ? CLASSES.find((c) => c !== 'again' && has(c)) : undefined) ?? CLASSES.find(has);
  if (!cls) return null;
  // A practised-once habit is taken in order, no draw: it is the one most owed a second case.
  const anchor = cls === 'again' ? classes.again[0] : draw(classes[cls], rng)!;
  // The habits that draw could have given: a "do less" point's statement on one of them makes it the anchor.
  return generate(input, anchor, cls, cls === 'again' ? [anchor] : classes[cls].slice(0, PICKER.drawFrom));
}

/**
 * A look-alike for the first habit practised once and not yet repeated: an unfinished seed at the level
 * that holds it and is a contrast pair or breaks the usual, else a written scenario anchored on it.
 */
export function pickLookAlike(input: PickInput): Plan | null {
  const { content, level, finished, rng } = input;
  const again = anchorClasses(content, input.habits, Math.floor(rng() * 4294967296)).again;
  const anchor = again[0];
  // After a session with a "do less" point: that habit's look-alike by the turn back to full, when lawful, ahead of the ordinary
  // order (a seed or the first habit practiced once), even when the habit is repeated. No draw of its own: the habit only replaces
  // the anchor.
  const owed = owedLookAlike(input, again);
  if (owed !== null && owed.id !== anchor?.id) return generate(input, owed, 'again', [owed], !metLess(input.habits));
  if (!anchor) return null;
  const done = new Set(finished);
  const seed = content
    .seeds(level)
    .find((s) => !done.has(s.id) && (s.kind === 'contrast_pair' || s.kind === 'breaks_usual') && s.points.some((p) => p.habit === anchor.id));
  if (seed) return seedPlan(seed);
  // Until the learner has met a point where less is the call, the look-alike has one.
  return generate(input, anchor, 'again', [anchor], !metLess(input.habits));
}

/** The n most relevant teachable cards to a text, best first, ties in order(); never one in `exclude`. */
export function shortlist(content: Pick<Selection, 'index'>, query: string, n: number, exclude: ReadonlySet<string> = new Set()): { id: string; score: number }[] {
  const index = content.index();
  const q = index.stems(query);
  return index.entries
    .filter((e) => !exclude.has(e.id))
    .map((e, i) => ({ id: e.id, score: index.relevance(e, q, PICKER.notWeight), i }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, n)
    .map(({ id, score }) => ({ id, score }));
}
