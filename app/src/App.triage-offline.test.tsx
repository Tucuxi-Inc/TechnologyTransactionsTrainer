// Offline, after a reload: a triage's code is fetched when it is first opened, and with no network that fetch fails. The learner
// must stay on Home with a plain line (TRIAGE_OFFLINE, M326), not land on the app's error page.
// The triage's chunk is made to fail here the way an offline fetch fails: the import rejects.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { TRIAGE } from '@/engine/triage/triage-test-kit';
import type { Triage } from '@/engine/triage/types';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { TRIAGE_CONTINUE, YOUR_TRIAGES } from '@/ui/copy-batch-13';
import { TRIAGE_DOOR } from '@/ui/copy-batch-13';
import { TRIAGE_OFFLINE } from '@/ui/copy-batch-15';
import { triageSession, TRIAGE_SCENARIO } from '@/engine/triage/evidence';
import { rawTestContent } from '@/test-content';
import { SOMETHING_WRONG } from '@/ui/ErrorBoundary';
import App from './App';

const chunk = vi.hoisted(() => ({ fail: true, startFails: true }));
vi.mock('@/ui/triage/TriageFlow', () => {
  if (chunk.fail) throw new Error('Failed to fetch dynamically imported module');
  return { TriageFlow: () => <h1>The triage screen</h1> };
});
vi.mock('@/ui/triage/TriageStart', async (importActual) => {
  if (chunk.startFails) throw new Error('Failed to fetch dynamically imported module');
  return importActual();
});

const HOME = 'What would you like to work on?';
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});
const at: Triage = { ...TRIAGE, id: 'tri-offline', step: 'depth' };
const ready = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'qwen3:14b' } as const;

let store: Store;
beforeEach(async () => {
  chunk.fail = true;
  chunk.startFails = true;
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings(ready as never);
  await store.saveTriage(at);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetKeys();
});

const app = (providerFor: () => Promise<Provider | null> = async () => new ScriptedProvider([])) =>
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={providerFor} features={{ triage: true }} />);
const continueRow = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(within(await screen.findByRole('list', { name: YOUR_TRIAGES })).getByRole('button', { name: `${TRIAGE_CONTINUE} ${at.title}` }));
/** The offline line is said and the error page is not shown. */
const offlineSaid = async () => {
  const line = await screen.findByText(TRIAGE_OFFLINE);
  expect(line).toBeInTheDocument();
  expect(screen.queryByText(SOMETHING_WRONG)).not.toBeInTheDocument();
  // It is said in a live region (not a bare paragraph), which holds nothing a learner could focus.
  expect(line).toHaveAttribute('data-offline-line');
  expect(line).toHaveAttribute('aria-live', 'polite');
  expect(line.querySelector('a, button, input, [tabindex]')).toBeNull();
  return line;
};
const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

test("Continue on a triage whose code cannot be fetched (offline after a reload) keeps Home and says so, not the app's error page", async () => {
  app();
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: HOME });
  const row = (await screen.findByRole('list', { name: YOUR_TRIAGES })).querySelector('li') as HTMLElement;
  // The live region is there, empty, before the text arrives.
  const region = row.querySelector('[data-offline-line]') as HTMLElement;
  expect(region).not.toBeNull();
  expect(region).toHaveTextContent('');
  await continueRow(user);
  const line = await offlineSaid();
  expect(line).toBe(region);
  expect(row).toContainElement(line);
  expect(screen.getByRole('heading', { name: HOME })).toBeInTheDocument();
  // The next attempt clears it first (the open fails again, and says it again), and a row the learner did not press says nothing.
  expect(within(screen.getByRole('list', { name: YOUR_TRIAGES })).getAllByText(TRIAGE_OFFLINE)).toHaveLength(1);
}); // fails if an offline open of a triage reaches the error page, or says nothing

test("the door, offline, keeps Home and says so, not the app's error page", async () => {
  app();
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: HOME });
  const door = await screen.findByRole('button', { name: TRIAGE_DOOR });
  await user.click(door);
  const line = await offlineSaid();
  // Beside the door that was pressed, in its card, not at the head of the page or by a triage's row.
  expect(door.parentElement).toContainElement(line);
  expect(screen.getByRole('heading', { name: HOME })).toBeInTheDocument();
}); // fails if the door fetches its screen only inside the lazy load

