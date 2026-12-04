// M3 end to end (Task 14) on the end-to-end build: the habit map (list and flat), a place's panel, teach-back, Past sessions and a
// finished view, the replay, the explainer and the about page, an own scenario with the topic card its reading names, and the
// device's other-script check, each against the scripted provider (e2e/scripts/*.json, chosen by name through the build's hook).
// What this proves: the app's own screens, storage and checks as a learner meets them, with what was sent read back from the hook.
// What it does not: that a real model writes a usable case, reading or reply. The frozen test content has no general layer and no
// topic that names a habit, so the topic reached from the general layer is e2e-prod/map.spec.ts's, on the real layout.
//
// Already covered elsewhere, and not repeated here: the map at 1280 and 375 px, its 3D view and its chunks (map3d.spec.ts,
// e2e-prod/map.spec.ts); a finished session opened offline (e2e-prod/offline.spec.ts); the explainer from Welcome
// (e2e-prod/explain.spec.ts); the about page, the map, a panel and the explainer reaching no other host (privacy.spec.ts).
import { expect, test, type Page } from '@playwright/test';
import { OTHER_SCRIPT_PROBLEM } from '../src/engine/script-check';
import { requireDrivable } from '../e2e-prod/helpers';
import {
  confirmNotice,
  contrastSweep,
  finishSession,
  finishWritten,
  firstRunPractising,
  firstRunToHome,
  frameWork,
  keyboardWalk,
  tabKeyFor,
  nextPoint,
  openGate,
  OWN_TITLE,
  ownSessionFromReading,
  pasteOwn,
  pointOneToReveal,
  finishFromPointTwo,
  putFinishedSessions,
  putHabits,
  recordStoreWrites,
  seenText,
  storeWrites,
  sentCalls,
  startSession,
  storageDump,
  storeRows,
  switchScript,
  toDraftFrame,
  draftLine,
  UNAIDED_ANSWER,
  useScript,
  watchForText,
  withoutLessOrAsk,
} from './helpers';

const HOME = 'What would you like to work on?';
const SEE_MAP = 'See your habit map';
const MAP_HEADING = 'Your habit map';
const EXPLAINER = 'How the mentor was built';
const REPLAY_HEADING = 'What the mentor did';
const REPLAY_LINK = 'See what the mentor chose, on the map';
const REPLAY_LEAD = 'The mentor chose these habits for this session, in this order:';
const REPLAY_OWN = 'The reasons here were written by an AI model from your text.';
const TEACH_OFFER = 'Teach it back';
const TEACH_SEND = 'Send to the first-year';
const TEACH_CREDITED = "Taught back. Your explanation covered when to use it and when not, and your answer took up the first-year's question.";
const TEACH_LEAVE = 'Back to the map';
const OWN_TOPIC_LINE = 'From the topic card Liability caps.';
const PAST = 'Past sessions';
/** other-script.json's clean acknowledgement, as it is kept with the point. */
const CLEAN_ACK = 'Scripted acknowledgement one: you tied the date to the quarter end, which is where Friday comes from.';
const HABIT = 'Why now';

/** Words of the learner's own: no run of eight words is the card's (TEACH_BACK.cardRun), and each scripted quote is found in them. */
const EXPLANATION =
  'I use it when a client pushes a signing date at me: I ask what the date hangs on and what a slip would cost us. I leave it alone when a court or a statute fixes the date, because then nothing can move.';
const ANSWER = 'I would still ask, but only to confirm the bylaws really fix the date before I tell sales it cannot move.';
const FIRST_YEAR_QUESTION = 'Would you still ask what the March date hangs on before you tell sales it cannot move?';

/**
 * A habit the learner has practised on two scenarios: Repeated, so teach-back is offered. Its evidence points at two finished
 * sessions on the frozen scenarios, put in the store with it, so every evidence row names a session that exists (and opens it).
 */
const SEEDED = [
  { id: 'm3-seeded-1', scenarioId: 'friday-signature', title: 'Friday signature', points: 3, daysAgo: 2, quote: 'The quarter end is what fixes Friday.' },
  { id: 'm3-seeded-2', scenarioId: 'uptime-promise', title: 'The uptime promise', points: 1, daysAgo: 1, quote: 'The renewal date is what drives the ask.' },
] as const;
async function seedRepeated(page: Page, habit: string) {
  const day = 24 * 60 * 60 * 1000;
  const sessions = SEEDED.map((s) => ({ id: s.id, scenarioId: s.scenarioId, points: s.points, at: Date.now() - s.daysAgo * day, quote: s.quote }));
  await putFinishedSessions(page, sessions);
  await putHabits(page, [
    {
      habit,
      state: 'repeated',
      evidence: sessions.map((s) => ({ sessionId: s.id, scenarioId: s.scenarioId, at: s.at, outcome: 'unaided', help: [], quote: s.quote })),
    },
  ]);
}

