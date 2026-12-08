// Depth on the few that matter (draft triage, Task 19; spec §6.6): an issue seeds an ordinary own session through the mentor's reading
// and planning, unchanged, with no second notice while the provider and model are the ones the triage was cleared for; back on the
// triage, the row shows where its session stands, and the learner may revise the call, which moves the habit map once. Every provider
// here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Scenario } from '@/content/schema';
import { ownScenario } from '@/engine/own/own-test-kit';
import type { HabitRecord } from '@/engine/progress';
import { startSession, type SessionState } from '@/engine/session';
import { depthSeed } from '@/engine/triage/depth';
import { applyTriage, triageSession } from '@/engine/triage/evidence';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Issue, Triage } from '@/engine/triage/types';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Store } from '@/store/db';
import {
  CALL_LABEL, DEPTH_HEADING, DEPTH_OUTCOME, DRAFT_CALLS, GO_DEEP, REASON_LABEL, REVISE_CALL, TRIAGE_CONTINUE,
} from '@/ui/copy-batch-13';
import { NOTICE_HEADING, REVISE_SAVED, SAVE_CALL, TO_REFLECT } from '@/ui/copy-batch-14';
import { OWN_SEND_HEADING } from '@/ui/own/SendNotice';
import { freshStore } from '@/ui/session/session-test-kit';
import { sessionContent } from '@/ui/session/sessionContent';
import { TriageFlow } from './TriageFlow';
import { catalog, V } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  await store.saveSettings({ level: 'guided' });
});

/** The own-session script's replies, adapted to the cap's seed (as depth.test.ts's seeded session). */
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

const AT_DEPTH: Triage = { ...TRIAGE, id: 'tri-depth', step: 'depth' };
const CAP = TRIAGE.issues[0];
const NOTICE = TRIAGE.issues[1];
const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const issueOf = async (id: string, issueId: string): Promise<Issue> => (await saved(id)).issues.find((i) => i.id === issueId)!;
const rowOf = (title: string) => within(screen.getByRole('article', { name: title }));

function show(t: Triage, p: ScriptedProvider) {
  const onSession = vi.fn();
  render(<TriageFlow store={store} catalog={catalog} provider={p} triageId={t.id} onExit={vi.fn()} onSession={onSession} loadVocabulary={async () => V} />);
  return { onSession, user: userEvent.setup() };
}

test('going deep sends no notice again while the provider and model match, and the session is an ordinary own session', async () => {
  await store.saveTriage(AT_DEPTH);
  const p = new ScriptedProvider(SCRIPT);
  const { onSession, user } = show(AT_DEPTH, p);
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  expect(screen.queryByRole('dialog')).toBeNull();

  await user.click(screen.getByRole('button', { name: `${GO_DEEP} ${CAP.title}` }));
  await user.click(await screen.findByRole('button', { name: "That's right" }));
  await waitFor(() => expect(onSession).toHaveBeenCalledOnce());
  // No notice at any point: the triage's clearance holds for this provider and model.
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.queryByText(OWN_SEND_HEADING)).toBeNull();
  expect(screen.queryByText(NOTICE_HEADING)).toBeNull();
  expect(p.calls.map((c) => c.purpose)).toEqual(['read_own', 'plan_own']);

  const sessionId = onSession.mock.calls[0][0] as string;
  const session = (await store.getSession<SessionState>(sessionId))!;
  const scenario = (await store.getScenario<Scenario>(session.scenarioId))!;
  // An ordinary own session: the seed is its own text, and the session code resolves it as it does any own scenario.
  expect(scenario).toMatchObject({ source: 'own', own: { text: depthSeed(AT_DEPTH, CAP.id) } });
  expect((await sessionContent(catalog, store, scenario.id)).kind).toBe('ready');
  // The link lives on the triage's row only.
  expect((await issueOf(AT_DEPTH.id, CAP.id)).depth).toEqual({ scenarioId: scenario.id, sessionId });
  expect((await issueOf(AT_DEPTH.id, NOTICE.id)).depth).toBeNull();
}); // fails if going deep shows a second notice, or seeds anything but an own scenario whose text is the issue's seed

