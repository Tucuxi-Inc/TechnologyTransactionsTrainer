// Lazy card loading on a production build (dist/, served by vite preview): the real catalog, the real card
// chunks and the real Ollama provider code, with the network faked in the browser by Playwright routing.
// No model is called. See helpers.ts.
import { expect, test, type Page, type Route } from '@playwright/test';
import { cardChunks, chunkPaths, completeSample, FAKE_MODEL, fakeNetwork, firstRunToHome, installed, planCardsIn, requireDrivable, scenarios, setUpOllama } from './helpers';
import type { Net } from './helpers';

const CARDS_FAILED = "This scenario's teaching cards could not be loaded. Check your connection, then try again.";
const CARDS_UNUSABLE = "Part of this scenario's material could not be used.";
const WRITING = 'Writing a scenario for you…';
const WRITING_SITUATION = 'Writing the situation…';

// Each spec holds whichever way the door goes, decided by the content on disk: a reviewed scenario offered at the
// guided level (one that names no sample-only card) opens at Frame; with none offered, the door writes a scenario,
// and the waiting screen loads the plan's cards before its first call, which the fake Ollama holds unanswered.
// The seed branch does not run on today's set (every bundled seed names a sample-only card); it runs again once a
// bundled scenario sits on cards that are not sample-only. Keep it.

/** The waiting screen on its first line: the plan's cards loaded and the situation's call sent, held by the fake. */
async function writingFirstLine(page: Page, net: Net): Promise<string[]> {
  await expect(page.getByRole('heading', { name: WRITING })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: WRITING_SITUATION })).toBeVisible();
  expect(net.writes).toHaveLength(1);
  const planned = planCardsIn(net.writes[0]);
  expect(planned.length).toBeGreaterThan(0);
  return planned;
}

// Only browsers Playwright already has are used; none is installed by these tests.
test.skip(({ browserName }) => browserName === 'webkit' && !installed('webkit'), 'WebKit is not installed for Playwright on this machine, so this spec did not run in WebKit');
test.skip(({ browserName }) => browserName === 'firefox' && !installed('firefox'), 'Firefox is not installed for Playwright on this machine, so this spec did not run in Firefox');

