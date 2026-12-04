import { useId, useState } from 'react';
import type { Content } from '@/content/load';
import { OPEN_TO_PRACTICE, RUNG_NAME } from '@/engine/ladder';
import { mapMoves, type HabitRecord, type MapMove } from '@/engine/progress';
import { readBackRows, streamedNarrative, type ReadBackRow } from '@/engine/readback';
import { knownFacts, type SessionState } from '@/engine/session';
import { HIDE_THE_READ } from '@/ui/copy-batch-11';
import { FOCUS } from '@/ui/focus';
import { STATE_NAME } from '@/ui/state-names';
import { MOVED_HEADING, READ_BACK_HEADING } from '@/ui/own/finished-copy';
import { MentorLine, sayAgainLine, StageHeading } from './parts';
import { GotRight } from './read/GotRight';
import { ReadCard, STANDING_MANY } from './read/ReadCard';
import { habitCardName, pointView, sessionReadInput, shownQuote } from './read/view';

const COLUMNS = ['Habit', 'How it ended', 'This answer', 'In your words'] as const;
/** On the learner's own scenario no answer is placed (the lead, 2026-11-23): the table has no column for the rung. */
const OWN_COLUMNS = [COLUMNS[0], COLUMNS[1], COLUMNS[3]] as const;

// Below `sm` each row stacks into a block; the explicit roles keep the table a table to a screen
// reader whatever its display, and each stacked cell shows its column's name (hidden from the
// screen reader, which already has the column header).
const CELL = 'block py-1 align-top sm:table-cell sm:border-b sm:py-2.5 sm:pr-3';
const LINE = { borderColor: 'var(--line)' };

function ColumnName({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="block text-xs font-bold sm:hidden" style={{ color: 'var(--muted)' }}>
      {name}
    </span>
  );
}

/** One move, in words after the habit's name: "{name}: Met to Practiced", "{name} stays at Met", "{name}: now on your map at Met". */
function moveRest(m: MapMove): string {
  if (m.before === null) return `: now on your map at ${STATE_NAME[m.after]}`;
  if (m.before === m.after) return ` stays at ${STATE_NAME[m.after]}`;
  return `: ${STATE_NAME[m.before]} to ${STATE_NAME[m.after]}`;
}

function Row({ row, state, content }: { row: ReadBackRow; state: SessionState; content: Content }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const scenario = content.scenario(state.scenarioId);
  const own = scenario.source === 'own';
  const spec = scenario.points[row.point];
  // The button follows the read card's own answer (a point closed without credit always has one to
  // show); the cells follow readBackRows, which count only a read the app checked.
  const input = sessionReadInput(state.points[row.point], spec, knownFacts(state, scenario));
  const words =
    row.words === null || row.words === OPEN_TO_PRACTICE ? (
      row.words
    ) : (
      <q className="block italic" style={{ color: 'var(--muted)' }}>
        {shownQuote(row.words)}
      </q>
    );
  return (
    <>
      <tr role="row" className="block border-b py-2 sm:table-row sm:border-b-0 sm:py-0" style={LINE}>
        <th role="rowheader" scope="row" className={`${CELL} text-left font-semibold`} style={LINE}>
          <ColumnName name={COLUMNS[0]} />
          {row.habit}
        </th>
        <td role="cell" className={CELL} style={LINE}>
          <ColumnName name={COLUMNS[1]} />
          {row.ended}
        </td>
        {!own && (
          <td role="cell" className={CELL} style={LINE}>
            <ColumnName name={COLUMNS[2]} />
            <span
              className="inline-block rounded-full border px-2.5 py-0.5 text-sm font-semibold whitespace-nowrap"
              style={
                row.rung
                  ? { background: 'var(--bubble)', borderColor: 'var(--bubble)', color: 'var(--ink)' }
                  : { borderColor: 'var(--line)', color: 'var(--ink)' }
              }
            >
              {row.rung ? RUNG_NAME[row.rung] : 'Not placed'}
            </span>
          </td>
        )}
        <td role="cell" className={`${CELL} sm:pr-0`} style={LINE}>
          <ColumnName name={COLUMNS[3]} />
          {words}
          {input && (
            // Its own name says which point's read it opens; the row header stays the habit alone.
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              aria-label={open ? HIDE_THE_READ(row.habit) : `Show the read for ${row.habit}`}
              onClick={() => setOpen(!open)}
              className={`mt-1.5 flex items-center gap-2 rounded text-sm font-semibold ${FOCUS}`}
              style={{ color: 'var(--accent)' }}
            >
              The read
              {/* Show or Hide, drawn as the span's generated content (aria-expanded says the same to a screen reader). As a text node it
                  read "The read Show" against the name "Show the read for …": the words shown out of the name's order (WCAG 2.5.3). */}
              <span aria-hidden="true" data-toggle-word={open ? 'Hide' : 'Show'} className="after:content-[attr(data-toggle-word)]" />
            </button>
          )}
        </td>
      </tr>
      {input && (
        <tr role="row" id={id} className={open ? 'block sm:table-row' : 'hidden'} hidden={!open}>
          <td role="cell" colSpan={own ? OWN_COLUMNS.length : COLUMNS.length} aria-label={`The read for ${row.habit}`} className="block border-b pt-3 sm:table-cell" style={LINE}>
            {open && (
              <ReadCard view={pointView(input)} card={content.habit(spec.habit)} spec={spec} name={`The mentor's read for ${row.habit}`} generated={sayAgainLine(scenario)} own={scenario.source === 'own'}>
                {input.acks.length > 0 && <GotRight texts={input.acks} own={scenario.source === 'own'} />}
              </ReadCard>
            )}
          </td>
        </tr>
      )}
    </>
  );
}

