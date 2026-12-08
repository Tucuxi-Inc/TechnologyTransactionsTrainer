// The overall advice at the top of a product document's or a question's list (draft triage, Task 18; spec §6.10): launch as envisioned,
// launch with these changes, or not yet, written as to a business colleague in five sentences or fewer.
import { useEffect, useId, useRef, useState } from 'react';
import { sentencesOf } from '@/engine/generate-checks';
import { ADVICE_SENTENCES_MAX, ADVICE_TARGET, adviceDue, adviceFindings, productPress } from '@/engine/triage/product';
import type { Triage } from '@/engine/triage/types';
import type { Purpose } from '@/provider/types';
import { ADVICE_LINE, ADVICE_OPTIONS, ADVICE_TOO_LONG, OVERALL_HEADING } from '@/ui/copy-batch-13';
import { ADVICE_SENTENCES, CALL_SAVED, SAVE_ADVICE } from '@/ui/copy-batch-14';
import { failMessage } from '@/ui/failures';
import { CappedBox, MentorLine, QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { added, counting } from './countCalls';
import type { StepProps } from './TriageScreen';

type Overall = NonNullable<Triage['advice']>['overall'];
const OPTIONS = Object.entries(ADVICE_OPTIONS) as [Overall, string][];

/** The sentences of the learner's advice, as the device counts them (`adviceFindings`). */
const sentencesIn = (text: string): number => sentencesOf(text).filter((s) => s.trim() !== '').length;

/**
 * The overall advice (§6.10): one of the three choices and the learner's words, the five-sentence limit shown beside a live count and
 * held on the device (`adviceFindings`: advice past it is not saved, and never sent). Saved advice of "not yet" with no path draws
 * one press (`adviceDue`, `productPress` with no issue), recorded as a press turn targeted `ADVICE_TARGET` and shown as a mentor line.
 */
export function OverallAdvice({ triage: t, cleared, provider, vocabulary, update }: Pick<StepProps, 'triage' | 'cleared' | 'provider' | 'vocabulary' | 'update'>) {
  const [overall, setOverall] = useState<Overall | null>(t.advice?.overall ?? null);
  const [text, setText] = useState(t.advice?.text ?? '');
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const busy = useRef(false);
  const ids = { heading: useId(), box: useId() };
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => {
    const c = new AbortController();
    ctrl.current = c;
    return () => c.abort();
  }, []);

  const tooLong = adviceFindings(text).length > 0;
  const presses = t.turns.filter((x) => x.kind === 'press' && x.target === ADVICE_TARGET);

  const save = async () => {
    if (busy.current || overall === null || tooLong) return;
    busy.current = true;
    setProblem(null);
    const signal = ctrl.current?.signal;
    try {
      const next = await update((cur) => ({ ...cur, advice: { overall, text: text.trim() }, updatedAt: Date.now() }));
      setSaved(true);
      if (!adviceDue(next) || signal?.aborted) return;
      const tally: Partial<Record<Purpose, number>> = {};
      const r = await productPress(counting(provider, tally), cleared, next, null, vocabulary, signal);
      if (r === null || signal?.aborted) return;
      await update((cur) => ({
        ...cur,
        turns: r.ok && adviceDue(cur) ? [...cur.turns, { at: Date.now(), text: r.value.question, kind: 'press', target: ADVICE_TARGET }] : cur.turns,
        calls: added(cur.calls, tally),
        updatedAt: Date.now(),
      }));
      if (!r.ok && r.reason !== 'cancelled') setProblem(failMessage(provider.id, r.reason, 'own'));
    } finally {
      busy.current = false;
    }
  };

  return (
    <section aria-labelledby={ids.heading} className="mb-8 rounded p-4" style={{ border: '1px solid var(--line)' }}>
      <h3 id={ids.heading} className="mb-2 text-lg font-semibold">
        {OVERALL_HEADING}
      </h3>
      <div role="radiogroup" aria-label={OVERALL_HEADING} className="mb-3 flex flex-wrap gap-3">
        {OPTIONS.map(([k, label]) => (
          <label key={k} className="inline-flex items-center gap-1">
            <input
              type="radio"
              name={`${ids.heading}-overall`}
              checked={overall === k}
              onChange={() => {
                setOverall(k);
                setSaved(false);
              }}
            />
            {label}
          </label>
        ))}
      </div>
      <p className="mb-2 text-sm">{ADVICE_LINE}</p>
      <CappedBox
        id={ids.box}
        label={OVERALL_HEADING}
        value={text}
        onChange={(v) => {
          setText(v);
          setSaved(false);
        }}
      />
      <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
        {ADVICE_SENTENCES(sentencesIn(text), ADVICE_SENTENCES_MAX)}
      </p>
      {tooLong && (
        <p role="alert" className="mb-2">
          {ADVICE_TOO_LONG(sentencesIn(text))}
        </p>
      )}
      <button type="button" onClick={() => void save().catch((e: unknown) => console.warn('Could not save the advice.', e))} className={QUIET_CLASS} style={QUIET}>
        {SAVE_ADVICE}
      </button>
      {saved && (
        <p role="status" className="mt-2 text-sm">
          {CALL_SAVED}
        </p>
      )}
      <div className="mt-4">
        {presses.map((x, n) => (
          <MentorLine key={`${x.at}-${n}`} text={x.text} kind="press" />
        ))}
      </div>
      {problem !== null && (
        <p role="alert" className="mb-2">
          {problem}
        </p>
      )}
    </section>
  );
}
