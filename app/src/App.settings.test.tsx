// Settings reached through the app: from the header, back to where it was opened, a level or provider changed while a
// session is unfinished, and an erase that starts the app again from Welcome.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { TERMS_VERSION } from '@/engine/sample';
import { startSession, SUGGESTION_COUNT, type SessionState } from '@/engine/session';
import type { SetupDeps } from '@/provider/current';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { forgetKeys, getKey, SEALED_KEY_ITEM, setKey } from '@/store/keys';
import { sealKey } from '@/store/vault';
import { FORGET_STORED_KEY, PASSPHRASE_AGAIN_LABEL, PASSPHRASE_FAILED, PASSPHRASE_LABEL, STORED_KEY_STEP } from '@/ui/copy-batch-9';
import { testContent } from '@/test-content';
import { LEVEL_GROUP, MENTOR_IN_USE } from '@/ui/copy-batch-1';
import { forgetTyped } from '@/ui/own/typed';
import { generatedLine } from '@/ui/session/parts';
import App from './App';

const content = testContent();
const firstRunDone = { termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true } as const;
const HOME = 'What would you like to work on?';
const KEY_AGAIN = 'Enter your Anthropic key again to continue. It is kept in memory only.';

const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [{ id: 'claude-x', name: 'Claude X' }] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'model-b', name: 'model-b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

/** The provider the stored settings name, built afresh each time it is asked for; every call it is asked to make, by model. */
function providers() {
  const calls: Record<string, string[]> = {};
  const providerFor = async (s: Store): Promise<Provider | null> => {
    const { provider, model } = await s.getSettings();
    if (provider !== 'ollama' || !model) return null;
    const scripted = new ScriptedProvider([], { onCall: (c) => (calls[model] ??= []).push(c.purpose) });
    return { id: 'ollama', model, listModels: () => scripted.listModels(), structured: (r) => scripted.structured(r), text: (r) => scripted.text(r) };
  };
  return { calls, providerFor };
}

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
  forgetTyped();
});

const settingsButton = () => within(screen.getByRole('banner')).getByRole('button', { name: 'Settings' });
const suggestions = () => within(screen.getByRole('group', { name: 'Suggested questions' })).getAllByRole('button');

test('the header opens Settings from Home, and Back returns to Home', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'model-a' });
  const { providerFor } = providers();
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
  await screen.findByRole('heading', { name: HOME });
  await user.click(settingsButton());
  expect(await screen.findByRole('heading', { name: 'Settings' })).toHaveFocus();
  expect(screen.getByText(MENTOR_IN_USE('Ollama', 'model-a'))).toBeInTheDocument();
  // Settings does not offer itself.
  expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Settings' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: HOME })).toHaveFocus();
});

test.each(['header', 'Mentor section'] as const)(
  "on Settings, Change provider in the %s asks for the key again with the saved model chosen, and Cancel comes back to Settings",
  async (where) => {
    // Anthropic saved, its key gone (a reload): no provider is usable.
    await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: 'claude-x' });
    const { providerFor } = providers();
    const user = userEvent.setup();
    render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
    // The app opens on setup first; Cancel goes Home.
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await screen.findByRole('heading', { name: HOME });
    await user.click(settingsButton());
    await screen.findByRole('heading', { name: 'Settings' });
    const scope = where === 'header' ? within(screen.getByRole('banner')) : within(screen.getByRole('region', { name: 'Mentor' }));
    await user.click(scope.getByRole('button', { name: 'Change provider' }));
    expect(await screen.findByText(KEY_AGAIN)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Anthropic' })).toBeChecked();
    expect(screen.getByLabelText('Anthropic API key')).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'Settings' })).toHaveFocus();
  },
);

// ---- A new tab with the key stored (M4 Task 4b) ----

