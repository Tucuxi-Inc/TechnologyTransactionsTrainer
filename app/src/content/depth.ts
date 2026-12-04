// The depth statements as the app holds them at run time: a small index the build serves, packed, with the card index (ids,
// tags, whose call; no text), unpacked once here; and the prose of one habit's statements, which the build makes its own
// chunk, fetched with the session that uses that habit. Of the orchestration module, type imports only (the closed lists come
// from context-poles.ts, which imports nothing), so the orchestration schema and check stay out of the browser (the build
// side is orchestration-index.ts; scripts/check-bundle.mjs fails a dist/ that holds the schema's own words).
import { CONTEXT_POLES, INSTEAD } from './context-poles.ts';
import type { Context, Dimension, Instead, Tag } from './context-poles.ts';
import type { CallFrom } from './orchestration.ts';

export type { Instead, Tag } from './context-poles.ts';
export type { CallFrom } from './orchestration.ts';

/** Whose words a statement's detail is: the expert's, a model's that the expert confirmed (his confirmation covers the whole statement), or a model's not reviewed. */
export type DetailFrom = 'expert' | 'confirmed' | 'model';

/** How far a habit is taken: in full, lightly, or not at all ('none': whatever is done instead). */
export type DepthLevel = 'full' | 'lightly' | 'none';

/** One depth statement, without its words. `instead`: on a 'none' entry only. */
export interface DepthEntry {
  id: string;
  level: DepthLevel;
  instead?: Instead;
  tags: readonly Tag[];
  /** Whose call the statement is. */
  call: CallFrom;
  /**
   * Whose words the statement's detail is (`does`; what is given up and what to watch). 'confirmed' when the call is a model's the
   * expert confirmed (his confirmation covers the whole statement), or when it is his own and he confirmed a model's detail. On an
   * in-full statement, which has no detail of its own: whose the statement is.
   */
  detail: DetailFrom;
  /** True when a model matched the expert's statement to this habit. */
  placed: boolean;
  /** Set only where it is so, and only on a placed statement: the expert confirmed that the model's placement belongs on this habit. */
  placedConfirmed?: true;
  /** Set only where it is so: the call's statement was reworded at review before it was confirmed. */
  reworded?: true;
  /** Set only where it is so: the expert reworded a model's detail on his own statement before confirming it. */
  detailReworded?: true;
  /**
   * Set only where it is so, and only on a 'none' statement whose `instead` is `accept`: the file marks that the statement still
   * keeps something to do (a reading of its own words, whoever made it). Absent means it takes the matter as offered.
   */
  keepsAnAsk?: true;
}

/** By habit card id, in file order (in full, then lightly, then not at all). A habit with no entry is absent. */
export type DepthIndex = Readonly<Record<string, readonly DepthEntry[]>>;

/** A statement's words, by its level: 'full' holds `when` only; 'lightly' adds `does`; 'none' adds the four fields of what is done instead. */
export interface DepthProse {
  when: string;
  does?: string;
  instead?: Instead;
  insteadSays?: string;
  givesUp?: string;
  noteForLater?: string;
  /**
   * The lead's own notes on the statement, at any level: his paragraphs in his order, exactly as the file holds them. Absent when
   * he wrote none. Shown to the learner at Reflect (`expertNotes`) and never put into anything a model is sent.
   */
  expertNote?: readonly string[];
}

/** By habit card id, then statement id. */
export type DepthProseByHabit = Readonly<Record<string, Readonly<Record<string, DepthProse>>>>;

/** The kinds of a point where the habit is not done in full: lightly, or by what is done instead. */
export type PointKind = 'lightly' | 'concede' | 'go_ahead' | 'defer' | 'hold' | 'escalate';

/** The moves each kind of 'none' point is made of. 'comply', 'walk_away' and 'other' belong to no kind, so make no point. */
export const MOVES: Record<Exclude<PointKind, 'lightly'>, readonly Instead[]> = {
  concede: ['accept', 'sign', 'do_not_raise', 'trade'],
  go_ahead: ['proceed'],
  defer: ['defer'],
  hold: ['hold_firm'],
  escalate: ['escalate', 'flag_and_proceed'],
};

/** What is done in place of a habit that counts as conceding a point (a point of kind 'concede'). */
export const CONCESSIONS: readonly Instead[] = MOVES.concede;

/** The kind of point a statement makes: none for one in full, 'lightly' for lightly, and for a 'none' the kind whose moves hold its `instead`, else none. */
export function kindOf(entry: Pick<DepthEntry, 'level' | 'instead'>): PointKind | null {
  if (entry.level === 'lightly') return 'lightly';
  if (entry.level !== 'none' || entry.instead === undefined) return null;
  const move = entry.instead;
  const kinds = Object.keys(MOVES) as Exclude<PointKind, 'lightly'>[];
  return kinds.find((k) => MOVES[k].includes(move)) ?? null;
}

