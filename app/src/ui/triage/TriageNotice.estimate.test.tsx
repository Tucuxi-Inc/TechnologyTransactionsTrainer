// The upload notice's count of calls (draft triage, Task 21, finding A4): worked out on the device from the document's own parts, before
// anything is sent. Every provider here is scripted.
import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import { GUIDED_COACH_MAX } from '@/engine/triage/coach';
import { callsEstimate, PRESS_ALLOWANCE } from '@/engine/triage/estimate';
import { issueChunks } from '@/engine/triage/issues';
import { QUESTION_TRIAGE, TRIAGE } from '@/engine/triage/triage-test-kit';
import { ScriptedProvider } from '@/provider/scripted';
import { CALLS_ESTIMATE, NOTICE_HEADING } from '@/ui/copy-batch-14';
import { twoChunkDraft } from './triage-ui-test-kit';
import { TriageNotice } from './TriageNotice';

test('the count is the structure call and one call per part, then room for the coach and the press', () => {
  const two = twoChunkDraft();
  expect(issueChunks(two)).toHaveLength(2);
  expect(callsEstimate(two)).toEqual({ low: 3, high: 3 + GUIDED_COACH_MAX + PRESS_ALLOWANCE });
  expect(callsEstimate(two)).toEqual({ low: 3, high: 18 });
  expect(callsEstimate(TRIAGE).low).toBe(1 + issueChunks(TRIAGE).length);
  // A question is one part.
  expect(callsEstimate(QUESTION_TRIAGE)).toEqual({ low: 2, high: 17 });
}); // fails if a part is left out of the count, or the allowance changes without this test

test('the notice shows the count for this document, naming the provider, with no call made', () => {
  const p = new ScriptedProvider([]);
  const two = { ...twoChunkDraft(), consent: null };
  render(<TriageNotice store={{ saveTriage: vi.fn() }} triage={two} provider={p} onCleared={vi.fn()} onBack={vi.fn()} />);
  const dialog = screen.getByRole('dialog', { name: NOTICE_HEADING });
  expect(within(dialog).getByText(CALLS_ESTIMATE(3, 18, 'the scripted test provider'))).toBeInTheDocument();
  expect(p.calls).toEqual([]);
});
