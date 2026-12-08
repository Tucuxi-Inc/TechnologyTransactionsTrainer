// @vitest-environment node
// check-bundle's rule that zod and its jitless setting (src/zod-config.ts) share one chunk (Task 21, from Task 20's deferred minor),
// run for real: the script against a made-up build. The fixture builder follows check-bundle-awaiting-lead.test.mjs's.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, test } from 'vitest';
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
const PROBE = 'Plain words of the probe card reasoning sit in its own chunk';

/** A content folder and a build, with `extra` chunks in it (name -> text). */
function fixture(extra = {}) {
  const root = mkdtempSync(join(tmpdir(), `${tempPrefix('app')}zod-`));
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
  const dist = join(root, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), `${CSP_META}<script type="module" crossorigin src="/assets/index.js"></script>`);
  writeFileSync(join(dist, 'assets', 'index.js'), 'console.log("app");');
  for (const c of [...raw.cards, probe]) writeFileSync(join(dist, 'assets', `${c.id}.js`), `export default ${JSON.stringify(c)};`);
  for (const [name, text] of Object.entries(extra)) writeFileSync(join(dist, 'assets', name), text);
  mkdirSync(join(root, 'records'));
  writeFileSync(mapRecordFileFor(join(root, 'records'), dist), JSON.stringify({ imported: false, entry: 'assets/index.js' }));
  return { root, dist };
}

function check({ root, dist }) {
  try {
    return { code: 0, out: execFileSync('node', [SCRIPT, dist], { env: { ...process.env, TTT_CONTENT_ROOT: root, TTT_BUILD_RECORD_DIR: join(root, 'records') }, encoding: 'utf8', stdio: 'pipe' }) };
  } catch (e) {
    return { code: e.status, out: `${e.stdout}${e.stderr}` };
  }
}

const CORE = 'function c(e){return e?.jitless||typeof navigator<`u`}';
const CONFIG = 'r.config({jitless:!0});';

test('zod with its jitless setting in its own chunk passes; the setting in another chunk fails, naming both', () => {
  const together = check(fixture({ 'zod.js': CORE + CONFIG }));
  expect(together.out).toContain('bundle check passed');
  expect(together.code).toBe(0);
  const apart = check(fixture({ 'zod.js': CORE, 'later.js': CONFIG }));
  expect(apart.code).toBe(1);
  expect(apart.out).toContain("FAIL: zod's jitless setting is in assets/later.js, not beside zod's core in assets/zod.js");
}); // fails if check-bundle lets the setting sit apart from zod

test('zod with no jitless setting at all fails', () => {
  const r = check(fixture({ 'zod.js': CORE }));
  expect(r.code).toBe(1);
  expect(r.out).toContain("FAIL: zod's jitless setting is in 0 chunks");
}); // fails if zod can ship without its setting
