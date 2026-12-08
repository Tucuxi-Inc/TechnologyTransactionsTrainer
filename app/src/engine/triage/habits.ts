// Which habits an issue is coached against, and at what depth, from the deal's context (draft triage, Task 8). The lead's own
// statements decide; a model's counts only where none of his holds. Nothing here calls a provider.
import { clearsBreach, depthEntriesOf, type DepthEntry, type DepthIndex, type DepthLevel } from '@/content/depth';
import type { Selection } from '@/content/catalog';
import type { Context, Tag } from '@/content/context-poles';
import { shortlist } from '@/engine/picker';
import type { DraftCall } from './types';

/** The deal's facts as far as they are known. Walk-away is `reversibility`, value is `stakes`, leverage is `leverage`. */
type PartialContext = Partial<Context>;

/** True when every tag's dimension is set in `c` and equal. No tags means false. */
export function holdsIn(tags: readonly Tag[], c: PartialContext): boolean {
  return tags.length > 0 && tags.every((t) => c[t.dimension] === t.pole);
}

export interface HabitPick {
  habit: string;
  level: DepthLevel;
  /** The id of the statement the level comes from; null where none holds. */
  statement: string | null;
}

const his = (e: DepthEntry) => e.call !== 'model';

/** The strongest statement of a list that holds: an in-full one that clears a holding lesser, then a lesser, then any in-full one. */
function strongest(entries: readonly DepthEntry[], c: PartialContext): DepthEntry | null {
  const holding = entries.filter((e) => holdsIn(e.tags, c));
  const lesser = holding.filter((e) => e.level !== 'full');
  const full = holding.filter((e) => e.level === 'full');
  return full.find((f) => lesser.some((l) => clearsBreach(f, l))) ?? lesser[0] ?? full[0] ?? null;
}

/** For each habit with a statement holding in `c`, the level and statement. His statements first; a model's only where none of his holds. */
export function contextHabits(depth: DepthIndex, c: PartialContext): Map<string, HabitPick> {
  const out = new Map<string, HabitPick>();
  for (const habit of Object.keys(depth)) {
    const entries = depthEntriesOf(depth, habit);
    const pick = strongest(entries.filter(his), c) ?? strongest(entries.filter((e) => !his(e)), c);
    if (pick !== null) out.set(habit, { habit, level: pick.level, statement: pick.id });
  }
  return out;
}

/** The top `n` teachable habits for an issue's text, each at its context level (in full, with no statement, where none holds). */
export function habitsForIssue(
  sel: Pick<Selection, 'index' | 'teachable' | 'order' | 'depth'>, c: PartialContext, issueText: string, n = 2,
): HabitPick[] {
  const teachable = new Set(sel.teachable().map((t) => t.id));
  const levels = contextHabits(sel.depth(), c);
  return shortlist(sel, issueText, 12)
    .filter((s) => teachable.has(s.id))
    .slice(0, n)
    .map((s) => levels.get(s.id) ?? { habit: s.id, level: 'full' as const, statement: null });
}

/** How far a call takes its habits. */
export const CALL_LEVEL: Record<DraftCall, DepthLevel> = { fight: 'full', trade: 'lightly', accept: 'none', let_go: 'none' };