/**
 * Whether a statement still keeps something to do, so that doing none of it and letting the matter go entirely is not the call it
 * makes. The one rule, used wherever the app treats such a statement differently (the writer's line for the key notice and the
 * reader's extra entry): true for every 'lightly' (something of the habit is still done, not always an ask); for a 'none' statement
 * whose `instead` is `trade` (something is given for what is taken); for one whose `instead` is `accept` only where the file marks
 * that it keeps an ask (`keepsAnAsk`; absent means it takes the matter as offered). False for `sign`, `do_not_raise`, every other
 * move, and a statement in full. Takes a statement as the index holds it (level 'lightly' | 'none') or as a stored point's depth
 * holds it (level the kind: 'lightly' or a kind of 'none' statement, with its `instead`).
 */
export function keepsSomething(s: { level: string; instead?: Instead; keepsAnAsk?: true }): boolean {
  if (s.level === 'lightly') return true;
  if (s.instead === 'trade') return true;
  return s.instead === 'accept' && s.keepsAnAsk === true;
}

/**
 * Whether the call is to take the other side's terms and ask nothing of them: a statement of the kind concede (a "not at all" statement
 * whose move is `sign`, `do_not_raise`, or `accept` without the mark that it keeps an ask) and no other. Not `keepsSomething` read the other
 * way round: that is false for go_ahead, defer, hold and escalate too, where something is still done or someone is still asked (an escalate
 * asks the risk's owner to decide), and the sentence "nothing is asked for" is about asks made of the other side. Takes the same shape.
 */
export function asksNothingOfTheOtherSide(s: { level: string; instead?: Instead; keepsAnAsk?: true }): boolean {
  return s.level === 'concede' && !keepsSomething(s);
}

/** The entries a point may be made of: every 'lightly'; a 'none' whose call is not a model's and which has a kind. */
export function usable(entries: readonly DepthEntry[]): DepthEntry[] {
  return entries.filter((e) => e.level === 'lightly' || (e.level === 'none' && e.call !== 'model' && kindOf(e) !== null));
}

/**
 * The statement in full that holds in this context, the reason a point is pressed in full: the first whose tags all hold,
 * his (expert or confirmed) before a model's, in index order within each. A statement with no tag never holds.
 */
export function fullBasis(entries: readonly DepthEntry[], c: Context): DepthEntry | null {
  const holdsHere = (e: DepthEntry) => e.tags.length > 0 && e.tags.every((t) => c[t.dimension] === t.pole);
  // Where an in-full statement clears a breach here (`clearsBreach`), it is the reason the point is pressed in full: the first such, in index order.
  const clearing = entries.find((e) => e.level === 'full' && holdsHere(e) && entries.some((l) => (l.level === 'lightly' || l.level === 'none') && l.call !== 'model' && holdsHere(l) && clearsBreach(e, l)));
  if (clearing) return clearing;
  const full = entries.filter((e) => e.level === 'full' && holdsHere(e));
  return full.find((e) => e.call !== 'model') ?? full[0] ?? null;
}

/**
 * Whether the neutral question may be asked as a decoy on a point pressed in full in context `c` (hands-on finding (k); the design
 * session's ruling A+B, 2026-12-03). Its close says flatly that the point was worth pressing in full, with `fullBasis`'s statement as
 * the reason, so it is asked only where nothing in the scenario pulls the other way:
 * (A) no statement of his (expert or confirmed) that does less, lightly or not at all, holds here, whether or not an in-full
 *     statement clears it under rule (ii): where his statements pull both ways the verdict is not asserted;
 * (B) in a flipped look-alike (`flip`), the reason names the turned fact at its turned pole, so the verdict follows the scenario's
 *     stated position. No reason at all fails B.
 * A model's statement doing less does not stop it (rule (ii) does not count one either). Which depth a point gets is not touched.
 */
export function decoyFits(entries: readonly DepthEntry[], c: Context, flip?: { dimension: Tag['dimension']; to: string }): boolean {
  const holdsHere = (e: DepthEntry) => e.tags.length > 0 && e.tags.every((t) => c[t.dimension] === t.pole);
  if (entries.some((e) => (e.level === 'lightly' || e.level === 'none') && e.call !== 'model' && holdsHere(e))) return false;
  if (flip === undefined) return true;
  const basis = fullBasis(entries, c);
  return basis !== null && basis.tags.some((t) => t.dimension === flip.dimension && t.pole === flip.to);
}

