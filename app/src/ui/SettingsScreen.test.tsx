import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { estimateLine } from '@/engine/calls';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { startSession } from '@/engine/session';
import { ScriptGates, ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { NEWER_EXPORT, openStore, type ExportFile, type Store } from '@/store/db';
import { forgetKeys, getKey, hasStoredKey, SEALED_KEY_ITEM, setKey } from '@/store/keys';
import {
  CHOICE_NOT_SAVED,
  ERASE_FAILED,
  EXPORT_FAILED,
  GLOSSARY_GROUP,
  IMPORT_FAILED,
  IMPORTED,
  LEVEL_GROUP,
  LICENCE_LINE,
  MENTOR_IN_USE,
  NO_MENTOR,
  NOT_AN_EXPORT,
} from '@/ui/copy-batch-1';
import {
  FORGET_STORED_KEY,
  KEY_WEB_LINE,
  PASSPHRASE_AGAIN_LABEL,
  PASSPHRASE_FAILED,
  PASSPHRASE_LABEL,
  PASSPHRASE_TOO_SHORT,
  PASSPHRASES_DIFFER,
  REMEMBER_KEY,
  REMEMBER_KEY_NOTE,
} from '@/ui/copy-batch-9';
import { sealKey } from '@/store/vault';
import { ANTHROPIC_NOTICE, OLLAMA_CHOICE_NOTICE, OLLAMA_CLOUD_NOTICE, OLLAMA_LOCAL_NOTICE } from '@/legal/provider-notice';
import type { CallResult, ModelInfo } from '@/provider/types';
import { failMessage } from '@/ui/failures';
import { ownAt, ownScenario } from '@/engine/own/own-test-kit';
import { OWN_SCENARIOS_HEADING } from '@/ui/Home';
import { DELETE_OWN_LINE } from '@/ui/own/DeleteOwn';
import { Shell } from '@/ui/Shell';
import {
  ERASE_SENTENCE,
  exportFileName,
  IMPORT_SENTENCE,
  KEY_LINE,
  LEVEL_MECHANISM,
  OLLAMA_NO_KEY,
  READY_LINE,
  SettingsScreen,
  TERMS_LATER,
} from './SettingsScreen';

const SECRET = 'sk-test-not-a-real-key-123';
const VERSION: string = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')).version;

let store: Store;
let blobs: Blob[];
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
  blobs = [];
  URL.createObjectURL = vi.fn((b: Blob) => {
    blobs.push(b);
    return `blob:test/${blobs.length}`;
  });
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  forgetKeys();
});

/** A provider named `id`/`model` whose calls the script answers, and a record of every call it was asked to make. */
function scripted(id: Provider['id'], model: string, script: ScriptEntry[] = []) {
  const calls: string[] = [];
  const s = new ScriptedProvider(script, { onCall: (c) => calls.push(c.purpose) });
  const p: Provider = { id, model, listModels: () => s.listModels(), structured: (r) => s.structured(r), text: (r) => s.text(r) };
  return { p, calls };
}

function renderSettings(over: Partial<Parameters<typeof SettingsScreen>[0]> = {}) {
  const props = {
    store,
    provider: scripted('ollama', 'qwen3:14b').p,
    onChangeProvider: vi.fn(),
    onErased: vi.fn(),
    onBack: vi.fn(),
    onImported: vi.fn(),
    ...over,
  };
  const view = render(
    <Shell store={props.store}>
      <SettingsScreen {...props} />
    </Shell>,
  );
  return { ...view, props, user: userEvent.setup() };
}

const region = (name: string) => screen.getByRole('region', { name });
const importInput = (c: HTMLElement) => c.querySelector<HTMLInputElement>('[data-import-file]')!;
const fileOf = (text: string) => new File([text], 'export.json', { type: 'application/json' });
/** What the store holds, without the moment it was read. */
const held = async (s: Store = store) => {
  const { exportedAt: _drop, ...rest } = await s.exportAll();
  return rest;
};

test('each section is a labelled region and every control has a name', async () => {
  const { user } = renderSettings();
  expect(screen.getByRole('heading', { level: 2, name: 'Settings' })).toHaveFocus();
  await screen.findByRole('radiogroup', { name: LEVEL_GROUP });
  for (const name of ['Mentor', 'Look', 'Learning', 'Your data', 'Legal and about']) {
    expect(within(region(name)).getByRole('heading', { level: 3, name })).toBeInTheDocument();
  }
  // The two Learning groups are named by lines 3 and 4; Look by its heading. The level group carries the mechanism line.
  expect(within(region('Look')).getByRole('radiogroup', { name: 'Look' })).toBeInTheDocument();
  expect(screen.getByRole('radiogroup', { name: LEVEL_GROUP })).toHaveAccessibleDescription(LEVEL_MECHANISM);
  expect(screen.getByRole('radiogroup', { name: GLOSSARY_GROUP })).toBeInTheDocument();
  const radios = (g: string) => within(screen.getByRole('radiogroup', { name: g })).getAllByRole('radio').map((r) => r.closest('label')!.textContent);
  expect(radios('Look')).toEqual(['River at dawn', 'Lamplight']);
  expect(radios(LEVEL_GROUP)).toEqual(['Guided', 'Supported', 'Independent']);
  expect(radios(GLOSSARY_GROUP)).toEqual(['Follow my level', 'On', 'Off']);

  const settings = screen.getByRole('heading', { level: 2, name: 'Settings' }).parentElement!;
  const controls = [...within(settings).queryAllByRole('button'), ...within(settings).queryAllByRole('radio'), ...within(settings).queryAllByRole('link')];
  expect(controls.length).toBeGreaterThan(0);
  for (const c of controls) expect(c).toHaveAccessibleName();
  expect(within(settings).getAllByRole('button').map((b) => b.textContent)).toEqual([
    'Test', 'Change provider', 'Export everything', 'Import from a file', 'Erase everything', 'Back',
  ]);

  // Every button and each radio group is reached by Tab, in order.
  const reached = new Set<Element>();
  for (let i = 0; i < 30; i++) {
    await user.tab();
    if (document.activeElement) reached.add(document.activeElement);
  }
  for (const b of within(settings).getAllByRole('button')) expect(reached.has(b)).toBe(true);
  for (const g of within(settings).getAllByRole('radiogroup')) expect([...reached].some((el) => g.contains(el))).toBe(true);

  // The legal lines.
  expect(within(region('Legal and about')).getByText(LICENCE_LINE)).toBeInTheDocument();
  expect(within(region('Legal and about')).getByText(`Version ${VERSION}`)).toBeInTheDocument();
  // M4 Task 7: the Terms of use and the Privacy notice, in place of TERMS_LATER.
  expect(within(region('Legal and about')).queryByText(TERMS_LATER)).toBeNull();
  expect(within(region('Legal and about')).getByRole('link', { name: 'Terms of use' })).toHaveAttribute('href', '#terms');
  expect(within(region('Legal and about')).getByRole('link', { name: 'Privacy notice' })).toHaveAttribute('href', '#privacy');
  // M4 Task 8: the notices (M136).
  expect(within(region('Legal and about')).getByRole('link', { name: 'Notices' })).toHaveAttribute('href', '#notices');
});

