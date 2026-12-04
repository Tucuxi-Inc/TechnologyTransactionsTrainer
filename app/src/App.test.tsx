import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { OWN_TEXT_MAX } from '@/content/schema';
import { catalogFromRaw } from '@/content/fixtures/raw-catalog';
import { loadContent } from '@/content/load';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { rawTestContent } from '@/test-content';
import { startSession } from '@/engine/session';
import { testContent } from '@/test-content';
import { TERMS_VERSION } from '@/engine/sample';
import type { SessionState } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys, getKey, setKey } from '@/store/keys';
import { focusWatch, whole } from '@/ui/session/session-test-kit';
import { forgetTyped, typedNow } from '@/ui/own/typed';
import App, { type OwnScreen } from './App';
import { asConfirmed } from '@/engine/own/own-test-kit';
import { STORE_BLOCKED_LINE } from '@/ui/failures';

const content = testContent();
const KEY_AGAIN = 'Enter your Anthropic key again to continue. It is kept in memory only.';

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
  forgetTyped();
});

const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true } as const;

/** Before first run the agreement (M4 Task 7) stands in front of Welcome: agree, and Welcome is there. */
async function agreeFirst(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'I agree' }));
}

async function chooseOllama(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
}

test('an older copy of the app open in another tab: a line asks the learner to close it, and the app opens once it is closed (M10)', async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  const { openDB } = await import('idb');
  const old = await openDB('ttt', 1, { upgrade: (d) => void d.createObjectStore('settings') });
  render(<App catalog={catalogOf(content)} deps={deps()} />);
  expect(await screen.findByText(STORE_BLOCKED_LINE)).toBeInTheDocument();
  expect(STORE_BLOCKED_LINE).toBe('The app is open in another tab of this browser. Close that tab to continue.');
  old.close();
  // The app opens: before first run, on the agreement (M4 Task 7).
  expect(await screen.findByRole('button', { name: 'I agree' })).toBeInTheDocument();
  expect(screen.queryByText(STORE_BLOCKED_LINE)).toBeNull();
});

test('first run goes the agreement, Welcome, Starting point, Sample, Provider setup, then Home', async () => {
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await agreeFirst(user);
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await user.click(await screen.findByRole('button', { name: /Law student/ }));
  await user.click(await screen.findByRole('button', { name: 'Skip' }));
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Change provider' })).toBeNull();
  await chooseOllama(user);
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(await store.getSettings()).toMatchObject({ provider: 'ollama', model: 'qwen3:14b', sampleDone: true });
});

test('each first-run step is skipped once it is done', async () => {
  await store.saveSettings({ termsAccepted: TERMS_VERSION });
  const one = render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  expect(await screen.findByRole('heading', { name: 'Where are you starting from?' })).toBeInTheDocument();
  one.unmount();
  await store.saveSettings({ startingPoint: 'student' });
  const two = render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  expect(await screen.findByRole('button', { name: 'Skip' })).toBeInTheDocument();
  two.unmount();
  await store.saveSettings({ sampleDone: true });
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
});

test('Change provider reopens setup with nothing preselected; saving switches, cancelling keeps the old choice', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await user.click(await screen.findByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  for (const r of screen.getAllByRole('radio')) expect(r).not.toBeChecked();

  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(await store.getSettings()).toMatchObject({ provider: 'ollama', model: 'qwen3:14b' });

  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await user.click(await screen.findByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), 'sk-test');
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  await user.click(await screen.findByRole('radio', { name: /Claude X/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(await store.getSettings()).toMatchObject({ provider: 'anthropic', model: 'claude-x' });
  expect(getKey('anthropic')).toBe('sk-test');
});

test('Change provider during a session returns to the same point of the session', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await user.click(await screen.findByRole('button', { name: /Why Friday\?/ }));
  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await chooseOllama(user);
  expect(await screen.findByText(content.scenario('friday-signature').facts.find((f) => f.id === 'f-why')!.text)).toBeInTheDocument();
  expect(screen.getByText('2 questions left')).toBeInTheDocument();
});

test('in a session, a rejected Anthropic key names Change provider, which is on screen and leads to the key field', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: 'claude-x' });
  setKey('anthropic', 'sk-test');
  const scripted = new ScriptedProvider([{ purpose: 'match_fact', reply: { fail: 'auth' } }]);
  const anthropic: Provider = {
    id: 'anthropic',
    model: 'claude-x',
    listModels: () => scripted.listModels(),
    structured: (req) => scripted.structured(req),
    text: (req) => scripted.text(req),
  };
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => anthropic} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await user.type(await screen.findByRole('textbox', { name: 'Your own question' }), 'Who signs off on risk?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));

  const sentence = (await screen.findByRole('alert')).querySelector('p')!.textContent!;
  expect(sentence).toBe('Anthropic did not accept the key. Use Change provider at the top of the page to enter it again.');
  // The control the sentence names is on this screen, inside the page's banner, and usable.
  const change = within(screen.getByRole('banner')).getByRole('button', { name: 'Change provider' });
  expect(change).toBeEnabled();
  await user.click(change);
  await user.click(await screen.findByRole('radio', { name: 'Anthropic' }));
  expect(screen.getByLabelText('Anthropic API key')).toBeInTheDocument();
});

test('after a reload with Anthropic saved and no key in memory, setup opens before a session can start', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: 'claude-x' });
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  expect(await screen.findByText(KEY_AGAIN)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();

  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(await screen.findByText(KEY_AGAIN)).toBeInTheDocument();
  expect(await store.unfinishedSessions()).toEqual([]);

  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), 'sk-test');
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  await user.click(await screen.findByRole('radio', { name: /Claude X/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  // The session the learner asked for starts once the key is back.
  expect(await screen.findByText(content.scenario('friday-signature').ask.text)).toBeInTheDocument();
  expect((await store.unfinishedSessions<SessionState>())[0]?.scenarioId).toBe('friday-signature');
});

test('with Anthropic saved and its key in memory, Home opens directly', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: 'claude-x' });
  setKey('anthropic', 'sk-test');
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(screen.queryByText(KEY_AGAIN)).toBeNull();
});

test('a session started from Home can be left with Done for now and picked up again', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await user.click(await screen.findByRole('button', { name: "I'm ready" }));
  expect(await screen.findByText(content.scenario('friday-signature').points[0].question)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Done for now' }));
  await user.click(await screen.findByRole('button', { name: /Pick up where you left off/ }));
  expect(await screen.findByText(content.scenario('friday-signature').points[0].question)).toBeInTheDocument();
});

