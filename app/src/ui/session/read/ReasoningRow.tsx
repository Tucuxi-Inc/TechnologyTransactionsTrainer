import { useId, useState } from 'react';
import type { Criterion, HabitCard, Point } from '@/content/schema';

/**
 * A collapsed row, offered once the point has closed: what the point practices, the scenario's own
 * answer (`answer`: not on the learner's own scenario, which has none), and the card's key ideas and pitfalls. Nothing of it is in the page until it is opened.
 * `less`: on a point where less was the call, its reveal (lessReveal) stands as the scenario's answer (whose call it is shows
 * under the ladder, never here), and the card's pitfalls, which tell the learner to do the full habit, are left out.
 */
export function ReasoningRow({
  card,
  criterion,
  spec,
  answer = true,
  less,
}: {
  card: HabitCard;
  criterion: Criterion;
  spec: Point;
  answer?: boolean;
  less?: { reveal: string };
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const head = 'mb-0.5 text-sm font-bold';
  return (
    <div className="rounded-lg border" style={{ borderColor: 'var(--line)' }}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left text-sm font-semibold"
        style={{ color: 'var(--accent)' }}
      >
        The reasoning behind this question
        <span aria-hidden="true">{open ? 'Hide' : 'Show'}</span>
      </button>
      <div id={id}>
        {open && (
          <div className="grid gap-3 px-3.5 pb-3">
            <div>
              <h4 className={head}>What this point practices</h4>
              <p className="max-w-prose">{criterion.statement}</p>
            </div>
            {answer && (
              <div>
                <h4 className={head}>The scenario's answer</h4>
                {less ? (
                  <p className="max-w-prose whitespace-pre-line">{less.reveal}</p>
                ) : (
                  <p className="max-w-prose">{spec.reveal}</p>
                )}
              </div>
            )}
            {card.key_ideas.length > 0 && (
              <div>
                <h4 className={head}>Key ideas</h4>
                <ul className="grid max-w-prose list-disc gap-1 pl-5">
                  {card.key_ideas.map((k) => (
                    <li key={k}>{k}</li>
                  ))}
                </ul>
              </div>
            )}
            {!less && card.pitfalls.length > 0 && (
              <div>
                <h4 className={head}>Pitfalls</h4>
                <ul className="grid max-w-prose gap-2">
                  {card.pitfalls.map((p, i) => (
                    <li key={i}>
                      <span className="block font-semibold">{p.sign}</span>
                      <span className="block">{p.remedy}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
