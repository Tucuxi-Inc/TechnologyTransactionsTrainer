import type { ReactNode } from 'react';
import type { Scenario } from '@/content/schema';
import { MAX_ANSWER_CHARS } from '@/engine/budget';
import type { Turn } from '@/engine/session';
import { OWN_LINE } from '@/engine/own/plan';
import { BUILT_ON_EARLIER_LINE } from '@/ui/copy-batch-12';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { COULD_NOT_ASSESS, STRUGGLING } from '@/ui/failures';
import { RECOMMENDATION_NOTE } from '@/legal/provider-notice';import { Glossed, type GlossProps } from '@/ui/Gloss';
import type { Problem } from './useSession';
import '../motion.css';

export { COULD_NOT_ASSESS };

/** Within this many characters of the cap, what is left is announced. */
export const NEAR_CAP = 100;

/** The line that says a model wrote the scenario, its questions and its checklist (ReflectStage exports it too). */
export const generatedLine = (model: string): string =>
  `This scenario, its questions and its checklist were written by an AI model (${model}). No expert has reviewed them.`;

/** The models a written scenario names: both (M139) when it was built on one another model wrote, both recorded; null otherwise. */
function twoModels(s: Pick<Scenario, 'generator_model' | 'earlier_model'>): [string, string] | null {
  const now = (s.generator_model ?? '').trim();
  const before = (s.earlier_model ?? '').trim();
  return now !== '' && before !== '' && now !== before ? [now, before] : null;
}

/**
 * The line saying a model wrote what is shown, wherever it is shown: for a written (generated) scenario, with
 * `unknown` when no model is named, or both models (`BUILT_ON_EARLIER_LINE`) when it was built on one another model wrote; for the
 * learner's own scenario, OWN_LINE. Null for a seed.
 */
export const scenarioLine = (s: Pick<Scenario, 'source' | 'generator_model' | 'earlier_model'>): string | null => {
  if (s.source === 'own') return OWN_LINE;
  if (s.source !== 'generated') return null;
  const both = twoModels(s);
  return both ? BUILT_ON_EARLIER_LINE(...both) : generatedLine(s.generator_model ?? 'unknown');
};

/**
 * The line a part of the session screen says again below the title (a read, Reflect's foot): OWN_LINE on the learner's own scenario, as
 * before; nothing on a written one, whose `generatedLine` is said once on any screen, under the title, which is always there (the design
 * session's ruling, Task 20).
 */
export const sayAgainLine = (s: Pick<Scenario, 'source' | 'generator_model' | 'earlier_model'>): string | null => (s.source === 'own' ? scenarioLine(s) : null);


export const PRIMARY = { background: 'var(--accent)', color: 'var(--sheet)' };
export const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };
export const PRIMARY_CLASS = `rounded px-4 py-2 font-semibold disabled:opacity-50 ${FOCUS}`;
export const QUIET_CLASS = `rounded px-3 py-1 disabled:opacity-50 ${FOCUS}`;

const TAGS: Partial<Record<NonNullable<Turn['kind']>, string>> = { nudge: 'nudge', smaller: 'smaller question', press: 'one more thing' };

/** A line the mentor speaks: the only text set in the voice font. With `gloss`, its legal terms are glossed (Gloss.tsx). */
export function MentorLine({ text, kind, arrive, italic, gloss }: { text: string; kind?: Turn['kind']; arrive?: boolean; italic?: boolean; gloss?: GlossProps }) {
  const tag = kind ? TAGS[kind] : undefined;
  return (
    <div className={`mb-4${arrive ? ' arrive' : ''}`}>
      <div className="text-xs font-bold" style={{ color: 'var(--muted)', fontFamily: 'var(--font-ui)' }}>
        Mentor
        {tag && (
          // The words are in --muted, which is readable at this size; the dot carries the nudge colour.
          <span data-tag="" className="ml-2 inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--muted)' }}>
            <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: 'var(--nudge)' }} />
            {tag}
          </span>
        )}
      </div>
      <p
        data-speaker="mentor"
        className="max-w-prose text-lg whitespace-pre-line"
        style={{ fontFamily: 'var(--font-voice)', fontStyle: italic ? 'italic' : undefined }}
      >
        {gloss ? <Glossed text={text} {...gloss} /> : text}
      </p>
    </div>
  );
}

export function LearnerBubble({ text, arrive }: { text: string; arrive?: boolean }) {
  return (
    <p
      data-speaker="learner"
      className={`mb-4 ml-auto w-fit max-w-prose rounded-xl rounded-br px-3 py-2 whitespace-pre-line${arrive ? ' arrive' : ''}`}
      style={{ background: 'var(--bubble)', fontFamily: 'var(--font-ui)' }}
    >
      {text}
    </p>
  );
}