const STORED = 'sk-ant-test-not-a-real-key';
/** Anthropic saved and its key remembered on this device (sealed); this tab has no key in memory. */
async function storedKeyTab() {
  await store.saveSettings({ ...firstRunDone, provider: 'anthropic', model: 'claude-x' });
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(await sealKey(STORED, 'the passphrase')));
}
/** Usable once the key is in memory, as the real lookup is (provider/current.ts); no call is made. */
const anthropicWhenKeyed = async (s: Store): Promise<Provider | null> => {
  const { model } = await s.getSettings();
  if (!model || !getKey('anthropic')) return null;
  const scripted = new ScriptedProvider([]);
  return { id: 'anthropic', model, listModels: () => scripted.listModels(), structured: (r) => scripted.structured(r), text: (r) => scripted.text(r) };
};
const SETUP = 'Choose what powers the mentor';

test('a new tab with a stored key asks for the passphrase first and never shows "kept in memory only"', async () => {
  await storedKeyTab();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={anthropicWhenKeyed} />);
  expect(await screen.findByRole('heading', { name: STORED_KEY_STEP })).toHaveFocus();
  // One passphrase field (no second one for opening), the existing Continue, and nothing of setup or its memory-only line.
  expect(screen.getByLabelText(PASSPHRASE_LABEL)).toHaveAttribute('type', 'password');
  expect(screen.queryByLabelText(PASSPHRASE_AGAIN_LABEL)).toBeNull();
  expect(screen.getByRole('button', { name: 'Continue' })).toBeInTheDocument();
  expect(screen.queryByText(/kept in memory only/)).toBeNull();
  expect(screen.queryByText(KEY_AGAIN)).toBeNull();
  expect(screen.queryByRole('heading', { name: SETUP })).toBeNull();
  // M111 is offered once a passphrase has not opened it.
  expect(screen.queryByRole('button', { name: FORGET_STORED_KEY })).toBeNull();
  localStorage.clear();
});

test('the right passphrase opens the stored key and goes on', async () => {
  await storedKeyTab();
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={anthropicWhenKeyed} />);
  await user.type(await screen.findByLabelText(PASSPHRASE_LABEL), 'the passphrase');
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('heading', { name: HOME }, { timeout: 5000 })).toBeInTheDocument();
  expect(getKey('anthropic')).toBe(STORED);
  expect(screen.queryByRole('heading', { name: SETUP })).toBeNull();
  expect(screen.queryByText(/kept in memory only/)).toBeNull();
  // Home has a usable mentor: it offers no setup.
  await user.click(settingsButton());
  expect(await screen.findByText(MENTOR_IN_USE('Anthropic', 'claude-x'))).toBeInTheDocument();
  localStorage.clear();
}, 20_000);

test('a wrong one shows M110 and offers M111; forgetting it goes to setup, which asks for the key with nothing stored', async () => {
  await storedKeyTab();
  const decrypt = vi.spyOn(globalThis.crypto.subtle, 'decrypt');
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={anthropicWhenKeyed} />);
  await user.type(await screen.findByLabelText(PASSPHRASE_LABEL), 'not the passphrase');
  await user.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByText(PASSPHRASE_FAILED, {}, { timeout: 5000 })).toHaveAttribute('role', 'alert');
  expect(decrypt).toHaveBeenCalledTimes(1);
  expect(getKey('anthropic')).toBeNull();
  expect(screen.getByRole('heading', { name: STORED_KEY_STEP })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: FORGET_STORED_KEY }));
  // Nothing is stored now, so setup's line is true and is shown.
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  expect(screen.getByText(KEY_AGAIN)).toBeInTheDocument();
  expect(localStorage.getItem(SEALED_KEY_ITEM)).toBeNull();
  expect(decrypt).toHaveBeenCalledTimes(1);
}, 20_000);

