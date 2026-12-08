// The notice before a depth session goes on (draft triage, Task 21; spec §4). A depth session carries its triage's document text (its
// seed, `depthSeed`) on every call, so it carries the triage's confirmation under the same rule: while the provider and the model are the
// ones the triage's notice named, it opens as it is; if either has changed, the triage's own notice shows again before the session is
// drawn (and so before its next call), and the new consent is recorded on the triage only when the learner accepts. The app puts every
// session it opens through this gate (Home's Pick up, Settings, the replay, the map, the triage's own Continue), so none is missed. A
// session no triage links to is not a depth session, and passes at once. Loaded as a lazy chunk, only in a build with the triage in it,
// and run there whether or not the triage is turned on (ruling R37); a build without it holds such a session back instead (DepthHeld).
import { useEffect, useState } from 'react';
import { resumeCleared } from '@/engine/triage/consent';
import { TriageSchema, type Triage } from '@/engine/triage/types';
import type { Provider } from '@/provider/types';
import type { Store } from '@/store/db';
import { RESUME_NOTICE_LINE } from '@/ui/copy-batch-13';
import { SendNotice } from '@/ui/own/SendNotice';
import { DEPTH_TRIAGE_GONE } from '@/ui/copy-batch-14';
import { depthOf, DepthRefused, triageOfSession } from '@/ui/DepthHeld';
import { GettingReady, useSharedWaitingLine } from '@/ui/session/SessionView';
import { withConsent } from './newTriage';
import { TriageNotice } from './TriageNotice';

// How a session is found to be a triage's: one rule for this gate and for the gate of a build without the triage (DepthHeld).
export { depthOf, triageOfSession };

type Gate = { kind: 'checking' } | { kind: 'notice'; triage: Triage } | { kind: 'refused' };

/**
 * Holds a session back until its triage's consent names `provider` and its model. `onPass` gives the triage's id (a depth session's
 * exit goes back to it) or undefined for a session that is no triage's; `onBack` is the notice's Go back, which sends nothing and writes
 * nothing. A session marked as a triage's whose triage is missing or does not read is refused (ruling R39): no notice and no call, a
 * line that says why (DEPTH_TRIAGE_GONE), and Back to Home. A store that cannot be read holds the session back too: nothing is sent on a
 * guess, and the learner goes back.
 */
export function DepthGate({
  store,
  provider,
  sessionId,
  onPass,
  onBack,
}: {
  store: Pick<Store, 'allTriages' | 'getTriage' | 'saveTriage' | 'getSession'>;
  provider: Provider;
  sessionId: string;
  onPass: (triageId: string | undefined) => void;
  onBack: () => void;
}) {
  const [gate, setGate] = useState<Gate>({ kind: 'checking' });
  // A question's notice is shown afresh (a new key) when its consent could not be kept, so it can be answered again.
  const [noticeKey, setNoticeKey] = useState(0);
  useEffect(() => {
    let live = true;
    depthOf(store, sessionId).then(
      (d) => {
        if (!live) return;
        if (d.kind === 'none') return onPass(undefined);
        if (d.kind === 'unreadable') return setGate({ kind: 'refused' });
        const t = d.triage;
        if (resumeCleared(t, provider) !== null) return onPass(t.id);
        setGate({ kind: 'notice', triage: t });
      },
      (e: unknown) => {
        console.warn('Could not read the triages; the session was not opened.', e);
        if (live) onBack();
      },
    );
    return () => {
      live = false;
    };
    // One session and one provider per mount: the app gives a new key for either.
  }, []);

  // While the triages are read, the waiting line holds focus (Task 21: focus never rests on nothing): the app's one line for the whole
  // open where there is one (R43), so it is not drawn here and drawn again by the session; on its own, the line itself.
  const shared = useSharedWaitingLine(gate.kind === 'checking');
  if (gate.kind === 'checking') return shared ? null : <GettingReady />;
  if (gate.kind === 'refused') return <DepthRefused line={DEPTH_TRIAGE_GONE} onBack={onBack} />;
  const t = gate.triage;
  /**
   * The triage as kept when Send is pressed, read afresh: the consent is recorded on it, not on the copy read at mount, so a change kept
   * since (another tab's, or the app's own) is not overwritten. One that is gone or no longer reads is a failure: nothing is sent.
   */
  const latest = async (): Promise<Triage> => {
    const parsed = TriageSchema.safeParse(await store.getTriage<unknown>(t.id));
    if (!parsed.success) throw new Error('The triage is gone or cannot be read.');
    return parsed.data;
  };
  if ('question' in t.source) {
    return (
      <SendNotice
        key={noticeKey}
        provider={provider}
        text={t.source.question}
        note={RESUME_NOTICE_LINE}
        onSend={() => {
          const accept = async () => {
            const saved = withConsent(await latest(), provider, Date.now());
            await store.saveTriage(saved);
            return saved;
          };
          accept().then(
            (saved) => onPass(saved.id),
            (e: unknown) => {
              console.warn('Could not save that the notice was accepted; nothing was sent.', e);
              setNoticeKey((n) => n + 1);
            },
          );
        }}
        onBack={onBack}
      />
    );
  }
  // The session is one issue's, not the document's: the notice does not count the calls working through the whole document takes.
  return <TriageNotice store={store} triage={t} provider={provider} estimate={false} latest={latest} onCleared={(_c, saved) => onPass(saved.id)} onBack={onBack} />;
}