/** The simulated colleague: always labelled as simulated. With `gloss`, the line's legal terms are glossed. */
export function ColleagueLine({ who, text, arrive, gloss }: { who: string; text: string; arrive?: boolean; gloss?: GlossProps }) {
  return (
    <div data-speaker="colleague" className={`mb-4${arrive ? ' arrive' : ''}`} style={{ fontFamily: 'var(--font-ui)' }}>
      <div className="text-xs font-bold" style={{ color: 'var(--muted)' }}>
        {who} <span>(simulated)</span>
      </div>
      <p className="max-w-prose">{gloss ? <Glossed text={text} {...gloss} /> : text}</p>
    </div>
  );
}

/**
 * Two unusable replies running (SessionApi.struggling), said under a line's own `sentence`: STRUGGLING, with the note that a
 * model is recommended on capability only (R30, R41). STRUGGLING is not said twice where it is already the line's sentence.
 * ProblemLine's and the own Reflect's line use it.
 */
export function StrugglingLines({ sentence }: { sentence: string }) {
  return (
    <>
      {sentence !== STRUGGLING && <p className="mb-2">{STRUGGLING}</p>}
      <p className="mb-2 text-sm">{RECOMMENDATION_NOTE}</p>
    </>
  );
}

/**
 * What went wrong, in a plain sentence, with Try again and (where the step allows it) Move on; while the model is
 * struggling (Problem.struggling), STRUGGLING and RECOMMENDATION_NOTE under the sentence.
 * Try again is disabled while there is nothing to send, as Send is.
 */
export function ProblemLine({
  problem,
  onRetry,
  onMoveOn,
  disabled,
  canRetry = true,
}: {
  problem: Problem;
  onRetry: () => void;
  onMoveOn?: () => void;
  disabled?: boolean;
  /** false while the box is empty: there is nothing to try again with. */
  canRetry?: boolean;
}) {
  const sentence = problem.kind === 'could_not_assess' ? COULD_NOT_ASSESS : problem.message;
  return (
    <div role="alert" className="my-3 rounded p-3" style={{ border: '1px solid var(--line)', background: 'var(--margin)', fontFamily: 'var(--font-ui)' }}>
      <p className="mb-2">{sentence}</p>
      {problem.struggling && <StrugglingLines sentence={sentence} />}
      <div className="flex gap-2">
        <button type="button" onClick={onRetry} disabled={disabled || !canRetry} className={QUIET_CLASS} style={QUIET}>
          Try again
        </button>
        {onMoveOn && (
          <button type="button" onClick={onMoveOn} disabled={disabled} className={QUIET_CLASS} style={QUIET}>
            Move on
          </button>
        )}
      </div>
    </div>
  );
}

/** A text box capped at MAX_ANSWER_CHARS with a live counter; typing stops at the cap. */
export function CappedBox({
  label,
  value,
  onChange,
  disabled,
  rows = 3,
  id,
  home,
  describedBy,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  rows?: number;
  id: string;
  /** The id of what the box answers, read out as its description. */
  describedBy?: string;
  /** Where focus returns when an action leaves it nowhere. */
  home?: boolean;
}) {
  return (
    <div className="mb-2" style={{ fontFamily: 'var(--font-ui)' }}>
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <textarea
        id={id}
        rows={rows}
        value={value}
        maxLength={MAX_ANSWER_CHARS}
        disabled={disabled}
        data-home={home ? '' : undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value.slice(0, MAX_ANSWER_CHARS))}
        className={`w-full rounded p-2 disabled:opacity-60 ${FOCUS}`}
        style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
      />
      <CharCounter length={value.length} max={MAX_ANSWER_CHARS} />
    </div>
  );
}

/** How much of a capped box is used. Not announced on every keystroke; only the last stretch is. */
export function CharCounter({ length, max }: { length: number; max: number }) {
  const left = max - length;
  return (
    <>
      <div className="text-right text-xs" style={{ color: 'var(--muted)', fontFamily: 'var(--font-ui)' }}>
        {`${length} / ${max}`}
      </div>
      <div aria-live="polite" className="sr-only">
        {left <= NEAR_CAP ? `${left} characters left` : ''}
      </div>
    </>
  );
}

export const sendable = (text: string): boolean => text.trim() !== '';

export function MarginHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mt-4 mb-2 text-sm font-bold" style={{ color: 'var(--muted)', fontFamily: 'var(--font-ui)' }}>
      {children}
    </h3>
  );
}

/** A stage's heading. It takes focus when it mounts (a new stage, or a new point in Analyse). */
export function StageHeading({ children }: { children: ReactNode }) {
  return (
    <FocusHeading className="mb-3 text-lg font-semibold" style={{ fontFamily: 'var(--font-ui)' }}>
      {children}
    </FocusHeading>
  );
}
