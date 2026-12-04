// A point where less is the call, met by the path a learner takes: a first written session that practices a habit in full,
// then the look-alike Home offers, which turns one fact of that situation and makes the habit a conceded point. Run against
// the scripted provider: e2e/scripts/less-first.json for the first session, less-point-whole.json and less-point-call.json for
// the look-alike, whose replies were written for the conceded point. What this proves: the app's own picker, writer, engine,
// screens and store, as a learner meets them. What it does not: that a real model writes or reads such a point well.
//
// The draws: withoutLessOrAsk moves every Math.random of the page into [DRAW_FLOOR, 1). Under it the first plan has no "do
// less" point and asks no neutral question, its second point is why-now, and the look-alike turns leverage to ours_weak and
// makes why-now a conceded point on the expert's statement, asking no neutral question elsewhere. src/engine/e2e-scripts.test.ts
// asserts each of these for sixty draw sequences under the same pin and replays both runs through the engine; the spec below
// asserts what the learner sees and what is stored.
import { expect, test, type Page } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import { RUNG_NAME, WHOLE_ONLY_REASON, WHOLE_ONLY_TEXT } from '../src/engine/ladder';
import { ABOVE_LADDER, CONCEDE_LEAD, EXPERTS_OWN, LESS_LEVELS, WORTH_PRESSING } from '../src/engine/less-point';
import { draftLine, expectFocusNotOnBody, firstRunPractising, frameHeading, storeRows, switchScript, useScript, withoutLessOrAsk } from './helpers';
import { CALL_ANSWER, CONTRAST_QUESTION, FIRST_ANSWER, FIRST_DRAFT, FIRST_VARIANT, WHOLE_ANSWER, WHOLE_REPLY } from './less-point-words';
/** The deciding fact the scripted situation names (less-point-*.json, its "why" fact, which the app names for the look-alike's turned leverage): the colleague gives it on the point. */
const DECIDING_FACT = 'Halverston is the only paper maker that has agreed to try the new plan, and without it the launch has no customer to point to.';

type StoredScenario = {
  id: string;
  source?: string;
  kind?: string;
  context?: Record<string, string>;
  flipped?: { dimension: string; from: string; to: string };
  points: { habit: string; question: string; depth?: { level: string; statement: string; fact?: string } }[];
};
type StoredSession = { scenarioId: string; points: { done: boolean; wholeOnly?: true; wholeAsked?: true; outcome: string | null }[] };

// No spec here ends with an uncaught error on the page, and no request to any origin but the app's own leaves the machine.
const pageErrors = new WeakMap<Page, string[]>();
const elsewhere = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, context, baseURL, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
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
  expect(pageErrors.get(page) ?? [], 'uncaught errors on the page').toEqual([]);
  expect(elsewhere.get(page) ?? [], 'requests to another origin (aborted before they were sent)').toEqual([]);
});

const mentorLines = (page: Page) => page.locator('[data-speaker="mentor"]');
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const read = (page: Page) => page.getByRole('region', { name: "The mentor's read" });
const ladder = (page: Page) => page.getByRole('list', { name: 'Where this answer sits for this habit' });

/**
 * The first session, written at Supported: Frame, then point 1 shown, point 2 answered (the habit practiced once, in full),
 * point 3 shown, a draft, Reflect, back on Home. Returns the stored scenario.
 */
