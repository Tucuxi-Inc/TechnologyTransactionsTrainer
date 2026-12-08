// One issue's Edit and Remove, in the sweep and the sort (draft triage, Task 21, finding A3). Edit changes the issue's title (a gap's
// title is its topic, so both change together) and, in the sweep, its quote to the words now selected in the document, held to the
// document (`inDocument`). Remove asks once more, then takes the issue off the list and out of the learner's order, and out of the habit
// map's evidence (`pruneTriage`), so it is gone from the list, the exports and the map alike.
//
// Each step unmounts the button pressed, so focus is sent on and never rests on nothing (the pattern of DeleteOwn and Home's rows): Edit
// to the title box, Save and Cancel back to Edit, Remove to Keep it, Keep it back to Remove; a removed row's focus goes to the next row's
// first control that can be used, else the row before's, else where the screen says (`focusWhenLast`).
import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { HabitRecord } from '@/engine/progress';
import { pruneTriage } from '@/engine/triage/evidence';
import { inDocument, type DocQuote } from '@/engine/triage/sections';
import { GAP_TOPIC_MAX, type Issue, type Triage } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { ISSUE_TITLE_LABEL } from '@/ui/copy-batch-13';
import {
  EDIT_ISSUE, KEEP_TRIAGE, REMOVE_ISSUE, REMOVE_ISSUE_ASK, REMOVE_ISSUE_CONFIRM, SAVE_ISSUE_EDIT, START_CANCEL, USE_SELECTED_WORDS,
} from '@/ui/copy-batch-14';
import { FOCUS } from '@/ui/focus';
import { QUIET, QUIET_CLASS } from '@/ui/session/parts';
import type { StepProps } from './TriageScreen';

const warn = (e: unknown) => console.warn('Could not save the triage.', e);

/** A row's first control that can be used, if it has one. */
const CONTROL = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]';
const firstControl = (row: Element | null | undefined): HTMLElement | null => row?.querySelector<HTMLElement>(CONTROL) ?? null;
type FocusTo = 'title' | 'edit' | 'remove' | 'keep';

/** The triage with one issue gone: off the list and out of the learner's order. */
export const withoutIssue = (t: Triage, issueId: string, now: number): Triage => ({
  ...t,
  issues: t.issues.filter((i) => i.id !== issueId),
  order: t.order.filter((id) => id !== issueId),
  updatedAt: now,
});

/** The triage with one issue's title (and a gap's topic) changed, and in the sweep its quote. */
export function withEdit(t: Triage, issueId: string, title: string, quote: DocQuote | null, now: number): Triage {
  return {
    ...t,
    issues: t.issues.map((i) =>
      i.id !== issueId ? i : { ...i, title, ...(i.gap !== null ? { gap: { ...i.gap, topic: title } } : {}), ...(quote !== null && i.quote !== null ? { quote } : {}) },
    ),
    updatedAt: now,
  };
}