/**
 * True when an in-full statement `full` clears the breach that a statement of his `less`, which does less and holds in the same
 * context, would be of a point pressed in full: `full` is his (a model's never clears one), every tag of `less` (same dimension
 * and pole) is a tag of `full`, and `full` has at least one tag more. Equal tags clear nothing, and nor does a `full` with more
 * tags that does not hold `less`'s inside its own. The caller has checked that both hold here; this reads the tags only.
 */
export function clearsBreach(full: DepthEntry, less: DepthEntry): boolean {
  const has = (e: DepthEntry, t: Tag) => e.tags.some((o) => o.dimension === t.dimension && o.pole === t.pole);
  return full.level === 'full' && full.call !== 'model' && less.tags.every((t) => has(full, t)) && full.tags.some((t) => !has(less, t));
}

/**
 * True when `a` is the stronger statement: its call is his (expert or confirmed) and b's a model's; or the same kind of call and a names more tags.
 * That is the rule for the other side of a chosen point: a chosen statement that does less is contradicted by any statement of another level that
 * outranks it, his before a model's, then more tags. The two sides differ from now on (`clearsBreach`): a point in full is cleared only by an
 * in-full statement of his whose tags hold the other's inside them, because there the in-full statement was written knowing the other circumstance
 * holds, while two statements on different facts pull apart, and which wins is the expert's judgement, not a count.
 */
export function outranks(a: DepthEntry, b: DepthEntry): boolean {
  const his = (e: DepthEntry) => e.call !== 'model';
  if (his(a) && !his(b)) return true;
  if (his(a) !== his(b)) return false;
  return a.tags.length > b.tags.length;
}

/** The entries the index holds for a habit; none for an id it does not list (own keys only). */
export const depthEntriesOf = (index: DepthIndex | undefined, habitId: string): readonly DepthEntry[] =>
  index !== undefined && Object.hasOwn(index, habitId) ? index[habitId] : [];

/** The fields a statement's prose must hold, by its level. */
const FIELDS_BY_LEVEL: Record<DepthLevel, readonly (keyof DepthProse)[]> = {
  full: ['when'],
  lightly: ['when', 'does'],
  none: ['when', 'instead', 'insteadSays', 'givesUp', 'noteForLater'],
};

/**
 * A habit's prose as it arrived, checked against the index: an object holding, for each of the habit's statements, the fields
 * its level needs, each a string of words, and on a 'none' statement the `instead` the index names. Problems name the habit;
 * empty when it may be used.
 */
export function proseProblems(habitId: string, entries: readonly DepthEntry[], prose: unknown): string[] {
  if (prose === null || typeof prose !== 'object' || Array.isArray(prose)) return [`depth ${habitId}: the statements fetched are not an object`];
  const out: string[] = [];
  for (const e of entries) {
    const p = Object.hasOwn(prose, e.id) ? (prose as Record<string, unknown>)[e.id] : undefined;
    if (p === null || typeof p !== 'object') {
      out.push(`depth ${habitId}: statement ${e.id} arrived without its words`);
      continue;
    }
    const missing = FIELDS_BY_LEVEL[e.level].find((k) => {
      const v = Object.hasOwn(p, k) ? (p as Record<string, unknown>)[k] : undefined;
      return typeof v !== 'string' || v.trim() === '';
    });
    if (missing !== undefined) out.push(`depth ${habitId}: statement ${e.id} arrived without its ${missing}`);
    else if (e.level === 'none' && (p as DepthProse).instead !== e.instead) out.push(`depth ${habitId}: statement ${e.id} arrived with an instead the index does not name`);
    // The lead's notes, when they came: a list of at least one string of words (the build checked their form in the file).
    const notes = Object.hasOwn(p, 'expertNote') ? (p as Record<string, unknown>).expertNote : undefined;
    if (notes !== undefined && (!Array.isArray(notes) || notes.length === 0 || notes.some((n) => typeof n !== 'string' || n.trim() === '')))
      out.push(`depth ${habitId}: statement ${e.id} arrived with notes that are not a list of words`);
  }
  return out;
}

/**
 * The index as the start-up module carries it: by habit, one list of strings per entry, `[id, level, call, tags, ...flags]`.
 * `level` is 'full', 'lightly' or 'none:<instead>'; `call` is 'expert', 'confirmed' or 'model'; `tags` is each tag as
 * 'dimension:pole', joined by spaces ('' for none). Flags, only where set: 'd:<detail>', the detail is not the call's own ('expert',
 * 'confirmed' or 'model'); 'p', a model placed it; 'r', the call's statement was reworded at review; 'R', the detail was; 'k', the
 * statement ('none:accept' only) is marked as still keeping something to do.
 */
export type PackedDepth = Readonly<Record<string, readonly (readonly string[])[]>>;

