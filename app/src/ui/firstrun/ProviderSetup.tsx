import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Level } from '@/content/schema';
import { estimateLine } from '@/engine/calls';
import type { Store } from '@/store/db';
import { compiledDevKey } from '@/store/dev-key';
import { isDesktop } from '@/platform/desktop';
import { dropPendingKey, holdPendingKey, keepKey } from '@/store/keys';
import { CHOICE_NOT_SAVED } from '@/ui/copy-batch-1';
import { KEY_MAC_SAVE_FAILED, KEY_MAC_SETUP_LINE } from '@/ui/copy-batch-9';
import { RECOMMENDED_ANTHROPIC_MODEL } from '@/provider/anthropic';
import type { CallResult, ModelInfo } from '@/provider/types';
import {
  ANTHROPIC_NOTICE,
  OLLAMA_CHOICE_NOTICE,
  OLLAMA_CLOUD_NOTICE,
  OLLAMA_LOCAL_NOTICE,
  RECOMMENDATION_NOTE,
  YOU_CHOOSE_NOTICE,
} from '@/legal/provider-notice';
import { OLLAMA_SIZE_LINE, defaultSetupDeps, type SetupDeps } from '@/provider/current';
import { failMessage } from '@/ui/failures';
import { FocusHeading } from '@/ui/FocusHeading';
import { OfflineLine } from '@/ui/OfflineLine';

const FOCUS =
  'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';
/** What a test that passed says, here and in Settings. */
export const READY_LINE = 'The mentor is ready.';
/** Shown only under `npm run dev` with a key in .env.local; no build has one. */
const DEV_KEY_LINE = 'Development: using the key from .env.local. Type a key here to use another one.';
const BOX = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };

type Provider = 'anthropic' | 'ollama';

/** The saved Anthropic choice, when only its in-memory key is missing (after a reload). */
export interface AnthropicPreset {
  provider: 'anthropic';
  model: string;
}

