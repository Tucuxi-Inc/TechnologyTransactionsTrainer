import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LOCAL_MODEL_FACT } from '@/ui/failures';
import userEvent from '@testing-library/user-event';
import { openStore, type Store } from '@/store/db';
import { getKey, forgetKeys, SEALED_KEY_ITEM } from '@/store/keys';
import { sealKey } from '@/store/vault';
import { CHOICE_NOT_SAVED } from '@/ui/copy-batch-1';
import { KEY_MAC_SAVE_FAILED } from '@/ui/copy-batch-9';
import { RECOMMENDED_ANTHROPIC_MODEL } from '@/provider/anthropic';
import type { CallResult, FailReason, ModelInfo } from '@/provider/types';
import {
  ANTHROPIC_NOTICE,
  OLLAMA_CHOICE_NOTICE,
  OLLAMA_CLOUD_NOTICE,
  OLLAMA_LOCAL_NOTICE,
  RECOMMENDATION_NOTE,
  YOU_CHOOSE_NOTICE,
} from '@/legal/provider-notice';
import { OLLAMA_SIZE_LINE, ollamaHelp, type SetupDeps } from '@/provider/current';
import { estimateCalls, estimateLine } from '@/engine/calls';
import { ProviderSetup } from './ProviderSetup';

const SECRET = 'sk-ant-SECRET-12345';
const ANTHROPIC_MODELS: ModelInfo[] = [
  { id: 'claude-haiku-x', name: 'Claude Haiku X' },
  { id: RECOMMENDED_ANTHROPIC_MODEL, name: 'Claude Opus' },
];
const OLLAMA_MODELS: ModelInfo[] = [
  { id: 'qwen3:14b', name: 'qwen3:14b' },
  { id: 'glm-5.3-flash:cloud', name: 'glm-5.3-flash:cloud', remote: true },
];
const READY: CallResult<{ ready: true }> = { ok: true, value: { ready: true } };
const failing = (reason: FailReason): CallResult<never> => ({ ok: false, reason, message: 'x' });

function fakes(over: Partial<SetupDeps> = {}): SetupDeps & { [K in keyof SetupDeps]: ReturnType<typeof vi.fn> } {
  return {
    listAnthropicModels: vi.fn(async () => ({ ok: true, value: ANTHROPIC_MODELS }) as CallResult<ModelInfo[]>),
    listOllamaModels: vi.fn(async () => ({ ok: true, value: OLLAMA_MODELS }) as CallResult<ModelInfo[]>),
    check: vi.fn(async () => READY),
    ...over,
  } as never;
}

let store: Store;
beforeEach(async () => {
  store = await openStore();
  await store.eraseAll();
  forgetKeys();
});

async function pickAnthropic(user = userEvent.setup(), key = SECRET) {
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), key);
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  await screen.findByRole('radio', { name: /Claude Opus/ });
  return user;
}

test('shows the heading, the two providers with their second lines and no other, and no estimate before a model is chosen', async () => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeInTheDocument();
  expect(screen.getByText('Your own API key')).toBeInTheDocument();
  expect(screen.getByText('Local or Ollama cloud models')).toBeInTheDocument();
  expect(screen.queryByText('Runs on this computer')).toBeNull();
  // OpenAI is withdrawn (the lead, 2026-11-25): no card, and nothing promising it.
  expect(within(screen.getByRole('radiogroup', { name: 'Provider' })).getAllByRole('radio').map((r) => r.getAttribute('id'))).toEqual([
    'provider-anthropic',
    'provider-ollama',
  ]);
  expect(screen.queryByText(/OpenAI/)).toBeNull();
  // One column per card on a wide screen: no empty third column.
  expect(screen.getByRole('radiogroup', { name: 'Provider' }).className.split(/\s+/)).toContain('sm:grid-cols-2');
  expect(screen.queryByText('In the next build')).toBeNull();
  // The settings (and so the level) are read by now: the estimate waits for a model, not for them.
  await waitFor(async () => expect((await store.getSettings()).level).toBe('guided'));
  await new Promise((r) => setTimeout(r, 0));
  expect(screen.queryByText(/model calls/)).toBeNull();
  // The line M1 had is gone: the estimate replaces it.
  expect(screen.queryByText(/roughly 15 to 20/)).toBeNull();
});

describe('the call estimate', () => {
  test.each(['guided', 'supported', 'independent'] as const)('once a model is chosen, it is the sentence for the stored level (%s)', async (level) => {
    await store.saveSettings({ level });
    render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Ollama' }));
    await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
    const { typical, most } = estimateCalls(level);
    expect(await screen.findByText(estimateLine(level))).toBeVisible();
    expect(estimateLine(level)).toBe(`A session at your level usually makes about ${typical} model calls, and at most about ${most}. Your provider bills you for them. This app cannot see prices.`);
    // The other levels' sentences are not shown.
    for (const other of (['guided', 'supported', 'independent'] as const).filter((l) => l !== level)) expect(screen.queryByText(estimateLine(other))).toBeNull();
  });

  test('it shows for an Anthropic model too, and goes when the provider is changed and no model is chosen', async () => {
    render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
    const user = await pickAnthropic();
    // The recommended model is chosen as the list loads.
    expect(await screen.findByText(estimateLine('guided'))).toBeVisible();
    await user.click(screen.getByRole('radio', { name: 'Ollama' }));
    await screen.findByText('on this computer');
    expect(screen.queryByText(estimateLine('guided'))).toBeNull();
  });
});

