import type { Store } from '@/store/db';
import { isDesktop, NATIVE_KEY_PLACEHOLDER } from '@/platform/desktop';
import { getKey, keyState } from '@/store/keys';
import { anthropicClient, createAnthropicProvider, modelCheck, RECOMMENDED_ANTHROPIC_MODEL } from './anthropic';
import { createOllamaProvider, listOllamaModels } from './ollama';
import type { CallResult, ModelInfo, Provider } from './types';

// The provider notices' words (what goes where, and whose terms apply) are written once, in src/legal/provider-notice.ts.

export const OLLAMA_SIZE_LINE =
  'Larger models usually follow the mentor\'s format more reliably. "Test and save" checks whether the one you pick can.';

/** The one sentence of ollamaHelp that holds in the Mac app too. */
export const OLLAMA_START = 'Start Ollama on this computer.';

/**
 * Ollama not answering. On the web the page itself calls Ollama, so its origin may need allowing. In the Mac app the call is made
 * natively and no page origin is involved: only OLLAMA_START is said there.
 */
export function ollamaHelp(origin: string): string {
  if (isDesktop()) return OLLAMA_START;
  return `Ollama isn't answering this page. ${OLLAMA_START} If this page isn't running on localhost, allow it by setting OLLAMA_ORIGINS=${origin} and restarting Ollama.`;
}

export type SetupChoice =
  | { provider: 'anthropic'; key: string; model: string }
  | { provider: 'ollama'; model: string };

/** The calls the provider-setup screen makes, injectable so tests never touch a network. */
export interface SetupDeps {
  listAnthropicModels(key: string): Promise<CallResult<ModelInfo[]>>;
  listOllamaModels(): Promise<CallResult<ModelInfo[]>>;
  check(choice: SetupChoice): Promise<CallResult<{ ready: true }>>;
}

export async function currentProvider(store: Store): Promise<Provider | null> {
  const { provider, model } = await store.getSettings();
  // Nothing chosen yet means no provider, in the end-to-end build as in a real one.
  if (!model) return null;
  if (import.meta.env.VITE_E2E === '1') {
    // Dynamic, inside the flag, so a normal build contains neither the scripted provider, its hook nor a script. The
    // script is the one the page names (e2e-harness.ts), read each time a provider is made. It names the model Settings saved.
    const { e2eProvider } = await import('./e2e-harness');
    return e2eProvider(window, undefined, model);
  }
  if (provider === 'anthropic') {
    // In the Mac app the key is in the Keychain, never here: the provider is made when the Keychain has it (the native side adds
    // it to each call). Missing or refused, there is no provider, and setup asks for the key again.
    if (isDesktop()) return (await keyState('anthropic')) === 'ready' ? createAnthropicProvider({ apiKey: NATIVE_KEY_PLACEHOLDER, model }) : null;
    const apiKey = getKey('anthropic');
    return apiKey ? createAnthropicProvider({ apiKey, model }) : null;
  }
  if (provider === 'ollama') return createOllamaProvider({ model });
  return null;
}

export function defaultSetupDeps(): SetupDeps {
  if (import.meta.env.VITE_E2E === '1') {
    // Scripted, and a second scripted model only when a spec asks for one (e2e-harness.ts), so Settings can change the model.
    const one = async (): Promise<CallResult<ModelInfo[]>> => {
      const { e2eModels } = await import('./e2e-harness');
      return { ok: true, value: e2eModels() };
    };
    return {
      listAnthropicModels: one,
      listOllamaModels: one,
      check: async () => ({ ok: true, value: { ready: true } }),
    };
  }
  if (isDesktop()) {
    // The Mac app: setup has handed the typed key to the native side (holdPendingKey, in ProviderSetup), and these calls carry that
    // pending key. The Keychain and the saved key are not touched; only a check that passed commits it (keepKey).
    const setupClient = (model: string) =>
      createAnthropicProvider({ apiKey: NATIVE_KEY_PLACEHOLDER, model, client: anthropicClient(NATIVE_KEY_PLACEHOLDER, { pendingKey: true }) });
    return {
      listAnthropicModels: () => setupClient(RECOMMENDED_ANTHROPIC_MODEL).listModels(),
      listOllamaModels: () => listOllamaModels(),
      check: (c) => modelCheck(c.provider === 'ollama' ? createOllamaProvider({ model: c.model }) : setupClient(c.model)),
    };
  }
  return {
    listAnthropicModels: (apiKey) =>
      createAnthropicProvider({ apiKey, model: RECOMMENDED_ANTHROPIC_MODEL }).listModels(),
    listOllamaModels: () => listOllamaModels(),
    check: (c) =>
      modelCheck(
        c.provider === 'anthropic'
          ? createAnthropicProvider({ apiKey: c.key, model: c.model })
          : createOllamaProvider({ model: c.model }),
      ),
  };
}