/**
 * Reflect's opening: the mentor's narrative (streamed while it arrives, absent when it could not
 * be had), one row per point that opens to that point's read, and what moved on the habit map:
 * from the snapshot once the session is finished, live from the records before that, and not at
 * all for a session finished before the map was kept. A habit whose card cannot be found is left out.
 */
export function ReadBack({
  state,
  content,
  records,
  streaming,
  busy = false,
  onOpenHabit,
}: {
  state: SessionState;
  content: Content;
  records: HabitRecord[] | null;
  streaming: string;
  /** A call is in flight; with no narrative yet, that is the narrative arriving. */
  busy?: boolean;
  /**
   * Q11: each habit's name in "What moved on your map" opens the map at it, once the session is done (on a finished view); before
   * that, and without this, the names are text.
   */
  onOpenHabit?: (habit: string) => void;
}) {
  const opens = state.stage === 'done' ? onOpenHabit : undefined;
  const rows = readBackRows(state, content);
  const scenario = content.scenario(state.scenarioId);
  const columns = scenario.source === 'own' ? OWN_COLUMNS : COLUMNS;
  const moves = state.map ?? (state.stage === 'reflect' && records ? mapMoves(records, state, scenario, (id) => content.sampleOnly(id)) : null);
  // A sample-only habit is not shown as a habit, whether the moves are stored (from before) or made now.
  const moved = (moves ?? []).flatMap((m) => {
    if (content.sampleOnly(m.habit)) return [];
    const name = habitCardName(content, m.habit);
    return name === null ? [] : [{ habit: m.habit, name, rest: moveRest(m) }];
  });
  // While it streams, only finished sentences that are not questions show.
  const narrative = state.narrative === undefined ? streamedNarrative(streaming) : state.narrative;
  const headingId = useId();

  return (
    <div className="mb-8">
      <StageHeading>{READ_BACK_HEADING}</StageHeading>
      {/* Busy while the narrative streams in, so it is announced once it is whole, not chunk by chunk. */}
      {/* Nothing stands where a narrative that could not be had would be: the region is there while one may still arrive, or when there is one. */}
      {/* A narrative still undefined once the session has left Reflect never arrives (stored before it existed): it is none. */}
      {narrative || (state.narrative === undefined && state.stage === 'reflect') ? (
        <div role="log" aria-label="The mentor on this session" aria-busy={state.narrative === undefined && busy}>
          {narrative ? <MentorLine text={narrative} /> : null}
        </div>
      ) : null}
      <table role="table" aria-label={READ_BACK_HEADING} className="block w-full text-left text-sm sm:table">
        <thead role="rowgroup" className="sr-only sm:not-sr-only sm:table-header-group">
          <tr role="row">
            {columns.map((c) => (
              <th key={c} role="columnheader" scope="col" className="border-b pr-3 pb-1.5 text-left text-xs font-bold last:pr-0" style={{ ...LINE, color: 'var(--muted)' }}>
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block sm:table-row-group">
          {rows.map((r) => (
            <Row key={r.point} row={r} state={state} content={content} />
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
        {STANDING_MANY}
      </p>
      {moved.length > 0 && (
        <>
          <h3 id={headingId} className="mt-6 mb-2 text-base font-semibold">
            {MOVED_HEADING}
          </h3>
          <ul aria-labelledby={headingId} className="grid gap-2 text-sm">
            {moved.map((m) => (
              <li key={m.habit}>
                {opens ? (
                  <button type="button" onClick={() => opens(m.habit)} className={`rounded text-left font-semibold underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
                    {m.name}
                  </button>
                ) : (
                  m.name
                )}
                {m.rest}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
