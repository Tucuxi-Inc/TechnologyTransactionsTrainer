// Settings and the explainer's Mapper link in the Mac app (M4 Task 1). The Mac's side is Tauri's IPC, mocked; every call the page
// makes to it is recorded. The web's Settings and link are SettingsScreen.test.tsx's and HowBuilt.test.tsx's, unchanged.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockIPC } from '@tauri-apps/api/mocks';
import { RELEASES_URL } from '@/platform/desktop';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { openStore, type Store } from '@/store/db';
import { forgetKeys, SEALED_KEY_ITEM } from '@/store/keys';
import { EXPORT_FAILED } from '@/ui/copy-batch-1';
import { MAPPER_LINK_TEXT } from '@/ui/copy-batch-6';
import {
  FORGET_STORED_KEY,
  KEY_MAC_LINE,
  KEY_WEB_LINE,
  OUTSIDE_LINK_FAILED,
  PASSPHRASE_FAILED,
  PASSPHRASE_LABEL,
  RELEASES_LINK,
  RELEASES_NOTE,
  REMEMBER_KEY,
  REMEMBER_KEY_NOTE,
} from '@/ui/copy-batch-9';
import { sealKey } from '@/store/vault';
import { MAPPER_URL, Story } from '@/ui/explain/Story';
import { Shell } from '@/ui/Shell';
import { exportFileName, KEY_LINE, SettingsScreen, TERMS_LATER } from './SettingsScreen';

const VERSION: string = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')).version;

let store: Store;
let calls: Array<{ cmd: string; args: Record<string, unknown> }>;
let fail: Set<string>;
/** Pretend to be the Mac app. A command named in `fail` rejects; save_file answers `saved`. */
let saved: boolean;
function onMac() {
  mockIPC((cmd, args) => {
    calls.push({ cmd, args: args as Record<string, unknown> });
    if (fail.has(cmd)) throw new Error(`${cmd} failed`);
    return cmd === 'save_file' ? saved : null;
  });
}
beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  store = await openStore();
  forgetKeys();
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  URL.createObjectURL = vi.fn(() => 'blob:test/1');
  URL.revokeObjectURL = vi.fn();
  calls = [];
  fail = new Set();
  saved = true;
});
afterEach(() => {
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  forgetKeys();
});

function renderSettings() {
  const s = new ScriptedProvider([]);
  const provider: Provider = { id: 'ollama', model: 'qwen3:14b', listModels: () => s.listModels(), structured: (r) => s.structured(r), text: (r) => s.text(r) };
  render(
    <Shell store={store}>
      <SettingsScreen store={store} provider={provider} onChangeProvider={vi.fn()} onErased={vi.fn()} onBack={vi.fn()} onImported={vi.fn()} />
    </Shell>,
  );
  return userEvent.setup();
}
const about = () => screen.getByRole('region', { name: 'Legal and about' });

test('Settings on the Mac shows the version and a releases link that opens only when pressed', async () => {
  onMac();
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const user = renderSettings();
  const region = about();
  expect(within(region).getByText(`Version ${VERSION}`)).toBeInTheDocument();
  const link = within(region).getByRole('link', { name: RELEASES_LINK });
  expect(link).toHaveAttribute('href', RELEASES_URL);
  expect(link).toHaveAccessibleDescription(RELEASES_NOTE);
  // Shown and not pressed: nothing is asked of the Mac and nothing is fetched. No update check, ever.
  await waitFor(() => expect(within(region).getByText(RELEASES_NOTE)).toBeInTheDocument());
  expect(calls).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
  // Pressed: the releases page, handed to the browser through the app's command; the window itself goes nowhere.
  await user.click(link);
  await waitFor(() => expect(calls).toEqual([{ cmd: 'open_outside', args: { url: RELEASES_URL } }]));
  expect(open).not.toHaveBeenCalled();
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(within(region).queryByText(OUTSIDE_LINK_FAILED)).toBeNull();
  // Refused or failed on the Mac's side: the learner is told.
  fail.add('open_outside');
  await user.click(link);
  await waitFor(() => expect(within(region).getByText(OUTSIDE_LINK_FAILED)).toBeInTheDocument());
});

test('Settings on the web shows no releases link and no note', async () => {
  renderSettings();
  const region = about();
  expect(within(region).getByText(`Version ${VERSION}`)).toBeInTheDocument();
  expect(within(region).queryByRole('link', { name: RELEASES_LINK })).toBeNull();
  expect(within(region).queryByText(RELEASES_NOTE)).toBeNull();
});

test("Settings on the Mac says the key is in the Keychain (M101) in place of the web's memory line", async () => {
  const s = new ScriptedProvider([]);
  const anthropic: Provider = { id: 'anthropic', model: 'claude-x', listModels: () => s.listModels(), structured: (r) => s.structured(r), text: (r) => s.text(r) };
  const show = () =>
    render(
      <Shell store={store}>
        <SettingsScreen store={store} provider={anthropic} onChangeProvider={vi.fn()} onErased={vi.fn()} onBack={vi.fn()} onImported={vi.fn()} />
      </Shell>,
    );
  onMac();
  const mac = show();
  const mentor = () => screen.getByRole('region', { name: 'Mentor' });
  expect(within(mentor()).getByText(KEY_MAC_LINE)).toBeInTheDocument();
  expect(within(mentor()).queryByText(KEY_LINE)).toBeNull();
  expect(within(mentor()).queryByText(KEY_WEB_LINE)).toBeNull();
  mac.unmount();
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  show();
  // The web's line is M106b now (M4 Task 4b).
  expect(within(mentor()).getByText(KEY_WEB_LINE)).toBeInTheDocument();
  expect(within(mentor()).queryByText(KEY_MAC_LINE)).toBeNull();
});

