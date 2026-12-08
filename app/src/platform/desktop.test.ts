// The Mac shell (M4 Task 1): what the page may reach in the Mac app, read from desktop/'s own files, and the two ways out of the
// page (openOutside and saveFile) on the Mac and on the web. The Mac's side is Tauri's IPC, mocked (@tauri-apps/api/mocks).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mockIPC } from '@tauri-apps/api/mocks';
import { MAPPER_URL } from '@/ui/explain/Story';
import { desktopCsp, withDesktopCsp } from '../../vite-desktop.ts';
import { isDesktop, openOutside, OUTSIDE_URLS, RELEASES_URL, saveDocument, saveFile } from './desktop';

const DESKTOP = join(import.meta.dirname, '..', '..', '..', 'desktop');
const TAURI = join(DESKTOP, 'src-tauri');
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');
const conf = () => JSON.parse(read(TAURI, 'tauri.conf.json'));

/** Every IPC call the page made: its command and arguments. */
let calls: Array<{ cmd: string; args: unknown }>;
/** Pretend to be the Mac app; `reply` answers each call. */
function onMac(reply: (cmd: string, args: unknown) => unknown = () => null) {
  mockIPC((cmd, args) => {
    calls.push({ cmd, args });
    return reply(cmd, args);
  });
}
beforeEach(() => {
  calls = [];
});
afterEach(() => {
  const w = window as unknown as Record<string, unknown>;
  delete w.__TAURI_INTERNALS__;
  delete w.__TAURI_EVENT_PLUGIN_INTERNALS__;
  vi.restoreAllMocks();
});

function directives(csp: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out[name] = values.join(' ');
  }
  return out;
}

test("the Mac page's CSP allows no network but the app's own channel", () => {
  const csp = conf().app.security.csp;
  expect(typeof csp).toBe('string');
  // The Mac page's policy is the web's (index.html's, which src/csp.test.ts pins) with one change: connect-src is Tauri's IPC
  // channel and nothing else. Derived, so the two cannot drift: any other directive added, removed or changed on either side fails.
  const html = read(import.meta.dirname, '..', '..', 'index.html');
  const webMetas = html.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/g) ?? [];
  expect(webMetas).toHaveLength(1);
  const web = directives(/content="([^"]+)"/.exec(webMetas[0] ?? '')?.[1] ?? '');
  expect(Object.keys(web).length).toBeGreaterThan(1);
  expect(directives(csp)).toEqual({ ...web, 'connect-src': 'ipc: http://ipc.localhost' });
  // The property, said directly: no directive names any scheme, host or wildcard but the app itself, inline style and data images
  // (as on the web) and Tauri's IPC channel; and only connect-src names the channel.
  for (const [name, value] of Object.entries(directives(csp))) {
    for (const source of value.split(/\s+/)) {
      const allowed = name === 'connect-src' ? ['ipc:', 'http://ipc.localhost'] : ["'self'", "'none'", "'unsafe-inline'", 'data:'];
      expect(allowed, `${name} allows ${source}`).toContain(source);
    }
  }
  // And it is the policy the desktop build writes into the page, in place of the web's (vite-desktop.ts), not beside it.
  const page = withDesktopCsp(html, desktopCsp(join(TAURI, 'tauri.conf.json')));
  const metas = page.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/g) ?? [];
  expect(metas).toHaveLength(1);
  expect(/content="([^"]+)"/.exec(metas[0] ?? '')?.[1]).toBe(csp);
  expect(page).not.toContain('api.anthropic.com');
  expect(page).not.toContain('localhost:11434');
});

test("Tauri adds no nonce or hash to the Mac page's style-src, so 'unsafe-inline' holds there as on the web", () => {
  // Tauri 2 adds a nonce to style-src (and hashes to script-src) of the assets it serves unless the directive is listed here
  // (tauri-utils' DisabledCspModificationKind: a bool or a list of directives). A nonce in style-src makes the browser ignore
  // 'unsafe-inline', and the 3D view's own styles would be refused. Exactly style-src: script-src keeps Tauri's hashes.
  const security = conf().app.security;
  expect(security.dangerousDisableAssetCspModification).toEqual(['style-src']);
  expect(directives(security.csp)['style-src']).toBe("'self' 'unsafe-inline'");
});

test('save_file takes the name and the text only, never a path', () => {
  // The command's parameters, read from main.rs: the app handle, the name the Save As offers, and the file's text. The dialog
  // picks the path; the page cannot. main.rs's own test holds the parameter types (it stops compiling if one is added).
  const main = read(TAURI, 'src', 'main.rs');
  const params = /async fn save_file\(([^)]*)\)/.exec(main)?.[1];
  expect(params?.split(',').map((p) => p.trim()).filter(Boolean)).toEqual(['app: tauri::AppHandle', 'name: String', 'text: String']);
});