export function IssueTools({
  issue,
  update,
  habitStore,
  selected = null,
  focusWhenLast,
}: {
  issue: Issue;
  update: StepProps['update'];
  /** The habit map, whose evidence from the issue goes with it. Absent: nothing of the map to change. */
  habitStore?: Pick<Store, 'getHabits' | 'saveHabits'>;
  /** In the sweep, the words now selected in the document, which an issue with a quote can take as its quote. */
  selected?: { quote: DocQuote | null; docText: string; sections: Parameters<typeof inDocument>[1] } | null;
  /** Where focus goes when the last issue on the list is removed (the row sits in an `li` of the list; its neighbours are its siblings). */
  focusWhenLast?: () => HTMLElement | null;
}) {
  const [mode, setMode] = useState<'idle' | 'edit' | 'remove'>('idle');
  const [title, setTitle] = useState(issue.title);
  const [quote, setQuote] = useState<DocQuote | null>(null);
  const titleId = useId();
  const busy = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  // Where focus goes once the step's result is on the page (it takes focus in the commit that shows it).
  const [focusTo, setFocusTo] = useState<FocusTo | null>(null);
  useLayoutEffect(() => {
    if (focusTo === null) return;
    root.current?.querySelector<HTMLElement>(`[data-tool="${focusTo}"]`)?.focus({ preventScroll: true });
    setFocusTo(null);
  }, [focusTo]);

  const canUse =
    issue.quote !== null &&
    selected !== null &&
    selected.quote !== null &&
    inDocument(selected.docText, selected.sections, selected.quote) &&
    (selected.quote.start !== issue.quote.start || selected.quote.end !== issue.quote.end);
  const trimmed = title.trim();
  const canSave = trimmed !== '' && (issue.gap === null || trimmed.length <= GAP_TOPIC_MAX) && (trimmed !== issue.title || quote !== null);

  const save = async () => {
    if (!canSave || busy.current) return;
    busy.current = true;
    try {
      await update((cur) => withEdit(cur, issue.id, trimmed, quote, Date.now()));
      setQuote(null);
      setMode('idle');
      setFocusTo('edit');
    } finally {
      busy.current = false;
    }
  };
  const remove = async () => {
    if (busy.current) return;
    busy.current = true;
    // The row and its neighbours as they stand now: the row goes with the issue, its neighbours (keyed by issue) stay.
    const row = root.current?.closest('li') ?? null;
    const after = row?.nextElementSibling;
    const before = row?.previousElementSibling;
    try {
      const next = await update((cur) => withoutIssue(cur, issue.id, Date.now())).finally(() => {
        // Once the row is off the page, focus goes to a neighbour, or where the screen says, never to nothing.
        if (row !== null && !row.isConnected) (firstControl(after) ?? firstControl(before) ?? focusWhenLast?.() ?? null)?.focus({ preventScroll: true });
      });
      if (habitStore) await habitStore.saveHabits(pruneTriage(await habitStore.getHabits<HabitRecord>(), next));
    } finally {
      busy.current = false;
    }
  };

  if (mode === 'remove') {
    return (
      <div ref={root} role="group" aria-label={REMOVE_ISSUE_ASK(issue.title)} className="mt-2 text-sm">
        <p className="mb-2">{REMOVE_ISSUE_ASK(issue.title)}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void remove().catch(warn)} className={QUIET_CLASS} style={QUIET}>
            {REMOVE_ISSUE_CONFIRM}
          </button>
          <button
            type="button"
            data-tool="keep"
            onClick={() => {
              setMode('idle');
              setFocusTo('remove');
            }}
            className={QUIET_CLASS}
            style={QUIET}
          >
            {KEEP_TRIAGE}
          </button>
        </div>
      </div>
    );
  }
  if (mode === 'edit') {
    return (
      <div ref={root} className="mt-2 text-sm">
        <label htmlFor={titleId} className="mb-1 block font-semibold">
          {ISSUE_TITLE_LABEL}
        </label>
        <input
          id={titleId}
          data-tool="title"
          value={title}
          maxLength={issue.gap !== null ? GAP_TOPIC_MAX : undefined}
          onChange={(e) => setTitle(e.target.value)}
          className={`mb-2 w-full rounded p-2 ${FOCUS}`}
          style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
        />
        {canUse && (
          <button type="button" aria-pressed={quote !== null} onClick={() => setQuote(quote === null ? selected!.quote : null)} className={`mb-2 ${QUIET_CLASS}`} style={QUIET}>
            {USE_SELECTED_WORDS}
          </button>
        )}
        {quote !== null && <q className="mb-2 block">{quote.text}</q>}
        <div className="flex gap-2">
          <button type="button" disabled={!canSave} onClick={() => void save().catch(warn)} className={QUIET_CLASS} style={QUIET}>
            {SAVE_ISSUE_EDIT}
          </button>
          <button
            type="button"
            onClick={() => {
              setTitle(issue.title);
              setQuote(null);
              setMode('idle');
              setFocusTo('edit');
            }}
            className={QUIET_CLASS}
            style={QUIET}
          >
            {START_CANCEL}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div ref={root} className="mt-2 flex gap-2">
      <button
        type="button"
        data-tool="edit"
        aria-label={`${EDIT_ISSUE} ${issue.title}`}
        onClick={() => {
          setTitle(issue.title);
          setMode('edit');
          setFocusTo('title');
        }}
        className={`text-sm ${QUIET_CLASS}`}
        style={QUIET}
      >
        {EDIT_ISSUE}
      </button>
      <button
        type="button"
        data-tool="remove"
        aria-label={`${REMOVE_ISSUE} ${issue.title}`}
        onClick={() => {
          setMode('remove');
          setFocusTo('keep');
        }}
        className={`text-sm ${QUIET_CLASS}`}
        style={QUIET}
      >
        {REMOVE_ISSUE}
      </button>
    </div>
  );
}