test('the mentor line names the provider and model, says where the key is kept, and with none says so and offers no Test', async () => {
  const one = renderSettings({ provider: scripted('anthropic', 'claude-x').p });
  expect(within(region('Mentor')).getByText(MENTOR_IN_USE('Anthropic', 'claude-x'))).toBeInTheDocument();
  expect(MENTOR_IN_USE('Anthropic', 'claude-x')).toBe('Your mentor: Anthropic, model claude-x.');
  // M106b, which replaced the memory-only line on the web (M4 Task 4b).
  expect(within(region('Mentor')).getByText(KEY_WEB_LINE)).toBeInTheDocument();
  expect(within(region('Mentor')).queryByText(KEY_LINE)).toBeNull();
  expect(within(region('Mentor')).queryByText(OLLAMA_NO_KEY)).toBeNull();
  one.unmount();
  const two = renderSettings();
  expect(within(region('Mentor')).getByText(MENTOR_IN_USE('Ollama', 'qwen3:14b'))).toBeInTheDocument();
  expect(within(region('Mentor')).getByText(OLLAMA_NO_KEY)).toBeInTheDocument();
  expect(within(region('Mentor')).queryByText(KEY_WEB_LINE)).toBeNull();
  expect(within(region('Mentor')).queryByText(KEY_LINE)).toBeNull();
  // Ollama has no key, so nothing is offered to remember.
  expect(within(region('Mentor')).queryByRole('checkbox', { name: REMEMBER_KEY })).toBeNull();
  two.unmount();
  const three = renderSettings({ provider: null });
  expect(within(region('Mentor')).getByText(NO_MENTOR)).toBeInTheDocument();
  expect(within(region('Mentor')).queryByRole('button', { name: 'Test' })).toBeNull();
  await three.user.click(within(region('Mentor')).getByRole('button', { name: 'Change provider' }));
  expect(three.props.onChangeProvider).toHaveBeenCalledTimes(1);
});

test('Test reports ready, or the provider\'s own failure sentence, and stores nothing', async () => {
  await store.saveSettings({ provider: 'ollama', model: 'qwen3:14b' });
  const before = await held();
  const good = scripted('ollama', 'qwen3:14b', [{ purpose: 'model_check', reply: { ready: true } }]);
  const one = renderSettings({ provider: good.p });
  await one.user.click(screen.getByRole('button', { name: 'Test' }));
  expect(await within(region('Mentor')).findByText(READY_LINE)).toHaveAttribute('role', 'status');
  expect(good.calls).toEqual(['model_check']);
  expect(await held()).toEqual(before);
  one.unmount();

  for (const [id, reason] of [['ollama', 'auth'], ['anthropic', 'auth'], ['ollama', 'network']] as const) {
    const bad = scripted(id, 'm', [{ purpose: 'model_check', reply: { fail: reason } }]);
    const view = renderSettings({ provider: bad.p });
    await view.user.click(screen.getByRole('button', { name: 'Test' }));
    // Test's own line, the Mentor section's last (with Anthropic on the web, Remember on this device has its line above it).
    const alert = (await within(region('Mentor')).findAllByRole('alert')).at(-1)!;
    await waitFor(() => expect(alert).toHaveTextContent(failMessage(id, reason, 'setup')));
    expect(within(region('Mentor')).queryByText(READY_LINE)).toBeNull();
    expect(await held()).toEqual(before);
    view.unmount();
  }
});

test('a second press of Test while a check runs makes no call, even two presses in one task; another check is made once it is over', async () => {
  // The check is held on a gate until the test opens it.
  const gates = new ScriptGates();
  const calls: string[] = [];
  const s = new ScriptedProvider(
    [
      { purpose: 'model_check', reply: { ready: true }, gate: 'one' },
      { purpose: 'model_check', reply: { ready: true } },
    ],
    { gates, onCall: (c) => calls.push(c.purpose) },
  );
  const p: Provider = { id: 'ollama', model: 'm', listModels: () => s.listModels(), structured: (r) => s.structured(r), text: (r) => s.text(r) };
  const view = renderSettings({ provider: p });
  const button = screen.getByRole('button', { name: 'Test' });
  // Two clicks in one task, with no render between them.
  button.click();
  button.click();
  expect(calls).toEqual(['model_check']);
  await waitFor(() => expect(button).toHaveAttribute('aria-disabled', 'true'));
  await view.user.click(button);
  expect(calls).toEqual(['model_check']);
  gates.open('one');
  await within(region('Mentor')).findByText(READY_LINE);
  await view.user.click(button);
  await waitFor(() => expect(calls).toEqual(['model_check', 'model_check']));
});

