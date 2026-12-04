import { useEffect, useState, type ReactNode } from 'react';
import type { Store } from '@/store/db';

const REOPEN = 'ttt:coach-reopen';
// Updates to coachSeen are read-modify-write; two marks dismissed together must not overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function updateSeen(store: Store, change: (seen: string[]) => string[]): Promise<void> {
  const run = queue.then(async () => {
    const s = await store.getSettings();
    const next = change(s.coachSeen);
    if (next.length !== s.coachSeen.length || next.some((x, i) => x !== s.coachSeen[i])) {
      await store.saveSettings({ coachSeen: next });
    }
  });
  queue = run.catch(() => {});
  return run;
}

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-[color:var(--accent)]';

/** Shows its children once per id. It is not a modal: focus stays where it was. */
export function CoachMark({ id, store, children }: { id: string; store: Store; children: ReactNode }) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    store
      .getSettings()
      .then((s) => {
        if (live && !s.coachSeen.includes(id)) setOpen(true);
      })
      .catch((e: unknown) => console.warn('Could not read which hints you have seen.', e));
    const again = (e: Event) => {
      if ((e as CustomEvent<string[]>).detail.includes(id)) setOpen(true);
    };
    window.addEventListener(REOPEN, again);
    return () => {
      live = false;
      window.removeEventListener(REOPEN, again);
    };
  }, [id, store]);

  const dismiss = () => {
    setOpen(false);
    updateSeen(store, (seen) => (seen.includes(id) ? seen : [...seen, id])).catch((e: unknown) => console.warn('Could not remember that you saw this hint.', e));
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
    // dismiss only closes over id and store
  }, [open, id, store]);

  if (!open) return null;
  return (
    <div
      role="note"
      className="my-2 rounded p-3"
      style={{ border: '1px solid var(--line)', background: 'var(--bubble)', color: 'var(--ink)', fontFamily: 'var(--font-ui)' }}
    >
      <div>{children}</div>
      <button
        type="button"
        onClick={dismiss}
        className={`mt-2 rounded px-3 py-1 ${FOCUS}`}
        style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
      >
        Got it
      </button>
    </div>
  );
}

export async function reopenCoachMarks(store: Store, ids: string[]): Promise<void> {
  await updateSeen(store, (seen) => seen.filter((x) => !ids.includes(x)));
  window.dispatchEvent(new CustomEvent<string[]>(REOPEN, { detail: ids }));
}
