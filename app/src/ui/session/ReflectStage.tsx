import { useContext, useEffect, useRef, useState } from 'react';
import type { Content } from '@/content/load';
import type { HabitRecord } from '@/engine/progress';
import { REPLAY_LINK } from '@/ui/copy-batch-5';
import { FOCUS } from '@/ui/focus';
import { NowRepeated } from './NowRepeated';
import { forgetReflectTyped, keepReflectTyped, reflectTypedOn } from './reflectTyped';
import { tellSession } from '@/engine/readback';
import { answerVariant, expertNotes } from '@/engine/reflect';
import { EXPERT_NOTES_HEADING, ExpertNotes, NOTHING_ON_THIS, RouteTable, supposedFact } from './RouteTable';
import type { SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import { ThemeChoice } from '@/ui/Shell';
import { applyTheme, lookInEffect } from '@/theme/theme';
import { CappedBox, generatedLine, LearnerBubble, MentorLine, PRIMARY, PRIMARY_CLASS, ProblemLine, QUIET, QUIET_CLASS, sayAgainLine, sendable } from './parts';
import { STANDING_LINE, STANDING_LINE_DRAFT, standingLineFor } from '@/ui/own/finished-copy';
import { OwnReflect } from '@/ui/own/OwnReflect';
import { ReadBack } from './ReadBack';
import type { SessionApi } from './useSession';

/** The Session copy for a scenario written by a model (defined in parts, so the read cards can use it too). */
export { generatedLine };

export { STANDING_LINE, STANDING_LINE_DRAFT };
export { EXPERT_NOTES_HEADING, NOTHING_ON_THIS };

/** The standing line that is true of the content: reviewed habits only when everything is reviewed. */
export const standingLine = (content: Pick<Content, 'allReviewed'>): string => standingLineFor(content.allReviewed());
export const THEME_OFFER_ID = 'theme-offer';

export { supposedFact };

/**
 * The one-time "Prefer a darker look?" line: shown at the end of the learner's first finished
 * session (no habit records yet) when the look in effect is the light one, recorded as seen the moment it shows, so it
 * never returns. When the look is already the dark one it is not made and not recorded, so a system that later turns
 * light can still be offered it once.
 */
function useThemeOffer(store: Store): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.all([store.getSettings(), store.getHabits()])
      .then(async ([settings, habits]) => {
        if (settings.coachSeen.includes(THEME_OFFER_ID) || habits.length > 0 || lookInEffect(settings.theme) !== 'dawn') return;
        if (live) setShow(true);
        await store.saveSettings({ coachSeen: [...settings.coachSeen, THEME_OFFER_ID] });
      })
      .catch((e: unknown) => console.warn('Could not check or record the darker-look offer.', e));
    return () => {
      live = false;
    };
  }, [store]);
  return show;
}

/** The habit records as they stand, read once as the stage opens: what moved is computed from them until the session finishes. */
function useRecords(store: Store): HabitRecord[] | null {
  const [records, setRecords] = useState<HabitRecord[] | null>(null);
  useEffect(() => {
    let live = true;
    store
      .getHabits<HabitRecord>()
      .then((r) => live && setRecords(r))
      .catch((e: unknown) => console.warn('Could not read the habit map; what moved is left out.', e));
    return () => {
      live = false;
    };
  }, [store]);
  return records;
}

