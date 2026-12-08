// Reflect on a triage (draft triage, Task 19; spec §6.7): the read-back built on the device from the record alone (the calls made,
// where the mentor pressed and whether the call stood, and what moved on the habit map), then Finish. No model call.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { HabitRecord } from '@/engine/progress';
import { applyTriage } from '@/engine/triage/evidence';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import { NOT_MET_YET } from '@/ui/copy-batch-5';
import {
  DRAFT_CALLS, ISSUES_LIST_HEADING, READBACK_CALLS, READBACK_CHANGED, READBACK_KEPT, READBACK_MOVED, READBACK_PRESSED, REFLECT_HEADING, TRIAGE_DELETE,
} from '@/ui/copy-batch-13';
import { FINISH_TRIAGE, READBACK_CALL_COUNT, READBACK_MOVE, READBACK_NO_PRESS, READBACK_NOTHING_MOVED, TRIAGE_FINISHED } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { STATE_NAME } from '@/ui/state-names';
import { showFlow } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const KEPT_Q = 'What in this deal makes a trade on the cap worth more than the fight?';
const CHANGED_Q = 'Who carries the loss once the notice runs out?';

/** The kit's draft at reflect: the cap traded (pressed, kept), ending on notice let go (pressed on a fight, then changed). */
const REFLECTING: Triage = {
  ...TRIAGE,
  step: 'reflect',
  issues: [
    { ...TRIAGE.issues[0], press: { question: KEPT_Q, weighs: 'stakes', reply: 'The data is what we cannot lose.', at: 4_000, callAtPress: 'trade' } },
    {
      ...TRIAGE.issues[1],
      call: 'let_go',
      reason: 'Ninety days is time enough to move the reports.',
      habits: ['who-else-is-affected'],
      help: ['show'],
      press: { question: CHANGED_Q, weighs: 'stakes', reply: 'The store teams, and they can wait.', at: 4_100, callAtPress: 'fight' },
    },
  ],
};

const section = (name: string) => within(screen.getByRole('region', { name }));

test('reflect reads back the calls, the presses and what moved, with no model call', async () => {
  // As "Done sorting" left it: the triage's calls folded into the map.
  await store.saveHabits(applyTriage([], REFLECTING));
  await store.saveTriage(REFLECTING);
  const p = new ScriptedProvider([]);
  showFlow(store, p, REFLECTING.id);
  await screen.findByRole('heading', { name: REFLECT_HEADING });

  const calls = section(READBACK_CALLS);
  expect(calls.getByText(READBACK_CALL_COUNT(DRAFT_CALLS.trade, 1))).toBeInTheDocument();
  expect(calls.getByText(READBACK_CALL_COUNT(DRAFT_CALLS.let_go, 1))).toBeInTheDocument();

  const pressed = section(READBACK_PRESSED);
  const kept = pressed.getByText(KEPT_Q).closest('li')!;
  expect(within(kept).getByText(READBACK_KEPT)).toBeInTheDocument();
  expect(within(kept).getByText(/The data is what we cannot lose\./)).toBeInTheDocument();
  const changed = pressed.getByText(CHANGED_Q).closest('li')!;
  expect(within(changed).getByText(READBACK_CHANGED)).toBeInTheDocument();

  // What moved: each habit from where it stood before the triage to where it stands now, by its name.
  const names = testContent();
  const moved = section(READBACK_MOVED);
  expect(await moved.findByText(READBACK_MOVE(names.habit('why-now').name, NOT_MET_YET, STATE_NAME.practised))).toBeInTheDocument();
  expect(moved.getByText(READBACK_MOVE(names.habit('who-else-is-affected').name, NOT_MET_YET, STATE_NAME.met))).toBeInTheDocument();

  // The list stays beside it, and the triage can be deleted from here.
  expect(screen.getByRole('region', { name: ISSUES_LIST_HEADING })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: TRIAGE_DELETE })).toBeInTheDocument();

  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: FINISH_TRIAGE }));
  expect(await screen.findByText(TRIAGE_FINISHED)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: FINISH_TRIAGE })).toBeNull();
  await waitFor(async () => expect((await store.getTriage<Triage>(REFLECTING.id))!.step).toBe('done'));
  // Finishing moves nothing again.
  const records = await store.getHabits<HabitRecord>();
  expect(records.find((r) => r.habit === 'why-now')!.evidence).toHaveLength(1);
  expect(p.calls).toEqual([]);
}); // fails if reflect calls a model, leaves out a press's kept or changed call, or names a move by anything but its states

test('with no press and nothing on the map, reflect says so', async () => {
  const quiet: Triage = { ...TRIAGE, step: 'reflect', issues: [{ ...TRIAGE.issues[0], press: null, habits: [] }, TRIAGE.issues[1]] };
  await store.saveTriage(quiet);
  const p = new ScriptedProvider([]);
  showFlow(store, p, quiet.id);
  await screen.findByRole('heading', { name: REFLECT_HEADING });
  expect(section(READBACK_PRESSED).getByText(READBACK_NO_PRESS)).toBeInTheDocument();
  expect(await section(READBACK_MOVED).findByText(READBACK_NOTHING_MOVED)).toBeInTheDocument();
  expect(p.calls).toEqual([]);
});
