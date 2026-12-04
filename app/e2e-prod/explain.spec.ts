// How the mentor was built on a production build (M3 Task 10), opened from Welcome before any first run: its four sections, the
// map with no evidence (X32, no state on any habit), the Mapper's link the only one to another host, and nothing requested from any
// host but the app's own. At 1280 px and at 375 px the page never scrolls sideways. No card or statement id is named.
import { expect, test } from '@playwright/test';
import { agree, cardChunks, fakeNetwork, installed, requireDrivable } from './helpers';

const HEADING = 'How the mentor was built';
const SECTIONS = ["From an expert's work to a mentor", 'The habit map', 'What the mentor did', 'The six questions and "whether"'];
const NO_EVIDENCE = 'Your own progress shows here once you have done a session.';
const NOT_MET_YET = 'Not met yet';
const MAPPER = 'Public Reasoning Mapper';

test.skip(({ browserName }) => browserName !== 'chromium' || !installed('chromium'), 'Chromium only');
test.beforeEach(async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

test('the explainer from Welcome: four sections, no evidence, the Mapper its only link away, and no other host contacted', async ({ page, baseURL }) => {
  // Under reduced motion: the flat map (not the 3D default) and the story's steps all at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 900 });
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  const own = new URL(baseURL!).origin;
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.goto('/');
  // Welcome, after the agreement (M4 Task 7).
  await agree(page);
  await page.getByRole('link', { name: 'See how the mentor was built' }).click();
  await expect(page.getByRole('heading', { name: HEADING })).toBeFocused();
  for (const name of SECTIONS) await expect(page.getByRole('region', { name })).toBeVisible();
  const map = page.getByRole('region', { name: SECTIONS[1] });
  await expect(map.getByText(NO_EVIDENCE)).toBeVisible();
  const group = map.getByRole('group', { name: /^Habit map:/ });
  await expect(group).toBeVisible();
  const names = await group.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter((n) => n.includes(NOT_MET_YET))).toEqual([]);

  // One link leaves the app's origin, the Mapper's, in a new tab with no opener and no referrer.
  const away = await page.locator('a[href]').evaluateAll((as, here) => as.filter((a) => new URL(a.getAttribute('href')!, here).origin !== here).map((a) => ({ text: a.textContent, href: (a as HTMLAnchorElement).href, target: a.getAttribute('target'), rel: a.getAttribute('rel') })), own);
  expect(away).toHaveLength(1);
  expect(away[0].text).toBe(MAPPER);
  expect(new URL(away[0].href).host).toBe('github.com');
  expect(away[0].target).toBe('_blank');
  expect(away[0].rel?.split(/\s+/).sort()).toEqual(['noopener', 'noreferrer']);
  // Nothing was requested from any other host (the Mapper's included), and nothing unexpected reached the faked network.
  expect(requests.filter((u) => new URL(u).origin !== own)).toEqual([]);
  expect(net.unexpected).toEqual([]);
  expect(net.chats).toEqual([]);

  // At 1280 px no sideways scroll; the whole page kept as a picture of the run.
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await sideways()).toBeLessThanOrEqual(0);
  await page.screenshot({ path: test.info().outputPath('explainer-1280.png'), fullPage: true });
  // At 375 px neither.
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(page.getByRole('heading', { name: HEADING })).toBeVisible();
  expect(await sideways()).toBeLessThanOrEqual(0);
});
