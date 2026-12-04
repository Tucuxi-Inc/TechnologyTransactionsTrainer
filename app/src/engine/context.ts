import { CONTEXT_POLES } from '@/content/context-poles';
import type { Context, Dimension, Tag } from '@/content/context-poles';
import { clearsBreach, depthEntriesOf, outranks } from '@/content/depth';
import type { DepthEntry, DepthIndex } from '@/content/depth';
import type { Scenario } from '@/content/schema';
import type { Target } from '@/engine/picker';

/**
 * A context: a pole for each of eight dimensions, the facts a situation is written in. The code here draws one so that
 * the statements the picker chose are true of it and the statements that would outrank them are not. Nothing here calls
 * a model or reads the clock; the only draw is one call of the caller's `rng`.
 */

const DIMENSIONS = Object.keys(CONTEXT_POLES) as Dimension[];

/** All 576 contexts, in a fixed order (the first dimension varies slowest, each dimension's poles in list order); a fresh array each call. */
export function allContexts(): Context[] {
  let out: Partial<Context>[] = [{}];
  for (const d of DIMENSIONS) out = out.flatMap((c) => CONTEXT_POLES[d].map((pole) => ({ ...c, [d]: pole })));
  return out as Context[];
}

/** True when every tag's pole is the context's. A statement with no tag is never matched. */
export function holds(tags: readonly Tag[], c: Context): boolean {
  return tags.length > 0 && tags.every((t) => c[t.dimension] === t.pole);
}

/** What each pole says, one plain circumstance of a company in a deal (never a consequence, never an instruction). */
export const CONTEXT_SAYS: { [D in Dimension]: Record<(typeof CONTEXT_POLES)[D][number], string> } = {
  stakes: {
    low: 'Little rides on this for the company: the amount at stake and the exposure are small.',
    high: 'A great deal rides on this for the company: the amount at stake and the exposure are large.',
  },
  complexity: {
    low: 'The matter is simple: few parties, few moving parts, and terms that are easy to follow.',
    high: 'The matter is complex: several parties and many moving parts, with terms that depend on one another.',
  },
  reversibility: {
    easy: 'The company can change this later at little cost if it needs to.',
    hard: 'Once this is agreed, the company cannot change it later without great cost, if at all.',
  },
  time: {
    short: 'The company has very little time: an answer is needed within days.',
    ample: 'The company has plenty of time: nothing calls for an answer soon.',
  },
  leverage: {
    ours_weak: 'The other side holds the leverage: the company needs this more than they do.',
    even: 'Neither side holds the leverage: each needs this deal about as much as the other does.',
    ours_strong: 'The company holds the leverage: the other side needs this more than the company does.',
  },
  resources: {
    scarce: 'The company has few people and little budget to give this matter.',
    ample: 'The company has the people and the budget to give this matter real attention.',
  },
  relationship: {
    one_off: 'This is a one-time deal, and the company does not expect to deal with the other side again.',
    ongoing: 'The other side is a continuing partner, and the two expect to deal with each other for years.',
  },
  watching: {
    unwatched: 'Nobody outside the deal is watching what the company is asked to do here.',
    in_line: 'What the company is asked to do here is watched, and it is in line with what others do.',
    outlier: 'What the company is asked to do here is watched, and it would make the company an outlier that those watching would notice.',
  },
};

/**
 * The pole a fact turns to when one fact of a situation is changed: the other of two; for leverage, `even`, and `even` to
 * `ours_strong`; for who is watching, `outlier`, and `outlier` to `in_line`. The changed fact of a session with a "do less" point
 * (variantOf), and the look-alike after it (flipOf), turn a fact by this same rule.
 */
const TURNED: { [D in Dimension]: (pole: Context[D]) => Context[D] } = {
  stakes: (p) => (p === 'low' ? 'high' : 'low'),
  complexity: (p) => (p === 'low' ? 'high' : 'low'),
  reversibility: (p) => (p === 'easy' ? 'hard' : 'easy'),
  time: (p) => (p === 'short' ? 'ample' : 'short'),
  leverage: (p) => (p === 'even' ? 'ours_strong' : 'even'),
  resources: (p) => (p === 'scarce' ? 'ample' : 'scarce'),
  relationship: (p) => (p === 'one_off' ? 'ongoing' : 'one_off'),
  watching: (p) => (p === 'outlier' ? 'in_line' : 'outlier'),
};
export const turned = <D extends Dimension>(dimension: D, pole: Context[D]): Context[D] => TURNED[dimension](pole);

const his = (e: DepthEntry) => e.call !== 'model';

/**
 * The pole a fact turns to for a habit, when the situation is `base` and the fact is the tag's: the pole of the tag's dimension,
 * other than the tag's own, that a tag of a statement in full of the habit names, where every other tag of that statement holds in
 * `base`. His statements (the expert's, or a model's he confirmed) come before a model's, in index order within each. When no
 * statement names one, `turned`. A dimension of two poles turns to its other pole in every case. The one function that sets the
 * changed fact of a session with a "do less" point (variantOf) and the fact its look-alike turns (flipOf).
 */
