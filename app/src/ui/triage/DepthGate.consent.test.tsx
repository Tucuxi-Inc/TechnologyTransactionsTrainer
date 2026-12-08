// The depth gate's notice (draft triage, Task 21 residual). Before a resumed depth session it shows the triage's notice, which is not
// the moment to count the calls working through the whole document takes (the session is one issue's, not the document's), so that
// estimate is not shown there. And Send records the consent on the triage as it stands when Send is pressed, read afresh, so a change
// kept since the gate opened (another tab's, or the app's own) is not overwritten by the copy the gate read at mount. Every provider
// here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { callsEstimate } from '@/engine/triage/estimate';
import { QUESTION_TRIAGE, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { CALLS_ESTIMATE, NOTICE_HEADING } from '@/ui/copy-batch-14';
import { OWN_SEND_CONFIRM, OWN_SEND_HEADING, PROVIDER_NAME } from '@/ui/own/SendNotice';
import { freshStore } from '@/ui/session/session-test-kit';
import { DepthGate } from './DepthGate';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

/** `base` with its first issue gone into depth on session `sess-depth`, its consent naming the scripted provider's first model. */
const inDepth = (base: Triage): Triage => ({
  ...base,
  step: 'depth',
  issues: base.issues.map((i, n) => (n === 0 ? { ...i, depth: { scenarioId: 'own-depth', sessionId: 'sess-depth' } } : i)),
});
const other = () => new ScriptedProvider([], { model: 'model-b' });
const gate = (p: ScriptedProvider, onPass = vi.fn()) => {
  render(<DepthGate store={store} provider={p} sessionId="sess-depth" onPass={onPass} onBack={vi.fn()} />);
  return onPass;
};

test("the depth gate's notice does not show the whole document's call estimate", async () => {
  const t = inDepth(TRIAGE);
  await store.saveTriage(t);
  const p = other();
  gate(p);
  const dialog = await screen.findByRole('dialog', { name: NOTICE_HEADING });
  const { low, high } = callsEstimate(t);
  expect(within(dialog).queryByText(CALLS_ESTIMATE(low, high, PROVIDER_NAME.scripted))).toBeNull();
  // Nor any count of calls in other numbers.
  expect(dialog.textContent).not.toMatch(/takes about .* calls to/);
  expect(p.calls).toEqual([]);
}); // fails if DepthGate's TriageNotice shows CALLS_ESTIMATE (callsEstimate of the document)

test.each([
  ['a document', TRIAGE, NOTICE_HEADING],
  ['a question', QUESTION_TRIAGE, OWN_SEND_HEADING],
] as const)('for %s, Send keeps a change made to the triage after the gate opened, with the new consent', async (_what, base, heading) => {
  const t = inDepth(base);
  await store.saveTriage(t);
  const onPass = gate(other());
  const dialog = await screen.findByRole('dialog', { name: heading });

  // A change kept while the notice is open: a reason edited and the title changed.
  const changed: Triage = {
    ...t,
    title: 'Renamed while the notice was open',
    issues: t.issues.map((i, n) => (n === 0 ? { ...i, reason: 'A reason written in another tab.' } : i)),
    updatedAt: 9_000,
  };
  await store.saveTriage(changed);

  await userEvent.setup().click(within(dialog).getByRole('button', { name: OWN_SEND_CONFIRM }));
  await waitFor(() => expect(onPass).toHaveBeenCalledWith(t.id));
  const kept = (await store.getTriage<Triage>(t.id))!;
  expect(kept.consent).toMatchObject({ provider: 'scripted', model: 'model-b' });
  expect(kept.title).toBe('Renamed while the notice was open');
  expect(kept.issues[0].reason).toBe('A reason written in another tab.');
}); // fails if Send saves the consent on the triage as read at mount (withConsent(t, ...)), losing the later change
