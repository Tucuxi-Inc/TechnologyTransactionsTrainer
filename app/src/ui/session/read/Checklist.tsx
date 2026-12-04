import { CARRIED_ROW, type PointView } from './view';

const REMAINING: Record<number, string> = {
  1: 'One more thing to find',
  2: 'Two more things to find',
  3: 'Three more things to find',
};

const MARKER = 'mt-0.5 grid h-5 w-5 place-items-center rounded-full text-xs font-bold';
const ROW = 'grid grid-cols-[22px_minmax(0,1fr)] items-start gap-2';

function EmptyMarker() {
  return <span aria-hidden="true" className={MARKER} style={{ border: '1.5px dashed var(--muted)' }} />;
}

/**
 * One row per specific of the point. A tick carries its number and the learner's own words; a tick
 * carried forward from an earlier point carries no number, the learner's earlier words and where they
 * raised it. While the point is open, what is still to find is a count, never a label. On a closed point where less was
 * the call, the whole habit done there is one row more, with the learner's words and no number.
 */
export function Checklist({ view, fresh }: { view: PointView; fresh?: ReadonlySet<string> }) {
  return (
    <ul aria-label="What this answer showed" className="grid gap-2.5">
      {view.rows.map((row) => {
        if (row.kind === 'found' && row.n === undefined) {
          return (
            <li key={`carried-${row.label}`} className={ROW}>
              <span aria-hidden="true" data-carried="" className={`${MARKER}${fresh?.has(row.label) ? ' tick-in' : ''}`} style={{ background: 'var(--accent)' }} />
              <div>
                <strong className="font-semibold">{row.label}</strong>
                <q className="block italic" style={{ color: 'var(--muted)' }}>
                  {row.quote}
                </q>
                <span className="block" style={{ color: 'var(--muted)' }}>
                  {CARRIED_ROW(row.carried.point)}
                </span>
              </div>
            </li>
          );
        }
        if (row.kind === 'found') {
          return (
            <li key={`found-${row.label}`} className={ROW}>
              <span data-n="" className={`${MARKER}${fresh?.has(row.label) ? ' tick-in' : ''}`} style={{ background: 'var(--accent)', color: 'var(--sheet)' }}>
                {row.n}
              </span>
              <div>
                <strong className="font-semibold">{row.label}</strong>
                <q className="block italic" style={{ color: 'var(--muted)' }}>
                  {row.quote}
                </q>
              </div>
            </li>
          );
        }
        if (row.kind === 'whole') {
          // The whole habit, done where less was the call: the learner's words, with no number (it is not one of the three).
          return (
            <li key="whole" className={ROW}>
              <span aria-hidden="true" data-whole="" className={MARKER} style={{ background: 'var(--accent)' }} />
              <div>
                <strong className="font-semibold">{row.label}</strong>
                <q className="block italic" style={{ color: 'var(--muted)' }}>
                  {row.quote}
                </q>
              </div>
            </li>
          );
        }
        if (row.kind === 'open') {
          return (
            <li key="open" className={ROW}>
              <EmptyMarker />
              <span style={{ color: 'var(--muted)' }}>{REMAINING[row.remaining]}</span>
            </li>
          );
        }
        return (
          <li key={`missed-${row.label}`} className={ROW}>
            <EmptyMarker />
            <div>
              <strong className="font-semibold">{row.label}</strong>
              <span className="block" style={{ color: 'var(--muted)' }}>
                {row.note}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
