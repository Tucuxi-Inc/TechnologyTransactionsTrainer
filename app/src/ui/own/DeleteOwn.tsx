import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { deleteKeepingDecline } from '@/engine/levels';
import type { Store } from '@/store/db';
import { FOCUS } from '@/ui/focus';

/** The reviewed line shown before a scenario is deleted. */
export const DELETE_OWN_LINE = 'This removes the scenario, its sessions and the words you wrote in them from this browser. It cannot be undone.';
/** A draft for the lead: the delete failed, and its one transaction left everything as it was. */
export const DELETE_FAILED_LINE = 'The scenario could not be deleted. Nothing was removed.';

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };
const PRIMARY = { background: 'var(--accent)', color: 'var(--sheet)' };

/**
 * The first step: the Delete button of an own scenario. A triage's row (draft triage) gives its own `label`, and `name`, the
 * button's accessible name, to tell its rows apart; without them it is the scenario's button as it always was.
 */
export function DeleteAsk({ onAsk, label = 'Delete', name }: { onAsk: () => void; label?: string; name?: string }) {
  return (
    <button type="button" data-delete="" aria-label={name} onClick={onAsk} className={`rounded px-3 py-1 ${FOCUS}`} style={QUIET}>
      {label}
    </button>
  );
}

/**
 * The second step, in place with no dialog (ruling T26-f): the reviewed line and its two answers, both described by the
 * line (R4), and the failure line, which is live.
 */
export function DeleteConfirm({
  lineId,
  failed,
  onDelete,
  onKeep,
  words,
}: {
  /** The id the line carries, which both answers are described by. */
  lineId: string;
  failed: boolean;
  onDelete: () => void;
  onKeep: () => void;
  /** A triage's own words (draft triage): its line, its two answers and its failure line. Absent: the scenario's, as always. */
  words?: { line: string; confirm: string; keep: string; failed: string };
}) {
  return (
    <div className="mt-2">
      <p id={lineId} className="mb-2 text-sm">
        {words?.line ?? DELETE_OWN_LINE}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onDelete} aria-describedby={lineId} className={`rounded px-3 py-1 font-semibold ${FOCUS}`} style={PRIMARY}>
          {words?.confirm ?? 'Delete this scenario'}
        </button>
        <button type="button" data-keep="" onClick={onKeep} aria-describedby={lineId} className={`rounded px-3 py-1 ${FOCUS}`} style={QUIET}>
          {words?.keep ?? 'Keep it'}
        </button>
      </div>
      <p aria-live="polite" className="mt-2 text-sm">
        {failed ? (words?.failed ?? DELETE_FAILED_LINE) : ''}
      </p>
    </div>
  );
}

/**
 * Delete with its two answers, for one scenario, on its own (the finished view's): Delete asks, focus goes to Keep it,
 * Keep it and Escape go back to Delete and change nothing, and Delete this scenario removes the scenario, its sessions
 * and their quotes in one step and calls `onDeleted`. A delete that fails says so and leaves everything as it was.
 * Home's rows use the same two pieces with their own state (one row asks at a time, and focus follows the list).
 */
export function DeleteOwn({
  scenarioId,
  store,
  onDeleted,
}: {
  scenarioId: string;
  store: Pick<Store, 'deleteScenario' | 'getSettings' | 'saveSettings' | 'finishedSessions'>;
  onDeleted: () => void;
}) {
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const lineId = useId();
  // Where focus goes once the step's result is on the page, so it never rests on nothing.
  const [focusTo, setFocusTo] = useState<'keep' | 'delete' | null>(null);
  useLayoutEffect(() => {
    if (!focusTo) return;
    root.current?.querySelector<HTMLElement>(focusTo === 'keep' ? '[data-keep]' : '[data-delete]')?.focus({ preventScroll: true });
    setFocusTo(null);
  }, [focusTo, asking]);
  const keep = () => {
    setAsking(false);
    setFailed(false);
    setFocusTo('delete');
  };
  const del = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      // A declined offer of less help stays declined when the session it was declined at goes with the scenario.
      await deleteKeepingDecline(store, scenarioId);
    } catch (e) {
      console.warn('Could not delete your scenario; nothing was removed.', e);
      busy.current = false;
      setFailed(true);
      setFocusTo('keep');
      return;
    }
    busy.current = false;
    onDeleted();
  };
  const onKey = (e: KeyboardEvent) => {
    if (asking && e.key === 'Escape') {
      e.preventDefault();
      keep();
    }
  };
  return (
    <div ref={root} onKeyDown={onKey}>
      {asking ? (
        <DeleteConfirm lineId={lineId} failed={failed} onDelete={() => void del()} onKeep={keep} />
      ) : (
        <DeleteAsk
          onAsk={() => {
            setFailed(false);
            setAsking(true);
            setFocusTo('keep');
          }}
        />
      )}
    </div>
  );
}