test('a result and a failure each land in a live region that was already on the page, the failure in an assertive one', async () => {
  // Each place for a result keeps one polite and one assertive region from the first render: a screen reader announces a
  // change inside an existing live region, not a region whose role is swapped as its text arrives.
  const view = renderSettings({ provider: scripted('ollama', 'm', [{ purpose: 'model_check', reply: { fail: 'network' } }]).p });
  await screen.findByRole('radiogroup', { name: LEVEL_GROUP });
  const mentor = within(region('Mentor'));
  const [status] = mentor.getAllByRole('status');
  const [alert] = mentor.getAllByRole('alert');
  expect(mentor.getAllByRole('status')).toHaveLength(1);
  expect(mentor.getAllByRole('alert')).toHaveLength(1);
  expect(status).toHaveTextContent('');
  expect(alert).toHaveTextContent('');
  await view.user.click(screen.getByRole('button', { name: 'Test' }));
  await waitFor(() => expect(alert).toHaveTextContent(failMessage('ollama', 'network', 'setup')));
  expect(alert).toHaveAttribute('role', 'alert');
  expect(alert.isConnected).toBe(true);
  expect(status).toHaveTextContent('');
  view.unmount();

  // And a result in the polite one, likewise present before it.
  const ok = renderSettings({ provider: scripted('ollama', 'm', [{ purpose: 'model_check', reply: { ready: true } }]).p });
  const politeBefore = within(region('Mentor')).getByRole('status');
  await ok.user.click(screen.getByRole('button', { name: 'Test' }));
  await waitFor(() => expect(politeBefore).toHaveTextContent(READY_LINE));
  expect(within(region('Mentor')).getByRole('alert')).toHaveTextContent('');
  // Every place in Your data has both from the start, one per place: export, import, erase.
  expect(within(region('Your data')).getAllByRole('status')).toHaveLength(3);
  expect(within(region('Your data')).getAllByRole('alert')).toHaveLength(3);
  expect(within(region('Learning')).getAllByRole('alert')).toHaveLength(1);
});

test('the Look radios show the look in effect and switch it, as the header does', async () => {
  const { user } = renderSettings();
  const dawn = await screen.findByRole('radio', { name: 'River at dawn' });
  await waitFor(() => expect(dawn).toBeChecked());
  await user.click(screen.getByRole('radio', { name: 'Lamplight' }));
  await waitFor(() => expect(document.documentElement.dataset.theme).toBe('lamplight'));
  expect(screen.getByRole('button', { name: 'Switch to River at dawn' })).toBeInTheDocument();
  await waitFor(async () => expect((await store.getSettings()).theme).toBe('lamplight'));
  await user.click(screen.getByRole('button', { name: 'Switch to River at dawn' }));
  await waitFor(() => expect(dawn).toBeChecked());
});

test('under Mentor, the call estimate is the sentence for the level stored, and follows a level chosen here', async () => {
  await store.saveSettings({ level: 'supported' });
  const { user, unmount } = renderSettings();
  expect(await within(region('Mentor')).findByText(estimateLine('supported'))).toBeInTheDocument();
  // It is in the Mentor section and nowhere else, once.
  expect(screen.getAllByText(/model calls/)).toHaveLength(1);
  await user.click(screen.getByRole('radio', { name: 'Independent' }));
  expect(await within(region('Mentor')).findByText(estimateLine('independent'))).toBeInTheDocument();
  expect(screen.queryByText(estimateLine('supported'))).toBeNull();
  unmount();
  // With no mentor set up it is still said: it is about the sessions at this level, not about one provider.
  renderSettings({ provider: null });
  expect(await within(region('Mentor')).findByText(estimateLine('independent'))).toBeInTheDocument();
});

test('choosing a level saves it and records it as chosen', async () => {
  const { user } = renderSettings();
  const guided = await screen.findByRole('radio', { name: 'Guided' });
  expect(guided).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Independent' }));
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Independent' })).toBeChecked());
  let s = await store.getSettings();
  expect(s.level).toBe('independent');
  expect(s.levelHistory).toEqual([{ at: expect.any(Number), from: 'guided', to: 'independent', why: 'chosen', seen: true }]);
  // The glossary: its own choice, or none (follow the level).
  expect(screen.getByRole('radio', { name: 'Follow my level' })).toBeChecked();
  await user.click(screen.getByRole('radio', { name: 'Off' }));
  await waitFor(async () => expect((await store.getSettings()).glossaryChoice).toBe(false));
  await user.click(screen.getByRole('radio', { name: 'On' }));
  await waitFor(async () => expect((await store.getSettings()).glossaryChoice).toBe(true));
  await user.click(screen.getByRole('radio', { name: 'Follow my level' }));
  await waitFor(async () => expect((await store.getSettings()).glossaryChoice).toBeNull());
  s = await store.getSettings();
  expect(s.levelHistory).toHaveLength(1);
});

