// The map's 3D view on the end-to-end build (M3 Tasks 17 and 18), the lead's force graph drawn by Chromium's software WebGL
// renderer. A place is found on the canvas by the e2e build's list of its places' screen positions (`data-e2e-nodes`, written by
// Map3D.tsx once the layout has settled, only in this build: the bundle check fails a normal build that holds it). Each listed
// position is a place's centre with no nearer place over it.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { firstRunToHome } from './helpers';

const MAP3D_LABEL = /^A 3D drawing of your habit map\./;
type At = { id: string; x: number; y: number };
const places = async (canvas: Locator): Promise<At[]> => JSON.parse((await canvas.getAttribute('data-e2e-nodes')) ?? '[]') as At[];

async function open3D(page: Page) {
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'See your habit map' }).click();
  const canvas = page.getByRole('img', { name: MAP3D_LABEL });
  if ((await page.getByRole('button', { name: '3D', exact: true }).getAttribute('aria-pressed')) !== 'true') await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(canvas).toBeVisible();
  await expect.poll(async () => (await places(canvas)).length, { timeout: 20_000 }).toBeGreaterThan(0);
  return canvas;
}
/** The canvas's centre, in its own CSS px. */
const centre = (canvas: Locator) => canvas.evaluate((c) => ({ x: c.clientWidth / 2, y: c.clientHeight / 2 }));
const near = (a: { x: number; y: number }, b: { x: number; y: number }, by: number) => Math.hypot(a.x - b.x, a.y - b.y) <= by;
/** A listed place nearest the canvas's centre: the least likely to be covered by a control or the canvas's edge. */
async function aPlace(canvas: Locator): Promise<At> {
  const mid = await centre(canvas);
  return [...(await places(canvas))].sort((a, b) => Math.hypot(a.x - mid.x, a.y - mid.y) - Math.hypot(b.x - mid.x, b.y - mid.y))[0];
}
/** Moves the pointer onto a place, waits for the graph to see it there, then clicks. */
async function clickPlace(page: Page, canvas: Locator, at: At) {
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + at.x, box.y + at.y);
  await page.waitForTimeout(150);
  await page.mouse.click(box.x + at.x, box.y + at.y);
}

test('a click on a node opens its panel, the camera goes to it, and Escape returns focus to the canvas', async ({ page }) => {
  const canvas = await open3D(page);
  const at = await aPlace(canvas);
  await clickPlace(page, canvas, at);
  const panel = page.getByRole('dialog');
  await expect(panel).toBeVisible();
  // The camera went to it: once the move ends the place stands at the canvas's centre.
  const mid = await centre(canvas);
  await expect.poll(async () => near((await places(canvas)).find((p) => p.id === at.id) ?? { x: -1e6, y: 0 }, mid, 6), { timeout: 5000 }).toBe(true);
  await page.screenshot({ path: test.info().outputPath('map-3d.png') });
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(canvas).toBeFocused();
  // M80: the whole map again, the place no longer at the centre.
  await page.getByRole('button', { name: 'See the whole map' }).click();
  await expect.poll(async () => near((await places(canvas)).find((p) => p.id === at.id) ?? mid, mid, 6), { timeout: 5000 }).toBe(false);
});

test('a click on empty space in 3D opens no panel', async ({ page }) => {
  const canvas = await open3D(page);
  await canvas.click({ position: { x: 4, y: 4 } });
  await page.waitForTimeout(300);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('under reduced motion: the flat map first, no auto-rotate offered, and the camera jumps to a chosen place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'See your habit map' }).click();
  await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const canvas = page.getByRole('img', { name: MAP3D_LABEL });
  await expect(canvas).toBeVisible();
  await expect.poll(async () => (await places(canvas)).length, { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'Turn slowly' })).toHaveCount(0);
  const at = await aPlace(canvas);
  await clickPlace(page, canvas, at);
  await expect(page.getByRole('dialog')).toBeVisible();
  // A few frames after the click (a move, when motion is allowed, takes a second): the place already stands at the centre.
  await page.waitForTimeout(300);
  const mid = await centre(canvas);
  const first = (await places(canvas)).find((p) => p.id === at.id);
  expect(first && near(first, mid, 6)).toBe(true);
});

test('with motion allowed the camera moves to a chosen place over frames, and turning is offered', async ({ page }) => {
  const canvas = await open3D(page);
  await expect(page.getByRole('button', { name: 'Turn slowly' })).toBeVisible();
  const at = await aPlace(canvas);
  await clickPlace(page, canvas, at);
  await page.waitForTimeout(250);
  const mid = await centre(canvas);
  const early = (await places(canvas)).find((p) => p.id === at.id);
  expect(early !== undefined && near(early, mid, 6)).toBe(false);
  await expect.poll(async () => near((await places(canvas)).find((p) => p.id === at.id) ?? { x: -1e6, y: 0 }, mid, 6), { timeout: 5000 }).toBe(true);
});

// Graph3D's dispose: every context a canvas was given is lost again once its view closes. Counted from the page itself: each
// webgl2 context handed out, and each `webglcontextlost` its canvas then hears.
test('opening and closing the 3D view ten times leaves no WebGL context open', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { glMade: number; glLost: number };
    w.glMade = 0;
    w.glLost = 0;
    const seen = new WeakSet<HTMLCanvasElement>();
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      const ctx = (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      if (ctx && (kind === 'webgl2' || kind === 'webgl') && !seen.has(this)) {
        seen.add(this);
        w.glMade++;
        this.addEventListener('webglcontextlost', () => w.glLost++);
      }
      return ctx;
    } as typeof real;
  });
  const canvas = await open3D(page);
  await expect(canvas).toBeVisible();
  for (let i = 0; i < 10; i++) {
    await page.getByRole('button', { name: 'Map', exact: true }).click();
    await expect(page.getByRole('img', { name: MAP3D_LABEL })).toHaveCount(0);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await expect(page.getByRole('img', { name: MAP3D_LABEL })).toBeVisible();
  }
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByRole('img', { name: MAP3D_LABEL })).toHaveCount(0);
  const open = () => page.evaluate(() => {
    const w = window as unknown as { glMade: number; glLost: number };
    return { made: w.glMade, open: w.glMade - w.glLost };
  });
  await expect.poll(async () => (await open()).open, { timeout: 5000 }).toBe(0);
  // Eleven views were drawn: at least eleven contexts were made, and none is left.
  expect((await open()).made).toBeGreaterThanOrEqual(11);
});
