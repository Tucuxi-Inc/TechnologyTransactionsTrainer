// Home with the third door (draft triage, Task 16): "Your triages" with Continue, Export and Delete, and a scenario a triage went into
// depth on kept off "Your own scenarios". Home without onTriage is today's Home (App.triage.test.tsx holds the flag-off case).
import 'fake-indexeddb/auto';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { Scenario } from '@/content/schema';
import { ownScenario } from '@/engine/own/own-test-kit';
import { PRODUCT_TRIAGE, TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import type { Store } from '@/store/db';
import { testContent } from '@/test-content';
import { DELETE_TRIAGE_LINE, TRIAGE_CONTINUE, TRIAGE_DELETE, TRIAGE_DOOR, TRIAGE_EXPORT, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { DELETE_TRIAGE_CONFIRM, KEEP_TRIAGE } from '@/ui/copy-batch-14';
import { Home, OWN_SCENARIOS_HEADING } from '@/ui/Home';
import { freshStore } from '@/ui/session/session-test-kit';
import { UPLOAD_LEGAL } from '@/legal/upload';
import { deleteTriageLine } from './DeleteTriage';

let store: Store;
beforeEach(async () => {
  store = await freshStore();
});
afterEach(() => vi.unstubAllGlobals());

const ownOf = (id: string, title: string): Scenario => ({ ...ownScenario(), id, title });

function renderHome(over: Partial<Parameters<typeof Home>[0]> = {}) {
  const props = { store, catalog: catalogOf(testContent()), onStart: vi.fn(), onResume: vi.fn(), onTriage: vi.fn(), onOpenTriage: vi.fn(), ...over };
  render(<Home {...props} />);
  return props;
}

test('a triage linked scenario is not listed under Your own scenarios', async () => {
  await store.saveScenario(ownOf('own-mine', 'My own reseller question'));
  await store.saveScenario(ownOf('own-depth', 'Depth on the liability cap'));
  const linked: Triage = { ...TRIAGE, issues: [{ ...TRIAGE.issues[0], depth: { scenarioId: 'own-depth', sessionId: 'sess-depth' } }, TRIAGE.issues[1]] };
  await store.saveTriage(linked);
  renderHome();
  const own = await screen.findByRole('list', { name: OWN_SCENARIOS_HEADING });
  expect(within(own).getByText('My own reseller question')).toBeInTheDocument();
  expect(within(own).queryByText('Depth on the liability cap')).toBeNull();
  // The triage itself is listed under its own heading.
  expect(within(screen.getByRole('list', { name: YOUR_TRIAGES })).getByText(TRIAGE.title)).toBeInTheDocument();
}); // fails if Home lists own scenarios without leaving out the ones a triage links

test('with no triage linking it, the same scenario is listed as before', async () => {
  await store.saveScenario(ownOf('own-depth', 'Depth on the liability cap'));
  await store.saveTriage(TRIAGE);
  renderHome();
  const own = await screen.findByRole('list', { name: OWN_SCENARIOS_HEADING });
  expect(within(own).getByText('Depth on the liability cap')).toBeInTheDocument();
});

test('a triage row continues it, offers the export once the sort has begun, and deletes it after saying what goes', async () => {
  const reading: Triage = { ...PRODUCT_TRIAGE, id: 'tri-reading', title: 'Still reading', step: 'read', issues: [], order: [], advice: null };
  const sorted: Triage = { ...TRIAGE, issues: [{ ...TRIAGE.issues[0], depth: { scenarioId: 'own-depth', sessionId: 'sess-depth' } }, TRIAGE.issues[1]] };
  await store.saveTriage(reading);
  await store.saveTriage(sorted);
  const onExportTriage = vi.fn(async () => true);
  // The delete's words are the triage's own (the design session's call on A6, Task 21 follow-on), as the app passes them.
  const props = renderHome({ onExportTriage, triageDeleteLine: async (n: number) => deleteTriageLine(n) });
  const user = userEvent.setup();
  const list = await screen.findByRole('list', { name: YOUR_TRIAGES });
  const rowOf = (title: string) => within(list).getByText(title).closest('li')!;

  await user.click(within(rowOf(TRIAGE.title)).getByRole('button', { name: `${TRIAGE_CONTINUE} ${TRIAGE.title}` }));
  expect(props.onOpenTriage).toHaveBeenCalledWith(TRIAGE.id);
  expect(within(rowOf('Still reading')).queryByRole('button', { name: new RegExp(TRIAGE_EXPORT) })).toBeNull();
  await user.click(within(rowOf(TRIAGE.title)).getByRole('button', { name: `${TRIAGE_EXPORT} ${TRIAGE.title}` }));
  expect(onExportTriage).toHaveBeenCalledWith(TRIAGE.id);

  await user.click(within(rowOf(TRIAGE.title)).getByRole('button', { name: `${TRIAGE_DELETE} ${TRIAGE.title}` }));
  // Said first: one depth session goes with it. Nothing is removed until the learner says so.
  expect(await within(rowOf(TRIAGE.title)).findByText(`${DELETE_TRIAGE_LINE(1)} ${UPLOAD_LEGAL.deleteLine}`)).toBeInTheDocument();
  expect(within(rowOf(TRIAGE.title)).getByRole('button', { name: KEEP_TRIAGE })).toHaveFocus();
  expect(await store.getTriage(TRIAGE.id)).toBeDefined();
  await user.click(within(rowOf(TRIAGE.title)).getByRole('button', { name: DELETE_TRIAGE_CONFIRM }));
  await waitFor(() => expect(within(screen.getByRole('list', { name: YOUR_TRIAGES })).queryByText(TRIAGE.title)).toBeNull());
  expect(await store.getTriage(TRIAGE.id)).toBeUndefined();
  expect(await store.getTriage('tri-reading')).toBeDefined();
});

test('deleting an own scenario leaves the triages listed', async () => {
  await store.saveScenario(ownOf('own-mine', 'My own reseller question'));
  await store.saveTriage(TRIAGE);
  renderHome();
  const user = userEvent.setup();
  const own = await screen.findByRole('list', { name: OWN_SCENARIOS_HEADING });
  await user.click(within(own).getByRole('button', { name: 'Delete' }));
  await user.click(within(own).getByRole('button', { name: 'Delete this scenario' }));
  await waitFor(() => expect(screen.queryByRole('list', { name: OWN_SCENARIOS_HEADING })).toBeNull());
  expect(within(screen.getByRole('list', { name: YOUR_TRIAGES })).getByText(TRIAGE.title)).toBeInTheDocument();
}); // fails if Home's reload after a delete reads no triages

test('the third door calls onTriage', async () => {
  const props = renderHome();
  await userEvent.setup().click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
  expect(props.onTriage).toHaveBeenCalledOnce();
});