test('a choice that could not be saved says so and leaves the stored choice showing', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const failing: Store = { ...store, saveSettings: () => Promise.reject(new Error('quota')) };
  const { user } = renderSettings({ store: failing });
  await user.click(await screen.findByRole('radio', { name: 'Supported' }));
  expect(await within(region('Learning')).findByText(CHOICE_NOT_SAVED)).toHaveAttribute('role', 'alert');
  expect(screen.getByRole('radio', { name: 'Guided' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Supported' })).not.toBeChecked();
  expect((await store.getSettings()).level).toBe('guided');
});

test('export gives a file holding sessions, habits, settings and generated scenarios, and no key', async () => {
  setKey('anthropic', SECRET);
  await store.saveSettings({ provider: 'anthropic', model: 'claude-x', level: 'supported' });
  const g = writtenScenario('g-export');
  await store.saveScenario(g);
  await store.saveSession(startSession(g, 'supported', 5, 's-export'));
  await store.saveHabits([{ habit: 'why-now' }]);
  const { user } = renderSettings({ provider: scripted('anthropic', 'claude-x').p });

  await user.click(screen.getByRole('button', { name: 'Export everything' }));
  const name = exportFileName(new Date());
  const link = await screen.findByRole('link', { name });
  expect(link).toHaveFocus();
  expect(link).toHaveAttribute('download', name);
  expect(link.getAttribute('href')).toMatch(/^blob:/);
  expect(blobs).toHaveLength(1);
  const text = await blobs[0].text();
  expect(text).not.toContain(SECRET);
  const file = JSON.parse(text) as ExportFile;
  expect(file.app).toBe('technology-transactions-trainer');
  expect(file.settings).toMatchObject({ provider: 'anthropic', model: 'claude-x', level: 'supported' });
  expect(file.sessions.map((s) => (s as { id: string }).id)).toEqual(['s-export']);
  expect(file.habits).toEqual([{ habit: 'why-now' }]);
  expect(file.scenarios).toEqual([g]);
  // The key is still in memory: export reads it nowhere and forgets nothing.
  expect(getKey('anthropic')).toBe(SECRET);
});

test('the export file is named by the day it was made', () => {
  expect(exportFileName(new Date(2026, 0, 5, 23, 59))).toBe('technology-transactions-trainer-2026-01-05.json');
  expect(exportFileName(new Date(2026, 10, 25))).toBe('technology-transactions-trainer-2026-11-25.json');
});

test('an export that could not be made says so and offers no file', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { user } = renderSettings({ store: { ...store, exportAll: () => Promise.reject(new Error('idb')) } });
  await user.click(screen.getByRole('button', { name: 'Export everything' }));
  expect(await within(region('Your data')).findByText(EXPORT_FAILED)).toHaveAttribute('role', 'alert');
  // No export link (Legal and about's links to the terms and the notice are elsewhere, M4 Task 7).
  expect(within(region('Your data')).queryByRole('link')).toBeNull();
  expect(screen.getByRole('button', { name: 'Export everything' })).toBeInTheDocument();
});

test('a learner who tabs on while the file is read keeps their place; one who stays on Import is taken to Cancel (Task 19\'s rule)', async () => {
  const valid = JSON.stringify(await store.exportAll());
  /** A file whose read the test lets finish. */
  const slowFile = (text: string) => {
    let finish = () => {};
    const f = fileOf(text);
    const read = new Promise<string>((done) => (finish = () => done(text)));
    Object.defineProperty(f, 'text', { value: () => read });
    return { f, finish: () => finish() };
  };
  const { container, user } = renderSettings();
  const importButton = screen.getByRole('button', { name: 'Import from a file' });
  await user.click(importButton);
  const slow = slowFile(valid);
  fireEvent.change(importInput(container), { target: { files: [slow.f] } });
  // The learner moves on before the read finishes.
  await user.tab();
  const moved = document.activeElement as HTMLElement;
  expect(moved).not.toBe(importButton);
  expect(moved).not.toBe(document.body);
  slow.finish();
  await screen.findByRole('button', { name: 'Replace everything' });
  expect(document.activeElement).toBe(moved);
  expect(screen.getByRole('button', { name: 'Cancel' })).not.toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Cancel' }));

  // A refused file read slowly: the same, focus stays where the learner put it.
  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  const bad = slowFile('not json at all');
  fireEvent.change(importInput(container), { target: { files: [bad.f] } });
  await user.tab();
  const there = document.activeElement as HTMLElement;
  bad.finish();
  await within(region('Your data')).findByText(NOT_AN_EXPORT);
  expect(document.activeElement).toBe(there);

  // Staying on Import while the file is read: the confirm step takes focus on Cancel, as before.
  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  const stay = slowFile(valid);
  fireEvent.change(importInput(container), { target: { files: [stay.f] } });
  stay.finish();
  await screen.findByRole('button', { name: 'Replace everything' });
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
});

test('a file that is not this app\'s export is refused in a plain sentence and nothing is replaced', async () => {
  await store.saveSettings({ level: 'supported', provider: 'ollama', model: 'qwen3:14b' });
  await store.saveSession(startSession(writtenScenario(), 'supported', 5, 'mine'));
  const before = await held();
  const valid = await store.exportAll();
  const importAll = vi.spyOn(store, 'importAll');
  const { container, user } = renderSettings();
  for (const text of [
    'not json at all',
    JSON.stringify({ app: 'something-else', version: 2 }),
    JSON.stringify({ ...valid, sessions: 'none' }),
    JSON.stringify([1, 2, 3]),
    'null',
  ]) {
    await user.click(screen.getByRole('button', { name: 'Import from a file' }));
    fireEvent.change(importInput(container), { target: { files: [fileOf(text)] } });
    const alert = await within(region('Your data')).findByText(NOT_AN_EXPORT);
    expect(alert).toHaveAttribute('role', 'alert');
    expect(screen.queryByRole('button', { name: 'Replace everything' })).toBeNull();
    expect(screen.queryByText(IMPORT_SENTENCE)).toBeNull();
    expect(screen.getByRole('button', { name: 'Import from a file' })).toHaveFocus();
  }
  expect(importAll).not.toHaveBeenCalled();
  expect(await held()).toEqual(before);
});

test('an export from a newer version of the app is refused with the store\'s own sentence, and nothing is replaced', async () => {
  await store.saveSettings({ level: 'supported' });
  const before = await held();
  const newer = { ...(await store.exportAll()), version: 3 };
  const importAll = vi.spyOn(store, 'importAll');
  const { container, user } = renderSettings();
  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  fireEvent.change(importInput(container), { target: { files: [fileOf(JSON.stringify(newer))] } });
  const line = await within(region('Your data')).findByText(NEWER_EXPORT);
  expect(NEWER_EXPORT).toBe('This file was made by a newer version of the app. Update the app to import it.');
  expect(line).toHaveAttribute('role', 'alert');
  expect(screen.queryByText(NOT_AN_EXPORT)).toBeNull();
  expect(screen.queryByText(IMPORT_FAILED)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Replace everything' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Import from a file' })).toHaveFocus();
  expect(importAll).not.toHaveBeenCalled();
  expect(await held()).toEqual(before);
});

