import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { QuestionWord } from '@/content/schema';
import { MAX_QUESTION_CHARS } from '@/engine/budget';
import type { SituationDraft } from '@/engine/generate';
import { WORDS } from '@/engine/generate-shape';
import { askOwn, canAsk, FRAME_CAP, type SessionState } from '@/engine/session';
import { FOCUS } from '@/ui/focus';
import { Glossed, PlainWords, type GlossProps, type StageWords } from '@/ui/Gloss';
import { useArrivals } from '@/ui/useArrivals';
import { CharCounter, LearnerBubble, MentorLine, PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS, sendable, StageHeading } from '@/ui/session/parts';
import type { SessionApi } from '@/ui/session/useSession';
import { TO_FIND_OUT, WHAT_YOU_KNOW } from '@/ui/own/finished-copy';

/** The mentor's line in an own session's Frame (Global Constraints). */
export const ownFrameLine = (cap: number) => `Before you advise, what would you want to find out? Write up to ${cap} questions.`;
export { WHAT_YOU_KNOW, TO_FIND_OUT };
export const SAVE_KNOWN = 'Save what I know';
export const FIND_OUT = "I'd need to find out";
/** What "What you know" may hold: as long as a question, so five of them always fit what later prompts carry. */
export const OWN_KNOWN_MAX = MAX_QUESTION_CHARS;

const cap1 = (w: QuestionWord) => `${w[0].toUpperCase()}${w.slice(1)}`;
/**
 * A question word at the start of the box, as a chip put it there (or the learner typed it), with any clitic it carries
 * ("What's", "Who’s", "Where'd"): the chip replaces it whole.
 */
const LEADING_WORD = new RegExp(`^(?:${WORDS.join('|')})(?:['’](?:s|re|ll|d|ve))?(?=\\s|$)\\s*`, 'i');

/**
 * Frame in a session on the learner's own scenario. There is no colleague: the mentor's restatement of the situation
 * stands where a seed shows its ask, and the learner writes their questions and, for each, what they know of the
 * answer, or marks it as something they would need to find out. No call is made. At Guided and Supported, chips of the
 * six question words start the box. The level's Frame cap holds.
 */
export function OwnFrame({
  api,
  state,
  scenario: s,
  below,
  onReady,
  words,
}: {
  api: SessionApi;
  state: SessionState;
  scenario: SituationDraft;
  below?: ReactNode;
  onReady: () => void;
  /**
   * The glossary's terms and plain words, from the topic card the reading named (Q1), as a written scenario's Frame has
   * them. Absent, or a scenario with no topic: nothing is glossed and no plain words are shown.
   */
  words?: StageWords;
}) {
  // One set per screen, made afresh each render, handed to the glossed lines in reading order.
  const gloss: GlossProps = { terms: words?.terms ?? [], on: words?.on ?? false, seen: new Set() };
  const [question, setQuestion] = useState('');
  const [known, setKnown] = useState('');
  // Where the caret goes after a chip: after its word and a space, in the commit that shows the word.
  const [caret, setCaret] = useState<{ at: number; n: number } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const cap = FRAME_CAP[state.level];
  const left = cap - state.asked.length;
  const open = canAsk(state) && !api.busy;
  const chips = state.level !== 'independent';
  const arrived = useArrivals(state.asked.map((_, i) => `a${i}`));

  useLayoutEffect(() => {
    if (!caret || !box.current) return;
    box.current.focus({ preventScroll: true });
    box.current.setSelectionRange(caret.at, caret.at);
  }, [caret]);

  /** A chip's word at the start of the box: it replaces a question word already there, and never stacks on it. */
  const startWith = (w: QuestionWord) => {
    const word = `${cap1(w)} `;
    const next = `${word}${question.replace(LEADING_WORD, '')}`.slice(0, MAX_QUESTION_CHARS);
    setQuestion(next);
    setCaret((c) => ({ at: word.length, n: (c?.n ?? 0) + 1 }));
  };

  const save = (k: string | null) => {
    const next = askOwn(state, question, k, Date.now());
    if (next === state) return;
    api.commit(next);
    setQuestion('');
    setKnown('');
  };
  const canSave = open && sendable(question);

  return (
    <div>
      <StageHeading>Frame: decide what to ask</StageHeading>
      {below}
      {words?.content && <PlainWords content={words.content} scenario={s} startingPoint={words.startingPoint} />}
      {s.own && (
        <p data-own-situation="" className="mb-4 max-w-prose text-lg whitespace-pre-line" style={{ fontFamily: 'var(--font-voice)' }}>
          <Glossed text={s.own.restated} {...gloss} />
        </p>
      )}
      <MentorLine text={ownFrameLine(cap)} />

      {chips && (
        <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Question words">
          {WORDS.map((w) => (
            <button
              key={w}
              type="button"
              disabled={!open}
              onClick={() => startWith(w)}
              className={`rounded-full px-3 py-1 disabled:opacity-50 ${FOCUS}`}
              style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
            >
              {cap1(w)}
            </button>
          ))}
        </div>
      )}

      <label htmlFor="own-frame-question" className="sr-only">
        Your question
      </label>
      <input
        id="own-frame-question"
        ref={box}
        value={question}
        maxLength={MAX_QUESTION_CHARS}
        disabled={!open}
        data-home={open ? '' : undefined}
        onChange={(e) => setQuestion(e.target.value)}
        className={`w-full rounded p-2 disabled:opacity-60 ${FOCUS}`}
        style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
      />
      <CharCounter length={question.length} max={MAX_QUESTION_CHARS} />

      <label htmlFor="own-frame-known" className="mb-1 block text-sm font-semibold">
        {WHAT_YOU_KNOW}
      </label>
      <textarea
        id="own-frame-known"
        rows={2}
        value={known}
        maxLength={OWN_KNOWN_MAX}
        disabled={!open}
        onChange={(e) => setKnown(e.target.value.slice(0, OWN_KNOWN_MAX))}
        className={`w-full rounded p-2 disabled:opacity-60 ${FOCUS}`}
        style={{ border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
      />
      <CharCounter length={known.length} max={OWN_KNOWN_MAX} />
      <div className="mb-2 flex flex-wrap gap-2">
        <button type="button" disabled={!canSave || !sendable(known)} onClick={() => save(known)} className={QUIET_CLASS} style={QUIET}>
          {SAVE_KNOWN}
        </button>
        <button type="button" disabled={!canSave} onClick={() => save(null)} className={QUIET_CLASS} style={QUIET}>
          {FIND_OUT}
        </button>
      </div>
      <p className="mb-4 text-sm" style={{ color: 'var(--muted)' }}>
        {left === 1 ? '1 question left' : `${left} questions left`}
      </p>

      <div role="log" aria-label="Your questions">
        {state.asked.map((a, i) => (
          <div key={i} className="mb-2">
            <LearnerBubble text={a.question} arrive={arrived(`a${i}`)} />
            <p data-asked-known="" className="mb-4 ml-auto w-fit max-w-prose text-sm" style={{ fontFamily: 'var(--font-ui)' }}>
              <span className="font-semibold" style={{ color: 'var(--muted)' }}>
                {a.findOut ? TO_FIND_OUT : `${WHAT_YOU_KNOW}:`}
              </span>
              {a.findOut ? null : ` ${a.reply}`}
            </p>
          </div>
        ))}
      </div>

      <button
        type="button"
        disabled={api.busy}
        data-home={open ? undefined : ''}
        onClick={onReady}
        className={PRIMARY_CLASS}
        style={PRIMARY}
      >
        I'm ready
      </button>
    </div>
  );
}
