// The habit map on a production build: the real layout, in its own chunk, the network faked as in cards.spec.ts. A learner
// with no records (first run, the sample and setup done) opens it from Home: every habit reads "Not met yet", and the only
// request is the map's chunk, from the app's own origin. At 1280 px the drawing fits its frame; at 375 px the list comes
// first and the page never scrolls sideways. No card or statement id is named. Since M3 Task 14 (round 3) the whole file runs in
// Chromium and in WebKit (the prod-webkit project); a browser Playwright does not have here is skipped, saying so.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { tabKeyFor, tabStops } from '../e2e/helpers';
import { cardChunks, fakeNetwork, firstRunToHome, installed, requireDrivable } from './helpers';

const SEE_MAP = 'See your habit map';
const MAP_HEADING = 'Your habit map';
const NOT_MET_YET = 'Not met yet';
/** M138, in a shortened place's accessible name only. */
const FULL_NAME = 'full name:';
const TOPIC_SUFFIX = ', deal knowledge';
const dist = fileURLToPath(new URL('../dist', import.meta.url));

// Chromium is required: a missing Chromium is no skip, and the first page fails. A WebKit or (since M4 Task 9, Q14) a Firefox not
// installed here is skipped; installed, each runs the whole file (prod-webkit and prod-firefox).
test.skip(({ browserName }) => browserName !== 'chromium' && !installed(browserName), 'Chromium always; WebKit and Firefox where installed');
test.beforeEach(async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

/** Whether a built script holds the 3D library (the global it sets on load; scripts/three-chunk.mjs reads the same mark). */
const holdsThree = (pathname: string) => readFileSync(join(dist, pathname), 'utf8').includes('__THREE__');
const VIEW_3D = '3D';
const MAP3D_LABEL = 'A 3D drawing of your habit map. The flat map and the list show the same places and work with a keyboard.';

test('with no records every habit node is not met and nothing is fetched but the map chunk', async ({ page, baseURL }) => {
  // Under reduced motion the flat map opens first, so opening the map fetches its layout and nothing else; the 3D view's own
  // chunk, fetched when that view opens, is the next test's.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  const own = new URL(baseURL!).origin;
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
  const group = page.getByRole('group', { name: /^Habit map:/ });
  await expect(group).toBeVisible();
  const names = await group.getByRole('button').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
  const habits = names.filter((n) => !n.endsWith(TOPIC_SUFFIX));
  expect(habits.length).toBeGreaterThan(0);
  expect(names.length - habits.length).toBeGreaterThan(0);
  // Each habit says Not met yet after its name: at the end, or, for a name the drawing shortens, after its drawn form and before M138
  // and the full name (ruling (a), M4 Task 9).
  expect(habits.filter((n) => !n.endsWith(`, ${NOT_MET_YET}`) && !n.includes(`, ${NOT_MET_YET}, ${FULL_NAME} `))).toEqual([]);
  expect(habits.filter((n) => n.includes(FULL_NAME)).length).toBeGreaterThan(0);
  // One request, for one script of the app's own build, and it is the map's chunk.
  expect(requests).toHaveLength(1);
  const u = new URL(requests[0]);
  expect(u.origin).toBe(own);
  expect(u.pathname).toMatch(/^\/assets\/[^/]+\.js$/);
  const text = readFileSync(join(dist, u.pathname), 'utf8');
  expect(text).toContain('modelAdditions');
  expect(net.chunkRequests).toEqual([]);
  expect(net.unexpected).toEqual([]);
  expect(net.chats).toHaveLength(1); // setup's model check, before the map
  // At 1280 px the drawing is scaled to its frame: every place is seen with no sideways scroll.
  const fit = await page.locator('[data-map-frame]').evaluate((f) => ({ scroll: f.scrollWidth, client: f.clientWidth, svg: f.querySelector('svg')!.getBoundingClientRect().width }));
  expect(fit.scroll).toBeLessThanOrEqual(fit.client);
  expect(fit.svg).toBeLessThanOrEqual(fit.client);
  expect(fit.svg).toBeGreaterThan(1000);
});

test('the 3D library is its own chunk, loaded only when the 3D view opens', async ({ page, baseURL }) => {
  // The flat map first (reduced motion): the map's chunk alone, none of it the library.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  const own = new URL(baseURL!).origin;
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  await expect(page.getByRole('button', { name: VIEW_3D, exact: true })).toHaveAttribute('aria-pressed', 'false');
  const before = requests.length;
  expect(before).toBe(1);
  expect(requests.filter((u) => holdsThree(new URL(u).pathname))).toEqual([]);
  // The 3D view opened: one more request, for the library's chunk, from the app's own origin.
  await page.getByRole('button', { name: VIEW_3D, exact: true }).click();
  await expect(page.getByRole('img', { name: MAP3D_LABEL })).toBeVisible();
  const after = requests.slice(before);
  expect(after).toHaveLength(1);
  expect(new URL(after[0]).origin).toBe(own);
  expect(holdsThree(new URL(after[0]).pathname)).toBe(true);
  // Back to the flat map and into 3D again: nothing more is fetched.
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('button', { name: VIEW_3D, exact: true }).click();
  await expect(page.getByRole('img', { name: MAP3D_LABEL })).toBeVisible();
  expect(requests).toHaveLength(before + 1);
  expect(net.unexpected).toEqual([]);
});

test('with WebGL and a wide screen the 3D view opens first, and the flat map and the list are one press away', async ({ page, baseURL }) => {
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('button', { name: VIEW_3D, exact: true })).toHaveAttribute('aria-pressed', 'true');
  const canvas = page.getByRole('img', { name: MAP3D_LABEL });
  await expect(canvas).toBeVisible();
  // One canvas, out of the tab order; the switch before it.
  expect(await page.locator('canvas').count()).toBe(1);
  expect(await canvas.getAttribute('tabindex')).toBe('-1');
  expect(requests.filter((u) => holdsThree(new URL(u).pathname))).toHaveLength(1);
  // A WebGL context draws in it (Chromium's software renderer here).
  expect(await canvas.evaluate((c) => !!(c as HTMLCanvasElement).getContext('webgl2'))).toBe(true);
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  await expect(page.locator('canvas')).toHaveCount(0);
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByTestId('map-list')).toBeVisible();
  expect(net.unexpected).toEqual([]);
});

