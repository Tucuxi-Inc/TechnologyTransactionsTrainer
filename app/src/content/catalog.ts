import { CardSchema, ScenarioSchema } from '@/content/schema';
import type { Card, Level, Provenance, Scenario } from '@/content/schema';
import { cardIdsOf } from '@/content/compact';
import type { CompactCard } from '@/content/compact';
import { buildIndex } from '@/content/index-cards';
import type { CardIndex } from '@/content/index-cards';
import { ContentError, describeIssues, linkProblems, loadContent, orderOf, scenarioProblems } from '@/content/load';
import type { Content } from '@/content/load';
import type { TriggerMarks } from '@/content/marks';
import { depthEntriesOf, proseProblems } from '@/content/depth';
import type { DepthIndex, DepthProse } from '@/content/depth';

/**
 * The catalog: what the app holds of its cards from the start, and how it reaches the rest. Selection
 * (the picker, the selection index, Home's names) reads a small compact entry per card; a session needs
 * the whole of only its own few cards, fetched from the app's own origin when it opens, parsed and
 * checked on arrival, and kept for the life of the page.
 */

/** What the picker reads. Both a loaded Content and a Catalog satisfy it. */
export interface Selection {
  teachable(): { id: string; name: string; layer: 'expert' | 'universal'; tier: 1 | 2 | 3; criteria: { id: string }[] }[];
  topics(): { id: string; name: string; what_it_is: string; what_to_ask: string[]; links: { works_with: string[] } }[];
  index(): CardIndex;
  order(): { habits: string[]; ranked: number; closesWith: string | null; otherSide: string | null };
  seeds(level: Level): Scenario[];
  scenario(id: string): Scenario;
  /** When each habit is done in full, lightly or not at all: ids, tags and whose call, no text. {} when the build had no usable file. */
  depth(): DepthIndex;
}

/** Cards that could not be fetched, or whose bodies failed their checks. Nothing of them is kept. */
export class CardLoadError extends Error {
  ids: string[];
  /**
   * 'fetch': a card's file could not be fetched (trying again may work). 'check': a card arrived and failed its
   * checks, an id is not in the index at all, or the scenario failed its checks on the cards as loaded (trying
   * again cannot work). When both happen in one load, 'fetch': a retry is still worth offering.
   */
  why: 'fetch' | 'check';
  constructor(ids: string[], why: 'fetch' | 'check', detail?: string) {
    super(`Could not load card(s) ${ids.join(', ')}${detail ? `:\n${detail}` : ''}`);
    this.name = 'CardLoadError';
    this.ids = ids;
    this.why = why;
  }
}

/**
 * A card as kept on the device beside a session (store/db.ts `saveCardCopy`), so the session opens with no network: its body as it
 * arrived (unparsed, so a later build's schema reads every key the file carries) and,
 * for a habit with depth statements, their words, stamped with the mark of the content they were taken from (`Catalog.stamp`).
 */
export interface CardCopy {
  id: string;
  stamp: string;
  body: unknown;
  /** The habit's depth statements by statement id; null for a card with none. */
  prose: unknown;
}

/** A rejection is a check failure only when it says so; anything else is taken as a fetch that failed. */
const isCheckFailure = (e: unknown) => e instanceof CardLoadError && e.why === 'check';