export function ProviderSetup({
  store,
  onDone,
  onCancel,
  onLater,
  preset,
  deps,
  devKey = compiledDevKey(),
}: {
  store: Store;
  onDone: () => void;
  /** When given, a Cancel button leaves without saving anything. */
  onCancel?: () => void;
  /** When given (first run), a Set up later button leaves without choosing anything. */
  onLater?: () => void;
  /** Opens with this provider and model chosen and focus in the key field. */
  preset?: AnthropicPreset;
  deps?: SetupDeps;
  /**
   * Development only: the key from the developer's .env.local, used while the key field is empty.
   * It is never put in the field or anywhere on the page. Every build is compiled with ''.
   */
  devKey?: string;
}) {
  const [d] = useState<SetupDeps>(() => deps ?? defaultSetupDeps());
  // The preset model stands in for the list until the learner loads one.
  const presetModels = (): ModelInfo[] => (preset ? [{ id: preset.model, name: preset.model }] : []);
  const [provider, setProvider] = useState<Provider | null>(preset ? 'anthropic' : null);
  const [key, setKeyText] = useState('');
  const [models, setModels] = useState<ModelInfo[]>(presetModels);
  const [model, setModel] = useState<string | null>(preset?.model ?? null);
  const keyField = useRef<HTMLInputElement>(null);
  // The learner's level, for the call estimate shown once a model is chosen; until it is read (or if it cannot be), none is shown.
  const [level, setLevel] = useState<Level | null>(null);
  useEffect(() => {
    let live = true;
    store
      .getSettings()
      .then((s) => live && setLevel(s.level))
      .catch((e: unknown) => console.warn('Could not read your level for the call estimate.', e));
    return () => {
      live = false;
    };
  }, [store]);
  useEffect(() => {
    // After the heading has taken focus: the one thing missing is the key.
    if (preset) keyField.current?.focus();
    // Only on opening.
  }, []);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const chosen = useRef<Provider | null>(preset ? 'anthropic' : null);
  // While a list or a check is out, the control pressed for it is disabled, and a disabled control that has focus drops it
  // to the page. In the commit that disables it, focus goes to the screen's heading; once the list or check is back, focus
  // returns from there to the control that goes on from it (Try again after a failure, otherwise the one pressed). A learner
  // who has moved to a usable control meanwhile keeps it.
  const root = useRef<HTMLElement>(null);
  const loadRef = useRef<HTMLButtonElement>(null);
  const listRetryRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const checkRetryRef = useRef<HTMLButtonElement>(null);
  const held = useRef<'list' | 'check' | null>(null);
  useLayoutEffect(() => {
    const heading = root.current?.querySelector<HTMLElement>('[data-stage-heading]') ?? null;
    const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
    const lost = !a || a === document.body || !a.isConnected || a.disabled === true;
    if (checking || loading) {
      if (lost && heading) {
        heading.focus({ preventScroll: true });
        held.current = checking ? 'check' : 'list';
      }
      return;
    }
    const was = held.current;
    held.current = null;
    if (!was || (a !== heading && !lost)) return;
    const next = was === 'check' ? [checkRetryRef.current, saveRef.current] : [listRetryRef.current, loadRef.current];
    next.find((b) => b && !b.disabled)?.focus({ preventScroll: true });
  });
  // Bumped whenever the selection changes; a check started under an older value is discarded.
  const checkTicket = useRef(0);
  // The Mac app: the typed key is held natively while setup checks it, never in the Keychain until a check passes.
  const mac = isDesktop();
  // The typed key, or the developer's own while nothing is typed. Never the developer's in the Mac app: a key from .env.local is
  // not moved into the Keychain.
  const dev = mac ? '' : devKey;
  const k = key.trim() || dev;
  // Leaving setup (done, Cancel, Set up later) drops a key still held for it; the saved key is left as it was.
  useEffect(() => () => void dropPendingKey('anthropic'), []);
  const loadedKey = useRef<string | null>(null);
  // Bumped on every new list request or provider change so a late answer cannot overwrite a newer one.
  const ticket = useRef(0);

  const applyList = (t: number, p: Provider, r: CallResult<ModelInfo[]>) => {
    if (t !== ticket.current) return;
    setLoading(false);
    if (!r.ok) {
      setListError(failMessage(p, r.reason, 'setup'));
      setModels([]);
      return;
    }
    // Ollama: models on this computer, then those in its cloud, each group as the provider gave them.
    setModels(p === 'ollama' ? [...r.value.filter((m) => !m.remote), ...r.value.filter((m) => m.remote)] : r.value);
    // The saved model stays chosen if the list still has it; otherwise the recommended one.
    if (p === 'anthropic' && preset && r.value.some((m) => m.id === preset.model)) setModel(preset.model);
    else if (p === 'anthropic' && r.value.some((m) => m.id === RECOMMENDED_ANTHROPIC_MODEL)) {
      setModel(RECOMMENDED_ANTHROPIC_MODEL);
    }
  };

  const loadOllama = () => {
    const t = ++ticket.current;
    setLoading(true);
    setListError(null);
    setModel(null);
    d.listOllamaModels().then((r) => applyList(t, 'ollama', r), () => applyList(t, 'ollama', { ok: false, reason: 'network', message: '' }));
  };

  const loadAnthropic = () => {
    if (!k || (loadedKey.current === k && !listError)) return;
    loadedKey.current = k;
    const t = ++ticket.current;
    setLoading(true);
    setListError(null);
    setModel(null);
    const failed = () => applyList(t, 'anthropic', { ok: false, reason: 'network', message: '' });
    if (mac) {
      holdPendingKey('anthropic', k).then(() => d.listAnthropicModels(k)).then((r) => applyList(t, 'anthropic', r), failed);
      return;
    }
    d.listAnthropicModels(k).then((r) => applyList(t, 'anthropic', r), failed);
  };

  const choose = (p: Provider) => {
    if (checking || p === chosen.current) return;
    chosen.current = p;
    ticket.current++;
    checkTicket.current++;
    setProvider(p);
    setModels([]);
    setModel(null);
    setListError(null);
    setResult(null);
    setLoading(false);
    loadedKey.current = null;
    // Another provider: a key typed for Anthropic is dropped, never saved.
    if (p !== 'anthropic') void dropPendingKey('anthropic');
    if (p === 'ollama') loadOllama();
  };

  const selected = models.find((m) => m.id === model);
  const canSave = provider !== null && !!model && !checking && (provider === 'ollama' || k !== '');

  const testAndSave = async () => {
    if (!provider || !model) return;
    const ct = ++checkTicket.current;
    const mine = { provider, model, k };
    setChecking(true);
    setResult(null);
    let r: CallResult<{ ready: true }>;
    try {
      // The Mac app: the key being checked is the one held natively for setup's calls.
      if (mac && mine.provider === 'anthropic') await holdPendingKey('anthropic', mine.k);
      r = await d.check(mine.provider === 'anthropic' ? { provider: 'anthropic', key: mine.k, model: mine.model } : { provider: 'ollama', model: mine.model });
    } catch {
      r = { ok: false, reason: 'provider', message: '' };
    }
    if (ct !== checkTicket.current) {
      setChecking(false);
      return;
    }
    if (!r.ok) {
      // A key that failed its check is dropped; the saved key stays.
      if (mac) void dropPendingKey('anthropic');
      setResult(failMessage(provider, r.reason, 'setup'));
      setChecking(false);
      return;
    }
    if (provider === 'anthropic') {
      // In memory on the web; on the Mac the checked key is committed to the Keychain. If the Keychain refuses, nothing is changed
      // (M121), the key is kept nowhere else, and setup stays. On the web it fails only when the browser would not drop a stored key
      // that may not match the new one (M4 Task 4b): the existing CHOICE_NOT_SAVED, never the Keychain's line, and setup stays.
      try {
        await keepKey('anthropic', mine.k);
      } catch {
        if (ct === checkTicket.current) setResult(mac ? KEY_MAC_SAVE_FAILED : CHOICE_NOT_SAVED);
        setChecking(false);
        return;
      }
    }
    try {
      await store.saveSettings({ provider: mine.provider, model: mine.model });
    } catch (e) {
      console.warn('Could not save your provider choice; carrying on.', e);
    }
    setResult(READY_LINE);
    setChecking(false);
    onDone();
  };

  // Before an Ollama model is selected the card says where models can run; after, where this one does.
  const ollamaSelected = provider === 'ollama' ? selected : undefined;
  const ollamaNotice = !ollamaSelected
    ? { id: 'notice-ollama-choice', text: OLLAMA_CHOICE_NOTICE }
    : ollamaSelected.remote
      ? { id: 'notice-ollama-cloud', text: OLLAMA_CLOUD_NOTICE }
      : { id: 'notice-ollama-local', text: OLLAMA_LOCAL_NOTICE };
  const noticeIds = (id: string): string[] =>
    id === 'anthropic' ? ['notice-anthropic'] : id === 'ollama' ? [ollamaNotice.id] : [];
  const failed = result !== null && result !== READY_LINE;

  return (
    <section ref={root} className="mx-auto max-w-xl px-4 py-12" style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-4 text-2xl">Choose what powers the mentor</FocusHeading>
      <p className="mb-4 text-sm">{YOU_CHOOSE_NOTICE}</p>

      <div role="radiogroup" aria-label="Provider" className="grid gap-3 sm:grid-cols-2">
        {(
          [
            { id: 'anthropic', title: 'Anthropic', line: 'Your own API key', off: false },
            { id: 'ollama', title: 'Ollama', line: 'Local or Ollama cloud models', off: false },
            // OpenAI is withdrawn (the lead, 2026-11-25). A provider not yet offered would go here with `off: true`.
          ] as { id: Provider; title: string; line: string; off: boolean }[]
        ).map((c) => (
          <div
            key={c.id}
            onClick={() => !c.off && choose(c.id)}
            className={`rounded p-3 ${c.off ? '' : 'cursor-pointer'} ${FOCUS}`}
            // An unavailable card is marked by a dashed border and a muted title, not by fading its text.
            style={{
              ...BOX,
              borderColor: provider === c.id ? 'var(--accent)' : 'var(--line)',
              ...(c.off ? { borderStyle: 'dashed', color: 'var(--muted)' } : {}),
            }}
          >
            <input
              id={`provider-${c.id}`}
              type="radio"
              name="provider"
              className="sr-only"
              disabled={c.off || checking}
              checked={provider === c.id}
              aria-describedby={[`provider-${c.id}-line`, ...noticeIds(c.id)].join(' ')}
              onChange={() => !c.off && choose(c.id)}
            />
            <label htmlFor={`provider-${c.id}`} className="block font-semibold">
              {c.title}
            </label>
            <span id={`provider-${c.id}-line`} className="block text-sm" style={{ color: 'var(--muted)' }}>
              {c.line}
            </span>
            {c.id === 'anthropic' && (
              <p id="notice-anthropic" className="mt-2 text-sm">
                {ANTHROPIC_NOTICE}
              </p>
            )}
            {c.id === 'ollama' && (
              <p id={ollamaNotice.id} className="mt-2 text-sm">
                {ollamaNotice.text}
              </p>
            )}
          </div>
        ))}
      </div>

      {provider === 'anthropic' && (
        <div className="mt-5">
          <label htmlFor="anthropic-key" className="block font-semibold">
            Anthropic API key
          </label>
          <div className="mt-1 flex gap-2">
            <input
              id="anthropic-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={key}
              onChange={(e) => {
                setKeyText(e.target.value);
                checkTicket.current++;
                setModels(presetModels());
                setModel(preset?.model ?? null);
                setListError(null);
                setResult(null);
                loadedKey.current = null;
                ticket.current++;
                setLoading(false);
              }}
              ref={keyField}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadAnthropic();
              }}
              disabled={checking}
              className={`min-w-0 flex-1 rounded p-2 ${FOCUS}`}
              style={BOX}
            />
            <button
              ref={loadRef}
              type="button"
              onClick={loadAnthropic}
              disabled={!k || loading || checking}
              className={`rounded px-3 ${FOCUS}`}
              style={BOX}
            >
              Load models
            </button>
          </div>
          <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
            {mac ? KEY_MAC_SETUP_LINE : 'Kept in memory only; gone when you close this tab.'}
          </p>
          {import.meta.env.DEV && dev && (
            <p className="mt-1 text-sm" style={{ color: 'var(--muted)' }}>
              {DEV_KEY_LINE}
            </p>
          )}
        </div>
      )}

      <div className="mt-5">
          {models.length > 0 && (
            <div role="radiogroup" aria-label="Model" className="grid gap-2">
              {models.map((m) => (
                <div
                  key={m.id}
                  className={`relative rounded p-2 ${FOCUS}`}
                  style={{ ...BOX, borderColor: model === m.id ? 'var(--accent)' : 'var(--line)' }}
                >
                  <label className="flex cursor-pointer flex-wrap items-baseline gap-x-2 after:absolute after:inset-0 after:content-['']">
                    <input
                      type="radio"
                      name="model"
                      className="sr-only"
                      checked={model === m.id}
                      disabled={checking}
                      aria-describedby={m.detail ? `model-detail-${m.id}` : undefined}
                      onChange={() => {
                        checkTicket.current++;
                        setModel(m.id);
                      }}
                    />
                    <span className="font-semibold">{m.name}</span>
                    {provider === 'ollama' && (
                      <span className="text-sm" style={{ color: 'var(--muted)' }}>
                        {m.remote ? "in Ollama's cloud" : 'on this computer'}
                      </span>
                    )}
                    {provider === 'anthropic' && m.id === RECOMMENDED_ANTHROPIC_MODEL && (
                      <span className="text-sm" style={{ color: 'var(--muted)' }}>
                        Recommended
                      </span>
                    )}
                  </label>
                  {m.detail && (
                    <p id={`model-detail-${m.id}`} className="text-sm" style={{ color: 'var(--muted)' }}>
                      {m.detail}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
          {provider === 'anthropic' && models.some((m) => m.id === RECOMMENDED_ANTHROPIC_MODEL) && (
            <p className="mt-2 text-sm">{RECOMMENDATION_NOTE}</p>
          )}
          {provider === 'ollama' && models.length > 0 && (
            <>
              <p className="mt-2 text-sm">{OLLAMA_SIZE_LINE}</p>
              <p className="mt-1 text-sm">{RECOMMENDATION_NOTE}</p>
            </>
          )}
          <div className="mt-2" role="status">
            {loading && <p className="text-sm">Loading models…</p>}
            {listError && <p className="text-sm">{listError}</p>}
          </div>
          {listError && (
            <button
              ref={listRetryRef}
              type="button"
              onClick={provider === 'ollama' ? loadOllama : loadAnthropic}
              disabled={checking || (provider === 'anthropic' && !k)}
              className={`mt-2 rounded px-3 py-1 ${FOCUS}`}
              style={BOX}
            >
              Try again
            </button>
          )}
        </div>

      {model !== null && level !== null && (
        <p className="mt-5 text-sm" style={{ color: 'var(--muted)' }}>
          {estimateLine(level)}
        </p>
      )}

      <div className="mt-4 flex gap-3">
        <button
          ref={saveRef}
          type="button"
          onClick={testAndSave}
          disabled={!canSave}
          className={`rounded px-4 py-2 font-semibold disabled:opacity-50 ${FOCUS}`}
          style={BOX}
        >
          Test and save
        </button>
        {onLater && (
          <button
            type="button"
            onClick={() => {
              // A check still running must not save after the learner has chosen to set up later.
              checkTicket.current++;
              onLater();
            }}
            className={`rounded px-4 py-2 ${FOCUS}`}
            style={BOX}
          >
            Set up later
          </button>
        )}
        {onCancel && (
          <button
            type="button"
            onClick={() => {
              // A check still running must not save after the learner has cancelled.
              checkTicket.current++;
              onCancel();
            }}
            className={`rounded px-4 py-2 ${FOCUS}`} style={BOX}>
            Cancel
          </button>
        )}
      </div>
      <div role="status" className="mt-3 text-sm" style={{ minHeight: '1.5em' }}>
        {result}
      </div>
      {/* Said beside the buttons that finish setup, when the triage setup was for could not be opened offline. */}
      <OfflineLine />
      {failed && (
        <button ref={checkRetryRef} type="button" onClick={testAndSave} disabled={!canSave} className={`mt-2 rounded px-3 py-1 ${FOCUS}`} style={BOX}>
          Try again
        </button>
      )}
    </section>
  );
}
