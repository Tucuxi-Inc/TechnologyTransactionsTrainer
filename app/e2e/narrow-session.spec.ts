// The session screen on a narrow screen with large text, on the end-to-end build. A defect older than M3 Task 18: the margin's
// late-question box (src/ui/session/SessionPanel.tsx) asked for its default width, about 20 characters, and below sm the margin and
// the stage share one column, so that box set the column's width: at 375 px with text at 200% the whole stage ran 123 px past the
// screen's edge. In Chromium and in WebKit (the webkit project runs this file).
import { expect, test, type Page } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import { firstRunToHome, startSession } from './helpers';

test.beforeEach(async ({ page, browserName }) => {
  // In WebKit a locked screen takes no click: the spec is skipped, saying so, never passed.
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
/** The deepest elements that reach past the viewport's right edge, named for a failure's message. */
const pastTheEdge = (page: Page) =>
  page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const over = Array.from(document.querySelectorAll('body *')).filter((e) => e.getBoundingClientRect().right > w + 0.5);
    return over
      .filter((e) => !over.some((o) => o !== e && e.contains(o)))
      .slice(0, 6)
      .map((e) => `${e.tagName.toLowerCase()} "${(e.textContent ?? '').trim().slice(0, 40)}" right ${Math.round(e.getBoundingClientRect().right)}`);
  });

test('the session at 375 px with text at 200% has no horizontal page scroll', async ({ page }) => {
  await firstRunToHome(page);
  await startSession(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  // The margin's late question is there to be measured: the box whose width this is about.
  await expect(page.getByLabel(/^Ask .+ one more question$/)).toBeVisible();
  expect(await sideways(page), (await pastTheEdge(page)).join('; ')).toBeLessThanOrEqual(0);
});
