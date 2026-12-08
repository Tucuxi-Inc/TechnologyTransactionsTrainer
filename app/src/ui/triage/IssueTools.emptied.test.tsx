// A habit whose only evidence was a removed issue's goes back to not met (Task 21's second wave): the record is updated, not deleted
// (the store keeps it, with no evidence and marked emptied), and the map and every other reader of the habits read it as no record.
// Every provider here is scripted.
import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Catalog } from '@/content/catalog';
import { layoutMap } from '@/content/map-layout';
import { applyTriage, pruneTriage } from '@/engine/triage/evidence';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import type { HabitRecord } from '@/engine/progress';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { NOT_MET_YET } from '@/ui/copy-batch-5';
import { REMOVE_ISSUE, REMOVE_ISSUE_CONFIRM } from '@/ui/copy-batch-14';
import { MapScreen } from '@/ui/map/MapScreen';
import { freshStore } from '@/ui/session/session-test-kit';
import { STATE_NAME } from '@/ui/state-names';
import { showFlow } from './triage-ui-test-kit';

const loadLayout = vi.hoisted(() => vi.fn());
vi.mock('@/ui/map/load-layout', () => ({ loadLayout }));

const LAYOUT = layoutMap([
  {
    id: 'why-now', kind: 'habit', name: 'Why now', layer: 'expert', tier: 1, depth: 'teaching',
    links: { comes_after: [], works_with: [], general_moves: [] }, provenance: { origin: 'expert_work', reviewed: true },
  },
]);
const catalog = {
  name: (id: string) => (id === 'why-now' ? 'Why now' : null),
  provenance: () => ({ origin: 'expert_work', reviewed: true }),
  summary: () => ({ one_line: 'One line', when_to_use: 'When' }),
  topics: () => [],
  scenario: (id: string) => {
    throw new Error(`No scenario with id ${id}`);
  },
  check: () => [],
  load: vi.fn(async () => {
    throw new Error('not loaded here');
  }),
} as unknown as Catalog;

/** The habit as the map reads it from the store: its name and its state, or Not met yet. */
async function onMap(store: Store): Promise<void> {
  render(<MapScreen store={store} catalog={catalog} onOpen={() => {}} onBack={() => {}} />);
  await screen.findByRole('group', { name: /^Habit map:/ });
}

let store: Store;
beforeEach(async () => {
  store = await freshStore();
  loadLayout.mockResolvedValue(LAYOUT);
});
afterEach(() => {
  cleanup();
  loadLayout.mockReset();
});

test("removing the only issue behind a habit leaves the habit not met on the map, its record kept with no evidence", async () => {
  // Only "The cap on liability" (i1) gives evidence for why-now; i2 has no call.
  await store.saveTriage(TRIAGE);
  await store.saveHabits(applyTriage([], TRIAGE));
  await onMap(store);
  expect(screen.getByRole('button', { name: `Why now, ${STATE_NAME.practised}` })).toBeInTheDocument();
  cleanup();

  const p = new ScriptedProvider([]);
  showFlow(store, p, TRIAGE.id);
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: `${REMOVE_ISSUE} The cap on liability` }));
  await user.click(screen.getByRole('button', { name: REMOVE_ISSUE_CONFIRM }));
  await waitFor(async () => expect((await store.getTriage<Triage>(TRIAGE.id))!.issues.map((i) => i.id)).toEqual(['i2']));
  // The record is updated, not deleted: kept, with no evidence.
  await waitFor(async () => expect((await store.exportAll()).habits).toEqual([expect.objectContaining({ habit: 'why-now', evidence: [] })]));
  cleanup();

  await onMap(store);
  expect(screen.getByRole('button', { name: `Why now, ${NOT_MET_YET}` })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: `Why now, ${STATE_NAME.met}` })).toBeNull();
  expect(await store.getHabits()).toEqual([]);
  expect(p.calls).toEqual([]);
}); // fails if pruneTriage leaves the emptied record readable as met, or the store reads it as a record

test('an emptied record that gains evidence again reads by that evidence; a taught-back record with none stays', async () => {
  const removed: Triage = { ...TRIAGE, issues: TRIAGE.issues.filter((i) => i.id !== 'i1'), order: ['i2'] };
  const emptied = pruneTriage(applyTriage([], TRIAGE), removed);
  expect(emptied).toEqual([expect.objectContaining({ habit: 'why-now', evidence: [], state: 'met', emptied: true })]);
  await store.saveHabits(emptied);
  expect(await store.getHabits()).toEqual([]);
  // The call made again: the habit reads by its evidence (applyTriage on what the store gives, as the sort does).
  await store.saveHabits(applyTriage(await store.getHabits<HabitRecord>(), TRIAGE));
  expect(await store.getHabits()).toEqual([expect.objectContaining({ habit: 'why-now', state: 'practised' })]);
  // The same on the emptied record itself (applyTriage keeps its other fields, the mark among them): evidence makes it read again.
  const again = applyTriage(emptied, TRIAGE);
  expect(again).toEqual([expect.objectContaining({ habit: 'why-now', emptied: true, state: 'practised' })]);
  await store.saveHabits(again);
  expect(await store.getHabits()).toEqual([expect.objectContaining({ habit: 'why-now', state: 'practised' })]);
  // A taught-back record is never emptied away: its state stays, as before.
  const taught: HabitRecord[] = [{ ...applyTriage([], TRIAGE)[0], state: 'taught_back' }];
  expect(pruneTriage(taught, removed)).toEqual([{ habit: 'why-now', state: 'taught_back', evidence: [] }]);
}); // fails if the mark hides a record that holds evidence, or marks a taught-back record