test('import shows the replace sentence first; Cancel replaces nothing, and Replace everything puts the file in place', async () => {
  // The file: another browser's export.
  vi.stubGlobal('indexedDB', new IDBFactory());
  const other = await openStore();
  await other.saveSettings({ level: 'independent', glossaryChoice: false, provider: 'ollama', model: 'other-model' });
  const g = writtenScenario('g-other');
  await other.saveScenario(g);
  await other.saveSession(startSession(g, 'independent', 7, 'theirs'));
  const file = await other.exportAll();
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  await store.saveSettings({ level: 'guided' });
  await store.saveSession(startSession(writtenScenario(), 'guided', 5, 'mine'));
  const before = await held();

  const { container, user, props } = renderSettings();
  await screen.findByRole('radio', { name: 'Guided' });
  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  fireEvent.change(importInput(container), { target: { files: [fileOf(JSON.stringify(file))] } });
  const replace = await screen.findByRole('button', { name: 'Replace everything' });
  expect(replace).toHaveAccessibleDescription(IMPORT_SENTENCE);
  const cancel = screen.getByRole('button', { name: 'Cancel' });
  expect(cancel).toHaveFocus();
  await user.click(cancel);
  expect(screen.getByRole('button', { name: 'Import from a file' })).toHaveFocus();
  expect(await held()).toEqual(before);

  // Escape is Cancel too.
  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  fireEvent.change(importInput(container), { target: { files: [fileOf(JSON.stringify(file))] } });
  await screen.findByRole('button', { name: 'Replace everything' });
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('button', { name: 'Replace everything' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Import from a file' })).toHaveFocus();
  expect(await held()).toEqual(before);

  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  fireEvent.change(importInput(container), { target: { files: [fileOf(JSON.stringify(file))] } });
  await user.click(await screen.findByRole('button', { name: 'Replace everything' }));
  expect(await within(region('Your data')).findByText(IMPORTED)).toHaveAttribute('role', 'status');
  expect(screen.getByRole('button', { name: 'Import from a file' })).toHaveFocus();
  const { exportedAt: _a, ...want } = file;
  expect(await held()).toEqual(want);
  expect(props.onImported).toHaveBeenCalledTimes(1);
  // Settings shows what was imported.
  await waitFor(() => expect(screen.getByRole('radio', { name: 'Independent' })).toBeChecked());
  expect(screen.getByRole('radio', { name: 'Off' })).toBeChecked();
});

test('an import that could not be saved says so, and nothing is replaced', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  await store.saveSettings({ level: 'supported' });
  const file = await store.exportAll();
  const before = await held();
  const failing: Store = { ...store, importAll: () => Promise.reject(new Error('quota')) };
  const { container, user, props } = renderSettings({ store: failing });
  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  fireEvent.change(importInput(container), { target: { files: [fileOf(JSON.stringify(file))] } });
  await user.click(await screen.findByRole('button', { name: 'Replace everything' }));
  expect(await within(region('Your data')).findByText(IMPORT_FAILED)).toHaveAttribute('role', 'alert');
  expect(screen.getByRole('button', { name: 'Import from a file' })).toHaveFocus();
  expect(props.onImported).not.toHaveBeenCalled();
  expect(await held()).toEqual(before);
});

test('erase asks first, removes everything, forgets the key and returns to Welcome', async () => {
  setKey('anthropic', SECRET);
  await store.saveSettings({ provider: 'anthropic', model: 'claude-x', level: 'supported', theme: 'lamplight' });
  const g = writtenScenario('g-erase');
  await store.saveScenario(g);
  await store.saveSession(startSession(g, 'supported', 5, 's-erase'));
  await store.saveHabits([{ habit: 'why-now' }]);
  const before = await held();
  const { user, props } = renderSettings({ provider: scripted('anthropic', 'claude-x').p });

  // The first press only asks.
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  const confirm = screen.getByRole('button', { name: 'Erase everything' });
  expect(confirm).toHaveAccessibleDescription(ERASE_SENTENCE);
  expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  expect(await held()).toEqual(before);
  expect(getKey('anthropic')).toBe(SECRET);
  expect(props.onErased).not.toHaveBeenCalled();
  // Escape and Cancel take it back, and change nothing.
  await user.keyboard('{Escape}');
  expect(screen.queryByText(ERASE_SENTENCE)).toBeNull();
  expect(screen.getByRole('button', { name: 'Erase everything' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.getByRole('button', { name: 'Erase everything' })).toHaveFocus();
  expect(await held()).toEqual(before);

  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  await waitFor(() => expect(props.onErased).toHaveBeenCalledTimes(1));
  const after = await store.exportAll();
  expect(after.sessions).toEqual([]);
  expect(after.habits).toEqual([]);
  expect(after.scenarios).toEqual([]);
  expect(after.settings).toMatchObject({ provider: null, model: null, level: 'guided', theme: null, termsAccepted: null });
  expect(getKey('anthropic')).toBeNull();
});

test('an erase that could not finish says so, and Erase everything can be pressed again', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { user, props } = renderSettings({ store: { ...store, eraseAll: () => Promise.reject(new Error('idb')) } });
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  expect(await within(region('Your data')).findByText(ERASE_FAILED)).toHaveAttribute('role', 'alert');
  expect(screen.getByRole('button', { name: 'Erase everything' })).toHaveFocus();
  expect(screen.queryByText(ERASE_SENTENCE)).toBeNull();
  expect(props.onErased).not.toHaveBeenCalled();
});

test('Settings makes no network call of its own', async () => {
  const fetch = vi.fn(() => {
    throw new Error('Settings must not fetch');
  });
  vi.stubGlobal('fetch', fetch);
  const xhr = vi.fn();
  vi.stubGlobal('XMLHttpRequest', xhr);
  const file = await store.exportAll();
  const p = scripted('ollama', 'qwen3:14b', [{ purpose: 'model_check', reply: { ready: true } }]);
  const { container, user } = renderSettings({ provider: p.p });
  await user.click(await screen.findByRole('radio', { name: 'Supported' }));
  await user.click(screen.getByRole('radio', { name: 'On' }));
  await user.click(screen.getByRole('radio', { name: 'Lamplight' }));
  await user.click(screen.getByRole('button', { name: 'Export everything' }));
  await within(region('Your data')).findByRole('link');
  await user.click(screen.getByRole('button', { name: 'Import from a file' }));
  fireEvent.change(importInput(container), { target: { files: [fileOf(JSON.stringify(file))] } });
  await user.click(await screen.findByRole('button', { name: 'Replace everything' }));
  await screen.findByText(IMPORTED);
  await user.click(screen.getByRole('button', { name: 'Erase everything' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  // Test: the one call, made through the provider it was given.
  await user.click(screen.getByRole('button', { name: 'Test' }));
  await screen.findByText(READY_LINE);
  expect(p.calls).toEqual(['model_check']);
  expect(fetch).not.toHaveBeenCalled();
  expect(xhr).not.toHaveBeenCalled();
});

test('Settings lists own scenarios and deletes one on confirm', async () => {
  const one = ownScenario('guided', { id: 'own-one', title: 'My first situation' });
  const two = ownScenario('guided', { id: 'own-two', title: 'My second situation' });
  await store.saveScenario(one);
  await store.saveScenario(two);
  await store.saveScenario(writtenScenario('g-listed-not'));
  await store.saveSession({ ...ownAt('reflect', one, 's-one'), stage: 'done' });
  await store.saveSession(ownAt('frame', two, 's-two'));
  const onOwnDeleted = vi.fn();
  const { user } = renderSettings({ onOwnDeleted });
  const data = region('Your data');
  const list = await within(data).findByRole('list', { name: OWN_SCENARIOS_HEADING });
  const rows = () => within(list).getAllByRole('listitem');
  // The learner's own only, by title: never a written scenario.
  expect(rows().map((r) => r.querySelector('[data-own-title]')?.textContent)).toEqual(['My first situation', 'My second situation']);

  // Delete asks first, in place; Keep it changes nothing.
  await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }));
  expect(within(rows()[0]).getByRole('button', { name: 'Delete this scenario' })).toHaveAccessibleDescription(DELETE_OWN_LINE);
  expect(within(rows()[0]).getByRole('button', { name: 'Keep it' })).toHaveFocus();
  await user.click(within(rows()[0]).getByRole('button', { name: 'Keep it' }));
  expect(await store.getScenario('own-one')).toBeDefined();
  expect(within(rows()[0]).getByRole('button', { name: 'Delete' })).toHaveFocus();

  // Confirmed: the scenario and its session go, the list is read again, and focus moves to the next row's Delete.
  await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }));
  await user.click(within(rows()[0]).getByRole('button', { name: 'Delete this scenario' }));
  await waitFor(() => expect(rows()).toHaveLength(1));
  expect(await store.getScenario('own-one')).toBeUndefined();
  expect(await store.getSession('s-one')).toBeUndefined();
  expect(await store.getScenario('own-two')).toBeDefined();
  expect(await store.getScenario('g-listed-not')).toBeDefined();
  expect(onOwnDeleted).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(within(rows()[0]).getByRole('button', { name: 'Delete' })).toHaveFocus());

  // The last one: the list goes, and focus rests on Export everything, never on nothing.
  await user.click(within(rows()[0]).getByRole('button', { name: 'Delete' }));
  await user.click(within(rows()[0]).getByRole('button', { name: 'Delete this scenario' }));
  await waitFor(() => expect(within(data).queryByRole('list', { name: OWN_SCENARIOS_HEADING })).toBeNull());
  expect(screen.getByRole('button', { name: 'Export everything' })).toHaveFocus();
  expect(onOwnDeleted).toHaveBeenCalledTimes(2);
});

