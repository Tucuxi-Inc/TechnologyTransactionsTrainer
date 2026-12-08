// The mentor's hidden reading beyond the sweep (draft triage, Task 18, from Task 17's review): it goes on while the sort is open, so the
// silences it finds still arrive; a failure that stops it no longer says the mentor is still reading, and says so with Try again; and
// a triage resumed after the model changed shows the notice before any call. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DocSection } from '@/engine/triage/sections';
import type { Triage } from '@/engine/triage/types';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { MENTOR_STILL_READING, SORT_HEADING, SWEEP_HEADING } from '@/ui/copy-batch-13';
import { NOTICE_HEADING, READ_TRY_AGAIN, READING_STOPPED } from '@/ui/copy-batch-14';
import { freshStore } from '@/ui/session/session-test-kit';
import { showFlow, twoChunkDraft } from './triage-ui-test-kit';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const saved = async (id: string) => (await store.getTriage<Triage>(id))!;
const reads = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'read_issues');
const nothing = { areas: [], answers: [] };

test('the hidden reading goes on while the sort is open', async () => {
  const t: Triage = { ...twoChunkDraft(), step: 'sort', sweepDone: true };
  await store.saveTriage(t);
  const [s1] = (t.source as { sections: DocSection[] }).sections.map((s) => s.id);
  const p = new ScriptedProvider([
    { purpose: 'read_issues', reply: { areas: [], answers: [{ topic: 'money', section: s1, quote: 'Customer will pay each invoice', says: 'Customer will pay each invoice' }] } },
    { purpose: 'read_issues', reply: nothing },
  ]);
  showFlow(store, p, t.id);
  await screen.findByRole('heading', { name: SORT_HEADING });
  await waitFor(async () => expect((await saved(t.id)).hidden.chunksRead).toBe(2));
  expect(reads(p)).toHaveLength(2);
  expect(Object.keys((await saved(t.id)).hidden.answered)).toEqual(['money']);
}); // fails if the reading runs only while the sweep is open

test('a reading stopped by a failure says so with Try again, and Try again goes on from where it stopped', async () => {
  const t = twoChunkDraft();
  await store.saveTriage(t);
  const p = new ScriptedProvider([{ purpose: 'read_issues', reply: { fail: 'network' } }, { purpose: 'read_issues', reply: nothing }, { purpose: 'read_issues', reply: nothing }]);
  showFlow(store, p, t.id);
  await screen.findByRole('heading', { name: SWEEP_HEADING });
  expect(await screen.findByText(READING_STOPPED)).toBeInTheDocument();
  expect(screen.queryByText(MENTOR_STILL_READING)).toBeNull();
  expect(reads(p)).toHaveLength(1);
  expect((await saved(t.id)).hidden.chunksRead).toBe(0);

  await userEvent.setup().click(screen.getByRole('button', { name: READ_TRY_AGAIN }));
  await waitFor(async () => expect((await saved(t.id)).hidden.chunksRead).toBe(2));
  expect(reads(p)).toHaveLength(3);
  await waitFor(() => expect(screen.queryByText(READING_STOPPED)).toBeNull());
  expect(screen.queryByText(MENTOR_STILL_READING)).toBeNull();
}); // fails if a stopped reading still says the mentor is reading, or Try again does not start it again

test('resuming after a model change shows the notice before the next call', async () => {
  const t: Triage = { ...TRIAGE, id: 'tri-model-changed', consent: { provider: 'scripted', model: 'qwen3:14b', at: 1_000 } };
  await store.saveTriage(t);
  const p = new ScriptedProvider([{ purpose: 'press_call', reply: { weighs: 'stakes', question: 'unused?' } }]);
  showFlow(store, p, t.id);
  expect(await screen.findByRole('dialog', { name: NOTICE_HEADING })).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: SORT_HEADING })).toBeNull();
  await new Promise((r) => setTimeout(r, 30));
  expect(p.calls).toEqual([]);
  expect((await saved(t.id)).consent?.model).toBe('qwen3:14b');
}); // fails if the sort opens, or any call is made, before the notice for the new model is accepted
