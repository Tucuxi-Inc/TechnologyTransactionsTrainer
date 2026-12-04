import { useId, useState } from 'react';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { findOutList, OWN_LINE } from '@/engine/own/stages';
import { answerOwnVariant } from '@/engine/reflect';
import type { SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';
import { CounselQuestion } from '@/ui/own/CounselQuestion';
import {
  COUNSEL_HEADING, FIND_OUT_HEADING, HYPOTHETICAL_HEADING, HYPOTHETICAL_LABEL, NO_FIND_OUT, NO_RAISED, RAISED_HEADING, TO_FIND_OUT, WHAT_YOU_KNOW,
} from '@/ui/own/finished-copy';
import { CappedBox, LearnerBubble, MentorLine, PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS, sendable, StrugglingLines } from '@/ui/session/parts';
import type { SessionApi } from '@/ui/session/useSession';

export { CounselQuestion };
// The headings and the empty-list lines live in the leaf the finished view shares.
export { RAISED_HEADING, COUNSEL_HEADING, FIND_OUT_HEADING, HYPOTHETICAL_HEADING, NO_RAISED, NO_FIND_OUT, HYPOTHETICAL_LABEL };
/** Ruling T26-g: the note could not be written, or was refused on the device. New copy, a draft for the lead. */
export const NO_NOTE_LINE = 'The mentor could not write a note on that just now.';

/**
 * Reflect on the learner's own scenario, after the read-back, in place of a seed's route table and changed fact: the
 * learner's questions (each with what they knew, or "To find out"), the questions an experienced counsel would ask
 * (each with its question word and why, under OWN_LINE: the model wrote them), the find-out list, and the mentor's
 * hypothetical with one reply box and one note on the reply. There is no expert's answer and no verdict on whether a
 * question mattered. If the note cannot be had, the reply is kept and NO_NOTE_LINE shows, with one Try again; Move on,
 * which finishes the session as it does beside a written session's failed note, stays whatever the note's fate.
 */
export function OwnReflect({
  api,
  state,
  scenario: s,
  content,
  provider,
  held,
  beforeSend,
  onFinish,
  initialReply = '',
  onTyped,
}: {
  api: SessionApi;
  state: SessionState;
  scenario: Scenario;
  content: Content;
  provider: Provider;
  /** A call of the stage's own (or the finish) is out: the box and its buttons wait. */
  held: boolean;
  /** Runs before the reply is sent (Reflect cancels its narrative then). */
  beforeSend: () => void;
  /** Finishes the session, as Done for now does on this stage. */
  onFinish: () => void;
  /** What the box opens with: what was typed and not sent when the learner opened the replay (M54) (ui/session/reflectTyped.ts). */
  initialReply?: string;
  /** Told of what is typed, so Reflect can hold it if the learner opens the replay (M54). */
  onTyped?: (raw: string) => void;
}) {
  const [reply, setReplyNow] = useState(initialReply);
  const setReply = (raw: string) => {
    setReplyNow(raw);
    onTyped?.(raw);
  };
  // T26-g's one Try again is for the no-note line only; a failure with its own sentence keeps Try again.
  const [noteRetried, setNoteRetried] = useState(false);
  const own = s.own;
  const raisedId = useId();
  const counselId = useId();
  const findOutId = useId();
  const findOut = findOutList(state);
  const habits = [...new Set(s.points.map((p) => p.habit))].map((h) => content.habit(h).name);
  const replied = state.variantReply !== null;
  const noted = state.variantNote !== null;
  // A failure with its own sentence says the one the session's call holds for Reflect (M3); a note that could not be
  // used or was refused says NO_NOTE_LINE.
  const failure = api.problem?.kind === 'failure' ? api.problem.message : null;
  const sentence = failure ?? NO_NOTE_LINE;
  const canRetry = failure !== null || !noteRetried;

  const send = () => {
    beforeSend();
    // The reply is stored before its note is asked for, so it is kept whether or not a note is ever written: Done for
    // now while the note is being written cancels the call, and a cancelled call's result is dropped (R8).
    if (state.variantReply === null) api.commit({ ...state, variantReply: reply, updatedAt: Date.now() });
    return api.call(async (before, _onText, signal) =>
      answerOwnVariant(before, s, reply, provider, Date.now(), signal, await api.ensureVocabulary(), habits),
    );
  };
  const tryAgain = () => {
    if (failure === null) setNoteRetried(true);
    void send();
  };

  return (
    <div>
      <h3 id={raisedId} className="mb-2 text-lg font-semibold">
        {RAISED_HEADING}
      </h3>
      {state.asked.length === 0 ? (
        <p className="mb-6 text-sm">{NO_RAISED}</p>
      ) : (
        <ul aria-labelledby={raisedId} className="mb-6 grid gap-3">
          {state.asked.map((a, i) => (
            <li key={i}>
              <span className="block">{a.question}</span>
              <span className="block text-sm" style={{ color: 'var(--muted)' }}>
                {a.findOut ? TO_FIND_OUT : `${WHAT_YOU_KNOW}: ${a.reply}`}
              </span>
            </li>
          ))}
        </ul>
      )}

      <h3 id={counselId} className="mb-1 text-lg font-semibold">
        {COUNSEL_HEADING}
      </h3>
      <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
        {OWN_LINE}
      </p>
      <ul aria-labelledby={counselId} className="mb-6 grid gap-3">
        {(own?.counsel ?? []).map((c, i) => (
          <li key={i}>
            <span className="block">
              <CounselQuestion word={c.word} question={c.question} />
            </span>
            <span className="block text-sm" style={{ color: 'var(--muted)' }}>
              {c.why}
            </span>
          </li>
        ))}
      </ul>

      <h3 id={findOutId} className="mb-2 text-lg font-semibold">
        {FIND_OUT_HEADING}
      </h3>
      {findOut.length === 0 ? (
        <p className="mb-6 text-sm">{NO_FIND_OUT}</p>
      ) : (
        <ul aria-labelledby={findOutId} className="mb-6 list-disc pl-6">
          {findOut.map((q, i) => (
            <li key={i}>{q}</li>
          ))}
        </ul>
      )}

      <h3 className="mb-2 text-lg font-semibold">{HYPOTHETICAL_HEADING}</h3>
      <MentorLine text={own?.hypothetical ?? ''} />
      <div role="log" aria-label="The hypothetical">
        {replied && <LearnerBubble text={state.variantReply!} />}
        {noted && <MentorLine text={state.variantNote!} arrive />}
      </div>
      {replied && !noted && !api.busy && (
        <div role="alert" className="my-3 rounded p-3" style={{ border: '1px solid var(--line)', background: 'var(--margin)' }}>
          <p className="mb-2">{sentence}</p>
          {api.problem?.struggling && <StrugglingLines sentence={sentence} />}
          <div className="flex gap-2">
            {canRetry && (
              <button type="button" onClick={tryAgain} disabled={held} data-home="" className={QUIET_CLASS} style={QUIET}>
                Try again
              </button>
            )}
            <button type="button" onClick={onFinish} disabled={held} data-home={canRetry ? undefined : ''} className={QUIET_CLASS} style={QUIET}>
              Move on
            </button>
          </div>
        </div>
      )}
      {!replied && (
        <>
          <CappedBox id="hypothetical" label={HYPOTHETICAL_LABEL} value={reply} onChange={setReply} disabled={held} home />
          <button type="button" onClick={send} disabled={held || !sendable(reply)} className={`mb-4 ${PRIMARY_CLASS}`} style={PRIMARY}>
            Send
          </button>
        </>
      )}
    </div>
  );
}
