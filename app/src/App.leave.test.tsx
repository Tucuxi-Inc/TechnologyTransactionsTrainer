// A start belongs to the screen it began on: leaving that screen while the start is slow leaves the learner where
// they went, creates no session and shows no failure line. Through the real App.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { SituationReply, WrittenPoint } from '@/engine/generate';
import { pickNext, REASON, type GeneratePlan } from '@/engine/picker';
import { TERMS_VERSION } from '@/engine/sample';
import type { SetupDeps } from '@/provider/current';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider, StructuredRequest } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import App from './App';

// The picker as it is; one test hands the door a written plan of its own.
vi.mock('@/engine/picker', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/engine/picker')>();
  return { ...actual, pickNext: vi.fn(actual.pickNext) };
});

const content = testContent();
const FAILED_LINE = "That scenario couldn't be started. Try again.";
const settings = { termsAccepted: TERMS_VERSION, startingPoint: 'student', sampleDone: true, provider: 'ollama', model: 'qwen3:14b' } as const;
const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [{ id: 'claude-x', name: 'Claude X' }] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
});
afterEach(() => {
  vi.unstubAllGlobals();
  forgetKeys();
});

/**
 * A function whose next call, once armed, waits until released (or rejects when failed); every other call passes
 * straight through. `reached` says the held call has been made, so a test leaves only once the start is waiting on it.
 */
function holdNext<A extends unknown[], R>(fn: (...a: A) => Promise<R>) {
  let armed = false;
  let reached = false;
  let release!: () => void;
  let fail!: (e: unknown) => void;
  const gate = new Promise<void>((ok, no) => {
    release = ok;
    fail = no;
  });
  const held = async (...a: A) => {
    if (armed) {
      armed = false;
      reached = true;
      await gate;
    }
    return fn(...a);
  };
  return { held, arm: () => void (armed = true), release, fail, reached: () => reached };
}
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))));
const noSession = async () => expect(await store.unfinishedSessions()).toEqual([]);

test('leaving while a reviewed scenario is being started stays on Home and starts no session', async () => {
  await store.saveSettings({ ...settings, level: 'supported' });
  const refusing = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
  const lookup = holdNext(store.unfinishedSessions.bind(store));
  const slow: Store = { ...store, unfinishedSessions: lookup.held as Store['unfinishedSessions'] };
  const user = userEvent.setup();
  render(<App store={slow} catalog={catalogOf(content)} deps={deps()} providerFor={async () => refusing as Provider} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  const again = await screen.findByRole('button', { name: 'Do a reviewed scenario again' });
  lookup.arm();
  await user.click(again);
  await user.click(screen.getByRole('button', { name: 'Back to Home' }));
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  lookup.release();
  await settle();
  expect(screen.getByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(screen.queryByText(FAILED_LINE)).toBeNull();
  await noSession();
});

// Home's own door can be left mid-start: its buttons are disabled meanwhile, but the page's Change provider is not.
test('leaving while the door is starting a reviewed scenario stays where the learner went and starts no session', async () => {
  await store.saveSettings({ ...settings, level: 'guided' });
  const p = new ScriptedProvider([]);
  const slowLookup = holdNext(async () => p as Provider);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={slowLookup.held} />);
  const door = await screen.findByRole('button', { name: 'Give me a scenario' });
  await settle();
  slowLookup.arm();
  await user.click(door);
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  slowLookup.release();
  await settle();
  expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  expect(screen.queryByText(FAILED_LINE)).toBeNull();
  await noSession();
});

const HOME = 'What would you like to work on?';
const SETUP = 'Choose what powers the mentor';
const shown = (name: string) => expect(screen.getByRole('heading', { name })).toBeInTheDocument();
/** The app on Home with a seed for the learner's level, the store's `method` held on its next call once armed. */
async function onHomeHolding<K extends 'getSettings' | 'saveSession'>(method: K) {
  await store.saveSettings({ ...settings, level: 'guided' });
  const hold = holdNext((store[method] as (...a: unknown[]) => Promise<unknown>).bind(store));
  const held: Store = { ...store, [method]: hold.held };
  const p = new ScriptedProvider([]);
  const user = userEvent.setup();
  render(<App store={held} catalog={catalogOf(content)} deps={deps()} providerFor={async () => p as Provider} />);
  const door = await screen.findByRole('button', { name: 'Give me a scenario' });
  await settle();
  hold.arm();
  await user.click(door);
  await vi.waitFor(() => expect(hold.reached()).toBe(true));
  return { user, hold };
}

test('leaving while the settings are being read starts no session', async () => {
  const { user, hold } = await onHomeHolding('getSettings');
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  hold.release();
  await settle();
  shown(SETUP);
  expect(screen.queryByText(FAILED_LINE)).toBeNull();
  await noSession();
});

test('leaving while the session is being saved keeps the session and does not open it', async () => {
  const { user, hold } = await onHomeHolding('saveSession');
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  hold.release();
  await settle();
  shown(SETUP);
  expect(screen.queryByText(FAILED_LINE)).toBeNull();
  const kept = await store.unfinishedSessions<{ scenarioId: string }>();
  expect(kept).toHaveLength(1);
  expect(kept[0].scenarioId).toBe(content.seeds('guided')[0].id);
  // Home offers it.
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('button', { name: /Pick up where you left off/ })).toBeInTheDocument();
});

