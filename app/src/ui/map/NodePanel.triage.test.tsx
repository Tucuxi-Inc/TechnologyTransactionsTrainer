// The habit map's evidence panel and a triage's calls (draft triage, Task 19; spec §6.7): a row from a triage is named as from a triage,
// by the triage's title, and opening it goes to the triage (its issues list), never to a session. Stub cards made in the test.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Catalog } from '@/content/catalog';
import { layoutMap } from '@/content/map-layout';
import type { Card } from '@/content/schema';
import type { Evidence, HabitRecord } from '@/engine/progress';
import { TRIAGE_SCENARIO, triageSession } from '@/engine/triage/evidence';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Store } from '@/store/db';
import { EVIDENCE_TRIAGE } from '@/ui/copy-batch-13';
import { EVIDENCE_SCENARIO_GONE, PANEL_EVIDENCE } from '@/ui/copy-batch-5';
import { NodePanel } from './NodePanel';

const HABIT = {
  id: 'stub-h1', kind: 'habit', name: 'Stub habit', layer: 'expert', tier: 1, depth: 'teaching',
  one_line: 'The one line', tags: [], when_to_use: ['A use'], when_not: ['Not for this'], key_ideas: ['An idea'], misconceptions: ['A wrong turn'],
  criteria: [{ id: 'stub-h1-c1', statement: 'Look for it', nudge: 'n', smaller_steps: ['s'], reasoning: 'r' }],
  question_stems: { who: ['Who?'] }, pitfalls: [{ sign: 'A sign', remedy: 'a remedy' }],
  levels: { novice: 'Novice', competent: 'Competent', expert: 'Expert' }, examples: ['An example'],
  links: { comes_after: [], works_with: [], general_moves: [] },
  provenance: { origin: 'expert_work', reviewed: true, source_skill: 'stub-source-skill-never-shown' },
} as unknown as Card;
const LAYOUT = layoutMap([HABIT]);
const catalog = {
  name: (id: string) => (id === HABIT.id ? HABIT.name : null),
  provenance: () => null,
  summary: () => ({ one_line: 'The one line', when_to_use: 'A use' }),
  topics: () => [],
  scenario: (id: string) => {
    throw new Error(`No scenario with id ${id}`);
  },
  check: () => [],
  load: async () => ({ card: () => HABIT }),
} as unknown as Catalog;
const store = {
  getScenario: vi.fn(async () => undefined),
  getTriage: vi.fn(async (id: string) => (id === TRIAGE.id ? TRIAGE : undefined)),
} as unknown as Store;

const fromTriage = (triageId: string, at: number): Evidence => ({
  sessionId: triageSession(triageId, 'i1'), scenarioId: TRIAGE_SCENARIO(triageId), at, outcome: 'with_help', help: ['nudge'], quote: 'Twelve months is low.', source: 'triage',
});

function panel(records: HabitRecord[], over: { onOpenTriage?: (id: string) => void } = { onOpenTriage: vi.fn() }) {
  const handlers = { onClose: vi.fn(), onGoTo: vi.fn(), onOpenSession: vi.fn(), ...over };
  render(<NodePanel id={HABIT.id} kind="habit" layout={LAYOUT} catalog={catalog} store={store} records={records} {...handlers} />);
  return { ...handlers, user: userEvent.setup({ delay: null }) };
}
afterEach(cleanup);

test('the map panel names triage evidence as from a triage and opens the triage', async () => {
  const { onOpenTriage, onOpenSession, user } = panel([{ habit: HABIT.id, state: 'practised', evidence: [fromTriage(TRIAGE.id, 5)] }]);
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  const row = await within(list).findByRole('button', { name: new RegExp(EVIDENCE_TRIAGE(TRIAGE.title)) });
  expect(row).toHaveTextContent('Twelve months is low.');
  await user.click(row);
  expect(onOpenTriage).toHaveBeenCalledWith(TRIAGE.id);
  expect(onOpenSession).not.toHaveBeenCalled();
}); // fails if a triage's row is named as a scenario, or opens a session rather than its triage

test('a row from a triage that is gone says so and opens nothing; with no way to open a triage, a row is plain text', async () => {
  panel([{ habit: HABIT.id, state: 'practised', evidence: [fromTriage('tri-gone', 5)] }]);
  const list = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(list).getByRole('listitem')).toHaveTextContent(EVIDENCE_SCENARIO_GONE));
  expect(within(list).queryByRole('button')).toBeNull();
  cleanup();

  panel([{ habit: HABIT.id, state: 'practised', evidence: [fromTriage(TRIAGE.id, 5)] }], { onOpenTriage: undefined });
  const plain = await screen.findByRole('list', { name: PANEL_EVIDENCE });
  await waitFor(() => expect(within(plain).getByRole('listitem')).toHaveTextContent(EVIDENCE_TRIAGE(TRIAGE.title)));
  expect(within(plain).queryByRole('button')).toBeNull();
});
