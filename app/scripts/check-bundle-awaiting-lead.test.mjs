// @vitest-environment node
// check-bundle's rule for the lead's placeholder wording, run for real: the script against a made-up build (a dist and a Mac
// app's dist-desktop) that holds "Awaiting the lead" fails with the file named; the same build without it passes.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { mapRecordFileFor } from '../vite-map-layout.ts';
import { rawTestContent } from '../src/test-content/index.ts';
import { tempPrefix } from '../src/test-temp.ts';

const APP = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(APP, 'scripts', 'check-bundle.mjs');
const made = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const CSP_META = readFileSync(join(APP, 'index.html'), 'utf8').match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/)[0];
const TAURI_CSP = JSON.parse(readFileSync(join(APP, '..', 'desktop', 'src-tauri', 'tauri.conf.json'), 'utf8')).app.security.csp;
const PROBE = 'Plain words of the probe card reasoning sit in its own chunk';

/** A content folder and a build named `distName`, with `extra` files in it (name -> text). No orchestration file. */
function fixture(distName, desktop, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), `${tempPrefix('app')}awaiting-`));
  made.push(root);
  mkdirSync(join(root, 'cards'));
  mkdirSync(join(root, 'scenarios'));
  const raw = rawTestContent();
  for (const c of raw.cards) writeFileSync(join(root, 'cards', `${c.id}.json`), JSON.stringify(c));
  for (const s of raw.scenarios) writeFileSync(join(root, 'scenarios', `${s.id}.json`), JSON.stringify(s));
  const probe = JSON.parse(JSON.stringify(raw.cards.find((c) => c.id === 'why-now')));
  probe.id = 'zz-probe';
  probe.criteria[0].reasoning = PROBE;
  writeFileSync(join(root, 'cards', 'zz-probe.json'), JSON.stringify(probe));
  const dist = join(root, distName);
  mkdirSync(join(dist, 'assets'), { recursive: true });
  const csp = desktop ? `<meta http-equiv="Content-Security-Policy" content="${TAURI_CSP}">` : CSP_META;
  writeFileSync(join(dist, 'index.html'), `${csp}<script type="module" crossorigin src="/assets/index.js"></script>`);
  writeFileSync(join(dist, 'assets', 'index.js'), 'console.log("app");');
  for (const c of [...raw.cards, probe]) writeFileSync(join(dist, 'assets', `${c.id}.js`), `export default ${JSON.stringify(c)};`);
  for (const [name, text] of Object.entries(extra)) writeFileSync(join(dist, 'assets', name), text);
  mkdirSync(join(root, 'records'));
  writeFileSync(mapRecordFileFor(join(root, 'records'), dist), JSON.stringify({ imported: false, entry: 'assets/index.js' }));
  return { root, dist };
}

function check({ root, dist }, desktop) {
  const args = desktop ? [SCRIPT, '--desktop', dist] : [SCRIPT, dist];
  try {
    return { code: 0, out: execFileSync('node', args, { env: { ...process.env, TTT_CONTENT_ROOT: root, TTT_BUILD_RECORD_DIR: join(root, 'records') }, encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e) {
    return { code: e.status, out: `${e.stdout}${e.stderr}` };
  }
}

describe('check-bundle refuses a dist holding the awaiting-the-lead marker', () => {
  const WORDS = `var n="[Awaiting the lead's wording]";`;
  for (const [distName, desktop] of [['dist', false], ['dist-desktop', true]]) {
    test(`${distName}: a chunk holding the marker fails, naming the file; the same build without it passes`, () => {
      const clean = check(fixture(distName, desktop), desktop);
      expect(clean.out).toContain('bundle check passed');
      expect(clean.code).toBe(0);
      const bad = check(fixture(distName, desktop, { 'triage.js': WORDS }), desktop);
      expect(bad.code).toBe(1);
      expect(bad.out).toContain(`FAIL: assets/triage.js holds the lead's placeholder wording ("Awaiting the lead")`);
    });
  }
  test('the marker in a file that is not a chunk (the page) fails too', () => {
    const f = fixture('dist', false);
    writeFileSync(join(f.dist, 'index.html'), `${readFileSync(join(f.dist, 'index.html'), 'utf8')}<p>Awaiting the lead</p>`);
    const r = check(f, false);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`FAIL: index.html holds the lead's placeholder wording`);
  });
});