test('leaving while setup is being prepared does not open setup', async () => {
  // A saved provider that is not usable: the app opens on setup, Cancel goes Home, and the door sends the learner to
  // setup first, which reads the settings to prepare it.
  await store.saveSettings({ ...settings, level: 'guided' });
  const hold = holdNext(store.getSettings.bind(store));
  const held: Store = { ...store, getSettings: hold.held };
  const user = userEvent.setup();
  render(<App store={held} catalog={catalogOf(content)} deps={deps()} providerFor={async () => null} />);
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  const door = await screen.findByRole('button', { name: 'Give me a scenario' });
  await settle();
  hold.arm();
  await user.click(door);
  await vi.waitFor(() => expect(hold.reached()).toBe(true));
  // Away to setup and back to Home while the start is still preparing setup.
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('heading', { name: HOME })).toBeInTheDocument();
  hold.release();
  await settle();
  shown(HOME);
  expect(screen.queryByRole('heading', { name: SETUP })).toBeNull();
  expect(screen.queryByText(FAILED_LINE)).toBeNull();
  await noSession();
});

test('a start that fails after the learner left changes nothing on screen', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  // The level has no seed: the door writes, the model refuses, and the waiting screen offers another level's seed.
  await store.saveSettings({ ...settings, level: 'supported' });
  const hold = holdNext(store.saveSession.bind(store));
  const held: Store = { ...store, saveSession: hold.held };
  const refusing = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
  const user = userEvent.setup();
  render(<App store={held} catalog={catalogOf(content)} deps={deps()} providerFor={async () => refusing as Provider} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  const again = await screen.findByRole('button', { name: 'Do a reviewed scenario again' });
  hold.arm();
  await user.click(again);
  await vi.waitFor(() => expect(hold.reached()).toBe(true));
  await user.click(screen.getByRole('button', { name: 'Back to Home' }));
  await user.click(await screen.findByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  hold.fail(new Error('store gone'));
  await settle();
  shown(SETUP);
  expect(screen.queryByRole('heading', { name: HOME })).toBeNull();
  expect(screen.queryByText(FAILED_LINE)).toBeNull();
  expect(warn).toHaveBeenCalledWith('Could not start the session.', expect.any(Error));
  await noSession();
  warn.mockRestore();
});

test('a start that fails while the learner is still waiting says so', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { hold } = await onHomeHolding('saveSession');
  hold.fail(new Error('store gone'));
  expect(await screen.findByText(FAILED_LINE)).toBeInTheDocument();
  shown(HOME);
  expect(screen.getByRole('button', { name: 'Give me a scenario' })).toBeEnabled();
  expect(warn).toHaveBeenCalledWith('Could not start the session.', expect.any(Error));
  await noSession();
  warn.mockRestore();
});

