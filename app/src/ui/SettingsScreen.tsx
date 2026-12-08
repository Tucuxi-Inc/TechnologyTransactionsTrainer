import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from 'react';
import type { Level } from '@/content/schema';
import { estimateLine } from '@/engine/calls';
import { withLevel } from '@/engine/levels';
import { modelCheck } from '@/provider/anthropic';
import type { CallResult, ModelInfo, Provider } from '@/provider/types';
import { ANTHROPIC_NOTICE, OLLAMA_CHOICE_NOTICE, OLLAMA_CLOUD_NOTICE, OLLAMA_LOCAL_NOTICE } from '@/legal/provider-notice';
import { checkImport, NEWER_EXPORT, type ExportFile, type Settings, type Store, type ThemeName } from '@/store/db';
import {
  CHOICE_NOT_SAVED,
  ERASE_CONFIRM,
  ERASE_FAILED,
  EXPORT_FAILED,
  exportFileName,
  GLOSSARY_GROUP,
  IMPORT_CONFIRM,
  IMPORT_FAILED,
  IMPORTED,
  LEVEL_GROUP,
  LICENCE_LINE,
  MENTOR_IN_USE,
  NO_MENTOR,
  NOT_AN_EXPORT,
} from '@/ui/copy-batch-1';
import { isDesktop, openOutside, RELEASES_URL, saveFile } from '@/platform/desktop';
import { NOTICES_HEADING } from '@/ui/copy-batch-11';
import { HOW_BUILT_LINK } from '@/ui/copy-batch-6';
import { PRIVACY_TITLE, TERMS_TITLE } from '@/legal/terms';
import { forgetStoredKey, getKey, hasStoredKey, PASSPHRASE_MIN, passphraseLength, rememberKey } from '@/store/keys';
import { OpenStoredKey } from '@/ui/firstrun/OpenStoredKey';
import {
  KEY_MAC_LINE,
  KEY_WEB_LINE,
  OUTSIDE_LINK_FAILED,
  PASSPHRASE_AGAIN_LABEL,
  PASSPHRASE_LABEL,
  PASSPHRASE_TOO_SHORT,
  PASSPHRASES_DIFFER,
  RELEASES_LINK,
  RELEASES_NOTE,
  REMEMBER_KEY,
  REMEMBER_KEY_NOTE,
} from '@/ui/copy-batch-9';
import { EXPORT_HOLDS_TRIAGES } from '@/ui/copy-batch-14';
import { failMessage } from '@/ui/failures';
import { READY_LINE } from '@/ui/firstrun/ProviderSetup';
import { FocusHeading } from '@/ui/FocusHeading';
import { FOCUS } from '@/ui/focus';
import { OWN_SCENARIOS_HEADING, ownRows } from '@/ui/Home';
import { DeleteOwn } from '@/ui/own/DeleteOwn';
import { PROVIDER_NAME } from '@/ui/own/SendNotice';
import { ThemeChoice, ThemeNow } from '@/ui/Shell';
import { OfflineLine } from '@/ui/OfflineLine';

export { exportFileName, READY_LINE };

/** The app's version, from package.json (vite.config.ts). */
declare const __APP_VERSION__: string;

/** No longer shown: on the web M106b (copy batch 9, KEY_WEB_LINE) replaced it in M4 Task 4b. Kept for the tests that assert its absence. */
export const KEY_LINE = 'Your key is kept in memory only. It is gone when this tab closes.';
export const OLLAMA_NO_KEY = 'Ollama needs no key.';
export const LEVEL_MECHANISM = 'How much help you get changes with how your sessions go.';
export const IMPORT_SENTENCE = 'Importing replaces everything saved in this browser with what is in the file.';
export const ERASE_SENTENCE =
  'This removes every session, your habit map and your settings from this browser, and forgets your key. It cannot be undone.';
/** No longer shown: M4 Task 7's links to the two texts replaced it. Kept for the tests that assert its absence. */
export const TERMS_LATER = 'The Terms of use and Privacy notice arrive before release.';

