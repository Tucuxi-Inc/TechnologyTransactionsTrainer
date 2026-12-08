import { existsSync } from 'node:fs';
import { defineConfig, devices, firefox, webkit } from '@playwright/test';

// The production-build specs skip a browser Playwright does not have here (nothing is installed by the
// tests). Said once, by the runner itself, not by each worker.
if (!process.env.TEST_WORKER_INDEX) {
  for (const [name, type] of [['WebKit', webkit], ['Firefox', firefox]] as const) {
    let found = false;
    try {
      found = existsSync(type.executablePath());
    } catch {
      found = false;
    }
    if (!found) console.log(`${name} is not installed for Playwright on this machine: the production-build specs are skipped in ${name}.`);
  }
}

/**
 * Where each preview server's stdout and stderr go (M4 Task 9, fix round 1): with TTT_E2E_SERVER_LOG_DIR set (scripts/e2e.mjs sets it
 * to the run's notes folder), the whole command's output, the build's and the server's, is appended to a file of that server's own
 * there, which a failed run keeps beside its results. Unset (a bare `npx playwright test`), the output is as before.
 */
export const serverLogged = (command: string, file: string): string => {
  const dir = process.env.TTT_E2E_SERVER_LOG_DIR;
  return dir ? `(${command}) >> ${JSON.stringify(`${dir}/${file}`)} 2>&1` : command;
};

// Fixed ports that nothing else on a development machine uses: one for the end-to-end build on the
// tests' frozen content, one for the production build.
const PORT = 4179;
const PROD_PORT = 4180;

// The production-build specs that run in every browser Playwright has here (the others run in Chromium): the failed fetch's Try
// again and, since M3 Task 14, the whole of map.spec.ts (the topic and no-WebGL2 specs need the real layout). A grep is matched
// against the file's path and the test's title, so the file's name selects its specs. WebKit and, since M4 Task 9, Firefox run them.
const IN_EVERY_BROWSER = [/a failed fetch is recovered by Try again/, /map\.spec\.ts/];
// The end-to-end build's specs that run in every browser: the accessibility pass and the unusable-reply spec (M4 Task 9).
const E2E_EVERY_BROWSER = /(a11y|unusable)\.spec\.ts$/;

export default defineConfig({
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list']],
  // No service worker may ever register; the privacy test also fails if one tries.
  // A failed test keeps its trace and screenshot (in test-results/, which is git-ignored).
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure', serviceWorkers: 'block' },
  projects: [
    // The app on the frozen test content, with the scripted provider.
    { name: 'chromium', testDir: './e2e', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PORT}` } },
    // Four specs in WebKit too, on the same build: the "do less" point's (less-point.spec.ts), M3's (m3.spec.ts, Task 14), and Task
    // 18's live view and narrow session (live-view.spec.ts, narrow-session.spec.ts). Each skips itself, saying why, when WebKit cannot
    // take a click here (a locked screen); a skip is never counted as a pass. Task 18's map3d.spec.ts stays Chromium only: it reads
    // the 3D view as Chromium's software WebGL draws it, and WebKit's WebGL is not that renderer, so its pixels and context figures
    // would not hold there.
    // M4 Task 9: the accessibility pass and the unusable-reply spec run in WebKit too, and in Firefox (its own project, below).
    // Draft triage Task 2: the document reader's spec (triage-read.spec.ts) runs in WebKit too, under its policy. (Not yet in the
    // firefox project: scripts/e2e-projects.test.mjs pins that project to the two specs above, and only the lead may change that test.)
    // Draft triage Task 20: the triage specs with an accessibility pass (draft, product document, question) run in WebKit too, for that
    // pass only: each of their other tests skips itself outside Chromium. Not in Firefox, for the reason above.
    {
      name: 'webkit',
      testDir: './e2e',
      testMatch: [/(less-point|m3|live-view|narrow-session)\.spec\.ts$/, E2E_EVERY_BROWSER, /triage-read\.spec\.ts$/, /triage-(draft|product|question)\.spec\.ts$/],
      use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${PORT}` },
    },
    { name: 'firefox', testDir: './e2e', testMatch: E2E_EVERY_BROWSER, use: { ...devices['Desktop Firefox'], baseURL: `http://localhost:${PORT}` } },
    // A normal build: the real catalog, lazy card chunks and the real Ollama code, the network faked by routing.
    { name: 'prod-chromium', testDir: './e2e-prod', use: { ...devices['Desktop Chrome'], baseURL: `http://localhost:${PROD_PORT}` } },
    // Skipped, with a message naming the browser, when Playwright does not have it installed here. WebKit and Firefox run the same
    // every-browser specs (IN_EVERY_BROWSER).
    { name: 'prod-webkit', testDir: './e2e-prod', grep: IN_EVERY_BROWSER, use: { ...devices['Desktop Safari'], baseURL: `http://localhost:${PROD_PORT}` } },
    { name: 'prod-firefox', testDir: './e2e-prod', grep: IN_EVERY_BROWSER, use: { ...devices['Desktop Firefox'], baseURL: `http://localhost:${PROD_PORT}` } },
  ],
  webServer: [
    {
      // The scripted provider is compiled in only by VITE_E2E=1, into its own folder, so a test build
      // can never be mistaken for (or left in place of) the production dist/.
      // One run at a time is held by scripts/e2e.mjs (`npm run e2e`), before this command or the build runs.
      command: serverLogged(
        `VITE_E2E=1 VITE_TTT_TRIAGE=1 npx vite build --outDir dist-e2e --emptyOutDir && npx vite preview --outDir dist-e2e --port ${PORT} --strictPort --host localhost`,
        'preview-e2e.log',
      ),
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      // The production build, built once by the app's own build command (bundle check included), which turns draft triage on
      // (VITE_TTT_TRIAGE=1, Task 22), so the prod specs walk it as a release build has it.
      command: serverLogged(`npm run build && npx vite preview --outDir dist --port ${PROD_PORT} --strictPort --host localhost`, 'preview-prod.log'),
      url: `http://localhost:${PROD_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
});