test('at 1280 px with a panel open, the filter, the view switch and the 3D view\'s control are not covered by it', async ({ page, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  expect(page.viewportSize()?.width).toBe(1280);
  await page.getByRole('button', { name: SEE_MAP }).click();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await page.getByRole('group', { name: /^Habit map:/ }).locator('[data-node]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  /** The controls whose centre the page's topmost element is not the control itself (or inside it). */
  const covered = (names: { role: 'button' | 'radio'; name: string }[]) =>
    Promise.all(
      names.map(async ({ role, name }) => {
        const el = page.getByRole(role, { name, exact: true });
        await el.scrollIntoViewIfNeeded();
        const hit = await el.evaluate((c) => {
          const r = c.getBoundingClientRect();
          const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return !!top && (top === c || c.contains(top) || (c.closest('label')?.contains(top) ?? false));
        });
        return hit ? null : name;
      }),
    ).then((r) => r.filter((n) => n !== null));
  const controls = [
    ...['All', "An expert's work", 'Published research', 'Drafted by an AI model'].map((name) => ({ role: 'radio' as const, name })),
    ...['Map', 'List', VIEW_3D].map((name) => ({ role: 'button' as const, name })),
  ];
  expect(await covered(controls)).toEqual([]);
  // The 3D view, with the same panel open: the switch, the filter and M80 are clear of it, and the canvas stands beside it.
  await page.getByRole('button', { name: VIEW_3D, exact: true }).click();
  await expect(page.getByRole('img', { name: MAP3D_LABEL })).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await covered([...controls, { role: 'button', name: 'See the whole map' }])).toEqual([]);
  const beside = await page.evaluate(() => {
    const c = document.querySelector('canvas')!.getBoundingClientRect();
    const d = document.querySelector('[role="dialog"]')!.getBoundingClientRect();
    return c.right <= d.left + 1;
  });
  expect(beside).toBe(true);
});

test('at 700 px a panel fills the viewport, and the page never scrolls sideways', async ({ page, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  // Between sm and md: the side sheet would leave the map's list too thin to read, so the panel is the whole viewport here.
  await page.setViewportSize({ width: 700, height: 900 });
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByTestId('map-list')).toBeVisible();
  await page.getByTestId('map-list').getByRole('button').first().click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  const box = await dialog.evaluate((d) => {
    const r = d.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: window.innerWidth, h: window.innerHeight };
  });
  expect(box.left).toBeLessThanOrEqual(0);
  expect(box.top).toBeLessThanOrEqual(0);
  expect(box.right).toBeGreaterThanOrEqual(box.w);
  expect(box.bottom).toBeGreaterThanOrEqual(box.h);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('at 375 px the list opens first even with WebGL, and the 3D library is not fetched', async ({ page, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await page.setViewportSize({ width: 375, height: 812 });
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: VIEW_3D, exact: true })).toBeVisible();
  expect(requests.filter((u) => holdsThree(new URL(u).pathname))).toEqual([]);
});

