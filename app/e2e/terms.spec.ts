// The Terms of use and the Privacy notice (M4 Task 7), in a real browser on the e2e build: the agreement before first use, as
// FabledKindred's; the reading routes #terms and #privacy before first run; a new version asked for again with every record kept;
// both texts from Settings; and every text pair they draw, in both themes. The scripted provider only; no real host is reached.
import { expect, test, type Page } from '@playwright/test';
import { agree, agreement, contrastSweep, firstRunToHome, storeRows } from './helpers';

const T0 = /^IMPORTANT: NOT LEGAL ADVICE\. The Technology Transactions Trainer is an educational tool/;
const WELCOME = 'Practice thinking through a deal, with a mentor beside you.';
const HOME = 'What would you like to work on?';

/** Every request the page makes, by origin. */
function origins(page: Page) {
  const seen = new Set<string>();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.protocol === 'http:' || u.protocol === 'https:') seen.add(u.origin);
  });
  return seen;
}

/** The stored settings record, put back with `termsAccepted` replaced, straight into the app's store. */
async function storeAgreement(page: Page, termsAccepted: unknown) {
  await page.evaluate(async (value) => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise<void>((res, rej) => {
      const t = db.transaction('settings', 'readwrite');
      const s = t.objectStore('settings');
      const get = s.get('main');
      get.onsuccess = () => s.put({ ...get.result, termsAccepted: value }, 'main');
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
    db.close();
  }, termsAccepted);
}

test('a fresh browser opens on the agreement: T0 first in bold, focus on its body, Tab held in it, and "I do not agree" says the app cannot be used', async ({ page, baseURL }) => {
  const seen = origins(page);
  await page.goto('/');
  const dialog = agreement(page);
  await expect(dialog).toBeVisible();
  await expect(page.getByRole('heading', { name: WELCOME })).toHaveCount(0);
  const body = dialog.locator('[data-terms-body]');
  await expect(body).toBeFocused();
  await expect(body.locator(':scope > p').first().locator('strong')).toHaveText(T0);
  await expect(dialog.getByText('Terms of 2026-12-03. © 2026 Tucuxi, Inc. All rights reserved.')).toBeVisible();
  // Tab: I agree, I do not agree, the body again; Shift+Tab from the body, I do not agree.
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'I agree' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'I do not agree' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(body).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'I do not agree' })).toBeFocused();
  // A click on the page behind it reaches nothing: the agreement covers the whole window.
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'I do not agree' }).click();
  await expect(dialog.locator('[aria-live="polite"]')).toHaveText('Then the app cannot be used. You can close this window. If you change your mind, choose "I agree".');
  expect((await storeRows(page)).settings).toEqual([]);
  await page.reload();
  await expect(agreement(page)).toBeVisible();
  await agree(page);
  await expect(page.getByRole('heading', { name: WELCOME })).toBeVisible();
  const settings = (await storeRows(page)).settings[0] as { termsAccepted: { version: string; at: string } };
  expect(settings.termsAccepted.version).toBe('2026-12-03');
  expect(Number.isNaN(Date.parse(settings.termsAccepted.at))).toBe(false);
  expect([...seen]).toEqual([new URL(baseURL!).origin]);
});

test('#terms, #privacy and #notices open before first run, write nothing and reach no other host; Back is the agreement', async ({ page, baseURL }) => {
  const seen = origins(page);
  for (const [hash, heading] of [['#terms', 'Terms of use'], ['#privacy', 'Privacy notice'], ['#notices', 'Notices']] as const) {
    await page.goto('about:blank');
    await page.goto(`/${hash}`);
    await expect(page.getByRole('heading', { name: heading, level: 2 })).toBeFocused();
    await expect(agreement(page)).toHaveCount(0);
    expect((await storeRows(page)).settings).toEqual([]);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(agreement(page)).toBeVisible();
    expect(new URL(page.url()).hash).toBe('');
    expect((await storeRows(page)).settings).toEqual([]);
  }
  expect([...seen]).toEqual([new URL(baseURL!).origin]);
});

test('a new terms version asks again on the next open and keeps every stored record', async ({ page }) => {
  await firstRunToHome(page, 'ollama');
  // As if the learner had agreed to an earlier version.
  await storeAgreement(page, { version: '2026-11-21-draft', at: '2026-11-22T10:00:00.000Z' });
  const before = await storeRows(page);
  const without = (rows: typeof before) => ({
    ...rows,
    settings: rows.settings.map((s) => ({ ...(s as Record<string, unknown>), termsAccepted: undefined })),
  });
  await page.reload();
  await expect(agreement(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: HOME })).toHaveCount(0);
  await agree(page);
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  const after = await storeRows(page);
  expect(without(after)).toEqual(without(before));
  expect((after.settings[0] as { termsAccepted: { version: string } }).termsAccepted.version).toBe('2026-12-03');
  // An agreement stored before the date was kept (the version alone) still counts for its version.
  await storeAgreement(page, '2026-12-03');
  await page.reload();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await expect(agreement(page)).toHaveCount(0);
});

test("both texts are read from Settings' Legal and about, and Back returns to Settings", async ({ page }) => {
  await firstRunToHome(page, 'ollama');
  await page.getByRole('button', { name: 'Settings' }).click();
  const legal = page.getByRole('region', { name: 'Legal and about' });
  await expect(legal.getByText('The Terms of use and Privacy notice arrive before release.')).toHaveCount(0);
  for (const name of ['Terms of use', 'Privacy notice', 'Notices']) {
    await legal.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { name, level: 2 })).toBeFocused();
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  }
});

test('contrast: the agreement and the two legal pages draw only listed pairs, each at 4.5:1 in both themes', async ({ page }) => {
  const { sweep, failures, unlisted, report } = contrastSweep(page);
  await page.goto('/');
  await expect(agreement(page)).toBeVisible();
  await agreement(page).getByRole('button', { name: 'I do not agree' }).click();
  await sweep('the agreement, with its refusal line');
  for (const hash of ['#terms', '#privacy', '#notices']) {
    await page.goto('about:blank');
    await page.goto(`/${hash}`);
    await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
    await sweep(`the ${hash} page`);
  }
  report();
  expect(failures).toEqual([]);
  expect(unlisted()).toEqual([]);
});
