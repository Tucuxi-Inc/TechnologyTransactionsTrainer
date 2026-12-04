import { useState } from 'react';
import type { Content } from '@/content/load';
import { ADVISE_COUNT, lengthOf, longLineFor } from '@/engine/advise-length';
import { MAX_ANSWER_CHARS } from '@/engine/budget';
import { submitDraft, toReflect } from '@/engine/advise';
import { OWN_AUDIENCES } from '@/engine/own/read';
import { audienceOf, OWN_AUDIENCE_LABEL } from '@/engine/own/stages';
import type { SessionState } from '@/engine/session';
import type { Provider } from '@/provider/types';
import { FOCUS } from '@/ui/focus';
import { BEFORE_ADVISE, withName } from '@/ui/copy-batch-2';
import { CappedBox, ColleagueLine, MentorLine, StageHeading, PRIMARY, PRIMARY_CLASS, ProblemLine, QUIET, QUIET_CLASS, sendable } from './parts';
import type { SessionApi } from './useSession';
import { OWN_DRAFT_LABEL } from '@/ui/own/finished-copy';

export const STARTERS = ['Short answer: ', "What I'd offer them: ", 'What I need from you: '];

/** Advise on the learner's own scenario: who they write to is theirs to choose (Global Constraints). */
export const OWN_AUDIENCE_QUESTION = 'Who are you writing to?';
/** Drafts for the lead: the own stage's heading, the mentor's line and the box's name. */
export const OWN_ADVISE_HEADING = 'Advise: write your advice';
export const OWN_ADVISE_LINE = 'Write your advice. Five sentences or fewer.';
export { OWN_DRAFT_LABEL };

export function AdviseStage({ api, state, content, provider }: { api: SessionApi; state: SessionState; content: Content; provider: Provider }) {
  const s = content.scenario(state.scenarioId);
  const own = s.source === 'own';
  const [draft, setDraft] = useState(state.draft ?? '');
  const length = lengthOf(draft);
  const canSend = state.notes.length < 2;
  const label = state.notes.length === 0 ? 'Send' : 'Revise';
  // The one revision is spent only on a reply that differs from the one the last note was given on (hands-on finding (g); review I1:
  // not the reply last sent, which a failed call keeps too). Space at either end is no change. Stored before that was kept: the draft.
  const noted = state.notedDraft ?? state.draft;
  const unchanged = state.notes.length > 0 && noted !== null && draft.trim() === noted.trim();
  // The audience is chosen before the first draft; the reading's guess is selected until then (ruling T26-b).
  const audience = own ? audienceOf(state, s) : null;
  const beforeAdvise = (state.adviseGiven ?? []).flatMap((id) => s.facts.filter((f) => f.id === id));

  // An own session's check is loaded again first if it could not be before (M2).
  // The habits an own session's note may name, by name: the session's, as the changed-fact note's are.
  const habits = own ? [...new Set(s.points.map((p) => content.habit(p.habit).name))] : [];
  const send = () =>
    api.call(async (before, _onText, signal) => submitDraft(before, s, draft, provider, Date.now(), signal, own ? await api.ensureVocabulary() : null, habits));
  const moveOn = () => api.commit(toReflect(state, Date.now()));

  const insert = (starter: string) => {
    const joined = draft === '' || draft.endsWith('\n') ? `${draft}${starter}` : `${draft}\n${starter}`;
    setDraft(joined.slice(0, MAX_ANSWER_CHARS));
  };

  return (
    <div>
      <StageHeading>{own ? OWN_ADVISE_HEADING : 'Advise: answer the business'}</StageHeading>
      {own && audience && (
        <fieldset className="mb-4" disabled={api.busy || state.notes.length > 0}>
          <legend className="mb-2 text-lg" style={{ fontFamily: 'var(--font-voice)' }}>
            {OWN_AUDIENCE_QUESTION}
          </legend>
          <div className="flex flex-wrap gap-3">
            {OWN_AUDIENCES.map((a) => (
              <label key={a} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="own-audience"
                  value={a}
                  checked={audience === a}
                  onChange={() => api.commit({ ...state, audience: a, updatedAt: Date.now() })}
                  className={FOCUS}
                />
                {OWN_AUDIENCE_LABEL[a]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {/* The facts the good points rely on that the learner had not got, given before Advise (copy batch 2, B4): the line, then each fact as the colleague's turn. */}
      {!own && beforeAdvise.length > 0 && (
        <div data-before-advise="">
          <MentorLine text={withName(BEFORE_ADVISE, s.ask.name)} />
          {beforeAdvise.map((f) => (
            <ColleagueLine key={f.id} who={s.ask.name} text={f.text} />
          ))}
        </div>
      )}
      <MentorLine text={own ? OWN_ADVISE_LINE : `Write back to ${s.ask.name}. Five sentences or fewer.`} />

      {state.level === 'guided' && canSend && (
        <div className="mb-2 flex flex-wrap gap-2" role="group" aria-label="Sentence starters">
          {STARTERS.map((st) => (
            <button
              key={st}
              type="button"
              disabled={api.busy}
              onClick={() => insert(st)}
              className={`rounded-full px-3 py-1 text-sm disabled:opacity-50 ${FOCUS}`}
              style={{ border: '1px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' }}
            >
              {st}
            </button>
          ))}
        </div>
      )}

      <CappedBox id="draft" label={own ? OWN_DRAFT_LABEL : `Your reply to ${s.ask.name}`} value={draft} onChange={setDraft} describedBy="advise-count" disabled={api.busy || !canSend} rows={5} home={canSend} />
      {/* How long the reply is, in words. Nothing is refused: a long reply is sent as written. The count is not announced as the
          learner types; the long line is, once, when it first appears, and only while the reply can still be sent. Both are
          empty and take no room until there is something to say. */}
      <div className="text-sm" style={{ fontFamily: 'var(--font-ui)' }}>
        <div id="advise-count" data-testid="advise-count" className={length.sentences > 0 ? 'mb-1' : undefined} style={{ color: 'var(--muted)' }}>
          {ADVISE_COUNT(length.sentences)}
        </div>
        <div data-testid="advise-long" aria-live="polite" className={length.long && canSend ? 'mb-2' : undefined} style={{ color: 'var(--ink)' }}>
          {canSend ? longLineFor(length.by) : ''}
        </div>
      </div>

      <div role="log" aria-label="The mentor's notes">
        {state.notes.map((n, i) => (
          <MentorLine key={i} text={n} italic arrive />
        ))}
      </div>

      {api.problem && (
        <ProblemLine problem={api.problem} onRetry={send} onMoveOn={api.problem.kind === 'could_not_assess' && state.draft !== null ? moveOn : undefined} canRetry={sendable(draft) && !unchanged} disabled={api.busy} />
      )}

      <div className="flex flex-wrap gap-2">
        {canSend && (
          <button
            type="button"
            onClick={send}
            disabled={api.busy || !sendable(draft) || unchanged}
            className={state.notes.length === 0 ? PRIMARY_CLASS : QUIET_CLASS}
            style={state.notes.length === 0 ? PRIMARY : QUIET}
          >
            {label}
          </button>
        )}
        {state.draft !== null && (
          <button type="button" onClick={moveOn} disabled={api.busy} data-home={canSend ? undefined : ''} className={PRIMARY_CLASS} style={PRIMARY}>
            Continue
          </button>
        )}
      </div>
    </div>
  );
}
