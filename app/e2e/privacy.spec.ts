// The scripted provider replays e2e/scripts/*.json. This file proves what the app's own pages do on
// the network: which hosts they reach and which browser features they use. It never exercises the
// real provider code paths or real hosts, so it cannot show that a real model call works.
import { readFileSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  agree,
  agreement,
  draftLine,
  FAKE_KEY,
  finishSession,
  finishWritten,
  firstRunToHome,
  confirmNotice,
  frameWork,
  openGate,
  ownSessionFromReading,
  pasteOwn,
  sentCalls,
  startSession,
  storageDump,
  switchScript,
  toDraftFrame,
  withoutLessOrAsk,
} from './helpers';

/** The policy, directive by directive, exactly as index.html must serve it. */
const EXPECTED_CSP: Record<string, string> = {
  'default-src': "'self'",
  'connect-src': "'self' https://api.anthropic.com http://localhost:11434",
  'style-src': "'self' 'unsafe-inline'",
  'font-src': "'self'",
  'img-src': "'self' data:",
  'worker-src': "'none'",
  'object-src': "'none'",
  'base-uri': "'self'",
  'form-action': "'self'",
};

function directives(csp: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of csp.split(';')) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) out[name] = values.join(' ');
  }
  return out;
}

test('first run, a seed session, a written session, an own session and Settings contact no other host', async ({ page, context, baseURL }) => {
  await withoutLessOrAsk(page);
  const hosts = new Set<string>();
  const seen: string[] = [];
  // Things the app has none of: any of these appearing at all fails the test.
  const forbidden: string[] = [];

  const note = (url: string) => {
    const u = new URL(url);
    // data: and blob: URLs never leave the page.
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
    hosts.add(u.host);
    seen.push(url);
  };
  // On the context, so requests from popups and service workers count too.
  context.on('request', (r) => note(r.url()));
  context.on('requestfailed', (r) => note(r.url()));
  context.on('serviceworker', (w) => forbidden.push(`service worker ${w.url()}`));
  context.on('page', (p) => {
    if (p !== page) forbidden.push(`new page or tab ${p.url()}`);
  });
  page.on('popup', (p) => forbidden.push(`popup ${p.url()}`));
  page.on('websocket', (ws) => forbidden.push(`WebSocket ${ws.url()}`));
  page.on('worker', (w) => forbidden.push(`worker ${w.url()}`));

  // The policy may stop a request, a worker or a socket before the network sees it. Every
  // violation is a failure whatever its host, and a blocked URL still counts as a host contacted.
  await context.exposeFunction('reportViolation', (directive: string, url: string) => {
    forbidden.push(`CSP violation of ${directive}: ${url}`);
    if (/^https?:|^wss?:/.test(url)) note(url);
  });
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { reportViolation(d: string, u: string): void }).reportViolation(e.effectiveDirective, e.blockedURI);
    });
  });

  // Nothing addressed elsewhere leaves the machine: a request to any origin but the app's own is aborted before it is
  // sent, and recorded. Recorded and refused is still a failure: the app must not try.
  const own = new URL(baseURL!).origin;
  const attempted: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own) return route.continue();
    attempted.push(url);
    return route.abort('blockedbyclient');
  });

  const first = await page.goto('/');
  // The built page the browser received carries exactly one policy, and it says exactly this.
  const html = await first!.text();
  const metas = html.match(/<meta\s+http-equiv="Content-Security-Policy"[^>]*>/gi) ?? [];
  expect(metas).toHaveLength(1);
  const served = /content="([^"]+)"/i.exec(metas[0])![1];
  expect(directives(served)).toEqual(EXPECTED_CSP);
  // And it is the policy the browser is enforcing.
  expect(await page.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content')).toBe(served);

  await firstRunToHome(page);
  await startSession(page);
  await finishSession(page);
  // A scenario the model writes, its questions written while the learner is in Frame.
  await switchScript(page, 'written-session');
  await toDraftFrame(page);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page);
  // The learner's own situation, sent as written after the notice (the word list for checking the mentor's text is a chunk of the app's own), then a whole session.
  await switchScript(page, 'own-session');
  await pasteOwn(page);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  await ownSessionFromReading(page);
  await page.reload();
  await expect(page.getByRole('heading', { name: "Habits you've practiced" })).toBeVisible();
  // The word list for checking the mentor's text was fetched (from the app's own origin, as the host set below shows).
  expect(seen.some((u) => u.includes('ttt-vocabulary'))).toBe(true);

  // Settings, every section: the mentor's Test (one model_check call on the scripted provider; the real providers' own hosts are
  // not exercised here, as the header says), the look, the level and the glossary,
  // Export (its link is a blob: address, which never leaves the page), Import of that file, and Erase.
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  const callsBefore = (await sentCalls(page)).length;
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await expect.poll(async () => (await sentCalls(page)).slice(callsBefore).map((c) => c.purpose)).toEqual(['model_check']);
  // A choice in Learning shows once it is saved, so each is pressed and then awaited.
  for (const name of ['Lamplight', 'Independent', 'Off']) {
    await page.getByRole('radio', { name, exact: true }).click();
    await expect(page.getByRole('radio', { name, exact: true })).toBeChecked();
  }
  await page.getByRole('button', { name: 'Export everything' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /\.json$/ }).click()]);
  expect(download.url()).toMatch(/^blob:/);
  await page.locator('input[data-import-file]').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: readFileSync((await download.path())!) });
  await page.getByRole('button', { name: 'Replace everything' }).click();
  await expect(page.getByText('Imported. This browser now holds what was in the file.')).toBeVisible();
  // Erase's first press asks; the second, on the confirm button of the same name, erases, and the app starts again.
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('button', { name: 'Erase everything' }).click();
  // The agreement went with everything else (M4 Task 7): the app asks for it again, then Welcome.
  await agree(page);
  await expect(page.getByRole('heading', { name: 'Practice thinking through a deal, with a mentor beside you.' })).toBeVisible();
  // The restarted app settles before anything is counted: the network goes quiet (networkidle alone resolves at once when the
  // page's load already reached it, so half a second is waited as well), and the page draws twice more.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

  expect(forbidden, 'the app used something it has none of').toEqual([]);
  expect(attempted, 'requests to another origin, aborted before they were sent').toEqual([]);
  // The set, not a list of names: anything else, fonts and CDNs included, fails here.
  expect([...hosts], `requests: ${seen.join(', ')}`).toEqual([new URL(own).host]);
});

