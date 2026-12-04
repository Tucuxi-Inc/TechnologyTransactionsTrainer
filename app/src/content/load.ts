import { CardSchema, OrderSchema, ScenarioSchema } from '@/content/schema';
import type { Card, HabitCard, Level, Scenario, TopicCard } from '@/content/schema';
import { buildIndex } from '@/content/index-cards';
import type { CardIndex } from '@/content/index-cards';
import { cardIdsOf, compactOf, isCardFile, isTeaching } from '@/content/compact';
import type { CompactCard } from '@/content/compact';
import type { TriggerMark } from '@/content/orchestration';
import { marksForLines } from '@/content/marks';
import type { TriggerMarks } from '@/content/marks';
import { depthEntriesOf } from '@/content/depth';
import type { DepthIndex, DepthProse, DepthProseByHabit } from '@/content/depth';

export type { CardIndex, IndexEntry } from '@/content/index-cards';

export class ContentError extends Error {
  problems: string[];
  constructor(problems: string[]) {
    super(`Content has ${problems.length} problem(s):\n- ${problems.join('\n- ')}`);
    this.name = 'ContentError';
    this.problems = problems;
  }
}

export interface Content {
  card(id: string): Card;
  habit(id: string): HabitCard;
  scenario(id: string): Scenario;
  sampleScenario(): Scenario;
  /** The bundled scenarios at this level that may be offered: never the sample, never one that names a sample-only card. */
  seeds(level: Level): Scenario[];
  /** True only when every card's provenance, every general move and every bundled scenario says it has been reviewed. */
  allReviewed(): boolean;
  /** Every loaded habit card. */
  habits(): HabitCard[];
  /** The habit cards that may be taught, in order(): the one place that decides it. Today: teaching depth, and not sample-only. */
  teachable(): HabitCard[];
  /** The loaded topic cards a written scenario may lean on: every one that is not sample-only. */
  topics(): TopicCard[];
  /** True for a card marked sample-only (held here, or named so by the catalog that loaded this part of the set). */
  sampleOnly(id: string): boolean;
  /** Teachable habit ids: the lead's order first, then the rest in the fallback order. */
  /** `ranked`: how many ids at the start of `habits` came from the lead's order file (0 when there is none). */
  order(): { habits: string[]; ranked: number; closesWith: string | null; otherSide: string | null };
  /** The checks the loader applies to one scenario against the loaded cards; empty when it passes. */
  check(s: Scenario): string[];
  /**
   * The same content, also answering scenario(id) for `extra`. A bundled id wins. seeds() never includes them.
   * Nothing here checks `extra`: the caller must have run check() on each scenario first.
   */
  withScenarios(extra: Scenario[]): Content;
  /** The selection index over teachable(), built once at load. */
  index(): CardIndex;
  /**
   * The trigger marks on a habit card's when_to_use lines, one per line in order, from the orchestration file the build
   * checked; null when it has none. Optional: a content built by hand has none.
   */
  triggerMarks?(id: string): readonly (TriggerMark | null)[] | null;
  /** The depth index the build took from the orchestration file (ids, tags, whose call; no text); {} when it had none. */
  depth(): DepthIndex;
  /**
   * A depth statement's words, for a statement of a habit card this content holds and was given the words of (the catalog
   * fetches them with the habit's cards); null otherwise. Optional: a content built by hand has none.
   */
  depthProse?(statementId: string): DepthProse | null;
}

export interface RawContent {
  cards: unknown[];
  scenarios: unknown[];
  /** The lead's teaching order (cards/_order.json); absent, the fallback order serves. */
  order?: unknown;
}

export const ORDER_FILE = '_order.json';

/** Raw content from glob results keyed by path. Neither the order file nor the orchestration file is ever a card, whatever the card glob matched. */
export function rawFromModules(cards: Record<string, unknown>, scenarios: Record<string, unknown>, order: Record<string, unknown>): RawContent {
  const raw: RawContent = {
    cards: Object.entries(cards).filter(([path]) => isCardFile(path.split('/').pop() ?? '')).map(([, v]) => v),
    scenarios: Object.values(scenarios),
  };
  const found = Object.values(order);
  if (found.length > 0) raw.order = found[0];
  return raw;
}

