import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { openStore, type Store } from '@/store/db';
import { testContent } from '@/test-content';
import { EVIDENCE_SCENARIO_GONE, PAST_SESSIONS_EMPTY, PAST_SESSIONS_HEADING, PAST_SESSION_FINISHED } from '@/ui/copy-batch-5';
import { SCENARIO_UNREADABLE } from '@/ui/copy-batch-7';
import { formatDay } from '@/ui/dates';
import { written, WRITTEN_ID } from './finished-test-kit';
import { PastSessions } from './PastSessions';

const LOAD = { timeout: 5000 };
let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
});
afterEach(() => vi.unstubAllGlobals());

const session = (id: string, scenarioId: string, stage: string, updatedAt: number) => ({ id, scenarioId, stage, updatedAt });
const DAY = 24 * 60 * 60 * 1000;
const T = Date.UTC(2026, 9, 1, 12);

function show() {
  const onOpen = vi.fn();
  render(<PastSessions store={store} catalog={catalogOf(testContent())} onOpen={onOpen} />);
  return { onOpen, user: userEvent.setup({ delay: null }) };
}

test('Past sessions lists every finished session newest first, and none unfinished', async () => {
  await store.saveScenario(written());
  // A record that is there but does not parse as a scenario this app keeps: M85, never "deleted".
  await store.saveScenario({ id: 'not-a-scenario', title: 'Broken' } as never);
  // Saved out of order: the store lists finished sessions oldest first, and the list is newest first by finish time.
  await store.saveSession(session('s-old', 'friday-signature', 'done', T));
  await store.saveSession(session('s-new', WRITTEN_ID, 'done', T + 40 * DAY));
  // Two finished at the same moment: broken by id.
  await store.saveSession(session('s-tie-b', 'friday-signature', 'done', T + 20 * DAY));
  await store.saveSession(session('s-tie-a', 'uptime-promise', 'done', T + 20 * DAY));
  await store.saveSession(session('s-gone', 'a-deleted-one', 'done', T + 30 * DAY));
  await store.saveSession(session('s-unreadable', 'not-a-scenario', 'done', T + 10 * DAY));
  // Unfinished, and the newest of all: never listed.
  await store.saveSession(session('s-open', 'friday-signature', 'reflect', T + 50 * DAY));
  // The store lists finished sessions oldest first; how it orders a tie is its own. Here a tie comes with the later id first, so
  // the list's own tie-break by id is what puts them in order.
  const listed = store.finishedSessions.bind(store);
  vi.spyOn(store, 'finishedSessions').mockImplementation(async <T,>() => {
    const all = await listed<{ id: string; updatedAt: number }>();
    return [...all].sort((a, b) => a.updatedAt - b.updatedAt || (a.id < b.id ? 1 : -1)) as T[];
  });
  const { onOpen, user } = show();

  const list = await screen.findByRole('list', { name: PAST_SESSIONS_HEADING }, LOAD);
  expect(screen.getByRole('heading', { name: PAST_SESSIONS_HEADING })).toBeInTheDocument();
  const rows = within(list).getAllByRole('listitem');
  const day = (n: number) => PAST_SESSION_FINISHED(formatDay(T + n * DAY));
  expect(rows.map((r) => r.textContent)).toEqual([
    `${written().title}${day(40)}`,
    `${EVIDENCE_SCENARIO_GONE}${day(30)}`,
    `The uptime promise${day(20)}`,
    `Friday signature${day(20)}`,
    `${SCENARIO_UNREADABLE}${day(10)}`,
    `Friday signature${day(0)}`,
  ]);
  // Never a raw id.
  for (const r of rows) expect(r.textContent).not.toMatch(/a-deleted-one|not-a-scenario|s-/);

  // A row whose scenario can be named opens its session; one with nothing to show is not a control.
  expect(within(rows[1]).queryByRole('button')).toBeNull();
  expect(within(rows[4]).queryByRole('button')).toBeNull();
  await user.click(within(rows[0]).getByRole('button'));
  await user.click(within(rows[2]).getByRole('button'));
  expect(onOpen.mock.calls).toEqual([['s-new'], ['s-tie-a']]);
});

test("a scenario's title is looked up once, however many sessions were finished on it", async () => {
  await store.saveScenario(written());
  for (const n of [1, 2, 3]) await store.saveSession(session(`s-${n}`, WRITTEN_ID, 'done', T + n * DAY));
  const reads = vi.spyOn(store, 'getScenario');
  show();
  const list = await screen.findByRole('list', { name: PAST_SESSIONS_HEADING }, LOAD);
  expect(within(list).getAllByRole('listitem')).toHaveLength(3);
  expect(reads.mock.calls.filter(([id]) => id === WRITTEN_ID)).toHaveLength(1);
});

test('with no finished session, the list says so', async () => {
  await store.saveSession(session('s-open', 'friday-signature', 'analyse', T));
  show();
  expect(await screen.findByText(PAST_SESSIONS_EMPTY, undefined, LOAD)).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: PAST_SESSIONS_HEADING })).toBeNull();
});

test('a store that cannot list its sessions shows no rows and no empty line', async () => {
  vi.spyOn(store, 'finishedSessions').mockRejectedValue(new Error('locked'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  show();
  await waitFor(() => expect(warn).toHaveBeenCalled());
  expect(screen.queryByText(PAST_SESSIONS_EMPTY)).toBeNull();
  expect(screen.queryByRole('list', { name: PAST_SESSIONS_HEADING })).toBeNull();
  warn.mockRestore();
});
