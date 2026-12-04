import { Children, useId, type ReactNode } from 'react';
import type { HabitCard, Point } from '@/content/schema';
import { ABOVE_LADDER, LESS_LEVELS, lessReveal } from '@/engine/less-point';
import { Checklist } from './Checklist';
import { ExpertAdds } from './ExpertAdds';
import { Ladder } from './Ladder';
import { ReasoningRow } from './ReasoningRow';
import type { PointView } from './view';

export const STANDING_ONE = "This is the AI mentor's reading of your answer.";
export const STANDING_MANY = "This is the AI mentor's reading of your answers.";

/**
 * The mentor's read of a point: its count, the checklist, whatever sections the stage adds beneath
 * it, and the standing line. Once the point is closed (a pressed point closes when the press is
 * answered), and given its habit card, it adds the ladder and what an expert adds (teaching depth
 * only; the latter for a credited point, since a reveal already said it) and the reasoning row
 * (teaching depth only: at map depth the read is the checklist alone). `reasoning={false}` leaves
 * the reasoning row out (the first-run sample keeps its first minute short); `standing` replaces
 * the standing line; `generated`, when given, is said under it. `name` replaces
 * the region's accessible name (its heading by default), so a page holding several reads can tell
 * them apart; the visible heading stays the same.
 * Its own live announcements are off: the stage announces the count.
 */
export function ReadCard({
  view,
  card,
  spec,
  fresh,
  reasoning = true,
  standing,
  name,
  settling = false,
  generated,
  own = false,
  children,
}: {
  view: PointView;
  card?: HabitCard;
  spec?: Point;
  fresh?: ReadonlySet<string>;
  reasoning?: boolean;
  /** Replaces the default standing line (the first-run sample's read is scripted, not the AI's). */
  standing?: string;
  /** The region's accessible name, when it must say more than the heading. */
  name?: string;
  /**
   * The read is a preview while its acknowledgement streams: only what will not change shows (the
   * count, the checklist, the stage's sections). The closing sections and the standing line come
   * with the stored state, below what is already there.
   */
  settling?: boolean;
  /**
   * A line said under the standing line: the session passes `sayAgainLine`, which is OWN_LINE on the learner's own scenario and nothing
   * on a written one, whose line is said once on the screen, under the title (Task 20).
   */
  generated?: string | null;
  /**
   * On the learner's own scenario: there is no scenario's answer, so the reasoning row leaves that section out; the
   * card's reasoning (What an expert adds) is the only answer shown; and no ladder is drawn. `generated` then carries OWN_LINE.
   */
  own?: boolean;
  children?: ReactNode;
}) {
  const id = useId();
  const closedCard = view.closed && !settling ? card : undefined;
  const teaching = closedCard?.depth === 'teaching';
  const criterion = closedCard && spec ? closedCard.criteria.find((c) => c.id === spec.target) : undefined;
  // A closed point where less was the call (view.less is null while a point is open): closed on the whole habit, the one
  // sentence above the card's ladder; the call found, the call's own ladder; on every close, no "What an expert adds", and
  // whose call it is under the ladder's reason, and the reveal of the call in the reasoning row.
  const less = view.less !== null && spec?.depth ? view.less : null;
  const callFound = less !== null && !less.wholeOnly && view.credited;
  const sections = [
    ...Children.toArray(children),
    // On the learner's own scenario no answer is placed on a rung (the lead, 2026-11-23: "No rung, reasoning only"), so no
    // ladder is drawn, whatever a session stored before then holds; the checklist and the card's reasoning stay.
    closedCard && teaching && !own && (
      <Ladder
        key="ladder"
        levels={callFound ? LESS_LEVELS[less.level] : closedCard.levels}
        placement={view.placement}
        reason={view.reason}
        above={less?.wholeOnly ? ABOVE_LADDER[less.level] : null}
        source={less?.source ?? null}
      />
    ),
    closedCard && teaching && view.credited && criterion && less === null && <ExpertAdds key="adds" card={closedCard} criterion={criterion} />,
    closedCard && teaching && reasoning && spec && criterion && (
      <ReasoningRow
        key="reasoning"
        card={closedCard}
        criterion={criterion}
        spec={spec}
        answer={!own}
        less={less ? { reveal: lessReveal(spec) } : undefined}
      />
    ),
  ].filter(Boolean);
  return (
    <section aria-labelledby={name ? undefined : id} aria-label={name} aria-live="off" className="mb-4 border-t pt-4" style={{ borderColor: 'var(--line)', fontFamily: 'var(--font-ui)' }}>
      <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-3">
        <h3 id={id} className="text-base font-semibold">
          The mentor's read
        </h3>
        <span className="text-sm font-semibold" style={{ color: 'var(--accent)' }}>
          {view.count}
        </span>
      </div>
      <Checklist view={view} fresh={fresh} />
      {sections.length > 0 && <div className="mt-4 grid gap-3.5">{sections}</div>}
      {/* A read of nothing (a point closed with no answer read) has no reading to stand by. */}
      {!view.unread && !settling && (
        <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
          {standing ?? (view.plural ? STANDING_MANY : STANDING_ONE)}
        </p>
      )}
      {/* The checklist and the question are the model's words on such a scenario, read or not. */}
      {generated && !settling && (
        <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
          {generated}
        </p>
      )}
    </section>
  );
}