test('the "?" button brings back the coach marks of the screen being shown', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b', coachSeen: ['session-help'] });
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await user.click(await screen.findByRole('button', { name: "I'm ready" }));
  await screen.findByRole('button', { name: 'Nudge me' });
  expect(screen.queryByText(/Using these is how working with a mentor goes/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Help' }));
  expect(await screen.findByText(/Using these is how working with a mentor goes/)).toBeInTheDocument();
  await waitFor(async () => expect((await store.getSettings()).coachSeen).not.toContain('session-help'));
});

const UNREADABLE = "The app couldn't read its saved settings. Reload the page to try again.";

test('settings that cannot be read show a plain line with Reload, not a blank screen', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const broken: Store = { ...store, getSettings: () => Promise.reject(new Error('idb down')) };
  render(<App store={broken} catalog={catalogOf(content)} deps={deps()} />);
  expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  // The heading takes focus in an effect that can run just after the line first appears.
  await waitFor(() => expect(screen.getByRole('heading', { name: 'The app could not start' })).toHaveFocus());
  warn.mockRestore();
});

test('a provider lookup that throws while routing shows the same line', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={() => Promise.reject(new Error('idb down'))} />);
  expect(await screen.findByText(UNREADABLE)).toBeInTheDocument();
  warn.mockRestore();
});

test('a session that cannot be created leaves Home with a line saying so', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  const failing: Store = { ...store, saveSession: () => Promise.reject(new Error('quota')) };
  const user = userEvent.setup();
  render(<App store={failing} catalog={catalogOf(content)} deps={deps()} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(await screen.findByText("That scenario couldn't be started. Try again.")).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Give me a scenario' })).toBeEnabled();
  warn.mockRestore();
});

test('first run as "Practicing, new to tech deals" writes a scenario at its level, and can start a reviewed one from there', async () => {
  // Its level has no seed, so the door writes one; the provider declines, and the reviewed scenario offered starts.
  const scripted = new ScriptedProvider([{ purpose: 'generate_scenario', reply: { fail: 'refused' } }]);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async (s) => ((await s.getSettings()).model ? scripted : null)} />);
  await agreeFirst(user);
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await user.click(await screen.findByRole('button', { name: /Practicing, new to tech deals/ }));
  await user.click(await screen.findByRole('button', { name: 'Skip' }));
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
  await chooseOllama(user);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('The provider declined to write that scenario. Try again, or do a reviewed scenario again.');
  expect(scripted.calls.map((c) => c.purpose)).toEqual(['generate_scenario']);
  expect(await store.unfinishedSessions()).toEqual([]);
  await user.click(screen.getByRole('button', { name: 'Do a reviewed scenario again' }));
  const seed = content.seeds('guided')[0];
  expect(await screen.findByText(whole(seed.ask.text))).toBeInTheDocument();
  expect((await store.unfinishedSessions<SessionState>())[0]).toMatchObject({ scenarioId: seed.id, level: 'supported' });
});

test('first-run setup can be put off: Set up later goes Home, which offers setup and still starts nothing without a provider', async () => {
  await store.saveSettings({ termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true });
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
  await user.click(screen.getByRole('button', { name: 'Set up later' }));
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(await screen.findByText('Choose what powers the mentor to start a scenario.')).toBeInTheDocument();
  expect((await store.getSettings()).provider).toBeNull();

  await user.click(screen.getByRole('button', { name: 'Choose a provider' }));
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: 'What would you like to work on?' });
  await user.click(screen.getByRole('button', { name: 'Choose a provider' }));
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
  await chooseOllama(user);
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  await waitFor(() => expect(screen.queryByText('Choose what powers the mentor to start a scenario.')).toBeNull());
  expect(screen.queryByRole('button', { name: 'Choose a provider' })).toBeNull();
});

test('the sample needs no provider: first run reaches setup having made no provider call', async () => {
  const d = deps();
  const providerFor = vi.fn(async () => null);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={d} providerFor={providerFor} />);
  await agreeFirst(user);
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await user.click(await screen.findByRole('button', { name: /Law student/ }));
  await user.click(await screen.findByRole('button', { name: "I'm not sure" }));
  await user.click(await screen.findByRole('button', { name: 'Support takes the call and finance pays the credits' }));
  await user.click(await screen.findByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  expect(d.listAnthropicModels).not.toHaveBeenCalled();
  expect(d.listOllamaModels).not.toHaveBeenCalled();
  expect(d.check).not.toHaveBeenCalled();
});

test('with no provider the sample still completes and both doors say what is needed', async () => {
  const d = deps();
  const providerFor = vi.fn(async () => null);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={d} providerFor={providerFor} />);
  await agreeFirst(user);
  await user.click(await screen.findByRole('button', { name: 'Start' }));
  await user.click(await screen.findByRole('button', { name: /Law student/ }));
  await user.click(await screen.findByRole('button', { name: "I'm not sure" }));
  await user.click(await screen.findByRole('button', { name: 'Support takes the call and finance pays the credits' }));
  await user.click(await screen.findByRole('button', { name: 'Continue' }));
  // The sample is done and kept as done, with no provider set up.
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
  expect((await store.getSettings()).sampleDone).toBe(true);
  await user.click(screen.getByRole('button', { name: 'Set up later' }));
  await screen.findByRole('heading', { name: 'What would you like to work on?' });
  // Each door says what it needs, and the way to it is on screen.
  expect(await screen.findByText('Choose what powers the mentor to start a scenario.')).toBeInTheDocument();
  expect(screen.getByText('Choose what powers the mentor to bring your own.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Bring my own' })).toBeDisabled();
  await user.click(screen.getByRole('button', { name: 'Choose a provider' }));
  expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  expect(d.check).not.toHaveBeenCalled();
});

test('the "?" is offered only on screens with hints to bring back: the sample and Analyze', async () => {
  const user = userEvent.setup();
  const help = () => screen.queryByRole('button', { name: 'Help' });
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await screen.findByRole('button', { name: 'I agree' });
  expect(help()).toBeNull(); // the agreement
  await agreeFirst(user);
  await screen.findByRole('button', { name: 'Start' });
  expect(help()).toBeNull(); // Welcome
  await user.click(screen.getByRole('button', { name: 'Start' }));
  await screen.findByRole('heading', { name: 'Where are you starting from?' });
  expect(help()).toBeNull();
  await user.click(screen.getByRole('button', { name: /Law student/ }));
  await screen.findByRole('button', { name: 'Skip' });
  expect(help()).not.toBeNull(); // the sample
  await user.click(screen.getByRole('button', { name: 'Skip' }));
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
  expect(help()).toBeNull();
  await chooseOllama(user);
  await screen.findByRole('button', { name: 'Give me a scenario' });
  expect(help()).toBeNull(); // Home
  await user.click(screen.getByRole('button', { name: 'Give me a scenario' }));
  await screen.findByRole('heading', { name: /Frame/ });
  expect(help()).toBeNull();
  await user.click(screen.getByRole('button', { name: "I'm ready" }));
  await screen.findByRole('heading', { name: /Analyze/ });
  await waitFor(() => expect(help()).not.toBeNull());
});

