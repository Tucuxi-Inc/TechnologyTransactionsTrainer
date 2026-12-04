import type { ReactNode } from 'react';
import type { PointView } from './view';

const MARK = {
  background: 'color-mix(in srgb, var(--accent) 14%, var(--sheet))',
  color: 'var(--ink)',
  textDecorationLine: 'underline',
  textDecorationColor: 'var(--accent)',
  textDecorationThickness: '2px',
  textUnderlineOffset: '3px',
};
const NUMBER = { background: 'var(--accent)', color: 'var(--sheet)' };

/**
 * One typed answer, as the learner wrote it, with each phrase that earned a tick marked and
 * followed by its number(s) as text: the marks never rely on colour alone.
 */
export function MarkedAnswer({
  text,
  index,
  marks,
  arrive,
}: {
  text: string;
  /** Which answer this is, as an index into answersOn(point). */
  index: number;
  marks: PointView['marks'];
  arrive?: boolean;
}) {
  const parts: ReactNode[] = [];
  let at = 0;
  marks
    .filter((m) => m.answer === index)
    .forEach((m, i) => {
      if (m.start > at) parts.push(text.slice(at, m.start));
      parts.push(
        <mark key={`m${i}`} style={MARK}>
          {text.slice(m.start, m.end)}
        </mark>,
        <span key={`n${i}`} className="mx-0.5 inline-block rounded-full px-1.5 text-[11px] leading-[17px] font-bold align-[2px]" style={NUMBER}>
          {m.numbers.join(', ')}
        </span>,
      );
      at = m.end;
    });
  if (at < text.length) parts.push(text.slice(at));

  return (
    <div className={`mb-4 max-w-prose${arrive ? ' arrive' : ''}`} style={{ fontFamily: 'var(--font-ui)' }}>
      <div className="text-xs font-bold" style={{ color: 'var(--muted)' }}>
        You
      </div>
      <p data-speaker="learner" className="w-fit rounded-xl rounded-bl px-3 py-2 leading-7 whitespace-pre-line" style={{ background: 'var(--bubble)' }}>
        {parts}
      </p>
    </div>
  );
}
