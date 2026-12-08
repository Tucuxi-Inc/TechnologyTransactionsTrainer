// The sort (draft triage, Task 18; spec §6.5, §6.10): a call on each issue, the mentor's press on it, the learner's order, and for a
// product document or a question the product-counsel calls and the overall advice.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Catalog } from '@/content/catalog';
import type { Help } from '@/engine/session';
import type { HabitRecord } from '@/engine/progress';
import { applyTriage } from '@/engine/triage/evidence';
import { habitsForIssue } from '@/engine/triage/habits';
import { issueText, pressCall, pressDue } from '@/engine/triage/press';
import { issueComplete, productPress, productPressDue, type Needed } from '@/engine/triage/product';
import { ISSUE_TEXT_MAX, productLens, type DraftCall, type Issue, type Press, type Triage } from '@/engine/triage/types';
import type { CallResult, Purpose } from '@/provider/types';
import type { Store } from '@/store/db';
import {
  AREA_NAMES, ASK_LABEL, CALL_LABEL, CHANGE_CALL, DONE_SORTING, DRAFT_CALLS, FACT_LABEL, FALLBACK_LABEL, ISSUE_NEEDED, KEEP_CALL, MOVE_DOWN, MOVE_UP,
  NOT_ADDRESSED, ORDER_LINE, PRESS_REPLY_LABEL, QUESTION_FOR_OTHER_SIDE, QUESTION_FOR_TEAM, QUOTE_LABEL, REASON_LABEL, SORT_HEADING,
} from '@/ui/copy-batch-13';
import { ADVICE_NEEDED, CALL_SAVED, NO_CALL, PRESS_REPLY_NEEDED, PRESSING, SAVE_CALL, UNDO_REASON_NEEDED, UNDOABLE_NEEDED, UNSAVED_CALL } from '@/ui/copy-batch-14';
import { failMessage } from '@/ui/failures';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { HelpButtons } from '@/ui/HelpButtons';
import { CharCounter, MentorLine, PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS, sendable } from '@/ui/session/parts';
import { added, counting } from './countCalls';
import { IssueTools } from './IssueTools';
import { OverallAdvice } from './OverallAdvice';
import { Choices, fieldsOf, ProductCallRow, TextField, type CallFields } from './ProductCallRow';
import { ReadingStopped, type StepProps } from './TriageScreen';

/** What the sort reads beyond a step's props: the catalog's selection and cards, and the habit map it moves at "Done sorting". */
export interface SortExtras {
  selection: Pick<Catalog, 'index' | 'teachable' | 'order' | 'depth' | 'load'>;
  habitStore: Pick<Store, 'getHabits' | 'saveHabits'>;
}

/** Every line of what an issue still needs: batch 13's, and batch 14's for whether it can be undone. */
export const NEEDED: Readonly<Record<Needed, string>> = { ...ISSUE_NEEDED, undoable: UNDOABLE_NEEDED, undoReason: UNDO_REASON_NEEDED };
const DRAFT_CALL_OPTIONS = Object.entries(DRAFT_CALLS) as [DraftCall, string][];
const warn = (e: unknown) => console.warn('Could not save the triage.', e);

/** The issues in the learner's order: `order`'s ids first, then any issue it does not name, as listed. */
export function ordered(t: Triage): Issue[] {
  const byId = new Map(t.issues.map((i) => [i.id, i]));
  const first = t.order.map((id) => byId.get(id)).filter((i): i is Issue => i !== undefined);
  return [...first, ...t.issues.filter((i) => !t.order.includes(i.id))];
}

/**
 * The fields saved on an issue: on the product lens, the change, the alternative and the cost only for a change or a hold; on a draft,
 * the ask and the fallback only for a fight or a trade, and nothing of the product's. What does not go with the call is not kept.
 */
export function withFields(i: Issue, f: CallFields, lens: boolean): Issue {
  if (lens) {
    const changes = f.call === 'change' || f.call === 'hold';
    return {
      ...i, call: f.call, reason: f.reason.trim(), undoable: f.undoable, undoReason: f.undoReason.trim(), specialist: f.specialist === null ? null : f.specialist.trim(),
      ask: changes ? f.ask.trim() : '', fallback: changes ? f.fallback.trim() : '', cost: changes ? f.cost.trim() : '',
    };
  }
  const asks = f.call === 'fight' || f.call === 'trade';
  return { ...i, call: f.call, reason: f.reason.trim(), ask: asks ? f.ask.trim() : '', fallback: asks ? f.fallback.trim() : '' };
}

