// `npm run check:desktop-page`, after `npm run build:desktop`: the Mac app's page (dist-desktop) in WebKit, the engine of the Mac
// app's window, under its own policy (tauri.conf.json's, which the build wrote into the page). It agrees to the agreement, then goes from Welcome to the
// explainer, its map in 3D and flat, then the whole map with one place's panel open, in the flat view and in 3D. It fails on any
// Content-Security-Policy violation (a `securitypolicyviolation` event) and on any console error or uncaught page error.
// The page is served by `vite preview`, so this is WebKit under the Mac policy, not Tauri's own window and protocol; there is no
// IPC here, and nothing on this path calls it. Every control is pressed with the keyboard: WebKit on macOS takes no pointer input
// while the screen is locked, and the keyboard reaches the same controls.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { webkit } from '@playwright/test';

const app = fileURLToPath(new URL('..', import.meta.url));
const dist = join(app, 'dist-desktop');
const PORT = Number(process.env.TTT_DESKTOP_CHECK_PORT ?? 4198);
const BASE = `http://localhost:${PORT}`;
const fail = (msg) => {
  console.error(`FAIL: ${msg}`);
  process.exitCode = 1;
};

// The page must be the desktop build of the policy now in tauri.conf.json: never pass by looking at an old build.
const conf = JSON.parse(readFileSync(join(app, '..', 'desktop', 'src-tauri', 'tauri.conf.json'), 'utf8'));
const want = conf?.app?.security?.csp;
if (!existsSync(join(dist, 'index.html'))) {
  fail(`${dist}/index.html is missing (run "npm run build:desktop" first)`);
  process.exit(1);
}
const built = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i.exec(readFileSync(join(dist, 'index.html'), 'utf8'))?.[1];
if (built !== want) {
  fail(`dist-desktop's policy is not tauri.conf.json's (run "npm run build:desktop"):\n  built: ${built}\n  conf:  ${want}`);
  process.exit(1);
}

const server = spawn('npx', ['vite', 'preview', '--outDir', 'dist-desktop', '--port', String(PORT), '--strictPort', '--host', 'localhost'], { cwd: app, stdio: 'ignore' });
const browser = { current: null };
try {
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(BASE)).ok) break;
    } catch {
      // not up yet
    }
    if (i > 100) throw new Error(`vite preview did not answer at ${BASE}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  browser.current = await webkit.launch();
  const page = await browser.current.newPage({ viewport: { width: 1280, height: 900 } });
  await page.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(`${e.violatedDirective} blocked ${e.blockedURI || '(inline)'}${e.sourceFile ? ` in ${e.sourceFile}` : ''}`));
  });
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
  page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
  const others = [];
  page.on('request', (r) => new URL(r.url()).origin !== BASE && others.push(r.url()));
  const settle = () => page.waitForTimeout(1200);
  const steps = [];
  const step = async (name, fn) => {
    await fn();
    await settle();
    steps.push(name);
  };

  // The agreement before first use (M4 Task 7) is in front of every screen until "I agree": a fresh page opens on it, so the walk
  // agrees first, with the keyboard, and goes on once it is gone (Task 21; the check had waited for Welcome behind it).
  await step('the agreement', async () => {
    await page.goto(BASE);
    const agreement = page.getByRole('dialog', { name: 'Before you begin' });
    await agreement.getByRole('button', { name: 'I agree' }).press('Enter');
    await agreement.waitFor({ state: 'detached' });
  });
  await step('Welcome', async () => {
    await page.getByRole('link', { name: 'See how the mentor was built' }).waitFor();
  });
  const explainMap = page.getByRole('region', { name: 'The habit map' });
  await step("the explainer's map in 3D", async () => {
    await page.getByRole('link', { name: 'See how the mentor was built' }).press('Enter');
    await explainMap.locator('canvas').waitFor();
  });
  await step("the explainer's map flat", async () => {
    await explainMap.getByRole('button', { name: 'Map', exact: true }).press('Enter');
    await explainMap.getByRole('group', { name: /^Habit map:/ }).waitFor();
  });
  await step('the whole map, flat, with a place\'s panel open', async () => {
    await explainMap.locator('[data-node]').first().press('Enter');
    await page.getByRole('heading', { name: 'Your habit map' }).waitFor();
    const map3d = page.getByRole('button', { name: '3D', exact: true });
    if ((await map3d.getAttribute('aria-pressed')) === 'true') await page.getByRole('button', { name: 'Map', exact: true }).press('Enter');
    const group = page.getByRole('group', { name: /^Habit map:/ });
    await group.waitFor();
    await group.locator('[data-node]').first().press('Enter');
    await page.getByRole('dialog').waitFor();
  });
  await step('the whole map in 3D, the panel still open', async () => {
    await page.getByRole('button', { name: '3D', exact: true }).press('Enter');
    await page.locator('canvas').waitFor();
    await page.getByRole('dialog').waitFor();
  });

  const violations = await page.evaluate(() => window.__cspViolations);
  if (violations.length) fail(`${violations.length} Content-Security-Policy violations:\n  ${[...new Set(violations)].join('\n  ')}`);
  if (errors.length) fail(`${errors.length} console or page errors:\n  ${errors.join('\n  ')}`);
  if (others.length) fail(`requests to another host:\n  ${others.join('\n  ')}`);
  if (!process.exitCode) console.log(`desktop page check passed in WebKit under the Mac policy: ${steps.join('; ')}. No policy violation, no console or page error, no request away from the page's own origin.`);
} catch (e) {
  fail(e instanceof Error ? e.message : String(e));
} finally {
  await browser.current?.close();
  server.kill();
}