export interface Catalog extends Selection {
  /** A card's name, for chips and lists; null for an unknown id. */
  name(id: string): string | null;
  /** True for a card the index marks sample-only: kept for the bundled scenarios that name it, never listed or shown as a habit. */
  sampleOnly(id: string): boolean;
  provenance(id: string): Provenance | null;
  /** A habit card's one line and its first "when to use", from the compact entry: no fetch. Null for an unknown id or a topic. */
  summary(id: string): { one_line: string; when_to_use: string } | null;
  sampleScenario(): Scenario;
  /** The sample's own cards, held from the start: the sample needs no fetch. */
  sampleContent(): Content;
  allReviewed(): boolean;
  /**
   * The full cards these ids name, fetched, parsed and checked, as a Content that also holds every
   * bundled scenario. Rejects with CardLoadError naming the ids it could not load or that failed their
   * checks, with `why` 'fetch' when any fetch rejected and 'check' otherwise.
   */
  load(ids: string[]): Promise<Content>;
  /** load() for a scenario's habit and topic cards, then content.check(s) must be empty, else CardLoadError. */
  forScenario(s: Scenario): Promise<Content>;
  /**
   * The checks on a scenario that the index alone can run, loading no card: every check content.check runs
   * but the label check, which needs a criterion's text. Empty when it passes. For a scenario the catalog
   * does not bundle (one kept on the device), before any of its cards is fetched.
   */
  check(s: Scenario): string[];
  /** The mark of a card's content in this build (its body and its depth statements); null for an id it has no mark for. */
  stamp(id: string): string | null;
  /** A card as this page holds it, to be kept on the device: null when it is not held whole (body, and statements where it has some) or has no mark. */
  heldCopy(id: string): CardCopy | null;
  /**
   * Holds the kept copies whose mark is this build's and which pass the checks a fetched body passes, so a load needs no fetch
   * for them. Any other copy is ignored, and its card is fetched as before. Returns the ids now held.
   */
  adopt(copies: readonly CardCopy[]): string[];
}

/** The ids of `among` whose card a list of problems is about (`card {id}: …`); all of them if it names none. */
function cardsNamed(problems: string[], among: string[]): string[] {
  const named = among.filter((id) => problems.some((p) => p.startsWith(`card ${id}:`)));
  return named.length > 0 ? named : among;
}

/** The ids of `among` that a scenario's problems name as a point's habit or a topic; all of them if none. */
function pointsNamed(problems: string[], among: string[]): string[] {
  const named = among.filter((id) => problems.some((p) => p.includes(` names ${id}, which`) || p.includes(`, which ${id} does not have`) || p.includes(`: topic ${id} is not`)));
  return named.length > 0 ? named : among;
}

/** forScenario from a load: the scenario's cards, then its own check. */
async function checkedFor(load: Catalog['load'], s: Scenario): Promise<Content> {
  const ids = cardIdsOf(s);
  const content = await load(ids);
  const problems = content.check(s);
  if (problems.length > 0) throw new CardLoadError(pointsNamed(problems, ids), 'check', problems.join('\n'));
  return content;
}

/**
 * The catalog from the build's index: one compact entry per card, the bundled scenarios, the lead's order
 * if there is one, the full cards the sample names (`eager`), and how to fetch any other card's body by
 * its file name. Throws ContentError on what it can check from the index: a duplicate id, a link naming
 * an id not in the index, an order naming a card that is not a teaching habit, a scenario whose point
 * names a habit not in the index or not at teaching depth or a target its criteria lack, not exactly one
 * sample, and a sample whose cards are not all held.
 */
