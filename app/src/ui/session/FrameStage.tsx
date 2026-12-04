import { useState, type ReactNode } from 'react';
import type { SituationDraft } from '@/engine/generate';
import { askOwnQuestion, askSuggestion, canAsk, FRAME_CAP, suggestionsFor, type SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';
import { FOCUS } from '@/ui/focus';
import { useArrivals } from '@/ui/useArrivals';
import { CharCounter, ColleagueLine, LearnerBubble, MentorLine, StageHeading, PRIMARY, PRIMARY_CLASS, ProblemLine, QUIET, QUIET_CLASS, sendable } from './parts';
import type { SessionApi } from './useSession';
import { OwnFrame } from '@/ui/own/OwnFrame';
import { MAX_QUESTION_CHARS } from '@/engine/budget';
import { Glossed, PlainWords, type GlossProps, type StageWords } from '@/ui/Gloss';

/** The own-question box stops at MAX_QUESTION_CHARS; its counter says so. */
export { MAX_QUESTION_CHARS };

export const ALREADY_ASKED = "You've already asked about that. The answer is above.";

type FrameProps = {
  api: SessionApi;
  state: SessionState;
  scenario: SituationDraft;
  provider: Provider;
  below?: ReactNode;
  onReady: () => void;
  /** Absent: nothing is glossed and no plain words are shown. */
  words?: StageWords;
};

/**
 * Frame, on the scenario's situation: the whole scenario, or a written one's draft while its questions are written.
 * `below` goes under the heading. `onReady` is I'm ready: the session screen decides where it leads. On the learner's
 * own scenario, OwnFrame: no colleague, and no call.
 */
export function FrameStage(props: FrameProps) {
  if (props.scenario.source === 'own') {
    const { api, state, scenario, below, onReady, words } = props;
    return <OwnFrame api={api} state={state} scenario={scenario} below={below} onReady={onReady} words={words} />;
  }
  return <ColleagueFrame {...props} />;
}

/** Frame with the simulated colleague who asks, and who answers from the scenario's facts. */
function ColleagueFrame({ api, state, scenario: s, provider, below, onReady, words }: FrameProps) {
  // One set per screen, made afresh each render, handed to the glossed lines in reading order.
  const gloss: GlossProps = { terms: words?.terms ?? [], on: words?.on ?? false, seen: new Set() };
  const [own, setOwn] = useState('');
  // Where focus goes back to: the own-question field if that is what the learner last used.
  const [usedOwn, setUsedOwn] = useState(false);
  // The last own question matched a fact already asked about.
  const [repeat, setRepeat] = useState(false);
  const cap = FRAME_CAP[state.level];
  const left = cap - state.asked.length;
  // While an own question is being matched, nothing else may be asked.
  const open = canAsk(state) && !api.busy;
  const askedFacts = new Set(state.asked.map((a) => a.fact));
  const suggestions = suggestionsFor(s, state.level);
  const arrived = useArrivals(state.asked.map((_, i) => `a${i}`));
  const firstName = s.ask.name;

  const ask = async () => {
    const q = own;
    if (!sendable(q)) return;
    setUsedOwn(true);
    setRepeat(false);
    let repeated = false;
    const ok = await api.call(async (before, _onText, signal) => {
      const r = await askOwnQuestion(before, s, q, provider, Date.now(), signal);
      repeated = r.repeat === true;
      return r;
    });
    if (ok) {
      setOwn('');
      setRepeat(repeated);
    }
  };

  const firstChip = suggestions.find((sg) => !askedFacts.has(sg.fact))?.id;
  const home: 'chip' | 'own' | 'ready' = !canAsk(state) ? 'ready' : usedOwn || !firstChip ? 'own' : 'chip';

  const intro =
    suggestions.length > 0
      ? `Before you answer ${firstName}, what do you want to know? Pick up to ${cap}, or write your own.`
      : `Before you answer ${firstName}, what do you want to know? Ask up to ${cap} questions.`;

  return (
    <div>
      <StageHeading>Frame: decide what to ask</StageHeading>
      {below}
      {words?.content && <PlainWords content={words.content} scenario={s} startingPoint={words.startingPoint} />}
      {state.level === 'guided' && (
        <p className="mb-4 max-w-prose" style={{ color: 'var(--muted)' }}>
          <Glossed text={s.brief} {...gloss} />
        </p>
      )}
      <ColleagueLine who={`${s.ask.name}, ${s.ask.role}`} text={s.ask.text} gloss={gloss} />
      <MentorLine text={intro} />

      {suggestions.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label="Suggested questions">
          {suggestions.map((sg) => (
            <button
              key={sg.id}
              type="button"
              disabled={!open || askedFacts.has(sg.fact)}
              data-home={home === 'chip' && sg.id === firstChip ? '' : undefined}
              onClick={() => {
                setUsedOwn(false);
                setRepeat(false);
                api.commit(askSuggestion(state, s, sg.id, Date.now()));
              }}
              className={`rounded-full px-3 py-1 text-left disabled:opacity-50 ${FOCUS}`}
              style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
            >
              <span className="mr-1 text-xs font-bold uppercase" style={{ color: 'var(--accent)' }}>
                {sg.word}
              </span>{' '}
              {sg.text}
            </button>
          ))}
        </div>
      )}

      <div className="mb-2 flex gap-2">
        <label htmlFor="own-question" className="sr-only">
          Your own question
        </label>
        <input
          id="own-question"
          value={own}
          maxLength={MAX_QUESTION_CHARS}
          disabled={!open}
          data-home={home === 'own' ? '' : undefined}
          onChange={(e) => setOwn(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && open && sendable(own)) ask();
          }}
          placeholder="Ask your own"
          className={`min-w-0 flex-1 rounded p-2 disabled:opacity-60 ${FOCUS}`}
          style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
        />
        <button type="button" onClick={ask} disabled={!open || !sendable(own)} className={QUIET_CLASS} style={QUIET}>
          Ask
        </button>
      </div>
      <CharCounter length={own.length} max={MAX_QUESTION_CHARS} />
      <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
        {left === 1 ? '1 question left' : `${left} questions left`}
      </p>
      <p aria-live="polite" className="mb-2 text-sm">
        {repeat ? ALREADY_ASKED : ''}
      </p>
      {api.problem && <ProblemLine problem={api.problem} onRetry={ask} canRetry={sendable(own)} disabled={api.busy} />}

      <div role="log" aria-label="Your questions and the replies">
        {state.asked.map((a, i) => (
          <div key={i}>
            <LearnerBubble text={a.question} arrive={arrived(`a${i}`)} />
            <ColleagueLine who={firstName} text={a.reply} arrive={arrived(`a${i}`)} gloss={gloss} />
          </div>
        ))}
      </div>

      <button
        type="button"
        disabled={api.busy}
        data-home={home === 'ready' ? '' : undefined}
        onClick={onReady}
        className={PRIMARY_CLASS}
        style={PRIMARY}
      >
        I'm ready
      </button>
    </div>
  );
}