const QUIET = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };
const PRIMARY = { background: 'var(--accent)', color: 'var(--sheet)' };
const BUTTON = `rounded px-4 py-2 ${FOCUS}`;

const LEVELS: { value: Level; label: string }[] = [
  { value: 'guided', label: 'Guided' },
  { value: 'supported', label: 'Supported' },
  { value: 'independent', label: 'Independent' },
];
type Gloss = 'follow' | 'on' | 'off';
const GLOSSES: { value: Gloss; label: string; choice: boolean | null }[] = [
  { value: 'follow', label: 'Follow my level', choice: null },
  { value: 'on', label: 'On', choice: true },
  { value: 'off', label: 'Off', choice: false },
];
const glossOf = (choice: boolean | null): Gloss => (choice === null ? 'follow' : choice ? 'on' : 'off');
const LOOKS: { value: ThemeName; label: string }[] = [
  { value: 'dawn', label: 'River at dawn' },
  { value: 'lamplight', label: 'Lamplight' },
];

type Line = { text: string; kind: 'status' | 'alert' };
/** `own:{id}`: the Delete of that own scenario's row. */
type FocusTarget = 'importButton' | 'importCancel' | 'eraseButton' | 'eraseCancel' | 'exportLink' | 'exportButton' | `own:${string}`;

