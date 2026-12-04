// The rest of M2 end to end, against the scripted provider (e2e/scripts/m2-cover.json and m2-cover-second.json, chosen by
// name through the e2e build's hook): Settings, the level changes Home offers, the later question, the could-not-assess and
// struggling lines, the call estimate, and a non-lawyer's plain words and glossed terms, each by keyboard alone and each read
// for contrast in both looks. What this proves: the app's own screens, as a learner meets them. What it does not: that a
// real model call works, or that a real provider's code path does (the scripted provider never contacts a host).
import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  agree,
  agreement,
  asWrittenBeforeContexts,
  CAPABILITY_NOTE,
  contrastSweep,
  COULD_NOT_ASSESS_LINE,
  coverToHome,
  draftLine,
  ESTIMATE,
  expectFocusNotOnBody,
  FAKE_KEY,
  firstRunPractising,
  frameHeading,
  frameWork,
  keyboardWalk,
  LATE_REPLY,
  OFFER_LESS,
  openGate,
  RAISED,
  SECOND_ANSWER,
  setUpProvider,
  storeRows,
  STRUGGLING_LINE,
  switchScript,
  toDraftFrame,
  toSecondCover,
  UNREAD_ANSWER,
  useScript,
  withoutLessOrAsk,
} from './helpers';

// No spec here ends with an uncaught error on the page, and no request to any origin but the app's own leaves the machine:
// one the policy lets through is aborted by the route before it is sent, and one the policy stops is reported by the page's
// violation event. Either is recorded, and fails the spec.
const pageErrors = new WeakMap<Page, string[]>();
const elsewhere = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, context, baseURL }) => {
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (e) => errors.push(e.message));
  const attempted: string[] = [];
  elsewhere.set(page, attempted);
  const own = new URL(baseURL!).origin;
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own) return route.continue();
    attempted.push(url);
    return route.abort('blockedbyclient');
  });
  await context.exposeFunction('reportViolation', (directive: string, url: string) => attempted.push(`CSP violation of ${directive}: ${url}`));
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { reportViolation(d: string, u: string): void }).reportViolation(e.effectiveDirective, e.blockedURI);
    });
  });
});
test.afterEach(({ page }) => {
  expect(pageErrors.get(page), 'uncaught errors on the page').toEqual([]);
  expect(elsewhere.get(page), 'requests to another origin (aborted before they were sent, or stopped by the policy)').toEqual([]);
});

/** While a reply is held: focus is on `on`, and is still there after a pause in which any later commit has landed. */
async function heldOn(page: Page, on: Locator, what: string) {
  await expect(on, `focus while ${what}`).toBeFocused();
  await page.waitForTimeout(300);
  await expect(on, `focus still on it while ${what}`).toBeFocused();
}
const busyLine = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

const HOME = 'What would you like to work on?';
const ANSWER = 'Before we agree, the hosting partner keeps the servers, so it has to agree too.';
const LATE_QUESTION = 'When would the promise start to bind?';
const READY = 'The mentor is ready.';
const NOT_AN_EXPORT = 'That file is not an export from this app. Nothing was replaced.';
const IMPORTED = 'Imported. This browser now holds what was in the file.';
const NOT_JSON = { name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('{"these": "are my notes"}') };

/** The first written session's scenario, stored once its questions pass, taken back to before contexts (see the helper). */
async function firstCoverStored(page: Page) {
  await expect.poll(async () => (await storeRows(page)).scenarios.length).toBe(1);
  await asWrittenBeforeContexts(page);
}