export function ReflectStage({
  api,
  state,
  content,
  provider,
  store,
  onFinish,
  onReplay,
}: {
  api: SessionApi;
  state: SessionState;
  content: Content;
  provider: Provider;
  store: Store;
  /** Finishes the session, as Done for now does on this stage. */
  onFinish: () => void;
  /** M54: the replay of what the mentor chose for this session (Task 9). Without it, the link is not drawn. */
  onReplay?: () => void;
}) {
  const s = content.scenario(state.scenarioId);
  // What was held when the replay (M54) was opened comes back here once; the own Reflect's box reports what is typed in it.
  const [heldText] = useState(() => reflectTypedOn(state.id));
  useEffect(() => forgetReflectTyped(), []);
  const [reply, setReply] = useState(heldText);
  const ownTyped = useRef(heldText);
  /** M54: what is typed and not sent is held in memory (never stored) for Back to bring back, then the replay opens. */
  const toReplay = onReplay
    ? () => {
        keepReflectTyped(state.id, own ? ownTyped.current : reply);
        onReplay();
      }
    : undefined;
  const [switched, setSwitched] = useState(false);
  const offer = useThemeOffer(store);
  const records = useRecords(store);
  const chooseTheme = useContext(ThemeChoice);
  const own = s.source === 'own';
  const answered = state.variantReply !== null;

  // The mentor's narrative is asked for once as the stage opens; it never shows a problem, and its
  // arrival leaves focus where the learner has put it. It never holds up the changed fact: while
  // it is the only call in flight the box and Send stay usable, and sending cancels it, leaving it
  // out for this visit (it is not asked again until the stage opens again).
  const told = useRef(false);
  const [narrating, setNarrating] = useState(false);
  useEffect(() => {
    if (told.current || state.stage !== 'reflect' || state.narrative !== undefined) return;
    told.current = true;
    setNarrating(true);
    void api
      .call(
        async (before, onText, signal) =>
          // An own session's narrative is checked on the device, sentence by sentence, and not streamed.
          tellSession(before, content, provider, Date.now(), onText, signal, own ? await api.ensureVocabulary() : null),
        undefined,
        // Neutral: a text call whose failures are never shown says nothing of the model's format (useSession `struggling`).
        { keepFocus: true, neutral: true },
      )
      .finally(() => setNarrating(false));
  });
  // Busy with something other than the narrative: the changed fact's own call.
  const held = (api.busy && !narrating) || api.finishing;

  const stopNarrative = () => {
    if (narrating) {
      api.cancel();
      setNarrating(false);
    }
  };
  const send = () => {
    stopNarrative();
    return api.call((before, _onText, signal) => answerVariant(before, s, reply, provider, Date.now(), signal));
  };

  const darker = () => {
    setSwitched(true);
    if (chooseTheme) return chooseTheme('lamplight');
    applyTheme('lamplight');
    store.saveSettings({ theme: 'lamplight' }).catch((e: unknown) => console.warn('Could not save the theme; it will not persist.', e));
  };

  return (
    <div>
      <ReadBack state={state} content={content} records={records} streaming={narrating ? api.streaming : ''} busy={narrating} />
      {/* M49 as a plain line: the session is not finished, so the habit's record is not written yet; the finished view links it. */}
      <NowRepeated state={state} content={content} records={records} />
      {toReplay && (
        <p className="mb-8">
          <button type="button" onClick={toReplay} className={`rounded text-left font-semibold underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
            {REPLAY_LINK}
          </button>
        </p>
      )}
      {own ? (
        <OwnReflect
          api={api}
          state={state}
          scenario={s}
          content={content}
          provider={provider}
          held={held}
          beforeSend={stopNarrative}
          onFinish={onFinish}
          initialReply={heldText}
          onTyped={(raw) => (ownTyped.current = raw)}
        />
      ) : (
        <>
      {/* An own scenario has no facts and no answer key: it is never drawn there. */}
      <RouteTable scenario={s} state={state} />

      {/* After the session's own account (the read-back and the route table), before the changed fact: the lead's notes on the
          statement its "do less" point uses, when there is one and it has some. An own scenario never has such a point. */}
      <ExpertNotes notes={expertNotes(s, content)} />

      <h3 className="mb-2 text-lg font-semibold">Now change one fact.</h3>
      <MentorLine text={`Suppose ${supposedFact(s.variant.changed_fact)} Would your answer to ${s.ask.name} still hold?`} />
      <div role="log" aria-label="The changed fact">
        {answered && (
          <>
            <LearnerBubble text={state.variantReply!} />
            <MentorLine text={state.variantNote ?? ''} arrive />
          </>
        )}
      </div>
      {!answered && (
        <>
          <CappedBox
            id="variant"
            label="Your answer to the changed fact"
            value={reply}
            onChange={setReply}
            disabled={held}
            home
          />
          {api.problem && (
            <ProblemLine
              problem={api.problem}
              onRetry={send}
              onMoveOn={api.problem.kind === 'could_not_assess' ? onFinish : undefined}
              canRetry={sendable(reply)}
              disabled={held}
            />
          )}
          <button
            type="button"
            onClick={send}
            disabled={held || !sendable(reply)}
            className={`mb-4 ${PRIMARY_CLASS}`}
            style={PRIMARY}
          >
            Send
          </button>
        </>
      )}

        </>
      )}

      {offer && !switched && (
        <p className="mt-6 flex items-center gap-3">
          Prefer a darker look?
          <button type="button" onClick={darker} className={QUIET_CLASS} style={QUIET}>
            Switch to Lamplight
          </button>
        </p>
      )}

      <p className="mt-6 text-sm" style={{ color: 'var(--muted)' }}>
        {standingLine(content)}
      </p>
      {sayAgainLine(s) && (
        <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
          {sayAgainLine(s)}
        </p>
      )}
    </div>
  );
}