type Shared = StepProps & SortExtras & {
  signal: () => AbortSignal | undefined;
  /** A row says whether it has changes not yet saved, so "Done sorting" can name it and stay (fix round 1). */
  onUnsaved: (id: string, unsaved: boolean) => void;
  /** Where focus goes when the last issue is removed: the sort's heading. */
  focusWhenLast: () => HTMLElement | null;
};

/** The fields `withFields` would save that differ from the issue as kept: the row has changes not yet saved. */
const SAVED_KEYS = ['call', 'reason', 'ask', 'fallback', 'undoable', 'undoReason', 'specialist', 'cost'] as const;
const unsavedIn = (i: Issue, f: CallFields, lens: boolean): boolean => {
  const would = withFields(i, f, lens);
  return SAVED_KEYS.some((k) => would[k] !== i[k]);
};

/** The words of a help button: the issue's first habit's first criterion, from its card (no model call). */
const HELP_FIELD = { nudge: 'nudge', smaller: 'smaller', show: 'reasoning' } as const;
const HELP_KIND = { nudge: 'nudge', smaller: 'smaller', show: 'reveal' } as const;

/**
 * One issue in the sort: what it stands on (its quote, its fact, or for a gap its topic and question), the call form for its lens, the
 * save (held by `issueComplete`), the mentor's press when one is due once the call and reason are saved, the help buttons, and its
 * move buttons. Habits are fixed on the issue's first call (`habitsForIssue`, from the context as it stands then) and kept on later calls.
 */