test('the "?" is not offered on Advise or Reflect, which have no hints', async () => {
  const { nextPoint, openPoint, pressHelp } = await import('@/engine/analyse');
  const { startSession, toAnalyse } = await import('@/engine/session');
  const { toReflect } = await import('@/engine/advise');
  const s = content.scenario('friday-signature');
  let st = openPoint(toAnalyse(startSession(s, 'guided', 1, 'later'), 2), content, 3);
  for (let i = 0; i < s.points.length; i++) st = nextPoint(pressHelp(st, content, 'show', 4), content, 5);
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  for (const saved of [st, toReflect({ ...st, draft: 'Hi.', updatedAt: 9 }, 10)]) {
    await store.saveSession(saved);
    const user = userEvent.setup();
    const view = render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
    await user.click(await screen.findByRole('button', { name: /Pick up where you left off/ }));
    await screen.findByRole('button', { name: 'Done for now' });
    expect(screen.getByRole('img', { name: saved.stage === 'advise' ? 'Stage 3 of 4: Advise' : 'Stage 4 of 4: Reflect' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Help' })).toBeNull();
    view.unmount();
  }
});

test('after a reload, the key-again setup opens on the saved Anthropic model with focus in the key field; Change provider does not', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: 'claude-x' });
  const user = userEvent.setup();
  const d = deps();
  render(<App store={store} catalog={catalogOf(content)} deps={d} />);
  expect(await screen.findByText(KEY_AGAIN)).toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Anthropic' })).toBeChecked();
  expect(screen.getByRole('radio', { name: /claude-x/ })).toBeChecked();
  await waitFor(() => expect(screen.getByLabelText('Anthropic API key')).toHaveFocus());
  await user.keyboard('sk-again');
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  expect(d.check).toHaveBeenCalledWith({ provider: 'anthropic', key: 'sk-again', model: 'claude-x' });

  await user.click(screen.getByRole('button', { name: 'Change provider' }));
  await screen.findByRole('heading', { name: 'Choose what powers the mentor' });
  for (const r of screen.getAllByRole('radio')) expect(r).not.toBeChecked();
});

test('an unexpected rendering error shows a way out, not a blank page', async () => {
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  const broken = { ...content, allReviewed: () => { throw new Error('boom'); } };
  const onReload = vi.fn();
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(broken)} deps={deps()} onReload={onReload} />);
  const heading = await screen.findByRole('heading', { name: 'Something went wrong' });
  expect(heading).toHaveFocus();
  expect(screen.getByText('Reload the page to try again. Your saved sessions are kept.')).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Reload' }));
  expect(onReload).toHaveBeenCalledTimes(1);
  expect((await store.getSettings()).provider).toBe('ollama');
  quiet.mockRestore();
});

test('a saved session whose scenario no longer exists is ignored by Home and does not break the app', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  const { startSession } = await import('@/engine/session');
  const stale = { ...startSession(content.scenario('friday-signature'), 'guided', 1, 'stale'), scenarioId: 'retired-scenario', updatedAt: 99 };
  await store.saveSession(stale);
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  expect(await screen.findByText(content.scenario('friday-signature').ask.text)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Something went wrong' })).toBeNull();
});

test('through the app, a stored session the index accepts and only opening refuses is marked, and Home then offers the older one that opens', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
  const seed = content.scenario('friday-signature');
  // A written scenario on why-now's cost-of-moving, whose label now sits inside that criterion's nudge.
  const w = { ...writtenScenario('g-nudge-app'), title: 'Northwind wants the breach cap gone' };
  w.points[1] = { ...w.points[1], target: 'cost-of-moving' };
  const label = w.points[1].notices[0].label;
  const raw = rawTestContent();
  expect(loadContent(raw).check(w)).toEqual([]);
  type Card = { id: string; criteria: { id: string; nudge: string }[] };
  const changed = {
    ...raw,
    cards: raw.cards.map((c) => {
      const card = c as unknown as Card;
      if (card.id !== 'why-now') return c;
      return { ...card, criteria: card.criteria.map((x) => (x.id === 'cost-of-moving' ? { ...x, nudge: `${x.nudge} ${label}.` } : x)) };
    }),
  };
  const { catalog } = catalogFromRaw(changed);
  // The index accepts it, so Home offers it; only the loaded cards' check refuses it.
  expect(catalog.check(w)).toEqual([]);
  expect(loadContent(changed).check(w)).not.toEqual([]);
  await store.saveScenario(w);
  await store.saveSession(startSession(seed, 'guided', 5, 'older'));
  const newest = startSession(w, 'guided', 10, 'newest');
  await store.saveSession(newest);

  const user = userEvent.setup();
  render(<App store={store} catalog={catalog} deps={deps()} />);
  const pick = await screen.findByRole('button', { name: /Pick up where you left off/ });
  expect(pick).toHaveTextContent(w.title);
  await user.click(pick);
  expect(await screen.findByText('This session could not be found.')).toBeInTheDocument();
  const back = screen.getByRole('button', { name: 'Back to Home' });
  await waitFor(() => expect(back).toHaveFocus());
  await waitFor(async () => expect((await store.getSession<SessionState>('newest'))?.cannotOpen).toBe(true));
  expect(await store.getSession('newest')).toEqual({ ...newest, cannotOpen: true });
  await user.click(back);
  const next = await screen.findByRole('button', { name: /Pick up where you left off/ });
  expect(next).toHaveTextContent(seed.title);
  expect(next).not.toHaveTextContent(w.title);
  await user.click(next);
  expect(await screen.findByRole('button', { name: 'Done for now' })).toBeInTheDocument();
  expect(screen.getByText(`Scenario: ${seed.title}`)).toBeInTheDocument();
});

