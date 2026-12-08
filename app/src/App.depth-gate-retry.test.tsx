// The early import of the depth gate (ruling R47) may fail, for a network blip as the page loads. That must not be final: when a session
// is opened, the gate's import is tried afresh, as it was at the click before the early import (Task 22, fix round 1). Here the gate's
// module fails the first time it is asked for and loads the second; the app is rendered, a session opened, and the gate must be drawn.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { TERMS_VERSION } from '@/engine/sample';
import { ScriptedProvider } from '@/provider/scripted';
import type { CallResult, ModelInfo } from '@/provider/types';
import type { SetupDeps } from '@/provider/current';
import { openStore, type Store } from '@/store/db';
import { forgetKeys } from '@/store/keys';
import { testContent } from '@/test-content';
import { seed } from '@/ui/finished/finished-test-kit';
import { createSession } from '@/ui/session/useSession';

const asked = vi.hoisted(() => ({ n: 0 }));
vi.mock('@/ui/triage/DepthGate', () => {
  asked.n += 1;
  if (asked.n === 1) throw new Error('the network dropped as the page loaded');
  return { DepthGate: () => <p>The depth gate</p> };
});

const deps = (): SetupDeps => ({
  listAnthropicModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  listOllamaModels: vi.fn(async () => ({ ok: true, value: [] }) as CallResult<ModelInfo[]>),
  check: vi.fn(async () => ({ ok: true, value: { ready: true } }) as CallResult<{ ready: true }>),
});

let store: Store;
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  await store.saveSettings({ termsAccepted: TERMS_VERSION, startingPoint: 'student', level: 'guided', sampleDone: true, provider: 'ollama', model: 'model-a' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  forgetKeys();
});

test('when the early import of the depth gate failed, opening a session imports it afresh and the gate is drawn', async () => {
  const { default: App } = await import('./App');
  // The early import was made, and failed.
  await vi.waitFor(() => expect(asked.n).toBe(1));
  await createSession(store, seed(), 'guided');
  render(<App store={store} catalog={catalogOf(testContent())} deps={deps()} providerFor={async () => new ScriptedProvider([])} features={{ triage: true }} />);
  await screen.findByRole('heading', { name: 'What would you like to work on?' });
  await userEvent.setup().click(await screen.findByRole('button', { name: /Pick up where you left off/ }));
  expect(await screen.findByText('The depth gate')).toBeInTheDocument();
  expect(asked.n).toBe(2);
}, 20_000);
