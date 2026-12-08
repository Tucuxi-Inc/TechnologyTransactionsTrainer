// A typed question's notice counts the calls working through the question takes (Task 21's second wave, as A4 did for the document's
// notice): worked out on the device from the question itself, before anything is sent. The depth gate's notice does not count them (the
// session is one issue's). Every provider here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import { GUIDED_COACH_MAX } from '@/engine/triage/coach';
import { callsEstimate, PRESS_ALLOWANCE } from '@/engine/triage/estimate';
import { issueChunks } from '@/engine/triage/issues';
import { QUESTION_TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { OWN_SEND_HEADING } from '@/legal/provider-notice';
import { ScriptedProvider } from '@/provider/scripted';
import type { Store } from '@/store/db';
import { QUESTION_CALLS_ESTIMATE } from '@/ui/copy-batch-14';
import { PROVIDER_NAME } from '@/ui/own/SendNotice';
import { freshStore } from '@/ui/session/session-test-kit';
import { DepthGate } from './DepthGate';
import { catalog, V } from './triage-ui-test-kit';
import { TriageScreen } from './TriageScreen';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});

const NEW_QUESTION: Triage = { ...QUESTION_TRIAGE, step: 'read', reading: null, context: null, issues: [], order: [], consent: null };

test("a question's count is the question's reading and the mentor's one reading of it, then room for the coach and the press", () => {
  // A question is one part, however long: its reading (one call) and the mentor's reading of its one part (one call).
  expect(issueChunks(NEW_QUESTION)).toHaveLength(1);
  expect(callsEstimate(NEW_QUESTION)).toEqual({ low: 2, high: 2 + GUIDED_COACH_MAX + PRESS_ALLOWANCE });
  expect(callsEstimate({ source: { question: 'x '.repeat(4000) } })).toEqual(callsEstimate(NEW_QUESTION));
}); // fails if a question is counted as more than one part, or the allowance changes without this test

test("the question's notice shows the count for this question, naming the provider, inside the notice, with no call made", async () => {
  await store.saveTriage(NEW_QUESTION);
  const p = new ScriptedProvider([]);
  render(<TriageScreen store={store} catalog={catalog} provider={p} triageId={NEW_QUESTION.id} onExit={vi.fn()} loadVocabulary={async () => V} />);
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  const { low, high } = callsEstimate(NEW_QUESTION);
  const line = within(dialog).getByText(QUESTION_CALLS_ESTIMATE(low, high, PROVIDER_NAME.scripted));
  // Read with the notice's body (its description), so a screen reader hears it when the notice opens.
  expect(document.getElementById(dialog.getAttribute('aria-describedby')!)).toContainElement(line);
  expect(p.calls).toEqual([]);
}); // fails if TriageScreen's SendNotice is not given the question's estimate, or SendNotice does not show it in its body

test("the depth gate's notice for a question does not show the question's count", async () => {
  const t: Triage = { ...QUESTION_TRIAGE, step: 'depth', issues: QUESTION_TRIAGE.issues.map((i) => ({ ...i, depth: { scenarioId: 'own-depth', sessionId: 'sess-q' } })) };
  await store.saveTriage(t);
  const p = new ScriptedProvider([], { model: 'model-b' });
  render(<DepthGate store={store} provider={p} sessionId="sess-q" onPass={vi.fn()} onBack={vi.fn()} />);
  const dialog = await screen.findByRole('dialog', { name: OWN_SEND_HEADING });
  expect(dialog.textContent).not.toMatch(/takes about .* calls to/);
  expect(p.calls).toEqual([]);
}); // fails if DepthGate's SendNotice is given the estimate