// Focus is checked after every key, every frame by the watcher, and through each held reply (the later question, a reading and
// its Try again, Settings' Test), during the wait and after it.
test('a generated session and Settings can be completed with the keyboard, and focus never rests on nothing', async ({ page }) => {
  await withoutLessOrAsk(page);
  const { focused, tabTo, press, typeInto, watchFocus, lostFocus } = keyboardWalk(page);
  await useScript(page, 'm2-cover');
  await firstRunPractising(page);
  await watchFocus();
  // Every time a live status line takes focus, whether it was still live at that moment (it should not be: the focus says it).
  await page.evaluate(() => {
    const w = window as unknown as { liveOnFocus: { text: string; live: string | null }[] };
    w.liveOnFocus = [];
    document.addEventListener('focusin', (e) => {
      const t = e.target as HTMLElement;
      if (t.getAttribute('role') === 'status') w.liveOnFocus.push({ text: (t.textContent ?? '').trim(), live: t.getAttribute('aria-live') });
    });
  });
  const liveOnFocus = () => page.evaluate(() => (window as unknown as { liveOnFocus: { text: string; live: string | null }[] }).liveOnFocus);

  // A written session, by keyboard: the later question, a reading that cannot be made twice running, Move on.
  await tabTo(/^Give me a scenario$/);
  await press('Enter', 'Give me a scenario');
  await expect(page.getByRole('heading', { name: 'Writing a scenario for you…' })).toBeVisible();
  await openGate(page, 'situation');
  await expect(frameHeading(page)).toBeVisible();
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await firstCoverStored(page);
  await expectFocusNotOnBody(page, 'the questions being ready');
  await tabTo(/Who keeps the servers running for this plan\?/);
  await press('Enter', 'a suggested question');
  await typeInto(/^Your own question$/, 'What is this order worth to us?');
  await press('Enter', 'the own question');
  await expect(page.getByText('The plan is worth about ninety thousand dollars a year for three years.')).toBeVisible();
  await tabTo(/^I'm ready$/);
  await press('Enter', "I'm ready");
  const first = page.getByRole('heading', { name: /^Analyze: Point 1 of \d$/ });
  await expect(first).toBeVisible();
  const total = Number(/of (\d)$/.exec((await first.innerText()).trim())![1]);

  // The later question: typed in the margin's box and sent with Enter. While its reply is held, the box is disabled and focus
  // is on the busy line; the reply joins the list, and focus goes to the answer box.
  await typeInto(/^Ask .+ one more question$/, LATE_QUESTION);
  await press('Enter', 'the later question');
  await heldOn(page, busyLine(page, 'Checking with your colleague…'), 'the later question is out');
  await openGate(page, 'late');
  await expect(page.getByRole('list', { name: 'From your questions' })).toContainText(LATE_REPLY);
  await expect(page.getByLabel('Your answer', { exact: true })).toBeFocused();
  await page.keyboard.type(ANSWER);
  await tabTo(/^Send$/);
  await press('Enter', 'Send');
  await expect(page.getByText(/^Scripted cover acknowledgement/)).toBeVisible();
  await tabTo(/^Next$/, 'Shift+Tab');
  await press('Enter', 'Next');
  for (let n = 2; n <= total; n++) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of ${total}` })).toBeVisible();
    await typeInto(/^Your answer$/, UNREAD_ANSWER);
    await tabTo(/^Send$/);
    await press('Enter', `Send at point ${n}`);
    // Point 2's first reading is held (m2-cover.json): Send and the box are disabled, and focus is on the busy line.
    if (n === 2) await heldOn(page, busyLine(page, 'The mentor is reading…'), 'the reading is out');
    await openGate(page, 'reading');
    await expect(page.getByRole('alert').filter({ hasText: COULD_NOT_ASSESS_LINE })).toBeVisible();
    await expect(page.getByLabel('Your answer', { exact: true })).toBeFocused();
    // The line sits above the answer box: its buttons are back from it.
    if (n === 2) {
      // Try again, by key, its first reading held too: the second could-not-assess running brings the struggling lines.
      await tabTo(/^Try again$/, 'Shift+Tab');
      await press('Enter', 'Try again');
      await heldOn(page, busyLine(page, 'The mentor is reading…'), 'Try again is out');
      // The learner moves on by key while the reading is out, to a control still usable: once it settles, focus stays there.
      await page.keyboard.press('Tab');
      const movedTo = await page.evaluate(() => {
        const a = document.activeElement as HTMLElement & { disabled?: boolean };
        a.setAttribute('data-moved-to', '');
        return { tag: a.tagName, text: a.textContent?.trim() ?? '', usable: a !== document.body && a.disabled !== true };
      });
      expect(movedTo.usable, `Tab from the busy line reached ${movedTo.tag} "${movedTo.text}"`).toBe(true);
      await openGate(page, 'retry');
      await expect(page.getByRole('alert').filter({ hasText: STRUGGLING_LINE })).toContainText(CAPABILITY_NOTE);
      await page.waitForTimeout(300);
      await expect(page.locator('[data-moved-to]'), `focus left where the learner put it (${movedTo.text})`).toBeFocused();
      // The busy line is live again once the call is over.
      await expect(page.locator('[aria-live="off"]')).toHaveCount(0);
      await page.evaluate(() => document.querySelector('[data-moved-to]')?.removeAttribute('data-moved-to'));
    }
    await tabTo(/^Move on$/, /^Try again$/.test((await focused()).text) ? 'Tab' : 'Shift+Tab');
    await press('Enter', `Move on at point ${n}`);
  }
  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  await typeInto(/^Your reply to /, 'Not yet. I would promise the main copies now and the backups by a set date.');
  await tabTo(/^Send$/);
  await press('Enter', 'Send on Advise');
  await expect(page.getByText(/^Scripted cover margin note/)).toBeVisible();
  await tabTo(/^Continue$/);
  await press('Enter', 'Continue');
  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await typeInto(/^Your answer to the changed fact$/, 'Then the promise matches what the setup already does.');
  await tabTo(/^Send$/);
  await press('Enter', 'Send on Reflect');
  await expect(page.getByText(/^Scripted cover variant note/)).toBeVisible();
  await tabTo(/^Done for now$/);
  await press('Enter', 'Done for now');
  await expect(page.getByRole('heading', { name: HOME })).toBeFocused();
  // The busy line took focus at every call made by key (the three held waits among them), and each time it had stopped being
  // live by the moment focus landed: said once, by the focus.
  const busyTexts = ['Checking with your colleague…', 'The mentor is reading…'];
  const onBusy = (await liveOnFocus()).filter((f) => busyTexts.includes(f.text));
  expect(onBusy.length).toBeGreaterThanOrEqual(3);
  expect(new Set(onBusy.map((f) => f.text))).toEqual(new Set(busyTexts));
  expect(onBusy.filter((f) => f.live !== 'off')).toEqual([]);

  // A second, by pointer (its keys are the first's): two sessions running that needed little help bring the offer.
  await toSecondCover(page);
  await coverToHome(page, { answer: SECOND_ANSWER });
  await expect(page.getByText(OFFER_LESS)).toBeVisible();
  await page.getByRole('heading', { name: HOME }).focus();
  await tabTo(/^Yes, less help$/);
  await press('Enter', 'Yes, less help');
  await expect(page.getByText(OFFER_LESS)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: HOME })).toBeFocused();

  // Settings, by keyboard: in from the header, every section, out by Back.
  await tabTo(/^Settings$/, 'Shift+Tab');
  await press('Enter', 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeFocused();
  await expect(page.getByText(ESTIMATE)).toBeVisible();
  // Test, its check held (m2-cover-second.json): Test is marked unavailable and keeps focus, during the check and after it.
  await tabTo(/^Test$/);
  await press('Enter', 'Test');
  const testButton = page.getByRole('button', { name: 'Test', exact: true });
  await expect(testButton).toHaveAttribute('aria-disabled', 'true');
  await heldOn(page, testButton, 'the check is out');
  await openGate(page, 'check');
  await expect(page.getByRole('status').filter({ hasText: READY })).toBeVisible();
  await expect(testButton).toHaveAttribute('aria-disabled', 'false');
  await expect(testButton).toBeFocused();

  // The look: arrows move the choice, and the page follows it.
  await tabTo(/^River at dawn$/);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'Lamplight' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'lamplight');
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('radio', { name: 'River at dawn' })).toBeChecked();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dawn');
  // The level, just made Independent by Yes, less help; then the glossary.
  await tabTo(/^Independent$/);
  await expect(page.getByRole('radio', { name: 'Independent' })).toBeChecked();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('radio', { name: 'Supported' })).toBeChecked();
  await tabTo(/^Follow my level$/);
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('radio', { name: 'On', exact: true })).toBeChecked();
  await expectFocusNotOnBody(page, 'the glossary choice');

  // Export: the link takes focus, and Enter on it downloads the file.
  await tabTo(/^Export everything$/);
  await press('Enter', 'Export everything');
  const link = page.getByRole('link', { name: /^technology-transactions-trainer-\d{4}-\d{2}-\d{2}\.json$/ });
  await expect(link).toBeFocused();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  const exported = readFileSync((await download.path())!);

  // Import: a file that is not an export is refused, and focus is back on Import.
  await tabTo(/^Import from a file$/);
  let [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  await chooser.setFiles(NOT_JSON);
  await expect(page.getByRole('alert').filter({ hasText: NOT_AN_EXPORT })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import from a file' })).toBeFocused();
  // The export itself: the confirm step takes focus on Cancel, and Escape cancels it.
  [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  await chooser.setFiles({ name: 'export.json', mimeType: 'application/json', buffer: exported });
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await press('Escape', 'the import confirmation');
  await expect(page.getByRole('button', { name: 'Import from a file' })).toBeFocused();
  // Again, confirmed this time with Replace everything. The file is read after the chooser returns, so the confirm step is drawn some
  // time later; on a loaded machine the walk once began before it was, from Import, and ran off the top of the page (Task 20, run 3's
  // focus loss, reproduced by the slow read below). The walk now waits for the confirm step to take focus, as a learner's next key would
  // land there. The read is slowed here so the wait is what keeps the walk on the page.
  await page.evaluate(() => {
    const w = window as unknown as { fileText?: typeof File.prototype.text };
    w.fileText = File.prototype.text;
    File.prototype.text = function (this: File) {
      return new Promise<string>((done) => setTimeout(() => void w.fileText!.call(this).then(done), 1500));
    };
  });
  [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
  await chooser.setFiles({ name: 'export.json', mimeType: 'application/json', buffer: exported });
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.evaluate(() => {
    File.prototype.text = (window as unknown as { fileText: typeof File.prototype.text }).fileText;
  });
  await tabTo(/^Replace everything$/, 'Shift+Tab');
  await press('Enter', 'Replace everything');
  await expect(page.getByRole('status').filter({ hasText: IMPORTED })).toBeVisible();

  // Erase: the confirm step takes focus on Cancel, and Escape cancels it; nothing is erased.
  await tabTo(/^Erase everything$/);
  await press('Enter', 'Erase everything');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await press('Escape', 'the erase confirmation');
  await expect(page.getByRole('button', { name: 'Erase everything' })).toBeFocused();

  // Change provider, the Mentor section's, by key: the provider screen opens on the provider in use with focus in its key box
  // (the one thing it asks for again), and its Cancel brings Settings back.
  await tabTo(/^Change provider$/, 'Shift+Tab');
  await press('Enter', 'Change provider');
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  await expect(page.getByLabel('Anthropic API key')).toBeFocused();
  await tabTo(/^Cancel$/);
  await press('Enter', 'Cancel on the provider screen');
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeFocused();

  await tabTo(/^Back$/);
  await press('Enter', 'Back');
  await expect(page.getByRole('heading', { name: HOME })).toBeFocused();
  expect((await storeRows(page)).sessions).toHaveLength(2);
  expect(await lostFocus()).toEqual([]);

  // Erase, confirmed by key: everything goes, and Welcome opens with focus on its heading.
  await tabTo(/^Settings$/, 'Shift+Tab');
  await press('Enter', 'Settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeFocused();
  await tabTo(/^Erase everything$/);
  await press('Enter', 'Erase everything');
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  // The confirm button, of the same name, is just before Cancel.
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Erase everything' })).toBeFocused();
  await press('Enter', 'the erase confirmation');
  // The agreement went with everything else (M4 Task 7): asked for again, by keyboard, then Welcome.
  await expect(agreement(page).locator('[data-terms-body]')).toBeFocused();
  await tabTo(/^I agree$/);
  await press('Enter', 'I agree');
  await expect(page.getByRole('heading', { name: 'Practice thinking through a deal, with a mentor beside you.' })).toBeFocused();
  expect((await storeRows(page)).sessions).toEqual([]);
  // And through the second visit to Settings and the erase, focus never rested on nothing either.
  expect(await lostFocus()).toEqual([]);
});

test("contrast: every text and background pair on M2's screens meets 4.5:1 in both themes and is in TEXT_PAIRS", async ({ page }) => {
  await withoutLessOrAsk(page);
  const { sweep, failures, unlisted, report } = contrastSweep(page);
  await useScript(page, 'm2-cover');

  // The provider screen, once a model is chosen: the call estimate.
  await page.goto('/');
  await agree(page);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /Practicing, new to tech deals/ }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  await page.getByText('Your own API key').click();
  await page.getByLabel('Anthropic API key').fill(FAKE_KEY);
  await page.getByRole('button', { name: 'Load models' }).click();
  await page.locator('label', { hasText: 'Scripted' }).click();
  await expect(page.getByText(ESTIMATE)).toBeVisible();
  await sweep('the provider screen with its call estimate');
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();

  // The first written session: the later question's reply in the margin, could-not-assess, then the struggling lines.
  await toDraftFrame(page);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await firstCoverStored(page);
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await coverToHome(page, {
    answer: ANSWER,
    late: LATE_QUESTION,
    retry: true,
    stop: async (where) =>
      sweep(
        ({ late: "the later question's reply", acknowledged: "point 1's read card", 'cannot-assess': 'the could-not-assess line', struggling: 'the struggling lines' } as Record<string, string>)[where] ?? where,
      ),
  });

  // The second: Home offers less help.
  await toSecondCover(page);
  await coverToHome(page, { answer: SECOND_ANSWER });
  await expect(page.getByText(OFFER_LESS)).toBeVisible();
  await sweep('Home with the offer of less help');

  // Settings: as it opens, then each line and step of its sections.
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText(ESTIMATE)).toBeVisible();
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await openGate(page, 'check');
  await expect(page.getByRole('status').filter({ hasText: READY })).toBeVisible();
  await sweep('Settings, with the test passed');
  await page.getByRole('button', { name: 'Export everything' }).click();
  await expect(page.getByRole('link', { name: /\.json$/ })).toBeVisible();
  await page.locator('input[data-import-file]').setInputFiles(NOT_JSON);
  await expect(page.getByRole('alert').filter({ hasText: NOT_AN_EXPORT })).toBeVisible();
  await sweep("Settings, with the export link and an import's refusal");
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /\.json$/ }).click()]);
  await page.locator('input[data-import-file]').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: readFileSync((await download.path())!) });
  await expect(page.getByRole('button', { name: 'Replace everything' })).toBeVisible();
  await sweep("Settings, Import's confirm step");
  await page.getByRole('button', { name: 'Replace everything' }).click();
  await expect(page.getByRole('status').filter({ hasText: IMPORTED })).toBeVisible();
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
  await sweep("Settings, Erase's confirm step and the import done");
  await page.getByRole('button', { name: 'Cancel' }).click();

  report();
  expect(failures).toEqual([]);
  expect(unlisted()).toEqual([]);
});

test("a non-lawyer's plain words and a term's meaning are reached by keyboard and read in both themes", async ({ page }) => {
  const { tabTo, press } = keyboardWalk(page);
  const { sweep, failures, unlisted, report } = contrastSweep(page);
  // The draws pinned (helpers.ts) and the seed's script named, so the scenario is the one whose topic card has glossed terms.
  await withoutLessOrAsk(page);
  await useScript(page, 'friday-signature');
  await page.goto('/');
  await agree(page);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /Not a lawyer/ }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await setUpProvider(page);
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(frameHeading(page)).toBeVisible();
  await expect(page.getByText('Scenario: Friday signature', { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'In plain words' })).toBeVisible();
  await sweep('Frame, with the plain words');

  // A glossed term: Tab reaches it, its meaning shows while it has focus, and Escape closes the meaning and leaves focus on it.
  const term = page.locator('[data-gloss]').first();
  const word = ((await term.textContent()) ?? '').trim();
  expect(word).not.toBe('');
  await tabTo(new RegExp(`^${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
  await expect(term).toBeFocused();
  const tip = page.getByRole('tooltip');
  await expect(tip).toBeVisible();
  await sweep("Frame, with a term's meaning open");
  await press('Escape', "a term's meaning");
  await expect(tip).toBeHidden();
  await expect(term).toBeFocused();

  report();
  expect(failures).toEqual([]);
  expect(unlisted()).toEqual([]);
});

/** From Frame of a written session to Home with every point shown and nothing answered: a session that leaned on being shown. */
async function shownToHome(page: Page, frameQuestion: RegExp) {
  await page.getByRole('button', { name: frameQuestion }).click();
  await page.getByRole('button', { name: "I'm ready" }).click();
  const first = page.getByRole('heading', { name: /^Analyze: Point 1 of \d$/ });
  await expect(first).toBeVisible();
  const total = Number(/of (\d)$/.exec((await first.innerText()).trim())![1]);
  for (let n = 1; n <= total; n++) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of ${total}` })).toBeVisible();
    await page.getByRole('button', { name: 'Show me' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
  }
  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  await page.getByLabel(/^Your reply to /).fill('Not yet. I would offer what our setup can keep, and say when the rest follows.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted written margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Your answer to the changed fact').fill('Then the promise matches what the setup already does.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted written variant note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
}

test('after two sessions that leaned on being shown, the raised line is read in both themes and Got it is reached by keyboard', async ({ page }) => {
  await withoutLessOrAsk(page);
  const { tabTo, press } = keyboardWalk(page);
  const { sweep, failures, unlisted, report } = contrastSweep(page);
  await useScript(page, 'written-session');
  await firstRunPractising(page);
  await toDraftFrame(page);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await firstCoverStored(page);
  await shownToHome(page, /Who keeps the servers running for this plan\?/);
  await expect(page.getByText(RAISED)).toHaveCount(0);
  await switchScript(page, 'written-second');
  await toDraftFrame(page, ': Pellmont Dairy', 'situation-2');
  await openGate(page, 'questions-2');
  await expect(draftLine(page)).toHaveText('');
  await shownToHome(page, /Who pays for the hosting behind this account\?/);

  await expect(page.getByText(RAISED)).toBeVisible();
  await sweep('Home with the raised line');
  await page.getByRole('heading', { name: HOME }).focus();
  await tabTo(/^Got it$/);
  await press('Enter', 'Got it');
  await expect(page.getByText(RAISED)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: HOME })).toBeFocused();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('radio', { name: 'Guided' })).toBeChecked();

  report();
  expect(failures).toEqual([]);
  expect(unlisted()).toEqual([]);
});