describe('Bring my own', () => {
  const NOTICE_LOCAL = 'This model runs in Ollama on this computer. What you type is sent to Ollama here.';
  const NOTICE_CLOUD = /This model runs in Ollama's cloud\./;
  // Long enough to be read (OWN_READ_MIN_WORDS) after the on-device replacements; its second sentence adds no name, number or date.
  const SITUATION =
    'Our reseller, Brightwell Systems Inc, wants $2.4 million back, and I need to decide what to ask first. ' +
    'The reseller says the product did not do what was promised, and our sales team does not agree with that.';

  test('Home opens the paste screen; nothing is sent from it, and Cancel goes Home', async () => {
    await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
    const user = userEvent.setup();
    const sendSpy = vi.fn();
    const provider = new ScriptedProvider([]);
    provider.structured = sendSpy as never;
    provider.text = sendSpy as never;
    render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => provider} />);
    await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
    expect(await screen.findByRole('heading', { name: 'Bring your own' })).toBeInTheDocument();
    await user.click(screen.getByRole('textbox'));
    await user.paste(SITUATION);
    expect(sendSpy).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
    expect(sendSpy).not.toHaveBeenCalled();
  });

  test('a local Ollama model gets the local notice and a cloud one the cloud notice, from the tag list alone', async () => {
    await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
    const user = userEvent.setup();
    const d = deps();
    const withModels = (remote: boolean) => ({
      ...d,
      listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b', remote }] }) as CallResult<ModelInfo[]>),
    });
    const go = async (dd: SetupDeps) => {
      const { unmount } = render(<App store={store} catalog={catalogOf(content)} deps={dd} providerFor={async () => Object.assign(new ScriptedProvider([]), { id: 'ollama', model: 'qwen3:14b' }) as unknown as Provider} />);
      await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
      await screen.findByRole('heading', { name: 'Bring your own' });
      return unmount;
    };
    let unmount = await go(withModels(false));
    expect(await screen.findByText(NOTICE_LOCAL)).toBeInTheDocument();
    unmount();
    unmount = await go(withModels(true));
    expect(await screen.findByText(NOTICE_CLOUD)).toBeInTheDocument();
    unmount();
  });

  const homeWith = async (providerFor: () => Promise<Provider | null>) => {
    await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
    const user = userEvent.setup();
    render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
    await screen.findByRole('heading', { name: 'What would you like to work on?' });
    return user;
  };

  test('pressing the door when the provider is gone by then opens setup, not the paste screen', async () => {
    let gone = false;
    const user = await homeWith(async () => (gone ? null : new ScriptedProvider([])));
    const door = await screen.findByRole('button', { name: 'Bring my own' });
    await waitFor(() => expect(door).toBeEnabled());
    gone = true;
    await user.click(door);
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bring your own' })).toBeNull();
  });

  test('pressing the door when the provider lookup throws stays on Home and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let broken = false;
    const user = await homeWith(async () => {
      if (broken) throw new Error('lookup failed');
      return new ScriptedProvider([]);
    });
    const door = await screen.findByRole('button', { name: 'Bring my own' });
    await waitFor(() => expect(door).toBeEnabled());
    broken = true;
    await user.click(door);
    expect(await screen.findByText("Bring my own couldn't be opened. Try again.")).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Bring your own' })).toBeNull();
    warn.mockRestore();
  });

  /** A reading the device accepts for a text with no capital, number or date of its own to restate. */
  const READ_REPLY = {
    thin: false,
    title: 'A reseller wants money back',
    restated: 'A reseller wants money back, and the lawyer must decide what to ask first.',
    stated: ['The reseller wants money back.'],
    counsel: [{ word: 'why', question: 'Why does the reseller want it back?', why: 'The reason shapes what can be offered.' }],
    audience: 'business colleague',
    sizing: { stakes: 2, complexity: 1, reversibility: 1, time: 1 },
    hypothetical: 'The reseller has already stopped paying.',
    cards: [{ id: 'who-else-is-affected', why: 'Others live with the refund.' }],
  };
  /** A provider whose only reading is `reply`, and the requests it was sent. */
  const reading = (reply: unknown) => {
    const p = new ScriptedProvider([{ purpose: 'read_own', reply }]);
    const requests: { user: string; signal?: AbortSignal }[] = [];
    const structured = p.structured.bind(p);
    p.structured = ((r: { user: string; signal?: AbortSignal }) => {
      requests.push(r);
      return structured(r as never);
    }) as never;
    return { provider: p, requests };
  };
  const toPaste = async (p: Provider) => {
    await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
    const user = userEvent.setup();
    render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async () => p} />);
    await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
    await user.click(await screen.findByRole('textbox'));
    return user;
  };
  /** The notice shown before anything is sent, or null. */
  const noticeNow = () => screen.queryByRole('dialog', { name: 'Before you send this' });
  /** Send on the paste screen, then Send on the notice it opens. */
  const sendIt = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Before you send this' })).getByRole('button', { name: 'Send' }));
  };
  /** Long enough for a while: what has not been sent by then is not going to be. */
  const aWhile = () => new Promise((r) => setTimeout(r, 30));

  /** Every text the provider was sent, system and user, joined. */
  const everything = (requests: { system?: string; user: string }[]) => requests.map((r) => `${r.system ?? ''}\n${r.user}`).join('\n');
  const PRIVATE = `${SITUATION} Priya Raman is their counsel; write to priya.raman@example.com.`;

  describe('the notice before anything is sent', () => {
    test('no request leaves before Send on the notice', async () => {
      const fetchSpy = vi.fn(async () => new Response('{}'));
      vi.stubGlobal('fetch', fetchSpy);
      const { provider, requests } = reading({ hang: true });
      const scripted = provider as ScriptedProvider;
      const user = await toPaste(provider);
      await user.paste(PRIVATE);
      await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
      // Whichever comes first, the notice or a request: then nothing may have gone.
      await waitFor(() => expect(noticeNow() !== null || scripted.calls.length > 0).toBe(true), { timeout: 5000 });
      await aWhile();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(scripted.calls).toEqual([]);
      expect(requests).toEqual([]);
      const dialog = await screen.findByRole('dialog', { name: 'Before you send this' });
      await user.click(within(dialog).getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(scripted.calls).toHaveLength(1));
      expect(scripted.calls[0].purpose).toBe('read_own');
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    test('Go back leaves no request and the text as typed', async () => {
      const fetchSpy = vi.fn(async () => new Response('{}'));
      vi.stubGlobal('fetch', fetchSpy);
      const { provider, requests } = reading({ hang: true });
      const user = await toPaste(provider);
      const typed = `  ${PRIVATE}\n\nDana Ortiz is ours.\n`;
      await user.paste(typed);
      await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
      await user.click(within(await screen.findByRole('dialog', { name: 'Before you send this' })).getByRole('button', { name: 'Go back' }));
      expect(noticeNow()).toBeNull();
      expect(screen.getByRole('textbox')).toHaveValue(typed);
      expect(screen.getByRole('button', { name: 'Send to the mentor' })).toHaveFocus();
      await aWhile();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect((provider as ScriptedProvider).calls).toEqual([]);
      expect(requests).toEqual([]);
    });

    test('the notice appears on the second and third send of one session as on the first', async () => {
      const p = new ScriptedProvider([1, 2, 3].map(() => ({ purpose: 'read_own' as const, reply: READ_REPLY })));
      const user = await toPaste(p);
      await user.paste(PRIVATE);
      for (let n = 1; n <= 3; n++) {
        await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
        const dialog = await screen.findByRole('dialog', { name: 'Before you send this' });
        await aWhile();
        // Nothing of this send has gone yet: only the readings of the sends already confirmed.
        expect(p.calls).toHaveLength(n - 1);
        await user.click(within(dialog).getByRole('button', { name: 'Send' }));
        await screen.findByRole('button', { name: "That's right" });
        expect(p.calls).toHaveLength(n);
        await user.click(screen.getByRole('button', { name: 'Not quite, let me fix it' }));
        expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
      }
    });

    test('the notice is shown again on every send, including after "Not quite, let me fix it"', async () => {
      const p = new ScriptedProvider([1, 2].map(() => ({ purpose: 'read_own' as const, reply: READ_REPLY })));
      const user = await toPaste(p);
      await user.paste(PRIVATE);
      const press = async () => {
        await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
        return screen.findByRole('dialog', { name: 'Before you send this' });
      };
      // Go back, then Send again: asked again.
      await user.click(within(await press()).getByRole('button', { name: 'Go back' }));
      await user.click(within(await press()).getByRole('button', { name: 'Send' }));
      await screen.findByRole('button', { name: "That's right" });
      expect(p.calls).toHaveLength(1);
      // Not quite, then Send: asked again, and nothing goes until it is answered.
      await user.click(screen.getByRole('button', { name: 'Not quite, let me fix it' }));
      await user.type(await screen.findByRole('textbox'), ' More.');
      const again = await press();
      await aWhile();
      expect(p.calls).toHaveLength(1);
      await user.click(within(again).getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(p.calls).toHaveLength(2));
      expect(p.calls[1].user).toContain(`${PRIVATE} More.`);
    });

    test('after "Not quite" no confirmed text is held, and the next send is the text as edited, through the notice', async () => {
      // By type: the paste step holds no confirmed text, reading or vocabulary; only a step after the notice does.
      const at = { name: 'own', raw: 'typed', provider: new ScriptedProvider([]), remote: null, key: 1 } as const;
      const paste: OwnScreen = { ...at, step: 'paste' };
      // @ts-expect-error a paste step cannot hold a confirmed text
      const holding: OwnScreen = { ...at, step: 'paste', text: asConfirmed('typed') };
      const reading: OwnScreen = { ...at, step: 'reading', text: asConfirmed('typed') };
      // @ts-expect-error the reading step holds only a confirmed text
      const unconfirmed: OwnScreen = { ...at, step: 'reading', text: 'typed' };
      expect([paste, holding, reading, unconfirmed]).toHaveLength(4);

      const p = new ScriptedProvider([1, 2].map(() => ({ purpose: 'read_own' as const, reply: READ_REPLY })));
      const user = await toPaste(p);
      await user.paste(PRIVATE);
      await sendIt(user);
      await screen.findByRole('button', { name: "That's right" });
      await user.click(screen.getByRole('button', { name: 'Not quite, let me fix it' }));
      const box = await screen.findByRole('textbox');
      await user.clear(box);
      await user.click(box);
      await user.paste(`${SITUATION} Dana Ortiz is ours.`);
      await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
      const dialog = await screen.findByRole('dialog', { name: 'Before you send this' });
      await aWhile();
      expect(p.calls).toHaveLength(1);
      await user.click(within(dialog).getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(p.calls).toHaveLength(2));
      expect(p.calls[1].user).toContain(`${SITUATION} Dana Ortiz is ours.`);
      expect(p.calls[1].user).not.toContain('Priya');
    });

    test('the provider the notice names is the one the request goes to', async () => {
      await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
      const as = (p: ScriptedProvider, id: Provider['id'], model: string) => Object.assign(p, { id, model }) as unknown as ScriptedProvider & Provider;
      const ollama = as(new ScriptedProvider([{ purpose: 'read_own', reply: { hang: true } }]), 'ollama', 'qwen3:14b');
      const anthropic = as(new ScriptedProvider([{ purpose: 'read_own', reply: { hang: true } }]), 'anthropic', 'claude-x');
      const user = userEvent.setup();
      render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={async (s) => ((await s.getSettings()).provider === 'anthropic' ? anthropic : ollama)} />);
      await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
      await user.click(await screen.findByRole('textbox'));
      await user.paste(PRIVATE);
      await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
      const dialog = await screen.findByRole('dialog', { name: 'Before you send this' });
      expect(dialog).toHaveAccessibleDescription(
        'Everything you enter here will be sent to Ollama, under the terms you have in place with them. It is your responsibility to check their terms and decide whether they meet your requirements.',
      );
      // The saved provider changes behind the notice (another tab): the send goes where the notice said, and only there.
      await store.saveSettings({ provider: 'anthropic', model: 'claude-x' });
      await user.click(within(dialog).getByRole('button', { name: 'Send' }));
      await waitFor(() => expect(ollama.calls).toHaveLength(1));
      await aWhile();
      expect(anthropic.calls).toEqual([]);
      expect(ollama.calls[0].user).toContain(PRIVATE);
    });
  });

  test('Send on the notice starts the reading with the text as typed, and focus never rests on the page', async () => {
    const { provider, requests } = reading({ hang: true });
    const user = await toPaste(provider);
    await user.paste(`${SITUATION} Priya Raman is their counsel.`);
    await user.click(screen.getByRole('button', { name: 'Send to the mentor' }));
    const confirmIt = within(await screen.findByRole('dialog', { name: 'Before you send this' })).getByRole('button', { name: 'Send' });
    confirmIt.focus();
    const watch = focusWatch();
    await user.keyboard('{Enter}');
    expect(within(await screen.findByRole('status')).getByText('The mentor is reading…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    watch.stop();
    expect(watch.lost).toEqual([]);
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(requests[0].user).toContain(`${SITUATION} Priya Raman is their counsel.`);
    expect(everything(requests)).not.toContain('Name A');
  });

  test('a text over the limit is shown on the reading screen cut where the request cut it', async () => {
    const { provider, requests } = reading(READ_REPLY);
    const user = await toPaste(provider);
    const long = `${SITUATION} `.repeat(Math.ceil(OWN_TEXT_MAX / SITUATION.length) + 2);
    expect(long.length).toBeGreaterThan(OWN_TEXT_MAX);
    await user.paste(long);
    await sendIt(user);
    const box = await screen.findByRole('region', { name: 'Your text, as sent' });
    expect(requests).toHaveLength(1);
    expect(requests[0].user).toBe(`SCENARIO\n${long.slice(0, OWN_TEXT_MAX)}`);
    expect(box.textContent).toBe(long.slice(0, OWN_TEXT_MAX));
    expect(box.textContent).toHaveLength(OWN_TEXT_MAX);
    // Nothing on this screen says it was cut: the paste screen's own line said so.
    expect(screen.queryByText(/first 3,000 characters/)).toBeNull();
  });

  test('going back from the too-thin view, the paste screen still holds the text as typed', async () => {
    const { provider, requests } = reading({ ...READ_REPLY, thin: true });
    const user = await toPaste(provider);
    // Long enough in words to send, thin in the mentor's reading: the scripted reply says so.
    const typed = `  ${SITUATION}\n\nOne more line.\n`;
    await user.paste(typed);
    await sendIt(user);
    await screen.findByRole('button', { name: 'Back to your text' });
    expect(requests).toHaveLength(1);
    expect(screen.queryByRole('region', { name: 'Your text, as sent' })).toBeNull();
    expect(document.body.textContent).not.toContain('Brightwell');
    await user.click(screen.getByRole('button', { name: 'Back to your text' }));
    expect(await screen.findByRole('textbox')).toHaveValue(typed);
  });

  test('Not quite returns to the text, which is as the learner left it', async () => {
    const { provider } = reading(READ_REPLY);
    const user = await toPaste(provider);
    const raw = `${SITUATION} Priya Raman is their counsel. Dana Ortiz is ours.\n`;
    await user.paste(raw);
    await sendIt(user);
    expect(await screen.findByText(READ_REPLY.restated)).toBeInTheDocument();
    expect(screen.getByText('Written by an AI model from your text. Check it before you go on.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Not quite, let me fix it' }));
    expect(await screen.findByRole('textbox')).toHaveValue(raw);
    expect(noticeNow()).toBeNull();
  });

  test('cancelling while the mentor reads leaves nothing behind', async () => {
    const { provider, requests } = reading({ hang: true });
    const user = await toPaste(provider);
    await user.paste(SITUATION);
    await sendIt(user);
    await waitFor(() => expect(requests).toHaveLength(1));
    const watch = focusWatch();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(requests[0].signal?.aborted).toBe(true);
    expect(await screen.findByRole('textbox')).toHaveValue(SITUATION);
    watch.stop();
    expect(watch.lost).toEqual([]);
    expect(await store.allScenarios()).toEqual([]);
    expect(await store.unfinishedSessions()).toEqual([]);
    expect(await store.finishedSessions()).toEqual([]);
  });

  test('Change provider after a reading that could not be used keeps the text and choices, names the new destination, and sends nothing until Send', async () => {
    await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
    const nonsense = { purpose: 'read_own' as const, reply: { nonsense: true } };
    const as = (p: ScriptedProvider, model: string) => Object.assign(p, { id: 'ollama', model }) as unknown as ScriptedProvider & Provider;
    const first = as(new ScriptedProvider([nonsense, nonsense, nonsense]), 'qwen3:14b');
    const second = as(new ScriptedProvider([{ purpose: 'read_own', reply: { hang: true } }]), 'llama3:8b');
    const d: SetupDeps = {
      ...deps(),
      listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }, { id: 'llama3:8b', name: 'llama3:8b' }] }) as CallResult<ModelInfo[]>),
    };
    const user = userEvent.setup();
    render(<App store={store} catalog={catalogOf(content)} deps={d} providerFor={async (s) => ((await s.getSettings()).model === 'llama3:8b' ? second : first)} />);
    await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
    await user.click(await screen.findByRole('textbox'));
    await user.paste(PRIVATE);
    await sendIt(user);
    expect(await screen.findByRole('alert')).toHaveTextContent('The mentor could not read that in a form this app can use. Try again, or choose a different model.');
    expect(first.calls).toHaveLength(3);

    await user.click(screen.getByRole('button', { name: 'Change provider' }));
    await user.click(await screen.findByRole('radio', { name: 'Ollama' }));
    await user.click(await screen.findByRole('radio', { name: /llama3:8b/ }));
    await user.click(screen.getByRole('button', { name: 'Test and save' }));
    expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
    expect(screen.getByText('This text will be sent to Ollama, model llama3:8b.')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 30));
    expect(first.calls).toHaveLength(3);
    expect(second.calls).toHaveLength(0);

    await sendIt(user);
    await waitFor(() => expect(second.calls).toHaveLength(1));
    expect(first.calls).toHaveLength(3);
  });

  describe('typed but not sent, the text survives Change provider from the paste step', () => {
    const setupFrom = async () => {
      await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
      const as = (p: ScriptedProvider, model: string) => Object.assign(p, { id: 'ollama', model }) as unknown as ScriptedProvider & Provider;
      const first = as(new ScriptedProvider([]), 'qwen3:14b');
      const second = as(new ScriptedProvider([]), 'llama3:8b');
      const d: SetupDeps = {
        ...deps(),
        listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }, { id: 'llama3:8b', name: 'llama3:8b' }] }) as CallResult<ModelInfo[]>),
      };
      const user = userEvent.setup();
      render(<App store={store} catalog={catalogOf(content)} deps={d} providerFor={async (s) => ((await s.getSettings()).model === 'llama3:8b' ? second : first)} />);
      await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
      await user.click(await screen.findByRole('textbox'));
      await user.paste(PRIVATE);
      await user.click(screen.getByRole('button', { name: 'Change provider' }));
      return { user, first, second };
    };
    const asLeft = async () => {
      expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
    };
    test('saving another provider comes back to the same text and choices, on the new destination, and calls no provider', async () => {
      const { user, first, second } = await setupFrom();
      await user.click(await screen.findByRole('radio', { name: 'Ollama' }));
      await user.click(await screen.findByRole('radio', { name: /llama3:8b/ }));
      await user.click(screen.getByRole('button', { name: 'Test and save' }));
      await asLeft();
      expect(screen.getByText('This text will be sent to Ollama, model llama3:8b.')).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 30));
      expect(first.calls).toHaveLength(0);
      expect(second.calls).toHaveLength(0);
    });
    test('cancelling setup comes back to the same text and choices, and calls no provider', async () => {
      const { user, first, second } = await setupFrom();
      await user.click(await screen.findByRole('button', { name: 'Cancel' }));
      await asLeft();
      expect(screen.getByText('This text will be sent to Ollama, model qwen3:14b.')).toBeInTheDocument();
      await new Promise((r) => setTimeout(r, 30));
      expect(first.calls).toHaveLength(0);
      expect(second.calls).toHaveLength(0);
    });
  });

  test('cancelling Change provider from the own screens goes back to the text as it was, and sends nothing', async () => {
    const { provider, requests } = reading(READ_REPLY);
    const user = await toPaste(provider);
    await user.paste(PRIVATE);
    await sendIt(user);
    await screen.findByRole('button', { name: "That's right" });
    expect(requests).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Change provider' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
    await new Promise((r) => setTimeout(r, 30));
    expect(requests).toHaveLength(1);
  });

  /** A plan the device accepts for READ_REPLY: the reading chose one card, so one point. */
  const PLAN_REPLY = { p1: { question: 'Who will deal with the fallout if the reseller gets its money back?', label: 'Named those who live with the refund' } };
  /** A provider that reads with READ_REPLY and then plans with `plans`, recording every structured request. */
  const readingThenPlan = (...plans: unknown[]) => {
    const p = new ScriptedProvider([{ purpose: 'read_own', reply: READ_REPLY }, ...plans.map((reply) => ({ purpose: 'plan_own' as const, reply }))]);
    const requests: { purpose: string; system: string; user: string; signal?: AbortSignal; maxTokens: number }[] = [];
    const structured = p.structured.bind(p);
    p.structured = ((r: (typeof requests)[number]) => {
      requests.push(r);
      return structured(r as never);
    }) as never;
    return { provider: p, requests };
  };
  const toReadingOf = async (p: Provider, text = PRIVATE) => {
    const user = await toPaste(p);
    await user.paste(text);
    await sendIt(user);
    await screen.findByRole('button', { name: "That's right" });
    return { user };
  };

  test("That's right plans the session from the reading and opens it in Frame, with no colleague; the scenario keeps the text as sent", async () => {
    const { provider, requests } = readingThenPlan(PLAN_REPLY);
    const { user } = await toReadingOf(provider);
    const watch = focusWatch();
    await user.click(screen.getByRole('button', { name: "That's right" }));
    expect(await screen.findByRole('heading', { name: 'Frame: decide what to ask' })).toBeInTheDocument();
    watch.stop();
    expect(watch.lost).toEqual([]);
    expect(screen.getByText(READ_REPLY.restated)).toBeInTheDocument();
    expect(screen.getByText("The mentor's questions and reading here were written by an AI model from your text. No expert has reviewed them, and nothing here is legal advice.")).toBeInTheDocument();
    expect(document.querySelector('[data-speaker="colleague"]')).toBeNull();
    expect(requests.map((r) => r.purpose)).toEqual(['read_own', 'plan_own']);
    expect(requests[1].maxTokens).toBe(500);

    const scenarios = await store.allScenarios<{ source: string; own: { text: string }; points: { question: string }[] }>();
    expect(scenarios).toHaveLength(1);
    expect(scenarios[0].source).toBe('own');
    // The stored text is the text as sent, which is the text as typed.
    expect(scenarios[0].own.text).toBe(PRIVATE);
    expect(scenarios[0].points.map((x) => x.question)).toEqual([PLAN_REPLY.p1.question]);
    const sessions = await store.unfinishedSessions<SessionState>();
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ stage: 'frame', plan: [{ habit: 'who-else-is-affected' }] });
  });

  test('a plan that fails after two re-asks stores nothing and starts no session', async () => {
    const inside = { p1: { question: 'Who would have named those who live with the refund?', label: 'Named those who live with the refund' } };
    const { provider, requests } = readingThenPlan(inside, inside, inside, { hang: true });
    const { user } = await toReadingOf(provider);
    await user.click(screen.getByRole('button', { name: "That's right" }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The mentor could not read that in a form this app can use. Try again, or choose a different model.');
    expect(screen.queryByText(/Our recommendation is about capability only/)).toBeNull();
    expect(requests.filter((r) => r.purpose === 'plan_own')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
    expect(await store.allScenarios()).toEqual([]);
    expect(await store.unfinishedSessions()).toEqual([]);
    // Try again writes the plan again; Cancel aborts it and goes back to the text, with nothing stored.
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(requests.filter((r) => r.purpose === 'plan_own')).toHaveLength(4));
    expect(within(screen.getByRole('status')).getByText('The mentor is reading…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(requests.at(-1)!.signal?.aborted).toBe(true);
    expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
    expect(await store.allScenarios()).toEqual([]);
    expect(await store.unfinishedSessions()).toEqual([]);
  });

  test('leaving while the plan is written aborts it and stores nothing', async () => {
    const { provider, requests } = readingThenPlan({ hang: true });
    const { user } = await toReadingOf(provider);
    await user.click(screen.getByRole('button', { name: "That's right" }));
    await waitFor(() => expect(requests).toHaveLength(2));
    await user.click(screen.getByRole('button', { name: 'Change provider' }));
    expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    expect(requests[1].signal?.aborted).toBe(true);
    await new Promise((r) => setTimeout(r, 30));
    expect(await store.allScenarios()).toEqual([]);
    expect(await store.unfinishedSessions()).toEqual([]);
  });

  test('once the save has begun, Cancel does nothing and a learner who leaves finds the session on Home', async () => {
    const { provider } = readingThenPlan(PLAN_REPLY);
    let release!: () => void;
    const gate = new Promise<void>((ok) => (release = ok));
    const save = store.saveScenario.bind(store);
    store.saveScenario = (async (s: { id: string }) => {
      await gate;
      return save(s);
    }) as Store['saveScenario'];
    const { user } = await toReadingOf(provider);
    await user.click(screen.getByRole('button', { name: "That's right" }));
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(cancel).toBeDisabled());
    expect(screen.getByRole('status')).toHaveFocus();
    await user.click(cancel);
    expect(screen.queryByRole('textbox')).toBeNull();
    // Leaving now keeps the work.
    await user.click(screen.getByRole('button', { name: 'Change provider' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
    release();
    expect(await screen.findByText(/Pick up where you left off/)).toBeInTheDocument();
    expect(await store.allScenarios()).toHaveLength(1);
    expect(await store.unfinishedSessions()).toHaveLength(1);
    // Nothing navigated: the learner is still on Home.
    expect(screen.getByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
  });

  describe('what was typed on the paste step is forgotten when the own flow ends, and kept while it is open', () => {
    test('Cancel to Home forgets it', async () => {
      const user = await toPaste(reading({ hang: true }).provider);
      await user.paste(PRIVATE);
      expect(typedNow()?.raw).toBe(PRIVATE);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(await screen.findByRole('heading', { name: 'What would you like to work on?' })).toBeInTheDocument();
      expect(typedNow()).toBeNull();
    });

    test('the session opening forgets it', async () => {
      const { provider } = readingThenPlan(PLAN_REPLY);
      const { user } = await toReadingOf(provider);
      expect(typedNow()?.raw).toBe(PRIVATE);
      await user.click(screen.getByRole('button', { name: "That's right" }));
      expect(await screen.findByRole('heading', { name: 'Frame: decide what to ask' })).toBeInTheDocument();
      expect(typedNow()).toBeNull();
    });

    test('Not quite and Change provider still bring it back while the flow is open', async () => {
      const { provider } = readingThenPlan(PLAN_REPLY);
      const { user } = await toReadingOf(provider);
      await user.click(screen.getByRole('button', { name: 'Not quite, let me fix it' }));
      expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
      await user.type(screen.getByRole('textbox'), ' More.');
      await waitFor(() => expect(typedNow()?.raw).toBe(`${PRIVATE} More.`));
      await user.click(screen.getByRole('button', { name: 'Change provider' }));
      // Setup is outside the own flow; setup's way back carries the text.
      expect(await screen.findByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(await screen.findByRole('textbox')).toHaveValue(`${PRIVATE} More.`);
    });
  });

  test('a plan the cards cannot support stops after one call and says so, with no capability note', async () => {
    const raw = rawTestContent();
    const card = raw.cards.find((c) => (c as { id: string }).id === 'who-else-is-affected') as { criteria: { id: string; statement: string }[] };
    card.criteria.find((c) => c.id === 'after-the-sale')!.statement = 'Names the teams who deal with the consequences. '.repeat(60);
    const { provider, requests } = readingThenPlan(PLAN_REPLY, PLAN_REPLY, PLAN_REPLY);
    await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'qwen3:14b' });
    const user = userEvent.setup();
    render(<App store={store} catalog={catalogOf(loadContent(raw))} deps={deps()} providerFor={async () => provider} />);
    await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
    await user.click(await screen.findByRole('textbox'));
    await user.paste(PRIVATE);
    await sendIt(user);
    await user.click(await screen.findByRole('button', { name: "That's right" }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This scenario could not be planned from the cards as they are. Nothing more was sent.');
    expect(requests.filter((r) => r.purpose === 'plan_own')).toHaveLength(1);
    expect(screen.queryByText(/Our recommendation is about capability only/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back to your text' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to your text' }));
    expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
    expect(requests.filter((r) => r.purpose === 'plan_own')).toHaveLength(1);
    expect(await store.allScenarios()).toEqual([]);
  });

  describe('a scenario saved without its session is removed when the planning screen is left (ruling T26-d)', () => {
    const failSessionSave = () => {
      const saveSession = store.saveSession.bind(store);
      let failOnce = true;
      store.saveSession = (async (s: Parameters<Store['saveSession']>[0]) => {
        if (failOnce) {
          failOnce = false;
          throw new Error('quota');
        }
        return saveSession(s);
      }) as Store['saveSession'];
    };

    test('Cancel removes it', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { provider } = readingThenPlan(PLAN_REPLY);
      failSessionSave();
      const { user } = await toReadingOf(provider);
      await user.click(screen.getByRole('button', { name: "That's right" }));
      expect(await screen.findByRole('alert')).toHaveTextContent('The new scenario could not be saved in this browser. Try again.');
      expect(await store.allScenarios()).toHaveLength(1);
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
      await waitFor(async () => expect(await store.allScenarios()).toEqual([]));
      expect(await store.unfinishedSessions()).toEqual([]);
      warn.mockRestore();
    });

    test('leaving another way (Change provider) removes it too', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { provider } = readingThenPlan(PLAN_REPLY);
      failSessionSave();
      const { user } = await toReadingOf(provider);
      await user.click(screen.getByRole('button', { name: "That's right" }));
      await screen.findByRole('alert');
      await user.click(screen.getByRole('button', { name: 'Change provider' }));
      expect(await screen.findByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
      await waitFor(async () => expect(await store.allScenarios()).toEqual([]));
      warn.mockRestore();
    });

    test('a delete that fails is said in the console, and the learner still leaves', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { provider } = readingThenPlan(PLAN_REPLY);
      failSessionSave();
      store.deleteScenario = (async () => {
        throw new Error('locked');
      }) as Store['deleteScenario'];
      const { user } = await toReadingOf(provider);
      await user.click(screen.getByRole('button', { name: "That's right" }));
      await screen.findByRole('alert');
      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(await screen.findByRole('textbox')).toHaveValue(PRIVATE);
      await waitFor(() => expect(warn).toHaveBeenCalledWith('Could not remove the scenario saved without its session.', expect.any(Error)));
      warn.mockRestore();
    });
  });

  test('after a failed session save, Try again saves again and makes no call', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { provider, requests } = readingThenPlan(PLAN_REPLY, PLAN_REPLY);
    const saveSession = store.saveSession.bind(store);
    let failOnce = true;
    store.saveSession = (async (s: Parameters<Store['saveSession']>[0]) => {
      if (failOnce) {
        failOnce = false;
        throw new Error('quota');
      }
      return saveSession(s);
    }) as Store['saveSession'];
    const { user } = await toReadingOf(provider);
    await user.click(screen.getByRole('button', { name: "That's right" }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The new scenario could not be saved in this browser. Try again.');
    const scenarioIds = (await store.allScenarios<{ id: string }>()).map((s) => s.id);
    expect(scenarioIds).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Frame: decide what to ask' })).toBeInTheDocument();
    expect(requests.filter((r) => r.purpose === 'plan_own')).toHaveLength(1);
    expect((await store.allScenarios<{ id: string }>()).map((s) => s.id)).toEqual(scenarioIds);
    expect(await store.unfinishedSessions()).toHaveLength(1);
    warn.mockRestore();
  });
});