test("a triage's row on the habit map, offline, stays on the map and says so", async () => {
  const habit = (rawTestContent().cards as { id: string; kind: string }[]).find((c) => c.kind === 'habit')!;
  await store.saveHabits([
    {
      habit: habit.id,
      state: 'practised',
      evidence: [{ sessionId: triageSession(at.id, 'i1'), scenarioId: TRIAGE_SCENARIO(at.id), at: 5, outcome: 'with_help', help: ['nudge'], quote: 'A quote.', source: 'triage' }],
    },
  ] as never);
  app();
  const user = userEvent.setup();
  const chips = await screen.findByRole('list', { name: "Habits you've practiced" }, { timeout: 5000 });
  const habitName = (rawTestContent().cards as { id: string; name: string }[]).find((c) => c.id === habit.id)!.name;
  await user.click(within(chips).getByRole('button', { name: habitName }));
  await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 5000 });
  await user.keyboard('{Enter}');
  const dialog = await screen.findByRole('dialog', undefined, { timeout: 5000 });
  const rowButton = await within(dialog).findByRole('button', { name: new RegExp(at.title) });
  await user.click(rowButton);
  const line = await offlineSaid();
  // Inside the panel the learner is looking at (it covers the page below md), above the evidence list holding the row just pressed.
  expect(dialog).toContainElement(line);
  expect(before(line, rowButton)).toBe(true);
  expect(screen.queryByRole('group', { name: /^Habit map:/ })).toBeInTheDocument();
  // The panel closed takes the line with it: it does not reappear in the map's own region (a second announcement), nor on reopening.
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.queryByText(TRIAGE_OFFLINE)).toBeNull();
  await user.keyboard('{Enter}');
  await screen.findByRole('dialog', undefined, { timeout: 5000 });
  expect(screen.queryByText(TRIAGE_OFFLINE)).toBeNull();
}, 20000); // fails if the map's row drops the failed open without a word

test('setup first, then offline: setup done stays where the learner is, with the line, not the error page', async () => {
  await store.saveSettings({ ...ready, model: 'gone-model' } as never);
  const providerFor = async (s: Store): Promise<Provider | null> => ((await s.getSettings()).model === 'qwen3:14b' ? new ScriptedProvider([]) : null);
  app(() => providerFor(store));
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: HOME });
  await continueRow(user);
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  const save = screen.getByRole('button', { name: 'Test and save' });
  await user.click(save);
  const line = await offlineSaid();
  // Beside the control just pressed, after it, not at the head of a form it may be scrolled below.
  expect(before(save, line)).toBe(true);
  expect(save.closest('div')!.parentElement).toContainElement(line);
  expect(before(screen.getByRole('heading', { name: 'Choose what powers the mentor' }), line)).toBe(true);
}); // fails if setup done opens the triage without fetching its code first

test("a new triage started with its start screen fetched but its flow not: the line is said and the error page is not shown", async () => {
  chunk.startFails = false;
  app();
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: HOME });
  await user.click(await screen.findByRole('button', { name: TRIAGE_DOOR }));
  await user.type(await screen.findByRole('textbox', { name: /./ }), 'Can we cap liability at twelve months?');
  const send = screen.getByRole('button', { name: 'Send to the mentor' });
  await user.click(send);
  const line = await offlineSaid();
  // Under the card whose button was pressed, after that button.
  expect(before(send, line)).toBe(true);
  expect(send.parentElement).toContainElement(line);
}); // fails if a started triage switches to its screen before its code is fetched

test('a second row pressed while the first row\'s line is up: no stale line beside it, then its own line once its answer is in', async () => {
  const second: Triage = { ...TRIAGE, id: 'tri-second', step: 'depth' };
  await store.saveTriage(second);
  const gate: { release: (() => void) | null; hold: boolean } = { release: null, hold: false };
  const providerFor = async (): Promise<Provider | null> => {
    if (gate.hold) await new Promise<void>((r) => (gate.release = r));
    return new ScriptedProvider([]);
  };
  app(providerFor);
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: HOME });
  await screen.findByRole('list', { name: YOUR_TRIAGES });
  await waitFor(() => expect(screen.getByRole('list', { name: YOUR_TRIAGES }).querySelectorAll(':scope > li')).toHaveLength(2));
  const [one, two] = Array.from(screen.getByRole('list', { name: YOUR_TRIAGES }).querySelectorAll(':scope > li')) as HTMLElement[];
  await user.click(within(one).getByRole('button', { name: new RegExp(TRIAGE_CONTINUE) }));
  await offlineSaid();
  expect(one).toContainElement(screen.getByText(TRIAGE_OFFLINE));
  // The second press, its answer not yet in: no line anywhere, in particular not beside the second row.
  gate.hold = true;
  await user.click(within(two).getByRole('button', { name: new RegExp(TRIAGE_CONTINUE) }));
  expect(screen.queryByText(TRIAGE_OFFLINE)).toBeNull();
  gate.hold = false;
  await act(async () => gate.release?.());
  const line = await offlineSaid();
  expect(two).toContainElement(line);
  expect(one).not.toContainElement(line);
}); // fails if the last row's line is still up when another row is pressed

// Last: it re-registers the triage's chunk as failing for the modules that follow it.
test('Settings, back to a triage, offline: the line is said and the error page is not shown', async () => {
  chunk.fail = false;
  app();
  const user = userEvent.setup();
  await screen.findByRole('heading', { name: HOME });
  await continueRow(user);
  await screen.findByRole('heading', { name: 'The triage screen' });
  await user.click(screen.getByRole('button', { name: 'Settings' }));
  await screen.findByRole('button', { name: 'Back' });
  chunk.fail = true;
  vi.resetModules();
  vi.doMock('@/ui/triage/TriageFlow', () => {
    throw new Error('Failed to fetch dynamically imported module');
  });
  const back = screen.getByRole('button', { name: 'Back' });
  await user.click(back);
  const line = await offlineSaid();
  // Beside Back, the control just pressed (the foot of a long page), after it.
  expect(before(back, line)).toBe(true);
  expect(back.parentElement).toContainElement(line);
}); // fails if Settings' way back to a triage opens it without fetching its code first