// The map's 3D view (M3 Tasks 17 and 18): its libraries are bundled, a chunk of the app's own, never a CDN's. Opening it, drawing,
// choosing a place (its panel opens), the whole map again, turning, the progress look, the flat map and the list, then a session's
// live view on the 3D graph: every request goes to the app's own origin, and the page uses nothing it has none of (no worker, no
// socket, no service worker, no policy violation).
test('with the 3D view or the live view open, no request leaves for another host', async ({ page, context, baseURL }) => {
  const hosts = new Set<string>();
  const seen: string[] = [];
  const forbidden: string[] = [];
  const note = (url: string) => {
    const u = new URL(url);
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
    hosts.add(u.host);
    seen.push(url);
  };
  context.on('request', (r) => note(r.url()));
  context.on('requestfailed', (r) => note(r.url()));
  context.on('serviceworker', (w) => forbidden.push(`service worker ${w.url()}`));
  page.on('websocket', (ws) => forbidden.push(`WebSocket ${ws.url()}`));
  page.on('worker', (w) => forbidden.push(`worker ${w.url()}`));
  await context.exposeFunction('reportViolation', (directive: string, url: string) => {
    forbidden.push(`CSP violation of ${directive}: ${url}`);
    if (/^https?:|^wss?:/.test(url)) note(url);
  });
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { reportViolation(d: string, u: string): void }).reportViolation(e.effectiveDirective, e.blockedURI);
    });
  });
  const own = new URL(baseURL!).origin;
  const attempted: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own) return route.continue();
    attempted.push(url);
    return route.abort('blockedbyclient');
  });

  await firstRunToHome(page);
  const before = seen.length;
  await page.getByRole('button', { name: 'See your habit map' }).click();
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  const canvas = page.getByRole('img', { name: /^A 3D drawing of your habit map\./ });
  await expect(canvas).toBeVisible();
  // A place, chosen in the drawing (by the e2e build's list of its places' screen positions, once the layout has settled): its panel opens.
  await expect.poll(async () => JSON.parse((await canvas.getAttribute('data-e2e-nodes')) ?? '[]').length, { timeout: 20_000 }).toBeGreaterThan(0);
  const [at] = JSON.parse((await canvas.getAttribute('data-e2e-nodes'))!) as { id: string; x: number; y: number }[];
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + at.x, box.y + at.y);
  await page.waitForTimeout(150);
  await page.mouse.click(box.x + at.x, box.y + at.y);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: 'See the whole map' }).click();
  await page.getByRole('button', { name: 'Turn slowly' }).click();
  await page.getByRole('button', { name: 'Your progress' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.waitForLoadState('networkidle');
  // The 3D view's chunk was fetched, from the app's own origin.
  expect(seen.slice(before).some((u) => new URL(u).pathname.endsWith('.js'))).toBe(true);
  // The live view in a session (Task 18): opened from the stage rail, on the 3D graph with the live layer, then closed.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await startSession(page);
  await page.getByRole('button', { name: 'Watch it on the map' }).click();
  const live = page.getByRole('complementary', { name: 'Watch it on the map' });
  // The list was chosen on the map above, and the choice is kept for the page session: 3D is one press away.
  await expect(live.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await live.getByRole('button', { name: '3D', exact: true }).click();
  await expect(live.getByRole('img', { name: /^A 3D drawing of your habit map\./ })).toBeVisible();
  await expect.poll(async () => JSON.parse((await live.getByRole('img').getAttribute('data-e2e-nodes')) ?? '[]').length, { timeout: 20_000 }).toBeGreaterThan(0);
  await live.getByRole('button', { name: 'Close the map' }).click();
  await expect(live).toHaveCount(0);
  await page.waitForLoadState('networkidle');
  expect(forbidden, 'the app used something it has none of').toEqual([]);
  expect(attempted, 'requests to another origin, aborted before they were sent').toEqual([]);
  expect([...hosts], `requests: ${seen.join(', ')}`).toEqual([new URL(own).host]);
});

/**
 * Watches every request from the context, and everything the app has none of, as the tests above do; a request to any origin but
 * the app's own is aborted before it is sent and recorded.
 */
async function watchHosts(page: Page, context: BrowserContext, baseURL: string) {
  const hosts = new Set<string>();
  const seen: string[] = [];
  const forbidden: string[] = [];
  const note = (url: string) => {
    const u = new URL(url);
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
    hosts.add(u.host);
    seen.push(url);
  };
  context.on('request', (r) => note(r.url()));
  context.on('requestfailed', (r) => note(r.url()));
  context.on('serviceworker', (w) => forbidden.push(`service worker ${w.url()}`));
  context.on('page', (p) => {
    if (p !== page) forbidden.push(`new page or tab ${p.url()}`);
  });
  page.on('popup', (p) => forbidden.push(`popup ${p.url()}`));
  page.on('websocket', (ws) => forbidden.push(`WebSocket ${ws.url()}`));
  page.on('worker', (w) => forbidden.push(`worker ${w.url()}`));
  await context.exposeFunction('reportViolation', (directive: string, url: string) => {
    forbidden.push(`CSP violation of ${directive}: ${url}`);
    if (/^https?:|^wss?:/.test(url)) note(url);
  });
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { reportViolation(d: string, u: string): void }).reportViolation(e.effectiveDirective, e.blockedURI);
    });
  });
  const own = new URL(baseURL).origin;
  const attempted: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own) return route.continue();
    attempted.push(url);
    return route.abort('blockedbyclient');
  });
  /** Once the page has settled: nothing it has none of, nothing tried elsewhere, and only the app's own host contacted. */
  const check = async () => {
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
    expect(forbidden, 'the app used something it has none of').toEqual([]);
    expect(attempted, 'requests to another origin, aborted before they were sent').toEqual([]);
    expect([...hosts], `requests: ${seen.join(', ')}`).toEqual([new URL(own).host]);
  };
  return { check, seen };
}