test('at 1280 px every name on the drawing renders at no less than 14 CSS px', async ({ page, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await page.getByRole('button', { name: SEE_MAP }).click();
  // The flat drawing: one press from the 3D view, which opens first here.
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  const group = page.getByRole('group', { name: /^Habit map:/ });
  await expect(group).toBeVisible();
  expect(page.viewportSize()?.width).toBe(1280);
  // The computed font size of each name and state line, times the drawing's scale on screen: its size in CSS px as drawn.
  const sizes = await group.locator('[data-name-text], [data-state-text]').evaluateAll((els) =>
    els.map((e) => parseFloat(getComputedStyle(e).fontSize) * (e as SVGTextElement).ownerSVGElement!.getScreenCTM()!.a),
  );
  expect(sizes.length).toBeGreaterThan(100);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(14);
});

test('at 1280 px every name line, as rendered, fits inside its place', async ({ page, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await page.getByRole('button', { name: SEE_MAP }).click();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  const group = page.getByRole('group', { name: /^Habit map:/ });
  await expect(group).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  // Each line's measured box, in its place's own units: a habit keeps 8 units clear each side; a topic's line starts past its
  // square mark (which ends at 17) and keeps 4 clear on the right.
  const lines = await group.locator('[data-name-text]').evaluateAll((els) =>
    els.map((e) => {
      const t = e as SVGTextElement;
      const place = t.closest('[data-node]')!;
      const w = (place.querySelector('rect') as SVGRectElement).width.baseVal.value;
      const topic = place.getAttribute('data-kind') === 'topic';
      const box = t.getBBox();
      return { text: t.textContent, left: box.x, right: box.x + box.width, min: topic ? 20 : 8, max: w - (topic ? 4 : 8) };
    }),
  );
  expect(lines.length).toBeGreaterThan(200);
  expect(lines.filter((l) => l.left < l.min || l.right > l.max)).toEqual([]);
});

test('the drawing scrolls inside its frame, the caption stays in view, and arrow keys bring the focused place into view', async ({ page, baseURL }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await page.getByRole('button', { name: SEE_MAP }).click();
  const group = page.getByRole('group', { name: /^Habit map:/ });
  await expect(group).toBeVisible();
  const frame = page.locator('[data-map-frame]');
  const sizes = await frame.evaluate((f) => ({ scroll: f.scrollHeight, client: f.clientHeight }));
  expect(sizes.scroll).toBeGreaterThan(sizes.client);
  // Into the drawing's one tab stop, then down line after line, well past the frame's first screen.
  await group.locator('[tabindex="0"]').focus();
  for (let i = 0; i < 14; i++) await page.keyboard.press('ArrowDown');
  const seen = await page.evaluate(() => {
    const f = document.querySelector('[data-map-frame]')!.getBoundingClientRect();
    // The place's own shape (its focus ring, drawn once it has focus, stands a few px outside it).
    const n = document.activeElement!.querySelector('rect[data-outline]')!.getBoundingClientRect();
    const c = document.querySelector('[data-map-caption]')!.getBoundingClientRect();
    return {
      scrolled: document.querySelector('[data-map-frame]')!.scrollTop,
      inFrame: n.top >= f.top - 1 && n.bottom <= f.bottom + 1,
      captionInView: c.top >= 0 && c.bottom <= window.innerHeight,
      caption: document.querySelector('[data-map-caption]')!.textContent,
      label: document.activeElement!.getAttribute('aria-label'),
    };
  });
  expect(seen.scrolled).toBeGreaterThan(0);
  expect(seen.inFrame).toBe(true);
  expect(seen.captionInView).toBe(true);
  expect(seen.caption).toBe(seen.label);
});

test('at 200% text size the list is one press away, on the view switch before the drawing', async ({ page, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await page.getByRole('button', { name: SEE_MAP }).click();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  // Text at 200%: the page's rem is doubled, as a browser's text-size setting does; the drawing's own text does not grow with it.
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  const list = page.getByRole('button', { name: 'List', exact: true });
  await expect(list).toBeVisible();
  // The switch comes before the drawing in the reading and tab order, and names the list.
  const before = await list.evaluate((b) => !!(b.compareDocumentPosition(document.querySelector('[data-map-frame]')!) & Node.DOCUMENT_POSITION_FOLLOWING));
  expect(before).toBe(true);
  await list.click();
  await expect(page.getByTestId('map-list')).toBeVisible();
  await expect(list).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

// M3 Task 14, on the real layout (the frozen test content has no general layer, and no topic there names a habit). By keyboard alone:
// down through the drawing to the topic band, arriving from a habit of the general layer; along the band to a topic that names habits
// (its lines to them are drawn while it has focus); its panel; one of the habits it names, whose panel takes its place; Escape, and focus
// is on that habit on the map. No card id is named: places are found by their kind and their drawn lines.
/** One Tab as this browser's keyboard user presses it (e2e/helpers.ts `tabKeyFor`, the one choice `keyboardWalk` uses too). */
const tab = (page: Page, browserName: string) => page.keyboard.press(tabKeyFor(browserName));

/**
 * On the flat map, by keyboard alone: Tab from the view switch into the drawing, down to the topic band (asserting it is reached from a
 * habit of the general layer), then along it to a topic that names habits (its lines are drawn while it has focus). Focus is left on it.
 */
async function toTopicByKeyboard(page: Page, browserName: string) {
  const group = page.getByRole('group', { name: /^Habit map:/ });
  await expect(group).toBeVisible();
  const active = () =>
    page.evaluate(() => {
      const a = document.activeElement!;
      const top = a.getBoundingClientRect().top;
      // The band a place stands in: the last band whose label is above the place.
      const bands = Array.from(document.querySelectorAll('[data-band]')).map((b) => ({ row: b.getAttribute('data-band')!, y: b.getBoundingClientRect().top }));
      const band = bands.filter((b) => b.y <= top).sort((x, y) => y.y - x.y)[0]?.row ?? '';
      return { kind: a.getAttribute('data-kind'), label: a.getAttribute('aria-label') ?? '', band, lines: document.querySelectorAll('[data-topic-line]').length };
    });
  // Into the drawing's one tab stop, by Tab from the view switch before it (past the rest of the switch and the scrolling frame).
  await page.getByRole('button', { name: 'Map', exact: true }).focus();
  for (let i = 0; i < 6 && (await active()).kind === null; i++) {
    await tab(page, browserName);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toMatch(/^(BODY|HTML)$/);
  }
  expect((await active()).kind).toBe('habit');
  let before = await active();
  let now = before;
  for (let i = 0; i < 40 && now.kind !== 'topic'; i++) {
    before = now;
    await page.keyboard.press('ArrowDown');
    now = await active();
  }
  expect(now.kind).toBe('topic');
  // The place it came down from is a habit of the general layer.
  expect(before.kind).toBe('habit');
  expect(before.band).toMatch(/^u/);
  // Along the band to a topic that names a habit.
  for (let i = 0; i < 80 && now.lines === 0; i++) {
    await page.keyboard.press('ArrowRight');
    now = await active();
    expect(now.kind).toBe('topic');
  }
  expect(now.lines).toBeGreaterThan(0);
  return { topic: now.label.replace(TOPIC_SUFFIX, ''), lines: now.lines, active };
}

/**
 * With the topic's place focused (on the drawing or in the list), by keyboard: Enter opens its panel, Tab (kept inside it) reaches the
 * first habit it names, Enter moves the panel to that habit, Escape closes it. Returns the habit's name.
 */
async function panelMovesToNamedHabit(page: Page, browserName: string, topic: string, lines?: number): Promise<string> {
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: topic });
  await expect(panel.getByRole('heading', { name: topic })).toBeFocused();
  const named = panel.getByRole('list', { name: 'Habits it works with' }).getByRole('button');
  if (lines !== undefined) expect(await named.count()).toBe(lines);
  else expect(await named.count()).toBeGreaterThan(0);
  const habit = (await named.first().innerText()).trim();
  // Tab to it, inside the panel, and open it.
  for (let i = 0; i < 30; i++) {
    if (await named.first().evaluate((b) => b === document.activeElement)) break;
    await tab(page, browserName);
    expect(await panel.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  await expect(named.first()).toBeFocused();
  await page.keyboard.press('Enter');
  const moved = page.getByRole('dialog', { name: habit });
  await expect(moved.getByRole('heading', { name: habit })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await expect(moved.getByText(NOT_MET_YET, { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  return habit;
}

test('a topic on the map is reached by keyboard from the universal layer, and its panel moves to a habit it names', async ({ page, baseURL, browserName }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await page.getByRole('button', { name: SEE_MAP }).click();
  const { topic, lines, active } = await toTopicByKeyboard(page, browserName);
  const habit = await panelMovesToNamedHabit(page, browserName, topic, lines);
  // Escape: focus returns to the habit's place on the map, the one the panel moved to.
  expect((await active()).label).toBe(`${habit}, ${NOT_MET_YET}`);
  expect(net.unexpected).toEqual([]);
  expect(net.chats).toHaveLength(1); // setup's model check, before the map
});

// M3 Task 14, round 3 (the design session): where WebGL2 is not to be had, the 3D view is not offered, and the flat map and the list
// still do everything by keyboard. Run in Chromium and in WebKit (prod-webkit runs this file). Motion is allowed and the screen wide,
// so only the missing WebGL2 keeps the 3D view from being the default.
test('with no WebGL2 the 3D view is not offered, and the flat map and the list work by keyboard', async ({ page, baseURL, browserName }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind === 'webgl2' ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  expect(page.viewportSize()?.width).toBeGreaterThanOrEqual(1280);
  const requests: string[] = [];
  page.on('request', (r) => requests.push(r.url()));
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('button', { name: 'Map', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'List', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: VIEW_3D, exact: true })).toHaveCount(0);
  await expect(page.locator('canvas')).toHaveCount(0);
  expect(requests.filter((u) => holdsThree(new URL(u).pathname))).toEqual([]);
  // The flat map: a topic by keyboard, its panel, and on to a habit it names.
  const { topic, lines } = await toTopicByKeyboard(page, browserName);
  await panelMovesToNamedHabit(page, browserName, topic, lines);
  // The list, by keyboard from the view switch: the same topic's card, its panel, and on to a habit it names.
  const list = page.getByRole('button', { name: 'List', exact: true });
  await list.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('map-list')).toBeVisible();
  const card = page.getByTestId('map-list').getByRole('button', { name: topic, exact: true });
  // At most one pass over the page's tab stops, and a few more: a walk that misses the card fails here, not after hundreds of presses.
  const most = (await tabStops(page)) + 3;
  for (let i = 0; i < most; i++) {
    if (await card.evaluate((b) => b === document.activeElement)) break;
    await tab(page, browserName);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toMatch(/^(BODY|HTML)$/);
  }
  await expect(card).toBeFocused();
  await panelMovesToNamedHabit(page, browserName, topic);
  await expect(page.getByRole('button', { name: VIEW_3D, exact: true })).toHaveCount(0);
  expect(net.unexpected).toEqual([]);
});

test('at 375 px the list comes first and the page never scrolls sideways', async ({ page, baseURL }) => {
  await fakeNetwork(page, baseURL!, cardChunks());
  await firstRunToHome(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('map-list')).toBeVisible();
  const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await sideways()).toBeLessThanOrEqual(0);
  // The drawing, chosen: it scrolls inside its own frame, never the page.
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  expect(await sideways()).toBeLessThanOrEqual(0);
});