test('with the key stored, Settings is a second way in, and its Change provider shows no memory-only line', async () => {
  await storedKeyTab();
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={anthropicWhenKeyed} />);
  // The passphrase step's Cancel goes Home, as setup's does.
  await screen.findByRole('heading', { name: STORED_KEY_STEP });
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: HOME });
  await user.click(settingsButton());
  await screen.findByRole('heading', { name: 'Settings' });
  const mentor = within(screen.getByRole('region', { name: 'Mentor' }));
  // Change provider while the key is stored: setup, with the saved model, and no line saying it is kept in memory only.
  await user.click(mentor.getByRole('button', { name: 'Change provider' }));
  expect(await screen.findByRole('heading', { name: SETUP })).toBeInTheDocument();
  expect(screen.queryByText(/kept in memory only/)).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await screen.findByRole('heading', { name: 'Settings' });
  const again = within(screen.getByRole('region', { name: 'Mentor' }));
  expect(again.queryByText(MENTOR_IN_USE('Anthropic', 'claude-x'))).toBeNull();
  await user.type(again.getByLabelText(PASSPHRASE_LABEL), 'the passphrase');
  await user.click(again.getByRole('button', { name: 'Continue' }));
  expect(await again.findByText(MENTOR_IN_USE('Anthropic', 'claude-x'), {}, { timeout: 5000 })).toBeInTheDocument();
  expect(getKey('anthropic')).toBe(STORED);
  localStorage.clear();
}, 20_000);

test('Settings is not offered in first run', async () => {
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} />);
  // Not on the agreement (M4 Task 7), and not on Welcome after it.
  await screen.findByRole('button', { name: 'I agree' });
  expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Settings' })).toBeNull();
  await userEvent.setup().click(screen.getByRole('button', { name: 'I agree' }));
  await screen.findByRole('button', { name: 'Start' });
  expect(within(screen.getByRole('banner')).queryByRole('button', { name: 'Settings' })).toBeNull();
});

test("a level changed mid-session leaves that session's level alone", async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'model-a' });
  const { providerFor } = providers();
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await screen.findByRole('group', { name: 'Suggested questions' });
  expect(suggestions()).toHaveLength(SUGGESTION_COUNT.guided);
  expect(SUGGESTION_COUNT.guided).toBe(6);
  const [open] = await store.unfinishedSessions<SessionState>();

  await user.click(settingsButton());
  const group = await screen.findByRole('radiogroup', { name: LEVEL_GROUP });
  await user.click(within(group).getByRole('radio', { name: 'Independent' }));
  await waitFor(async () => expect((await store.getSettings()).level).toBe('independent'));
  await user.click(screen.getByRole('button', { name: 'Back' }));

  // The same session, at the level it began at: six suggestions still.
  await screen.findByRole('group', { name: 'Suggested questions' });
  expect(suggestions()).toHaveLength(6);
  expect(await store.unfinishedSessions<SessionState>()).toEqual([expect.objectContaining({ id: open.id, level: 'guided' })]);
  expect((await store.getSettings()).levelHistory).toEqual([expect.objectContaining({ from: 'guided', to: 'independent', why: 'chosen' })]);
});

test('a provider changed mid-session is the one the next call uses, and a generated scenario keeps the model that wrote it', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'model-a' });
  const g = writtenScenario('g-settings');
  await store.saveScenario(g);
  await store.saveSession(startSession(g, 'guided', 5, 's-written'));
  const { calls, providerFor } = providers();
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
  await user.click(await screen.findByRole('button', { name: /Pick up where you left off/ }));
  expect(await screen.findByText(generatedLine('scripted-model'))).toBeInTheDocument();

  await user.click(settingsButton());
  expect(await screen.findByText(MENTOR_IN_USE('Ollama', 'model-a'))).toBeInTheDocument();
  await user.click(within(screen.getByRole('region', { name: 'Mentor' })).getByRole('button', { name: 'Change provider' }));
  await user.click(await screen.findByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /model-b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  // Back in Settings, naming the provider now chosen.
  expect(await screen.findByText(MENTOR_IN_USE('Ollama', 'model-b'))).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));

  // The same session; the scenario still names the model that wrote it.
  expect(await screen.findByText(generatedLine('scripted-model'))).toBeInTheDocument();
  await user.type(await screen.findByRole('textbox', { name: 'Your own question' }), 'Who signs off on risk?');
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  await waitFor(() => expect(calls['model-b']?.length).toBeGreaterThan(0));
  expect(calls['model-a']).toBeUndefined();
  expect((await store.getScenario<{ generator_model?: string }>('g-settings'))?.generator_model).toBe('scripted-model');
  expect((await store.unfinishedSessions<SessionState>()).map((s) => s.id)).toEqual(['s-written']);
});