const EXPLAINER = 'How the mentor was built';
const ABOUT = 'About this app';
const WELCOME = 'Practice thinking through a deal, with a mentor beside you.';
const HOME = 'What would you like to work on?';
const NO_EVIDENCE = 'Your own progress shows here once you have done a session.';
const MAPPER = 'Public Reasoning Mapper';

/** The about page as the address asks for it: the explainer, its about section first in the list and on the page. */
async function expectAboutPage(page: Page) {
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
  await expect(page.getByRole('region', { name: ABOUT })).toBeVisible();
  await expect(page.getByRole('navigation').getByRole('link').first()).toHaveText(ABOUT);
}

/** From the explainer's own map, a place opens the map screen; there a place opens its panel, which closes; Back is the explainer. */
async function mapAndPanelFromExplainer(page: Page) {
  await page.getByRole('region', { name: 'The habit map' }).getByRole('group', { name: /^Habit map:/ }).locator('[data-node]').first().click();
  await expect(page.getByRole('heading', { name: 'Your habit map' })).toBeVisible();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('group', { name: /^Habit map:/ }).locator('[data-node]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeVisible();
}

// The about page (M3 Task 11), at `#about` on a fresh browser: nothing stored, nothing accepted. The page, its map, the map screen
// opened from it and a panel there reach only the app's own origin; the Mapper's link is there and is never followed. Back is
// the agreement (M4 Task 7), the address loses its `#about`, and a reload opens the agreement again (no terms were accepted on the
// way). Agreed, Welcome.
test('the about page before first run contacts no other host', async ({ page, context, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const net = await watchHosts(page, context, baseURL!);
  await page.goto('/#about');
  await expectAboutPage(page);
  await expect(page.getByRole('region', { name: 'The habit map' }).getByText(NO_EVIDENCE)).toBeVisible();
  await expect(page.getByRole('link', { name: MAPPER })).toHaveAttribute('href', /^https:\/\/github\.com\//);
  // The 3D view on the explainer's map: offered under reduced motion (WebGL alone decides that), only not its default, so its chunk
  // and library are fetched here by pressing 3D. Drawn, then back to the flat map.
  const explainerMap = page.getByRole('region', { name: 'The habit map' });
  const before3D = net.seen.length;
  await explainerMap.getByRole('button', { name: '3D', exact: true }).click();
  await expect(explainerMap.getByRole('img', { name: /^A 3D drawing of your habit map/ })).toBeVisible();
  // The 3D view's own chunk was fetched now (this project serves a build: `/assets/Map3D-<hash>.js`; a dev server would serve its
  // source, `Map3D.tsx`). The check below holds it to the app's own origin.
  const fetched3D = net.seen.slice(before3D).map((u) => new URL(u).pathname);
  expect(fetched3D.filter((p) => /Map3D|three/i.test(p)), `requests after 3D: ${fetched3D.join(', ')}`).not.toEqual([]);
  await explainerMap.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(explainerMap.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  await mapAndPanelFromExplainer(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(agreement(page)).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await page.reload();
  await expect(agreement(page)).toBeVisible();
  await expect(page.getByRole('region', { name: ABOUT })).toHaveCount(0);
  await agree(page);
  await expect(page.getByRole('heading', { name: WELCOME })).toBeVisible();
  await net.check();
});

// After first run: Home's map and a panel, the explainer from Home (its map, the map screen from it and a panel), and the about page
// at `#about` (Back is Home, with the address cleared). Every request goes to the app's own origin; the Mapper's link is never followed.
test('the map, a panel, the explainer and the about page make no request to another host', async ({ page, context, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const net = await watchHosts(page, context, baseURL!);
  // Ollama needs no key, so the reload at `#about` leaves the provider usable and Back can be Home.
  await firstRunToHome(page, 'ollama');
  await page.getByRole('button', { name: 'See your habit map' }).click();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('group', { name: /^Habit map:/ }).locator('[data-node]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await page.getByRole('button', { name: EXPLAINER }).click();
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
  await mapAndPanelFromExplainer(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  // A fresh load at `#about` (from the app's own page, a change of hash alone would not load the page again).
  await page.goto('about:blank');
  await page.goto('/#about');
  await expectAboutPage(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await net.check();
});

// The key in the clear is never written to browser storage. Only when the learner chooses Remember on this device (M4 Task 4b) is
// anything of it stored: its sealed form, under the one item, and that opens in a new load with the passphrase. Erase removes it.
test('the key is never written to browser storage in the clear, and only its sealed form is stored, when the learner chooses', async ({ page }) => {
  const SEALED_ITEM = 'ttt-sealed-key';
  const PASSPHRASE = 'a passphrase of my own';
  const clearOfKey = (dump: string) => {
    expect(dump.includes(FAKE_KEY), 'the key was found in browser storage').toBe(false);
    expect(dump.includes('sk-test'), 'a key-like string was found in browser storage').toBe(false);
    expect(dump.includes(PASSPHRASE), 'the passphrase was found in browser storage').toBe(false);
  };
  const sealedItem = () => page.evaluate((item) => localStorage.getItem(item), SEALED_ITEM);
  await firstRunToHome(page);
  await startSession(page);
  await finishSession(page);
  // Not chosen: nothing of the key is stored, sealed or not.
  const before = await storageDump(page);
  expect(before.length).toBeGreaterThan(100);
  clearOfKey(before);
  expect(before.includes(SEALED_ITEM), 'a sealed key was stored without being chosen').toBe(false);

  // Chosen in Settings, under a passphrase.
  await page.getByRole('button', { name: 'Settings' }).click();
  const mentor = page.getByRole('region', { name: 'Mentor' });
  await mentor.getByRole('checkbox', { name: 'Remember on this device' }).check();
  await mentor.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await mentor.getByLabel('Passphrase again', { exact: true }).fill(PASSPHRASE);
  await mentor.getByRole('button', { name: 'Continue' }).click();
  await expect(mentor.getByLabel('Passphrase', { exact: true })).toHaveCount(0);
  await expect(mentor.getByRole('checkbox', { name: 'Remember on this device' })).toBeChecked();
  const after = await storageDump(page);
  clearOfKey(after);
  // The sealed form alone: the pinned method, a salt, an iv and the sealed bytes; nothing else was added to localStorage.
  const sealed = JSON.parse((await sealedItem())!) as Record<string, unknown>;
  expect(Object.keys(sealed).sort()).toEqual(['cipher', 'ct', 'iterations', 'iv', 'kdf', 'salt', 'v']);
  expect(sealed).toMatchObject({ v: 1, kdf: 'PBKDF2-SHA256', iterations: 600000, cipher: 'AES-GCM-256' });
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([SEALED_ITEM]);

  // A new load: no key in memory, the passphrase asked for in Settings; a wrong one does not open it, the right one does.
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  // Opening asks for the passphrase once: no second field.
  await expect(mentor.getByLabel('Passphrase again', { exact: true })).toHaveCount(0);
  await mentor.getByLabel('Passphrase', { exact: true }).fill('not my passphrase');
  await mentor.getByRole('button', { name: 'Continue' }).click();
  await expect(mentor.getByText('That passphrase does not open the stored key.', { exact: false })).toBeVisible();
  await expect(mentor.getByRole('button', { name: 'Forget the stored key' })).toBeVisible();
  await mentor.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await mentor.getByRole('button', { name: 'Continue' }).click();
  await expect(mentor.getByRole('checkbox', { name: 'Remember on this device' })).toBeChecked();
  clearOfKey(await storageDump(page));

  // Erase everything removes it.
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('button', { name: 'Erase everything' }).click();
  // The agreement went with everything else (M4 Task 7), so the app asks for it again.
  await expect(agreement(page)).toBeVisible();
  expect(await sealedItem()).toBeNull();
  const erased = await storageDump(page);
  clearOfKey(erased);
  expect(erased.includes(SEALED_ITEM)).toBe(false);
});
