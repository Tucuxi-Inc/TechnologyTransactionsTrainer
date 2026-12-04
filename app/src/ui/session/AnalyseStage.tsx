import { useId, useState, type ReactNode } from 'react';
import type { Content } from '@/content/load';
import { markPending, nextPoint, PAUSE_LINE, pauseShown, pressHelp, pressUnsure, pressWorded, skipPoint, submitAnswer, UNSURE_TEXT, wordsHelp } from '@/engine/analyse';
import { answersOn, isAnswer, isUnsure } from '@/engine/quote';
import { knownFacts, type Help, type PointState, type SessionState, type Turn } from '@/engine/session';
import type { GlossProps, StageWords } from '@/ui/Gloss';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import { CoachMark } from '@/ui/CoachMark';
import { HelpButtons } from '@/ui/HelpButtons';
import { useArrivals } from '@/ui/useArrivals';
import { CappedBox, ColleagueLine, LearnerBubble, MentorLine, StageHeading, PRIMARY, PRIMARY_CLASS, ProblemLine, QUIET, QUIET_CLASS, sayAgainLine, sendable } from './parts';
import { GotRight } from './read/GotRight';
import { MarkedAnswer } from './read/MarkedAnswer';
import { ReadCard } from './read/ReadCard';
import { freshLabels, pointHabitName, pointView, sessionReadInput } from './read/view';
import type { SessionApi } from './useSession';
import { WORTH_PRESSING } from '@/engine/less-point';

export const HELP_LINE = 'Using these is how working with a mentor goes. A point you needed shown stays open to practice again.';
export const ANALYSE_COACH_IDS = ['session-help'];
/** The mentor's lines whose legal terms are glossed: the question, the nudge, the smaller question and the reveal. */
const GLOSSED: ReadonlySet<NonNullable<Turn['kind']>> = new Set(['question', 'nudge', 'smaller', 'reveal']);

/** The same ticks: each found span at the same place in the same answer, of the same point (a carried span's `from`). */
export function sameTicks(a: PointState['read'], b: PointState['read']): boolean {
  if (!a || !b || a.found.length !== b.found.length) return false;
  return a.found.every((f, i) => {
    const g = b.found[i];
    return f === g || (f !== null && g !== null && f.from === g.from && f.answer === g.answer && f.start === g.start && f.end === g.end);
  });
}

