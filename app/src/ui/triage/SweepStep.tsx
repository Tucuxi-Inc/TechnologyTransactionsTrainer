import { useEffect, useId, useRef, useState } from 'react';
import { coachDue, coachSweep, coachTurn, recordSweepHelp, type CoachMoment, type SweepHelp } from '@/engine/triage/coach';
import { nextChunk } from '@/engine/triage/issues';
import { inDocument, type DocQuote } from '@/engine/triage/sections';
import { kindsFor } from '@/engine/triage/topics';
import { GAP_QUESTION_MAX, GAP_TOPIC_MAX, ISSUES_MAX, productLens, type Issue, type Triage } from '@/engine/triage/types';
import type { Purpose } from '@/provider/types';
import {
  ADD_GAP, ADD_ISSUE, AREA_LABEL, AREA_NAMES, DOES_ADDRESS, FACT_LABEL, GAP_TOPIC_LABEL, ISSUE_TITLE_LABEL, ISSUES_LIST_HEADING, MENTOR_STILL_READING,
  NOT_ADDRESSED, QUESTION_FOR_OTHER_SIDE, QUESTION_FOR_TEAM, QUOTE_HINT, QUOTE_LABEL, SWEEP_DONE, SWEEP_HEADING, SWEEP_LINE_DOCUMENT,
  SWEEP_LINE_QUESTION,
} from '@/ui/copy-batch-13';
import { CHOOSE_ONE, TO_SORT } from '@/ui/copy-batch-14';
import { failMessage } from '@/ui/failures';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { HelpButtons } from '@/ui/HelpButtons';
import { MentorLine, PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS } from '@/ui/session/parts';
import { added, counting } from './countCalls';
import type { Store } from '@/store/db';
import { DocumentView } from './DocumentView';
import { IssueTools } from './IssueTools';
import { ReadingStopped, type StepProps } from './TriageScreen';

const BOX = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };
const INPUT = `w-full rounded p-2 ${FOCUS}`;
const warn = (e: unknown) => console.warn('Could not save the triage.', e);

/** A new issue, nothing decided yet: tied to exactly one of a quote, a fact and a gap, its habits fixed later, when its call is made. */
const newIssue = (over: Pick<Issue, 'title' | 'area' | 'quote' | 'fact' | 'gap'>): Issue => ({
  id: crypto.randomUUID(),
  ...over,
  call: null,
  reason: '',
  ask: '',
  fallback: '',
  undoable: null,
  undoReason: '',
  specialist: null,
  cost: '',
  habits: [],
  help: [],
  press: null,
  depth: null,
  revisedAfterDepth: false,
});

/** The silence a coach turn was raised from, by its target (`silence:<topic id>`), or null for an area's. */
const silenceOf = (turn: Triage['turns'][number]): string | null => (turn.target?.startsWith('silence:') ? turn.target.slice('silence:'.length) : null);