// ---- Remember on this device (M4 Task 4b, M106b to M111) ----

/** Every browser storage the page can write, as one text. */
const browserStorage = () => JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage }, cookie: document.cookie });

test('Settings on the web says a browser has no Keychain and points to the Mac app, and remembers the key only sealed, when chosen', async () => {
  setKey('anthropic', SECRET);
  const { user } = renderSettings({ provider: scripted('anthropic', 'claude-x').p });
  const mentor = region('Mentor');
  expect(within(mentor).getByText(KEY_WEB_LINE)).toBeInTheDocument();
  expect(KEY_WEB_LINE).toMatch(/^A browser has no Keychain\..*use the Mac app\.$/);
  // Offered, not chosen: the box says what remembering does and does not protect, and nothing is stored.
  const remember = within(mentor).getByRole('checkbox', { name: REMEMBER_KEY });
  expect(remember).not.toBeChecked();
  expect(remember).toHaveAccessibleDescription(REMEMBER_KEY_NOTE);
  expect(within(mentor).queryByLabelText(PASSPHRASE_LABEL)).toBeNull();
  expect(localStorage.length).toBe(0);

  // Chosen: a passphrase twice, then Continue. An empty passphrase stores nothing.
  await user.click(remember);
  const pass = within(mentor).getByLabelText(PASSPHRASE_LABEL, { exact: true });
  const again = within(mentor).getByLabelText(PASSPHRASE_AGAIN_LABEL);
  expect(pass).toHaveAttribute('type', 'password');
  expect(again).toHaveAttribute('type', 'password');
  await user.click(within(mentor).getByRole('button', { name: 'Continue' }));
  expect(hasStoredKey()).toBe(false);
  await user.type(pass, 'a long passphrase');
  await user.type(again, 'a long passphrase');
  await user.click(within(mentor).getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(hasStoredKey()).toBe(true), { timeout: 5000 });
  await waitFor(() => expect(within(mentor).queryByLabelText(PASSPHRASE_LABEL, { exact: true })).toBeNull());
  expect(within(mentor).queryByLabelText(PASSPHRASE_AGAIN_LABEL)).toBeNull();
  expect(within(mentor).getByRole('checkbox', { name: REMEMBER_KEY })).toBeChecked();
  // Only the sealed form is stored: neither the key nor the passphrase is anywhere in the browser's storage.
  expect(Object.keys({ ...localStorage })).toEqual([SEALED_KEY_ITEM]);
  expect(browserStorage()).not.toContain(SECRET);
  expect(browserStorage()).not.toContain('a long passphrase');

  // Unchosen: the stored key is forgotten; the key in memory stays for this tab.
  await user.click(within(mentor).getByRole('checkbox', { name: REMEMBER_KEY }));
  expect(hasStoredKey()).toBe(false);
  expect(localStorage.length).toBe(0);
  expect(getKey('anthropic')).toBe(SECRET);
  // Ticked again after a success: the passphrase is not kept anywhere on the screen.
  await user.click(within(mentor).getByRole('checkbox', { name: REMEMBER_KEY }));
  expect(within(mentor).getByLabelText(PASSPHRASE_LABEL, { exact: true })).toHaveValue('');
  expect(within(mentor).getByLabelText(PASSPHRASE_AGAIN_LABEL)).toHaveValue('');
}, 20_000);

