// A scenario a model writes for the learner, and a situation the learner brings, each run end to end in a real browser
// against the scripted provider (e2e/scripts/written-session.json, written-questions-fail.json and own-session.json,
// chosen by name through the e2e build's hook). What this proves: the app's own screens, storage, on-device checks and
// engine, as a learner meets them, with the requests the app makes read back from the hook. What it does not: that a
// real model writes a usable scenario or reading, or that a real provider's code path works.
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  asWrittenBeforeContexts,
  confirmNotice,
  contrastSweep,
  draftLine,
  expectFocusNotOnBody,
  finishSession,
  finishWritten,
  firstRunPractising,
  firstRunToHome,
  frameHeading,
  frameWork,
  keyboardWalk,
  openGate,
  OWN_ANSWER,
  OWN_TEXT,
  OWN_TITLE,
  ownSessionFromReading,
  pasteOwn,
  sentCalls,
  startSession,
  settledDump,
  storageDump,
  storeRows,
  switchScript,
  titleEnding,
  toDraftFrame,
  useScript,
  withoutLessOrAsk,
} from './helpers';
import { rungsShown } from '../src/ui/session/read/rung-test-kit';

type Stored = { id: string; source?: string; title?: string };

// No spec here ends with an uncaught error on the page, whatever it asserted; and no request to any origin but the
// app's own leaves the machine: it is aborted by the route before it is sent, recorded, and fails the spec.
const pageErrors = new WeakMap<Page, string[]>();
const elsewhere = new WeakMap<Page, string[]>();

/**
 * Opens every read in a read-back table: the first closed row's button, until none is left. An open row's button is named Hide (M137),
 * so a list of the Show buttons taken once would shift under the clicks; each press is checked to have opened its read.
 */
async function openEveryRead(table: Locator) {
  const closed = table.getByRole('button', { name: /^Show the read for / });
  const total = await closed.count();
  expect(total).toBeGreaterThan(0);
  for (let i = 0; i < total; i++) await closed.first().click();
  await expect(closed).toHaveCount(0);
  await expect(table.getByRole('button', { name: /^Hide the read for / })).toHaveCount(total);
}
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
});
test.afterEach(({ page }) => {
  expect(pageErrors.get(page), 'uncaught errors on the page').toEqual([]);
  expect(elsewhere.get(page), 'requests to another origin (aborted before they were sent)').toEqual([]);
});
type SessionRow = { id: string; scenarioId: string; stage: string };

test('at a level with no seed the first scenario is written, and can be finished', async ({ page }) => {
  await withoutLessOrAsk(page);
  await useScript(page, 'written-session');
  await firstRunPractising(page);
  // Frame is on screen while the script still holds the questions, and nothing of the scenario is stored yet (toDraftFrame
  // compares the whole store with how it was before the press, at the waiting screen and on Frame).
  const before = await toDraftFrame(page);
  expect((await sentCalls(page)).map((c) => c.purpose)).toEqual(['generate_scenario', 'generate_point']);

  // Nothing on the page moves when the line empties: Frame's first control below it, at a desktop width and at 375 px.
  const first = page.getByRole('group', { name: 'Suggested questions' }).getByRole('button').first();
  await page.setViewportSize({ width: 1280, height: 900 });
  const wideBefore = await first.boundingBox();
  await page.setViewportSize({ width: 375, height: 812 });
  const narrowBefore = await first.boundingBox();
  // Still nothing stored, however long the questions take.
  expect(await settledDump(page), 'the store just before the questions are released').toBe(before);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  // Saved once the whole scenario passed: the written scenario and its session.
  await expect.poll(async () => (await storeRows(page)).sessions.length).toBe(1);
  expect(await first.boundingBox()).toEqual(narrowBefore);
  await page.setViewportSize({ width: 1280, height: 900 });
  expect(await first.boundingBox()).toEqual(wideBefore);
  expect(wideBefore).not.toEqual(narrowBefore);

  const stored = (await storeRows(page)).scenarios as Stored[];
  expect(stored).toHaveLength(1);
  expect(stored[0]).toMatchObject({ source: 'generated', title: expect.stringMatching(titleEnding('Halverston Mills')) });

  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page);
  const after = await storeRows(page);
  expect((after.sessions as SessionRow[]).map((s) => [s.scenarioId, s.stage])).toEqual([[stored[0].id, 'done']]);
  await page.reload();
  await expect(page.getByRole('list', { name: "Habits you've practiced" }).getByRole('listitem').first()).toBeVisible();
});

test('after the seed, the next scenario is written', async ({ page }) => {
  await withoutLessOrAsk(page);
  // New lawyer: Guided, whose reviewed scenario Home offers first.
  await firstRunToHome(page);
  await startSession(page);
  await finishSession(page);
  const seedSessions = (await storeRows(page)).sessions as SessionRow[];
  expect(seedSessions.map((s) => s.scenarioId)).toEqual(['friday-signature']);

  await switchScript(page, 'written-session');
  await toDraftFrame(page);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page);
  const rows = await storeRows(page);
  const written = (rows.scenarios as Stored[]).filter((s) => s.source === 'generated');
  expect(written).toHaveLength(1);
  expect((rows.sessions as SessionRow[]).map((s) => s.scenarioId).sort()).toEqual([written[0].id, 'friday-signature'].sort());
});