test('no provider is preselected and nothing is fetched until one is chosen', () => {
  const deps = fakes();
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  for (const r of screen.getAllByRole('radio')) expect(r).not.toBeChecked();
  expect(deps.listOllamaModels).not.toHaveBeenCalled();
  expect(deps.listAnthropicModels).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Test and save' })).toBeDisabled();
});

test('the Anthropic notice is visible before anything is chosen or saved, and describes its radio', () => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  expect(screen.getByText(ANTHROPIC_NOTICE)).toBeVisible();
  expect(screen.getByText(/handled under your own agreement/)).toBeVisible();
  const notice = screen.getByText(ANTHROPIC_NOTICE);
  expect(screen.getByRole('radio', { name: 'Anthropic' }).getAttribute('aria-describedby')).toContain(notice.id);
  // Before a model is chosen, the Ollama card says only where models can run, in one line.
  expect(screen.getByRole('radio', { name: 'Ollama' }).getAttribute('aria-describedby')).toContain(
    screen.getByText(OLLAMA_CHOICE_NOTICE).id,
  );
  expect(OLLAMA_CHOICE_NOTICE).toBe("Ollama can run a model on this computer or in Ollama's cloud. Each model in the list says which, and you choose.");
  expect(screen.queryByText(OLLAMA_LOCAL_NOTICE)).toBeNull();
  expect(screen.queryByText(OLLAMA_CLOUD_NOTICE)).toBeNull();
});

test('the heading is in the interface font, not the mentor voice', () => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  expect(screen.getByRole('heading')).not.toHaveStyle({ fontFamily: 'var(--font-voice)' });
});

test('the memory-only line and a password field with autocomplete off show once Anthropic is chosen', async () => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  await userEvent.click(screen.getByRole('radio', { name: 'Anthropic' }));
  expect(screen.getByText('Kept in memory only; gone when you close this tab.')).toBeVisible();
  const input = screen.getByLabelText('Anthropic API key');
  expect(input).toHaveAttribute('type', 'password');
  expect(input).toHaveAttribute('autocomplete', 'off');
});

test('Anthropic models are fetched only on Enter or Load models: not on keystrokes, not on blur', async () => {
  const deps = fakes();
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), SECRET);
  await user.tab();
  await user.tab();
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  expect(deps.listAnthropicModels).not.toHaveBeenCalled();
  await user.click(screen.getByLabelText('Anthropic API key'));
  await user.keyboard('{Enter}');
  const rec = await screen.findByRole('radio', { name: /Claude Opus/ });
  expect(deps.listAnthropicModels).toHaveBeenCalledTimes(1);
  expect(deps.listAnthropicModels).toHaveBeenCalledWith(SECRET);
  expect(rec).toBeChecked();
  expect(screen.getByText('Recommended')).toBeVisible();
  expect(screen.getByRole('radio', { name: /Claude Haiku X/ })).not.toBeChecked();
});

test('a key pasted with surrounding whitespace is used trimmed, in the list call, the check and the stored key', async () => {
  const deps = fakes();
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = await pickAnthropic(userEvent.setup(), `  ${SECRET}\n `);
  expect(deps.listAnthropicModels).toHaveBeenCalledWith(SECRET);
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(getKey('anthropic')).toBe(SECRET));
  expect(deps.check).toHaveBeenCalledWith({ provider: 'anthropic', key: SECRET, model: RECOMMENDED_ANTHROPIC_MODEL });
});