// No spec here ends with an uncaught error on the page, and no request leaves for another origin: it is aborted before it is sent,
// recorded, and fails the spec.
const pageErrors = new WeakMap<Page, string[]>();
const elsewhere = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, context, baseURL, browserName }) => {
  // In WebKit (the webkit project runs this file) a locked screen takes no click: the spec is skipped, saying so, never passed.
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (e) => errors.push(e.message));
  const attempted: string[] = [];
  elsewhere.set(page, attempted);
  const own = new URL(baseURL!).origin;
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own || url.startsWith('about:')) return route.continue();
    attempted.push(url);
    return route.abort('blockedbyclient');
  });
});
test.afterEach(({ page }) => {
  // A spec skipped in beforeEach (WebKit on a locked screen) set nothing up: it stays a skip, never a failure and never a pass.
  if (test.info().status === 'skipped') return;
  expect(pageErrors.get(page), 'uncaught errors on the page').toEqual([]);
  expect(elsewhere.get(page), 'requests to another origin (aborted before they were sent)').toEqual([]);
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
      .map((e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? `.${e.className.split(' ').slice(0, 3).join('.')}` : ''} "${(e.textContent ?? '').trim().slice(0, 40)}" right ${Math.round(e.getBoundingClientRect().right)}`);
  });
/**
 * Every box of its own that scrolls sideways: an element whose computed overflow-x is auto or scroll and whose content is wider than it.
 * A fixed panel that scrolls in itself never widens the page, so the page's own scroll width cannot see it overflow; this does. The
 * flat map's frame is left out: its drawing scrolls inside it both ways by design (the design session's ruling (a); e2e-prod/map.spec.ts).
 */
const boxesScrollingSideways = (page: Page) =>
  page.evaluate(() =>
    Array.from(document.querySelectorAll('body, body *'))
      .filter((e) => !e.hasAttribute('data-map-frame') && ['auto', 'scroll'].includes(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth)
      .map((e) => `${e.tagName.toLowerCase()}${e.getAttribute('role') ? `[role=${e.getAttribute('role')}]` : ''} scrolls ${e.scrollWidth - e.clientWidth} px sideways`),
  );
const noSideways = async (page: Page, where: string) => {
  expect(await sideways(page), `${where}: ${(await pastTheEdge(page)).join('; ')}`).toBeLessThanOrEqual(0);
  expect(await boxesScrollingSideways(page), where).toEqual([]);
};
/**
 * On the replay screen, its heading focused: the first Tab lands on Back (one Back, at the top, before the replay), and Enter on it
 * leaves for the opener. Returns once Back has been pressed.
 */
async function leaveReplayByKeyboard(page: Page, browserName: string) {
  await expect(page.getByRole('heading', { name: REPLAY_HEADING })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toHaveCount(1);
  await page.keyboard.press(tabKeyFor(browserName));
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: REPLAY_HEADING })).toHaveCount(0);
}
const mapList = (page: Page) => page.getByTestId('map-list');

/** Home to the map, shown as its list (the list is one press away in every first view). */
async function mapAsList(page: Page) {
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
  const list = page.getByRole('button', { name: 'List', exact: true });
  if ((await list.getAttribute('aria-pressed')) !== 'true') await list.click();
  await expect(mapList(page)).toBeVisible();
}

/** From the teach-back screen's box to its reading, by pointer: the explanation sent, the first-year's case, the answer sent. */
async function teachBackByPointer(page: Page) {
  await page.getByRole('textbox', { name: /^Explain Why now to a first-year/ }).fill(EXPLANATION);
  await page.getByRole('button', { name: TEACH_SEND }).click();
  await expect(page.getByText(FIRST_YEAR_QUESTION)).toBeVisible();
  await page.getByRole('textbox', { name: 'Your answer' }).fill(ANSWER);
  await page.getByRole('button', { name: 'Send your answer' }).click();
  await expect(page.getByRole('region', { name: TEACH_CREDITED })).toBeVisible();
  await expect(page.getByRole('button', { name: TEACH_LEAVE })).toBeEnabled();
}

test("a session finished, then the map shows the habit Practiced with the session's quote", async ({ page }) => {
  await withoutLessOrAsk(page);
  await firstRunToHome(page);
  await startSession(page);
  await finishSession(page);
  await mapAsList(page);
  // Point 2 was answered with no help: its habit is Practiced, in the list and on the flat map alike.
  const card = mapList(page).getByRole('button', { name: `${HABIT}, Practiced` });
  await expect(card).toBeVisible();
  await card.click();
  const panel = page.getByRole('dialog', { name: HABIT });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('heading', { name: HABIT })).toBeFocused();
  await expect(panel.getByText('Practiced', { exact: true })).toBeVisible();
  // One evidence row: the session's scenario by its title, and the learner's own words as typed, in quotation marks.
  const rows = panel.getByRole('list', { name: 'Your evidence' }).getByRole('listitem');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('Friday signature');
  await expect(rows.first().locator('q')).toHaveText(UNAIDED_ANSWER);
  // Practiced is not Repeated: the offer waits, and says so.
  await expect(panel.getByRole('button', { name: TEACH_OFFER })).toHaveCount(0);
  await expect(panel.getByText('Teach-back opens once this habit is Repeated.')).toBeVisible();
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(card).toBeFocused();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.getByRole('group', { name: /^Habit map:/ }).locator(`[aria-label="${HABIT}, Practiced"]`)).toHaveCount(1);
});

test('a reply with a letter from another script is asked for again, the clean reply shows, and the letter is never on screen', async ({ page }) => {
  await withoutLessOrAsk(page);
  await watchForText(page, '팀');
  // The refused reply's first sentence, which streams before the letter: seen by the same watch, so the watch is shown to see text.
  await watchForText(page, 'acknowledgement held back');
  await recordStoreWrites(page);
  await useScript(page, 'other-script');
  await firstRunToHome(page);
  await startSession(page);
  await pointOneToReveal(page);
  await nextPoint(page);
  await page.getByLabel('Your answer', { exact: true }).fill(UNAIDED_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  // The re-ask's reply, checked and kept, is what shows; nothing of the refused one stays.
  await expect(page.getByText(/^Scripted acknowledgement one: /)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  await expect(page.getByText(/held back/)).toHaveCount(0);
  // Asked twice, the second time saying what was refused and quoting none of it.
  const acks = (await sentCalls(page)).filter((c) => c.purpose === 'acknowledge');
  expect(acks).toHaveLength(2);
  expect(acks[0].system + acks[0].user).not.toContain('another script');
  expect(acks[1].system + acks[1].user).toContain(OTHER_SCRIPT_PROBLEM);
  expect(acks[1].system + acks[1].user).not.toContain('팀');
  // The letter was never in the page, not for a moment while the reply streamed, and it was not stored.
  expect(await seenText(page, '팀')).toEqual([]);
  expect((await seenText(page, 'acknowledgement held back')).length).toBeGreaterThan(0);
  // Not stored: once the clean acknowledgement is in the store (it is saved after it shows), the store holds no letter of the refused one.
  await expect.poll(() => storageDump(page), { message: 'the clean acknowledgement reaches the store' }).toContain(CLEAN_ACK);
  const kept = await storageDump(page);
  expect(kept).not.toContain('팀');
  expect(kept).not.toContain('held back');

  // On to the end: Reflect, then Done for now. The finished session's store, and every call the app sent after the re-ask (each
  // carries the session so far), hold none of the refused reply.
  await finishFromPointTwo(page);
  const done = await storageDump(page);
  expect(done).toContain(CLEAN_ACK);
  expect(done).toContain('Scripted narrative: ');
  expect(done).not.toContain('팀');
  expect(done).not.toContain('held back');
  const calls = await sentCalls(page);
  expect(calls.map((c) => c.purpose)).toContain('reflect_narrative');
  expect(calls.filter((c) => `${c.system}${c.user}`.includes('팀'))).toEqual([]);
  expect(calls.filter((c) => `${c.system}${c.user}`.includes('held back'))).toEqual([]);
  expect(await seenText(page, '팀')).toEqual([]);
  // No write ever held the refused reply, not even one overwritten later: every value the app put or added, as it was written. The
  // record sees the session's writes (the clean acknowledgement among them), so it is not empty by being blind.
  const writes = await storeWrites(page);
  expect(writes.filter((v) => v.includes(CLEAN_ACK)).length).toBeGreaterThan(0);
  expect(writes.filter((v) => v.includes('팀') || v.includes('held back'))).toEqual([]);
});

test('a repeated habit is taught back by keyboard alone and the map shows Taught back', async ({ page, browserName }) => {
  await useScript(page, 'teach-back');
  await firstRunToHome(page);
  await seedRepeated(page, 'why-now');
  const k = keyboardWalk(page, browserName);
  await k.watchFocus();
  await k.tabTo(/^See your habit map$/);
  await k.press('Enter', SEE_MAP);
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
  // The walk starts once the map has loaded. Focus on the loading screen's Back is kept as the loaded screen replaces it (fixed since
  // Task 14; "Tab onto Back while the map loads" below holds it); this walk tests the loaded map, so it waits for it.
  await expect(page.getByRole('button', { name: 'List', exact: true })).toBeVisible();
  await k.tabTo(/^List$/);
  await k.press('Enter', 'List');
  await expect(mapList(page)).toBeVisible();
  await k.tabTo(new RegExp(`^${HABIT}, Repeated$`));
  await k.press('Enter', `the ${HABIT} card`);
  const panel = page.getByRole('dialog', { name: HABIT });
  await expect(panel.getByRole('heading', { name: HABIT })).toBeFocused();
  // Both evidence rows name a session that exists, so each is a control that opens it: each opens its own seeded session, by its
  // scenario's title, and Back is the map, where the panel opens again.
  await expect(panel.getByRole('list', { name: 'Your evidence' }).getByRole('button')).toHaveCount(2);
  for (const row of SEEDED) {
    await k.tabTo(new RegExp(row.quote));
    await expect(page.getByRole('dialog').getByRole('button', { name: new RegExp(row.title) })).toBeFocused();
    await k.press('Enter', `the evidence row "${row.quote}"`);
    await expect(page.getByRole('heading', { level: 2, name: `Scenario: ${row.title}` })).toBeFocused();
    await k.tabTo(/^Back$/);
    await k.press('Enter', 'Back');
    await expect(mapList(page).getByRole('button', { name: `${HABIT}, Repeated` })).toBeVisible();
    await k.tabTo(new RegExp(`^${HABIT}, Repeated$`));
    await k.press('Enter', `the ${HABIT} card`);
    await expect(page.getByRole('dialog', { name: HABIT }).getByRole('heading', { name: HABIT })).toBeFocused();
  }
  await k.tabTo(/^Teach it back$/);
  await k.press('Enter', TEACH_OFFER);

  // The box, the next stop after the screen's heading. Nothing is sent while the learner writes.
  await expect(page.getByRole('heading', { name: HABIT })).toBeFocused();
  await k.tab();
  await expect(page.getByRole('textbox', { name: /^Explain Why now to a first-year/ })).toBeFocused();
  await page.keyboard.type(EXPLANATION);
  await expect(page.getByText(`${EXPLANATION.trim().split(/\s+/).length} of 150 words`)).toBeVisible();
  expect(await sentCalls(page)).toEqual([]);
  await k.tabTo(new RegExp(`^${TEACH_SEND}$`));
  await k.press('Enter', TEACH_SEND);
  // The first-year's case and question take focus, then the answer box is the next stop.
  await expect(page.locator('[data-speaker="first-year"]')).toBeFocused();
  await expect(page.getByText(FIRST_YEAR_QUESTION)).toBeVisible();
  await k.tabTo(/^Your answer$/);
  await page.keyboard.type(ANSWER);
  await k.tabTo(/^Send your answer$/);
  await k.press('Enter', 'Send your answer');
  // The reading takes focus: taught back, and the mentor's note.
  const outcome = page.getByRole('region', { name: TEACH_CREDITED });
  await expect(outcome).toBeFocused();
  await expect(outcome).toContainText('Scripted teach-back note:');
  await expect(page.getByRole('button', { name: TEACH_LEAVE })).toBeEnabled();
  await k.tabTo(new RegExp(`^${TEACH_LEAVE}$`));
  await k.press('Enter', TEACH_LEAVE);

  // Back on the map, at the habit, which now reads Taught back.
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
  await expect(mapList(page).getByRole('button', { name: `${HABIT}, Taught back` })).toBeFocused();
  expect(await k.lostFocus()).toEqual([]);

  // Each text was sent as typed, the first-year's case in the reading's; the try is kept on the habit.
  const calls = await sentCalls(page);
  expect(calls.map((c) => c.purpose)).toEqual(['teachback_question', 'teachback_read']);
  expect(calls[0].user).toContain(EXPLANATION);
  expect(calls[1].user).toContain(EXPLANATION);
  expect(calls[1].user).toContain(ANSWER);
  expect(calls[1].user).toContain(FIRST_YEAR_QUESTION);
  const kept = ((await storeRows(page)).habits as { habit: string; state: string; teachBacks?: { taught: boolean; explanation: string }[] }[]).find((h) => h.habit === 'why-now')!;
  expect(kept.state).toBe('taught_back');
  expect(kept.teachBacks?.map((t) => [t.taught, t.explanation])).toEqual([[true, EXPLANATION]]);
});

// Task 14, round 2's finding: a Tab onto the loading screen's Back, which the loaded screen replaces, left focus on nothing. The map's
// chunk is held here until Back has focus, then let through.
test('Tab onto Back while the map loads, and focus stays on Back once it has loaded', async ({ page, browserName }) => {
  await firstRunToHome(page);
  let release: () => void = () => {};
  const held = new Promise<void>((r) => (release = r));
  let asked = 0;
  await page.route(/\/assets\/[^/]+\.js$/, async (route) => {
    asked++;
    await held;
    await route.continue();
  });
  await page.getByRole('button', { name: SEE_MAP }).click();
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeFocused();
  await expect.poll(() => asked, { message: "the map's chunk is asked for, and held" }).toBeGreaterThan(0);
  await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveCount(0);
  await keyboardWalk(page, browserName).tab();
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
  release();
  await expect(page.getByRole('button', { name: 'List', exact: true })).toBeVisible();
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toMatch(/^(BODY|HTML|)$/);
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeFocused();
});

test("a finished written session opens from Past sessions and from the map's evidence", async ({ page, browserName }) => {
  await withoutLessOrAsk(page);
  await useScript(page, 'written-session');
  await firstRunPractising(page);
  await toDraftFrame(page);
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await finishWritten(page);
  const callsBefore = (await sentCalls(page)).length;
  const storeBefore = await storageDump(page);

  // From Past sessions: the finished view, read-only, its title focused; Back returns focus to the row.
  const row = page.getByRole('list', { name: PAST }).getByRole('button', { name: /: Halverston Mills/ });
  await expect(row).toBeVisible();
  await row.click();
  const title = page.getByRole('heading', { level: 2, name: /^Scenario: .*: Halverston Mills$/ });
  await expect(title).toBeFocused();
  await expect(page.getByRole('table', { name: 'Your session, read back' })).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await expect(row).toBeFocused();

  // From the map: a habit the session moved, its evidence row, the same finished view; then its replay, and Back to each.
  await mapAsList(page);
  const moved = mapList(page).locator('[data-card][data-kind="habit"]:not([data-state="none"])').first();
  await expect(moved).toBeVisible();
  await moved.click();
  const evidence = page.getByRole('dialog').getByRole('list', { name: 'Your evidence' }).getByRole('button', { name: /Halverston Mills/ });
  await expect(evidence.first()).toBeVisible();
  await evidence.first().click();
  await expect(title).toBeFocused();
  await page.getByRole('button', { name: REPLAY_LINK }).click();
  await expect(page.getByRole('heading', { name: REPLAY_HEADING })).toBeFocused();
  const steps = page.getByRole('list', { name: REPLAY_LEAD }).getByRole('listitem');
  expect(await steps.count()).toBeGreaterThanOrEqual(2);
  // The first Tab from the heading is Back, at the top; Enter returns to the finished view, its title focused.
  await leaveReplayByKeyboard(page, browserName);
  await expect(title).toBeFocused();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();

  // Opening and reading wrote nothing and asked no provider.
  expect((await sentCalls(page)).length).toBe(callsBefore);
  expect(await storageDump(page)).toBe(storeBefore);
});

test('an own scenario from paste to Reflect, then its replay, then the map', async ({ page, browserName }) => {
  await useScript(page, 'own-topic');
  await firstRunToHome(page);
  await pasteOwn(page);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await confirmNotice(page);
  // The reading names the topic card it took (Task 12), by its name from the catalog.
  await expect(page.getByText(OWN_TOPIC_LINE, { exact: true })).toBeVisible();
  await ownSessionFromReading(page, async (where) => {
    if (where !== 'reflect') return;
    // At Reflect, the replay: the three habits the reading chose, in order, with the model's reasons and M57; Back is Reflect.
    await page.getByRole('button', { name: REPLAY_LINK }).click();
    await expect(page.getByRole('heading', { name: REPLAY_HEADING })).toBeFocused();
    const steps = page.getByRole('list', { name: REPLAY_LEAD }).getByRole('listitem');
    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0).getByRole('button')).toHaveText('Who else is affected');
    await expect(page.getByText(REPLAY_OWN)).toBeVisible();
    // The chain on the map: played on the 3D graph where it is the map's default (Task 18), else numbered on the flat map.
    await expect(page.getByRole('status').filter({ hasText: /^Step [1-3] of 3$/ })).toBeVisible();
    await expect(page.locator('[data-order-badge], canvas[role="img"]').first()).toBeVisible();
    await leaveReplayByKeyboard(page, browserName);
    await expect(page.getByRole('heading', { name: 'A hypothetical, proposed by the AI mentor' })).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toMatch(/^(BODY|HTML|)$/);
    await expect(page.getByText(/^Scripted own narrative: /)).toBeVisible();
  });
  // Every call once: the replay and Back from it asked nothing more.
  expect((await sentCalls(page)).map((c) => c.purpose)).toEqual(['read_own', 'plan_own', 'read_answer', 'acknowledge', 'draft_note', 'reflect_narrative', 'variant']);
  // The map: the habit point 1 practised, its evidence the own scenario by its title, which opens the own finished view.
  await mapAsList(page);
  await mapList(page).getByRole('button', { name: /^Who else is affected, / }).click();
  const evidence = page.getByRole('dialog', { name: 'Who else is affected' }).getByRole('list', { name: 'Your evidence' });
  const ownRow = evidence.getByRole('button', { name: new RegExp(`Your own: ${OWN_TITLE}`) });
  await expect(ownRow).toBeVisible();
  await ownRow.click();
  await expect(page.getByRole('heading', { level: 2, name: `Scenario: ${OWN_TITLE}` })).toBeFocused();
});

test('the explainer and the about page by keyboard, focus never resting on nothing', async ({ page, browserName }) => {
  // Ollama needs no key, so the fresh load at #about leaves the provider usable and the about page's Back is Home.
  await firstRunToHome(page, 'ollama');
  const k = keyboardWalk(page, browserName);
  await k.watchFocus();
  await k.tabTo(new RegExp(`^${EXPLAINER}$`));
  await k.press('Enter', EXPLAINER);
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
  // The story plays again from its button, which keeps focus.
  await k.tabTo(/^Play it again$/);
  await k.press('Enter', 'Play it again');
  await expect(page.getByRole('button', { name: 'Play it again' })).toBeFocused();
  // On through every stop of the page (the map's switch and drawing, the replay, the six questions, the Mapper) to Back.
  await k.tabTo(/^Public Reasoning Mapper$/);
  await k.tabTo(/^Back$/);
  await k.press('Enter', 'Back');
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  expect(await k.lostFocus()).toEqual([]);

  // The about page, at #about on a fresh load: Tab from the top to Back, and Back is Home.
  await page.goto('about:blank');
  await page.goto('/#about');
  await expect(page.getByRole('heading', { name: 'About this app' })).toBeVisible();
  const about = keyboardWalk(page, browserName);
  await about.watchFocus();
  await about.tabTo(/^Public Reasoning Mapper$/);
  await about.tabTo(/^Back$/);
  await about.press('Enter', 'Back');
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  expect(await about.lostFocus()).toEqual([]);
});

test('at 375 pixels, and at 375 pixels with text at 200%, the map, a panel, teach-back and the explainer have no horizontal page scroll', async ({ page }) => {
  await useScript(page, 'teach-back');
  await firstRunToHome(page);
  await seedRepeated(page, 'why-now');
  await page.setViewportSize({ width: 375, height: 812 });
  for (const text of ['100%', '200%']) {
    await page.evaluate((size) => {
      document.documentElement.style.fontSize = size;
    }, text);
    const at = (where: string) => `${where}, text at ${text}`;
    await page.getByRole('button', { name: SEE_MAP }).click();
    // Below md the list is the map's first view.
    await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await noSideways(page, at('the map'));
    await mapList(page).getByRole('button', { name: new RegExp(`^${HABIT}, `) }).click();
    await expect(page.getByRole('dialog', { name: HABIT })).toBeVisible();
    await noSideways(page, at('a panel'));
    await page.getByRole('dialog').getByRole('button', { name: TEACH_OFFER }).click();
    await expect(page.getByRole('heading', { name: HABIT })).toBeFocused();
    await noSideways(page, at('teach-back'));
    await teachBackByPointer(page);
    await noSideways(page, at("teach-back's reading"));
    await page.getByRole('button', { name: TEACH_LEAVE }).click();
    await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
    await page.getByRole('button', { name: EXPLAINER }).click();
    await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
    await noSideways(page, at('the explainer'));
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  }
});

// The live view (Task 18): below md a full overlay with its own close, which takes focus, and focus back on its control after.
test('at 375 px the live view is a full overlay with its close, and there is no sideways scroll', async ({ page }) => {
  await firstRunToHome(page);
  await startSession(page);
  await page.setViewportSize({ width: 375, height: 812 });
  const control = page.getByRole('button', { name: 'Watch it on the map' });
  await control.click();
  const live = page.getByRole('complementary', { name: 'Watch it on the map' });
  await expect(live).toBeVisible();
  const box = (await live.boundingBox())!;
  expect([box.x, box.y, Math.round(box.width), Math.round(box.height)]).toEqual([0, 0, 375, 812]);
  await expect(live.getByRole('button', { name: 'Close the map' })).toBeFocused();
  // Below md the list comes first. Before the first answer is read nothing names the current place (I1): no M92, no number.
  await expect(live.getByTestId('map-list')).toBeVisible();
  await expect(live.getByText(/^Now: /)).toHaveCount(0);
  await expect(live.locator('[data-order]')).toHaveCount(0);
  await noSideways(page, 'the live view at 375 px');
  await live.getByRole('button', { name: 'Close the map' }).click();
  await expect(live).toHaveCount(0);
  await expect(control).toBeFocused();
  await noSideways(page, 'the session at 375 px');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  await control.click();
  await expect(live).toBeVisible();
  await noSideways(page, 'the live view at 375 px, text at 200%');
});

test("the story's step names stand beside their numbers at 768 and 1280 px, and fit their steps at 375 px with text at 200%", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await firstRunToHome(page);
  await page.getByRole('button', { name: EXPLAINER }).click();
  await expect(page.locator('[data-story-step]')).toHaveCount(3);
  /** Each step: whether its name's first line is on its number's line, and whether the name stays inside the step. */
  const steps = () =>
    page.locator('[data-story-step]').evaluateAll((els) =>
      els.map((li) => {
        const n = li.querySelector('[data-story-head] > span')!.getBoundingClientRect();
        const h = li.querySelector('h4')!.getBoundingClientRect();
        const box = li.getBoundingClientRect();
        return { name: li.querySelector('h4')!.textContent, beside: h.top < n.bottom && h.left >= n.right, inside: h.right <= box.right + 0.5 };
      }),
    );
  for (const width of [768, 800, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const s = await steps();
    expect(s.filter((x) => !x.beside || !x.inside), `at ${width} px`).toEqual([]);
    await noSideways(page, `the explainer at ${width} px`);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '200%';
  });
  expect((await steps()).filter((x) => !x.inside), 'at 375 px, text at 200%').toEqual([]);
  await noSideways(page, 'the explainer at 375 px, text at 200%');
});

test('under reduced motion the story and the replay do not animate', async ({ page }) => {
  await withoutLessOrAsk(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await firstRunToHome(page);
  await startSession(page);
  await finishSession(page);
  const still = () =>
    page.evaluate(() => ({
      animations: document.getAnimations().length,
      moving: Array.from(document.querySelectorAll('[data-arrive], [data-animate]')).length,
      names: Array.from(document.querySelectorAll('.arrive, .pop')).map((e) => getComputedStyle(e).animationName).filter((n) => n !== 'none'),
    }));

  // The explainer from Home: the story's three steps there at once and nothing to play again; its replay numbers the newest session.
  await page.getByRole('button', { name: EXPLAINER }).click();
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
  await expect(page.locator('[data-story-step]')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Play it again' })).toHaveCount(0);
  await expect(page.locator('[data-order-badge]').first()).toBeAttached();
  expect(await still()).toEqual({ animations: 0, moving: 0, names: [] });
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  // The replay from the finished view: its numbers there at once.
  await page.getByRole('list', { name: PAST }).getByRole('button').first().click();
  await page.getByRole('button', { name: REPLAY_LINK }).click();
  await expect(page.getByRole('heading', { name: REPLAY_HEADING })).toBeFocused();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.locator('[data-order-badge]').first()).toBeVisible();
  expect(await still()).toEqual({ animations: 0, moving: 0, names: [] });
  // The replay's steps (Task 18) do not play by themselves: no Play, and the first step stays.
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
  await page.waitForTimeout(2000);
  await expect(page.locator('[data-replay-at]')).toHaveAttribute('data-replay-at', '0');

  // With motion welcome the same replay and the same story do move, so each check above looks at something. The replay opens on
  // the 3D graph (Task 18) and plays its steps, one every 1.6 s; the story's marks are drawn and the browser runs their animations.
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.getByRole('button', { name: REPLAY_LINK }).click();
  await expect(page.getByRole('heading', { name: REPLAY_HEADING })).toBeFocused();
  if (await page.evaluate(() => document.createElement('canvas').getContext('webgl2') !== null)) {
    await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    await expect(page.locator('[data-replay-at]')).toHaveAttribute('data-replay-at', '1', { timeout: 4000 });
  } else {
    // Without WebGL2 nothing plays by itself, motion or not: the flat map's numbers arrive instead, as before.
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
    await expect(page.locator('[data-animate]').first()).toBeAttached();
  }
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await page.getByRole('button', { name: EXPLAINER }).click();
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
  await expect(page.locator('[data-story-step][data-arrive]')).toHaveCount(3);
  expect(
    await page.evaluate(() => document.getAnimations().filter((a) => (a.effect as KeyframeEffect | null)?.target?.closest('[data-story-step]')).length),
    'the story, motion allowed',
  ).toBeGreaterThan(0);
});

test("contrast: every text and background pair on M3's screens meets 4.5:1 in both themes and is in TEXT_PAIRS", async ({ page }) => {
  await withoutLessOrAsk(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { sweep, failures, unlisted, report } = contrastSweep(page);
  // Ollama needs no key, so the reloads below leave the provider usable.
  await firstRunToHome(page, 'ollama');
  await startSession(page);
  await finishSession(page);
  await seedRepeated(page, 'why-now');
  await page.reload();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await sweep('Home with Past sessions and the counts line');

  await mapAsList(page);
  await sweep('the map as a list');
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await expect(page.getByRole('group', { name: /^Habit map:/ })).toBeVisible();
  await sweep('the flat map');
  await page.getByRole('group', { name: /^Habit map:/ }).locator('[data-kind="topic"]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await sweep("a topic's panel");
  await page.getByRole('dialog').getByRole('button', { name: 'Read the whole card' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Usual positions' })).toBeVisible();
  await sweep("a topic's whole card");
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('group', { name: /^Habit map:/ }).locator(`[aria-label="${HABIT}, Repeated"]`).click();
  await expect(page.getByRole('dialog', { name: HABIT })).toBeVisible();
  await sweep("a habit's panel with evidence and the teach-back offer");

  await switchScript(page, 'teach-back');
  await page.getByRole('dialog').getByRole('button', { name: TEACH_OFFER }).click();
  await expect(page.getByRole('heading', { name: HABIT })).toBeFocused();
  await page.getByRole('textbox', { name: /^Explain Why now to a first-year/ }).fill(`${EXPLANATION} ${'more '.repeat(120)}`);
  await expect(page.getByText('That is over 150 words. Cut it down to send it.')).toBeVisible();
  await sweep('teach-back, over the word limit');
  await teachBackByPointer(page);
  await sweep("teach-back's reading");
  await page.getByRole('button', { name: TEACH_LEAVE }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  await page.getByRole('list', { name: PAST }).getByRole('button').first().click();
  await expect(page.getByRole('heading', { level: 2, name: /^Scenario: / })).toBeFocused();
  await sweep('a finished session');
  await page.getByRole('button', { name: REPLAY_LINK }).click();
  await expect(page.getByRole('heading', { name: REPLAY_HEADING })).toBeFocused();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await sweep('the replay, with its list');
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  await page.getByRole('button', { name: EXPLAINER }).click();
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
  await sweep('the explainer');
  await page.goto('about:blank');
  await page.goto('/#about');
  await expect(page.getByRole('heading', { name: 'About this app' })).toBeVisible();
  await sweep('the about page');

  report();
  expect(failures).toEqual([]);
  expect(unlisted()).toEqual([]);
});