test('at a level with no seed, the second scenario is written too, saved, and is a different one', async ({ page }) => {
  await withoutLessOrAsk(page);
  // The production build offers no reviewed scenario at any level (src/ui/Home.production.test.ts), so a real learner's
  // first two scenarios are both written. Each provider replays its script from the start, so the second session's
  // script, with a second situation, is named before the second press.
  await useScript(page, 'written-session');
  await firstRunPractising(page);
  await toDraftFrame(page);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  // Pinned (Task 24, test side only): this flow was scripted before a look-alike could be built on a stored scenario. Its second
  // scenario is written for the habit practiced once on the first, which is now held from the store; with the first's context the
  // pair would be flipped (its first question and point order are the device's, not this script's). Taken back to before
  // contexts, as soon as it is stored and before Home reads it, the second is the contrast pair made before a flip existed.
  await expect.poll(async () => (await storeRows(page)).scenarios.length).toBe(1);
  await asWrittenBeforeContexts(page);
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page);

  await switchScript(page, 'written-second');
  // toDraftFrame: nothing of the second is stored until its questions are written.
  // Its gates have names of their own: a gate the first session opened stays open.
  await toDraftFrame(page, ': Pellmont Dairy', 'situation-2');
  await openGate(page, 'questions-2');
  await expect(draftLine(page)).toHaveText('');
  await page.getByRole('button', { name: /Who pays for the hosting behind this account\?/ }).click();
  await expect(page.getByText('Ashgrove pays a cloud host by usage, and the host raised its rates twice in the last two years.')).toBeVisible();
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page, {
    first: 'Who at our company would carry the cost if the price could never rise?',
    notAsked: null,
    answer: 'Ashgrove pays the cloud host by usage, so a freeze leaves us carrying every rise.',
  });

  const rows = await storeRows(page);
  const written = (rows.scenarios as Stored[]).filter((s) => s.source === 'generated');
  expect(written.map((s) => s.title)).toEqual(expect.arrayContaining([expect.stringMatching(titleEnding('Halverston Mills')), expect.stringMatching(titleEnding('Pellmont Dairy'))]));
  expect(written).toHaveLength(2);
  expect(written[0].id).not.toBe(written[1].id);
  const sessions = rows.sessions as SessionRow[];
  expect(sessions.map((x) => x.scenarioId).sort()).toEqual(written.map((x) => x.id).sort());
  expect(sessions.map((x) => x.stage)).toEqual(['done', 'done']);
});

type StoredScenario = Stored & {
  kind?: string;
  title?: string;
  company?: string;
  other_side?: string;
  ask: { name: string; role: string };
  context?: Record<string, string>;
  flipped?: { dimension: string; from: string; to: string };
  points: { habit: string; question: string; depth?: { statement: string } }[];
};
/** A look-alike's first question: the device's own (exact copy, Task 9). */
const CONTRAST_QUESTION = 'This looks like a situation you have worked through before. What is different here, and what does that change about how you would go at it?';

test('a written session, then the look-alike from Home, writes a scenario whose record holds the flip', async ({ page }) => {
  // Asserted: after a written session (draws pinned by withoutLessOrAsk), the look-alike from Home stores a contrast pair whose
  // context is the first scenario's with one fact turned, recorded in `flipped`, whose first point is the habit practiced once,
  // with depth, asking the device's question; and its situation prompt holds the earlier-scenario block and the line saying the
  // fact that differs is learned only by asking. Why these draws always give a flip is in the Task 24 report, not asserted here.
  await withoutLessOrAsk(page);
  await useScript(page, 'written-session');
  await firstRunPractising(page);
  await toDraftFrame(page);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page);
  const [first] = (await storeRows(page)).scenarios as StoredScenario[];
  expect(first.context).toBeDefined();
  expect(first.flipped).toBeUndefined();
  const practisedOnce = first.points[0].habit;

  // Home offers the look-alike as it does today, for the habit practiced once.
  await expect(page.getByRole('heading', { name: 'A look-alike is ready' })).toBeVisible();
  await expect(page.getByText(/^A case that calls on .+, where the usual answer may not hold\.$/)).toBeVisible();
  await switchScript(page, 'look-alike');
  await page.getByRole('button', { name: 'Try the look-alike' }).click();
  await expect(frameHeading(page)).toBeVisible();
  await expect.poll(async () => (await storeRows(page)).scenarios.length).toBe(2);

  const second = ((await storeRows(page)).scenarios as StoredScenario[]).find((x) => x.id !== first.id)!;
  expect(second).toMatchObject({ source: 'generated', kind: 'contrast_pair' });
  // The earlier situation with one fact turned, and nothing else.
  const flip = second.flipped!;
  expect(flip).toBeDefined();
  expect(flip.from).toBe(first.context![flip.dimension]);
  expect(flip.to).not.toBe(flip.from);
  expect(second.context).toEqual({ ...first.context, [flip.dimension]: flip.to });
  // Its first point is the habit practiced once, made a "do less" point by the flip, asking what is different.
  expect(second.points[0]).toMatchObject({ habit: practisedOnce, question: CONTRAST_QUESTION });
  expect(second.points[0].depth).toBeDefined();
  // The earlier scenario's cast is kept (the same company, other side and colleague), and the situation prompt holds the earlier
  // situation whole and the one circumstance that is different, told by a fact (Supported).
  expect([second.company, second.other_side, second.ask.name, second.ask.role]).toEqual([first.company, first.other_side, first.ask.name, first.ask.role]);
  // Its title is the earlier one's, marked as the second look (the lead's title C, M140).
  expect(second.title).toBe(`${first.title}, a second look`);
  const situationCalls = (await sentCalls(page)).filter((c) => c.purpose === 'generate_scenario');
  const last = situationCalls[situationCalls.length - 1].user;
  expect(last).toContain('Earlier situation, written in full:');
  expect(last).toContain('One circumstance is different now:');
  expect(last).toContain('The new circumstance is told by the "');
});

