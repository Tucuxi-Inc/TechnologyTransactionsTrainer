// The product-counsel calls on one issue in the sort (draft triage, Task 18; spec §6.10, rev. 12-07), and the form parts the sort's
// rows share: a group of choices and a capped text box. The learner's own fields only; nothing here calls a model.
import { useId } from 'react';
import { SPECIALIST_MAX } from '@/engine/triage/product';
import { ISSUE_TEXT_MAX, type DraftCall, type Issue, type ProductCall } from '@/engine/triage/types';
import {
  ALTERNATIVE_LABEL, CALL_LABEL, CHANGE_LABEL, COST_HINT, COST_LABEL, NO, PRODUCT_CALLS, REASON_LABEL, SPECIALIST_FLAG, SPECIALIST_QUESTION_LABEL,
  UNDOABLE_QUESTION, YES,
} from '@/ui/copy-batch-13';
import { UNDO_REASON_LABEL } from '@/ui/copy-batch-14';
import { FOCUS } from '@/ui/focus';
import { CharCounter } from '@/ui/session/parts';

/** What the learner fills in on one issue before saving it: the issue's own fields, held on the screen until saved. */
export type CallFields = Pick<Issue, 'reason' | 'ask' | 'fallback' | 'undoable' | 'undoReason' | 'specialist' | 'cost'> & { call: DraftCall | ProductCall | null };

/** One issue's fields as kept. */
export const fieldsOf = (i: Issue): CallFields => ({
  call: i.call, reason: i.reason, ask: i.ask, fallback: i.fallback, undoable: i.undoable, undoReason: i.undoReason, specialist: i.specialist, cost: i.cost,
});

const BOX = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };

/** A group of choices, one at most chosen, named by its legend; every choice is reached and chosen with the keyboard (Space). */
export function Choices<K extends string>({
  legend, name, options, value, onChange, choiceRef,
}: {
  legend: string;
  name: string;
  options: readonly (readonly [K, string])[];
  value: K | null;
  onChange: (k: K) => void;
  /** The group's first choice, for a screen that moves focus to it. */
  choiceRef?: React.Ref<HTMLInputElement>;
}) {
  return (
    <fieldset className="mb-3">
      <legend className="mb-1 text-sm font-semibold">{legend}</legend>
      <div className="flex flex-wrap gap-3">
        {options.map(([k, label], n) => (
          <label key={k} className="inline-flex items-center gap-1">
            <input
              ref={n === 0 ? choiceRef : undefined}
              type="radio"
              name={name}
              checked={value === k}
              onChange={() => onChange(k)}
              className={FOCUS}
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** A text box of the learner's own words, capped at `max` characters with a live counter, and an optional hint read as its description. */
export function TextField({ label, value, onChange, max = ISSUE_TEXT_MAX, hint, rows = 2 }: {
  label: string; value: string; onChange: (v: string) => void; max?: number; hint?: string; rows?: number;
}) {
  const id = useId();
  return (
    <div className="mb-3">
      <label htmlFor={id} className="mb-1 block text-sm font-semibold">
        {label}
      </label>
      {hint !== undefined && (
        <p id={`${id}-hint`} className="mb-1 text-sm" style={{ color: 'var(--muted)' }}>
          {hint}
        </p>
      )}
      <textarea
        id={id}
        rows={rows}
        value={value}
        maxLength={max}
        aria-describedby={hint !== undefined ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value.slice(0, max))}
        className={`w-full rounded p-2 ${FOCUS}`}
        style={BOX}
      />
      <CharCounter length={value.length} max={max} />
    </div>
  );
}

const PRODUCT_CALL_OPTIONS = Object.entries(PRODUCT_CALLS) as [ProductCall, string][];
const YES_NO = [['yes', YES], ['no', NO]] as const;

/**
 * The product calls on one issue (§6.10), in the order they are asked: whether it can be undone, yes or no, with the learner's reason
 * (asked first: the issue is not saved until it is answered, `issueComplete`); the call; for a change before launch or a hold, the change
 * required, the lighter change or alternative that still meets the team's goal, and what it costs the team; the learner's reason; and the
 * specialist flag with the question for them. A gap takes the same calls.
 */
export function ProductCallRow({ name, fields, set, callRef }: {
  /** Unique to the row: the name of its choice groups. */
  name: string;
  fields: CallFields;
  set: (f: Partial<CallFields>) => void;
  callRef?: React.Ref<HTMLInputElement>;
}) {
  const changes = fields.call === 'change' || fields.call === 'hold';
  return (
    <>
      <Choices
        legend={UNDOABLE_QUESTION}
        name={`${name}-undo`}
        options={YES_NO}
        value={fields.undoable === null ? null : fields.undoable ? 'yes' : 'no'}
        onChange={(k) => set({ undoable: k === 'yes' })}
      />
      <TextField label={UNDO_REASON_LABEL} value={fields.undoReason} onChange={(undoReason) => set({ undoReason })} />
      <Choices legend={CALL_LABEL} name={`${name}-call`} options={PRODUCT_CALL_OPTIONS} value={fields.call as ProductCall | null} onChange={(call) => set({ call })} choiceRef={callRef} />
      {changes && (
        <>
          <TextField label={CHANGE_LABEL} value={fields.ask} onChange={(ask) => set({ ask })} />
          <TextField label={ALTERNATIVE_LABEL} value={fields.fallback} onChange={(fallback) => set({ fallback })} />
          <TextField label={COST_LABEL} hint={COST_HINT} value={fields.cost} onChange={(cost) => set({ cost })} />
        </>
      )}
      <TextField label={REASON_LABEL} value={fields.reason} onChange={(reason) => set({ reason })} rows={3} />
      <label className="mb-2 inline-flex items-center gap-2">
        <input type="checkbox" checked={fields.specialist !== null} onChange={(e) => set({ specialist: e.target.checked ? '' : null })} className={FOCUS} />
        {SPECIALIST_FLAG}
      </label>
      {fields.specialist !== null && (
        <TextField label={SPECIALIST_QUESTION_LABEL} value={fields.specialist} max={SPECIALIST_MAX} onChange={(specialist) => set({ specialist })} />
      )}
    </>
  );
}
