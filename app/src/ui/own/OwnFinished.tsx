import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import type { HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import type { Store } from '@/store/db';
import { REPLAY_LINK } from '@/ui/copy-batch-5';
import { FOCUS } from '@/ui/focus';
import { LearnerBubble, MentorLine, QUIET, QUIET_CLASS, scenarioLine } from '@/ui/session/parts';
import { NowRepeated } from '@/ui/session/NowRepeated';
import { ReadBack } from '@/ui/session/ReadBack';
import { CounselQuestion } from './CounselQuestion';
import { DeleteOwn } from './DeleteOwn';
import { finishedOwn, withoutRungs } from './finished';
import {
  COUNSEL_HEADING, FIND_OUT_HEADING, HYPOTHETICAL_HEADING, HYPOTHETICAL_LABEL, NO_FIND_OUT, NO_RAISED, OWN_DRAFT_LABEL, OWN_READING_HEADING, OWN_TEXT_HEADING,
  RAISED_HEADING, READ_BACK_HEADING, STATED_HEADING, STANDING_LINE_DRAFT, standingLineFor, TO_FIND_OUT, WHAT_YOU_KNOW,
} from './finished-copy';

// Home's control that opens a finished session on the learner's own scenario is OPEN_OWN, kept in the copy leaf.
export { OPEN_OWN } from './finished-copy';
/** The one line under the view's title: what the screen is. */
export const FINISHED_LINE = 'Finished session, shown as it ended. Nothing here is sent.'; // approved by the lead, 2026-11-24
/** Where the learner wrote no reply to the hypothetical. */
export const NO_REPLY = 'You wrote no reply to the hypothetical this time.'; // approved by the lead, 2026-11-24
/** Where no advice was written. */
export const NO_ADVICE = 'You wrote no advice this time.'; // approved by the lead, 2026-11-24
/** Where a card the session used is no longer in the set, in place of the expert's reasoning. */
export const CARDS_CHANGED = "The cards this session used have since changed, so the expert's reasoning is not shown here."; // approved by the lead, 2026-11-24

const muted = { color: 'var(--muted)' };

/** A region named by its heading, so a screen reader can reach each part by it. */
function Part({ heading, as: H = 'h3', className = 'mb-6', children }: { heading: string; as?: 'h3' | 'h4'; className?: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={className}>
      <H id={id} className={`mb-2 font-semibold ${H === 'h3' ? 'text-lg' : 'text-base'}`}>
        {heading}
      </H>
      {children}
    </section>
  );
}

/**
 * A finished session on the learner's own scenario, read back as it ended, from what is stored and nothing else. It is
 * given no provider and makes no call: it takes the stored scenario, the stored session, the cards (or null: they could
 * not be loaded, or no longer fit the scenario, and the stored parts are shown with CARDS_CHANGED where the expert's
 * reasoning would be), and the habit records. It holds no text box and no control that sends or saves, and opening,
 * reading and leaving it write nothing; only Delete, once confirmed, changes the store. The learner's text and the
 * mentor's reading sit side by side as on the reading screen; the read-back is the session's own component, which on an
 * own scenario places nothing on a rung.
 */
export function OwnFinished({
  scenario,
  session,
  content,
  records,
  onBack,
  onDeleted,
  store,
  backLabel,
  onReplay,
  onOpenHabit,
}: {
  scenario: Scenario;
  session: SessionState;
  /** The cards the session was planned on, checked against the scenario; null when they could not be loaded or no longer fit. */
  content: Content | null;
  records: HabitRecord[];
  onBack: () => void;
  onDeleted: () => void;
  /** Used by Delete only. */
  store: Store;
  /** The app's plain Back, where Back does not go to Home (opened from the map's evidence row); absent: Back to Home. */
  backLabel?: 'Back';
  /** M54, the replay of what the mentor chose (Task 9); until it is given, the link is not drawn. */
  onReplay?: () => void;
  /** A habit's name in the read-back's "What moved on your map" opens the map at it (Q11); until it is given, the names are text. */
  onOpenHabit?: (habit: string) => void;
}) {
  const f = finishedOwn(scenario, session);
  const title = useRef<HTMLHeadingElement>(null);
  // Focus rests on the title: the read-back's own heading takes it as it mounts, and this runs after it.
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const line = scenarioLine(scenario);

  return (
    <section className="mx-auto max-w-3xl px-4 py-10 md:max-w-6xl" style={{ fontFamily: 'var(--font-ui)' }}>
      <h2 ref={title} tabIndex={-1} data-finished-title="" className={`mb-2 text-2xl font-semibold ${FOCUS}`}>
        {`Scenario: ${f.title}`}
      </h2>
      <p className="mb-1 text-sm" style={muted}>
        {FINISHED_LINE}
      </p>
      {line && (
        <p className="mb-6 text-sm" style={muted}>
          {line}
        </p>
      )}

      {/* The learner's text and the mentor's reading, side by side as on the reading screen. */}
      <div className="mb-6 grid gap-6 md:grid-cols-2">
        <Part heading={OWN_TEXT_HEADING} as="h3" className="min-w-0">
          <p data-own-text="" className="whitespace-pre-wrap">
            {f.text}
          </p>
        </Part>
        <Part heading={OWN_READING_HEADING} as="h3" className="min-w-0">
          <p className="mb-4 whitespace-pre-wrap" style={{ fontFamily: 'var(--font-voice)' }}>
            {f.restated}
          </p>
          <Part heading={STATED_HEADING} as="h4" className="mb-0">
            <ul className="list-disc pl-6" style={{ fontFamily: 'var(--font-voice)' }}>
              {f.stated.map((fact, i) => (
                <li key={i}>{fact}</li>
              ))}
            </ul>
          </Part>
        </Part>
      </div>

      <Part heading={RAISED_HEADING}>
        {f.raised.length === 0 ? (
          <p className="text-sm">{NO_RAISED}</p>
        ) : (
          <ul className="grid gap-3">
            {f.raised.map((a, i) => (
              <li key={i}>
                <span className="block">{a.question}</span>
                <span className="block text-sm" style={muted}>
                  {a.known === null ? TO_FIND_OUT : `${WHAT_YOU_KNOW}: ${a.known}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Part>

      <Part heading={FIND_OUT_HEADING}>
        {f.findOut.length === 0 ? (
          <p className="text-sm">{NO_FIND_OUT}</p>
        ) : (
          <ul className="list-disc pl-6">
            {f.findOut.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ul>
        )}
      </Part>

      <Part heading={COUNSEL_HEADING}>
        <ul className="grid gap-3">
          {f.counsel.map((c, i) => (
            <li key={i}>
              <span className="block">
                <CounselQuestion word={c.word} question={c.question} />
              </span>
              <span className="block text-sm" style={muted}>
                {c.why}
              </span>
            </li>
          ))}
        </ul>
      </Part>

      <Part heading={OWN_DRAFT_LABEL}>
        {f.advice === null ? <p className="text-sm">{NO_ADVICE}</p> : <LearnerBubble text={f.advice} />}
        {f.notes.map((n, i) => (
          <MentorLine key={i} text={n} />
        ))}
      </Part>

      <Part heading={HYPOTHETICAL_HEADING}>
        <MentorLine text={f.hypothetical} />
        {f.reply === null ? (
          <p className="text-sm">{NO_REPLY}</p>
        ) : (
          <Part heading={HYPOTHETICAL_LABEL} as="h4" className="mb-0">
            <LearnerBubble text={f.reply} />
            {f.replyNote !== null && <MentorLine text={f.replyNote} />}
          </Part>
        )}
      </Part>

      {content === null ? (
        // The cards are gone: the points as they were said, from the stored turns, in order. The names of the habits, the
        // table, the reads and what moved on the map all need the cards, so they are left out; CARDS_CHANGED says why.
        <Part heading={READ_BACK_HEADING} className="mb-8">
          {f.narrative !== null && <MentorLine text={f.narrative} />}
          <ol className="grid gap-6">
            {f.points.map((turns, i) =>
              turns.length === 0 ? null : (
                <li key={i}>
                  {turns.map((t, j) => (t.role === 'learner' ? <LearnerBubble key={j} text={t.text} /> : <MentorLine key={j} text={t.text} kind={t.kind} />))}
                </li>
              ),
            )}
          </ol>
          <p className="text-sm">{CARDS_CHANGED}</p>
        </Part>
      ) : (
        <>
          <ReadBack state={withoutRungs(session)} content={content} records={records} streaming="" onOpenHabit={onOpenHabit} />
          {/* M49, as Reflect showed it; here the records are saved, so each line opens the map at its habit, where it is Repeated. */}
          <NowRepeated state={session} content={content} records={records} onOpenMap={onOpenHabit} />
        </>
      )}

      <p className="mt-6 text-sm" style={muted}>
        {content === null ? STANDING_LINE_DRAFT : standingLineFor(content.allReviewed())}
      </p>

      <div className="mt-8 grid justify-items-start gap-4">
        {onReplay && (
          <button type="button" onClick={onReplay} className={`rounded text-left font-semibold underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
            {REPLAY_LINK}
          </button>
        )}
        <DeleteOwn scenarioId={scenario.id} store={store} onDeleted={onDeleted} />
        <button type="button" onClick={onBack} className={QUIET_CLASS} style={QUIET}>
          {backLabel ?? 'Back to Home'}
        </button>
      </div>
    </section>
  );
}