test('when the recommended model is not listed, nothing is selected', async () => {
  const deps = fakes({ listAnthropicModels: vi.fn(async () => ({ ok: true, value: [ANTHROPIC_MODELS[0]] }) as CallResult<ModelInfo[]>) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), SECRET);
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  expect(await screen.findByRole('radio', { name: /Claude Haiku X/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Test and save' })).toBeDisabled();
});

test('a passing check keeps the key in memory, saves provider and model, says the mentor is ready, then moves on', async () => {
  const deps = fakes();
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(deps.check).toHaveBeenCalledWith({ provider: 'anthropic', key: SECRET, model: RECOMMENDED_ANTHROPIC_MODEL });
  expect(screen.getByText('The mentor is ready.')).toBeInTheDocument();
  expect(getKey('anthropic')).toBe(SECRET);
  const s = await store.getSettings();
  expect(s.provider).toBe('anthropic');
  expect(s.model).toBe(RECOMMENDED_ANTHROPIC_MODEL);
});

test.each([
  ['auth', /key was rejected by Anthropic/i],
  ['unusable', /struggling with the mentor's format/i],
  ['network', /could not reach Anthropic/i],
  ['rate_limit', /limiting requests/i],
  ['refused', /^The provider declined the test request\. Try again, or choose a different model\.$/],
  ['provider', /provider returned an error/i],
] as [FailReason, RegExp][])('an Anthropic %s result is explained, nothing is stored or saved, and what was typed stays', async (reason, text) => {
  const deps = fakes({ check: vi.fn(async () => failing(reason)) });
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(getKey('anthropic')).toBeNull();
  const s = await store.getSettings();
  expect(s.provider).toBeNull();
  expect(s.model).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  expect(screen.getByLabelText('Anthropic API key')).toHaveValue(SECRET);
  expect(screen.getByRole('radio', { name: /Claude Opus/ })).toBeChecked();
});

test('Test and save is disabled while a check is running', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const deps = fakes({ check: vi.fn(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r))) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(screen.getByRole('button', { name: 'Test and save' })).toBeDisabled();
  release(READY);
  await waitFor(() => expect(screen.getByText('The mentor is ready.')).toBeInTheDocument());
});

test('while a check pressed by key runs, focus is on the heading; a failed check hands it to Try again, and a second one back to it', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const deps = fakes({ check: vi.fn(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r))) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = await pickAnthropic();
  screen.getByRole('button', { name: 'Test and save' }).focus();
  await user.keyboard('{Enter}');
  const heading = screen.getByRole('heading', { name: 'Choose what powers the mentor' });
  expect(screen.getByRole('button', { name: 'Test and save' })).toBeDisabled();
  expect(heading).toHaveFocus();
  release(failing('auth'));
  const retry = await screen.findByRole('button', { name: 'Try again' });
  await waitFor(() => expect(retry).toHaveFocus());
  await user.keyboard('{Enter}');
  expect(heading).toHaveFocus();
  release(failing('auth'));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus());
});

test('while a list loads, focus pressed onto Load models is on the heading, and comes back to Load models', async () => {
  let release!: (r: CallResult<ModelInfo[]>) => void;
  const deps = fakes({ listAnthropicModels: vi.fn(() => new Promise<CallResult<ModelInfo[]>>((r) => (release = r))) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), SECRET);
  screen.getByRole('button', { name: 'Load models' }).focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toHaveFocus();
  release({ ok: true, value: ANTHROPIC_MODELS });
  await screen.findByRole('radio', { name: /Claude Opus/ });
  await waitFor(() => expect(screen.getByRole('button', { name: 'Load models' })).toHaveFocus());
});

test('a learner who moved to a usable control while the list loaded keeps it', async () => {
  let release!: (r: CallResult<ModelInfo[]>) => void;
  const deps = fakes({ listAnthropicModels: vi.fn(() => new Promise<CallResult<ModelInfo[]>>((r) => (release = r))) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), SECRET);
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  screen.getByLabelText('Anthropic API key').focus();
  release({ ok: true, value: ANTHROPIC_MODELS });
  await screen.findByRole('radio', { name: /Claude Opus/ });
  expect(screen.getByLabelText('Anthropic API key')).toHaveFocus();
});

test('the key is never rendered as text, in a title or aria-label, or written to any storage', async () => {
  const deps = fakes({ check: vi.fn(async () => failing('auth')) });
  const { container } = render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await screen.findByText(/key was rejected/);
  expect(container.textContent).not.toContain(SECRET);
  for (const el of container.querySelectorAll('[title],[aria-label]')) {
    expect(el.getAttribute('title') ?? '').not.toContain(SECRET);
    expect(el.getAttribute('aria-label') ?? '').not.toContain(SECRET);
  }
  deps.check.mockResolvedValue(READY);
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(screen.getByText('The mentor is ready.')).toBeInTheDocument());
  expect(JSON.stringify(await store.exportAll())).not.toContain(SECRET);
  expect(JSON.stringify({ ...localStorage })).not.toContain(SECRET);
  expect(JSON.stringify({ ...sessionStorage })).not.toContain(SECRET);
  expect(container.textContent).not.toContain(SECRET);
});

test('choosing Ollama lists models at once, with no key field, labelled local or cloud, none preselected', async () => {
  const deps = fakes();
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
  expect(deps.listOllamaModels).toHaveBeenCalledTimes(1);
  expect(await screen.findByText('on this computer')).toBeVisible();
  expect(screen.getByText("in Ollama's cloud")).toBeVisible();
  expect(screen.queryByLabelText(/key/i)).toBeNull();
  expect(screen.queryByText('Recommended')).toBeNull();
  expect(screen.getByRole('radio', { name: /qwen3:14b/ })).not.toBeChecked();
  expect(screen.getByRole('radio', { name: /glm-5.3-flash:cloud/ })).not.toBeChecked();
  expect(screen.getByRole('button', { name: 'Test and save' })).toBeDisabled();
});