// A browser that is installed but cannot be clicked in right now (WebKit while the macOS screen is locked) is
// skipped by name; Chromium, which the gate rests on, fails instead of skipping.
test.beforeEach(async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

const sorted = (xs: string[]) => [...xs].sort();

test("a card's body is fetched only when a session opens", async ({ page, baseURL }) => {
  const chunks = cardChunks();
  const { seed, seedFetched, sampleOnly } = scenarios();
  const net = await fakeNetwork(page, baseURL!, chunks);
  await firstRunToHome(page);
  // The real model check went to the fake, for the one local model, as a structured call.
  expect(net.chats).toEqual([expect.objectContaining({ model: FAKE_MODEL, stream: false })]);
  // First run, the sample and setup fetched no card body.
  expect(net.chunkRequests).toEqual([]);

  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  if (seed) {
    expect(seedFetched.length).toBeGreaterThan(0);
    await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
    await expect(page.getByText(`Scenario: ${seed.title}`)).toBeVisible();
    // Exactly that scenario's cards that were not held from the start, each once.
    expect(sorted(net.chunkRequests)).toEqual(sorted(chunkPaths(chunks, seedFetched)));
  } else {
    const planned = await writingFirstLine(page, net);
    // Exactly the plan's cards, each once: none is a sample-only card, so none was held from the start.
    expect(planned.filter((id) => sampleOnly.has(id))).toEqual([]);
    expect(sorted(net.chunkRequests)).toEqual(sorted(chunkPaths(chunks, planned)));
  }
  expect(net.unexpected).toEqual([]);
});

test('a failed fetch is recovered by Try again', async ({ page, baseURL }) => {
  const chunks = cardChunks();
  const { seed, seedFetched } = scenarios();
  const net = await fakeNetwork(page, baseURL!, chunks);
  await firstRunToHome(page);

  const blocked = new Set(chunkPaths(chunks, [...chunks.keys()]));
  const aborted: string[] = [];
  const abortChunks = (route: Route) => {
    aborted.push(new URL(route.request().url()).pathname);
    return route.abort('internetdisconnected');
  };
  const isChunk = (url: URL) => blocked.has(url.pathname);
  await page.route(isChunk, abortChunks);

  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  // The first open fails: the could-not-be-loaded screen, with Try again.
  await expect(page.getByText(CARDS_FAILED)).toBeVisible();
  expect(aborted.length).toBeGreaterThan(0);
  await expect(page.getByRole('heading', { name: /Frame/ })).toHaveCount(0);
  await expect(page.getByText(CARDS_UNUSABLE)).toHaveCount(0);
  // Nothing was sent to write a scenario while its cards could not be had.
  expect(net.writes).toEqual([]);
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeFocused();

  await page.unroute(isChunk, abortChunks);
  await retry.click();
  let needed: string[];
  if (seed) {
    await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
    await expect(page.getByText(`Scenario: ${seed.title}`)).toBeVisible();
    needed = seedFetched;
  } else {
    needed = await writingFirstLine(page, net);
    // The first try asked for the same cards: the plan did not change between the tries.
    expect(sorted([...new Set(aborted)])).toEqual(sorted(chunkPaths(chunks, needed)));
  }
  await expect(page.getByText(CARDS_FAILED)).toHaveCount(0);
  // Every card the scenario needed was asked for again and answered.
  for (const file of chunkPaths(chunks, needed)) expect(net.chunkRequests.filter((f) => f === file).length, file).toBeGreaterThanOrEqual(2);
  expect(net.unexpected).toEqual([]);
});

test('a card that arrives and fails its checks reaches the second screen', async ({ page, baseURL }) => {
  const chunks = cardChunks();
  const { seed, seedFetched } = scenarios();
  const net = await fakeNetwork(page, baseURL!, chunks);
  await firstRunToHome(page);

  // One of the scenario's chunks, as the build emits it, with its card's required name removed. With a seed it is
  // the seed's first fetched card; with none, the plan is drawn when the door is pressed, so it is the first chunk
  // the page asks for (the plan's cards are all fetched when the waiting screen opens), and the others go through.
  const breakChunk = (text: string) => text.replace(/,\s*"?name"?\s*:\s*([`"'])(?:(?!\1).)*\1/, '');
  for (const c of chunks.values()) {
    expect(breakChunk(c.text)).not.toBe(c.text);
    expect(breakChunk(c.text)).toMatch(/export\s*\{/);
  }
  if (seed) expect(seedFetched.length).toBeGreaterThan(0);
  const target = seed ? chunks.get(seedFetched[0])!.file : null;
  const byFile = new Map([...chunks.values()].map((c) => [c.file, c.text]));
  const brokenFiles: string[] = [];
  await page.route(
    (url) => (target ? url.pathname === target : byFile.has(url.pathname)),
    (route) => {
      const file = new URL(route.request().url()).pathname;
      if (brokenFiles.length > 0 && !brokenFiles.includes(file)) return route.fallback();
      if (!brokenFiles.includes(file)) brokenFiles.push(file);
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: breakChunk(byFile.get(file)!) });
    },
  );

  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: CARDS_UNUSABLE })).toBeVisible();
  // One card was broken, and served broken once.
  expect(brokenFiles).toHaveLength(1);
  expect(net.chunkRequests.filter((f) => f === brokenFiles[0])).toHaveLength(1);
  // Nothing was sent to write a scenario on a card that failed its checks.
  expect(net.writes).toEqual([]);
  await expect(page.getByText(WRITING_SITUATION)).toHaveCount(0);
  await expect(page.getByRole('alert')).toContainText("This is a fault in the app's content, not in your connection");
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.getByText(CARDS_FAILED)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Back to Home' })).toBeFocused();
  await expect(page.getByRole('heading', { name: /Frame/ })).toHaveCount(0);
  expect(net.unexpected).toEqual([]);
});

test('the sample opens with card chunks blocked', async ({ page, baseURL }) => {
  const chunks = cardChunks();
  const net = await fakeNetwork(page, baseURL!, chunks);
  const blocked = new Set(chunkPaths(chunks, [...chunks.keys()]));
  const aborted: string[] = [];
  await page.route(
    (url) => blocked.has(url.pathname),
    (route) => {
      aborted.push(route.request().url());
      return route.abort('internetdisconnected');
    },
  );
  await completeSample(page);
  // The sample completed on the cards held from the start: on to setup, with no card chunk even asked for.
  await setUpOllama(page);
  expect(aborted).toEqual([]);
  expect(net.chunkRequests).toEqual([]);
  expect(net.unexpected).toEqual([]);
});
