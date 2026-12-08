// A triage's depth session in a build without the triage (Task 21's second wave, ruling R37). A depth session carries its triage's
// document text on every call, so it opens only through its triage's notice (DepthGate); a build without the triage has neither that
// notice (its body is the lead's legal text, which no such build may hold) nor the triage's screens. So where the triage is not built, a
// triage's session (one that arrived in an imported file) is not continued: no call is made, a line says why, and the way back is Home.
// Any other session passes at once. This file is in every build: it holds no legal text and loads no triage chunk, no document reader
// and no zip library; it reads the triages with the schema Home already holds.
//
// A depth session is known by its mark (`triageId`, set when it starts; ruling R39) or, for one stored before the mark, by a triage
// whose issue links to it. A marked session whose triage is missing or does not read as a triage is a triage's session all the same:
// both gates refuse it, with no call (DepthRefused).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TriageSchema, type Triage } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { DEPTH_NEEDS_TRIAGE, DEPTH_TRIAGE_GONE, TRIAGE_TO_HOME } from '@/ui/copy-batch-14';
import { FOCUS } from '@/ui/focus';
import { QUIET } from '@/ui/session/parts';
import { useSharedWaitingLine } from '@/ui/session/SessionView';

/** The triage whose issue went into depth on this session, if any (a record that does not read as a triage is passed over). */
export async function triageOfSession(store: Pick<Store, 'allTriages'>, sessionId: string): Promise<Triage | null> {
  return linkedIn(await store.allTriages<unknown>(), sessionId);
}

/** Of the stored triage records `all`, the one that reads as a triage and whose issue went into depth on this session, if any. */
function linkedIn(all: readonly unknown[], sessionId: string): Triage | null {
  for (const raw of all) {
    const parsed = TriageSchema.safeParse(raw);
    if (parsed.success && parsed.data.issues.some((i) => i.depth?.sessionId === sessionId)) return parsed.data;
  }
  return null;
}

/** Whether a session is a triage's: not one; one, with its triage as read; or one whose triage is missing or cannot be read. */
export type DepthOf = { kind: 'none' } | { kind: 'triage'; triage: Triage } | { kind: 'unreadable' };

/**
 * Whether session `sessionId` is a triage's depth session, and its triage. Its mark comes first: a session that carries a `triageId`
 * is a triage's whatever the triages hold, and is `unreadable` when no stored triage has that id or the one that has it does not read
 * (a mark that is not a non-empty string is unreadable too: nothing is opened on a guess). A session with no mark is looked for through
 * the triages' issues (`triageOfSession`), as a depth session stored before the mark is.
 */
export async function depthOf(store: Pick<Store, 'allTriages' | 'getSession'>, sessionId: string): Promise<DepthOf> {
  const [all, session] = await Promise.all([store.allTriages<unknown>(), store.getSession<{ triageId?: unknown }>(sessionId)]);
  const mark = session?.triageId;
  if (mark !== undefined) {
    if (typeof mark !== 'string' || mark === '') return { kind: 'unreadable' };
    const parsed = TriageSchema.safeParse(all.find((t) => (t as { id?: unknown } | null)?.id === mark));
    return parsed.success ? { kind: 'triage', triage: parsed.data } : { kind: 'unreadable' };
  }
  const t = linkedIn(all, sessionId);
  return t === null ? { kind: 'none' } : { kind: 'triage', triage: t };
}

/** A triage's session that is not continued: the line, which says why, and Back to Home, which takes focus. Nothing in it can send. */
export function DepthRefused({ line, onBack }: { line: string; onBack: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  // Focus goes to the way back once the line shows (it never rests on nothing).
  useLayoutEffect(() => {
    back.current?.focus({ preventScroll: true });
  }, []);
  return (
    <section className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
      <p role="alert" className="mb-4">
        {line}
      </p>
      <button ref={back} type="button" onClick={onBack} className={`rounded px-4 py-2 ${FOCUS}`} style={QUIET}>
        {TRIAGE_TO_HOME}
      </button>
    </section>
  );
}

/**
 * Holds a session back in a build without the triage: `onPass` for a session that is no triage's; for a triage's, the line and Back to
 * Home (`onBack`), and the session is never drawn, so it makes no call. The line is DEPTH_NEEDS_TRIAGE when its triage reads, and
 * DEPTH_TRIAGE_GONE when it is marked and its triage is missing or does not read. A store that cannot be read holds the session back too
 * (nothing is opened on a guess) and goes back. It takes no provider: it can send nothing. While it checks it draws nothing (R41).
 */
export function DepthHeld({
  store,
  sessionId,
  onPass,
  onBack,
}: {
  store: Pick<Store, 'allTriages' | 'getSession'>;
  sessionId: string;
  onPass: () => void;
  onBack: () => void;
}) {
  const [held, setHeld] = useState<'checking' | 'triage' | 'unreadable'>('checking');
  useEffect(() => {
    let live = true;
    depthOf(store, sessionId).then(
      (d) => {
        if (!live) return;
        if (d.kind === 'none') return onPass();
        setHeld(d.kind);
      },
      (e: unknown) => {
        console.warn('Could not read the triages; the session was not opened.', e);
        if (live) onBack();
      },
    );
    return () => {
      live = false;
    };
    // One session per mount: the app gives a new key for another.
  }, []);

  // No waiting line of its own while it checks (ruling R41): one here was torn down and drawn again by SessionView's, every time. In the
  // app it asks for the one shared line of the open instead (R43), which then holds focus and is the same node SessionView waits on; on
  // its own it draws nothing. The session is not drawn either: it is drawn only once `onPass` is called.
  useSharedWaitingLine(held === 'checking');
  if (held === 'checking') return null;
  return <DepthRefused line={held === 'triage' ? DEPTH_NEEDS_TRIAGE : DEPTH_TRIAGE_GONE} onBack={onBack} />;
}
