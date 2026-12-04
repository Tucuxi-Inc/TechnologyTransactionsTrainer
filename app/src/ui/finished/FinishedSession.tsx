import { useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import type { HabitRecord } from '@/engine/progress';
import { expertNotes } from '@/engine/route-table';
import type { SessionState } from '@/engine/session';
import { CARDS_FAILED } from '@/ui/cards-failed';
import { REPLAY_LINK } from '@/ui/copy-batch-5';
import { FOCUS } from '@/ui/focus';
import { READ_BACK_HEADING } from '@/ui/own/finished-copy';
import { CARDS_CHANGED, FINISHED_LINE, NO_ADVICE, NO_REPLY } from '@/ui/own/OwnFinished';
import { ColleagueLine, LearnerBubble, MentorLine, QUIET, QUIET_CLASS, scenarioLine } from '@/ui/session/parts';
import { NowRepeated } from '@/ui/session/NowRepeated';
import { ReadBack } from '@/ui/session/ReadBack';
import { ExpertNotes, RouteTable, supposedFact } from '@/ui/session/RouteTable';

const muted = { color: 'var(--muted)' };

/** A region named by its heading, so a screen reader can reach each part by it. */
function Part({ heading, children }: { heading: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="mb-8">
      <h3 id={id} className="mb-2 text-lg font-semibold">
        {heading}
      </h3>
      {children}
    </section>
  );
}

/**
 * A finished session on a reviewed or a written scenario, read back as it ended, from what is stored and nothing else (Q2). It is
 * given no provider and makes no call, and it holds no text box and no control that sends or saves: opening, reading and leaving
 * it write nothing. It shows the scenario's opening as the session showed it (the brief at Guided, the colleague's ask, the
 * questions asked and the replies), the read-back, the route table, the advice and its notes, and the changed fact and its note.
 * `content` is the cards, checked against the scenario; null when they could not be had, and then the stored turns are shown with,
 * where the cards' reasoning (the read-back's table and reads, what moved on the map, the lead's notes) would be, the line that is
 * true of why (`cardsGone`): CARDS_CHANGED where they no longer fit, the cards' alert (CARDS_FAILED) where they could not be loaded
 * (offline, with no copy kept). The route table reads the scenario alone, so it is drawn either way. `standing`: the standing line,
 * resolved by the app from the catalog (reviewed habits only when everything is reviewed), whether the cards are here or not.
 * `onReplay`: M54, the replay of what the mentor chose (Task 9); until it is given, the link is not drawn.
 */
export function FinishedSession({
  scenario,
  session,
  content,
  cardsGone,
  records,
  standing,
  onBack,
  onReplay,
  onOpenHabit,
}: {
  scenario: Scenario;
  session: SessionState;
  content: Content | null;
  /** Why `content` is null: 'changed' (they no longer fit the scenario) or 'unloaded' (they could not be loaded). Unread when it is not. */
  cardsGone: 'changed' | 'unloaded';
  records: HabitRecord[];
  standing: string;
  onBack: () => void;
  onReplay?: () => void;
  /** A habit's name in the read-back's "What moved on your map" opens the map at it (Q11); until it is given, the names are text. */
  onOpenHabit?: (habit: string) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  // Focus rests on the title: the read-back's own heading takes it as it mounts, and this runs after it.
  useLayoutEffect(() => {
    title.current?.focus({ preventScroll: true });
  }, []);
  const line = scenarioLine(scenario);
  const { ask } = scenario;
  const written = (t: string | null): string | null => (t === null || t.trim() === '' ? null : t);
  const draft = written(session.draft);
  const reply = written(session.variantReply);

  return (
    <section className="mx-auto max-w-3xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
      <h2 ref={title} tabIndex={-1} data-finished-title="" className={`mb-2 text-2xl font-semibold rounded ${FOCUS}`}>
        {`Scenario: ${scenario.title}`}
      </h2>
      <p className="mb-1 text-sm" style={muted}>
        {FINISHED_LINE}
      </p>
      {line && (
        <p className="mb-6 text-sm" style={muted}>
          {line}
        </p>
      )}

      {/* The opening, as Frame showed it: the brief only at Guided, then the colleague's ask and what the learner asked. */}
      <div className="mb-8">
        {session.level === 'guided' && (
          <p className="mb-4 max-w-prose" style={muted}>
            {scenario.brief}
          </p>
        )}
        <ColleagueLine who={`${ask.name}, ${ask.role}`} text={ask.text} />
        <div role="log" aria-label="Your questions and the replies">
          {session.asked.map((a, i) => (
            <div key={i}>
              <LearnerBubble text={a.question} />
              <ColleagueLine who={ask.name} text={a.reply} />
            </div>
          ))}
        </div>
      </div>

      {content === null ? (
        // The cards are gone: the points as they were said, from the stored turns, in order. The habits' names, the table, the reads
        // and what moved on the map all need the cards, so they are left out; the line after them says why.
        <Part heading={READ_BACK_HEADING}>
          {session.narrative ? <MentorLine text={session.narrative} /> : null}
          <ol className="grid gap-6">
            {session.points.map((p, i) =>
              p.turns.length === 0 ? null : (
                <li key={i}>
                  {p.turns.map((t, j) =>
                    t.role === 'learner' ? <LearnerBubble key={j} text={t.text} /> : t.role === 'mentor' ? <MentorLine key={j} text={t.text} kind={t.kind} /> : null,
                  )}
                </li>
              ),
            )}
          </ol>
          {cardsGone === 'unloaded' ? (
            <p role="alert" className="text-sm">
              {CARDS_FAILED}
            </p>
          ) : (
            <p className="text-sm">{CARDS_CHANGED}</p>
          )}
        </Part>
      ) : (
        <>
          <ReadBack state={session} content={content} records={records} streaming="" onOpenHabit={onOpenHabit} />
          {/* M49, as Reflect showed it; here the records are saved, so each line opens the map at its habit, where it is Repeated. */}
          <NowRepeated state={session} content={content} records={records} onOpenMap={onOpenHabit} />
        </>
      )}

      <RouteTable scenario={scenario} state={session} />
      {content && <ExpertNotes notes={expertNotes(scenario, content)} />}

      <Part heading={`Your reply to ${ask.name}`}>
        {draft === null ? <p className="text-sm">{NO_ADVICE}</p> : <LearnerBubble text={draft} />}
        {session.notes.map((n, i) => (
          <MentorLine key={i} text={n} italic />
        ))}
      </Part>

      <Part heading="Now change one fact.">
        <MentorLine text={`Suppose ${supposedFact(scenario.variant.changed_fact)} Would your answer to ${ask.name} still hold?`} />
        {reply === null ? (
          <p className="text-sm">{NO_REPLY}</p>
        ) : (
          <>
            <LearnerBubble text={reply} />
            {session.variantNote !== null && <MentorLine text={session.variantNote} />}
          </>
        )}
      </Part>

      <p className="mt-6 text-sm" style={muted}>
        {standing}
      </p>

      <div className="mt-8 grid justify-items-start gap-4">
        {onReplay && (
          <button type="button" onClick={onReplay} className={`rounded text-left font-semibold underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
            {REPLAY_LINK}
          </button>
        )}
        <button type="button" onClick={onBack} className={QUIET_CLASS} style={QUIET}>
          Back
        </button>
      </div>
    </section>
  );
}