test('with another model than the one cleared, the notice comes first and nothing goes deep', async () => {
  await store.saveTriage(AT_DEPTH);
  const p = new ScriptedProvider(SCRIPT);
  Object.assign(p, { model: 'another-model' });
  show(AT_DEPTH, p);
  expect(await screen.findByRole('heading', { name: NOTICE_HEADING })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: `${GO_DEEP} ${CAP.title}` })).toBeNull();
  expect(p.calls).toEqual([]);
});

const own = (id: string): Scenario => ({ ...ownScenario(), id, title: `Depth ${id}` });

test("a finished depth session's outcome shows on its row, and revising the call re-applies evidence once", async () => {
  const deep: Triage = { ...AT_DEPTH, issues: [{ ...CAP, depth: { scenarioId: 'own-d1', sessionId: 'sess-d1' } }, NOTICE] };
  await store.saveScenario(own('own-d1'));
  const started = startSession(own('own-d1'), 'guided', 5, 'sess-d1');
  await store.saveSession({ ...started, stage: 'done', updatedAt: 6 });
  await store.saveHabits(applyTriage([], deep));
  await store.saveTriage(deep);
  const p = new ScriptedProvider([]);
  const { user } = show(deep, p);
  await screen.findByRole('heading', { name: DEPTH_HEADING });

  const cap = rowOf(CAP.title);
  expect(await cap.findByText(DEPTH_OUTCOME.done)).toBeInTheDocument();
  // Taken: not offered again; the next in the learner's order is.
  expect(cap.queryByRole('button', { name: `${GO_DEEP} ${CAP.title}` })).toBeNull();
  expect(rowOf(NOTICE.title).getByRole('button', { name: `${GO_DEEP} ${NOTICE.title}` })).toBeInTheDocument();

  await user.click(cap.getByRole('button', { name: REVISE_CALL }));
  await user.click(within(cap.getByRole('group', { name: CALL_LABEL })).getByRole('radio', { name: DRAFT_CALLS.fight }));
  const reason = cap.getByRole('textbox', { name: REASON_LABEL });
  await user.clear(reason);
  await user.type(reason, 'The session showed the breach cost would swamp twelve months of fees.');
  await user.click(cap.getByRole('button', { name: SAVE_CALL }));
  expect(await screen.findByText(REVISE_SAVED)).toBeInTheDocument();

  const revised = await issueOf(deep.id, CAP.id);
  expect(revised).toMatchObject({ call: 'fight', reason: 'The session showed the breach cost would swamp twelve months of fees.', revisedAfterDepth: true });
  const why = (await store.getHabits<HabitRecord>()).find((h) => h.habit === 'why-now')!;
  // Once: the revised call replaces its own entry, it does not add a second.
  const mine = why.evidence.filter((e) => e.sessionId === triageSession(deep.id, CAP.id));
  expect(mine).toHaveLength(1);
  expect(mine[0].quote).toBe('The session showed the breach cost would swamp twelve months of fees.');
  expect(p.calls).toEqual([]);
}); // fails if the row does not show the session's state, or a revised call adds evidence rather than replacing its own

test('an unfinished depth session is continued from its row; a deleted one says so; on to reflect', async () => {
  const deep: Triage = {
    ...AT_DEPTH,
    issues: [{ ...CAP, depth: { scenarioId: 'own-d1', sessionId: 'sess-d1' } }, { ...NOTICE, depth: { scenarioId: 'own-gone', sessionId: 'sess-gone' } }],
  };
  await store.saveScenario(own('own-d1'));
  await store.saveSession(startSession(own('own-d1'), 'guided', 5, 'sess-d1'));
  await store.saveTriage(deep);
  const { onSession, user } = show(deep, new ScriptedProvider([]));
  await screen.findByRole('heading', { name: DEPTH_HEADING });
  const cap = rowOf(CAP.title);
  expect(await cap.findByText(DEPTH_OUTCOME.unfinished)).toBeInTheDocument();
  expect(cap.queryByRole('button', { name: REVISE_CALL })).toBeNull();
  expect(await rowOf(NOTICE.title).findByText(DEPTH_OUTCOME.gone)).toBeInTheDocument();
  await user.click(cap.getByRole('button', { name: `${TRIAGE_CONTINUE} ${CAP.title}` }));
  expect(onSession).toHaveBeenCalledWith('sess-d1');

  await user.click(screen.getByRole('button', { name: TO_REFLECT }));
  await waitFor(async () => expect((await saved(deep.id)).step).toBe('reflect'));
});
