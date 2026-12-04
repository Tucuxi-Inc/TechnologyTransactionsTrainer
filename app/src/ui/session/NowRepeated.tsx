// M49, once for each habit a session moved to Repeated. At Reflect it is a plain line: the session is not finished, so the habit's
// record is not yet written and the map would still show it below Repeated, with no teach-back to offer (I2, the lead's ruling,
// 2026-11-27). On a finished view, where the records are saved, each line is a link that opens the map at its habit.
import type { Content } from '@/content/load';
import { mapMoves, type HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import { REFLECT_NOW_REPEATED } from '@/ui/copy-batch-5';
import { FOCUS } from '@/ui/focus';

/**
 * A habit's card name, or null when its card cannot be found: read/view.ts's `habitCardName`, kept here so the finished view, which
 * draws this, reaches none of the engine's sending code through read/view.ts (FinishedSession.test.tsx's import guard).
 */
function habitCardName(content: Pick<Content, 'habit'>, id: string): string | null {
  try {
    return content.habit(id).name;
  } catch {
    return null;
  }
}

/**
 * M49's lines, from the session's moves as the read-back computes them (`mapMoves`, or the snapshot once stored); never for a habit
 * that was Repeated already or stays below it. A sample-only habit, or one whose card cannot be found, is left out, as the read-back
 * does. With `onOpenMap` (a finished view only) each line opens the map at its habit; without it, each is text.
 */
export function NowRepeated({
  state,
  content,
  records,
  onOpenMap,
}: {
  state: SessionState;
  content: Content;
  records: HabitRecord[] | null;
  onOpenMap?: (habit: string) => void;
}) {
  const scenario = content.scenario(state.scenarioId);
  const moves = state.map ?? (records ? mapMoves(records, state, scenario, (id) => content.sampleOnly(id)) : []);
  const lines = moves.flatMap((m) => {
    if (m.after !== 'repeated' || m.before === 'repeated' || content.sampleOnly(m.habit)) return [];
    const name = habitCardName(content, m.habit);
    return name === null ? [] : [{ habit: m.habit, text: REFLECT_NOW_REPEATED(name) }];
  });
  if (lines.length === 0) return null;
  return (
    <ul className="mb-8 grid gap-2">
      {lines.map((l) => (
        <li key={l.habit}>
          {onOpenMap ? (
            <button type="button" onClick={() => onOpenMap(l.habit)} className={`rounded text-left font-semibold underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
              {l.text}
            </button>
          ) : (
            l.text
          )}
        </li>
      ))}
    </ul>
  );
}