// From the waiting screen, setup comes back to the same plan once a provider is saved; Cancel pressed while the
// saved provider is still being looked up goes Home, and Home stays, whether the lookup then succeeds or fails.
test.each([
  ['finds the provider', (h: { release: () => void }) => h.release()],
  ['fails', (h: { fail: (e: unknown) => void }) => h.fail(new Error('store gone'))],
])('cancelling setup while its provider lookup %s stays on Home', async (_n, finish) => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await store.saveSettings({ ...settings, level: 'supported' });
  const refusing = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
  const lookup = holdNext(async () => refusing as Provider);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={lookup.held} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await screen.findByRole('button', { name: 'Do a reviewed scenario again' });
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await user.click(await screen.findByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  lookup.arm();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await vi.waitFor(() => expect(lookup.reached()).toBe(true));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('heading', { name: HOME })).toBeInTheDocument();
  finish(lookup);
  await settle();
  shown(HOME);
  expect(screen.queryByText('Writing a scenario for you…')).toBeNull();
  expect(screen.queryByRole('heading', { name: 'The app could not start' })).toBeNull();
  expect(refusing.calls).toHaveLength(1);
  warn.mockRestore();
});

// Home's own door and its Choose a provider button are tied to Home too: leaving while either is pending stays put.
test('leaving while Bring my own looks up the provider stays where the learner went, and no paste screen appears', async () => {
  await store.saveSettings({ ...settings, level: 'guided' });
  const p = new ScriptedProvider([]);
  const slowLookup = holdNext(async () => p as Provider);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={slowLookup.held} />);
  const door = await screen.findByRole('button', { name: 'Bring my own' });
  await settle();
  slowLookup.arm();
  await user.click(door);
  await vi.waitFor(() => expect(slowLookup.reached()).toBe(true));
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  slowLookup.release();
  await settle();
  shown(SETUP);
  expect(screen.queryByRole('heading', { name: 'Bring your own' })).toBeNull();
});

test('leaving while Choose a provider prepares setup stays on Home, and setup does not open', async () => {
  // No usable provider: the app opens on setup, Cancel goes Home, and Home offers Choose a provider, which reads the
  // settings to prepare setup. The learner leaves (to setup by the page's Change provider, and back) meanwhile.
  await store.saveSettings({ ...settings, level: 'guided' });
  const hold = holdNext(store.getSettings.bind(store));
  const held: Store = { ...store, getSettings: hold.held };
  const user = userEvent.setup();
  render(<App store={held} catalog={catalogOf(content)} deps={deps()} providerFor={async () => null} />);
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  const choose = await screen.findByRole('button', { name: 'Choose a provider' });
  await settle();
  hold.arm();
  await user.click(choose);
  await vi.waitFor(() => expect(hold.reached()).toBe(true));
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('heading', { name: HOME })).toBeInTheDocument();
  hold.release();
  await settle();
  shown(HOME);
  expect(screen.queryByRole('heading', { name: SETUP })).toBeNull();
});