/** What loadContent may leave unchecked. */
export interface LoadOptions {
  /**
   * The cards are some of the set, not all of it (the catalog's load of a session's cards): a link or an
   * order entry naming a card this content does not hold is skipped, and the scenarios are held without
   * their per-scenario check (content.check() runs it for the one in use). Everything else is checked.
   */
  partial?: boolean;
  /**
   * Ids of sample-only cards this content may not hold (the catalog knows them from its index), so that a
   * part of the set offers no seed that names one, and its index follows no link to one, as the whole set would.
   */
  sampleOnly?: Iterable<string>;
  /**
   * The trigger marks the build took from the orchestration file (already checked whole against the set). A card's list is
   * used only when it has one entry per line of the card as loaded.
   */
  marks?: TriggerMarks;
  /** The depth index the build took from the orchestration file (already checked whole against the set). */
  depth?: DepthIndex;
  /** The words of the depth statements, by habit card id then statement id: for the habits this content is loaded for. */
  depthProse?: DepthProseByHabit;
}

/** Expert layer before universal; tier 1, then 2, then 3; then id. */
function fallbackOrder(a: CompactCard, b: CompactCard): number {
  const layer = (c: CompactCard) => (c.layer === 'expert' ? 0 : 1);
  return layer(a) - layer(b) || (a.tier ?? 0) - (b.tier ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/**
 * The teaching order, and the problems with the lead's order file if there is one. Read from the cards'
 * compact form, so the catalog and a loaded content order the same set the same way. Partial: an id
 * this set does not hold is left out, not refused.
 */
export function orderOf(rawOrder: unknown, cards: ReadonlyMap<string, CompactCard>, partial = false) {
  const problems: string[] = [];
  const teaching = [...cards.values()].filter(isTeaching).sort(fallbackOrder);
  const result = { habits: teaching.map((c) => c.id), ranked: 0, closesWith: null as string | null, otherSide: null as string | null };
  if (rawOrder === undefined) return { order: result, problems };
  const r = OrderSchema.safeParse(rawOrder);
  if (!r.success) return { order: result, problems: describeIssues('order', r.error) };
  // A sample-only card is not teaching: the order file may not name one.
  const notOne = (id: string) => (cards.get(id)?.sample_only === true ? `${id}, which is a sample-only card` : `${id}, which is not a teaching-depth habit card`);
  const listed: string[] = [];
  for (const id of r.data.habits) {
    if (partial && !cards.has(id)) continue;
    if (!isTeaching(cards.get(id))) problems.push(`order: habits names ${notOne(id)}`);
    else if (listed.includes(id)) problems.push(`order: habits lists ${id} twice`);
    else listed.push(id);
  }
  for (const [key, id] of [['closes_with', r.data.closes_with], ['other_side', r.data.other_side]] as const) {
    if (id !== null && !(partial && !cards.has(id)) && !isTeaching(cards.get(id))) problems.push(`order: ${key} names ${notOne(id)}`);
  }
  result.habits = [...listed, ...result.habits.filter((id) => !listed.includes(id))];
  result.ranked = listed.length;
  result.closesWith = r.data.closes_with;
  result.otherSide = r.data.other_side;
  return { order: result, problems };
}

export function describeIssues(label: string, error: { issues: { path: PropertyKey[]; message: string }[] }): string[] {
  return error.issues.map((i) => `${label}: ${i.path.map(String).join('.') || '(root)'}: ${i.message}`);
}

/**
 * Every id a card's links name must be a loaded card: a habit card's comes_after and works_with name
 * habit cards, a topic card's works_with names a card of either kind, and a general move names a
 * universal-layer habit card. Only expert-layer cards carry general moves, and no card names itself.
 * Read from the compact form, so the catalog checks its index with the same code. Partial: a link to a
 * card this set does not hold is skipped; every other check stands.
 */
export function linkProblems(c: CompactCard, cards: ReadonlyMap<string, CompactCard>, partial = false): string[] {
  const out: string[] = [];
  const label = `card ${c.id}`;
  /** `kind`: what the target must be, with its wording; a list with no kind takes a card of either kind. */
  const check = (list: string, ids: string[], kind?: { fits: (target: CompactCard) => boolean; wanted: string }) => {
    for (const id of ids) {
      const target = cards.get(id);
      if (id === c.id) out.push(`${label}: links.${list} names the card itself`);
      else if (!target && partial) continue;
      else if (!target) out.push(`${label}: links.${list} names ${id}, which is not a loaded card`);
      else if (kind && !kind.fits(target)) out.push(`${label}: links.${list} names ${id}, which is not ${kind.wanted}`);
    }
  };
  if (c.kind === 'topic') {
    check('works_with', c.links.works_with);
    return out;
  }
  const habit = { fits: (t: CompactCard) => t.kind === 'habit', wanted: 'a habit card' };
  check('comes_after', c.links.comes_after ?? [], habit);
  check('works_with', c.links.works_with, habit);
  const general = c.links.general_moves ?? [];
  if (c.layer === 'universal' && general.length > 0) {
    out.push(`${label}: links.general_moves is on a universal-layer card; only an expert-layer card links to a general move`);
  }
  const moves = general.map((m) => m.card);
  check('general_moves', moves, { fits: (t) => t.kind === 'habit' && t.layer === 'universal', wanted: 'a universal-layer habit card' });
  return out;
}

/**
 * The checks on one scenario against the loaded cards: its points name teaching-depth habit cards and
 * their criteria, no label shows in its point's own text, suggestions match their facts, topics are topic
 * cards, and a sample names notices its point has. The loader runs this for each scenario, and
 * Content.check() is the same function, so the two cannot differ. The catalog runs it on its index with
 * no `bodies`: everything but the label check, which needs a criterion's text.
 */
export function scenarioProblems(s: Scenario, cards: ReadonlyMap<string, CompactCard>, bodies?: ReadonlyMap<string, Card>): string[] {
  const out: string[] = [];
  const label = `scenario ${s.id}`;
  s.points.forEach((p, n) => {
    const card = cards.get(p.habit);
    if (!card || card.kind !== 'habit') return void out.push(`${label}: point ${n} names ${p.habit}, which is not a habit card`);
    if (card.depth !== 'teaching') return void out.push(`${label}: point ${n} names ${p.habit}, which is not at teaching depth`);
    if (!(card.criteria ?? []).some((c) => c.id === p.target)) return void out.push(`${label}: point ${n} targets ${p.target}, which ${p.habit} does not have`);
    if (!bodies) return;
    const body = bodies.get(p.habit);
    const criterion = body?.kind === 'habit' ? body.criteria.find((c) => c.id === p.target) : undefined;
    if (!criterion) return void out.push(`${label}: point ${n} targets ${p.target}, which ${p.habit} does not have`);
    // A label is shown once found; in the point's own text it would give the answer away.
    const own = [
      { where: 'its question', text: p.question },
      ...(p.press ? [{ where: 'its press question', text: p.press.question }] : []),
      { where: `${p.habit}'s nudge`, text: criterion.nudge },
      ...criterion.smaller_steps.map((text, i) => ({ where: `${p.habit}'s smaller step ${i + 1}`, text })),
    ];
    for (const notice of p.notices) {
      const needle = notice.label.trim().toLowerCase();
      for (const o of own) {
        if (o.text.toLowerCase().includes(needle)) out.push(`${label}: point ${n}: the label "${notice.label}" appears in ${o.where}`);
      }
    }
  });
  const facts = new Map(s.facts.map((f) => [f.id, f]));
  for (const sg of s.suggestions) {
    const fact = facts.get(sg.fact);
    if (!fact) out.push(`${label}: suggestion ${sg.id} names unknown fact ${sg.fact}`);
    else if (fact.word !== sg.word) out.push(`${label}: suggestion ${sg.id} is "${sg.word}" but its fact ${fact.id} is "${fact.word}"`);
  }
  for (const t of s.topics) {
    const c = cards.get(t);
    if (!c || c.kind !== 'topic') out.push(`${label}: topic ${t} is not a topic card`);
  }
  if (s.sample && s.sample.point >= s.points.length) {
    out.push(`${label}: sample points at point ${s.sample.point}, which does not exist`);
  } else if (s.sample) {
    const count = s.points[s.sample.point].notices.length;
    const all = [
      ...s.sample.answers.map((a, i) => ({ where: `answers.${i}`, shows: a.shows })),
      ...s.sample.smaller.answers.map((a, i) => ({ where: `smaller.answers.${i}`, shows: a.shows })),
    ];
    for (const a of all) {
      if (a.shows.some((n) => n >= count)) {
        out.push(`${label}: sample.${a.where}.shows names a notice that point ${s.sample.point} lacks (it has ${count})`);
      }
    }
  }
  return out;
}

/**
 * Parses and checks raw content. A complete set is checked whole: this is what the card tool's export and
 * the suite's whole-set test run. `partial` is for the catalog's load of some cards (see LoadOptions).
 */
export function loadContent(raw: RawContent, opts: LoadOptions = {}): Content {
  const partial = opts.partial === true;
  const knownSampleOnly = new Set(opts.sampleOnly ?? []);
  const problems: string[] = [];
  const cards = new Map<string, Card>();
  const scenarios = new Map<string, Scenario>();

  raw.cards.forEach((item, i) => {
    const r = CardSchema.safeParse(item);
    const label = `card ${(item as { id?: string } | null)?.id ?? `#${i}`}`;
    if (!r.success) return void problems.push(...describeIssues(label, r.error));
    if (cards.has(r.data.id)) return void problems.push(`${label}: duplicate card id`);
    cards.set(r.data.id, r.data);
  });

  raw.scenarios.forEach((item, i) => {
    const r = ScenarioSchema.safeParse(item);
    const label = `scenario ${(item as { id?: string } | null)?.id ?? `#${i}`}`;
    if (!r.success) return void problems.push(...describeIssues(label, r.error));
    if (scenarios.has(r.data.id)) return void problems.push(`${label}: duplicate scenario id`);
    scenarios.set(r.data.id, r.data);
  });

  const compact = new Map([...cards].map(([id, c]) => [id, compactOf(c, '')]));
  for (const c of compact.values()) problems.push(...linkProblems(c, compact, partial));

  const { order, problems: orderProblems } = orderOf(raw.order, compact, partial);
  problems.push(...orderProblems);

  if (!partial) for (const s of scenarios.values()) problems.push(...scenarioProblems(s, compact, cards));

  const samples = [...scenarios.values()].filter((s) => s.sample);
  if (samples.length !== 1) problems.push(`exactly one scenario must carry a sample; found ${samples.length}`);

  if (problems.length > 0) throw new ContentError(problems);

  const habits = [...cards.values()].filter((c): c is HabitCard => c.kind === 'habit');
  const sampleOnly = (id: string) => knownSampleOnly.has(id) || cards.get(id)?.sample_only === true;
  const topics = [...cards.values()].filter((c): c is TopicCard => c.kind === 'topic' && !sampleOnly(c.id));
  const teachable = order.habits.map((id) => cards.get(id) as HabitCard);
  const index = buildIndex(order.habits.map((id) => compact.get(id)!), compact.values(), knownSampleOnly);
  // A bundled scenario that names a sample-only card still loads by id, and is never offered.
  const offered = (s: Scenario) => !s.sample && !cardIdsOf(s).some(sampleOnly);

  // Each statement id to its habit, from the index; a statement's words are given only for a habit card this content holds.
  const depth = opts.depth ?? {};
  const habitOfStatement = new Map<string, string>();
  for (const habit of Object.keys(depth)) for (const e of depthEntriesOf(depth, habit)) habitOfStatement.set(e.id, habit);
  const depthProse = (statementId: string): DepthProse | null => {
    const habit = habitOfStatement.get(statementId);
    if (habit === undefined || cards.get(habit)?.kind !== 'habit' || opts.depthProse === undefined || !Object.hasOwn(opts.depthProse, habit)) return null;
    const words = opts.depthProse[habit];
    return Object.hasOwn(words, statementId) ? words[statementId] : null;
  };

  const make = (extra: Map<string, Scenario>): Content => {
    const card = (id: string) => {
      const c = cards.get(id);
      if (!c) throw new Error(`No card with id ${id}`);
      return c;
    };
    return {
      card,
      habit(id) {
        const c = card(id);
        if (c.kind !== 'habit') throw new Error(`Card ${id} is not a habit card`);
        return c;
      },
      scenario(id) {
        const s = scenarios.get(id) ?? extra.get(id);
        if (!s) throw new Error(`No scenario with id ${id}`);
        return s;
      },
      sampleScenario() {
        return samples[0];
      },
      seeds(level) {
        return [...scenarios.values()].filter((s) => s.level === level && offered(s));
      },
      allReviewed() {
        return (
          [...cards.values()].every((c) => c.provenance.reviewed && (c.kind !== 'habit' || c.links.general_moves.every((m) => m.reviewed)))
          && [...scenarios.values()].every((s) => s.reviewed)
        );
      },
      habits: () => [...habits],
      teachable: () => [...teachable],
      topics: () => [...topics],
      sampleOnly,
      order: () => ({ ...order, habits: [...order.habits] }),
      check: (s) => scenarioProblems(s, compact, cards),
      withScenarios(more) {
        const next = new Map(extra);
        for (const s of more) next.set(s.id, s);
        return make(next);
      },
      index: () => index,
      triggerMarks: (id) => {
        const c = cards.get(id);
        return c?.kind === 'habit' ? marksForLines(opts.marks, id, c.when_to_use.length) : null;
      },
      depth: () => depth,
      depthProse,
    };
  };
  return make(new Map());
}