test('erase from Settings starts the app again at the agreement, then Welcome, with the key forgotten and the look back to its default', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'model-a', theme: 'lamplight' });
  setKey('anthropic', 'sk-test');
  const { providerFor } = providers();
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
  await screen.findByRole('heading', { name: HOME });
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  await user.click(settingsButton());
  await user.click(await screen.findByRole('button', { name: 'Erase everything' }));
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  // The agreement went with everything else, so it is asked for again (M4 Task 7), in front of Welcome.
  expect(await screen.findByRole('button', { name: 'I agree' })).toBeInTheDocument();
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('dawn'));
  expect(getKey('anthropic')).toBeNull();
  expect((await store.getSettings()).termsAccepted).toBeNull();
  await user.click(screen.getByRole('button', { name: 'I agree' }));
  expect(await screen.findByRole('button', { name: 'Start' })).toBeInTheDocument();
});

test("after an import, each unfinished session's cards are kept again from this build's cards, though the file holds none", async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'model-a' });
  const s = content.scenario('friday-signature');
  await store.saveSession(startSession(s, 'guided', 1, 'imported-open'));
  const file = await store.exportAll();
  expect(JSON.stringify(file)).not.toContain('cardCopies');
  await store.eraseAll();
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'model-a' });
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  const { providerFor } = providers();
  const user = userEvent.setup();
  const { container } = render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
  await screen.findByRole('heading', { name: HOME });
  await user.click(settingsButton());
  await user.click(await screen.findByRole('button', { name: 'Import from a file' }));
  const input = container.querySelector<HTMLInputElement>('[data-import-file]')!;
  await user.upload(input, new File([JSON.stringify(file)], 'export.json', { type: 'application/json' }));
  await user.click(await screen.findByRole('button', { name: 'Replace everything' }));
  await waitFor(async () => expect((await store.getCardCopy('imported-open'))?.map((c) => c.id).sort()).toEqual([...new Set([...s.points.map((p) => p.habit), ...s.topics])].sort()));
});

test('after an import, Back goes to Home, not to the session Settings was opened from', async () => {
  await store.saveSettings({ ...firstRunDone, provider: 'ollama', model: 'model-a' });
  // The file holds no session.
  const file = { ...(await store.exportAll()), settings: { ...(await store.getSettings()), model: 'model-b', theme: 'lamplight' as const } };
  URL.createObjectURL = vi.fn(() => 'blob:test');
  URL.revokeObjectURL = vi.fn();
  const { providerFor } = providers();
  const user = userEvent.setup();
  const { container } = render(<App store={store} catalog={catalogOf(content)} deps={deps()} providerFor={providerFor} />);
  await user.click(await screen.findByRole('button', { name: 'Give me a scenario' }));
  await screen.findByRole('group', { name: 'Suggested questions' });
  await user.click(settingsButton());
  await user.click(await screen.findByRole('button', { name: 'Import from a file' }));
  const input = container.querySelector<HTMLInputElement>('[data-import-file]')!;
  await user.upload(input, new File([JSON.stringify(file)], 'export.json', { type: 'application/json' }));
  await user.click(await screen.findByRole('button', { name: 'Replace everything' }));
  // Settings names the imported provider, and the header shows the imported look.
  expect(await screen.findByText(MENTOR_IN_USE('Ollama', 'model-b'))).toBeInTheDocument();
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(await screen.findByRole('heading', { name: HOME })).toHaveFocus();
  expect(await store.unfinishedSessions()).toEqual([]);
});