const CALLS: readonly CallFrom[] = ['expert', 'confirmed', 'model'];
const DETAILS: readonly DetailFrom[] = ['expert', 'confirmed', 'model'];

/** The packed form of an index (the build writes it; see PackedDepth). */
export function packDepth(index: DepthIndex): PackedDepth {
  const out: Record<string, string[][]> = {};
  for (const habit of Object.keys(index)) {
    out[habit] = index[habit].map((e) => [
      e.id,
      e.level === 'none' ? `none:${e.instead}` : e.level,
      e.call,
      e.tags.map((t) => `${t.dimension}:${t.pole}`).join(' '),
      ...(e.detail !== e.call ? [`d:${e.detail}`] : []),
      ...(e.placed ? ['p'] : []),
      ...(e.placed && e.placedConfirmed === true ? ['P'] : []),
      ...(e.reworded === true ? ['r'] : []),
      ...(e.detailReworded === true ? ['R'] : []),
      ...(e.keepsAnAsk === true ? ['k'] : []),
    ]);
  }
  return out;
}

/** The index from its packed form, once at start. Anything it does not know (a level, a tag, a call, a flag) is refused: it throws, never guesses. */
export function unpackDepth(packed: unknown): DepthIndex {
  const refuse = (why: string): never => {
    throw new Error(`the depth index cannot be read: ${why}`);
  };
  if (packed === null || typeof packed !== 'object' || Array.isArray(packed)) refuse('it is not an object');
  const out: Record<string, DepthEntry[]> = {};
  for (const [habit, list] of Object.entries(packed as Record<string, unknown>)) {
    if (!Array.isArray(list)) refuse(`${habit} holds no list`);
    out[habit] = (list as unknown[]).map((raw, i) => {
      const at = `${habit}[${i}]`;
      if (!Array.isArray(raw) || raw.length < 4 || raw.some((x) => typeof x !== 'string')) return refuse(`${at} is not a list of strings`);
      const [id, level, call, tags, ...flags] = raw as string[];
      if (id === '') refuse(`${at} has an empty id`);
      if (!(CALLS as readonly string[]).includes(call)) refuse(`${at} has the unknown call "${call}"`);
      const entry: DepthEntry = { id, level: 'full', tags: [], call: call as CallFrom, detail: call as CallFrom, placed: false };
      if (level === 'full' || level === 'lightly') entry.level = level;
      else if (level.startsWith('none:') && (INSTEAD as readonly string[]).includes(level.slice(5))) {
        entry.level = 'none';
        entry.instead = level.slice(5) as Instead;
      } else refuse(`${at} has the unknown level "${level}"`);
      entry.tags = tags === '' ? [] : tags.split(' ').map((t) => {
        const [dimension, pole, extra] = t.split(':');
        const poles = Object.hasOwn(CONTEXT_POLES, dimension) ? (CONTEXT_POLES[dimension as Dimension] as readonly string[]) : null;
        if (extra !== undefined || poles === null || !poles.includes(pole)) return refuse(`${at} has the unknown tag "${t}"`);
        return { dimension, pole } as Tag;
      });
      let placedConfirmed = false;
      for (const f of flags) {
        if (f.startsWith('d:') && (DETAILS as readonly string[]).includes(f.slice(2))) {
          // A confirmed call has a confirmed detail, so it is never packed with one; packing writes it only where the detail is not the call's own (a model's statement may carry the expert's detail in the index).
          if (entry.call === 'confirmed') refuse(`${at} has a detail flag "${f}" beside a confirmed call, whose detail is always confirmed`);
          if (entry.call === 'model' && f === 'd:confirmed') refuse(`${at} has a confirmed detail beside a model's call, which never has one`);
          entry.detail = f.slice(2) as DetailFrom;
        }
        else if (f === 'p') entry.placed = true;
        else if (f === 'P') placedConfirmed = true;
        else if (f === 'r') entry.reworded = true;
        else if (f === 'R') entry.detailReworded = true;
        else if (f === 'k') {
          if (level !== 'none:accept') refuse(`${at} has the flag "k" on a statement that is not an accepting one`);
          entry.keepsAnAsk = true;
        } else refuse(`${at} has the unknown flag "${f}"`);
      }
      if (placedConfirmed) {
        if (!entry.placed) refuse(`${at} has the flag "P" on a statement that is not placed`);
        entry.placedConfirmed = true;
      }
      // The same key order as the build's entries, so an unpacked entry equals the original exactly.
      const { id: entryId, level: entryLevel, instead, ...rest } = entry;
      return entry.level === 'none' ? { id: entryId, level: entryLevel, instead, ...rest } : { id: entryId, level: entryLevel, ...rest };
    });
  }
  return out;
}
