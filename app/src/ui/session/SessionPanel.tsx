import { useEffect, useRef, useState } from 'react';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { MAX_QUESTION_CHARS } from '@/engine/budget';
import { askLate, canAskLate, givenFacts, type GivenFact, type SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';
import { FOCUS } from '@/ui/focus';
import { TO_FIND_OUT, WHAT_YOU_KNOW } from '@/ui/own/OwnFrame';
import { ALREADY_ASKED } from './FrameStage';
import { CharCounter, MarginHeading, ProblemLine, QUIET, QUIET_CLASS, sendable } from './parts';
import { alsoTouched, panelRows } from './read/view';
import type { SessionApi } from './useSession';

/** What the margin needs to offer the one question to the colleague after Frame. Absent: no box. */
export interface LateAsk {
  api: SessionApi;
  provider: Provider;
  scenario: Scenario;
  /** The box's unsent text, kept by the session screen so it survives the move from Analyze to Advise. */
  text: string;
  onText: (text: string) => void;
}

/** The label of the box for the one question to the colleague after Frame (plan, Session copy). */
export const lateAskLabel = (name: string): string => `Ask ${name} one more question`;

/** The Analyze margin: the session's chain of points as it is worked through, then what Frame found. */
export function SessionPanel({ state, content, late }: { state: SessionState; content: Content; late?: LateAsk }) {
  const rows = panelRows(state, content);
  const also = alsoTouched(state, content);
  return (
    <>
      <MarginHeading>This session</MarginHeading>
      <ol aria-label="This session" className="grid gap-2.5 text-sm">
        {rows.map((r, i) => (
          <li
            key={i}
            aria-current={r.current ? 'step' : undefined}
            className="pl-2.5"
            style={{ borderLeft: `3px solid ${r.current ? 'var(--lantern)' : i > state.current ? 'var(--line)' : 'var(--accent)'}` }}
          >
            <b className="block" style={{ color: 'var(--ink)' }}>
              {r.title}
            </b>
            <span style={{ color: 'var(--muted)' }}>{r.status}</span>
          </li>
        ))}
      </ol>
      {also.length > 0 && (
        <p className="mt-3 text-sm" style={{ color: 'var(--ink)' }}>
          {`Also touched: ${also.join(', ')}`}
        </p>
      )}
      <FromYourQuestions
        state={state}
        own={content.scenario(state.scenarioId).source === 'own'}
        given={givenFacts(state, content.scenario(state.scenarioId))}
        late={late}
      />
    </>
  );
}

/** The small label over the facts the colleague gave at a point, apart from the learner's questions (a draft for the lead). */
export const GIVEN_TO_YOU = 'Given to you'; // approved by the lead, 2026-11-24

/** In an own session's margin when Frame holds no question (a draft for the lead). */
export const NO_OWN_QUESTIONS = 'You wrote no questions in Frame this time.';

/**
 * The facts the learner's questions found in Frame. Shown in the Analyze and Advise margins. In an own session, where
 * no question finds a fact, each question the learner wrote with what they said they know of it, or "To find out".
 * Elsewhere, with `late`, the box for the one question to the colleague after Frame, while it may be asked; its reply
 * joins the same list (a don't-know reply too: the colleague's answer to it is that they don't know).
 */
export function FromYourQuestions({ state, own = false, given = [], late }: { state: SessionState; own?: boolean; given?: GivenFact[]; late?: LateAsk }) {
  if (own) {
    return (
      <>
        <MarginHeading>From your questions</MarginHeading>
        {state.asked.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--muted)' }}>
            {NO_OWN_QUESTIONS}
          </p>
        ) : (
          <ul aria-label="From your questions" className="grid gap-2 text-sm">
            {state.asked.map((a, i) => (
              <li key={i}>
                <span className="block">{a.question}</span>
                <span className="block" style={{ color: 'var(--muted)' }}>
                  {a.findOut ? TO_FIND_OUT : `${WHAT_YOU_KNOW}: ${a.reply}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </>
    );
  }
  const foundInFrame = state.asked.filter((a) => a.late !== true && a.fact !== null);
  // A later question on a fact the colleague already gave at a point is not listed again: it stays under "Given to you".
  const givenIds = new Set(given.map((g) => g.fact.id));
  const shown = state.asked.filter((a) => (a.late === true ? a.fact === null || !givenIds.has(a.fact) : a.fact !== null));
  return (
    <>
      <MarginHeading>From your questions</MarginHeading>
      {foundInFrame.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--muted)' }}>
          Nothing found in Frame this time.
        </p>
      )}
      {shown.length > 0 && (
        <ul aria-label="From your questions" className="grid gap-2 text-sm">
          {shown.map((a, i) => (
            <li key={i}>{a.reply}</li>
          ))}
        </ul>
      )}
      {late && canAskLate(state) && <LateQuestion state={state} {...late} />}
      {given.length > 0 && (
        <>
          <MarginHeading>{GIVEN_TO_YOU}</MarginHeading>
          <ul aria-label={GIVEN_TO_YOU} className="grid gap-2 text-sm">
            {given.map((g) => (
              <li key={g.fact.id}>{g.fact.text}</li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/**
 * The box for the one question to the colleague after Frame. Disabled while any call is out. Its reply joins the list
 * above; a question on a fact already asked about adds nothing and says so; a failure is told here, with Try again.
 * Where focus goes once the call settles: after a kept reply, to the stage's home control, the answer box (SessionView);
 * after a failure, to this question's own Try again (or to its box if Try again is disabled); after a repeat, to its box.
 */
function LateQuestion({ state, api, provider, scenario, text, onText: setText }: LateAsk & { state: SessionState }) {
  const [repeat, setRepeat] = useState(false);
  // Where focus goes once a call settles that leaves the box here: its Try again after a failure, the box after a repeat.
  const [focusTo, setFocusTo] = useState<{ on: 'retry' | 'box' } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const open = canAskLate(state) && !api.busy;

  useEffect(() => {
    if (!focusTo) return;
    const retry = wrap.current?.querySelector<HTMLButtonElement>('[role="alert"] button:not(:disabled)');
    (focusTo.on === 'retry' && retry ? retry : box.current)?.focus({ preventScroll: true });
  }, [focusTo]);

  const ask = async () => {
    const q = text;
    if (!sendable(q) || !open) return;
    setRepeat(false);
    let repeated = false;
    // keepFocus: focus is placed here, not sent to the stage's box. A reply that is kept takes the box away, and
    // focus, left on nothing, goes to the stage's home control by SessionView's rule.
    const ok = await api.call(
      async (before, _onText, signal) => {
        const r = await askLate(before, scenario, q, provider, Date.now(), signal);
        repeated = r.repeat === true;
        return r;
      },
      undefined,
      { late: true, keepFocus: true },
    );
    if (ok) {
      setText('');
      setRepeat(repeated);
      if (repeated) setFocusTo({ on: 'box' });
    } else setFocusTo({ on: 'retry' });
  };

  return (
    <div ref={wrap} className="mt-3">
      <label htmlFor="late-question" className="mb-1 block text-sm" style={{ color: 'var(--ink)' }}>
        {lateAskLabel(scenario.ask.name)}
      </label>
      <div className="flex gap-2">
        <input
          id="late-question"
          ref={box}
          value={text}
          maxLength={MAX_QUESTION_CHARS}
          disabled={!open}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && open && sendable(text)) ask();
          }}
          // w-0 with flex-1: the box takes the row's room and asks for none of its own. Its default width (about 20 characters) would
          // otherwise set the margin's narrowest width, and below sm that column is the stage's too: at 375 px with text at 200% it
          // pushed the stage past the screen's edge.
          className={`w-0 min-w-0 flex-1 rounded p-1.5 text-sm disabled:opacity-60 ${FOCUS}`}
          style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
        />
        <button type="button" onClick={ask} disabled={!open || !sendable(text)} className={`text-sm ${QUIET_CLASS}`} style={QUIET}>
          Ask
        </button>
      </div>
      <CharCounter length={text.length} max={MAX_QUESTION_CHARS} />
      <p aria-live="polite" className="text-sm">
        {repeat ? ALREADY_ASKED : ''}
      </p>
      {api.lateProblem && <ProblemLine problem={api.lateProblem} onRetry={ask} canRetry={sendable(text)} disabled={api.busy} />}
    </div>
  );
}