function Region({ title, id: given, children }: { title: string; id?: string; children: ReactNode }) {
  const own = useId();
  const id = given ?? own;
  return (
    <section aria-labelledby={id} className="mb-8">
      <h3 id={id} className="mb-3 text-xl font-semibold">
        {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * A place for a result or a failure: two live regions, both always present (a polite one for a result, an assertive one
 * for a failure), so what either later says is heard. The text goes in the one that matches; the other stays empty.
 */
function LiveLine({ line }: { line: Line | null }) {
  return (
    <div className="mt-2 text-sm">
      <p role="status">{line?.kind === 'status' ? line.text : ''}</p>
      <p role="alert">{line?.kind === 'alert' ? line.text : ''}</p>
    </div>
  );
}

/**
 * Settings: the mentor in use and its test, the look, the level and the glossary, the learner's data (their own scenarios, each
 * with Delete; export, import, erase), and the legal lines. It makes no network call of its own: Test calls the provider it is given,
 * and for an Ollama mentor it reads Ollama's model list through `listOllamaModels` (none of the learner's text) to name the provider
 * notice; nothing else here leaves the browser. A level chosen here applies from the next session; a session already begun keeps its own.
 */
export function SettingsScreen({
  store,
  provider,
  onChangeProvider,
  onErased,
  onBack,
  onImported,
  onOwnDeleted,
  onExplain,
  onKeyOpened,
  onLegal,
  imported = false,
  listOllamaModels,
  exportHoldsTriages = false,
}: {
  store: Store;
  /** The provider in use now; null when none is set up or usable. */
  provider: Provider | null;
  onChangeProvider: () => void;
  /** Everything was erased: the app starts again from Welcome. */
  onErased: () => void;
  onBack: () => void;
  /** An import replaced what this browser holds. */
  onImported?: () => void;
  /** One of the learner's own scenarios was deleted here (DeleteOwn, confirmed): it, its sessions and their quotes are gone. */
  onOwnDeleted?: () => void;
  /** "Legal and about"'s link (X31): how the mentor was built, with its about section. */
  onExplain?: () => void;
  /** Web only: the stored key was opened with its passphrase, so the key is in memory for this tab and the mentor may be usable. */
  onKeyOpened?: () => void;
  /**
   * "Legal and about"'s links to the Terms of use, the Privacy notice (M4 Task 7) and the Notices (M4 Task 8), on the web and the Mac
   * alike. Without it, the links are the reading routes `#terms`, `#privacy` and `#notices` themselves.
   */
  onLegal?: (doc: 'terms' | 'privacy' | 'notices') => void;
  /**
   * An import was done on this visit to Settings before it opened (M4 Task 7: the agreement came in front of it, because the file's
   * settings hold no agreement to these terms): it opens saying so (IMPORTED), as it would have had it stayed open.
   */
  imported?: boolean;
  /**
   * Ollama's own model list (its tags, which carry none of the learner's text), read only when the mentor in use is an Ollama model,
   * to say which provider notice applies: on this computer or in Ollama's cloud. Without it, or until it answers, the notice that
   * says it can be either.
   */
  listOllamaModels?: () => Promise<CallResult<ModelInfo[]>>;
  /**
   * Draft triage is on (built in and turned on): the export holds the documents uploaded and their triages, and the line under Export
   * everything says so (EXPORT_HOLDS_TRIAGES, the lead's ruling on A8). There is no way to leave them out. Off: no line.
   */
  exportHoldsTriages?: boolean;
}) {
  // PRD §9.3: the provider notice for the mentor in use, from the one source. An Ollama model's kind is what Ollama's list says.
  const [ollamaRemote, setOllamaRemote] = useState<{ model: string; remote: boolean } | null>(null);
  const ollamaModel = provider?.id === 'ollama' ? provider.model : null;
  useEffect(() => {
    if (ollamaModel === null || !listOllamaModels) return;
    let live = true;
    listOllamaModels()
      .then((r) => {
        const found = r.ok ? r.value.find((m) => m.id === ollamaModel) : undefined;
        if (live) setOllamaRemote(found ? { model: ollamaModel, remote: found.remote === true } : null);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ollamaModel, listOllamaModels]);
  const notice =
    provider?.id === 'anthropic'
      ? ANTHROPIC_NOTICE
      : ollamaModel === null
        ? null
        : ollamaRemote?.model !== ollamaModel
          ? OLLAMA_CHOICE_NOTICE
          : ollamaRemote.remote
            ? OLLAMA_CLOUD_NOTICE
            : OLLAMA_LOCAL_NOTICE;
  const [settings, setSettings] = useState<Settings | null>(null);
  const [choiceLine, setChoiceLine] = useState<Line | null>(null);
  const [testLine, setTestLine] = useState<Line | null>(null);
  const [testing, setTesting] = useState(false);
  const [exported, setExported] = useState<{ url: string; name: string } | null>(null);
  const [exportLine, setExportLine] = useState<Line | null>(null);
  const [pending, setPending] = useState<ExportFile | null>(null);
  const [importLine, setImportLine] = useState<Line | null>(imported ? { text: IMPORTED, kind: 'status' } : null);
  const [erasing, setErasing] = useState(false);
  const [eraseLine, setEraseLine] = useState<Line | null>(null);
  const [focusTo, setFocusTo] = useState<FocusTarget | null>(null);
  const busy = useRef(false);
  const mounted = useRef(true);
  const fileRef = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const lookId = useId();
  const levelId = useId();
  const levelHelpId = useId();
  const glossId = useId();
  const importLineId = useId();
  const eraseLineId = useId();
  const exportTriagesId = useId();
  const releasesNoteId = useId();
  // The Mac app (desktop/): a native Save As for the export, and the releases link. The web build shows neither.
  const desktop = isDesktop();
  const [releasesLine, setReleasesLine] = useState<Line | null>(null);
  const openReleases = async () => {
    setReleasesLine(null);
    try {
      await openOutside(RELEASES_URL);
    } catch (e) {
      console.warn('Could not open the releases page.', e);
      if (mounted.current) setReleasesLine({ text: OUTSIDE_LINK_FAILED, kind: 'alert' });
    }
  };

  // Remember on this device (M4 Task 4b), on the web only: the Mac keeps the key in the Keychain and never offers it. `memKey`: a key
  // is in memory for this tab; `stored`: this browser holds the sealed key; `choosing`: the box is ticked and a passphrase is asked for.
  const web = !desktop;
  const [memKey, setMemKey] = useState(() => web && getKey('anthropic') !== null);
  const [stored, setStored] = useState(() => web && hasStoredKey());
  const [choosing, setChoosing] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  // Remembering asks for the passphrase twice (M126); opening a stored key asks once.
  const [passphraseAgain, setPassphraseAgain] = useState('');
  /** Neither passphrase is kept on the screen once its step closes or succeeds. */
  const clearPassphrases = () => {
    setPassphrase('');
    setPassphraseAgain('');
  };
  const [keyLine, setKeyLine] = useState<Line | null>(null);
  const sealing = useRef(false);
  const passId = useId();
  const passAgainId = useId();
  const rememberNoteId = useId();
  // The stored key is asked for when it is there and no key is in memory (a new tab); otherwise the key in memory may be remembered.
  const askPassphrase = web && stored && !memKey;
  const offerRemember = web && !askPassphrase && (provider?.id === 'anthropic' || memKey);
  /**
   * Remember on this device: seal the key in memory under the passphrase typed, once it is at least PASSPHRASE_MIN characters (M125)
   * and typed the same twice (M127). Neither rule met, nothing is sealed. One press, one attempt.
   */
  const remember = async () => {
    if (sealing.current || (!passphrase && !passphraseAgain)) return;
    if (passphrase !== passphraseAgain) return setKeyLine({ text: PASSPHRASES_DIFFER, kind: 'alert' });
    if (passphraseLength(passphrase) < PASSPHRASE_MIN) return setKeyLine({ text: PASSPHRASE_TOO_SHORT, kind: 'alert' });
    sealing.current = true;
    setKeyLine(null);
    try {
      await rememberKey('anthropic', passphrase);
      if (!mounted.current) return;
      setStored(true);
      setChoosing(false);
      clearPassphrases();
    } catch (e) {
      console.warn('Could not remember the key on this device.', e);
      if (mounted.current) setKeyLine({ text: CHOICE_NOT_SAVED, kind: 'alert' });
    } finally {
      sealing.current = false;
    }
  };
  /** A new tab: the stored key was opened with its passphrase (OpenStoredKey), so the key is in memory for this tab. */
  const storedOpened = () => {
    setMemKey(true);
    onKeyOpened?.();
  };
  /** The stored key was forgotten (OpenStoredKey's M111, or the box unticked): the key in memory, if any, stays for this tab. */
  const storedForgotten = () => {
    setStored(false);
    setChoosing(false);
    clearPassphrases();
    setKeyLine(null);
  };
  /** Untick the box with a key stored: the sealed key leaves this browser. */
  const forgetStored = () => {
    try {
      forgetStoredKey();
    } catch (e) {
      console.warn('Could not forget the stored key.', e);
      setKeyLine({ text: CHOICE_NOT_SAVED, kind: 'alert' });
      return;
    }
    storedForgotten();
  };
  const toggleRemember = (on: boolean) => {
    setKeyLine(null);
    if (on) return setChoosing(true);
    if (stored) return forgetStored();
    setChoosing(false);
    clearPassphrases();
  };

  const chooseTheme = useContext(ThemeChoice);
  const themeNow = useContext(ThemeNow);

  useEffect(() => {
    mounted.current = true;
    let live = true;
    store
      .getSettings()
      .then((s) => live && setSettings(s))
      .catch((e: unknown) => console.warn('Could not read saved settings.', e));
    return () => {
      live = false;
      mounted.current = false;
    };
  }, [store]);

  // The learner's own scenarios, by id and title in the store's order (Home's rows), read as Settings opens and after each delete.
  const [own, setOwn] = useState<{ id: string; title: string }[] | null>(null);
  const ownHeadingId = useId();
  const readOwn = () =>
    store
      .allScenarios<{ id?: unknown; title?: unknown; source?: unknown }>()
      .then(ownRows)
      .catch((e: unknown) => {
        console.warn('Could not read your own scenarios; they are not listed here.', e);
        return [];
      });
  useEffect(() => {
    let live = true;
    void readOwn().then((rows) => live && setOwn(rows));
    return () => {
      live = false;
    };
    // readOwn reads the store, which is the only dependency
  }, [store]);
  /** A delete here went through: the list is read again, and focus goes to the next row's Delete, else to Export everything. */
  const ownDeleted = async (id: string) => {
    const before = own ?? [];
    const next = before[before.findIndex((o) => o.id === id) + 1];
    onOwnDeleted?.();
    const rows = await readOwn();
    if (!mounted.current) return;
    setOwn(rows);
    setFocusTo(next && rows.some((r) => r.id === next.id) ? `own:${next.id}` : 'exportButton');
  };

  // A test's result belongs to the provider it tested.
  useEffect(() => setTestLine(null), [provider]);

  // The export file's address is let go when it is replaced and when Settings closes.
  useEffect(() => (exported ? () => URL.revokeObjectURL(exported.url) : undefined), [exported]);

  // Focus after a step of Export, Import or Erase, in the commit that shows the step's result.
  useLayoutEffect(() => {
    if (!focusTo) return;
    const sel = focusTo.startsWith('own:') ? `[data-own-row="${CSS.escape(focusTo.slice(4))}"] [data-delete]` : `[data-focus="${focusTo}"]`;
    root.current?.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
    setFocusTo(null);
  }, [focusTo]);

  const theme: ThemeName = themeNow ?? settings?.theme ?? 'dawn';
  const pickTheme = (name: ThemeName) => {
    if (chooseTheme) return chooseTheme(name);
    store.saveSettings({ theme: name }).catch((e: unknown) => console.warn('Could not save the theme.', e));
  };

  /** A choice in Learning, written to the settings read afresh; one that could not be saved leaves the stored one showing. */
  const save = async (patch: (s: Settings) => Partial<Settings> | null) => {
    try {
      const s = await store.getSettings();
      const p = patch(s);
      const saved = p ? await store.saveSettings(p) : s;
      if (!mounted.current) return;
      setSettings(saved);
      setChoiceLine(null);
    } catch (e) {
      console.warn('Could not save your choice.', e);
      if (mounted.current) setChoiceLine({ text: CHOICE_NOT_SAVED, kind: 'alert' });
    }
  };
  const chooseLevel = (to: Level) => save((s) => (s.level === to ? null : withLevel(s, to, 'chosen', Date.now())));
  const chooseGloss = (choice: boolean | null) => save(() => ({ glossaryChoice: choice }));

  // A ref, not the state: two presses in one task (before a render) see the first press's mark, so only one check is made.
  const testingNow = useRef(false);
  const test = async () => {
    if (!provider || testingNow.current) return;
    testingNow.current = true;
    setTesting(true);
    setTestLine(null);
    const r = await modelCheck(provider).catch(() => ({ ok: false as const, reason: 'provider' as const }));
    testingNow.current = false;
    if (!mounted.current) return;
    setTesting(false);
    setTestLine(r.ok ? { text: READY_LINE, kind: 'status' } : { text: failMessage(provider.id, r.reason, 'setup'), kind: 'alert' });
  };

  const exportAll = async () => {
    setExportLine(null);
    try {
      const file = await store.exportAll();
      if (desktop) {
        // The Mac app's window ignores a download link: a native Save As instead (platform/desktop.ts). Dismissing it is no failure.
        await saveFile(exportFileName(new Date()), JSON.stringify(file, null, 2));
        return;
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }));
      if (!mounted.current) return URL.revokeObjectURL(url);
      setExported({ url, name: exportFileName(new Date()) });
      setFocusTo('exportLink');
    } catch (e) {
      console.warn('Could not make the export file.', e);
      if (!mounted.current) return;
      setExported(null);
      setExportLine({ text: EXPORT_FAILED, kind: 'alert' });
    }
  };

  const startImport = () => {
    setErasing(false);
    setEraseLine(null);
    fileRef.current?.click();
  };
  const fileChosen = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportLine(null);
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      parsed = undefined;
    }
    if (!mounted.current) return;
    // The file is read after the chooser returns. A learner who moved on meanwhile keeps their place (Task 19's rule): focus is moved
    // only if it is still on "Import from a file", or on nothing.
    const active = document.activeElement;
    const stillHere = active === null || active === document.body || (active instanceof HTMLElement && active.dataset.focus === 'importButton');
    try {
      setPending(checkImport(parsed));
      setErasing(false);
      if (stillHere) setFocusTo('importCancel');
    } catch (e) {
      setPending(null);
      // The check's own sentence for a newer version's export (it says what to do); line 7 for anything else.
      setImportLine({ text: e instanceof Error && e.message === NEWER_EXPORT ? NEWER_EXPORT : NOT_AN_EXPORT, kind: 'alert' });
      if (stillHere) setFocusTo('importButton');
    }
  };
  const confirmImport = async () => {
    if (!pending || busy.current) return;
    busy.current = true;
    try {
      await store.importAll(pending);
    } catch (e) {
      console.warn('Could not import the file; nothing was replaced.', e);
      busy.current = false;
      if (!mounted.current) return;
      setPending(null);
      setImportLine({ text: IMPORT_FAILED, kind: 'alert' });
      setFocusTo('importButton');
      return;
    }
    busy.current = false;
    const fresh = await store.getSettings().catch(() => null);
    if (!mounted.current) return;
    if (fresh) setSettings(fresh);
    // The own scenarios listed are the file's now.
    void readOwn().then((rows) => mounted.current && setOwn(rows));
    setPending(null);
    setImportLine({ text: IMPORTED, kind: 'status' });
    setFocusTo('importButton');
    onImported?.();
  };
  const cancelImport = () => {
    setPending(null);
    setFocusTo('importButton');
  };

  const askErase = () => {
    setPending(null);
    setEraseLine(null);
    setErasing(true);
    setFocusTo('eraseCancel');
  };
  const confirmErase = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await store.eraseAll();
    } catch (e) {
      console.warn('Could not erase everything.', e);
      busy.current = false;
      if (!mounted.current) return;
      setErasing(false);
      setEraseLine({ text: ERASE_FAILED, kind: 'alert' });
      setFocusTo('eraseButton');
      return;
    }
    busy.current = false;
    onErased();
  };
  const cancelErase = () => {
    setErasing(false);
    setFocusTo('eraseButton');
  };
  const escapeTo = (cancel: () => void) => (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cancel();
    }
  };

  return (
    <div ref={root} className="mx-auto max-w-xl px-4 py-10" style={{ fontFamily: 'var(--font-ui)' }}>
      <FocusHeading className="mb-6 text-2xl">Settings</FocusHeading>

      <Region title="Mentor">
        <p className="mb-2">{provider ? MENTOR_IN_USE(PROVIDER_NAME[provider.id], provider.model) : NO_MENTOR}</p>
        {notice && <p className="mb-2 text-sm">{notice}</p>}
        {(provider?.id === 'anthropic' || askPassphrase) && <p className="mb-2 text-sm">{desktop ? KEY_MAC_LINE : KEY_WEB_LINE}</p>}
        {offerRemember && (
          <div className="mb-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={stored || choosing}
                onChange={(e) => toggleRemember(e.target.checked)}
                aria-describedby={rememberNoteId}
                className={FOCUS}
              />
              {REMEMBER_KEY}
            </label>
            <p id={rememberNoteId} className="mt-1" style={{ color: 'var(--muted)' }}>
              {REMEMBER_KEY_NOTE}
            </p>
          </div>
        )}
        {offerRemember && choosing && !stored && (
          // Remembering: the passphrase twice (M109, M126), at least PASSPHRASE_MIN characters.
          <form
            className="mb-3 flex flex-wrap items-end gap-2 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void remember();
            }}
          >
            {(
              [
                [passId, PASSPHRASE_LABEL, passphrase, setPassphrase],
                [passAgainId, PASSPHRASE_AGAIN_LABEL, passphraseAgain, setPassphraseAgain],
              ] as const
            ).map(([id, label, value, set]) => (
              <span key={id} className="flex flex-col gap-1">
                <label htmlFor={id}>{label}</label>
                <input
                  id={id}
                  type="password"
                  autoComplete="new-password"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  className={`rounded px-2 py-1 ${FOCUS}`}
                  style={{ border: '1px solid var(--line)', background: 'var(--sheet)', color: 'inherit' }}
                />
              </span>
            ))}
            <button type="submit" className={BUTTON} style={QUIET}>
              Continue
            </button>
          </form>
        )}
        {offerRemember && <LiveLine line={keyLine} />}
        {askPassphrase && (
          // A second way in to the stored key (the first is the step a new tab opens on); here Forget is offered from the first.
          <OpenStoredKey onOpened={storedOpened} onForgotten={storedForgotten} forgetAtOnce />
        )}
        {provider?.id === 'ollama' && <p className="mb-2 text-sm">{OLLAMA_NO_KEY}</p>}
        {settings && <p className="mb-2 text-sm">{estimateLine(settings.level)}</p>}
        <div className="flex flex-wrap gap-2">
          {provider && (
            // Marked unavailable while its call runs, not disabled: a disabled button that has focus drops it to the page.
            // test() refuses a second press while one runs.
            <button type="button" onClick={() => void test()} aria-disabled={testing} className={BUTTON} style={QUIET}>
              Test
            </button>
          )}
          <button type="button" onClick={onChangeProvider} className={BUTTON} style={QUIET}>
            Change provider
          </button>
        </div>
        <LiveLine line={testLine} />
      </Region>

      <Region title="Look" id={lookId}>
        {/* Named by the section's own heading. */}
        <div role="radiogroup" aria-labelledby={lookId} className="flex flex-col gap-2">
          {LOOKS.map((l) => (
            <label key={l.value} className="flex items-center gap-2">
              <input type="radio" name="look" checked={theme === l.value} onChange={() => pickTheme(l.value)} className={FOCUS} />
              {l.label}
            </label>
          ))}
        </div>
      </Region>

      <Region title="Learning">
        {settings && (
          <>
            <div role="radiogroup" aria-labelledby={levelId} aria-describedby={levelHelpId} className="mb-5 flex flex-col gap-2">
              <p id={levelId} className="font-semibold">
                {LEVEL_GROUP}
              </p>
              {LEVELS.map((l) => (
                <label key={l.value} className="flex items-center gap-2">
                  <input type="radio" name="level" checked={settings.level === l.value} onChange={() => void chooseLevel(l.value)} className={FOCUS} />
                  {l.label}
                </label>
              ))}
              <p id={levelHelpId} className="text-sm" style={{ color: 'var(--muted)' }}>
                {LEVEL_MECHANISM}
              </p>
            </div>
            <div role="radiogroup" aria-labelledby={glossId} className="flex flex-col gap-2">
              <p id={glossId} className="font-semibold">
                {GLOSSARY_GROUP}
              </p>
              {GLOSSES.map((g) => (
                <label key={g.value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="glossary"
                    checked={glossOf(settings.glossaryChoice) === g.value}
                    onChange={() => void chooseGloss(g.choice)}
                    className={FOCUS}
                  />
                  {g.label}
                </label>
              ))}
            </div>
          </>
        )}
        <LiveLine line={choiceLine} />
      </Region>

      <Region title="Your data">
        {own && own.length > 0 && (
          <div className="mb-6">
            <h4 id={ownHeadingId} className="mb-2 font-semibold">
              {OWN_SCENARIOS_HEADING}
            </h4>
            <ul aria-labelledby={ownHeadingId} className="grid gap-3">
              {own.map((o) => (
                <li key={o.id} data-own-row={o.id} className="rounded p-3" style={{ border: '1px solid var(--line)' }}>
                  <span data-own-title="" className="mb-2 block">
                    {o.title}
                  </span>
                  <DeleteOwn scenarioId={o.id} store={store} onDeleted={() => void ownDeleted(o.id)} />
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="mb-4">
          <button
            type="button"
            data-focus="exportButton"
            aria-describedby={exportHoldsTriages ? exportTriagesId : undefined}
            onClick={() => void exportAll()}
            className={BUTTON}
            style={QUIET}
          >
            Export everything
          </button>
          {exportHoldsTriages && (
            <p id={exportTriagesId} className="mt-2 text-sm">
              {EXPORT_HOLDS_TRIAGES}
            </p>
          )}
          {exported && (
            <p className="mt-2">
              <a href={exported.url} download={exported.name} data-focus="exportLink" className={`underline ${FOCUS}`} style={{ color: 'var(--accent)' }}>
                {exported.name}
              </a>
            </p>
          )}
          <LiveLine line={exportLine} />
        </div>

        <div className="mb-4" onKeyDown={pending ? escapeTo(cancelImport) : undefined}>
          {!pending ? (
            <button type="button" data-focus="importButton" onClick={startImport} className={BUTTON} style={QUIET}>
              Import from a file
            </button>
          ) : (
            <>
              <p id={importLineId} className="mb-2">
                {IMPORT_SENTENCE}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void confirmImport()} aria-describedby={importLineId} className={`${BUTTON} font-semibold`} style={PRIMARY}>
                  {IMPORT_CONFIRM}
                </button>
                <button type="button" data-focus="importCancel" onClick={cancelImport} aria-describedby={importLineId} className={BUTTON} style={QUIET}>
                  Cancel
                </button>
              </div>
            </>
          )}
          <input ref={fileRef} type="file" accept="application/json,.json" hidden data-import-file="" onChange={(e) => void fileChosen(e)} />
          <LiveLine line={importLine} />
        </div>

        <div onKeyDown={erasing ? escapeTo(cancelErase) : undefined}>
          {!erasing ? (
            <button type="button" data-focus="eraseButton" onClick={askErase} className={BUTTON} style={QUIET}>
              Erase everything
            </button>
          ) : (
            <>
              <p id={eraseLineId} className="mb-2">
                {ERASE_SENTENCE}
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void confirmErase()} aria-describedby={eraseLineId} className={`${BUTTON} font-semibold`} style={PRIMARY}>
                  {ERASE_CONFIRM}
                </button>
                <button type="button" data-focus="eraseCancel" onClick={cancelErase} aria-describedby={eraseLineId} className={BUTTON} style={QUIET}>
                  Cancel
                </button>
              </div>
            </>
          )}
          <LiveLine line={eraseLine} />
        </div>
      </Region>

      <Region title="Legal and about">
        <p className="mb-2">{LICENCE_LINE}</p>
        <p className="mb-2">Version {__APP_VERSION__}</p>
        {desktop && (
          // The Mac app's only way to a new version: the releases page, opened in the browser when pressed. Nothing checks on its own.
          <div className="mb-2">
            <p>
              <a
                href={RELEASES_URL}
                data-releases=""
                onClick={(e) => {
                  e.preventDefault();
                  void openReleases();
                }}
                aria-describedby={releasesNoteId}
                className={`underline ${FOCUS}`}
                style={{ color: 'var(--accent)' }}
              >
                {RELEASES_LINK}
              </a>
            </p>
            <p id={releasesNoteId} className="text-sm" style={{ color: 'var(--muted)' }}>
              {RELEASES_NOTE}
            </p>
            <LiveLine line={releasesLine} />
          </div>
        )}
        {/* M4 Task 7: the two texts, in place of TERMS_LATER, on the web and the Mac alike. */}
        <p className="mb-2 flex flex-wrap gap-4">
          {(
            [
              ['terms', TERMS_TITLE],
              ['privacy', PRIVACY_TITLE],
              ['notices', NOTICES_HEADING],
            ] as const
          ).map(([doc, label]) => (
            <a
              key={doc}
              href={`#${doc}`}
              data-legal={doc}
              onClick={(e) => {
                if (!onLegal) return;
                e.preventDefault();
                onLegal(doc);
              }}
              className={`underline ${FOCUS}`}
              style={{ color: 'var(--accent)' }}
            >
              {label}
            </a>
          ))}
        </p>
        {onExplain && (
          // X31: the explainer, whose about section is the app's about page.
          <p className="mb-2">
            <button
              type="button"
              data-how-built=""
              onClick={() => onExplain()}
              className={`rounded font-semibold underline underline-offset-2 ${FOCUS}`}
              style={{ color: 'var(--accent)', background: 'var(--sheet)' }}
            >
              {HOW_BUILT_LINK}
            </button>
          </p>
        )}
      </Region>

      <button type="button" onClick={onBack} className={BUTTON} style={QUIET}>
        Back
      </button>
      {/* Said beside Back, the control that opens the triage again. */}
      <OfflineLine />
    </div>
  );
}
