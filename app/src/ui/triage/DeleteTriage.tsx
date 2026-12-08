// A triage's delete on the triage itself (draft triage, Task 19; spec §7): Home's two steps (DeleteAsk, DeleteConfirm), saying first
// what goes, with the number of depth sessions started from it (M259) and then the lead's sentence (src/legal/upload.ts), then one
// step that removes the triage, the scenarios its issues went into depth on and their sessions, keeping a declined offer of less help
// declined. Loaded only by a build that turns draft triage on, so the lead's placeholder is in no other build.
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { deleteTriageKeepingDecline } from '@/engine/levels';
import { depthSessionCount } from '@/engine/triage/depth';
import { TriageSchema } from '@/engine/triage/types';
import { UPLOAD_LEGAL } from '@/legal/upload';
import type { Store } from '@/store/db';
import { DELETE_TRIAGE_FAILED, DELETE_TRIAGE_LINE, TRIAGE_DELETE } from '@/ui/copy-batch-13';
import { DELETE_TRIAGE_CONFIRM, KEEP_TRIAGE } from '@/ui/copy-batch-14';
import { DeleteAsk, DeleteConfirm } from '@/ui/own/DeleteOwn';

/** What the delete says first: what goes, with its depth sessions, then the lead's sentence. */
export const deleteTriageLine = (sessions: number): string => `${DELETE_TRIAGE_LINE(sessions)} ${UPLOAD_LEGAL.deleteLine}`;

/**
 * Delete with its two answers, for one triage: Delete this triage reads the triage and asks, saying what goes (focus to Keep it);
 * Keep it and Escape go back and change nothing; Yes, delete it removes it all in one step and calls `onDeleted`. A delete that fails
 * says so and leaves everything as it was.
 */
export function DeleteTriage({
  triageId,
  store,
  onDeleted,
}: {
  triageId: string;
  store: Pick<Store, 'getTriage' | 'deleteTriage' | 'getSettings' | 'saveSettings' | 'finishedSessions'>;
  onDeleted: () => void;
}) {
  // The number of depth sessions that go with it, read when the learner asks; null while not asking.
  const [asking, setAsking] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [focusTo, setFocusTo] = useState<'keep' | 'delete' | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const lineId = useId();
  useLayoutEffect(() => {
    if (!focusTo) return;
    root.current?.querySelector<HTMLElement>(focusTo === 'keep' ? '[data-keep]' : '[data-delete]')?.focus({ preventScroll: true });
    setFocusTo(null);
  }, [focusTo, asking]);

  const ask = async () => {
    setFailed(false);
    let sessions = 0;
    try {
      const parsed = TriageSchema.safeParse(await store.getTriage<unknown>(triageId));
      if (parsed.success) sessions = depthSessionCount(parsed.data);
    } catch (e) {
      console.warn('Could not read the triage before deleting it.', e);
    }
    setAsking(sessions);
    setFocusTo('keep');
  };
  const keep = () => {
    setAsking(null);
    setFailed(false);
    setFocusTo('delete');
  };
  const del = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await deleteTriageKeepingDecline(store, triageId);
    } catch (e) {
      console.warn('Could not delete the triage; nothing was removed.', e);
      busy.current = false;
      setFailed(true);
      setFocusTo('keep');
      return;
    }
    busy.current = false;
    onDeleted();
  };
  const onKey = (e: KeyboardEvent) => {
    if (asking !== null && e.key === 'Escape') {
      e.preventDefault();
      keep();
    }
  };
  return (
    <div ref={root} onKeyDown={onKey} className="mt-8">
      {asking !== null ? (
        <DeleteConfirm
          lineId={lineId}
          failed={failed}
          onDelete={() => void del()}
          onKeep={keep}
          words={{ line: deleteTriageLine(asking), confirm: DELETE_TRIAGE_CONFIRM, keep: KEEP_TRIAGE, failed: DELETE_TRIAGE_FAILED }}
        />
      ) : (
        <DeleteAsk label={TRIAGE_DELETE} onAsk={() => void ask()} />
      )}
    </div>
  );
}
