// A triage's delete from the triage itself (draft triage, Task 19; spec §7): said first, with the number of depth sessions that go
// with it and the lead's legal sentence, then one step that removes the triage, the scenarios its issues went into depth on and their
// sessions. A declined offer of less help tied to one of those sessions stays declined, from here and from Home.
import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { Scenario } from '@/content/schema';
import { ownScenario } from '@/engine/own/own-test-kit';
import { startSession, type Outcome, type SessionState } from '@/engine/session';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { UPLOAD_LEGAL } from '@/legal/upload';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import { DELETE_TRIAGE_LINE, TRIAGE_DELETE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { DELETE_TRIAGE_CONFIRM, KEEP_TRIAGE } from '@/ui/copy-batch-14';
import { Home, OFFER_LESS_LINE } from '@/ui/Home';
import { freshStore } from '@/ui/session/session-test-kit';
import { DeleteTriage, deleteTriageLine } from './DeleteTriage';

const content = testContent();
const seed = content.seeds('guided')[0];
let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const ownOf = (id: string, title: string): Scenario => ({ ...ownScenario(), id, title });
const finishedWith = (id: string, outcome: Outcome, at: number, on: Scenario = seed): SessionState => {
  const s = startSession(on, 'supported', at, id);
  return { ...s, stage: 'done', updatedAt: at, points: s.points.map((p) => ({ ...p, done: true, outcome, help: outcome === 'with_help' ? ['nudge'] : [] })) };
};

/** The kit's draft with both issues taken into depth, each on its own scenario and session. */
const DEEP: Triage = {
  ...TRIAGE,
  step: 'reflect',
  issues: [
    { ...TRIAGE.issues[0], depth: { scenarioId: 'own-d1', sessionId: 'sess-d1' } },
    { ...TRIAGE.issues[1], depth: { scenarioId: 'own-d2', sessionId: 'sess-d2' } },
  ],
};

async function keepDeep() {
  await store.saveScenario(ownOf('own-d1', 'Depth on the cap'));
  await store.saveScenario(ownOf('own-d2', 'Depth on ending'));
  await store.saveSession(finishedWith('sess-d1', 'unaided', 5, ownOf('own-d1', 'Depth on the cap')));
  await store.saveSession({ ...startSession(ownOf('own-d2', 'Depth on ending'), 'guided', 6, 'sess-d2') });
  await store.saveTriage(DEEP);
}

test('delete says what it removes, then removes the triage and its depth sessions', async () => {
  await keepDeep();
  await store.saveScenario(ownOf('own-other', 'Not from the triage'));
  const onDeleted = vi.fn();
  render(<DeleteTriage triageId={DEEP.id} store={store} onDeleted={onDeleted} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: TRIAGE_DELETE }));
  // Said first, before anything goes: what goes, with the two depth sessions, then the lead's sentence.
  const line = await screen.findByText(`${DELETE_TRIAGE_LINE(2)} ${UPLOAD_LEGAL.deleteLine}`);
  expect(line.textContent!.indexOf(DELETE_TRIAGE_LINE(2))).toBe(0);
  // The number of depth sessions is said, before the lead's sentence.
  expect(DELETE_TRIAGE_LINE(2)).toMatch(/\b2\b/);
  expect(screen.getByRole('button', { name: KEEP_TRIAGE })).toHaveFocus();
  expect(await store.getTriage(DEEP.id)).toBeDefined();
  expect(await store.getSession('sess-d1')).toBeDefined();

  // Keep it changes nothing; asked again, Yes removes it all in one step.
  await user.click(screen.getByRole('button', { name: KEEP_TRIAGE }));
  expect(screen.getByRole('button', { name: TRIAGE_DELETE })).toHaveFocus();
  expect(await store.getTriage(DEEP.id)).toBeDefined();
  await user.click(screen.getByRole('button', { name: TRIAGE_DELETE }));
  await user.click(await screen.findByRole('button', { name: DELETE_TRIAGE_CONFIRM }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
  expect(await store.getTriage(DEEP.id)).toBeUndefined();
  for (const id of ['own-d1', 'own-d2']) expect(await store.getScenario(id)).toBeUndefined();
  for (const id of ['sess-d1', 'sess-d2']) expect(await store.getSession(id)).toBeUndefined();
  expect(await store.getScenario('own-other')).toBeDefined();
}); // fails if the line leaves out the depth-session count or the legal sentence, or the delete leaves the depth sessions behind

test('a triage with no depth sessions says none go with it', async () => {
  const reflecting: Triage = { ...TRIAGE, step: 'reflect' };
  await store.saveTriage(reflecting);
  render(<DeleteTriage triageId={TRIAGE.id} store={store} onDeleted={vi.fn()} />);
  await userEvent.setup().click(screen.getByRole('button', { name: TRIAGE_DELETE }));
  expect(await screen.findByText(`${DELETE_TRIAGE_LINE(0)} ${UPLOAD_LEGAL.deleteLine}`)).toBeInTheDocument();
});

const deleteOnHome = async () => {
  // Home's delete words are the triage's own, as the app gives them (the design session's call on A6, Task 21 follow-on).
  render(
    <Home
      store={store}
      catalog={catalogOf(content)}
      onStart={vi.fn()}
      onResume={vi.fn()}
      onTriage={vi.fn()}
      onOpenTriage={vi.fn()}
      triageDeleteLine={async (n) => deleteTriageLine(n)}
    />,
  );
  const user = userEvent.setup();
  const list = await screen.findByRole('list', { name: YOUR_TRIAGES });
  await user.click(within(list).getByRole('button', { name: `${TRIAGE_DELETE} ${DEEP.title}` }));
  await user.click(within(list).getByRole('button', { name: DELETE_TRIAGE_CONFIRM }));
  await waitFor(() => expect(screen.queryByRole('list', { name: YOUR_TRIAGES })).toBeNull());
  cleanup();
};
const deleteOnTriage = async () => {
  const onDeleted = vi.fn();
  render(<DeleteTriage triageId={DEEP.id} store={store} onDeleted={onDeleted} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: TRIAGE_DELETE }));
  await user.click(await screen.findByRole('button', { name: DELETE_TRIAGE_CONFIRM }));
  await waitFor(() => expect(onDeleted).toHaveBeenCalledOnce());
  cleanup();
};

test.each([
  ['on Home', deleteOnHome],
  ['on the triage', deleteOnTriage],
])('a declined offer tied to a deleted triage\'s depth session is not offered again (%s)', async (_where, del) => {
  await keepDeep();
  await store.saveSession(finishedWith('a', 'unaided', 1));
  await store.saveSession(finishedWith('b', 'unaided', 2));
  // The offer was declined at the depth session, the newest finished.
  await store.saveSettings({ lessDeclined: 'sess-d1' });
  await del();
  expect(await store.getSession('sess-d1')).toBeUndefined();
  // The decline moved to the newest session that remains and had finished by then: the two left needed little help, no offer.
  expect((await store.getSettings()).lessDeclined).toBe('b');
  render(<Home store={store} catalog={catalogOf(content)} onStart={vi.fn()} onResume={vi.fn()} />);
  await screen.findByRole('button', { name: 'Give me a scenario' });
  expect(screen.queryByText(OFFER_LESS_LINE)).toBeNull();
}); // fails if a triage's delete takes the declined-at session without moving the decline
