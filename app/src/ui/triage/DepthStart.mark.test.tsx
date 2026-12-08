// A depth session carries its triage's id from the moment it starts (ruling R39), so the depth gates know it as a triage's even when its
// triage is missing or cannot be read. The mark is set where the depth session is created and linked (DepthStart), and it is kept even
// when the triage's link could not be. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SessionState } from '@/engine/session';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { DEPTH_HEADING, GO_DEEP } from '@/ui/copy-batch-13';
import { freshStore } from '@/ui/session/session-test-kit';
import { TriageFlow } from './TriageFlow';
import { catalog, V } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  await store.saveSettings({ level: 'guided' });
});

/** The own-session script's replies for the cap's seed (as DepthStart.test.tsx's). */
const SCRIPT: ScriptEntry[] = [
  {
    purpose: 'read_own',
    reply: {
      thin: false,
      title: 'A cap on liability that may be too low',
      restated: 'We act for the customer on a services agreement whose cap on liability may be too low for a breach of our data. The lawyer has to decide what to ask for.',
      stated: ['The cap is set by the fees paid.', 'The customer wants a higher cap for data breaches.'],
      counsel: [
        { word: 'what', question: 'What would a breach of our data cost us?', why: 'The cost sets how far the cap falls short.' },
        { word: 'who', question: 'Who else would carry the loss above the cap?', why: 'They live with whatever is agreed.' },
      ],
      audience: 'business colleague',
      sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 1 },
      hypothetical: 'The other side will not move the cap at all.',
      cards: [
        { id: 'who-else-is-affected', why: 'Others carry the loss the cap leaves.' },
        { id: 'why-now', why: 'The timing of the deal shapes what can be asked.' },
        { id: 'offer-a-yes-if', why: 'A higher cap for data alone sits between yes and no.' },
      ],
    },
  },
  {
    purpose: 'plan_own',
    reply: {
      p1: { question: 'Who will carry the loss if a breach costs more than the cap?', label: 'Named those who carry the loss' },
      p2: { question: 'What is the timing of this deal tied to for the business?', label: 'Asked what the timing depends on' },
      p3: { question: 'What would have to be true before we accept this cap?', label: 'Offered the cap on a condition' },
    },
  },
];

const AT_DEPTH: Triage = { ...TRIAGE, id: 'tri-mark', step: 'depth' };
const CAP = TRIAGE.issues[0];

async function goDeep(): Promise<string> {
  const onSession = vi.fn();
  render(<TriageFlow store={store} catalog={catalog} provider={new ScriptedProvider(SCRIPT)} triageId={AT_DEPTH.id} onExit={vi.fn()} onSession={onSession} loadVocabulary={async () => V} />);
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  await user.click(screen.getByRole('button', { name: `${GO_DEEP} ${CAP.title}` }));
  await user.click(await screen.findByRole('button', { name: "That's right" }));
  await waitFor(() => expect(onSession).toHaveBeenCalledOnce());
  return onSession.mock.calls[0][0] as string;
}

test("going deep marks the depth session with its triage's id, beside the triage's link", async () => {
  await store.saveTriage(AT_DEPTH);
  const sessionId = await goDeep();
  expect((await store.getSession<SessionState>(sessionId))!.triageId).toBe(AT_DEPTH.id);
  expect((await store.getTriage<Triage>(AT_DEPTH.id))!.issues[0].depth).toMatchObject({ sessionId });
}); // fails if DepthStart does not write the mark on the session it starts

test("the mark is kept even when the triage's link could not be", async () => {
  await store.saveTriage(AT_DEPTH);
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  // The triage can no longer be kept once the session is planned: the link fails, the mark must not.
  vi.spyOn(store, 'saveTriage').mockRejectedValue(new Error('the triage could not be kept'));
  const sessionId = await goDeep();
  expect((await store.getSession<SessionState>(sessionId))!.triageId).toBe(AT_DEPTH.id);
  expect(warn).toHaveBeenCalled();
  vi.restoreAllMocks();
}); // fails if the mark is written only after the link, or only when the link is kept
