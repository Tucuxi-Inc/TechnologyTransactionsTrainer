// The habit map, reached from Home: Home's link (M1) and its chips open it, the latter at that habit; opening it asks no
// provider and fetches nothing; Enter on a node opens its panel and Escape returns focus to the node; Back returns to Home.
// On the frozen test content, which the build's own `virtual:ttt-map` lays out under Vitest.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import type { HabitRecord } from '@/engine/progress';
import type { Provider } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { rawTestContent, testContent } from '@/test-content';
import { MAP_HEADING, NOT_MET_YET, SEE_MAP, TOPIC_NODE_LABEL } from '@/ui/copy-batch-5';
import { STATE_NAME } from '@/ui/state-names';
import App from './App';

const content = testContent();
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'm' } as const;
const okProvider = { id: 'ollama', model: 'm' } as unknown as Provider;
let store: Store;

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings(firstRunDone as never);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
});

/** Home reads the store (and the map its chunk) before these appear: the wait the other App tests give Home, so a loaded suite never times out. */
const HOME = { timeout: 5000 };

async function home() {
  const providerFor = vi.fn(async () => okProvider);
  render(<App store={store} catalog={catalogOf(content)} providerFor={providerFor} />);
  await screen.findByRole('heading', { name: 'What would you like to work on?' }, HOME);
  await screen.findByRole('button', { name: SEE_MAP }, HOME);
  return { providerFor, user: userEvent.setup() };
}
const mapGroup = () => screen.findByRole('group', { name: /^Habit map:/ }, HOME);
const cards = rawTestContent().cards as { id: string; kind: string; name: string }[];
const habitCards = () => cards.filter((c) => c.kind === 'habit');

// The production build's chunks are e2e-prod/map.spec.ts's guard; this one checks fetch, XMLHttpRequest and the provider.
test('with no records every habit node is not met, and opening the map from Home calls neither fetch, XMLHttpRequest nor a provider', async () => {
  const { providerFor, user } = await home();
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open');
  const asked = providerFor.mock.calls.length;
  await user.click(screen.getByRole('button', { name: SEE_MAP }));
  const group = await mapGroup();
  expect(screen.getByRole('heading', { name: MAP_HEADING })).toHaveFocus();
  const names = within(group).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
  const habits = habitCards();
  expect(habits.length).toBeGreaterThan(0);
  for (const h of habits) expect(names).toContain(`${h.name}, ${NOT_MET_YET}`);
  for (const t of cards.filter((c) => c.kind === 'topic')) expect(names).toContain(TOPIC_NODE_LABEL(t.name));
  expect(names).toHaveLength(cards.length);
  // Opening the map asked no provider and fetched nothing.
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(xhr).not.toHaveBeenCalled();
  expect(providerFor.mock.calls.length).toBe(asked);
});

test('a chip on Home opens the map at that habit', async () => {
  const [practiced, met] = habitCards();
  const records: HabitRecord[] = [
    { habit: practiced.id, state: 'practised', evidence: [] },
    { habit: met.id, state: 'met', evidence: [] },
  ];
  await store.saveHabits(records);
  const { user } = await home();
  // Each chip is a button named by its habit.
  const chips = screen.getByRole('list', { name: "Habits you've practiced" });
  await user.click(within(chips).getByRole('button', { name: practiced.name }));
  await mapGroup();
  const node = screen.getByRole('button', { name: `${practiced.name}, ${STATE_NAME.practised}` });
  expect(node).toHaveFocus();
  expect(node).toHaveAttribute('tabindex', '0');

  // Enter on a node opens its panel, a dialog named by the habit, with focus in it; Escape closes it and focus is on the node again.
  await user.keyboard('{Enter}');
  const panel = await screen.findByRole('dialog', { name: practiced.name }, HOME);
  expect(panel).toContainElement(document.activeElement as HTMLElement);
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByRole('button', { name: `${practiced.name}, ${STATE_NAME.practised}` })).toHaveFocus();

  // Back to Home: focus returns to the chip that opened the map. Then the quiet chip of a habit only met.
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(within(screen.getByRole('list', { name: "Habits you've practiced" })).getByRole('button', { name: practiced.name })).toHaveFocus(), HOME);
  const metChips = await screen.findByRole('list', { name: "Habits you've met" }, HOME);
  await user.click(within(metChips).getByRole('button', { name: met.name }));
  await mapGroup();
  expect(screen.getByRole('button', { name: `${met.name}, ${STATE_NAME.met}` })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(within(screen.getByRole('list', { name: "Habits you've met" })).getByRole('button', { name: met.name })).toHaveFocus(), HOME);
});

test('Back from the map opened by its link returns focus to the link', async () => {
  const { user } = await home();
  await user.click(screen.getByRole('button', { name: SEE_MAP }));
  await mapGroup();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  await waitFor(() => expect(screen.getByRole('button', { name: SEE_MAP })).toHaveFocus(), HOME);
});