test('the Ollama notice follows the selected model', async () => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await screen.findByText('on this computer');
  expect(screen.getByText(OLLAMA_CHOICE_NOTICE)).toBeVisible();
  expect(screen.queryByText(/^This model runs/)).toBeNull();
  await user.click(screen.getByRole('radio', { name: /qwen3:14b/ }));
  expect(screen.getByText(OLLAMA_LOCAL_NOTICE)).toBeVisible();
  expect(screen.queryByText(OLLAMA_CLOUD_NOTICE)).toBeNull();
  expect(screen.queryByText(OLLAMA_CHOICE_NOTICE)).toBeNull();
  expect(screen.getByRole('radio', { name: 'Ollama' }).getAttribute('aria-describedby')).toContain(screen.getByText(OLLAMA_LOCAL_NOTICE).id);
  await user.click(screen.getByRole('radio', { name: /glm-5.3-flash:cloud/ }));
  expect(screen.getByText(OLLAMA_CLOUD_NOTICE)).toBeVisible();
  expect(screen.queryByText(OLLAMA_LOCAL_NOTICE)).toBeNull();
  expect(screen.queryByText(OLLAMA_CHOICE_NOTICE)).toBeNull();
});

test('when Ollama does not answer, the help names OLLAMA_ORIGINS and this page\'s origin, and Try again re-runs the listing', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce(failing('network'))
    .mockResolvedValueOnce({ ok: true, value: OLLAMA_MODELS });
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes({ listOllamaModels: list })} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  const help = await screen.findByText(ollamaHelp(window.location.origin));
  expect(help).toHaveTextContent(`OLLAMA_ORIGINS=${window.location.origin}`);
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('on this computer')).toBeVisible();
  expect(list).toHaveBeenCalledTimes(2);
  expect(screen.queryByText(ollamaHelp(window.location.origin))).toBeNull();
});

test('saving Ollama stores provider "ollama" and the model id, and no key', async () => {
  const deps = fakes();
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(deps.check).toHaveBeenCalledWith({ provider: 'ollama', model: 'qwen3:14b' });
  const s = await store.getSettings();
  expect(s.provider).toBe('ollama');
  expect(s.model).toBe('qwen3:14b');
  expect(getKey('anthropic')).toBeNull();
});

test.each([
  ['auth', /Ollama needs to be signed in/],
  ['unusable', /struggling with the mentor's format/],
  ['network', /OLLAMA_ORIGINS=/],
  ['rate_limit', /limiting requests/],
] as [FailReason, RegExp][])('an Ollama %s result is explained and nothing is saved', async (reason, text) => {
  const deps = fakes({ check: vi.fn(async () => failing(reason)) });
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /glm-5.3-flash:cloud/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect((await store.getSettings()).provider).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  expect(screen.getByRole('radio', { name: /glm-5.3-flash:cloud/ })).toBeChecked();
});

test('the Ollama path can be completed with the keyboard alone', async () => {
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={fakes()} />);
  const user = userEvent.setup();
  await user.tab();
  expect(screen.getByRole('radio', { name: 'Anthropic' })).toHaveFocus();
  await user.keyboard('{ArrowDown}');
  expect(screen.getByRole('radio', { name: 'Ollama' })).toBeChecked();
  await screen.findByText('on this computer');
  await user.tab();
  expect(screen.getByRole('radio', { name: /qwen3:14b/ })).toHaveFocus();
  await user.keyboard(' ');
  expect(screen.getByRole('radio', { name: /qwen3:14b/ })).toBeChecked();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Test and save' })).toHaveFocus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect((await store.getSettings()).model).toBe('qwen3:14b');
});

test('a failed settings save after a passing check still moves on and warns once', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const bad: Store = { ...store, saveSettings: () => Promise.reject(new Error('quota')) };
  const onDone = vi.fn();
  render(<ProviderSetup store={bad} onDone={onDone} deps={fakes()} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(warn).toHaveBeenCalledTimes(1);
  warn.mockRestore();
});

test('while a check runs, every selection control is disabled', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const deps = fakes({ check: vi.fn(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r))) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(screen.getByRole('radio', { name: 'Anthropic' })).toBeDisabled();
  expect(screen.getByRole('radio', { name: 'Ollama' })).toBeDisabled();
  expect(screen.getByLabelText('Anthropic API key')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Load models' })).toBeDisabled();
  for (const r of screen.getAllByRole('radio', { name: /Claude/ })) expect(r).toBeDisabled();
  release(READY);
  await screen.findByText('The mentor is ready.');
});

test('Try again beside a failed check runs the check again, and is not offered while it runs', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const check = vi
    .fn()
    .mockResolvedValueOnce(failing('timeout'))
    .mockImplementationOnce(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r)));
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={fakes({ check })} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(await screen.findByText('The model took too long to answer. Try again, or choose a different model.')).toBeInTheDocument();
  // The test call is not a scenario being written: no line of fact.
  expect(screen.queryByText(LOCAL_MODEL_FACT)).toBeNull();
  const again = screen.getByRole('button', { name: 'Try again' });
  expect(again).toBeEnabled();
  await user.click(again);
  expect(check).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Test and save' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  release(READY);
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
});

