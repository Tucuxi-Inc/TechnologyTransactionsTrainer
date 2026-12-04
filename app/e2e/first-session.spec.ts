// The scripted provider replays e2e/scripts/*.json. It proves the screens, storage and engine work
// end to end; it never runs the real provider code or reaches a real host. It also ignores keys, so a
// reload here cannot show what a real Anthropic learner sees (their in-memory key is gone and they are
// asked for it again). The reload test therefore chooses Ollama, which needs no key.
import { expect, test } from '@playwright/test';
import {
  FAKE_KEY,
  agree,
  answerUnaided,
  finishSession,
  nextPoint,
  answerAfterSmallerQuestion,
  completeSample,
  expectFocusNotOnBody,
  firstRunToHome,
  firstRunToSample,
  pointOneToReveal,
  setUpProvider,
  startSession,
  storageDump,
} from './helpers';

test('a new person finishes the sample, sets up, and completes a seed session', async ({ page }) => {
  await firstRunToHome(page);
  await startSession(page);
  await finishSession(page);
  // The session left a habit on the map; Home shows it as practiced.
  await page.reload();
  await expect(page.getByRole('heading', { name: "Habits you've practiced" })).toBeVisible();
  await expect(page.getByRole('list', { name: "Habits you've practiced" }).getByRole('listitem').first()).toBeVisible();
  expect(await storageDump(page)).not.toContain(FAKE_KEY);
});

test('the sample can be completed with the keyboard alone', async ({ page }) => {
  const focused = () =>
    page.evaluate(() => {
      const a = document.activeElement;
      const label = a instanceof HTMLInputElement ? a.labels?.[0]?.textContent : null;
      return { tag: a?.tagName ?? '', text: (label ?? a?.getAttribute('aria-label') ?? a?.textContent ?? '').trim() };
    });
  /** Tab until the focused control's text matches, checking after each press that focus is on something. */
  const tabTo = async (text: RegExp, key = 'Tab') => {
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press(key);
      const f = await focused();
      expect(f.tag, `after Tab ${i + 1} looking for ${text}`).not.toBe('BODY');
      if (text.test(f.text)) return;
    }
    throw new Error(`Tab never reached ${text}`);
  };

  /** Press an activating key, then check focus is on something at once, before any further Tab. */
  const activate = async (key: 'Enter' | 'Space', what: string) => {
    await page.keyboard.press(key);
    await expectFocusNotOnBody(page, `${key} on ${what}`);
  };

  await page.goto('/');
  // The agreement first (M4 Task 7): focus on its body, then to "I agree" by Tab, and Welcome's heading takes focus.
  await expect(page.locator('[data-terms-body]')).toBeFocused();
  await tabTo(/^I agree$/);
  await activate('Enter', 'I agree');
  await expect(page.getByRole('heading', { name: /Practice thinking through a deal/ })).toBeFocused();
  await tabTo(/^Start$/);
  await activate('Enter', 'Start');
  await expect(page.getByRole('heading', { name: 'Where are you starting from?' })).toBeFocused();
  await tabTo(/New lawyer/);
  await activate('Enter', 'New lawyer');
  await expect(page.getByRole('heading', { name: 'A short sample' })).toBeFocused();

  await tabTo(/I'm not sure/);
  await activate('Space', "I'm not sure");
  await expect(page.getByText('If the service goes down for an hour next year')).toBeVisible();
  // "I'm not sure" stays mounted and keeps focus, so the new choice above it is one Shift+Tab back.
  await tabTo(/Support takes the call and finance pays the credits/, 'Shift+Tab');
  await activate('Enter', 'the offered answer');
  // The answers are gone; focus has moved to Continue by itself.
  await expect(page.getByRole('button', { name: 'Continue' })).toBeFocused();
  await activate('Enter', 'Continue');
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeFocused();

  // Setup: arrow keys move between the provider cards.
  await tabTo(/Anthropic/);
  await activate('Space', 'the Anthropic card');
  await expect(page.getByLabel('Anthropic API key')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expectFocusNotOnBody(page, 'ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expectFocusNotOnBody(page, 'ArrowLeft');
  await expect(page.getByRole('radio', { name: /Anthropic/ })).toBeChecked();
  await tabTo(/Anthropic API key/);
  await page.keyboard.type(FAKE_KEY);
  await activate('Enter', 'the key field');
  await expect(page.getByText('Scripted', { exact: true })).toBeVisible();
  await tabTo(/Scripted/);
  await activate('Space', 'the model');
  await tabTo(/^Test and save$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeFocused();
});

test('reloading mid-Analyse resumes the same point', async ({ page }) => {
  await firstRunToHome(page, 'ollama');
  await startSession(page);
  await page.getByRole('button', { name: "I'm not sure" }).click();
  const mentor = page.locator('[data-speaker="mentor"]');
  await expect(mentor).toHaveCount(2);
  const before = await mentor.allTextContents();

  await page.reload();
  // After a reload the scripted provider starts again; the saved session is what resumes.
  await page.getByRole('button', { name: /Pick up where you left off/ }).click();
  await expect(page.getByRole('heading', { name: /Point 1 of 3/ })).toBeVisible();
  await expect(mentor).toHaveCount(2);
  expect(await mentor.allTextContents()).toEqual(before);
  await expect(page.getByText('nudge', { exact: true })).toBeVisible();

  await answerUnaided(page);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: /Point 2 of 3/ })).toBeVisible();
});