test('remembering needs a passphrase of at least 8 characters, typed the same twice; otherwise it says why and seals nothing', async () => {
  setKey('anthropic', SECRET);
  const encrypt = vi.spyOn(globalThis.crypto.subtle, 'encrypt');
  const { user } = renderSettings({ provider: scripted('anthropic', 'claude-x').p });
  const mentor = region('Mentor');
  await user.click(within(mentor).getByRole('checkbox', { name: REMEMBER_KEY }));
  const pass = () => within(mentor).getByLabelText(PASSPHRASE_LABEL, { exact: true });
  const again = () => within(mentor).getByLabelText(PASSPHRASE_AGAIN_LABEL);
  const press = () => user.click(within(mentor).getByRole('button', { name: 'Continue' }));

  // Seven characters, typed the same twice: M125, and nothing sealed.
  await user.type(pass(), 'seven77');
  await user.type(again(), 'seven77');
  await press();
  expect(await within(mentor).findByText(PASSPHRASE_TOO_SHORT)).toHaveAttribute('role', 'alert');
  expect(within(mentor).queryByText(PASSPHRASES_DIFFER)).toBeNull();
  expect(encrypt).not.toHaveBeenCalled();
  expect(hasStoredKey()).toBe(false);

  // Long enough, but the two differ: M127, and nothing sealed.
  await user.clear(pass());
  await user.clear(again());
  await user.type(pass(), 'a long passphrase');
  await user.type(again(), 'a long passphrase!');
  await press();
  expect(await within(mentor).findByText(PASSPHRASES_DIFFER)).toHaveAttribute('role', 'alert');
  expect(within(mentor).queryByText(PASSPHRASE_TOO_SHORT)).toBeNull();
  expect(encrypt).not.toHaveBeenCalled();
  expect(hasStoredKey()).toBe(false);

  // Only the second field filled: they differ.
  await user.clear(pass());
  await press();
  expect(await within(mentor).findByText(PASSPHRASES_DIFFER)).toBeInTheDocument();
  expect(hasStoredKey()).toBe(false);

  // Eight characters, the same twice: sealed and stored, and both lines gone.
  await user.clear(again());
  await user.type(pass(), 'eight888');
  await user.type(again(), 'eight888');
  await press();
  await waitFor(() => expect(hasStoredKey()).toBe(true), { timeout: 5000 });
  expect(encrypt).toHaveBeenCalledTimes(1);
  expect(within(mentor).queryByText(PASSPHRASE_TOO_SHORT)).toBeNull();
  expect(within(mentor).queryByText(PASSPHRASES_DIFFER)).toBeNull();
}, 20_000);

test('a passphrase typed and then not used is cleared: unticking empties both fields', async () => {
  setKey('anthropic', SECRET);
  const { user } = renderSettings({ provider: scripted('anthropic', 'claude-x').p });
  const mentor = region('Mentor');
  const box = () => within(mentor).getByRole('checkbox', { name: REMEMBER_KEY });
  await user.click(box());
  await user.type(within(mentor).getByLabelText(PASSPHRASE_LABEL, { exact: true }), 'a long passphrase');
  await user.type(within(mentor).getByLabelText(PASSPHRASE_AGAIN_LABEL), 'a long passphrase');
  await user.click(box());
  expect(within(mentor).queryByLabelText(PASSPHRASE_LABEL, { exact: true })).toBeNull();
  await user.click(box());
  expect(within(mentor).getByLabelText(PASSPHRASE_LABEL, { exact: true })).toHaveValue('');
  expect(within(mentor).getByLabelText(PASSPHRASE_AGAIN_LABEL)).toHaveValue('');
  expect(hasStoredKey()).toBe(false);
});

