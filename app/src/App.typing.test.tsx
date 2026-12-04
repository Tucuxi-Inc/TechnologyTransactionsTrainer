// Typing on the paste screen is the paste screen's alone: the app around it is not drawn again for each key. In Chromium
// (the end-to-end keyboard spec found it), with the App's state updated on every key, fast typing raised React's
// "Maximum update depth exceeded" (11 times in 8 runs of 278 keys) and keys were lost; with no App update per key it did
// not appear. Which chain of updates reached React's limit was not identified, and jsdom does not deliver input in a way
// that raises it, so this checks what was changed: how often the app is drawn while typing.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import type { SetupDeps } from '@/provider/current';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { testContent } from '@/test-content';
import App from './App';

const shellDrawn = vi.hoisted(() => ({ n: 0 }));
vi.mock('@/ui/Shell', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/ui/Shell')>();
  return {
    ...actual,
    Shell: (props: Parameters<typeof actual.Shell>[0]) => {
      shellDrawn.n++;
      return actual.Shell(props);
    },
  };
});

const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [{ id: 'qwen3:14b', name: 'qwen3:14b' }] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  await store.saveSettings({ termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'qwen3:14b' });
});
afterEach(() => vi.unstubAllGlobals());

test('typing on the paste screen does not draw the app again for each key', async () => {
  const user = userEvent.setup();
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => new ScriptedProvider([])} />);
  await user.click(await screen.findByRole('button', { name: 'Bring my own' }));
  const box = screen.getByRole('textbox', { name: 'Your situation' });
  await user.click(box);
  const before = shellDrawn.n;
  const text = 'Our reseller wants its money back, and I need to decide what to ask first.';
  await user.type(box, text);
  expect(box).toHaveValue(text);
  // Not once per key: what is typed stays with the paste screen until it is sent or the provider is changed.
  expect(shellDrawn.n - before).toBeLessThan(5);
});
