// The end-to-end build's scripted provider and the page hook its specs use. Imported only inside the VITE_E2E branch of
// provider/current.ts, dynamically, so a normal build carries none of it (scripts/check-bundle.mjs fails if the hook's
// name or any script's text is in dist/).
//
// A spec chooses the script by name before the page loads (`window.__tttE2EScript`, set by an init script), and may
// change it before a later session starts: each provider the app makes reads it then. With none set, the first
// end-to-end script (friday-signature) is used. Through `window.__tttE2E` a spec reads every call any scripted provider
// of the page received (what was sent, in order) and opens the gates scripted replies wait on, and (draft triage, Task 2) reads a
// document on the device through the reader the app will use, so its spec can run it under the page's real policy. The reader is
// loaded through loadReader, a dynamic import, so the hook carries none of its libraries until a spec reads a document.
import { loadReader } from '../doc/load';
import type { DocRead } from '../doc/types';
import { ScriptGates, ScriptedProvider, type ScriptEntry, type ScriptedCall } from './scripted';
import type { ModelInfo } from './types';

export const DEFAULT_SCRIPT = 'friday-signature';

/** What a spec reaches through `window.__tttE2E`. */
export interface E2EHook {
  /** Every call any scripted provider of this page received, in order. */
  calls: ScriptedCall[];
  /** Opens a gate: every reply held on it is given, now and later. */
  open(gate: string): void;
  gates: ScriptGates;
  /** The draft-triage reader's readDocument, on bytes the spec gives (test builds only). */
  readDocument(file: { name: string; bytes: ArrayBuffer }): Promise<DocRead>;
}

type HookWindow = { __tttE2E?: E2EHook; __tttE2EScript?: string; __tttE2ESecondModel?: boolean };

/**
 * A second scripted model (draft triage, Task 20), offered in setup only when a spec asks for it (`window.__tttE2ESecondModel`), so a
 * spec can change the model in Settings. Its name does not hold "Scripted", so no spec's click on the Scripted card meets two.
 */
export const SECOND_MODEL: ModelInfo = { id: 'scripted-second', name: 'Second test model' };

/** The models setup offers in the end-to-end build: Scripted, and the second one when the page asks for it. */
export function e2eModels(w: object = window): ModelInfo[] {
  return [{ id: 'scripted', name: 'Scripted' }, ...((w as HookWindow).__tttE2ESecondModel ? [SECOND_MODEL] : [])];
}

type Loaders = Record<string, () => Promise<unknown>>;
const SCRIPTS: Loaders = import.meta.glob('../../e2e/scripts/*.json', { import: 'default' });

/** The script of this name in e2e/scripts; throws, naming it, when there is none, so a mistyped name fails loudly. */
export async function loadScript(name: string, scripts: Loaders = SCRIPTS): Promise<ScriptEntry[]> {
  const path = Object.keys(scripts).find((p) => p.split('/').pop() === `${name}.json`);
  if (!path) throw new Error(`There is no end-to-end script named "${name}".`);
  const loaded = await scripts[path]();
  if (!Array.isArray(loaded)) throw new Error(`The end-to-end script "${name}" is not a list of entries.`);
  return loaded as ScriptEntry[];
}

/** The page's hook, made once. */
export function e2eHook(w: object = window): E2EHook {
  const hw = w as HookWindow;
  if (!hw.__tttE2E) {
    const gates = new ScriptGates();
    hw.__tttE2E = {
      calls: [],
      open: (gate) => gates.open(gate),
      gates,
      readDocument: async (file) => (await loadReader()).readDocument(file),
    };
  }
  return hw.__tttE2E;
}

/**
 * A scripted provider on the script the page names now, its calls told to the hook and its gates the hook's. It names `model`, the
 * model Settings saved, when one is given (so a model changed in Settings is a different model, as it is with a real provider).
 */
export async function e2eProvider(w: object = window, scripts: Loaders = SCRIPTS, model?: string): Promise<ScriptedProvider> {
  const hook = e2eHook(w);
  const name = (w as HookWindow).__tttE2EScript ?? DEFAULT_SCRIPT;
  return new ScriptedProvider(await loadScript(name, scripts), { gates: hook.gates, onCall: (c) => hook.calls.push(c), ...(model ? { model } : {}) });
}