async function practiseOnce(page: Page): Promise<StoredScenario> {
  await useScript(page, 'less-first');
  await firstRunPractising(page);
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(frameHeading(page)).toBeVisible();
  await expect(draftLine(page)).toHaveText('');
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Analyze: Point 2 of 3' })).toBeVisible();
  await page.getByLabel('Your answer', { exact: true }).fill(FIRST_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted acknowledgement of the date/)).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByRole('heading', { name: 'Analyze: Point 3 of 3' })).toBeVisible();
  await page.getByRole('button', { name: 'Show me' }).click();
  await page.getByRole('button', { name: 'Next' }).click();

  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  await page.getByLabel(/^Your reply to /).fill(FIRST_DRAFT);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await expect(page.getByText(/^Scripted narrative: /)).toBeVisible();
  await page.getByLabel('Your answer to the changed fact').fill(FIRST_VARIANT);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted variant note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();

  const [first] = (await storeRows(page)).scenarios as StoredScenario[];
  expect(first.context).toBeDefined();
  expect(first.points.some((p) => p.depth !== undefined)).toBe(false);
  // Home offers the look-alike for the habit practiced once.
  await expect(page.getByRole('heading', { name: 'A look-alike is ready' })).toBeVisible();
  return first;
}

/** The look-alike as stored: the first situation with one fact turned, its first point the practiced habit, conceded on the expert's statement. */
async function storedLookAlike(page: Page, first: StoredScenario): Promise<StoredScenario> {
  await expect.poll(async () => (await storeRows(page)).scenarios.length).toBe(2);
  const second = ((await storeRows(page)).scenarios as StoredScenario[]).find((x) => x.id !== first.id)!;
  expect(second).toMatchObject({ source: 'generated', kind: 'contrast_pair' });
  const flip = second.flipped!;
  expect(flip.from).toBe(first.context![flip.dimension]);
  expect(second.context).toEqual({ ...first.context, [flip.dimension]: flip.to });
  expect(second.points[0].habit).toBe(first.points[1].habit);
  expect(second.points[0].question).toBe(CONTRAST_QUESTION);
  expect(second.points[0].depth?.level).toBe('concede');
  expect(second.points.filter((p) => p.depth !== undefined)).toHaveLength(1);
  return second;
}

test('a written session, then the look-alike: the whole habit done where the call was to concede is acknowledged, asked the neutral question, revealed and read as Competent', async ({ page }) => {
  await withoutLessOrAsk(page);
  const first = await practiseOnce(page);

  await switchScript(page, 'less-point-whole');
  await page.getByRole('button', { name: 'Try the look-alike' }).click();
  await expect(frameHeading(page)).toBeVisible();
  await expect(draftLine(page)).toHaveText('');
  const second = await storedLookAlike(page, first);
  // Nothing is asked in Frame, so the fact the call turns on is still to be given.
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await expect(page.getByText(CONTRAST_QUESTION, { exact: true })).toBeVisible();

  // The whole habit: acknowledged, the colleague's fact, then the neutral question, with nothing revealed yet.
  await page.getByLabel('Your answer', { exact: true }).fill(WHOLE_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^Scripted acknowledgement of the whole habit/)).toBeVisible();
  await expect(page.locator('[data-speaker="colleague"]').filter({ hasText: DECIDING_FACT })).toBeVisible();
  await expect(mentorLines(page).last()).toHaveText(WORTH_PRESSING);
  await expect(page.getByText(CONCEDE_LEAD)).toHaveCount(0);
  await expect(page.getByText(WHOLE_ONLY_TEXT)).toHaveCount(0);

  // The reply does not make the call: the point closes on the whole habit, and the reveal opens with the lead's sentence.
  await page.getByLabel('Your answer', { exact: true }).fill(WHOLE_REPLY);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  const conversation = page.getByRole('log', { name: 'Conversation' });
  await expect(conversation.getByText(new RegExp(`^${escaped(CONCEDE_LEAD)}`))).toHaveCount(1);
  await expect(conversation.getByText(new RegExp(`^${escaped(CONCEDE_LEAD)}`))).toBeVisible();

  // The read: the sentence above the ladder, the card's own ladder at Competent, the row for the whole habit, the cap's reason.
  const r = read(page);
  await expect(r.getByText(ABOVE_LADDER.concede, { exact: true })).toBeVisible();
  const here = ladder(page).locator('[aria-current="true"]');
  await expect(here).toHaveCount(1);
  await expect(here).toContainText(RUNG_NAME.competent);
  await expect(here).not.toContainText(LESS_LEVELS.concede.competent);
  await expect(r.getByRole('list', { name: 'What this answer showed' }).getByText(WHOLE_ONLY_TEXT, { exact: true })).toBeVisible();
  await expect(r.getByText(WHOLE_ONLY_REASON, { exact: true })).toBeVisible();
  await expect(r.getByText(EXPERTS_OWN, { exact: true })).toBeVisible();

  // Stored as it was read: closed on the whole habit, after the neutral question.
  await expect.poll(async () => ((await storeRows(page)).sessions as StoredSession[]).find((s) => s.scenarioId === second.id)?.points[0].done).toBe(true);
  const session = ((await storeRows(page)).sessions as StoredSession[]).find((s) => s.scenarioId === second.id)!;
  expect(session.points[0]).toMatchObject({ wholeOnly: true, wholeAsked: true });
});

