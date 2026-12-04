import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Catalog } from '@/content/catalog';
import type { Store } from '@/store/db';
import { EVIDENCE_SCENARIO_GONE, PAST_SESSIONS_EMPTY, PAST_SESSIONS_HEADING, PAST_SESSION_FINISHED } from '@/ui/copy-batch-5';
import { SCENARIO_UNREADABLE } from '@/ui/copy-batch-7';
import { formatDay } from '@/ui/dates';
import { FOCUS } from '@/ui/focus';
import { scenarioLabel } from '@/ui/session/sessionContent';

const CARD = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };

/** A finished session as the list shows it: its id, when it finished, and its scenario's title (null: M24, 'unreadable': M85). */
type Row = { id: string; at: number; title: string | null | 'unreadable' };

type Done = { id: string; scenarioId: string; updatedAt: number };

/** Finished sessions newest first by the time they finished (their last save, `finish`'s `updatedAt`); two at the same moment by id. */
export function newestFirst<T extends { id: string; updatedAt: number }>(done: T[]): T[] {
  return [...done].sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Home's Past sessions (M50): every finished session, newest first, each named as the map's evidence rows name a scenario (the
 * stored title, else M24 where no record is stored, M85 where one cannot be read), never by an id, with the day it finished (M52).
 * A row whose scenario can be named opens the session to read (`onOpen`: the app opens an own scenario's in its own finished
 * view); one with nothing to show is not a control. M51 when there are none; nothing at all when the store cannot list them.
 * It reads only, loading no card and asking no provider. `focusOn`: a row to give focus to once the list is read (Back from it).
 */
export function PastSessions({ store, catalog, onOpen, focusOn }: { store: Store; catalog: Catalog; onOpen: (sessionId: string) => void; focusOn?: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const focused = useRef(false);
  useEffect(() => {
    let live = true;
    (async () => {
      const done = newestFirst(await store.finishedSessions<Done>());
      // One lookup per scenario, however many sessions were finished on it.
      const ids = [...new Set(done.map((s) => s.scenarioId))];
      const found = await Promise.all(
        ids.map((id) =>
          scenarioLabel(catalog, store, id).then(
            (t) => (t === null || t === 'unreadable' ? t : t.title),
            () => 'unreadable' as const,
          ),
        ),
      );
      const titles = new Map(ids.map((id, i) => [id, found[i]]));
      return done.map((s): Row => ({ id: s.id, at: s.updatedAt, title: titles.get(s.scenarioId)! }));
    })().then(
      (r) => live && setRows(r),
      (e: unknown) => console.warn('Could not read your finished sessions; Past sessions is left out.', e),
    );
    return () => {
      live = false;
    };
  }, [store, catalog]);

  useLayoutEffect(() => {
    if (!rows || !focusOn || focused.current) return;
    focused.current = true;
    root.current?.querySelector<HTMLElement>(`[data-past-row="${CSS.escape(focusOn)}"]`)?.focus({ preventScroll: true });
  }, [rows, focusOn]);

  return (
    <div ref={root}>
      <h3 className="mt-8 mb-2 text-lg font-semibold">{PAST_SESSIONS_HEADING}</h3>
      {rows !== null && rows.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          {PAST_SESSIONS_EMPTY}
        </p>
      )}
      {rows !== null && rows.length > 0 && (
        <ul aria-label={PAST_SESSIONS_HEADING} className="grid gap-2">
          {rows.map((r) => {
            const name = r.title === null ? EVIDENCE_SCENARIO_GONE : r.title === 'unreadable' ? SCENARIO_UNREADABLE : r.title;
            const body = (
              <>
                <span className="block font-semibold">{name}</span>
                <span className="block text-sm" style={{ color: 'var(--muted)' }}>
                  {PAST_SESSION_FINISHED(formatDay(r.at))}
                </span>
              </>
            );
            const openable = r.title !== null && r.title !== 'unreadable';
            return (
              <li key={r.id}>
                {openable ? (
                  <button type="button" data-past-row={r.id} onClick={() => onOpen(r.id)} className={`block w-full rounded p-3 text-left ${FOCUS}`} style={CARD}>
                    {body}
                  </button>
                ) : (
                  <div className="rounded p-3" style={CARD}>
                    {body}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
