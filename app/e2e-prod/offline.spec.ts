// PRD §6.11, "No network": the sample and all past sessions still open. On the production build (dist/, served by vite
// preview) a card's body is a chunk fetched from the app's own origin when a session first uses it. Since Task 16's fix round 2
// (the lead, 2026-11-25) a session's cards are also kept on the device beside it, stamped with the mark of their content, and
// read from there on resume (ui/session/cardCopies.ts). These specs leave a session unfinished, reload, go offline, and open it:
// - with the HTTP cache off (Playwright turns it off while any route is set), so only the kept copy can serve the cards;
// - with the HTTP cache on (the fake network taken down first). vite preview sends `Cache-Control: no-cache`, so a cached chunk
//   still needs the network to be revalidated; here too it is the copy that serves.
// A session with no copy (one from before the copies) falls back as before: offline, the cards' alert, unchanged.
// Since M3 Task 8 (Q2) a finished session keeps its copy too, so its finished view, opened from Past sessions, reads it offline.
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bundledCards, cardChunks, FAKE_MODEL, fakeNetwork, firstRunToHome, installed, requireDrivable } from './helpers';

const CARDS_FAILED = "This scenario's teaching cards could not be loaded. Check your connection, then try again.";
const CARDS_CHANGED = "The cards this session used have since changed, so the expert's reasoning is not shown here.";
const READ_BACK = 'Your session, read back';
const PICK_UP = /Pick up where you left off/;

test.skip(({ browserName }) => browserName !== 'chromium' || !installed('chromium'), 'Chromium only: context.setOffline');
test.beforeEach(async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

type RawScenario = { id: string; sample?: unknown; points: unknown[] };

/** The bundled reviewed scenario that is not the sample: the one a session is left unfinished on. */
function reviewedScenario(): RawScenario {
  const dir = join(process.cwd(), '..', 'scenarios');
  const all = ['friday-signature', 'uptime-promise'].map((f) => JSON.parse(readFileSync(join(dir, `${f}.json`), 'utf8')) as RawScenario);
  const s = all.find((x) => !x.sample);
  if (!s) throw new Error('no bundled scenario other than the sample');
  return s;
}

/** A session as startSession begins it (engine/session.ts), at Frame or done, put straight into the app's store, with no cards kept. */
async function storeSession(page: Page, scenario: RawScenario, id: string, stage: 'frame' | 'done') {
  await page.evaluate(
    async ({ scenarioId, points, id, stage }) => {
      const now = Date.now();
      const record = {
        id, scenarioId, level: 'guided', stage, asked: [], current: 0, touched: [], draft: null, notes: [], revised: false,
        variantReply: null, variantNote: null, startedAt: now, updatedAt: now,
        points: Array.from({ length: points }, () => ({ followUps: 0, help: [], outcome: null, done: stage === 'done', pending: false, turns: [] })),
      };
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('ttt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('sessions', 'readwrite');
          tx.objectStore('sessions').put(record);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      });
    },
    { scenarioId: scenario.id, points: scenario.points.length, id, stage },
  );
}

/** The cards kept beside a session, as stored: their ids and the size of the record as JSON, in UTF-8 bytes; null when none are kept. */
const keptOf = (page: Page, sessionId: string) =>
  page.evaluate(
    (sessionId) =>
      new Promise<{ ids: string[]; bytes: number } | null>((resolve, reject) => {
        const open = indexedDB.open('ttt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const db = open.result;
          if (!Array.from(db.objectStoreNames).includes('cardCopies')) return (db.close(), resolve(null));
          const r = db.transaction('cardCopies').objectStore('cardCopies').get(sessionId);
          r.onsuccess = () => {
            db.close();
            const rec = r.result as { cards: { id: string }[] } | undefined;
            resolve(rec ? { ids: rec.cards.map((c) => c.id), bytes: new TextEncoder().encode(JSON.stringify(rec)).length } : null);
          };
          r.onerror = () => reject(r.error);
        };
      }),
    sessionId,
  );

/** Offline in fact: even this page's own origin cannot be reached. */
const offlineInFact = (page: Page) => page.evaluate(() => fetch('/', { cache: 'no-store' }).then(() => 'reached', () => 'failed'));