// A written scenario's session opens in Frame on its situation while its questions are written. Leaving it then is
// leaving the start: the writer, finishing afterwards, stores nothing and moves the learner nowhere.
test('left during Frame on a draft: the questions finishing afterwards store nothing and navigate nowhere', async () => {
  const only = (m: Record<string, unknown>) => Object.values(m)[0];
  const reply = only(import.meta.glob('./engine/fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
  const points = only(import.meta.glob('./engine/fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
  const plan: GeneratePlan = {
    source: 'generate', level: 'guided', kind: 'routine',
    targets: [
      { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh },
      { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
      { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fits },
    ],
    industry: 'logistics platform', dealType: 'API integration partnership', topics: ['liability-caps'], contrastWith: null,
    lenses: ['stakes', 'assumptions', 'adversary'], anchor: 'who-else-is-affected',
  };
  const ids = ['g-157', 'g-157-session'];
  vi.spyOn(crypto, 'randomUUID').mockImplementation(() => ids.shift() as ReturnType<typeof crypto.randomUUID>);
  await store.saveSettings({ ...settings, level: 'guided' });
  const scripted = new ScriptedProvider([{ purpose: 'generate_scenario', reply }, ...points.map((r) => ({ purpose: 'generate_point' as const, reply: r }))]);
  const held: (() => void)[] = [];
  let open = false;
  const p: Provider = {
    id: scripted.id, model: scripted.model, listModels: () => scripted.listModels(), text: (r) => scripted.text(r),
    structured: async <T,>(r: StructuredRequest<T>) => {
      if (r.purpose === 'generate_point' && !open) await new Promise<void>((go) => held.push(go));
      return scripted.structured(r);
    },
  };
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => p} />);
  const door = await screen.findByRole('button', { name: 'Give me a scenario' });
  vi.mocked(pickNext).mockReturnValueOnce(plan);
  await user.click(door);
  expect(await screen.findByRole('heading', { name: /Frame/ })).toBeInTheDocument();
  await vi.waitFor(() => expect(held).toHaveLength(1));
  // From a draft, Change provider is two presses (ruling F-1): the first asks, the second leaves.
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  // The question call answers after all, and every later one too.
  await act(async () => {
    open = true;
    held.splice(0).forEach((go) => go());
  });
  await settle();
  shown(SETUP);
  expect(screen.queryByRole('heading', { name: /Frame/ })).toBeNull();
  expect(await store.allScenarios()).toEqual([]);
  await noSession();
  vi.restoreAllMocks();
});

// The learner's own scenario is planned after That's right. Leaving while the plan is written is leaving the start:
// the plan, answering afterwards (the call ignoring the abort), stores nothing and moves the learner nowhere.
test('left while an own scenario is planned: the plan answering afterwards stores nothing and navigates nowhere', async () => {
  await store.saveSettings({ ...settings, level: 'guided' });
  const text =
    'Our reseller wants money back, and I need to decide what to ask first. The reseller says the product did not do ' +
    'what was promised, and our sales team does not agree with that at all.';
  const reading = {
    thin: false, title: 'A reseller wants money back',
    restated: 'A reseller wants money back, and the lawyer must decide what to ask first.',
    stated: ['The reseller wants money back.'],
    counsel: [{ word: 'why', question: 'Why does the reseller want it back?', why: 'The reason shapes what can be offered.' }],
    audience: 'business colleague', sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 1 },
    hypothetical: 'The reseller has already stopped paying.', cards: [{ id: 'who-else-is-affected', why: 'Others live with the refund.' }],
  };
  const planned = { p1: { question: 'Who will deal with the fallout if the reseller gets its money back?', label: 'Named those who live with the refund' } };
  const scripted = new ScriptedProvider([{ purpose: 'read_own', reply: reading }, { purpose: 'plan_own', reply: planned }]);
  const held: (() => void)[] = [];
  const p: Provider = {
    id: scripted.id, model: scripted.model, listModels: () => scripted.listModels(), text: (r) => scripted.text(r),
    structured: async <T,>(r: StructuredRequest<T>) => {
      // The plan's answer comes only when released, whatever the signal says, and then as a usable reply.
      if (r.purpose === 'plan_own') {
        await new Promise<void>((go) => held.push(go));
        return scripted.structured({ ...r, signal: undefined });
      }
      return scripted.structured(r);
    },
  };
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => p} />);
  await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
  await user.click(await screen.findByRole('textbox'));
  await user.paste(text);
  await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
  await user.click(within(await screen.findByRole('dialog', { name: 'Before you send this' })).getByRole('button', { name: 'Send' }));
  await user.click(await screen.findByRole('button', { name: "That's right" }));
  await vi.waitFor(() => expect(held).toHaveLength(1));
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  await act(async () => held.splice(0).forEach((go) => go()));
  await settle();
  shown(SETUP);
  expect(screen.queryByRole('heading', { name: /Frame/ })).toBeNull();
  expect(scripted.calls.map((c) => c.purpose)).toEqual(['read_own', 'plan_own']);
  expect(await store.allScenarios()).toEqual([]);
  await noSession();
});