export function AnalyseStage({
  api,
  state,
  content,
  provider,
  store,
  words,
}: {
  api: SessionApi;
  state: SessionState;
  content: Content;
  provider: Provider;
  store: Store;
  /** Absent: nothing is glossed. */
  words?: Pick<StageWords, 'terms' | 'on'>;
}) {
  // One set per screen (each point is one), made afresh each render, handed to the glossed lines in reading order.
  const gloss: GlossProps = { terms: words?.terms ?? [], on: words?.on ?? false, seen: new Set() };
  const [text, setText] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const point = state.points[state.current];
  const done = point.done;
  const held = point.pending || api.busy;
  const keys = point.turns.map((_, i) => `${state.current}-${i}`);
  const arrived = useArrivals(keys);

  const scenario = content.scenario(state.scenarioId);
  const spec = scenario.points[state.current];
  const input = sessionReadInput(point, spec, knownFacts(state, scenario));
  const practicing = pointHabitName(state, content, state.current);
  const view = input && pointView(input);
  // While the acknowledgement streams, the point shown is the engine's preview: the read as it will
  // stand, with no press turn yet, so nothing in it can be answered or moved on from.
  const previewing = api.previewing;
  // The mentor's one more question is open: the press, or the neutral question (on a point pressed in full, or after the
  // whole habit where less is the call). Each is drawn the same way, so being asked says nothing about the point.
  const moreOpen = point.pressed === true || point.asked === true || point.wholeAsked === true;
  // With a read to show, the acknowledgement and the question live in the card, not the log.
  const pressedInCard = view !== null && moreOpen && !done && !previewing;
  // A read that asks the extra question (in preview or stored): its announcement carries the question.
  const pressing = view !== null && moreOpen && !done;
  // The question asked: the neutral one where that is open, else the point's own press. A preview has no press turn yet (it is
  // added when the acknowledgement lands), so it is read from the point (review I4); a stored read reads the turn it holds.
  const asking = point.asked === true || point.wholeAsked === true ? WORTH_PRESSING : (spec.press?.question ?? '');
  const pressQuestion = previewing ? asking : ([...point.turns].reverse().find((t) => t.kind === 'press')?.text ?? asking);
  const pressId = useId();

  // A read that arrives while the stage is open is announced by its count, and its new ticks may
  // draw in. A read that asks the mentor's one more question announces the question after the
  // count: the card that holds it is not a live region. What is already there when the stage
  // opens (a resumed session) is neither. Each new read gets a new `heard` number, which re-mounts
  // the announced text, so a read whose count repeats the last one is still announced. Any other
  // change to the point (help, a reveal) ends the draw-in, so a tick draws in once. The stored read
  // that replaces a preview with the same ticks is the same read: neither announced nor drawn again.
  // A read is announced only when it is the point's first, when it reads a new answer (two misses
  // in a row are each heard), or when it has a tick the last announced read did not have; a return
  // to an earlier read (a preview whose call then failed) announces nothing.
  const [seen, setSeen] = useState<{
    at: number;
    point: PointState;
    fresh: ReadonlySet<string>;
    announce: string;
    heard: number;
    previewed: boolean;
    /** The read last announced, and how many answers the point had then. */
    heardRead: PointState['read'];
    heardAnswers: number;
  }>(() => ({ at: state.current, point, fresh: new Set(), announce: '', heard: 0, previewed: false, heardRead: point.read, heardAnswers: answersOn(point).length }));
  const committedPreview = seen.at === state.current && seen.previewed && !previewing && sameTicks(seen.point.read, point.read);
  const answers = answersOn(point).length;
  const newTick = (read: PointState['read'], last: PointState['read']) => !!read && read.found.some((f, i) => f !== null && !last?.found[i]);
  if (committedPreview) {
    setSeen({ ...seen, point, previewed: false });
  } else if (seen.at !== state.current || (seen.point.read !== point.read && (!seen.heardRead || answers > seen.heardAnswers || newTick(point.read, seen.heardRead)))) {
    const before = seen.at === state.current ? seen.point.read : undefined;
    const fresh = freshLabels(input, before);
    const announce = view ? (pressing ? `${view.count}. One more question: ${pressQuestion}` : view.count) : '';
    setSeen({ at: state.current, point, fresh, announce, heard: seen.heard + 1, previewed: previewing, heardRead: point.read, heardAnswers: answers });
  } else if (seen.point.read !== point.read) {
    // A return to an earlier read: shown, not announced, nothing drawn in. What is remembered as
    // heard becomes what is on screen, so the next real reading is announced as any new one is.
    setSeen({ ...seen, point, fresh: new Set(), previewed: previewing, heardRead: point.read, heardAnswers: answers });
  } else if (seen.point !== point) {
    setSeen({ ...seen, point, fresh: new Set(), previewed: previewing });
  }

  const send = async () => {
    const answer = text;
    if (!sendable(answer) || held || done) return;
    setSending(answer);
    setText('');
    const ok = await api.call(
      async (before, onText, signal, onPreview) =>
        submitAnswer(before, content, answer, provider, Date.now(), onText, signal, onPreview, await api.ensureVocabulary()),
      (before) => markPending(before, Date.now()),
    );
    setSending(null);
    // On any failure the learner's words go back in the box.
    if (!ok) setText(answer);
  };

  // "I'm not sure" and the help buttons: on a written point a follow-up is worded on the deal, a call (pressWorded); elsewhere, and
  // for Show me, the engine's step at once, with no call.
  const pressButton = async (which: 'unsure' | Help | 'show') => {
    if (held) return;
    if (which === 'show' || !wordsHelp(scenario, spec)) {
      api.commit(which === 'unsure' ? pressUnsure(state, content, Date.now()) : pressHelp(state, content, which, Date.now()));
      return;
    }
    // "I'm not sure" in flight is the learner's line, as a typed one is.
    if (which === 'unsure') setSending(UNSURE_TEXT);
    await api.call((before, _onText, signal) => pressWorded(before, content, which, provider, Date.now(), signal), (before) => markPending(before, Date.now()));
    if (which === 'unsure') setSending(null);
  };

  const answerControls = (
    <div className="mb-3">
      <CappedBox id="answer" label="Your answer" value={text} onChange={setText} disabled={held} home describedBy={pressedInCard ? pressId : undefined} />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={send} disabled={held || !sendable(text)} className={PRIMARY_CLASS} style={PRIMARY}>
          Send
        </button>
        <button
          type="button"
          onClick={() => void pressButton('unsure')}
          disabled={held}
          className={QUIET_CLASS}
          style={QUIET}
        >
          I'm not sure
        </button>
      </div>
    </div>
  );

  // Each typed answer's index into answersOn(point); "I'm not sure" is not an answer.
  let typed = 0;
  const answerAt = point.turns.map((t) => (isAnswer(t) ? typed++ : -1));
  const lastAnswer = answerAt.reduce((last, a, i) => (a >= 0 ? i : last), -1);
  // The card follows the last answer while the point is open, and every turn once it closes. When it holds the mentor's
  // one more question, a colleague's line said before that question (the fact a "do less" point turns on) comes first.
  const colleagueAfter = point.turns.reduce((last, t, i) => (t.role === 'colleague' && i > lastAnswer ? i : last), -1);
  const cardAfter = done || lastAnswer < 0 ? point.turns.length - 1 : pressedInCard && colleagueAfter >= 0 ? colleagueAfter : lastAnswer;

  // Only the acknowledgement streams in Analyze, and it streams where it will stay: into the card's
  // What you got right (a crediting one into the preview's card, the reply to the extra question's
  // under the first acknowledgement).
  const streamingAck = sending !== null ? api.streaming : '';
  const acks = input ? ((previewing || pressedInCard) && streamingAck !== '' ? [...input.acks, streamingAck] : input.acks) : [];

  const card = input && view && (
    <ReadCard key="read" view={view} card={content.habit(spec.habit)} spec={spec} fresh={seen.fresh} settling={previewing} generated={sayAgainLine(scenario)} own={scenario.source === 'own'}>
      {acks.length > 0 && <GotRight texts={acks} own={scenario.source === 'own'} />}
      {pressedInCard && (
        <div>
          <h4 className="mb-1 text-sm font-bold">One more question</h4>
          <p id={pressId} data-speaker="mentor" className="mb-2 max-w-prose text-lg" style={{ fontFamily: 'var(--font-voice)' }}>
            {pressQuestion}
          </p>
          {answerControls}
        </div>
      )}
    </ReadCard>
  );

  // The answer in flight, as the same component the stored turn will be, so it does not land twice.
  const inFlightKey = `${state.current}-${point.turns.length}`;
  // A preview already holds the answer as a turn.
  const inFlight =
    sending === null || previewing ? null : isUnsure(sending) ? (
      <LearnerBubble key={inFlightKey} text={sending} arrive />
    ) : (
      <MarkedAnswer key={inFlightKey} text={sending} index={-1} marks={[]} arrive />
    );
  // A reply to the press lands in the log before the card that holds the question, so in flight
  // it sits there already, and the card stays where it is.
  const replyBeforeCard = pressedInCard && inFlight !== null;

  const log: ReactNode[] = [];
  point.turns.forEach((t, i) => {
    if (t.role === 'mentor') {
      if (!(view && (t.kind === 'acknowledge' || t.kind === 'press'))) {
        log.push(<MentorLine key={keys[i]} text={t.text} kind={t.kind} arrive={arrived(keys[i])} gloss={t.kind !== undefined && GLOSSED.has(t.kind) ? gloss : undefined} />);
      }
    } else if (t.role === 'colleague') {
      // The colleague's line, as Frame draws the colleague's replies: never the learner's bubble.
      log.push(<ColleagueLine key={keys[i]} who={scenario.ask.name} text={t.text} arrive={arrived(keys[i])} gloss={gloss} />);
    } else if (answerAt[i] >= 0) {
      log.push(<MarkedAnswer key={keys[i]} text={t.text} index={answerAt[i]} marks={view?.marks ?? []} arrive={arrived(keys[i])} />);
    } else {
      log.push(<LearnerBubble key={keys[i]} text={t.text} arrive={arrived(keys[i])} />);
    }
    if (i === cardAfter && card) {
      if (replyBeforeCard) log.push(inFlight);
      log.push(card);
    }
  });
  if (inFlight !== null && !replyBeforeCard) log.push(inFlight);

  return (
    <div>
      <StageHeading key={state.current}>
        Analyze: <span>{`Point ${state.current + 1} of ${state.points.length}`}</span>
        {practicing !== null && (
          <>
            {' · practicing '}
            <b>{practicing}</b>
          </>
        )}
      </StageHeading>
      <div role="log" aria-label="Conversation">
        {log}
      </div>
      <p role="status" aria-label="The mentor's read count" className="sr-only">
        <span key={seen.heard}>{seen.announce}</span>
      </p>

      {api.problem && (
        <ProblemLine
          problem={api.problem}
          onRetry={send}
          onMoveOn={
            api.problem.kind === 'could_not_assess' || api.problem.reason === 'refused'
              ? () => api.commit(skipPoint(state, content, Date.now()))
              : undefined
          }
          canRetry={sendable(text)}
          disabled={held}
        />
      )}

      {done && !previewing ? (
        <button
          type="button"
          disabled={held}
          data-home=""
          onClick={() => api.commit(nextPoint(state, content, Date.now()))}
          className={`mb-4 ${PRIMARY_CLASS}`} style={PRIMARY}>
          Next
        </button>
      ) : (
        !pressedInCard && answerControls
      )}

      <div className="mt-2 border-t border-dashed pt-3" style={{ borderColor: 'var(--line)' }}>
        <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
          Need a hand?
        </p>
        <HelpButtons disabled={held || done} onHelp={(h) => void pressButton(h)} />
        <CoachMark id="session-help" store={store}>
          <p>{HELP_LINE}</p>
        </CoachMark>
      </div>
      {/* Drift shortened the path on this point: one line, the device's own, above Done for now. Not a turn. */}
      {pauseShown(state) && (
        <p role="status" data-pause="" className="mt-4 max-w-prose">
          {PAUSE_LINE}
        </p>
      )}
    </div>
  );
}