test('a learner who finishes Frame before the questions are written waits, then goes on', async ({ page }) => {
  await withoutLessOrAsk(page);
  await useScript(page, 'written-session');
  await firstRunPractising(page);
  const before = await toDraftFrame(page);
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  const waiting = page.getByRole('status').filter({ hasText: 'The mentor is still writing its questions.' });
  await expect(waiting).toBeVisible();
  await expect(waiting).toBeFocused();
  await expect(page.getByRole('button', { name: 'Go on' })).toHaveCount(0);
  expect(await settledDump(page), 'the store while the learner waits').toBe(before);
  await openGate(page, 'questions');
  await expect(page.getByText('The questions are ready.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Go on' })).toBeFocused();
  // Nothing advances by itself.
  await expect(page.getByRole('heading', { name: /^Analyze/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Go on' }).click();
  await finishWritten(page);
});

test('when the questions cannot be written, Try the questions again writes them on the same situation, and the Frame work is still there', async ({ page }) => {
  await withoutLessOrAsk(page);
  await useScript(page, 'written-questions-fail');
  await firstRunPractising(page);
  const before = await toDraftFrame(page);
  await frameWork(page);
  await openGate(page, 'questions');
  const alert = page.getByRole('alert').filter({ hasText: 'The mentor could not finish writing this scenario.' });
  await expect(alert).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try the questions again' })).toBeFocused();
  expect(await settledDump(page), 'the store once the questions failed').toBe(before);
  const situations = (await sentCalls(page)).filter((c) => c.purpose === 'generate_scenario');
  await page.getByRole('button', { name: 'Try the questions again' }).click();
  await expect(frameHeading(page)).toBeVisible();
  // The Frame work is as the learner left it: both questions and their replies.
  await expect(page.getByText('A hosting partner runs the servers, and its backup copies sit in a second region abroad.')).toBeVisible();
  await expect(page.getByText('The plan is worth about ninety thousand dollars a year for three years.')).toBeVisible();
  await expect(draftLine(page)).toHaveText('');
  // Written on the same situation: no second situation call.
  expect((await sentCalls(page)).filter((c) => c.purpose === 'generate_scenario')).toEqual(situations);
  const stored = (await storeRows(page)).scenarios as Stored[];
  expect(stored).toHaveLength(1);
  expect(stored[0].title).toMatch(titleEnding('Halverston Mills'));
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page);
});

test('an own scenario goes from paste to Reflect, and the text sent is the text as typed', async ({ page, context, baseURL }) => {
  const requests: string[] = [];
  context.on('request', (r) => requests.push(r.url()));
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  const before = requests.length;
  await pasteOwn(page);
  // Nothing is sent while the learner writes.
  expect(await sentCalls(page)).toEqual([]);
  const typed = await page.getByRole('textbox', { name: 'Your situation' }).inputValue();
  const changeAt = (await page.getByRole('button', { name: 'Change provider' }).boundingBox())!;
  const requestsBefore = requests.length;
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  const notice = page.getByRole('dialog', { name: 'Before you send this' });
  await expect(notice).toBeVisible();
  // With the notice open nothing behind it can be used: a click where Change provider sits changes nothing.
  await page.mouse.click(changeAt.x + changeAt.width / 2, changeAt.y + changeAt.height / 2);
  await expect(notice).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toHaveCount(0);
  // Focus stays in the notice: Tab from its last button returns to its first; a click on its text leaves focus inside it.
  await notice.getByRole('button', { name: 'Go back' }).focus();
  await page.keyboard.press('Tab');
  await expect(notice.getByRole('button', { name: 'Send', exact: true })).toBeFocused();
  await notice.getByText(/^Everything you enter here/).click();
  await expect.poll(() => notice.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Tab');
  expect(await notice.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  // Between Send on the screen and Send on the notice, nothing has gone: no call and no request.
  await page.waitForTimeout(200);
  expect(await sentCalls(page)).toEqual([]);
  expect(requests.slice(requestsBefore)).toEqual([]);
  await confirmNotice(page);

  // The reading's check loads its word list first (the paste screen no longer does), so the call comes a moment later.
  await expect.poll(async () => (await sentCalls(page)).length).toBeGreaterThan(0);
  const calls = await sentCalls(page);
  expect(calls[0].purpose).toBe('read_own');
  // Character for character: the request's text slot is exactly the text as typed.
  expect(calls[0].user).toBe(`SCENARIO\n${typed}`);
  await ownSessionFromReading(page);

  // Every request of the session: the reading, the plan, then the session's own calls.
  const all = await sentCalls(page);
  expect(all.map((c) => c.purpose)).toEqual(['read_own', 'plan_own', 'read_answer', 'acknowledge', 'draft_note', 'reflect_narrative', 'variant']);
  const own = ((await storeRows(page)).scenarios as { source: string; own: { text: string } }[]).find((s) => s.source === 'own')!;
  expect(own.own.text).toBe(typed);

  // The word list for checking the mentor's text came from the app's own origin, and nothing in the session went anywhere else.
  const session = requests.slice(before);
  const origin = new URL(baseURL!).origin;
  expect(session.filter((u) => u.includes('ttt-vocabulary')).map((u) => new URL(u).origin)).toEqual([origin]);
  expect([...new Set(session.map((u) => new URL(u).origin))]).toEqual([origin]);
});

test('an own session shows no rung from Analyze to the read-back, at 375 and 1280 wide, and nothing runs off the side', async ({ page }) => {
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  await pasteOwn(page);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  const stops: string[] = [];
  await ownSessionFromReading(page, async (where) => {
    stops.push(where);
    if (where === 'reflect') {
      // Every row's read in Reflect's table, opened.
      const table = page.getByRole('table', { name: 'Your session, read back' });
      await openEveryRead(table);
      await expect(page.getByRole('region', { name: /^The mentor's read for / })).toHaveCount(3);
      await expect(table.getByRole('columnheader')).toHaveText(['Habit', 'How it ended', 'In your words']);
    } else {
      // The point is closed and its read drawn, with the card's reasoning.
      const read = page.getByRole('region', { name: "The mentor's read" });
      await expect(read.getByRole('button', { name: 'The reasoning behind this question' })).toBeVisible();
    }
    for (const [width, height] of [[375, 812], [1280, 900]] as const) {
      await page.setViewportSize({ width, height });
      await expect(page.getByRole('list', { name: 'Where this answer sits for this habit' })).toHaveCount(0);
      expect(await page.evaluate(rungsShown), `${where} at ${width}`).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${where} at ${width}: nothing runs off the side`).toBe(true);
    }
  });
  expect(stops).toEqual(['analyse-1', 'analyse-2', 'analyse-3', 'reflect']);
});

/** A text at the 3,000-character limit, in invented words (the scripted reading restates what OWN_TEXT holds). */
const AT_LIMIT = `${OWN_TEXT} `.repeat(Math.ceil(3000 / OWN_TEXT.length) + 1).slice(0, 3000);

/** Home to the reading screen for `text`, sent through the notice. */
async function toReading(page: Page, text: string) {
  await page.getByRole('button', { name: 'Bring my own' }).click();
  await page.getByRole('textbox', { name: 'Your situation' }).fill(text);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
}

test("on the reading screen the learner's text sits beside the reading at 1280 wide and above it at 375, in a box that scrolls and shows it", async ({ page }) => {
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await toReading(page, AT_LIMIT);
  const own = page.getByRole('region', { name: 'Your text, as sent' });
  const reading = page.getByRole('region', { name: "The mentor's reading" });
  const rightButton = page.getByRole('button', { name: "That's right" });
  const notQuite = page.getByRole('button', { name: 'Not quite, let me fix it' });

  // What was sent is what is drawn, to the character.
  const sent = (await sentCalls(page))[0];
  expect(sent.purpose).toBe('read_own');
  expect(sent.user).toBe(`SCENARIO\n${AT_LIMIT}`);
  expect(await own.evaluate((e) => e.textContent)).toBe(AT_LIMIT);

  // 375 wide: stacked, the learner's text first, nothing runs off the side.
  const o = (await own.boundingBox())!;
  const r = (await reading.boundingBox())!;
  expect(o.y).toBeLessThan(r.y);
  expect(Math.abs(o.x - r.x)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  // The box is shorter than its content and scrolls; it is no taller than about 40% of the screen.
  const m = await own.evaluate((e) => ({ scroll: e.scrollHeight, client: e.clientHeight, overflowY: getComputedStyle(e).overflowY }));
  expect(m.scroll).toBeGreaterThan(m.client);
  expect(['auto', 'scroll']).toContain(m.overflowY);
  expect(o.height).toBeLessThanOrEqual(812 * 0.41);
  // The buttons are reached without scrolling through the whole text: the page is shorter than it would be with the text
  // drawn in full above the reading. (Scrolling a button into view proves nothing alone, so it is not asserted.)
  const pageHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(pageHeight).toBeLessThan(m.scroll + r.height + 200);

  // The cue that there is more below: drawn by the page, present before any scroll, with size and shown.
  const cue = page.locator('[data-cue="more-below"]');
  await expect(cue).toHaveCount(1);
  await expect(cue).toBeVisible();
  const cb = (await cue.boundingBox())!;
  expect(cb.width).toBeGreaterThan(20);
  expect(cb.height).toBeGreaterThan(10);
  // It sits on the box's bottom edge and takes no pointer input.
  expect(cb.y + cb.height).toBeLessThanOrEqual(o.y + o.height + 1);
  expect(cb.y + cb.height).toBeGreaterThan(o.y + o.height - 4);
  const shown = await cue.evaluate((e) => {
    const cs = getComputedStyle(e);
    return { display: cs.display, opacity: cs.opacity, image: cs.backgroundImage, events: cs.pointerEvents, transition: cs.transitionDuration, animation: cs.animationName, hidden: e.getAttribute('aria-hidden') };
  });
  expect(shown).toMatchObject({ display: 'block', opacity: '1', events: 'none', transition: '0s', animation: 'none', hidden: 'true' });
  expect(shown.image).toContain('linear-gradient');
  // In both looks it is a change of lightness at the edge, not only of hue.
  for (const look of ['dawn', 'lamplight']) {
    await page.evaluate((l) => document.documentElement.setAttribute('data-theme', l), look);
    await expect(cue).toBeVisible();
    const lum = await page.evaluate(() => {
      const probe = (v: string) => {
        const d = document.createElement('div');
        d.style.color = `var(${v})`;
        document.body.appendChild(d);
        const c = getComputedStyle(d).color.match(/\d+(\.\d+)?/g)!.slice(0, 3).map(Number);
        d.remove();
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      return Math.abs(probe('--ink') - probe('--margin'));
    });
    expect(lum, look).toBeGreaterThan(100);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(cue).toBeVisible();

  // The box takes the app's focus ring when reached by keyboard, as the browser computes it.
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(own).toBeFocused();
  const ring = await own.evaluate((e) => ({ style: getComputedStyle(e).outlineStyle, width: getComputedStyle(e).outlineWidth }));
  expect(ring).toEqual({ style: 'solid', width: '2px' });
  // Arrow keys scroll the focused box, and at its end the cue is gone; scrolled back up it returns.
  await page.keyboard.press('PageDown');
  await expect.poll(() => own.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await own.evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await expect(cue).toHaveCount(0);
  await own.evaluate((e) => { e.scrollTop = 0; });
  await expect(cue).toHaveCount(1);
  await expect(cue).toBeVisible();

  // 1280 wide: side by side in two equal columns, the learner's text on the left.
  await page.setViewportSize({ width: 1280, height: 800 });
  const o2 = (await own.boundingBox())!;
  const r2 = (await reading.boundingBox())!;
  expect(o2.x).toBeLessThan(r2.x);
  const ownHeading = (await page.getByRole('heading', { name: 'Your text, as sent' }).boundingBox())!;
  const readingHeading = (await page.getByRole('heading', { name: "The mentor's reading" }).boundingBox())!;
  expect(Math.abs(ownHeading.y - readingHeading.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(o2.width - r2.width)).toBeLessThanOrEqual(1);
  expect(o2.height).toBeLessThanOrEqual(800 * 0.61);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(await own.evaluate((e) => e.textContent)).toBe(AT_LIMIT);
  // The two buttons sit below both.
  const b1 = (await rightButton.boundingBox())!;
  expect(b1.y).toBeGreaterThan(Math.max(o2.y + o2.height, r2.y + r2.height) - 1);
});

test('a short text fits its box and shows no cue that there is more below', async ({ page }) => {
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await toReading(page, OWN_TEXT);
  const own = page.getByRole('region', { name: 'Your text, as sent' });
  await expect(own).toBeVisible();
  expect(await own.evaluate((e) => e.scrollHeight <= e.clientHeight + 1)).toBe(true);
  await expect(page.locator('[data-cue="more-below"]')).toHaveCount(0);
});

test('an own scenario can be deleted from Home: Keep it keeps it, Delete this scenario removes it and what was quoted from it', async ({ page }) => {
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  await pasteOwn(page);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  await ownSessionFromReading(page);
  const practiced = page.getByRole('list', { name: "Habits you've practiced" }).getByRole('listitem');
  const mapBefore = await practiced.allTextContents();
  expect(mapBefore.length).toBeGreaterThan(0);
  const before = await storeRows(page);
  const own = (before.scenarios as Stored[]).find((s) => s.source === 'own')!;
  expect(JSON.stringify(before.habits)).toContain('support and finance would carry the refund');

  const row = page.getByRole('list', { name: 'Your own scenarios' }).getByRole('listitem').filter({ hasText: OWN_TITLE });
  const dumpBefore = await settledDump(page);
  await row.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('This removes the scenario, its sessions and the words you wrote in them from this browser. It cannot be undone.')).toBeVisible();
  await expect(row.getByRole('button', { name: 'Keep it' })).toBeFocused();
  await row.getByRole('button', { name: 'Keep it' }).click();
  await expect(row.getByRole('button', { name: 'Delete' })).toBeFocused();
  expect(await settledDump(page), 'the store after Keep it').toBe(dumpBefore);

  await row.getByRole('button', { name: 'Delete' }).click();
  await row.getByRole('button', { name: 'Delete this scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Your own scenarios' })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await expect(page.getByText(OWN_TITLE)).toHaveCount(0);
  const after = await storeRows(page);
  expect((after.scenarios as Stored[]).map((s) => s.id)).not.toContain(own.id);
  expect((after.sessions as SessionRow[]).filter((s) => s.scenarioId === own.id)).toEqual([]);
  // The map keeps the session's evidence (the habit moved), with no word of the learner's left in it.
  const evidence = (after.habits as { evidence: { scenarioId: string; quote: string }[] }[]).flatMap((h) => h.evidence).filter((e) => e.scenarioId === own.id);
  expect(evidence.length).toBeGreaterThan(0);
  expect(evidence.map((e) => e.quote)).toEqual(evidence.map(() => ''));
  expect(await storageDump(page)).not.toContain('support and finance would carry the refund');
  // The habit map still shows what the session moved.
  await expect(practiced).toHaveText(mapBefore);
});

test('an own session is finished, opened from Home and read: every section is there, no model call is made after the session\'s last one, no request goes to another origin, the store is unchanged until Delete, and Delete from the view removes it, at 375 and 1280 wide', async ({ page, context, baseURL }) => {
  const requests: string[] = [];
  context.on('request', (r) => requests.push(r.url()));
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  await pasteOwn(page);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  await ownSessionFromReading(page);
  const callsAtEnd = (await sentCalls(page)).length;
  const own = ((await storeRows(page)).scenarios as Stored[]).find((s) => s.source === 'own')!;
  const dump = await settledDump(page);
  const requestsAtEnd = requests.length;

  const row = page.getByRole('list', { name: 'Your own scenarios' }).getByRole('listitem').filter({ hasText: OWN_TITLE });
  await row.getByRole('button', { name: `Open ${OWN_TITLE}` }).click();
  await expect(page.getByRole('heading', { name: `Scenario: ${OWN_TITLE}` })).toBeVisible();
  await expect(page.getByText('Finished session, shown as it ended. Nothing here is sent.')).toBeVisible();
  // Every section of what the session ended with.
  for (const name of [
    'Your text, as sent', "The mentor's reading", 'What the mentor reads in your text', 'Questions you raised', 'To find out',
    'Questions an experienced counsel would ask', 'Your advice', 'A hypothetical, proposed by the AI mentor', 'Your reply to the hypothetical',
  ]) {
    await expect(page.getByRole('region', { name }), name).toHaveCount(1);
  }
  await expect(page.getByRole('region', { name: 'Your text, as sent' })).toContainText(OWN_TEXT.slice(0, 40));
  await expect(page.getByText('Not yet. I need to know what the order form promised before we offer anything back.')).toBeVisible();
  await expect(page.getByText(/Scripted own margin note/)).toBeVisible();
  await expect(page.getByText('Then the open invoices become part of what we negotiate.')).toBeVisible();
  await expect(page.getByText(/Scripted own hypothetical note/)).toBeVisible();
  await expect(page.getByText(/^Scripted own narrative: /)).toBeVisible();
  const table = page.getByRole('table', { name: 'Your session, read back' });
  await openEveryRead(table);
  await expect(page.getByRole('region', { name: /^The mentor's read for / })).toHaveCount(3);
  // Nothing to type into or send.
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(Send|Save|Continue|Done for now)/ })).toHaveCount(0);
  for (const [width, height] of [[375, 812], [1280, 900]] as const) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(rungsShown), `at ${width}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `at ${width}: nothing runs off the side`).toBe(true);
  }
  // Opening and reading made no model call and no request of any kind but the app's own (the cards, same origin); nothing was written.
  expect((await sentCalls(page)).length, 'no model call after the last one').toBe(callsAtEnd);
  const origin = new URL(baseURL!).origin;
  expect([...new Set(requests.slice(requestsAtEnd).map((u) => new URL(u).origin))].filter((o) => o !== origin)).toEqual([]);
  expect(await settledDump(page), 'the store after reading').toBe(dump);

  // Back is Home, with focus on that row's Open, and the store is as it was.
  await page.getByRole('button', { name: 'Back to Home' }).click();
  await expect(page.getByRole('heading', { name: 'Your own scenarios' })).toBeVisible();
  await expect(row.getByRole('button', { name: `Open ${OWN_TITLE}` })).toBeFocused();
  expect(await settledDump(page), 'the store after Back').toBe(dump);

  // Delete from the view removes it.
  await row.getByRole('button', { name: `Open ${OWN_TITLE}` }).click();
  await expect(page.getByRole('heading', { name: `Scenario: ${OWN_TITLE}` })).toBeVisible();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.getByRole('button', { name: 'Delete this scenario' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your own scenarios' })).toHaveCount(0);
  await expect(page.getByText(OWN_TITLE)).toHaveCount(0);
  const after = await storeRows(page);
  expect((after.scenarios as Stored[]).map((s) => s.id)).not.toContain(own.id);
  expect((after.sessions as SessionRow[]).filter((s) => s.scenarioId === own.id)).toEqual([]);
  expect((await sentCalls(page)).length).toBe(callsAtEnd);
});

test('a written session and an own session can be completed with the keyboard, and focus never rests on nothing', async ({ page }) => {
  await withoutLessOrAsk(page);
  const { tabTo, press, typeInto, watchFocus, lostFocus } = keyboardWalk(page);

  await useScript(page, 'written-session');
  await firstRunPractising(page);
  // Between the checks, too: every frame, focus is on something (a screen that waits included).
  await watchFocus();

  // A written session.
  await tabTo(/^Give me a scenario$/);
  await press('Enter', 'Give me a scenario');
  await expect(page.getByRole('heading', { name: 'Writing a scenario for you…' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await openGate(page, 'situation');
  await expect(frameHeading(page)).toBeVisible();
  await expectFocusNotOnBody(page, 'Frame opening on the draft');
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await expectFocusNotOnBody(page, 'the questions being ready');
  await tabTo(/Who keeps the servers running for this plan\?/);
  await press('Enter', 'a suggested question');
  await expect(page.getByText('A hosting partner runs the servers, and its backup copies sit in a second region abroad.')).toBeVisible();
  await expectFocusNotOnBody(page, 'the reply to a suggested question');
  await typeInto(/^Your own question$/, 'What is this order worth to us?');
  await press('Enter', 'the own question');
  await expect(page.getByText('The plan is worth about ninety thousand dollars a year for three years.')).toBeVisible();
  await expectFocusNotOnBody(page, 'the reply to an own question');
  await tabTo(/^I'm ready$/);
  await press('Enter', "I'm ready");
  await expect(page.getByRole('heading', { name: /^Analyze: Point 1 of \d$/ })).toBeVisible();
  const total = Number(/of (\d)$/.exec((await page.getByRole('heading', { name: /^Analyze: Point 1 of \d$/ }).innerText()).trim())![1]);
  await typeInto(/^Your answer$/, 'Before we agree, the hosting partner keeps the servers, so it has to agree too.');
  await tabTo(/^Send$/);
  await press('Enter', 'Send');
  await expect(page.getByText(/Scripted written acknowledgement/)).toBeVisible();
  await expectFocusNotOnBody(page, 'the acknowledgement');
  await tabTo(/^Next$/, 'Shift+Tab');
  await press('Enter', 'Next');
  for (let n = 2; n <= total; n++) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of ${total}` })).toBeVisible();
    await tabTo(/^Show me$/);
    await press('Enter', 'Show me');
    await tabTo(/^Next$/, 'Shift+Tab');
    await press('Enter', 'Next');
  }
  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  await typeInto(/^Your reply to /, 'Not yet. I would promise the main copies now and the backups by a set date.');
  await expect(page.getByTestId('advise-count')).toHaveText('2 sentences');
  await expect(page.getByText('This has run long.')).toHaveCount(0);
  // Four more sentences make six: the line appears, and the reply is still sent as written.
  await page.keyboard.type(' That keeps the date. It names the owner. It costs little. It is easy to explain.');
  await expect(page.getByTestId('advise-count')).toHaveText('6 sentences');
  await expect(page.getByText('This has run long. Lead with the answer; a reply like this is usually five sentences or fewer.')).toBeVisible();
  await tabTo(/^Send$/);
  await press('Enter', 'Send on Advise');
  await expect(page.getByText(/Scripted written margin note/)).toBeVisible();
  await expectFocusNotOnBody(page, 'the margin note');
  await tabTo(/^Continue$/);
  await press('Enter', 'Continue');
  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await typeInto(/^Your answer to the changed fact$/, 'Then the promise matches what the setup already does.');
  await tabTo(/^Send$/);
  await press('Enter', 'Send on Reflect');
  await expect(page.getByText(/Scripted written variant note/)).toBeVisible();
  await expectFocusNotOnBody(page, 'the variant note');
  await tabTo(/^Done for now$/);
  await press('Enter', 'Done for now');
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeFocused();

  // An own session, the reading and the planning held by the script so their waiting screens are on screen.
  await switchScript(page, 'waits');
  await tabTo(/^Bring my own$/);
  await press('Enter', 'Bring my own');
  await expect(page.getByRole('heading', { name: 'Bring your own' })).toBeFocused();
  await typeInto(/^Your situation$/, OWN_TEXT);
  await tabTo(/^Send to the mentor$/);
  await press('Enter', 'Send to the mentor');
  await tabTo(/^Send$/);
  await press('Enter', 'Send on the notice');
  await expect(page.getByText('The mentor is reading…')).toBeVisible();
  await expectFocusNotOnBody(page, 'the reading wait');
  await openGate(page, 'reading');
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
  await expectFocusNotOnBody(page, 'the reading');
  await tabTo(/^That's right$/);
  await press('Enter', "That's right");
  await expect(page.getByText('The mentor is reading…')).toBeVisible();
  await expectFocusNotOnBody(page, 'the planning wait');
  await openGate(page, 'planning');
  await expect(frameHeading(page)).toBeVisible();
  await expectFocusNotOnBody(page, 'Frame on the own scenario');
  await typeInto(/^Your question$/, 'What exactly did the order form promise?');
  await typeInto(/^What you know$/, 'It lists three features and no uptime figure.');
  await tabTo(/^Save what I know$/);
  await press('Enter', 'Save what I know');
  await expect(page.getByRole('log', { name: 'Your questions' }).getByText('It lists three features and no uptime figure.')).toBeVisible();
  await typeInto(/^Your question$/, 'When did the reseller first complain?', 'Shift+Tab');
  await tabTo(/^I'd need to find out$/);
  await press('Enter', "I'd need to find out");
  await expect(page.getByRole('log', { name: 'Your questions' }).getByText('To find out')).toBeVisible();
  await tabTo(/^I'm ready$/);
  await press('Enter', "I'm ready on the own Frame");
  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await typeInto(/^Your answer$/, OWN_ANSWER);
  await tabTo(/^Send$/);
  await press('Enter', 'Send on the own Analyze');
  await expect(page.getByRole('region', { name: 'Where it showed' })).toContainText('Scripted own acknowledgement');
  await expectFocusNotOnBody(page, 'the own acknowledgement');
  await tabTo(/^Next$/, 'Shift+Tab');
  await press('Enter', 'Next');
  for (const n of [2, 3]) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of 3` })).toBeVisible();
    await tabTo(/^Show me$/);
    await press('Enter', 'Show me');
    await tabTo(/^Next$/, 'Shift+Tab');
    await press('Enter', 'Next');
  }
  await expect(page.getByRole('heading', { name: 'Advise: write your advice' })).toBeVisible();
  await tabTo(/^A business colleague$/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expectFocusNotOnBody(page, 'the audience choice');
  await expect(page.getByRole('radio', { name: 'A client' })).toBeChecked();
  await typeInto(/^Your advice$/, 'Not yet. I need to know what the order form promised before we offer anything back.');
  await tabTo(/^Send$/);
  await press('Enter', 'Send on the own Advise');
  await expect(page.getByText(/Scripted own margin note/)).toBeVisible();
  await expectFocusNotOnBody(page, 'the own margin note');
  await tabTo(/^Continue$/);
  await press('Enter', 'Continue');
  await expect(page.getByRole('heading', { name: 'Questions you raised' })).toBeVisible();
  await typeInto(/^Your reply to the hypothetical$/, 'Then the open invoices become part of what we negotiate.');
  await tabTo(/^Send$/);
  await press('Enter', 'Send on the own Reflect');
  await expect(page.getByText(/Scripted own hypothetical note/)).toBeVisible();
  await expectFocusNotOnBody(page, 'the hypothetical note');
  await tabTo(/^Done for now$/);
  await press('Enter', 'Done for now');
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeFocused();
  await expect(page.getByRole('list', { name: 'Your own scenarios' })).toContainText(OWN_TITLE);
  expect(await lostFocus()).toEqual([]);
});

/** What moves on the page: every running animation or transition, and every element with an animation set. */
async function motionOnPage(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out = document.getAnimations().map((a) => `running: ${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.constructor.name}`);
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const cs = getComputedStyle(el);
      if (cs.animationName !== 'none') out.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class'))}: animation ${cs.animationName}`);
      if (cs.transitionDuration.split(',').some((d) => parseFloat(d) > 0)) {
        out.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute('class'))}: transition ${cs.transitionProperty} ${cs.transitionDuration}`);
      }
    }
    return out;
  });
}

test('under reduced motion the waiting screens do not animate', async ({ page }) => {
  await withoutLessOrAsk(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await useScript(page, 'waits');
  await firstRunPractising(page);
  const still = async (what: string) => expect(await motionOnPage(page), what).toEqual([]);

  // The waiting screen, while the situation is written.
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Writing a scenario for you…' })).toBeVisible();
  await still('the waiting screen');
  // Frame on the draft, with the drafting line.
  await openGate(page, 'situation');
  await expect(draftLine(page)).toHaveText('The mentor is still writing its questions for this scenario. Your work here is saved once they are ready.');
  await still('the drafting line');
  // State A: Frame finished first.
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByText('The mentor is still writing its questions.', { exact: true })).toBeVisible();
  await still('the waiting region (state A)');
  // State B: the questions could not be written.
  await openGate(page, 'questions');
  await expect(page.getByRole('alert').filter({ hasText: 'The mentor could not finish writing this scenario.' })).toBeVisible();
  await still('the alert (state B)');
  await page.getByRole('button', { name: 'Back to Home' }).click();

  // The reading wait, then the planning wait, of an own scenario.
  await pasteOwn(page);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  await expect(page.getByText('The mentor is reading…')).toBeVisible();
  await still('the reading wait');
  await openGate(page, 'reading');
  await page.getByRole('button', { name: "That's right" }).click();
  await expect(page.getByText('The mentor is reading…')).toBeVisible();
  await expect.poll(async () => (await sentCalls(page)).at(-1)!.purpose).toBe('plan_own');
  await still('the planning wait');
  await openGate(page, 'planning');
  await expect(frameHeading(page)).toBeVisible();
});

// ---- Contrast, as the browser draws it (helpers.ts: contrastSweep) ----

test('contrast: every text and background pair on the written, waiting and own screens meets 4.5:1 in both themes and is in TEXT_PAIRS', async ({ page }) => {
  await withoutLessOrAsk(page);
  const { sweep, failures, unlisted, report } = contrastSweep(page);

  await useScript(page, 'waits');
  await firstRunPractising(page);
  await sweep('Home');
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Writing a scenario for you…' })).toBeVisible();
  await sweep('the waiting screen');
  await openGate(page, 'situation');
  await expect(draftLine(page)).not.toHaveText('');
  await sweep('Frame on a draft');
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByText('The mentor is still writing its questions.', { exact: true })).toBeVisible();
  await sweep('the waiting region');
  await openGate(page, 'questions');
  await expect(page.getByRole('alert').filter({ hasText: 'The mentor could not finish writing this scenario.' })).toBeVisible();
  await sweep('the drafting failure');
  await page.getByRole('button', { name: 'Back to Home' }).click();

  await pasteOwn(page);
  await sweep('the paste screen');
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  await expect(page.getByText('The mentor is reading…')).toBeVisible();
  await sweep('the reading wait');
  await openGate(page, 'reading');
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
  await sweep('the reading');
  await page.getByRole('button', { name: "That's right" }).click();
  await expect(page.getByText('The mentor is reading…')).toBeVisible();
  await sweep('the planning wait');
  await openGate(page, 'planning');
  await expect(frameHeading(page)).toBeVisible();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What exactly did the order form promise?');
  await page.getByRole('textbox', { name: 'What you know' }).fill('It lists three features.');
  await page.getByRole('button', { name: 'Save what I know' }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('When did the reseller first complain?');
  await page.getByRole('button', { name: "I'd need to find out" }).click();
  await sweep('the own Frame');
  await page.getByRole('button', { name: "I'm ready" }).click();
  await page.getByLabel('Your answer', { exact: true }).fill(OWN_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Where it showed' })).toBeVisible();
  await sweep('the own read card');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Show me' }).click();
  await sweep('the own reveal');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Advise: write your advice' })).toBeVisible();
  await sweep('the own Advise');
  await page.getByRole('textbox', { name: 'Your advice' }).fill('Not yet. I need to know what the order form promised.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted own margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/^Scripted own narrative: /)).toBeVisible();
  await page.getByRole('textbox', { name: 'Your reply to the hypothetical' }).fill('Then the open invoices matter.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted own hypothetical note/)).toBeVisible();
  await sweep('the own Reflect');
  await page.getByRole('button', { name: 'Done for now' }).click();
  const row = page.getByRole('list', { name: 'Your own scenarios' }).getByRole('listitem').filter({ hasText: OWN_TITLE });
  await row.getByRole('button', { name: 'Delete' }).click();
  await expect(row.getByRole('button', { name: 'Keep it' })).toBeVisible();
  await sweep("Home's own scenarios and the Delete confirmation");

  report();
  expect(failures).toEqual([]);
  expect(unlisted()).toEqual([]);
});

test('fast typing on the paste screen keeps every character', async ({ page }) => {
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'Bring my own' }).click();
  const box = page.getByRole('textbox', { name: 'Your situation' });
  // As fast as the browser takes keys: faster than a person types, as fast as a text expander or dictation tool.
  for (let i = 0; i < 4; i++) {
    await box.focus();
    await box.press('ControlOrMeta+a');
    await box.press('Backspace');
    await page.keyboard.type(OWN_TEXT);
    await expect(box).toHaveValue(OWN_TEXT);
  }
});
