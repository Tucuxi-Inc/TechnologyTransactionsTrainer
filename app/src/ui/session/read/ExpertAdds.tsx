import { useId } from 'react';
import { sourceLine } from '@/content/provenance';
import type { Criterion, HabitCard } from '@/content/schema';

/** The target criterion's teaching text, from the habit card and never from the model, with its source. */
export function ExpertAdds({ card, criterion }: { card: HabitCard; criterion: Criterion }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="rounded-lg border px-3.5 py-3" style={{ background: 'var(--margin)', borderColor: 'var(--line)', color: 'var(--ink)' }}>
      <h4 id={id} className="mb-1 text-sm font-bold">
        What an expert adds
      </h4>
      <p className="max-w-prose">{criterion.reasoning}</p>
      <p className="mt-1.5 text-sm" style={{ color: 'var(--muted)' }}>
        {sourceLine(card)}
      </p>
    </section>
  );
}