export function turnedFor<D extends Dimension>(entries: readonly DepthEntry[], base: Context, tag: { dimension: D; pole: Context[D] }): Context[D] {
  const named = (e: DepthEntry): Context[D] | null => {
    if (e.level !== 'full') return null;
    for (const [i, t] of e.tags.entries()) {
      if (t.dimension !== tag.dimension || t.pole === tag.pole || !(CONTEXT_POLES[tag.dimension] as readonly string[]).includes(t.pole)) continue;
      if (e.tags.every((o, j) => j === i || base[o.dimension] === o.pole)) return t.pole as Context[D];
    }
    return null;
  };
  const found = entries.filter((e) => his(e)).map(named).find((p) => p !== null) ?? entries.filter((e) => !his(e)).map(named).find((p) => p !== null);
  return found ?? turned(tag.dimension, tag.pole);
}

/** The sizing the context implies on the four dimensions a scenario's sizing shares with it. */
export function sizingOf(c: Context): Scenario['sizing'] {
  return {
    stakes: c.stakes === 'high' ? 3 : 1,
    complexity: c.complexity === 'high' ? 3 : 1,
    reversibility: c.reversibility === 'hard' ? 3 : 1,
    time: c.time === 'short' ? 3 : 1,
  };
}

/**
 * Breaches of rule (ii): a statement of his that takes the habit less than in full and is true here, on a point done in full,
 * unless an in-full statement of his that is true here holds the other's tags inside its own and has at least one more
 * (`clearsBreach`). A model's in-full statement never clears one; equal tags clear nothing (the one that does less governs); an
 * in-full statement with more tags that does not hold the other's inside its own clears nothing, on purpose: two statements on
 * different facts pull apart. This differs from the chosen side (`outranks`: a chosen statement that does less is contradicted by
 * any statement of another level that outranks it, his before a model's, then more tags), because here the in-full statement was
 * written knowing the other circumstance holds, while two statements on different facts pull apart and which wins is the
 * expert's judgement, not a count.
 */
export function breachesOfFull(entries: readonly DepthEntry[], c: Context): number {
  const fulls = entries.filter((e) => e.level === 'full' && his(e) && holds(e.tags, c));
  return entries.filter((e) => (e.level === 'lightly' || e.level === 'none') && his(e) && holds(e.tags, c) && !fulls.some((f) => clearsBreach(f, e))).length;
}

/**
 * Whether a context contradicts a habit pressed in full: rule (ii) breached at least once (`breachesOfFull`). The one definition,
 * the context solver's own, that a flipped look-alike's context and its companions are held to.
 */
export const contradictsFull = (entries: readonly DepthEntry[], c: Context): boolean => breachesOfFull(entries, c) > 0;

/** Breaches of rule (i): another level's statement that outranks the one chosen and is true here. */
function breachesOfChosen(entries: readonly DepthEntry[], chosen: DepthEntry, c: Context): number {
  return entries.filter((e) => e.id !== chosen.id && e.level !== chosen.level && outranks(e, chosen) && holds(e.tags, c)).length;
}

/**
 * A context in which the chosen statements are true. Candidates: the contexts in which every `fixed` fact holds and each
 * tag of each target's own statement holds (a statement with no tag asks nothing). Among them, the fewest breaches: for a
 * target with a statement, another statement of its habit at a different level that outranks it and is true here; for a
 * target without, a statement of his that does less than the whole habit and is true here. One of the best is drawn with
 * a single call of `rng`. When no candidate is left, `conflicts` is Infinity and the context is drawn the same way with the
 * statements' own tags ignored, so a caller always gets a lawful context.
 */
export function contextFor(a: { depth: DepthIndex; targets: Target[]; fixed?: Partial<Context>; rng: () => number }): { context: Context; conflicts: number } {
  const fixedHolds = (c: Context) => DIMENSIONS.every((d) => a.fixed?.[d] === undefined || c[d] === a.fixed[d]);
  const all = allContexts();
  const fixedOnly = all.filter(fixedHolds);
  // A `fixed` no context satisfies (a pole that is not its dimension's) is ignored too, so a lawful context always comes back.
  const base = fixedOnly.length > 0 ? fixedOnly : all;
  const needsHold = (c: Context) => a.targets.every((t) => (t.depth?.tags ?? []).every((tag) => c[tag.dimension] === tag.pole));
  const together = base.filter(needsHold);
  const candidates = together.length > 0 ? together : base;
  const ignoreStatements = together.length === 0 || fixedOnly.length === 0;

  const breaches = (c: Context): number => {
    let n = 0;
    for (const t of a.targets) {
      const entries = depthEntriesOf(a.depth, t.habit);
      if (t.depth === undefined || ignoreStatements) {
        n += breachesOfFull(entries, c);
        continue;
      }
      const d = t.depth;
      // The level is the target's own; the index entry only names the statement to leave out and gives its call and tags.
      const level = d.level === 'lightly' ? 'lightly' : 'none';
      const found = entries.find((e) => e.id === d.statement);
      const chosen: DepthEntry = { ...(found ?? { id: d.statement, tags: d.tags, call: d.call, detail: d.detail, placed: d.placed, ...(d.placedConfirmed ? { placedConfirmed: true as const } : {}) }), level };
      n += breachesOfChosen(entries, chosen, c);
    }
    return n;
  };

  const scored = candidates.map((c) => ({ c, n: breaches(c) }));
  const fewest = Math.min(...scored.map((s) => s.n));
  const best = scored.filter((s) => s.n === fewest);
  const pick = best[Math.min(best.length - 1, Math.floor(a.rng() * best.length))];
  return { context: pick.c, conflicts: ignoreStatements ? Infinity : fewest };
}
