// The Mac self-test drive (mac-selftest.ts) is in test builds only (M4 Task 3), by construction on both sides:
//   the page: the module is reached only by a dynamic import() behind import.meta.env.VITE_MAC_SELFTEST === '1', and the bundle check
//             (scripts/check-bundle.mjs, run by every build and by build:desktop) fails a build holding its marker or a selftest
//             command's name;
//   the Mac:  its commands live in src/selftest.rs, compiled only with the `selftest` cargo feature, which no default turns on; build.rs
//             names them only under that feature; tauri.conf.json and the capability file never mention them (the test build adds
//             its capability through `tauri build --config`); desktop/scripts/check-app.sh fails a release .app whose binary holds them.
// The built release .app itself is checked by check-app.sh and by desktop/src-tauri/tests/privacy.rs (the bundled assets).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { MAC_SELFTEST_MARKER, SELFTEST_COMMANDS } from './mac-selftest';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const APP = join(SRC, '..');
const TAURI = join(APP, '..', 'desktop', 'src-tauri');
const SCRIPTS = join(APP, '..', 'desktop', 'scripts');
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');
const MODULE = join('platform', 'mac-selftest.ts');
/** The text with its comments blanked (same length), so that a sentence naming the module is not an import of it. */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/[^\n]*/gm, (c) => ' '.repeat(c.length));

const shipped = (root: string, dir = root): [string, string][] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    const f = relative(root, p);
    if (statSync(p).isDirectory()) return f === 'test-content' ? [] : shipped(root, p);
    if (!/\.(?:tsx?|mts|jsx?)$/.test(name) || /\.test\.(?:tsx?|mts|jsx?)$/.test(name)) return [];
    return [[f, readFileSync(p, 'utf8')]];
  });

describe('the test-only drive flag is absent from a release build', () => {
  test('the page reaches the drive only by a dynamic import() behind VITE_MAC_SELFTEST', () => {
    const reaches = shipped(SRC).filter(([f, t]) => f !== MODULE && /mac-selftest/.test(code(t)));
    // Exactly one file reaches it: main.tsx, in the guarded form.
    expect(reaches.map(([f]) => f)).toEqual(['main.tsx']);
    const main = code(reaches[0][1]);
    const at = main.search(/import\(\s*['"][^'"]*mac-selftest['"]\s*\)/);
    expect(at).toBeGreaterThan(0);
    expect(main.slice(Math.max(0, at - 200), at)).toMatch(/import\.meta\.env\.VITE_MAC_SELFTEST\s*===\s*'1'/);
    expect(main).not.toMatch(/^\s*import\s[^(]*mac-selftest/m);
  });

  test("the bundle check looks for the drive's marker and every selftest command's name", () => {
    const check = read(APP, 'scripts', 'check-bundle.mjs');
    expect(check).toContain(MAC_SELFTEST_MARKER);
    for (const c of SELFTEST_COMMANDS) expect(check).toContain(c);
    // The marker and the names are the module's own (so a build holding the module holds them).
    const mod = read(SRC, MODULE);
    expect(mod).toContain(`'${MAC_SELFTEST_MARKER}'`);
    for (const c of SELFTEST_COMMANDS) expect(read(TAURI, 'src', 'selftest.rs')).toContain(`fn ${c}(`);
    // The Rust test that reads the bundled page (tests/privacy.rs) and the .app check (check-app.sh) look for the same.
    for (const f of [read(TAURI, 'tests', 'privacy.rs'), read(SCRIPTS, 'check-app.sh')]) {
      expect(f).toContain(MAC_SELFTEST_MARKER);
      for (const c of SELFTEST_COMMANDS) expect(f).toContain(c);
    }
  });

  test('the Mac side compiles its self-test commands only under the `selftest` feature, which nothing turns on by default', () => {
    const cargo = read(TAURI, 'Cargo.toml');
    expect(cargo).toMatch(/^\[features\]\s*\nselftest = \[\]\s*$/m);
    expect(cargo).not.toMatch(/^default\s*=.*selftest/m);
    const selftest = read(TAURI, 'src', 'selftest.rs');
    expect(code(selftest).trimStart().startsWith('#![cfg(feature = "selftest")]')).toBe(true);
    const main = code(read(TAURI, 'src', 'main.rs'));
    // Every line of main.rs naming the self-test is under the feature's cfg (the line itself or the one before it).
    const lines = main.split('\n');
    const naming = lines.map((l, i) => [l, i] as const).filter(([l]) => /selftest/.test(l) && !/feature = "selftest"/.test(l));
    expect(naming.length).toBeGreaterThan(0);
    for (const [l, i] of naming) expect(`${lines[i - 1]}\n${l}`, l).toMatch(/#\[cfg\(feature = "selftest"\)\]/);
    // build.rs names the commands only when cargo says the feature is on.
    const build = read(TAURI, 'build.rs');
    expect(build).toMatch(/CARGO_FEATURE_SELFTEST/);
    // The test build's list is the release list and the self-test's four (SELFTEST_COMMANDS), in that order; and both builds first drop generated permission
    // files of commands they do not name (a release build after a test build would otherwise carry the self-test's).
    const names = (s: string) => [...s.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
    const testList = names(/const SELFTEST: &\[&str\] = &\[([^\]]*)\]/.exec(build)![1]);
    const releaseList = names(/commands\(&\[([^\]]*)\]\)/.exec(build)![1]);
    expect(testList).toEqual([...releaseList, ...SELFTEST_COMMANDS]);
    expect([...build.matchAll(/drop_stale_permissions\(/g)]).toHaveLength(3);
    // The release config and capability never mention it, nor does anything the release build reads.
    for (const f of [['tauri.conf.json'], ['capabilities', 'default.json']]) expect(read(TAURI, ...f)).not.toMatch(/selftest/i);
  });

  test('the self-test build is its own: a suffixed identifier, its own page folder, its own .app, never the release ones', () => {
    // The script's commands, its comment lines left out.
    const build = read(SCRIPTS, 'selftest-build.sh').replace(/^\s*#.*$/gm, '');
    expect(build).toMatch(/VITE_MAC_SELFTEST=1/);
    expect(build).toMatch(/--features selftest/);
    expect(build).toMatch(/com\.tucuxi\.technologytransactionstrainer\.selftest-/);
    expect(build).toMatch(/dist-selftest/);
    expect(build).not.toMatch(/dist-desktop/);
  });

  test('the drive makes no network call of its own: the only one is the app\'s Ollama tag list, and only when asked', () => {
    const mod = code(read(SRC, MODULE));
    expect(mod).not.toMatch(/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|https?:\/\//);
    expect([...mod.matchAll(/listOllamaModels\(/g)]).toHaveLength(1);
    expect(mod).not.toMatch(/\/api\/chat|createOllamaProvider|createAnthropicProvider|key(?:Commit|PendingSet|Delete|Present)/);
  });
});
