// The live view beside a session (M3 Task 18, fix round 1), on the end-to-end build: wherever it opens, the stage stays readable and
// its answer box stays wide enough to type in. From xl (1280 px here) it is a side sheet and the stage keeps a column beside it; below
// xl it covers the viewport, with its close (M91), so it never squeezes the stage. In Chromium and in WebKit (the webkit project runs
// this file); a Tab is pressed as each browser's keyboard user presses it (`tabKeyFor`).
import { expect, test, type Page } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import { answerUnaided, firstRunToHome, nextPoint, pointOneToReveal, startSession, tabKeyFor } from './helpers';

test.beforeEach(async ({ page, browserName }) => {
  // In WebKit a locked screen takes no click: the spec is skipped, saying so, never passed.
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

const LIVE = 'Watch it on the map';
const answerBox = (page: Page) => page.getByLabel('Your answer', { exact: true });
const widthOf = async (page: Page) => (await answerBox(page).boundingBox())!.width;
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function openAt(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await firstRunToHome(page);
  await startSession(page);
  // Opened by keyboard from its control, so "focus stays where it was" has a place to stay: a click in WebKit (as in Safari)
  // never focuses a button, so after a click focus was on nothing before the view even opened.
  const control = page.getByRole('button', { name: LIVE });
  await control.focus();
  await expect(control).toBeFocused();
  await page.keyboard.press('Enter');
  const live = page.getByRole('complementary', { name: LIVE });
  await expect(live).toBeVisible();
  return live;
}

for (const width of [768, 1024]) {
  test(`at ${width} px the live view covers the stage, with its close, and the answer box keeps at least 320 px`, async ({ page }) => {
    const live = await openAt(page, width);
    const box = (await live.boundingBox())!;
    expect([box.x, box.y, Math.round(box.width), Math.round(box.height)]).toEqual([0, 0, width, 900]);
    await expect(live.getByRole('button', { name: 'Close the map' })).toBeFocused();
    expect(await widthOf(page)).toBeGreaterThanOrEqual(320);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await live.getByRole('button', { name: 'Close the map' }).click();
    await expect(page.getByRole('button', { name: LIVE })).toBeFocused();
    expect(await widthOf(page)).toBeGreaterThanOrEqual(320);
  });
}

/** Where focus is: inside the live view, on nothing (the browser's own controls, between the page's last and first stop), or elsewhere. */
const whereFocus = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    if (!a || a === document.body || a === document.documentElement) return 'none';
    return a.closest('[data-live-view]') ? 'inside' : `outside: ${a.tagName.toLowerCase()} "${(a.textContent ?? '').trim().slice(0, 30)}"`;
  });

test('at 1024 px Tab and Shift+Tab stay inside the overlay, never on the session behind it', async ({ page, browserName }) => {
  const live = await openAt(page, 1024);
  await expect(live.getByRole('button', { name: 'Close the map' })).toBeFocused();
  for (const key of ['Tab', 'Shift+Tab'] as const) {
    const seen: string[] = [];
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press(tabKeyFor(browserName, key));
      seen.push(await whereFocus(page));
    }
    expect(seen.filter((w) => w.startsWith('outside')), key).toEqual([]);
    expect(seen.filter((w) => w === 'inside').length, key).toBeGreaterThan(10);
  }
});

test('the view follows the width across 1280 px: an overlay below it, with focus on its close, a side sheet above', async ({ page, browserName }) => {
  const live = await openAt(page, 1280);
  await expect(page.getByRole('button', { name: LIVE })).toBeFocused();
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(live).toHaveAttribute('data-live-mode', 'overlay');
  await expect(live.getByRole('button', { name: 'Close the map' })).toBeFocused();
  await page.keyboard.press(tabKeyFor(browserName, 'Shift+Tab'));
  expect(await whereFocus(page)).not.toMatch(/^outside/);
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(live).toHaveAttribute('data-live-mode', 'side');
  expect(await page.locator('[inert]').count()).toBe(0);
  await answerBox(page).fill('Typed beside the map again.');
  await expect(answerBox(page)).toHaveValue('Typed beside the map again.');
});