test.each([
  ['unusable', "This model is struggling with the mentor's format. Try again, or choose a different model."],
  ['truncated', 'The model ran out of room before it finished answering. Try again, or choose a different model.'],
] as [FailReason, string][])('no recommendation note is shown with a %s reply in setup, since it recommends no model', async (reason, sentence) => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes({ check: vi.fn(async () => failing(reason)) })} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  const result = await screen.findByText(sentence);
  expect(result.nextElementSibling?.textContent).not.toBe(RECOMMENDATION_NOTE);
  // The Ollama list carries the note under its size line, once; the result adds none.
  expect(screen.getAllByText(RECOMMENDATION_NOTE)).toHaveLength(1);
});

test.each(['auth', 'network', 'rate_limit', 'refused', 'provider', 'timeout'] as FailReason[])(
  'a %s result is not a capability steer and carries no note',
  async (reason) => {
    render(<ProviderSetup store={store} onDone={() => {}} deps={fakes({ check: vi.fn(async () => failing(reason)) })} />);
    const user = await pickAnthropic();
    await user.click(screen.getByRole('button', { name: 'Test and save' }));
    await screen.findByRole('button', { name: 'Try again' });
    // The Anthropic list marks a model Recommended, so one note is there; the result adds none.
    expect(screen.getAllByText(RECOMMENDATION_NOTE)).toHaveLength(1);
  },
);

test('a failed Anthropic model list offers Try again, which loads it again', async () => {
  const list = vi.fn().mockResolvedValueOnce(failing('network')).mockResolvedValueOnce({ ok: true, value: ANTHROPIC_MODELS });
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes({ listAnthropicModels: list })} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  await user.type(screen.getByLabelText('Anthropic API key'), SECRET);
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  await user.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('radio', { name: /Claude Opus/ })).toBeInTheDocument();
  expect(list).toHaveBeenCalledTimes(2);
});

test('Set up later leaves without saving, and is offered only when asked for', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const onLater = vi.fn();
  const onDone = vi.fn();
  const deps = fakes({ check: vi.fn(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r))) });
  const view = render(<ProviderSetup store={store} onDone={onDone} onLater={onLater} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await user.click(screen.getByRole('button', { name: 'Set up later' }));
  expect(onLater).toHaveBeenCalledTimes(1);
  release(READY);
  await new Promise((r) => setTimeout(r, 0));
  expect(onDone).not.toHaveBeenCalled();
  expect((await store.getSettings()).provider).toBeNull();
  view.unmount();
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  expect(screen.queryByRole('button', { name: 'Set up later' })).toBeNull();
});

test('with a saved Anthropic choice, setup opens on it with the model chosen and focus in the key field; saving re-checks', async () => {
  const deps = fakes();
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={deps} preset={{ provider: 'anthropic', model: 'claude-haiku-x' }} />);
  expect(screen.getByRole('radio', { name: 'Anthropic' })).toBeChecked();
  expect(screen.getByLabelText('Anthropic API key')).toHaveFocus();
  expect(screen.getByRole('radio', { name: /claude-haiku-x/ })).toBeChecked();
  const user = userEvent.setup();
  await user.keyboard(SECRET);
  expect(screen.getByRole('radio', { name: /claude-haiku-x/ })).toBeChecked();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
  expect(deps.check).toHaveBeenCalledWith({ provider: 'anthropic', key: SECRET, model: 'claude-haiku-x' });
  expect(getKey('anthropic')).toBe(SECRET);
});

test('with a saved Anthropic choice, loading the list keeps the saved model chosen', async () => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} preset={{ provider: 'anthropic', model: 'claude-haiku-x' }} />);
  const user = userEvent.setup();
  await user.keyboard(SECRET);
  await user.click(screen.getByRole('button', { name: 'Load models' }));
  expect(await screen.findByRole('radio', { name: /Claude Haiku X/ })).toBeChecked();
});

test('a passing check that was superseded by a key edit stores nothing, saves nothing and does not move on', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const deps = fakes({ check: vi.fn(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r))) });
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  // The controls are disabled, so drive the change straight at the input.
  fireEvent.change(screen.getByLabelText('Anthropic API key'), { target: { value: 'sk-ant-other' } });
  release(READY);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Test and save' })).toBeDisabled());
  await new Promise((r) => setTimeout(r, 20));
  expect(getKey('anthropic')).toBeNull();
  const s = await store.getSettings();
  expect(s.provider).toBeNull();
  expect(s.model).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  expect(screen.queryByText('The mentor is ready.')).toBeNull();
});

test('a failing check that was superseded writes no message under the new selection', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const deps = fakes({ check: vi.fn(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r))) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  fireEvent.change(screen.getByLabelText('Anthropic API key'), { target: { value: 'sk-ant-other' } });
  release(failing('auth'));
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText(/key was rejected/)).toBeNull();
});