function IssueRow({ issue, first, last, onMove, p }: { issue: Issue; first: boolean; last: boolean; onMove: (id: string, by: -1 | 1) => void; p: Shared }) {
  const t = p.triage;
  const lens = productLens(t);
  const facts = t.reading !== null && 'facts' in t.reading ? t.reading.facts : [];
  const [fields, setFields] = useState<CallFields>(() => fieldsOf(issue));
  const [needed, setNeeded] = useState<Needed[]>([]);
  const [saved, setSaved] = useState(false);
  const [pressing, setPressing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [reply, setReply] = useState(issue.press?.reply ?? '');
  const [helps, setHelps] = useState<{ h: Help | 'show'; text: string }[]>([]);
  const busy = useRef(false);
  const saveRef = useRef<HTMLButtonElement>(null);
  const callRef = useRef<HTMLInputElement>(null);
  const replyRef = useRef<HTMLTextAreaElement>(null);
  const focusReply = useRef(false);

  const set = (f: Partial<CallFields>) => {
    setFields((cur) => ({ ...cur, ...f }));
    setSaved(false);
  };

  // Whether the row holds changes the issue as kept does not: reported to the sort, for "Done sorting".
  const unsaved = unsavedIn(issue, fields, lens);
  useEffect(() => p.onUnsaved(issue.id, unsaved), [unsaved]);

  // A press that has just arrived takes focus into its reply box.
  useEffect(() => {
    if (issue.press !== null && focusReply.current) {
      focusReply.current = false;
      replyRef.current?.focus();
    }
  }, [issue.press?.at]);

  /** The press, when one is due on the issue as saved: one call, kept on the issue (`press`) with the call it was made on. */
  const pressIfDue = async (next: Triage) => {
    const now = next.issues.find((i) => i.id === issue.id);
    const signal = p.signal();
    if (now === undefined || signal?.aborted) return;
    const due = lens ? productPressDue(now) !== null : pressDue(now, next, p.selection.depth());
    if (!due) return;
    const tally: Partial<Record<Purpose, number>> = {};
    setPressing(true);
    try {
      const counted = counting(p.provider, tally);
      const r: CallResult<Press> | null = lens
        ? await productPress(counted, p.cleared, next, issue.id, p.vocabulary, signal)
        : await pressCall(counted, p.cleared, next, issue.id, await p.selection.load(now.habits), p.vocabulary, signal);
      if (r === null || signal?.aborted) return;
      focusReply.current = r.ok;
      await p.update((cur) => ({
        ...cur,
        issues: cur.issues.map((i) => (i.id === issue.id && i.press === null && r.ok ? { ...i, press: r.value } : i)),
        calls: added(cur.calls, tally),
        updatedAt: Date.now(),
      }));
      if (!r.ok && r.reason !== 'cancelled') setProblem(failMessage(p.provider.id, r.reason, 'own'));
    } finally {
      if (!signal?.aborted) setPressing(false);
    }
  };

  const save = async () => {
    if (busy.current) return;
    const missing = issueComplete(withFields(issue, fields, lens), t);
    setNeeded(missing);
    if (missing.length > 0) return;
    busy.current = true;
    setProblem(null);
    try {
      const next = await p.update((cur) => ({
        ...cur,
        issues: cur.issues.map((i) => {
          if (i.id !== issue.id) return i;
          const habits =
            i.habits.length === 0 && fields.call !== null
              ? habitsForIssue(p.selection, cur.context?.poles ?? {}, issueText(i, cur)).map((h) => h.habit)
              : i.habits;
          return { ...withFields(i, fields, lens), habits };
        }),
        updatedAt: Date.now(),
      }));
      // The row shows what was kept: a field withFields does not keep with this call (an ask after "accept") is cleared here too, so a
      // later save cannot bring it back (Task 18 minor).
      const kept = next.issues.find((i) => i.id === issue.id);
      if (kept) setFields(fieldsOf(kept));
      setSaved(true);
      await pressIfDue(next);
    } finally {
      busy.current = false;
    }
  };

  /**
   * Whether the press has an answer to keep: the app's rule for a learner's reply (`sendable`, more than blanks). Until it does, Keep my
   * call and Change my call cannot be pressed, and PRESS_REPLY_NEEDED says why (the lead's ruling: "Yes, require a reason").
   */
  const replied = sendable(reply);
  /** Keep my call, or change it: the learner's reply is kept on the press; the call stays the learner's own. */
  const answer = async (change: boolean) => {
    if (!sendable(reply)) return;
    await p.update((cur) => ({
      ...cur,
      issues: cur.issues.map((i) => (i.id === issue.id && i.press !== null ? { ...i, press: { ...i.press, reply: reply.trim() } } : i)),
      updatedAt: Date.now(),
    }));
    // Changing it: focus goes to the call as chosen, to choose again. Keeping it: to the save.
    if (change) (callRef.current?.closest('fieldset')?.querySelector<HTMLInputElement>('input:checked') ?? callRef.current)?.focus();
    else saveRef.current?.focus();
  };

  /** A help button: recorded on the issue, and the card's own words shown. No model call. */
  const help = (h: Help | 'show') => {
    const habits = issue.habits.length > 0 ? issue.habits : habitsForIssue(p.selection, t.context?.poles ?? {}, issueText(issue, t)).map((x) => x.habit);
    p.update((cur) => ({ ...cur, issues: cur.issues.map((i) => (i.id === issue.id ? { ...i, help: [...i.help, h] } : i)), updatedAt: Date.now() })).catch(warn);
    if (habits.length === 0) return;
    p.selection
      .load([habits[0]])
      .then((c) => {
        const criterion = c.habit(habits[0]).criteria[0];
        if (criterion === undefined) return;
        const text = h === 'smaller' ? criterion.smaller_steps[0] : criterion[HELP_FIELD[h] as 'nudge' | 'reasoning'];
        setHelps((cur) => [...cur, { h, text }]);
      })
      .catch((e: unknown) => console.warn("Could not load the habit's card.", e));
  };

  const asks = !lens && (fields.call === 'fight' || fields.call === 'trade');
  return (
    <article aria-label={issue.title} className="mb-4 rounded p-4" style={{ border: '1px solid var(--line)' }}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <h3 className="font-semibold">
          {issue.title} <span className="text-sm font-normal">({AREA_NAMES[issue.area] ?? issue.area})</span>
        </h3>
        <div className="flex gap-2">
          <button type="button" data-move={`${issue.id}:up`} disabled={first} onClick={() => onMove(issue.id, -1)} className={`text-sm ${QUIET_CLASS}`} style={QUIET}>
            {MOVE_UP(issue.title)}
          </button>
          <button type="button" data-move={`${issue.id}:down`} disabled={last} onClick={() => onMove(issue.id, 1)} className={`text-sm ${QUIET_CLASS}`} style={QUIET}>
            {MOVE_DOWN(issue.title)}
          </button>
        </div>
      </div>
      {/* Kept across an edit of the title (no key on it), so Save's focus lands on this row's Edit. */}
      <IssueTools issue={issue} update={p.update} habitStore={p.habitStore} focusWhenLast={p.focusWhenLast} />
      {issue.quote !== null && (
        <div className="mb-3 text-sm">
          <p className="font-semibold">{QUOTE_LABEL}</p>
          <q>{issue.quote.text}</q>
        </div>
      )}
      {issue.fact !== null && (
        <div className="mb-3 text-sm">
          <p className="font-semibold">{FACT_LABEL}</p>
          <p>{facts[issue.fact] ?? ''}</p>
        </div>
      )}
      {issue.gap !== null && (
        <div className="mb-3 text-sm">
          <p className="font-semibold">{NOT_ADDRESSED}</p>
          <p>
            {lens ? QUESTION_FOR_TEAM : QUESTION_FOR_OTHER_SIDE}: {issue.gap.question}
          </p>
        </div>
      )}

      {lens ? (
        <ProductCallRow name={issue.id} fields={fields} set={set} callRef={callRef} />
      ) : (
        <>
          <Choices legend={CALL_LABEL} name={`${issue.id}-call`} options={DRAFT_CALL_OPTIONS} value={fields.call as DraftCall | null} onChange={(call) => set({ call })} choiceRef={callRef} />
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
      <button ref={saveRef} type="button" onClick={() => void save().catch(warn)} className={`mb-2 ${QUIET_CLASS}`} style={QUIET}>
        {SAVE_CALL}
      </button>
      {saved && !pressing && (
        <p role="status" className="mb-2 text-sm">
          {CALL_SAVED}
        </p>
      )}
      {pressing && (
        <p role="status" className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
          {PRESSING}
        </p>
      )}
      {problem !== null && (
        <p role="alert" className="mb-2">
          {problem}
        </p>
      )}

      {issue.press !== null && (
        <div className="mt-3">
          <MentorLine text={issue.press.question} kind="press" />
          {issue.press.reply === null ? (
            <>
              <label htmlFor={`${issue.id}-reply`} className="mb-1 block text-sm font-semibold">
                {PRESS_REPLY_LABEL}
              </label>
              <textarea
                id={`${issue.id}-reply`}
                ref={replyRef}
                rows={2}
                value={reply}
                maxLength={ISSUE_TEXT_MAX}
                onChange={(e) => setReply(e.target.value)}
                className={`w-full rounded p-2 ${FOCUS}`}
                style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
              />
              <div className="mb-2">
                <CharCounter length={reply.length} max={ISSUE_TEXT_MAX} />
              </div>
              {!replied && (
                <p id={`${issue.id}-reply-needed`} className="mb-2 text-sm">
                  {PRESS_REPLY_NEEDED}
                </p>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!replied}
                  aria-describedby={replied ? undefined : `${issue.id}-reply-needed`}
                  onClick={() => void answer(false).catch(warn)}
                  className={QUIET_CLASS}
                  style={QUIET}
                >
                  {KEEP_CALL}
                </button>
                <button
                  type="button"
                  disabled={!replied}
                  aria-describedby={replied ? undefined : `${issue.id}-reply-needed`}
                  onClick={() => void answer(true).catch(warn)}
                  className={QUIET_CLASS}
                  style={QUIET}
                >
                  {CHANGE_CALL}
                </button>
              </div>
            </>
          ) : (
            issue.press.reply !== '' && (
              <p className="mb-2 text-sm">
                {PRESS_REPLY_LABEL}: {issue.press.reply}
              </p>
            )
          )}
        </div>
      )}

      <div className="mt-3">
        {helps.map((x, n) => (
          <MentorLine key={`${x.h}-${n}`} text={x.text} kind={HELP_KIND[x.h]} />
        ))}
        <HelpButtons onHelp={help} />
      </div>
    </article>
  );
}

/**
 * The sort (§6.5; §6.10 for a product document or a question). For each issue the learner makes a call with their reason (and for a
 * fight or trade the ask and fallback; on the product lens, whether it can be undone first, the call, the change, the alternative and
 * what it costs the team, and the specialist flag), saved only when `issueComplete` finds nothing missing. Once a call and its reason are
 * saved, the mentor presses when one is due (`pressDue`/`pressCall` on a draft, `productPressDue`/`productPress` on the product lens),
 * once per issue; the learner keeps or changes their call, and the list records the learner's call, never the press. The issues are put
 * in order with up and down buttons (keyboard-operable; no drag). The help buttons show the issue's first habit's first criterion's
 * nudge, smaller step or reasoning from its card, with no call, recorded on the issue. On the product lens, the overall advice stands
 * at the top. "Done sorting" folds the triage's calls into the habit map (`applyTriage`, then `saveHabits`) and goes on to depth.
 */
export function SortStep(props: StepProps & SortExtras) {
  const { triage: t, update, habitStore, reading } = props;
  const lens = productLens(t);
  const [moved, setMoved] = useState<{ id: string; by: -1 | 1 } | null>(null);
  const [problem, setProblem] = useState<string[]>([]);
  // The issues Done sorting named for having no call (A11), by id: each line goes once its issue has a call.
  const [noCall, setNoCall] = useState<string[]>([]);
  // The rows with changes not yet saved, by issue id.
  const unsaved = useRef(new Set<string>());
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController();
    ctrl.current = c;
    return () => c.abort();
  }, []);
  const onUnsaved = (id: string, is: boolean) => {
    if (is) return void unsaved.current.add(id);
    unsaved.current.delete(id);
    // A row saved since Done sorting named it: its "Still needed" line goes (Task 18 minor).
    const title = t.issues.find((i) => i.id === id)?.title;
    if (title !== undefined) setProblem((cur) => (cur.includes(UNSAVED_CALL(title)) ? cur.filter((l) => l !== UNSAVED_CALL(title)) : cur));
  };
  const sectionRef = useRef<HTMLElement>(null);
  const focusWhenLast = () => sectionRef.current?.querySelector<HTMLElement>('[data-stage-heading]') ?? null;
  const shared: Shared = { ...props, signal: () => ctrl.current?.signal, onUnsaved, focusWhenLast };
  const rows = ordered(t);

  // After a move, focus stays with the moved row's button, or its other one where that button is now at an end.
  useLayoutEffect(() => {
    if (moved === null) return;
    const at = (dir: string) => document.querySelector<HTMLButtonElement>(`[data-move="${moved.id}:${dir}"]`);
    const same = at(moved.by < 0 ? 'up' : 'down');
    (same && !same.disabled ? same : at(moved.by < 0 ? 'down' : 'up'))?.focus();
    setMoved(null);
  }, [moved]);

  const move = (id: string, by: -1 | 1) => {
    update((cur) => {
      const order = ordered(cur).map((i) => i.id);
      const from = order.indexOf(id);
      const to = from + by;
      if (from < 0 || to < 0 || to >= order.length) return cur;
      [order[from], order[to]] = [order[to], order[from]];
      return { ...cur, order, updatedAt: Date.now() };
    })
      .then(() => setMoved({ id, by }))
      .catch(warn);
  };

  /**
   * Done sorting stays on the sort while anything is still needed: a row with changes not yet saved is named, one line each, and is
   * never saved here (a save may draw a press the learner should see); an issue with no call is named, one line each (the lead's
   * ruling on A11: "require a call"); on a product triage, the overall advice.
   */
  const done = async () => {
    const lines = rows.filter((i) => unsaved.current.has(i.id)).map((i) => UNSAVED_CALL(i.title));
    const uncalled = rows.filter((i) => i.call === null && !unsaved.current.has(i.id)).map((i) => i.id);
    if (lens && t.advice === null) lines.push(ADVICE_NEEDED);
    setProblem(lines);
    setNoCall(uncalled);
    if (lines.length > 0 || uncalled.length > 0) return;
    const records = await habitStore.getHabits<HabitRecord>();
    await habitStore.saveHabits(applyTriage(records, { ...t, updatedAt: Date.now() }));
    await update((cur) => ({ ...cur, step: 'depth', updatedAt: Date.now() }));
  };
  // What Done sorting found still needed: the rows not yet saved and the advice, then each issue named for having no call that still
  // has none (one given a call since loses its line).
  const still = [...problem, ...rows.filter((i) => i.call === null && noCall.includes(i.id)).map((i) => NO_CALL(i.title))];

  return (
    <section ref={sectionRef} style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-4 text-2xl">{SORT_HEADING}</FocusHeading>
      <ReadingStopped reading={reading} />
      {lens && <OverallAdvice {...props} />}
      <p className="mb-3">{ORDER_LINE}</p>
      <ol className="mb-6">
        {rows.map((i, n) => (
          <li key={i.id}>
            <IssueRow issue={i} first={n === 0} last={n === rows.length - 1} onMove={move} p={shared} />
          </li>
        ))}
      </ol>
      {still.length > 0 && (
        <div role="alert" className="mb-4">
          {still.map((line, n) => (
            // By place: two rows may share a title, and so a line.
            <p key={n}>{line}</p>
          ))}
        </div>
      )}
      <button type="button" onClick={() => void done().catch(warn)} className={PRIMARY_CLASS} style={PRIMARY}>
        {DONE_SORTING}
      </button>
    </section>
  );
}
