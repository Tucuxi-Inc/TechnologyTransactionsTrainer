import { useLayoutEffect, useRef } from 'react';
import type { Content } from '@/content/load';
import type { CallCounts } from '@/engine/calls';
import type { GenerateProgress, Situation, SituationDraft } from '@/engine/generate';
import type { GeneratePlan } from '@/engine/picker';
import { failFact, SAVE_FAILED, writingQuestion } from '@/ui/failures';
import { PRIMARY, PRIMARY_CLASS, QUIET, QUIET_CLASS } from './parts';

/** Under Frame's heading while the questions are being written. */
export const STILL_WRITING_LINE =
  'The mentor is still writing its questions for this scenario. Your work here is saved once they are ready.';
/** State A: the learner finished Frame before the questions are ready. */
export const STILL_WRITING = 'The mentor is still writing its questions.';
export const QUESTIONS_READY = 'The questions are ready.';
/** State B: the questions could not be written after Frame began. */
export const COULD_NOT_FINISH = 'The mentor could not finish writing this scenario.';
export const COULD_NOT_FINISH_DETAIL =
  'Your notes from this page are still here. You can ask the mentor to try the questions again, or go back to Home; if you go back, this scenario and what you wrote on it are not kept.';

/**
 * Said at the first press of Change provider on a session still on its draft (its questions being written, failed, or
 * failed to save): leaving starts a new scenario (ruling F-1). New copy, for the project lead.
 */
export const CHANGE_PROVIDER_FROM_DRAFT = 'Changing provider starts a new scenario. This one, and what you wrote on it, are not kept.';

/**
 * What the session screen is handed when the situation has passed its checks: the plan and the cards it is written
 * from, the scenario id, the situation as the learner sees it (the draft), and the situation in the form the questions
 * are written against, passed back to the generator as it was handed over. None of it is ever stored, apart from `calls`, which the
 * session's record starts from.
 */
export interface DraftStart {
  plan: GeneratePlan;
  content: Content;
  scenarioId: string;
  draft: SituationDraft;
  situation: Situation;
  /** The model calls made on the way to the situation (the fit call, the situation and their re-asks), by purpose. */
  calls?: CallCounts;
}

/**
 * Where the writing of a draft session's questions stands: being written (with the generator's last step), being
 * saved (the whole scenario passed; from here the work is kept), or failed (with the sentence of its own the failure
 * has, if any). A session that is not, or is no longer, a draft has none.
 */
export type Drafting =
  | { phase: 'writing' | 'saving'; at: GenerateProgress | null }
  | { phase: 'failed'; detail: string | null }
  /** The whole scenario passed and could not be saved; `scenarioKept`: the scenario was, the session was not. */
  | { phase: 'unsaved'; scenarioKept: boolean };

/**
 * The quiet line under Frame's heading: the sentence while the questions are written, then nothing. Its place is held
 * by an unseen copy of the sentence, so the line takes the room its text takes at this width (one line or two) and
 * nothing below it moves when it empties. The live region lies over that copy, out of the flow.
 */
export function DraftingLine({ writing }: { writing: boolean }) {
  return (
    <div className="relative mb-3 text-sm" data-drafting-line="">
      <p aria-hidden="true" data-reserve="" style={{ visibility: 'hidden' }}>
        {STILL_WRITING_LINE}
      </p>
      <p role="status" className="absolute inset-0" style={{ color: 'var(--muted)' }}>
        {writing ? STILL_WRITING_LINE : ''}
      </p>
    </div>
  );
}

/**
 * State A, in place of Frame: the questions are still being written. The region takes focus when it shows; when the
 * questions are ready it says so and Go on appears and takes focus. Nothing advances by itself.
 */
export function DraftWaiting({ at, ready, onBack, onGo }: { at: GenerateProgress | null; ready: boolean; onBack: () => void; onGo: () => void }) {
  const region = useRef<HTMLDivElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    (ready ? go : region).current?.focus({ preventScroll: true });
  }, [ready]);
  const step = at?.step === 'point' ? writingQuestion(at.n, at.of) : '';
  return (
    <div>
      <div ref={region} role="status" tabIndex={-1} className="mb-4 rounded">
        <p className="mb-1">{ready ? QUESTIONS_READY : STILL_WRITING}</p>
        <p className="text-sm" style={{ color: 'var(--muted)', minHeight: '1.25em' }}>
          {ready ? '' : step}
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button type="button" onClick={onBack} className={QUIET_CLASS} style={QUIET}>
          Back to Frame
        </button>
        {ready && (
          <button ref={go} type="button" onClick={onGo} className={PRIMARY_CLASS} style={PRIMARY}>
            Go on
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * State B after a failed save: if the learner leaves, nothing is kept. A scenario saved without its session is removed
 * as they leave (useSession, ruling T26-d), so this is true whichever of the two saves failed.
 */
export const SAVE_FAILED_NOTHING_KEPT = 'If you go back to Home, this scenario and what you wrote on it are not kept.';

/**
 * State B, in place of Frame: the questions could not be written. Try the questions again (focused) asks for them
 * again on the same situation; Back to Home leaves, and nothing is kept. With `unsaved`, the whole scenario passed and
 * could not be saved: Try again saves it again, with no call, and the screen says what leaving would keep. A second
 * press while the first runs does nothing (useSession's retryQuestions).
 */
export function DraftFailed({
  detail,
  unsaved,
  onRetry,
  onHome,
}: {
  detail: string | null;
  unsaved?: boolean;
  onRetry: () => void;
  onHome: () => void;
}) {
  const tryRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    tryRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div>
      <div role="alert" className="mb-4 rounded">
        {unsaved ? (
          <>
            <p className="mb-2">{SAVE_FAILED}</p>
            <p>{SAVE_FAILED_NOTHING_KEPT}</p>
          </>
        ) : (
          <>
            <p className="mb-2">{COULD_NOT_FINISH}</p>
            {detail && <p className="mb-2">{detail}</p>}
            {failFact(detail, 'draft') && (
              <p className="mb-2 text-sm" style={{ color: 'var(--muted)' }}>
                {failFact(detail, 'draft')}
              </p>
            )}
            <p>{COULD_NOT_FINISH_DETAIL}</p>
          </>
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <button ref={tryRef} type="button" onClick={onRetry} className={QUIET_CLASS} style={QUIET}>
          {unsaved ? 'Try again' : 'Try the questions again'}
        </button>
        <button type="button" onClick={onHome} className={QUIET_CLASS} style={QUIET}>
          Back to Home
        </button>
      </div>
    </div>
  );
}
