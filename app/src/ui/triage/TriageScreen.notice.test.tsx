// A typed question's notice on the triage screen (draft triage, Task 17, review finding M3 on Task 16): when the consent cannot be
// written, nothing is sent and the notice is shown afresh, so Send can be pressed again. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QUESTION_TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { OWN_SEND_HEADING } from '@/legal/provider-notice';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { freshStore } from '@/ui/session/session-test-kit';
import { render } from '@testing-library/react';
import { catalog, V } from './triage-ui-test-kit';
import { TriageScreen } from './TriageScreen';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

test("a failing save of the question's consent leaves a usable notice and makes no call", async () => {
  const t: Triage = { ...QUESTION_TRIAGE, step: 'read', reading: null, context: null, issues: [], order: [], consent: null };
  await store.saveTriage(t);
  let fail = true;
  const flaky: Pick<Store, 'getTriage' | 'saveTriage'> = {
    getTriage: (id) => store.getTriage(id),
    saveTriage: async (x) => {
      if (fail) throw new Error('The disk is full.');
      return store.saveTriage(x);
    },
  };
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const p = new ScriptedProvider([{ purpose: 'read_own', reply: { fail: 'network' } }]);
  render(<TriageScreen store={flaky} catalog={catalog} provider={p} triageId={t.id} onExit={vi.fn()} loadVocabulary={async () => V} />);
  const user = userEvent.setup();
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  await user.click(within(dialog).getByRole('button', { name: 'Send' }));
  await waitFor(() => expect(warn).toHaveBeenCalled());

  // Nothing sent, nothing written, and the notice is there to be answered again.
  expect(p.calls).toEqual([]);
  expect((await store.getTriage<Triage>(t.id))!.consent).toBeNull();
  // A fresh notice, not the answered one: its Send works again.
  await waitFor(() => expect(screen.getByRole('dialog', { name: OWN_SEND_HEADING })).not.toBe(dialog));
  const again = screen.getByRole('dialog', { name: OWN_SEND_HEADING });
  fail = false;
  await user.click(within(again).getByRole('button', { name: 'Send' }));
  await waitFor(async () => expect((await store.getTriage<Triage>(t.id))!.consent).toMatchObject({ provider: 'scripted', model: 'scripted' }));
  // Kept this time: the notice goes and the screen goes on to the read.
  await waitFor(() => expect(screen.queryByRole('dialog', { name: OWN_SEND_HEADING })).toBeNull());
  warn.mockRestore();
}); // fails if a failed save leaves the notice answered (its Send then does nothing), or the clearance is made without the consent kept
