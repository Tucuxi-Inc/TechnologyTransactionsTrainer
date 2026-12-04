import { useId } from 'react';

/**
 * The heading over an own session's acknowledgement (ruling T26-l; a draft for the lead): on the learner's real matter
 * "What you got right" reads as a verdict no one has made.
 */
export const OWN_GOT_RIGHT_HEADING = 'Where it showed';

/**
 * The mentor's acknowledgement, in the mentor's voice: the one part of the read set on the lantern. `own`: a session on
 * the learner's own scenario, whose heading is OWN_GOT_RIGHT_HEADING.
 */
export function GotRight({ texts, own = false }: { texts: string[]; own?: boolean }) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="rounded px-3 py-2"
      style={{ background: 'color-mix(in srgb, var(--lantern) 22%, var(--sheet))', color: 'var(--ink)' }}
    >
      <h4 id={id} className="mb-1 text-sm font-bold" style={{ fontFamily: 'var(--font-ui)' }}>
        {own ? OWN_GOT_RIGHT_HEADING : 'What you got right'}
      </h4>
      {texts.map((t, i) => (
        <p key={i} data-speaker="mentor" className="mb-1 max-w-prose text-lg last:mb-0" style={{ fontFamily: 'var(--font-voice)' }}>
          {t}
        </p>
      ))}
    </section>
  );
}
