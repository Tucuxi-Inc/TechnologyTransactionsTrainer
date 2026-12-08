// Depth on the few that matter (draft triage, Task 19; spec §6.6): the depth step, and the start of one issue's depth session. The
// issue's seed (`depthSeed`, the document's words, the learner's and fixed labels) goes through the mentor's reading and the planning
// of Bring my own's session (OwnRead, then OwnPlanning, unchanged), so the session that opens is an ordinary own session. The text is
// confirmed by the triage's own clearance (`confirmForTriage`): while the provider and model are the ones its notice named, no second
// notice is shown (the triage screen shows the notice first when they differ). The link lives on the triage's row (`linkDepth`); the
// session carries its triage's id (`triageId`, ruling R39), so the depth gates know it as the triage's even without the triage.
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { Catalog } from '@/content/catalog';
import { OWN_TEXT_MAX } from '@/content/schema';
import { OWN_TEXT_MIN, type Vocabulary } from '@/engine/own/identify';
import { OWN_READ_MIN_WORDS, wordCount, type OwnRead as Reading } from '@/engine/own/read';
import { assertCleared, NoticeNeeded } from '@/engine/triage/consent';
import type { HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import type { Cleared } from '@/engine/triage/consent';
import { DEPTH_OFFERED, depthOffered, depthOutcome, depthSeed, linkDepth } from '@/engine/triage/depth';
import { applyTriage } from '@/engine/triage/evidence';
import { issueComplete, type Needed } from '@/engine/triage/product';
import { productLens, type DraftCall, type Issue, type ProductCall, type Triage } from '@/engine/triage/types';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import {
  ASK_LABEL, CALL_LABEL, DEPTH_HEADING, DEPTH_LINE, DEPTH_OUTCOME, DRAFT_CALLS, FALLBACK_LABEL, GO_DEEP, PRODUCT_CALLS, QUESTION_TOO_LONG,
  REASON_LABEL, REVISE_CALL, TRIAGE_CONTINUE,
} from '@/ui/copy-batch-13';
import {
  DEPTH_EDIT_LABEL, DEPTH_EDIT_LINE, DEPTH_NONE_LEFT, DEPTH_READ_AGAIN, DEPTH_UNREAD, REVISE_SAVED, SAVE_CALL, START_CANCEL, TO_REFLECT,
} from '@/ui/copy-batch-14';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { OwnPlanning, OwnRead } from '@/ui/own/OwnRead';
import { OWN_TOO_SHORT } from '@/ui/own/OwnPaste';
import { confirmForTriage, type Confirmed } from '@/ui/own/SendNotice';
import { CharCounter, PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { Choices, fieldsOf, ProductCallRow, TextField, type CallFields } from './ProductCallRow';
import { NEEDED, ordered, withFields } from './SortStep';
import type { StepProps } from './TriageScreen';

type Read = Extract<Reading, { thin: false }>;
const warn = (e: unknown) => console.warn('Could not save the triage.', e);
const CALL_NAMES: Readonly<Record<DraftCall | ProductCall, string>> = { ...DRAFT_CALLS, ...PRODUCT_CALLS };
const DRAFT_CALL_OPTIONS = Object.entries(DRAFT_CALLS) as [DraftCall, string][];

/**
 * "Not quite" on a depth reading (the lead's ruling, Task 21 follow-on: "Yes, let them edit"): the text the mentor read, open for the
 * learner to change before it is read again, as Bring my own's text is. It holds the seed (the document's words, the learner's own and
 * fixed labels) or the learner's last edit, never the model's reading. What the learner sends is their own text, held to Bring my own's
 * limits: at most OWN_TEXT_MAX characters, and at least OWN_TEXT_MIN characters and OWN_READ_MIN_WORDS words. A clause quote left in
 * stays the document's words. Nothing is sent from here.
 */
function SeedEdit({ text, onRead, onCancel }: { text: string; onRead: (edited: string) => void; onCancel: () => void }) {
  const ids = { box: useId(), line: useId(), long: useId(), short: useId() };
  const [value, setValue] = useState(text);
  const box = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => box.current?.focus({ preventScroll: true }), []);
  const tooLong = value.length > OWN_TEXT_MAX;
  const tooShort = value.trim().length < OWN_TEXT_MIN || wordCount(value) < OWN_READ_MIN_WORDS;
  const refused = tooLong || tooShort;
  return (
    <section className="mx-auto max-w-3xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
      <label htmlFor={ids.box} className="mb-1 block font-semibold">
        {DEPTH_EDIT_LABEL}
      </label>
      <p id={ids.line} className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
        {DEPTH_EDIT_LINE}
      </p>
      <textarea
        ref={box}
        id={ids.box}
        rows={12}
        value={value}
        aria-describedby={[ids.line, tooLong ? ids.long : '', tooShort ? ids.short : ''].filter(Boolean).join(' ')}
        onChange={(e) => setValue(e.target.value)}
        className={`w-full rounded p-2 ${FOCUS}`}
        style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
      />
      <CharCounter length={value.length} max={OWN_TEXT_MAX} />
      <p id={ids.long} aria-live="polite" className="text-sm">
        {tooLong ? QUESTION_TOO_LONG(value.length, OWN_TEXT_MAX) : ''}
      </p>
      <p id={ids.short} aria-live="polite" className="text-sm">
        {tooShort ? OWN_TOO_SHORT : ''}
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="button" disabled={refused} onClick={() => !refused && onRead(value)} className={PRIMARY_CLASS} style={PRIMARY}>
          {DEPTH_READ_AGAIN}
        </button>
        <button type="button" onClick={onCancel} className={QUIET_CLASS} style={QUIET}>
          {START_CANCEL}
        </button>
      </div>
    </section>
  );
}

/**
 * One issue's depth session, started: the mentor reads the issue's seed (OwnRead), the learner confirms the reading, the session is
 * planned and kept (OwnPlanning), and then `onReady`: the triage's row is linked to the session's scenario and session (the scenario id
 * read from the stored session) and saved, and the app goes to the session. Not quite opens the text to edit (`SeedEdit`), and the
 * edited text is read again and is the session's text; Cancel goes back to the depth step, and nothing is linked.
 */
export function DepthStart({
  store,
  catalog,
  provider,
  triage,
  issueId,
  cleared,
  vocabulary,
  update,
  onSession,
  onBack,
}: {
  store: Store;
  catalog: Catalog;
  provider: Provider;
  triage: Triage;
  issueId: string;
  /** The clearance the triage's notice gave: the seed is confirmed by it, so no second notice is shown. */
  cleared: Cleared;
  /** The word list the triage screen loaded, which the reading and the planning check with. */
  vocabulary: Vocabulary;
  /** Changes the triage as it stands now, and keeps it (the triage screen's `update`). */
  update: StepProps['update'];
  onSession: (sessionId: string) => void;
  onBack: () => void;
}) {
  // The seed, made once on arrival and confirmed by the triage's clearance: the only text the reading and the session are given, until
  // the learner edits it after "Not quite" (then their edited text, confirmed the same way).
  const [text, setText] = useState<Confirmed>(() => confirmForTriage(cleared, depthSeed(triage, issueId)));
  // Not quite: the text open to edit. Each reading again is a new reading (`reads`), of the text as edited.
  const [editing, setEditing] = useState(false);
  const [reads, setReads] = useState(0);
  const [read, setRead] = useState<{ read: Read; vocabulary: Vocabulary } | null>(null);
  const linking = useRef(false);

  /**
   * The edited text, read again: only while the triage's clearance names this provider and model (A1's check, before any call; the
   * triage screen shows the notice first when they differ). Without it nothing is sent, and the learner goes back to the depth step.
   */
  const readAgain = (edited: string) => {
    try {
      assertCleared(cleared, provider, triage.id);
    } catch (e) {
      if (!(e instanceof NoticeNeeded)) throw e;
      return onBack();
    }
    setText(confirmForTriage(cleared, edited));
    setEditing(false);
    setReads((n) => n + 1);
  };

  const ready = async (sessionId: string) => {
    if (linking.current) return;
    linking.current = true;
    try {
      const session = await store.getSession<SessionState>(sessionId);
      if (!session) throw new Error('The depth session was not kept.');
      // The session's own mark first (ruling R39): the depth gates know a marked session as this triage's even if the triage is later
      // missing or cannot be read, and the mark is kept whether or not the link on the triage's row is.
      try {
        const marked: SessionState = { ...session, triageId: triage.id };
        await store.saveSession(marked);
      } catch (e) {
        console.warn("Could not mark the depth session with its triage's id.", e);
      }
      await update((cur) => linkDepth(cur, issueId, { scenarioId: session.scenarioId, sessionId }, Date.now()));
    } catch (e) {
      // The session is kept whether or not the link is: the learner goes on to it all the same.
      console.warn('Could not link the depth session to its issue.', e);
    }
    onSession(sessionId);
  };

  if (editing) return <SeedEdit text={text} onRead={readAgain} onCancel={onBack} />;
  if (read === null) {
    return (
      <OwnRead
        key={reads}
        provider={provider}
        catalog={catalog}
        text={text}
        loadVocabulary={async () => vocabulary}
        onRight={(r, v) => setRead({ read: r, vocabulary: v })}
        onFix={() => setEditing(true)}
        onCancel={onBack}
      />
    );
  }
  return (
    <OwnPlanning
      store={store}
      catalog={catalog}
      provider={provider}
      text={text}
      read={read.read}
      vocabulary={read.vocabulary}
      onReady={(id) => void ready(id)}
      onCancel={onBack}
    />
  );
}

/** What the depth step reads beyond a step's props: the app's store and catalog (a session is planned and kept), and the app's way to a session. */
export interface DepthExtras {
  store: Store;
  fullCatalog: Catalog;
  onSession: (sessionId: string) => void;
}

/** Where a depth session stands, or `unread`: the store could not be read for it (Task 21), so the row says so and offers Continue. */
type DepthState = ReturnType<typeof depthOutcome>['state'] | 'unread';

/**
 * Revising a call after its depth session (§6.6): the call form for the issue's lens, held by `issueComplete` as in the sort. Saved,
 * the issue is marked `revisedAfterDepth` and the triage's calls are folded into the habit map again (`applyTriage`, which replaces the
 * issue's own entry, so the map moves once).
 */
function ReviseCall({ issue, p, onDone }: { issue: Issue; p: StepProps & DepthExtras; onDone: (saved: boolean) => void }) {
  const lens = productLens(p.triage);
  const [fields, setFields] = useState<CallFields>(() => fieldsOf(issue));
  const [needed, setNeeded] = useState<Needed[]>([]);
  const busy = useRef(false);
  const set = (f: Partial<CallFields>) => setFields((cur) => ({ ...cur, ...f }));
  const save = async () => {
    if (busy.current) return;
    const missing = issueComplete(withFields(issue, fields, lens), p.triage);
    setNeeded(missing);
    if (missing.length > 0) return;
    busy.current = true;
    try {
      const next = await p.update((cur) => ({
        ...cur,
        issues: cur.issues.map((i) => (i.id === issue.id ? { ...withFields(i, fields, lens), revisedAfterDepth: true } : i)),
        updatedAt: Date.now(),
      }));
      const records = await p.store.getHabits<HabitRecord>();
      await p.store.saveHabits(applyTriage(records, next));
      onDone(true);
    } finally {
      busy.current = false;
    }
  };
  const asks = !lens && (fields.call === 'fight' || fields.call === 'trade');
  return (
    <div className="mt-3">
      {lens ? (
        <ProductCallRow name={`${issue.id}-revise`} fields={fields} set={set} />
      ) : (
        <>
          <Choices legend={CALL_LABEL} name={`${issue.id}-revise-call`} options={DRAFT_CALL_OPTIONS} value={fields.call as DraftCall | null} onChange={(call) => set({ call })} />
          <TextField label={REASON_LABEL} value={fields.reason} onChange={(reason) => set({ reason })} rows={3} />
          {asks && (
            <>
              <TextField label={ASK_LABEL} value={fields.ask} onChange={(ask) => set({ ask })} />
              <TextField label={FALLBACK_LABEL} value={fields.fallback} onChange={(fallback) => set({ fallback })} />
            </>
          )}
        </>
      )}
      {needed.length > 0 && (
        <div role="alert" className="mb-3">
          {needed.map((k) => (
            <p key={k}>{NEEDED[k]}</p>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void save().catch(warn)} className={QUIET_CLASS} style={QUIET}>
          {SAVE_CALL}
        </button>
        <button type="button" onClick={() => onDone(false)} className={QUIET_CLASS} style={QUIET}>
          {START_CANCEL}
        </button>
      </div>
    </div>
  );
}

/** One issue on the depth step: its call, and where its depth session stands, or the offer to go deep on it. */
function DepthRow({ issue, offered, state, p, onGo }: { issue: Issue; offered: boolean; state: DepthState | undefined; p: StepProps & DepthExtras; onGo: () => void }) {
  const [revising, setRevising] = useState(false);
  const [revised, setRevised] = useState(false);
  return (
    <article aria-label={issue.title} className="mb-4 rounded p-4" style={{ border: '1px solid var(--line)' }}>
      <h3 className="font-semibold">{issue.title}</h3>
      {issue.call !== null && <p className="text-sm">{CALL_NAMES[issue.call]}</p>}
      {issue.depth !== null && state !== undefined && (
        <>
          <p className="mt-2">{state === 'unread' ? DEPTH_UNREAD : DEPTH_OUTCOME[state]}</p>
          {(state === 'unfinished' || state === 'unread') && (
            <button
              type="button"
              aria-label={`${TRIAGE_CONTINUE} ${issue.title}`}
              onClick={() => p.onSession(issue.depth!.sessionId)}
              className={`mt-2 ${QUIET_CLASS}`}
              style={QUIET}
            >
              {TRIAGE_CONTINUE}
            </button>
          )}
          {state === 'done' && !revising && (
            <button
              type="button"
              onClick={() => {
                setRevised(false);
                setRevising(true);
              }}
              className={`mt-2 ${QUIET_CLASS}`}
              style={QUIET}
            >
              {REVISE_CALL}
            </button>
          )}
          {revising && (
            <ReviseCall
              issue={issue}
              p={p}
              onDone={(saved) => {
                setRevising(false);
                setRevised(saved);
              }}
            />
          )}
          {revised && (
            <p role="status" className="mt-2 text-sm">
              {REVISE_SAVED}
            </p>
          )}
        </>
      )}
      {offered && (
        <button type="button" aria-label={`${GO_DEEP} ${issue.title}`} onClick={onGo} className={`mt-2 ${QUIET_CLASS}`} style={QUIET}>
          {GO_DEEP}
        </button>
      )}
    </article>
  );
}

/**
 * The depth step (§6.6): the issues in the learner's order; the first DEPTH_OFFERED with no depth yet are offered (`depthOffered`), and
 * one taken makes room for the next. An issue taken into depth shows where its session stands (`depthOutcome`, read from the store):
 * unfinished, with Continue; finished, with Revise my call; deleted. Go deep opens `DepthStart` in place. Go on to reflect moves on.
 */
export function DepthStep(props: StepProps & DepthExtras) {
  const { triage: t, update, store } = props;
  const [going, setGoing] = useState<string | null>(null);
  const [states, setStates] = useState<Record<string, DepthState>>({});
  const offered = new Set(depthOffered(t));
  const linked = t.issues.flatMap((i) => (i.depth ? [[i.id, i.depth.sessionId] as const] : []));
  const key = linked.map(([i, s]) => `${i}:${s}`).join('\0');

  // Where each depth session stands, read from the store (a session can be finished, or deleted, while the triage is away).
  useEffect(() => {
    let live = true;
    Promise.all(
      linked.map(([issueId, sessionId]) =>
        store.getSession<SessionState>(sessionId).then(
          (s): readonly [string, DepthState] => [issueId, depthOutcome(s).state],
          (e: unknown): readonly [string, DepthState] => {
            console.warn('Could not read a depth session.', e);
            return [issueId, 'unread'];
          },
        ),
      ),
    ).then((found) => {
      if (!live) return;
      setStates(Object.fromEntries(found));
    });
    return () => {
      live = false;
    };
  }, [t.id, key]);

  if (going !== null) {
    return (
      <DepthStart
        store={store}
        catalog={props.fullCatalog}
        provider={props.provider}
        triage={t}
        issueId={going}
        cleared={props.cleared}
        vocabulary={props.vocabulary}
        update={update}
        onSession={props.onSession}
        onBack={() => setGoing(null)}
      />
    );
  }
  return (
    <section style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-4 text-2xl">{DEPTH_HEADING}</FocusHeading>
      <p className="mb-4">{DEPTH_LINE(DEPTH_OFFERED)}</p>
      {offered.size === 0 && t.issues.length > 0 && <p className="mb-4">{DEPTH_NONE_LEFT}</p>}
      <ol className="mb-6">
        {ordered(t).map((i) => (
          <li key={i.id}>
            <DepthRow issue={i} offered={offered.has(i.id)} state={states[i.id]} p={props} onGo={() => setGoing(i.id)} />
          </li>
        ))}
      </ol>
      <button
        type="button"
        onClick={() => void update((cur) => ({ ...cur, step: 'reflect', updatedAt: Date.now() })).catch(warn)}
        className={PRIMARY_CLASS}
        style={PRIMARY}
      >
        {TO_REFLECT}
      </button>
    </section>
  );
}