test('a late model list for a superseded request is dropped', async () => {
  let late!: (r: CallResult<ModelInfo[]>) => void;
  const deps = fakes({ listOllamaModels: vi.fn(() => new Promise<CallResult<ModelInfo[]>>((r) => (late = r))) });
  render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole('radio', { name: 'Ollama' }));
  await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
  late({ ok: true, value: OLLAMA_MODELS });
  await new Promise((r) => setTimeout(r, 20));
  expect(screen.queryByText('on this computer')).toBeNull();
  expect(screen.queryByRole('radio', { name: /qwen3/ })).toBeNull();
});

test('list loading and errors are announced from a status region that is always mounted', async () => {
  const { container } = render(<ProviderSetup store={store} onDone={() => {}} deps={fakes({ listOllamaModels: vi.fn().mockResolvedValue(failing('network')) })} />);
  const region = container.querySelectorAll('[role="status"]')[0];
  expect(region).toBeInTheDocument();
  await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
  await screen.findByText(ollamaHelp(window.location.origin));
  expect(container.querySelectorAll('[role="status"]')[0]).toBe(region);
  expect(region).toHaveTextContent('OLLAMA_ORIGINS');
});

test('"you choose" is visible at first render and no text promises that nothing leaves', async () => {
  const { container } = render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  expect(screen.getByText(YOU_CHOOSE_NOTICE)).toBeVisible();
  expect(container.textContent).not.toMatch(/nothing leaves/i);
  await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
  await userEvent.click(await screen.findByRole('radio', { name: /qwen3:14b/ }));
  expect(container.textContent).not.toMatch(/nothing leaves/i);
});

test('without onCancel there is no Cancel button', () => {
  render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
});

test('Cancel calls onCancel and saves nothing, even with a provider and model chosen', async () => {
  await store.saveSettings({ provider: 'ollama', model: 'qwen3:14b' });
  const onCancel = vi.fn();
  const onDone = vi.fn();
  const deps = fakes();
  render(<ProviderSetup store={store} onDone={onDone} onCancel={onCancel} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(onCancel).toHaveBeenCalledTimes(1);
  expect(onDone).not.toHaveBeenCalled();
  expect(deps.check).not.toHaveBeenCalled();
  expect(getKey('anthropic')).toBeNull();
  const s = await store.getSettings();
  expect(s.provider).toBe('ollama');
  expect(s.model).toBe('qwen3:14b');
});

test('cancelling while a check is running saves nothing when the check later succeeds', async () => {
  let release!: (r: CallResult<{ ready: true }>) => void;
  const deps = fakes({ check: vi.fn(() => new Promise<CallResult<{ ready: true }>>((r) => (release = r))) });
  const onCancel = vi.fn();
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} onCancel={onCancel} deps={deps} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  release(READY);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Test and save' })).toBeEnabled());
  expect(onDone).not.toHaveBeenCalled();
  expect(getKey('anthropic')).toBeNull();
  expect((await store.getSettings()).provider).toBeNull();
});