test('offline, the sample completes and an unfinished session opens', async ({ page, context }) => {
  // The page has loaded; from here the network is gone, and the sample needs none of it.
  await firstRunToSample(page);
  await context.setOffline(true);
  expect(await page.evaluate(() => fetch('/', { cache: 'no-store' }).then(() => 'reached', () => 'failed'))).toBe('failed');
  await page.getByRole('button', { name: "I'm not sure" }).click();
  await page.getByRole('button', { name: 'Support takes the call and finance pays the credits' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();

  // Online again to set up and begin a session, left unfinished.
  await context.setOffline(false);
  await setUpProvider(page, 'ollama');
  await startSession(page);
  await page.getByRole('button', { name: "I'm not sure" }).click();
  const mentor = page.locator('[data-speaker="mentor"]');
  await expect(mentor).toHaveCount(2);
  const before = await mentor.allTextContents();
  await page.getByRole('button', { name: 'Done for now' }).click();

  // Offline, the unfinished session opens where it was left, with nothing missing.
  await context.setOffline(true);
  // Offline in fact: even this page's own origin cannot be reached.
  expect(await page.evaluate(() => fetch('/', { cache: 'no-store' }).then(() => 'reached', () => 'failed'))).toBe('failed');
  await page.getByRole('button', { name: /Pick up where you left off/ }).click();
  await expect(page.getByRole('heading', { name: /Point 1 of 3/ })).toBeVisible();
  await expect(mentor).toHaveCount(2);
  expect(await mentor.allTextContents()).toEqual(before);
  await expect(page.getByText("This scenario's teaching cards could not be loaded. Check your connection, then try again.")).toHaveCount(0);
  await context.setOffline(false);
});

test('under reduced motion nothing animates', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await firstRunToHome(page);
  await startSession(page);
  await pointOneToReveal(page);
  await nextPoint(page);
  await answerUnaided(page);
  const afterAnswer = await page.evaluate(() => ({
    animations: document.getAnimations().length,
    arrive: Array.from(document.querySelectorAll('.arrive, .pop')).map((e) => getComputedStyle(e).animationName),
  }));
  expect(afterAnswer.arrive.length).toBeGreaterThan(0); // the arriving lines are there to be checked
  expect(afterAnswer.animations).toBe(0);
  expect(afterAnswer.arrive.every((n) => n === 'none')).toBe(true);

  await nextPoint(page);
  await answerAfterSmallerQuestion(page);
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  // The stage line has just advanced: its flow segment is marked as advancing, and still must not move.
  const rail = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.rail .seg.advancing, .rail .halo.advancing')).map((e) => ({
      animation: getComputedStyle(e).animationName,
      transition: getComputedStyle(e).transitionDuration,
    })),
  );
  expect(rail.length).toBeGreaterThan(0);
  expect(rail.every((r) => r.animation === 'none' && r.transition === '0s')).toBe(true);
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
});

test('changing provider and cancelling leaves everything as it was', async ({ page }) => {
  await firstRunToHome(page);
  const settingsBefore = await storageDump(page);
  await page.getByRole('button', { name: 'Change provider' }).click();
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  expect(await storageDump(page)).toBe(settingsBefore);
  // Still usable: the saved choice is intact.
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
});

test('"Practicing, new to tech deals" starts a session, told the scenarios carry extra guidance', async ({ page }) => {
  await page.goto('/');
  await agree(page);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /Practicing, new to tech deals/ }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await setUpProvider(page);
  await expect(page.getByText("You've finished the scenarios for your level in this build.")).toHaveCount(0);
  // Its level has no reviewed scenario, so the door writes one. The script holds no written scenario, so writing
  // fails, and the reviewed scenario offered instead is another level's: the screen says it carries extra guidance.
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.getByText("This build's scenarios are written with extra guidance. More levels arrive in a later build.")).toBeVisible();
  await page.getByRole('button', { name: 'Do a reviewed scenario again' }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
});

test('first-run setup can be put off and picked up from Home', async ({ page }) => {
  await completeSample(page);
  await page.getByRole('button', { name: 'Set up later' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await expect(page.getByText('Choose what powers the mentor to start a scenario.')).toBeVisible();
  await page.getByRole('button', { name: 'Choose a provider' }).click();
  await setUpProvider(page, 'ollama');
  await expect(page.getByText('Choose what powers the mentor to start a scenario.')).toHaveCount(0);
});