test('the same look-alike by keyboard alone: an answer that makes the call, gives its reason and says what is given up reads at Expert on the call\'s own ladder', async ({ page, browserName }) => {
  await withoutLessOrAsk(page);
  const first = await practiseOnce(page);

  const focused = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      const labelled = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement ? a.labels?.[0]?.textContent : null;
      return { tag: a?.tagName ?? '', text: (labelled ?? a?.getAttribute('aria-label') ?? a?.textContent ?? '').replace(/\s+/g, ' ').trim() };
    });
  // Safari's default skips buttons on Tab (unless the system's "Keyboard navigation" is on); Option+Tab is how a Safari
  // user reaches every control without changing a system setting. Shift+Tab, if ever used, becomes Alt+Shift+Tab the same way.
  const tabKey = (shift = false) => (browserName === 'webkit' ? (shift ? 'Alt+Shift+Tab' : 'Alt+Tab') : shift ? 'Shift+Tab' : 'Tab');
  /** Tab until the focused control's name matches (if it does not already), checking after each press that focus is on something. */
  const tabTo = async (name: RegExp) => {
    if (name.test((await focused()).text)) return;
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press(tabKey());
      const f = await focused();
      expect(f.tag, `after Tab ${i + 1} looking for ${name}`).not.toMatch(/^(BODY|HTML|)$/);
      if (name.test(f.text)) return;
    }
    throw new Error(`Tab never reached ${name}`);
  };
  const press = async (what: string) => {
    await page.keyboard.press('Enter');
    await expectFocusNotOnBody(page, `Enter on ${what}`);
  };

  // From Home on, by keyboard only: the look-alike, Frame, the point.
  await switchScript(page, 'less-point-call');
  await tabTo(/^Try the look-alike$/);
  await press('Try the look-alike');
  await expect(frameHeading(page)).toBeVisible();
  await expect(draftLine(page)).toHaveText('');
  await storedLookAlike(page, first);
  await tabTo(/^I'm ready$/);
  await press("I'm ready");
  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await expect(page.getByText(CONTRAST_QUESTION, { exact: true })).toBeVisible();
  await tabTo(/^Your answer$/);
  await page.keyboard.type(CALL_ANSWER);
  await tabTo(/^Send$/);
  await press('Send');
  await expect(page.getByText(/^Scripted acknowledgement of the call/)).toBeVisible();

  // The call found with its reason and its third: the call's own ladder, at Expert; no whole-habit row, no sentence above the ladder.
  const r = read(page);
  const here = ladder(page).locator('[aria-current="true"]');
  await expect(here).toHaveCount(1);
  await expect(here).toContainText(RUNG_NAME.expert);
  await expect(here).toContainText(LESS_LEVELS.concede.expert);
  await expect(r.getByText(ABOVE_LADDER.concede)).toHaveCount(0);
  await expect(r.getByText(WHOLE_ONLY_TEXT)).toHaveCount(0);
  await expect(r.getByText(EXPERTS_OWN, { exact: true })).toBeVisible();
  await expect(page.getByText(WORTH_PRESSING)).toHaveCount(0);
});