export function buildCatalog(a: {
  compact: CompactCard[];
  scenarios: unknown[];
  order?: unknown;
  eager: unknown[];
  fetchCard: (file: string) => Promise<unknown>;
  /** The trigger marks the build took from the orchestration file; each Content this catalog loads carries them. */
  marks?: TriggerMarks;
  /** The depth index the build took from the orchestration file; each Content this catalog loads carries it. */
  depth?: DepthIndex;
  /** How to fetch the words of a habit's depth statements, by its card id: asked only for a habit the index lists. */
  fetchDepth?: (habitId: string) => Promise<unknown>;
  /** By card id, the mark of its content in this build (vite-card-index.ts). A card with none is never kept on the device. */
  stamps?: Record<string, string>;
}): Catalog {
  const problems: string[] = [];
  const cards = new Map<string, CompactCard>();
  for (const c of a.compact) {
    if (cards.has(c.id)) problems.push(`card ${c.id}: duplicate card id`);
    else cards.set(c.id, c);
  }
  const scenarios = new Map<string, Scenario>();
  a.scenarios.forEach((item, i) => {
    const r = ScenarioSchema.safeParse(item);
    const label = `scenario ${(item as { id?: string } | null)?.id ?? `#${i}`}`;
    if (!r.success) return void problems.push(...describeIssues(label, r.error));
    if (scenarios.has(r.data.id)) return void problems.push(`${label}: duplicate scenario id`);
    scenarios.set(r.data.id, r.data);
  });
  for (const c of cards.values()) problems.push(...linkProblems(c, cards));
  const { order, problems: orderProblems } = orderOf(a.order, cards);
  problems.push(...orderProblems);
  for (const s of scenarios.values()) problems.push(...scenarioProblems(s, cards));
  const samples = [...scenarios.values()].filter((s) => s.sample);
  if (samples.length !== 1) problems.push(`exactly one scenario must carry a sample; found ${samples.length}`);

  // Bodies, by id: parsed and checked against the index, and kept for the life of the page.
  const held = new Map<string, Card>();
  // Each held body as it arrived, before its parse: what a copy keeps (heldCopy), so a later build parses the copy through the
  // same path a fetched body takes, with its own schema, and no key the files carry is lost to an older schema's parse.
  const raws = new Map<string, unknown>();
  const bodyOf = (item: unknown, id: string): Card => {
    const r = CardSchema.safeParse(item);
    if (!r.success) throw new Error(describeIssues(`card ${id}`, r.error).join('\n'));
    if (r.data.id !== id) throw new Error(`card ${id}: the body fetched for it is card ${r.data.id}`);
    return r.data;
  };
  a.eager.forEach((item, i) => {
    const id = (item as { id?: string } | null)?.id ?? `#${i}`;
    if (!cards.has(id)) return void problems.push(`card ${id}: held from the start but not in the index`);
    try {
      held.set(id, bodyOf(item, id));
      raws.set(id, item);
    } catch (e) {
      problems.push((e as Error).message);
    }
  });
  if (problems.length > 0) throw new ContentError(problems);

  const sample = samples[0];
  const missing = cardIdsOf(sample).filter((id) => !held.has(id));
  if (missing.length > 0) throw new ContentError(missing.map((id) => `the sample's card ${id} is not held from the start`));

  const sampleOnly = (id: string) => cards.get(id)?.sample_only === true;
  const sampleOnlyIds = [...cards.values()].filter((c) => c.sample_only === true).map((c) => c.id);
  const depth = a.depth ?? {};
  // The words of each habit's depth statements, by habit id, once fetched: kept for the life of the page.
  const heldProse = new Map<string, Record<string, DepthProse>>();
  const assemble = (ids: string[]) => {
    const prose = Object.fromEntries(ids.flatMap((id) => (heldProse.has(id) ? [[id, heldProse.get(id)!] as const] : [])));
    return loadContent(
      { cards: ids.map((id) => held.get(id)!), scenarios: a.scenarios, order: a.order },
      { partial: true, sampleOnly: sampleOnlyIds, marks: a.marks, depth, depthProse: prose },
    );
  };
  // The sample's depth statements are not held from the start (no depth text is in the start-up chunk), so its depthProse
  // answers null: the sample is scripted and never has a point that rests on one.
  const sampleContent = assemble(cardIdsOf(sample));
  const sampleProblems = sampleContent.check(sample);
  if (sampleProblems.length > 0) throw new ContentError(sampleProblems);
  const eagerIds = new Set(held.keys());

  // One fetch per card at a time; a body that fails is never remembered, so asking again fetches it again.
  const pending = new Map<string, Promise<Card>>();
  const fetchOne = (id: string): Promise<Card> => {
    const got = held.get(id);
    if (got) return Promise.resolve(got);
    const entry = cards.get(id);
    // Nothing to fetch for an id the index does not hold, and asking again cannot change that.
    if (!entry) return Promise.reject(new CardLoadError([id], 'check', `${id} is not in the index`));
    let p = pending.get(id);
    if (!p) {
      p = Promise.resolve()
        .then(() => a.fetchCard(entry.file))
        .then(
          (body) => {
            let card: Card;
            try {
              card = bodyOf(body, id);
            } catch (e) {
              throw new CardLoadError([id], 'check', (e as Error).message);
            }
            held.set(id, card);
            raws.set(id, body);
            return card;
          },
          (e: unknown) => {
            throw new CardLoadError([id], 'fetch', String((e as Error)?.message ?? e));
          },
        )
        .finally(() => pending.delete(id));
      pending.set(id, p);
    }
    return p;
  };

  // A habit's depth statements: fetched with its cards, checked against the index, and, like a body, never remembered when they fail.
  const pendingProse = new Map<string, Promise<void>>();
  const fetchProse = (id: string): Promise<void> => {
    const entries = depthEntriesOf(depth, id);
    if (entries.length === 0 || heldProse.has(id)) return Promise.resolve();
    let p = pendingProse.get(id);
    if (!p) {
      p = Promise.resolve()
        .then(() => (a.fetchDepth ? a.fetchDepth(id) : Promise.reject(new Error(`no way to fetch the depth statements of ${id} in this build`))))
        .then(
          (prose) => {
            const problems = proseProblems(id, entries, prose);
            if (problems.length > 0) throw new CardLoadError([id], 'check', problems.join('\n'));
            heldProse.set(id, prose as Record<string, DepthProse>);
          },
          (e: unknown) => {
            throw new CardLoadError([id], 'fetch', String((e as Error)?.message ?? e));
          },
        )
        .finally(() => pendingProse.delete(id));
      pendingProse.set(id, p);
    }
    return p;
  };

  const teachable = order.habits.map((id) => cards.get(id)!);
  const index = buildIndex(teachable, cards.values());
  // A bundled scenario that names a sample-only card still loads by id (scenario(), forScenario()) and is never offered.
  const offered = (s: Scenario) => !s.sample && !cardIdsOf(s).some(sampleOnly);
  const all = [...cards.values()];

  const load: Catalog['load'] = async (ids) => {
    const wanted = [...new Set(ids)];
    // Every reason of every id, a card's and its statements' alike: one id can fail both ways, and a fetch among them decides.
    const results = await Promise.all(wanted.map((id) => Promise.allSettled([fetchOne(id), fetchProse(id)])));
    const failed = wanted.filter((_, i) => results[i].some((r) => r.status === 'rejected'));
    if (failed.length > 0) {
      const reasons = results.flatMap((both) => both.flatMap((r) => (r.status === 'rejected' ? [r.reason as unknown] : [])));
      const detail = reasons.map((e) => String((e as Error)?.message ?? e));
      throw new CardLoadError(failed, reasons.every(isCheckFailure) ? 'check' : 'fetch', detail.join('\n'));
    }
    try {
      return assemble(wanted);
    } catch (e) {
      if (!(e instanceof ContentError)) throw e;
      // A body that fails its own checks is not kept: asked again, it is fetched again.
      const bad = cardsNamed(e.problems, wanted);
      for (const id of bad) {
        if (eagerIds.has(id)) continue;
        held.delete(id);
        raws.delete(id);
      }
      throw new CardLoadError(bad, 'check', e.problems.join('\n'));
    }
  };

  const stamps = a.stamps ?? {};
  const stamp = (id: string): string | null => (cards.has(id) && Object.hasOwn(stamps, id) ? stamps[id] : null);
  const heldCopy = (id: string): CardCopy | null => {
    const mark = stamp(id);
    const raw = raws.get(id);
    if (mark === null || !held.has(id) || raw === undefined) return null;
    // A habit with depth statements is whole only with their words: without them, its copy could not open its session offline.
    const withProse = depthEntriesOf(depth, id).length > 0;
    if (withProse && !heldProse.has(id)) return null;
    // The body as it arrived (not the parse): its mark is of the file, and the copy is parsed again where it is read (adopt).
    return { id, stamp: mark, body: raw, prose: withProse ? heldProse.get(id)! : null };
  };
  const adopt = (copies: readonly CardCopy[]): string[] => {
    const now: string[] = [];
    for (const c of copies) {
      // Only a copy of this build's content: a changed card, or one this build does not mark, is fetched as before.
      if (typeof c?.id !== 'string' || stamp(c.id) === null || c.stamp !== stamp(c.id)) continue;
      const entries = depthEntriesOf(depth, c.id);
      if (entries.length > 0 && !heldProse.has(c.id)) {
        if (proseProblems(c.id, entries, c.prose).length > 0) continue;
      }
      if (!held.has(c.id)) {
        try {
          held.set(c.id, bodyOf(c.body, c.id));
          raws.set(c.id, c.body);
        } catch {
          continue;
        }
      }
      if (entries.length > 0 && !heldProse.has(c.id)) heldProse.set(c.id, c.prose as Record<string, DepthProse>);
      now.push(c.id);
    }
    return now;
  };

  const catalog: Catalog = {
    stamp,
    heldCopy,
    adopt,
    teachable: () => teachable.map((c) => ({ id: c.id, name: c.name, layer: c.layer!, tier: c.tier!, criteria: (c.criteria ?? []).map((x) => ({ id: x.id })) })),
    topics: () =>
      all
        .filter((c) => c.kind === 'topic' && !sampleOnly(c.id))
        .map((c) => ({ id: c.id, name: c.name, what_it_is: c.what_it_is ?? '', what_to_ask: [...(c.what_to_ask ?? [])], links: { works_with: [...c.links.works_with] } })),
    index: () => index,
    order: () => ({ ...order, habits: [...order.habits] }),
    seeds: (level) => [...scenarios.values()].filter((s) => s.level === level && offered(s)),
    scenario(id) {
      const s = scenarios.get(id);
      if (!s) throw new Error(`No scenario with id ${id}`);
      return s;
    },
    name: (id) => cards.get(id)?.name ?? null,
    sampleOnly,
    provenance: (id) => cards.get(id)?.provenance ?? null,
    summary: (id) => {
      const c = cards.get(id);
      return c?.kind === 'habit' ? { one_line: c.one_line ?? '', when_to_use: c.when_to_use?.[0] ?? '' } : null;
    },
    sampleScenario: () => sample,
    sampleContent: () => sampleContent,
    allReviewed: () =>
      all.every((c) => c.provenance.reviewed && (c.links.general_moves ?? []).every((m) => m.reviewed)) && [...scenarios.values()].every((s) => s.reviewed),
    load,
    forScenario: (s) => checkedFor(load, s),
    check: (s) => scenarioProblems(s, cards),
    depth: () => depth,
  };
  return catalog;
}