test('at 1280 px the live view stands beside the stage, which keeps an answer box of at least 320 px clear of it', async ({ page }) => {
  const live = await openAt(page, 1280);
  const sheet = (await live.boundingBox())!;
  expect(Math.round(sheet.width)).toBe(480);
  expect(Math.round(sheet.x + sheet.width)).toBe(1280);
  // Focus stays where it was: the stage is not covered.
  await expect(page.getByRole('button', { name: LIVE })).toBeFocused();
  const answer = (await answerBox(page).boundingBox())!;
  expect(answer.width).toBeGreaterThanOrEqual(320);
  expect(answer.x + answer.width).toBeLessThanOrEqual(sheet.x);
  await answerBox(page).fill('Typed beside the map.');
  await expect(answerBox(page)).toHaveValue('Typed beside the map.');
  expect(await sideways(page)).toBeLessThanOrEqual(0);
});

test('at 375 px with text at 200% the live view covers the stage, the answer box fills its column, and nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await firstRunToHome(page);
  await startSession(page);
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await page.getByRole('button', { name: LIVE }).click();
  const live = page.getByRole('complementary', { name: LIVE });
  await expect(live).toBeVisible();
  const box = (await live.boundingBox())!;
  expect([box.x, box.y, Math.round(box.width), Math.round(box.height)]).toEqual([0, 0, 375, 812]);
  await expect(live.getByRole('button', { name: 'Close the map' })).toBeFocused();
  expect(await sideways(page)).toBeLessThanOrEqual(0);
  // The box fills the stage's column: the screen less the page's own padding, never less.
  const column = await answerBox(page).evaluate((el) => el.parentElement!.getBoundingClientRect().width);
  expect(Math.round(await widthOf(page))).toBe(Math.round(column));
  expect(await widthOf(page)).toBeGreaterThanOrEqual(375 - 2 * 32);
});

// I1, the lead's ruling: the live view keeps the session's naming guard. The map shows every habit as a place, as it always does; what
// must not show before the answer is read is which of them the mentor is working now: no M92, no number, no mark on it.
test('mid-point, the live view names, numbers and marks the current habit only once the answer is read', async ({ page }) => {
  const CURRENT = 'Why now';
  const BEFORE = 'Who else is affected';
  await page.setViewportSize({ width: 1280, height: 900 });
  await firstRunToHome(page);
  await startSession(page);
  // Point 1 to its reveal, then point 2, before any answer on it.
  await pointOneToReveal(page);
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Point 2 of 3/ })).toBeVisible();
  await page.getByRole('button', { name: LIVE }).click();
  const live = page.getByRole('complementary', { name: LIVE });
  await live.getByRole('button', { name: 'List', exact: true }).click();
  const list = live.getByTestId('map-list');
  await expect(list).toBeVisible();
  /** What the page says, as text and as the accessibility tree's names: everything a sighted or a screen-reader user meets. */
  const said = () =>
    page.evaluate(() => {
      const names = Array.from(document.querySelectorAll('[aria-label]')).map((e) => e.getAttribute('aria-label') ?? '');
      return [document.body.innerText, ...names].join('\n');
    });
  // Before: point 1's habit is numbered (its point is done); point 2's is a place like any other, unnumbered, unnamed as current.
  await expect(list.getByRole('button', { name: new RegExp(`^1\\. ${BEFORE}`) })).toBeVisible();
  await expect(list.getByRole('button', { name: new RegExp(`^${CURRENT}`) })).toBeVisible();
  await expect(list.getByRole('button', { name: new RegExp(`^\\d+\\. ${CURRENT}`) })).toHaveCount(0);
  expect(await said()).not.toContain(`Now: ${CURRENT}`);
  expect(await said()).not.toMatch(new RegExp(`\\d+\\. ${CURRENT}`));
  // The answer, read and credited: now the habit is named, and the view numbers it.
  await answerUnaided(page);
  await expect(list.getByRole('button', { name: new RegExp(`^2\\. ${CURRENT}`) })).toBeVisible();
  expect(await said()).toMatch(new RegExp(`2\\. ${CURRENT}`));
});
