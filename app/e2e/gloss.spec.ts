// A glossed term's meaning on a phone-width screen: it stays on the page, and the page gains no sideways scroll.
import { expect, test } from '@playwright/test';
import { firstRunToHome } from './helpers';

test.use({ viewport: { width: 375, height: 812 } });

test('at 375 px, the meaning of a term near the right edge is wholly on the page, and the page does not scroll sideways', async ({ page }) => {
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
  const term = page.locator('[data-gloss]').first();
  await expect(term).toBeVisible();
  const width = await page.evaluate(() => document.documentElement.clientWidth);
  expect(width).toBe(375);
  const at = (await term.boundingBox())!;
  // The case this checks: a term in the right half of the line, too near the edge for its meaning to fit beside it.
  expect(at.x, 'the first glossed term sits in the right half of the line').toBeGreaterThan(width / 2);

  await term.click();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  const box = (await tip.boundingBox())!;
  expect(box.width, 'the meaning is wider than the room to the right of its term').toBeGreaterThan(width - at.x);
  // Wholly on the page, inside the column's gutters.
  expect(box.x).toBeGreaterThanOrEqual(16);
  expect(box.x + box.width).toBeLessThanOrEqual(width - 16);
  // No sideways scroll while it is open.
  const scroll = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, view: document.documentElement.clientWidth }));
  expect(scroll.page).toBeLessThanOrEqual(scroll.view);

  // Escape closes it, and the page is as it was.
  await page.keyboard.press('Escape');
  await expect(tip).toBeHidden();

  // Opened again, a tap inside the meaning leaves it open, and a tap elsewhere on the page closes it.
  await term.click();
  await expect(tip).toBeVisible();
  await tip.click();
  await expect(tip).toBeVisible();
  await page.getByRole('heading', { name: /Frame/ }).click();
  await expect(tip).toBeHidden();
});