/** Online: the session opened once (its cards fetched and kept beside it), left with Done for now, then the page reloaded. */
async function leaveUnfinished(page: Page, id: string) {
  await storeSession(page, reviewedScenario(), id, 'frame');
  await page.reload();
  await page.getByRole('button', { name: PICK_UP }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
  await expect.poll(async () => (await keptOf(page, id))?.ids.length ?? 0).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('button', { name: PICK_UP })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: PICK_UP })).toBeVisible();
}

test('offline after a reload, with the HTTP cache off, an unfinished session opens from its kept cards', async ({ page, context, baseURL }) => {
  const chunks = cardChunks();
  const net = await fakeNetwork(page, baseURL!, chunks);
  await firstRunToHome(page);
  await leaveUnfinished(page, 'left-cold');
  const kept = await keptOf(page, 'left-cold');
  console.log(`kept beside the session: ${kept?.ids.length} cards, ${kept?.bytes} bytes`);
  const asked = net.chunkRequests.length;
  await context.setOffline(true);
  expect(await offlineInFact(page)).toBe('failed');
  await page.getByRole('button', { name: PICK_UP }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
  await expect(page.getByText(CARDS_FAILED)).toHaveCount(0);
  // Its cards came from the copy: no chunk was asked for.
  expect(net.chunkRequests.length).toBe(asked);
  await context.setOffline(false);
});

test('offline after a reload, with the HTTP cache on, an unfinished session opens from its kept cards', async ({ page, context, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  // Playwright turns the HTTP cache off while any route is set, so the fake network comes down before the pages whose
  // fetches a cache could keep. From here the test reaches only the app's own origin: a session opened at Frame calls no provider.
  await page.context().unrouteAll({ behavior: 'wait' });
  await leaveUnfinished(page, 'left-warm');
  await context.setOffline(true);
  expect(await offlineInFact(page)).toBe('failed');
  await page.getByRole('button', { name: PICK_UP }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
  await expect(page.getByText(CARDS_FAILED)).toHaveCount(0);
  await context.setOffline(false);
});

test('offline, a session with no kept cards (one from before the copies) falls back to the alert, unchanged, and opens again online', async ({ page, context, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await storeSession(page, reviewedScenario(), 'from-before', 'frame');
  await page.reload();
  await expect(page.getByRole('button', { name: PICK_UP })).toBeVisible();
  expect(await keptOf(page, 'from-before')).toBeNull();
  await context.setOffline(true);
  expect(await offlineInFact(page)).toBe('failed');
  await page.getByRole('button', { name: PICK_UP }).click();
  await expect(page.getByText(CARDS_FAILED)).toBeVisible();
  await expect(page.getByRole('heading', { name: /Frame/ })).toHaveCount(0);
  // Online again, Try again opens it, and its cards are kept from then on.
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
  await expect.poll(async () => (await keptOf(page, 'from-before'))?.ids.length ?? 0).toBeGreaterThan(0);
});

// The map's 3D view (M3 Task 17): its library is a chunk of the app's own, fetched once when the view first opens. With the page
// still loaded and the network gone, the map opens again in 3D, draws, and goes to a place and back to the whole map: nothing it
// does needs a host. (No service worker here: a page cannot be reloaded offline, as the test below says.)
test('with the 3D view open once online, it opens offline', async ({ page, context, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  const canvas = page.getByRole('img', { name: 'A 3D drawing of your habit map. The flat map and the list show the same places and work with a keyboard.' });
  await page.getByRole('button', { name: 'See your habit map' }).click();
  await expect(canvas).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await context.setOffline(true);
  expect(await offlineInFact(page)).toBe('failed');
  const failed: string[] = [];
  page.on('requestfailed', (r) => failed.push(r.url()));
  await page.getByRole('button', { name: 'See your habit map' }).click();
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(canvas).toBeVisible();
  await expect(page.getByText('Your habit map could not be opened.')).toHaveCount(0);
  // It draws: the canvas holds a live WebGL2 context, and a click in it and M80 work.
  expect(await canvas.evaluate((c) => { const gl = (c as HTMLCanvasElement).getContext('webgl2'); return !!gl && !gl.isContextLost(); })).toBe(true);
  await canvas.click({ position: { x: 20, y: 20 } });
  await page.getByRole('button', { name: 'See the whole map' }).click();
  // The flat map too, one press away.
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  expect(failed).toEqual([]);
  await context.setOffline(false);
});

/** The bundled reviewed scenario as a model would have written it and the app keeps it: a new id, no review, no press, no sample. */
function writtenScenario(id: string): RawScenario & { title: string } {
  const s = structuredClone(reviewedScenario()) as RawScenario & { title: string } & Record<string, unknown>;
  for (const k of ['sample', 'reviewer', 'reviewed_on']) delete s[k];
  for (const p of s.points as Record<string, unknown>[]) delete p.press;
  return { ...s, id, source: 'generated', reviewed: false, generator_model: FAKE_MODEL };
}

/** A written scenario kept in the app's store, and a session on it at Reflect, every point closed on being shown. */
async function storeAtReflect(page: Page, scenario: RawScenario, id: string) {
  await page.evaluate(
    async ({ scenario, id }) => {
      const now = Date.now();
      const session = {
        id, scenarioId: scenario.id, level: 'guided', stage: 'reflect', asked: [], current: scenario.points.length - 1, touched: [],
        draft: 'Hi. Not on Friday, and here is why.', notes: [], revised: false, variantReply: null, variantNote: null, startedAt: now, updatedAt: now,
        points: scenario.points.map(() => ({ followUps: 0, help: ['show'], outcome: 'shown', done: true, pending: false, turns: [] })),
      };
      await new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('ttt');
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction(['scenarios', 'sessions'], 'readwrite');
          tx.objectStore('scenarios').put(scenario);
          tx.objectStore('sessions').put(session);
          tx.oncomplete = () => (open.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      });
    },
    { scenario, id },
  );
}

// Q2 (the lead, 2026-11-27): a finished session keeps its cards beside it, so its finished view opens with no network. The session
// is finished in the app (Done for now at Reflect), the page reloaded, the network cut, and the session opened from Past sessions.
test('a finished written session opens offline', async ({ page, context, baseURL }) => {
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  const scenario = writtenScenario('written-offline');
  await storeAtReflect(page, scenario, 'finished-offline');
  await page.reload();
  await page.getByRole('button', { name: PICK_UP }).click();
  await expect(page.getByRole('table', { name: READ_BACK })).toBeVisible();
  await expect.poll(async () => (await keptOf(page, 'finished-offline'))?.ids.length ?? 0).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await page.reload();
  const row = page.getByRole('list', { name: 'Past sessions' }).getByRole('button', { name: new RegExp(scenario.title) });
  await expect(row).toBeVisible();
  const asked = net.chunkRequests.length;
  await context.setOffline(true);
  expect(await offlineInFact(page)).toBe('failed');
  await row.click();
  await expect(page.getByRole('heading', { level: 2, name: `Scenario: ${scenario.title}` })).toBeVisible();
  // The read-back, drawn from the cards: a row for each point, named by its habit's card.
  const table = page.getByRole('table', { name: READ_BACK });
  await expect(table).toBeVisible();
  const names = bundledCards().filter((c) => scenario.points.some((p) => (p as { habit: string }).habit === c.id)).map((c) => c.name);
  expect(names.length).toBeGreaterThan(0);
  for (const n of names) await expect(table.getByRole('rowheader', { name: n })).toBeVisible();
  await expect(page.getByText(CARDS_CHANGED)).toHaveCount(0);
  await expect(page.getByText(CARDS_FAILED)).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  // Its cards came from the copy: no chunk was asked for, and no model was asked anything.
  expect(net.chunkRequests.length).toBe(asked);
  expect(net.unexpected).toEqual([]);
  await context.setOffline(false);
});

test('a finished session on record does not stop Home from rendering after a reload', async ({ page, baseURL }) => {
  // Narrow on purpose: a page cannot be reloaded offline here (no service worker). This shows only that Home reads such a
  // record and renders. Opening one offline is the spec above.
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await storeSession(page, reviewedScenario(), 'finished', 'done');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Give me a scenario' })).toBeEnabled();
});