test('a wrong passphrase offers to forget the stored key, and never retries by itself', async () => {
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(await sealKey(SECRET, 'the right one')));
  const decrypt = vi.spyOn(globalThis.crypto.subtle, 'decrypt');
  const onKeyOpened = vi.fn();
  // A new tab: the key is stored, nothing is in memory, and so no mentor is usable yet.
  const { user } = renderSettings({ provider: null, onKeyOpened });
  const mentor = region('Mentor');
  expect(within(mentor).getByText(KEY_WEB_LINE)).toBeInTheDocument();
  expect(within(mentor).queryByRole('checkbox', { name: REMEMBER_KEY })).toBeNull();
  const pass = within(mentor).getByLabelText(PASSPHRASE_LABEL);
  expect(pass).toHaveAttribute('type', 'password');
  // Opening asks for the passphrase once: no second field.
  expect(within(mentor).queryByLabelText(PASSPHRASE_AGAIN_LABEL)).toBeNull();
  expect(within(mentor).getByRole('button', { name: FORGET_STORED_KEY })).toBeInTheDocument();

  await user.type(pass, 'not the one');
  await user.click(within(mentor).getByRole('button', { name: 'Continue' }));
  expect(await within(mentor).findByText(PASSPHRASE_FAILED, {}, { timeout: 5000 })).toHaveAttribute('role', 'alert');
  // Tried once, for the one press. Left alone, it is not tried again.
  expect(decrypt).toHaveBeenCalledTimes(1);
  await new Promise((r) => setTimeout(r, 1500));
  expect(decrypt).toHaveBeenCalledTimes(1);
  expect(getKey('anthropic')).toBeNull();
  expect(onKeyOpened).not.toHaveBeenCalled();
  // The stored key is kept until the learner forgets it, which is one press away.
  expect(hasStoredKey()).toBe(true);
  await user.click(within(mentor).getByRole('button', { name: FORGET_STORED_KEY }));
  expect(hasStoredKey()).toBe(false);
  expect(localStorage.length).toBe(0);
  expect(within(mentor).queryByLabelText(PASSPHRASE_LABEL)).toBeNull();
  expect(within(mentor).queryByText(PASSPHRASE_FAILED)).toBeNull();
  expect(decrypt).toHaveBeenCalledTimes(1);
}, 20_000);

test('the right passphrase puts the key in memory for this tab and says so to the app', async () => {
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(await sealKey(SECRET, 'the right one')));
  const onKeyOpened = vi.fn();
  const { user } = renderSettings({ provider: null, onKeyOpened });
  const mentor = region('Mentor');
  await user.type(within(mentor).getByLabelText(PASSPHRASE_LABEL), 'the right one');
  await user.click(within(mentor).getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(onKeyOpened).toHaveBeenCalledTimes(1), { timeout: 5000 });
  expect(getKey('anthropic')).toBe(SECRET);
  expect(within(mentor).queryByLabelText(PASSPHRASE_LABEL)).toBeNull();
  expect(within(mentor).queryByText(PASSPHRASE_FAILED)).toBeNull();
  // Still remembered, and still only sealed.
  expect(hasStoredKey()).toBe(true);
  expect(browserStorage()).not.toContain(SECRET);
}, 20_000);

// Final review M12 (PRD §9.3): the Mentor region shows the provider notice for the provider in use, in the notice's own words.
describe("the Mentor region's provider notice", () => {
  const NOTICES = [ANTHROPIC_NOTICE, OLLAMA_CHOICE_NOTICE, OLLAMA_CLOUD_NOTICE, OLLAMA_LOCAL_NOTICE];
  const listed = (models: ModelInfo[]) => vi.fn(async () => ({ ok: true, value: models }) as CallResult<ModelInfo[]>);
  /** The notices the Mentor region shows, once what it reads has come back. */
  const shown = async (expected: string) => {
    const mentor = region('Mentor');
    await waitFor(() => expect(within(mentor).getByText(expected)).toBeInTheDocument());
    return NOTICES.filter((n) => within(mentor).queryByText(n) !== null);
  };

  test('Anthropic: the Anthropic notice, and no Ollama model list is read', async () => {
    const list = listed([]);
    renderSettings({ provider: scripted('anthropic', 'claude-x').p, listOllamaModels: list });
    expect(await shown(ANTHROPIC_NOTICE)).toEqual([ANTHROPIC_NOTICE]);
    expect(list).not.toHaveBeenCalled();
  });

  test.each([
    ['on this computer', false, OLLAMA_LOCAL_NOTICE],
    ["in Ollama's cloud", true, OLLAMA_CLOUD_NOTICE],
  ] as const)('Ollama, a model %s: that notice, as Ollama\'s own list says', async (_where, remote, notice) => {
    renderSettings({
      provider: scripted('ollama', 'qwen3:14b').p,
      listOllamaModels: listed([{ id: 'other', name: 'other', remote: !remote }, { id: 'qwen3:14b', name: 'qwen3:14b', remote }]),
    });
    expect(await shown(notice)).toEqual([notice]);
  });

  test.each([
    ['the list cannot be read', vi.fn(async () => ({ ok: false, reason: 'network', message: '' }) as CallResult<ModelInfo[]>)],
    ['the model is not in it', listed([{ id: 'other', name: 'other', remote: false }])],
    ['there is no list to read', undefined],
  ] as const)('Ollama, when %s: the notice that it can be either, never a guess', async (_why, list) => {
    renderSettings({ provider: scripted('ollama', 'qwen3:14b').p, listOllamaModels: list });
    // Once the list has been read and its answer used, not before.
    if (list) {
      await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
      await list.mock.results[0].value;
      await new Promise((r) => setTimeout(r, 20));
    }
    expect(await shown(OLLAMA_CHOICE_NOTICE)).toEqual([OLLAMA_CHOICE_NOTICE]);
  });

  test('no mentor set up: no notice', async () => {
    renderSettings({ provider: null });
    await screen.findByText(NO_MENTOR);
    expect(NOTICES.filter((n) => screen.queryByText(n) !== null)).toEqual([]);
  });
});