describe('capability details and the recommendation note', () => {
  const withDetail: ModelInfo[] = [
    { id: 'claude-haiku-x', name: 'Claude Haiku X', detail: 'Context 200,000 tokens' },
    { id: RECOMMENDED_ANTHROPIC_MODEL, name: 'Claude Opus', detail: 'Context 1,000,000 tokens, output up to 128,000' },
  ];

  test('each model row shows its detail under its name, and the radio is described by it', async () => {
    const deps = fakes({ listAnthropicModels: vi.fn(async () => ({ ok: true, value: withDetail }) as CallResult<ModelInfo[]>) });
    render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
    await pickAnthropic();
    const d = screen.getByText('Context 1,000,000 tokens, output up to 128,000');
    expect(d).toBeVisible();
    expect(screen.getByRole('radio', { name: /Claude Opus/ })).toHaveAccessibleDescription(
      'Context 1,000,000 tokens, output up to 128,000',
    );
    expect(screen.getByRole('radio', { name: /Claude Opus/ }).closest('div')).toContainElement(d);
    // the detail is not part of the radio's name
    expect(screen.getByRole('radio', { name: /Claude Opus/ })).not.toHaveAccessibleName(/Context/);
    expect(screen.getByText('Context 200,000 tokens')).toBeVisible();
    expect(document.querySelectorAll('[id^="model-detail-"]')).toHaveLength(2);
  });

  test('a model with no detail shows nothing under its name', async () => {
    render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
    await pickAnthropic();
    expect(document.querySelectorAll('[id^="model-detail-"]')).toHaveLength(0);
  });

  test('the recommendation note sits under the Anthropic list when a model is marked Recommended, and is absent otherwise', async () => {
    const a = render(<ProviderSetup store={store} onDone={() => {}} deps={fakes()} />);
    await pickAnthropic();
    const note = screen.getByText(RECOMMENDATION_NOTE);
    const list = screen.getByRole('radiogroup', { name: 'Model' });
    expect(list.nextElementSibling).toBe(note);
    a.unmount();

    const none = fakes({ listAnthropicModels: vi.fn(async () => ({ ok: true, value: [ANTHROPIC_MODELS[0]] }) as CallResult<ModelInfo[]>) });
    render(<ProviderSetup store={store} onDone={() => {}} deps={none} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
    await user.type(screen.getByLabelText('Anthropic API key'), SECRET);
    await user.click(screen.getByRole('button', { name: 'Load models' }));
    await screen.findByRole('radio', { name: /Claude Haiku X/ });
    expect(screen.queryByText('Recommended')).toBeNull();
    expect(screen.queryByText(RECOMMENDATION_NOTE)).toBeNull();
  });

  test('the recommendation note says capability only and names privacy, confidentiality and legal privilege', () => {
    expect(RECOMMENDATION_NOTE).toMatch(/capability only/);
    expect(RECOMMENDATION_NOTE).toMatch(/privacy, confidentiality or legal privilege/);
  });

  test('no Ollama model is marked Recommended; the larger-models line is shown with the capability-only note beside it', async () => {
    const deps = fakes({
      listOllamaModels: vi.fn(async () => ({
        ok: true,
        value: [{ id: RECOMMENDED_ANTHROPIC_MODEL, name: 'x', detail: '12.2B parameters, Q4_K_M, 10.0 GB' }, ...OLLAMA_MODELS],
      }) as CallResult<ModelInfo[]>),
    });
    render(<ProviderSetup store={store} onDone={() => {}} deps={deps} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
    await screen.findByText('12.2B parameters, Q4_K_M, 10.0 GB');
    expect(screen.queryByText('Recommended')).toBeNull();
    expect(screen.getByText(OLLAMA_SIZE_LINE)).toBeVisible();
    const note = screen.getByText(RECOMMENDATION_NOTE);
    expect(note).toBeVisible();
    expect(screen.getByText(OLLAMA_SIZE_LINE).nextElementSibling).toBe(note);
    expect(OLLAMA_SIZE_LINE).toBe('Larger models usually follow the mentor\'s format more reliably. "Test and save" checks whether the one you pick can.');
  });
});

test('focus starts on the heading', () => {
  render(<ProviderSetup store={store} onDone={() => {}} />);
  expect(screen.getByRole('heading', { name: 'Choose what powers the mentor' })).toHaveFocus();
});

describe('a developer key from .env.local', () => {
  const DEV = 'sk-dev-key-67890';
  const DEV_LINE = 'Development: using the key from .env.local. Type a key here to use another one.';

  test('the models load and the check runs with it, though the field stays empty', async () => {
    const d = fakes();
    const done = vi.fn();
    const user = userEvent.setup();
    render(<ProviderSetup store={store} deps={d} onDone={done} devKey={DEV} />);
    await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
    expect(screen.getByLabelText('Anthropic API key')).toHaveValue('');
    expect(screen.getByText(DEV_LINE)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Load models' }));
    expect(d.listAnthropicModels).toHaveBeenCalledWith(DEV);
    await user.click(await screen.findByRole('radio', { name: /Claude Opus/ }));
    await user.click(screen.getByRole('button', { name: 'Test and save' }));
    await waitFor(() => expect(done).toHaveBeenCalled());
    expect(d.check).toHaveBeenCalledWith({ provider: 'anthropic', key: DEV, model: RECOMMENDED_ANTHROPIC_MODEL });
    expect(getKey('anthropic')).toBe(DEV);
  });

  test('a key typed in the field is used instead', async () => {
    const d = fakes();
    const user = userEvent.setup();
    render(<ProviderSetup store={store} deps={d} onDone={() => {}} devKey={DEV} />);
    await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
    await user.type(screen.getByLabelText('Anthropic API key'), SECRET);
    await user.click(screen.getByRole('button', { name: 'Load models' }));
    expect(d.listAnthropicModels).toHaveBeenCalledWith(SECRET);
    expect(d.listAnthropicModels).not.toHaveBeenCalledWith(DEV);
  });

  test('it is never put on the page', async () => {
    const user = userEvent.setup();
    const view = render(<ProviderSetup store={store} deps={fakes()} onDone={() => {}} devKey={DEV} />);
    await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
    await user.click(screen.getByRole('button', { name: 'Load models' }));
    await screen.findByRole('radio', { name: /Claude Opus/ });
    expect(view.container.innerHTML).not.toContain(DEV);
    expect(screen.getByLabelText<HTMLInputElement>('Anthropic API key').value).toBe('');
  });

  test('without one, which is every build, an empty field loads nothing and the development line is absent', async () => {
    const d = fakes();
    const user = userEvent.setup();
    // No devKey prop: what this run was compiled with, which is none.
    render(<ProviderSetup store={store} deps={d} onDone={() => {}} />);
    await user.click(screen.getByRole('radio', { name: 'Anthropic' }));
    expect(screen.getByRole('button', { name: 'Load models' })).toBeDisabled();
    expect(screen.queryByText(DEV_LINE)).toBeNull();
    expect(screen.getByText('Kept in memory only; gone when you close this tab.')).toBeInTheDocument();
  });
});

describe('the Ollama list is ordered by where a model runs', () => {
  const MIXED: ModelInfo[] = [
    { id: 'zeta:cloud', name: 'zeta:cloud', remote: true },
    { id: 'mid:8b', name: 'mid:8b' },
    { id: 'alpha:cloud', name: 'alpha:cloud', remote: true },
    { id: 'beta:14b', name: 'beta:14b' },
  ];
  const mixedDeps = () => fakes({ listOllamaModels: vi.fn(async () => ({ ok: true, value: MIXED }) as CallResult<ModelInfo[]>) });
  const modelRadios = () => within(screen.getByRole('radiogroup', { name: 'Model' })).getAllByRole('radio') as HTMLInputElement[];
  const nameOf = (r: HTMLInputElement) => r.closest('label')!.querySelector('.font-semibold')!.textContent;

  test('local models come before cloud ones, each group in the order given', async () => {
    render(<ProviderSetup store={store} onDone={() => {}} deps={mixedDeps()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
    await screen.findByRole('radiogroup', { name: 'Model' });
    expect(modelRadios().map(nameOf)).toEqual(['mid:8b', 'beta:14b', 'zeta:cloud', 'alpha:cloud']);
  });

  test('the marks are what they were', async () => {
    render(<ProviderSetup store={store} onDone={() => {}} deps={mixedDeps()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
    await screen.findByRole('radiogroup', { name: 'Model' });
    const marks = modelRadios().map((r) => `${nameOf(r)}|${r.closest('label')!.querySelectorAll('span')[1]!.textContent}`);
    expect(marks).toEqual([
      'mid:8b|on this computer',
      'beta:14b|on this computer',
      "zeta:cloud|in Ollama's cloud",
      "alpha:cloud|in Ollama's cloud",
    ]);
  });

  test('no new text is on the list', async () => {
    render(<ProviderSetup store={store} onDone={() => {}} deps={mixedDeps()} />);
    await userEvent.click(screen.getByRole('radio', { name: 'Ollama' }));
    const group = await screen.findByRole('radiogroup', { name: 'Model' });
    const allowed = new Set(['on this computer', "in Ollama's cloud", ...MIXED.map((m) => m.name)]);
    expect(Array.from(group.querySelectorAll('span')).map((s) => s.textContent).filter((w) => !allowed.has(w!))).toEqual([]);
    expect(group.querySelectorAll('h1,h2,h3,h4,h5,h6,legend,[role="heading"]').length).toBe(0);
    expect(group.children.length).toBe(MIXED.length);
    // The lines near the list are the ones that were there, once each.
    expect(screen.getAllByText(OLLAMA_SIZE_LINE)).toHaveLength(1);
    expect(screen.getAllByText(RECOMMENDATION_NOTE)).toHaveLength(1);
  });

  test('the chosen model is still chosen after the reorder, and the keyboard order follows the visual order', async () => {
    const onDone = vi.fn();
    render(<ProviderSetup store={store} onDone={onDone} deps={mixedDeps()} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Ollama' }));
    await screen.findByRole('radiogroup', { name: 'Model' });
    // Nothing is chosen by default, as before.
    expect(modelRadios().some((r) => r.checked)).toBe(false);
    await user.click(screen.getByRole('radio', { name: /mid:8b/ }));
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: /beta:14b/ })).toBeChecked();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: /zeta:cloud/ })).toBeChecked();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: /alpha:cloud/ })).toBeChecked();
    // The model chosen is the one saved.
    await user.click(screen.getByRole('button', { name: 'Test and save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1));
    expect((await store.getSettings()).model).toBe('alpha:cloud');
  });
});

// M4 Task 4b, fix round 1: on the web a new key kept drops a stored key it may not match. If the browser refuses that removal,
// setup says the existing CHOICE_NOT_SAVED, never the Mac's Keychain line (M121), and does not go on.
test('on the web, a stored key that cannot be dropped when a new key is kept says the choice was not saved, not the Keychain line', async () => {
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(await sealKey('sk-ant-an-older-key', 'a long passphrase')));
  const removal = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
    throw new Error('refused');
  });
  const onDone = vi.fn();
  render(<ProviderSetup store={store} onDone={onDone} deps={fakes()} />);
  const user = await pickAnthropic();
  await user.click(screen.getByRole('radio', { name: /Claude Opus/ }));
  await user.click(screen.getByRole('button', { name: 'Test and save' }));
  expect(await screen.findByText(CHOICE_NOT_SAVED)).toBeInTheDocument();
  expect(screen.queryByText(KEY_MAC_SAVE_FAILED)).toBeNull();
  expect(onDone).not.toHaveBeenCalled();
  removal.mockRestore();
  localStorage.clear();
});