/**
 * A catalog over a content already loaded whole: for tests and the end-to-end build. Its loads fetch nothing: each is the content
 * itself, which knows the depth statements it was given.
 */
export function catalogOf(content: Content): Catalog {
  const card = (id: string) => {
    try {
      return content.card(id);
    } catch {
      return null;
    }
  };
  const load: Catalog['load'] = async (ids) => {
    const missing = [...new Set(ids)].filter((id) => !card(id));
    if (missing.length > 0) throw new CardLoadError(missing, 'check', `${missing.join(', ')}: not in this content`);
    return content;
  };
  // Everything is held here, so nothing kept on the device is needed: a copy is still made and marked (FNV-1a of the card's
  // JSON), so the path that keeps it runs in tests and the end-to-end build as it does in the app, and adopting holds nothing new.
  const stamp = (id: string): string | null => {
    const c = card(id);
    if (!c) return null;
    let h = 0x811c9dc5;
    for (const ch of JSON.stringify(c)) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
    return h.toString(16).padStart(8, '0');
  };
  return {
    stamp,
    heldCopy: (id) => {
      const mark = stamp(id);
      return mark === null ? null : { id, stamp: mark, body: card(id), prose: null };
    },
    adopt: (copies) => copies.filter((c) => stamp(c.id) !== null && c.stamp === stamp(c.id)).map((c) => c.id),
    teachable: () => content.teachable(),
    topics: () => content.topics(),
    index: () => content.index(),
    order: () => content.order(),
    seeds: (level) => content.seeds(level),
    scenario: (id) => content.scenario(id),
    name: (id) => card(id)?.name ?? null,
    sampleOnly: (id) => content.sampleOnly(id),
    provenance: (id) => card(id)?.provenance ?? null,
    summary: (id) => {
      const c = card(id);
      return c?.kind === 'habit' ? { one_line: c.one_line, when_to_use: c.when_to_use[0] ?? '' } : null;
    },
    sampleScenario: () => content.sampleScenario(),
    sampleContent: () => content,
    allReviewed: () => content.allReviewed(),
    load,
    forScenario: (s) => checkedFor(load, s),
    check: (s) => content.check(s),
    depth: () => content.depth(),
  };
}
