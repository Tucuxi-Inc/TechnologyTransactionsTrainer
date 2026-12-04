import { useId } from 'react';
import type { HabitCard, Rung } from '@/content/schema';
import { OPEN_TO_PRACTICE, RUNG_NAME } from '@/engine/ladder';

const LADDER_HEADING = 'Where this answer sits for this habit';
const RUNGS: Rung[] = ['novice', 'competent', 'expert'];

/**
 * The habit card's three levels in its own words (or the levels it is given), the rung this answer sits on marked and
 * announced as current. It speaks of this answer, never of the learner. Unplaced, no rung is marked. `above`: one sentence
 * set above the levels, after the heading and before the list, so it is read in order, once. `source`: whose call it is, one
 * muted line under the reason, seen without opening anything.
 */
export function Ladder({
  levels,
  placement,
  reason,
  above = null,
  source = null,
}: {
  levels: HabitCard['levels'];
  placement: Rung | null;
  reason: string | null;
  above?: string | null;
  source?: string | null;
}) {
  const id = useId();
  return (
    <div>
      <h4 id={id} className="mb-2 text-sm font-bold">
        {LADDER_HEADING}
      </h4>
      {above !== null && (
        <p className="mb-2 max-w-prose text-sm">
          {above}
        </p>
      )}
      <ol aria-labelledby={id} className="grid overflow-hidden rounded-lg border sm:grid-cols-3" style={{ borderColor: 'var(--line)' }}>
        {RUNGS.map((rung) => {
          const here = rung === placement;
          return (
            <li
              key={rung}
              aria-current={here ? 'true' : undefined}
              className="border-b px-3 py-2.5 text-sm last:border-b-0 sm:border-b-0 sm:border-r sm:last:border-r-0"
              style={{
                borderColor: 'var(--line)',
                background: here ? 'var(--bubble)' : 'var(--sheet)',
                color: here ? 'var(--ink)' : 'var(--muted)',
                boxShadow: here ? 'inset 0 3px 0 var(--accent)' : undefined,
              }}
            >
              <strong className="block font-semibold" style={{ color: 'var(--ink)' }}>
                {RUNG_NAME[rung]}
                {here && (
                  <span className="ml-2 text-xs font-semibold" style={{ color: 'var(--accent)' }}>
                    This answer
                  </span>
                )}
              </strong>
              {levels[rung]}
            </li>
          );
        })}
      </ol>
      {placement === null && <p className="mt-2 max-w-prose text-sm">{`Not placed. ${OPEN_TO_PRACTICE}.`}</p>}
      {reason !== null && <p className="mt-2 max-w-prose text-sm">{reason}</p>}
      {source !== null && (
        <p className="mt-1 max-w-prose text-sm" style={{ color: 'var(--muted)' }}>
          {source}
        </p>
      )}
    </div>
  );
}