/** An area picker: the lens's areas by name, with an empty first choice. */
function AreaPicker({ kinds, value, onChange }: { kinds: readonly string[]; value: string; onChange: (v: string) => void }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-sm font-semibold">{AREA_LABEL}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} className={INPUT} style={BOX}>
        <option value="">{CHOOSE_ONE}</option>
        {kinds.map((k) => (
          <option key={k} value={k}>
            {AREA_NAMES[k] ?? k}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * The sweep (spec §6.4, §6.10). The learner lists the issues they see; the mentor hands them no list. An issue is a title in their words
 * and its area, tied to words they select in the document (`DocumentView`, held to the document by `inDocument`) or, for a typed
 * question, to one of its facts. A gap is something the document does not address: its topic in their words, its area and their
 * question for the team (or, in an agreement, the other side), with no quote. The coach (`coachSweep`, when `coachDue` says one is due)
 * is asked as each issue or gap is added and when they say they are done, and as far as the level allows: guided as they go, supported
 * and independent only when done. A help button is recorded on the sweep first, then asks the coach once. Each coach question is a
 * mentor line, saved in `turns`. A line raised from a silence carries "The document does address this": it dismisses the silence on the
 * device, with no call, and is never a finding. The counsel's questions and the hidden reading are never shown: they reach the learner
 * only as the mentor's questions. Leaving the screen aborts a coach call in flight.
 */
export function SweepStep({
  triage: t,
  cleared,
  provider,
  vocabulary,
  update,
  reading,
  habitStore,
}: StepProps & { /** The habit map, whose evidence from a removed issue goes with it (the app's store; absent in a bare test). */ habitStore?: Pick<Store, 'getHabits' | 'saveHabits'> }) {
  const doc = 'sections' in t.source ? t.source : null;
  const facts = t.reading !== null && 'facts' in t.reading ? t.reading.facts : [];
  const kinds = kindsFor(t);
  const [title, setTitle] = useState('');
  const [area, setArea] = useState('');
  const [quote, setQuote] = useState<DocQuote | null>(null);
  const [fact, setFact] = useState('');
  const [gapTopic, setGapTopic] = useState('');
  const [gapArea, setGapArea] = useState('');
  const [gapQuestion, setGapQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const ids = { quote: useId() };
  const ctrl = useRef<AbortController | null>(null);
  // The Add issue form's title box: where focus goes when the last issue is removed (the list and its heading go with it).
  const addTitleRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const c = new AbortController();
    ctrl.current = c;
    return () => c.abort();
  }, []);

  const full = t.issues.length >= ISSUES_MAX;
  const tied = doc !== null ? quote !== null && inDocument(doc.docText, doc.sections, quote) : fact !== '' && Number(fact) < facts.length;
  // Not while the coach is being asked: two calls at once could raise the same target twice and spend the guided coach's allowance.
  const canAdd = !asking && !full && title.trim() !== '' && kinds.includes(area) && tied;
  const canGap = !asking && !full && gapTopic.trim() !== '' && kinds.includes(gapArea) && gapQuestion.trim() !== '';

  /** The coach, when one is due for `base` at `m` (or for the help button `help`): one call, its question kept as a coach turn. */
  const coach = async (base: Triage, m: CoachMoment, help?: SweepHelp) => {
    const signal = ctrl.current?.signal;
    const due = coachDue(base, m, help);
    if (due === null || signal?.aborted) return;
    const tally: Partial<Record<Purpose, number>> = {};
    setAsking(true);
    try {
      const r = await coachSweep(counting(provider, tally), cleared, base, m, vocabulary, signal, help);
      if (r === null || signal?.aborted) return;
      await update((cur) => ({
        ...cur,
        turns: r.ok ? [...cur.turns, coachTurn(r.value, due, Date.now(), help)] : cur.turns,
        calls: added(cur.calls, tally),
        updatedAt: Date.now(),
      }));
      // The learner asked: a coach that could not answer says so. Unasked, the sweep goes on without it.
      if (!r.ok && help !== undefined && r.reason !== 'cancelled') setProblem(failMessage(provider.id, r.reason, 'own'));
    } finally {
      if (!signal?.aborted) setAsking(false);
    }
  };

  /** The issue or gap on the list, then the coach as the level allows on 'added'. */
  const add = async (issue: Issue) => {
    const next = await update((cur) => ({ ...cur, issues: [...cur.issues, issue], order: [...cur.order, issue.id], updatedAt: Date.now() }));
    await coach(next, { when: 'added', issueId: issue.id });
  };
  const addIssue = () => {
    if (!canAdd) return;
    const issue = newIssue({ title: title.trim(), area, quote: doc !== null ? quote : null, fact: doc !== null ? null : Number(fact), gap: null });
    setTitle('');
    setArea('');
    setQuote(null);
    setFact('');
    add(issue).catch(warn);
  };
  const addGap = () => {
    if (!canGap) return;
    const topic = gapTopic.trim();
    const issue = newIssue({ title: topic, area: gapArea, quote: null, fact: null, gap: { topic, question: gapQuestion.trim() } });
    setGapTopic('');
    setGapArea('');
    setGapQuestion('');
    add(issue).catch(warn);
  };
  const help = (h: SweepHelp) => {
    setProblem(null);
    update((cur) => ({ ...recordSweepHelp(cur, h), updatedAt: Date.now() }))
      .then((next) => coach(next, { when: 'done' }, h))
      .catch(warn);
  };
  const done = () => {
    update((cur) => ({ ...cur, sweepDone: true, updatedAt: Date.now() }))
      .then((next) => coach(next, { when: 'done' }))
      .catch(warn);
  };
  const toSort = () => void update((cur) => ({ ...cur, step: 'sort', updatedAt: Date.now() })).catch(warn);
  /** The learner says the document does address a silence: kept on the device, no call; the coach does not raise it again. */
  const dismiss = (topic: string) =>
    void update((cur) =>
      cur.hidden.dismissed.includes(topic) ? cur : { ...cur, hidden: { ...cur.hidden, dismissed: [...cur.hidden.dismissed, topic] }, updatedAt: Date.now() },
    ).catch(warn);

  const lens = productLens(t);
  const turns = t.turns.filter((x) => x.kind === 'coach');
  return (
    <section style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-2 text-2xl">{SWEEP_HEADING}</FocusHeading>
      <p className="mb-4">{doc !== null ? SWEEP_LINE_DOCUMENT : SWEEP_LINE_QUESTION}</p>
      {nextChunk(t) !== null && !reading?.stopped && (
        <p role="status" className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
          {MENTOR_STILL_READING}
        </p>
      )}
      <ReadingStopped reading={reading} />
      {doc !== null && <DocumentView sections={doc.sections} onQuote={setQuote} onRefused={() => setQuote(null)} />}

      <fieldset className="my-6 rounded p-4" style={{ border: '1px solid var(--line)' }}>
        <legend className="px-1 font-semibold">{ADD_ISSUE}</legend>
        <label className="mb-3 block">
          <span className="mb-1 block text-sm font-semibold">{ISSUE_TITLE_LABEL}</span>
          <input ref={addTitleRef} value={title} onChange={(e) => setTitle(e.target.value)} className={INPUT} style={BOX} />
        </label>
        <AreaPicker kinds={kinds} value={area} onChange={setArea} />
        {doc !== null ? (
          <div className="mb-3">
            <p id={ids.quote} className="mb-1 text-sm font-semibold">
              {QUOTE_LABEL}
            </p>
            {quote !== null ? <q aria-labelledby={ids.quote}>{quote.text}</q> : <p className="text-sm">{QUOTE_HINT}</p>}
          </div>
        ) : (
          <label className="mb-3 block">
            <span className="mb-1 block text-sm font-semibold">{FACT_LABEL}</span>
            <select value={fact} onChange={(e) => setFact(e.target.value)} className={INPUT} style={BOX}>
              <option value="">{CHOOSE_ONE}</option>
              {facts.map((f, i) => (
                <option key={i} value={String(i)}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" disabled={!canAdd} onClick={addIssue} className={QUIET_CLASS} style={QUIET}>
          {ADD_ISSUE}
        </button>
      </fieldset>

      <fieldset className="mb-6 rounded p-4" style={{ border: '1px solid var(--line)' }}>
        <legend className="px-1 font-semibold">{ADD_GAP}</legend>
        <label className="mb-3 block">
          <span className="mb-1 block text-sm font-semibold">{GAP_TOPIC_LABEL}</span>
          <input value={gapTopic} maxLength={GAP_TOPIC_MAX} onChange={(e) => setGapTopic(e.target.value)} className={INPUT} style={BOX} />
        </label>
        <AreaPicker kinds={kinds} value={gapArea} onChange={setGapArea} />
        <label className="mb-3 block">
          <span className="mb-1 block text-sm font-semibold">{lens ? QUESTION_FOR_TEAM : QUESTION_FOR_OTHER_SIDE}</span>
          <textarea rows={2} value={gapQuestion} maxLength={GAP_QUESTION_MAX} onChange={(e) => setGapQuestion(e.target.value)} className={INPUT} style={BOX} />
        </label>
        <button type="button" disabled={!canGap} onClick={addGap} className={QUIET_CLASS} style={QUIET}>
          {ADD_GAP}
        </button>
      </fieldset>

      {t.issues.length > 0 && (
        <>
          <h3 className="mb-2 font-semibold">{ISSUES_LIST_HEADING}</h3>
          <ol className="mb-6 grid gap-2">
            {t.issues.map((i) => (
              <li key={i.id} className="rounded p-2" style={{ border: '1px solid var(--line)' }}>
                <span className="font-semibold">{i.title}</span> <span className="text-sm">({AREA_NAMES[i.area] ?? i.area})</span>
                {i.quote !== null && <q className="block text-sm">{i.quote.text}</q>}
                {i.fact !== null && <span className="block text-sm">{facts[i.fact] ?? ''}</span>}
                {i.gap !== null && (
                  <span className="block text-sm">
                    <span className="block">{NOT_ADDRESSED}</span>
                    <span className="block">
                      {lens ? QUESTION_FOR_TEAM : QUESTION_FOR_OTHER_SIDE}: {i.gap.question}
                    </span>
                  </span>
                )}
                {/* Kept across an edit of the title (no key on it), so Save's focus lands on this row's Edit. */}
                <IssueTools
                  issue={i}
                  update={update}
                  habitStore={habitStore}
                  selected={doc !== null ? { quote, docText: doc.docText, sections: doc.sections } : null}
                  focusWhenLast={() => addTitleRef.current}
                />
              </li>
            ))}
          </ol>
        </>
      )}

      {turns.map((x, n) => {
        const silence = silenceOf(x);
        return (
          <div key={`${x.at}-${n}`}>
            <MentorLine text={x.text} />
            {silence !== null && !t.hidden.dismissed.includes(silence) && (
              <button type="button" onClick={() => dismiss(silence)} className={`-mt-2 mb-4 ${QUIET_CLASS}`} style={QUIET}>
                {DOES_ADDRESS}
              </button>
            )}
          </div>
        );
      })}
      {problem !== null && (
        <p role="alert" className="mb-4">
          {problem}
        </p>
      )}

      <div className="mb-4">
        <HelpButtons onHelp={help} disabled={asking} />
      </div>
      {t.sweepDone ? (
        <button type="button" onClick={toSort} className={PRIMARY_CLASS} style={PRIMARY}>
          {TO_SORT}
        </button>
      ) : (
        <button type="button" onClick={done} disabled={asking} className={PRIMARY_CLASS} style={PRIMARY}>
          {SWEEP_DONE}
        </button>
      )}
    </section>
  );
}