test('tauri.conf.json: macOS 13, the identifier, no updater, and only the opener and dialog plugins', () => {
  const c = conf();
  expect(c.identifier).toBe('com.tucuxi.technologytransactionstrainer');
  expect(c.bundle.macOS.minimumSystemVersion).toBe('13.0');
  expect(c.bundle.createUpdaterArtifacts).toBe(false);
  expect(c.plugins ?? {}).toEqual({});
  // The build it wraps is the app's desktop build, never the e2e build.
  expect(c.build.frontendDist).toBe('../../app/dist-desktop');
  expect(c.build.beforeBuildCommand).toBe('npm --prefix ../app run build:desktop');
  const cargo = read(TAURI, 'Cargo.toml');
  expect([...cargo.matchAll(/^(tauri-plugin-[a-z-]+)\s*=/gm)].map((m) => m[1]).sort()).toEqual(['tauri-plugin-dialog', 'tauri-plugin-opener']);
  expect(cargo).not.toMatch(/^[^#\n]*updater/m);
  const main = read(TAURI, 'src', 'main.rs');
  expect([...main.matchAll(/\.plugin\((tauri_plugin_\w+)::init\(\)\)/g)].map((m) => m[1]).sort()).toEqual(['tauri_plugin_dialog', 'tauri_plugin_opener']);
});

test('the app has ten commands: the nine and save_document', () => {
  // One capability file, for the main window. The opener and the dialog are reached only through the app's own commands, which
  // use them on the page's behalf, so the page is granted the commands and no plugin permission (and no core one) of its own.
  // Task 2's seven (the key's five and the provider calls' two) are the app's commands too; none returns the key, and none but
  // key_commit writes the Keychain. Draft triage's Task 14 adds the tenth, save_document (the issues list's Save As, in bytes).
  const commands = ['key_commit', 'key_delete', 'key_pending_clear', 'key_pending_set', 'key_present', 'native_cancel', 'native_fetch', 'open_outside', 'save_document', 'save_file'];
  expect(readdirSync(join(TAURI, 'capabilities'))).toEqual(['default.json']);
  const cap = JSON.parse(read(TAURI, 'capabilities', 'default.json'));
  expect(cap.windows).toEqual(['main']);
  expect(cap.remote).toBeUndefined();
  expect(cap.platforms).toBeUndefined();
  expect([...cap.permissions].sort()).toEqual(commands.map((c) => `allow-${c.replace(/_/g, '-')}`));
  // The commands those permissions name are the app's, and the only ones it has.
  const list = (s: string) => s.split(',').map((x) => x.trim().replace(/"/g, '')).filter(Boolean).sort();
  const build = read(TAURI, 'build.rs');
  expect(list(/commands\(&\[([^\]]*)\]\)/.exec(build)![1])).toEqual(commands);
  const main = read(TAURI, 'src', 'main.rs');
  expect(list(/generate_handler!\[([^\]]*)\]/.exec(main)![1])).toEqual(commands);
  expect(main).not.toMatch(/fn key_get\b/);
  expect(main).not.toMatch(/fn key_set\b/);
});

test('openOutside opens only the releases page and the Mapper', async () => {
  // The page's list is the two, the explainer's Mapper link is one of them, and the Mac's own list (allow.rs) is the same two.
  expect(OUTSIDE_URLS).toEqual([RELEASES_URL, MAPPER_URL]);
  const allow = read(TAURI, 'src', 'allow.rs');
  expect([...new Set([...allow.matchAll(/"(https?:[^"]*)"/g)].map((m) => m[1]))].filter((u) => OUTSIDE_URLS.includes(u)).sort()).toEqual([...OUTSIDE_URLS].sort());
  expect([...allow.matchAll(/pub const \w+: &str = "([^"]*)"/g)].map((m) => m[1]).sort()).toEqual([...OUTSIDE_URLS].sort());

  const refused = [
    '',
    'https://github.com/',
    'https://github.com/Tucuxi-Inc/TechnologyTransactionsTrainer',
    `${RELEASES_URL}/`,
    `${RELEASES_URL}?x=1`,
    `${MAPPER_URL}#readme`,
    MAPPER_URL.replace('https:', 'http:'),
    MAPPER_URL.toUpperCase(),
    ` ${MAPPER_URL}`,
    'https://example.com/',
    'javascript:alert(1)',
    'file:///etc/passwd',
  ];
  // The web: window.open, for the two only.
  const open = vi.spyOn(window, 'open').mockImplementation(() => null);
  expect(isDesktop()).toBe(false);
  for (const url of refused) await expect(openOutside(url), url).rejects.toThrow();
  expect(open).not.toHaveBeenCalled();
  for (const url of OUTSIDE_URLS) await openOutside(url);
  expect(open.mock.calls).toEqual(OUTSIDE_URLS.map((url) => [url, '_blank', 'noopener,noreferrer']));

  // The Mac: the app's open_outside command, for the two only; never window.open.
  open.mockClear();
  onMac();
  expect(isDesktop()).toBe(true);
  for (const url of refused) await expect(openOutside(url), url).rejects.toThrow();
  expect(calls).toEqual([]);
  for (const url of OUTSIDE_URLS) await openOutside(url);
  expect(calls).toEqual(OUTSIDE_URLS.map((url) => ({ cmd: 'open_outside', args: { url } })));
  expect(open).not.toHaveBeenCalled();
});

test('saveFile on the Mac goes through the dialog command, and on the web through a download link', async () => {
  const made = vi.fn((_b: Blob) => 'blob:test/1');
  URL.createObjectURL = made as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  const clicked: string[] = [];
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.download);
  });
  onMac((cmd) => (cmd === 'save_file' ? false : null));
  expect(await saveFile('a.json', '{"x":1}')).toBe(false);
  expect(calls).toEqual([{ cmd: 'save_file', args: { name: 'a.json', text: '{"x":1}' } }]);
  expect(made).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();

  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  expect(await saveFile('b.json', '{}')).toBe(true);
  expect(clicked).toEqual(['b.json']);
  expect(calls).toHaveLength(1);
  expect(document.querySelector('a[download]')).toBeNull();
});

// Draft triage, Task 14: the issues list leaves the page as Markdown or a Word document. On the Mac through the tenth command,
// save_document, which takes bytes; save_file stays text-only with its JSON filter.

test('saveDocument on the Mac sends name, kind and bytes to save_document and nothing else', async () => {
  const made = vi.fn((_b: Blob) => 'blob:test/2');
  URL.createObjectURL = made as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  onMac((cmd) => (cmd === 'save_document' ? true : null));
  const bytes = new Uint8Array([0x50, 0x4b, 0, 255, 7]);
  expect(await saveDocument('issues-list-2026-12-07.docx', 'docx', bytes)).toBe(true);
  expect(await saveDocument('issues-list-2026-12-07.md', 'md', new Uint8Array([35, 32, 105]))).toBe(true);
  expect(calls).toEqual([
    { cmd: 'save_document', args: { name: 'issues-list-2026-12-07.docx', kind: 'docx', bytes: [0x50, 0x4b, 0, 255, 7] } },
    { cmd: 'save_document', args: { name: 'issues-list-2026-12-07.md', kind: 'md', bytes: [35, 32, 105] } },
  ]);
  // A kind the app does not save is refused before anything is sent.
  await expect(saveDocument('x.json', 'json' as 'md', bytes)).rejects.toThrow();
  expect(calls).toHaveLength(2);
  // The learner dismissing the Save As is false.
  onMac((cmd) => (cmd === 'save_document' ? false : null));
  expect(await saveDocument('issues-list-2026-12-07.md', 'md', bytes)).toBe(false);
  expect(made).not.toHaveBeenCalled();
  expect(click).not.toHaveBeenCalled();
});

test('saveDocument on the web offers the bytes as a download of their own type', async () => {
  const blobs: Blob[] = [];
  URL.createObjectURL = vi.fn((b: Blob) => {
    blobs.push(b);
    return `blob:test/${blobs.length}`;
  }) as unknown as typeof URL.createObjectURL;
  URL.revokeObjectURL = vi.fn();
  const clicked: string[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    clicked.push(this.download);
  });
  expect(isDesktop()).toBe(false);
  const docx = new Uint8Array([0x50, 0x4b, 3, 4, 200]);
  expect(await saveDocument('issues-list-2026-12-07.docx', 'docx', docx)).toBe(true);
  expect(await saveDocument('issues-list-2026-12-07.md', 'md', new TextEncoder().encode('# Issues'))).toBe(true);
  expect(clicked).toEqual(['issues-list-2026-12-07.docx', 'issues-list-2026-12-07.md']);
  expect(blobs.map((b) => b.type)).toEqual(['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'text/markdown']);
  expect([...new Uint8Array(await blobs[0].arrayBuffer())]).toEqual([...docx]);
  expect(new TextDecoder().decode(await blobs[1].arrayBuffer())).toBe('# Issues');
  expect(document.querySelector('a[download]')).toBeNull();
  await expect(saveDocument('x.json', 'json' as 'md', docx)).rejects.toThrow();
  expect(blobs).toHaveLength(2);
});

test('save_document takes the app, a name, a kind and the bytes, never a path', () => {
  // Read from main.rs, as save_file's are: the dialog picks the path, and the filter comes from the kind through a fixed native
  // table. main.rs's own tests hold the parameter types and the refusal of any other kind.
  const main = read(TAURI, 'src', 'main.rs');
  const params = /async fn save_document\(([^)]*)\)/.exec(main)?.[1];
  expect(params?.split(',').map((p) => p.trim()).filter(Boolean)).toEqual(['app: tauri::AppHandle', 'name: String', 'kind: String', 'bytes: Vec<u8>']);
  // save_file is untouched by it: still the name and the text, with its JSON filter.
  expect(/async fn save_file\([^)]*\)[^{]*\{[^}]*\.add_filter\("JSON", &\["json"\]\)/.exec(main)).not.toBeNull();
});