test('the Mac build never offers Remember on this device', async () => {
  // As on the web after Remember: a sealed key in the webview's storage. On the Mac it is never offered, asked for or opened.
  localStorage.setItem(SEALED_KEY_ITEM, JSON.stringify(await sealKey('sk-ant-test-not-a-real-key', 'a passphrase')));
  const s = new ScriptedProvider([]);
  const anthropic: Provider = { id: 'anthropic', model: 'claude-x', listModels: () => s.listModels(), structured: (r) => s.structured(r), text: (r) => s.text(r) };
  onMac();
  for (const provider of [anthropic, null]) {
    const view = render(
      <Shell store={store}>
        <SettingsScreen store={store} provider={provider} onChangeProvider={vi.fn()} onErased={vi.fn()} onBack={vi.fn()} onImported={vi.fn()} />
      </Shell>,
    );
    const mentor = screen.getByRole('region', { name: 'Mentor' });
    await waitFor(() => expect(within(mentor).getByRole('button', { name: 'Change provider' })).toBeInTheDocument());
    expect(within(mentor).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(REMEMBER_KEY)).toBeNull();
    expect(screen.queryByText(REMEMBER_KEY_NOTE)).toBeNull();
    expect(screen.queryByLabelText(PASSPHRASE_LABEL)).toBeNull();
    expect(screen.queryByRole('button', { name: FORGET_STORED_KEY })).toBeNull();
    expect(screen.queryByText(KEY_WEB_LINE)).toBeNull();
    expect(screen.queryByText(PASSPHRASE_FAILED)).toBeNull();
    view.unmount();
  }
  // Nothing was asked of the Keychain for it.
  expect(calls).toEqual([]);
});

test('export on the Mac saves through the dialog, never a download link', async () => {
  onMac();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
  const user = renderSettings();
  const want = await store.exportAll();
  await user.click(screen.getByRole('button', { name: 'Export everything' }));
  await waitFor(() => expect(calls.map((c) => c.cmd)).toEqual(['save_file']));
  const { name, text } = calls[0].args as { name: string; text: string };
  expect(name).toBe(exportFileName(new Date()));
  const got = JSON.parse(text);
  expect({ ...got, exportedAt: 0 }).toEqual({ ...want, exportedAt: 0 });
  // No download link, made or pressed, and no blob.
  expect(document.querySelector('a[download]')).toBeNull();
  expect(URL.createObjectURL).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
  expect(screen.queryByText(EXPORT_FAILED)).toBeNull();
  // The Save As dismissed: no failure said. The write failed: the export's own failure line.
  saved = false;
  await user.click(screen.getByRole('button', { name: 'Export everything' }));
  await waitFor(() => expect(calls).toHaveLength(2));
  expect(screen.queryByText(EXPORT_FAILED)).toBeNull();
  fail.add('save_file');
  await user.click(screen.getByRole('button', { name: 'Export everything' }));
  await waitFor(() => expect(screen.getByText(EXPORT_FAILED)).toBeInTheDocument());
  expect(document.querySelector('a[download]')).toBeNull();
});

test("the explainer's Mapper link on the Mac opens through the app's command, and says when it could not", async () => {
  onMac();
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  const user = userEvent.setup();
  render(<Story arrive={false} />);
  const link = screen.getByRole('link', { name: MAPPER_LINK_TEXT });
  expect(link).toHaveAttribute('href', MAPPER_URL);
  expect(calls).toEqual([]);
  await user.click(link);
  await waitFor(() => expect(calls).toEqual([{ cmd: 'open_outside', args: { url: MAPPER_URL } }]));
  expect(open).not.toHaveBeenCalled();
  expect(screen.queryByText(OUTSIDE_LINK_FAILED)).toBeNull();
  fail.add('open_outside');
  await user.click(link);
  await waitFor(() => expect(screen.getByText(OUTSIDE_LINK_FAILED)).toBeInTheDocument());
});

test('Settings on the Mac reads the Terms of use and the Privacy notice in the app, as the web does (M4 Task 7)', async () => {
  onMac();
  const onLegal = vi.fn();
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const s = new ScriptedProvider([]);
  const provider: Provider = { id: 'ollama', model: 'qwen3:14b', listModels: () => s.listModels(), structured: (r) => s.structured(r), text: (r) => s.text(r) };
  render(
    <Shell store={store}>
      <SettingsScreen store={store} provider={provider} onChangeProvider={vi.fn()} onErased={vi.fn()} onBack={vi.fn()} onLegal={onLegal} />
    </Shell>,
  );
  const user = userEvent.setup();
  const region = about();
  expect(within(region).queryByText(TERMS_LATER)).toBeNull();
  await user.click(within(region).getByRole('link', { name: 'Terms of use' }));
  await user.click(within(region).getByRole('link', { name: 'Privacy notice' }));
  await user.click(within(region).getByRole('link', { name: 'Notices' }));
  expect(onLegal.mock.calls).toEqual([['terms'], ['privacy'], ['notices']]);
  // In the app's own window: nothing is handed to the Mac to open, and nothing is fetched.
  expect(calls.filter((c) => c.cmd === 'open_outside')).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
});
