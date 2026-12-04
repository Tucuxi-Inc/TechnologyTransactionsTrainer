// No invented assessment (PRD §13.3), in a real browser on the end-to-end build: the seed session against a provider scripted to
// return replies the app cannot use for every reading of one answer (e2e/scripts/unusable.json). The app shows the could-not-assess
// line, and records no outcome for that point: not while the line stands, not after Move on, and not once the session is finished.
// What this proves: the app's own screens, engine and storage, as a learner meets them. What it does not: that a real model's
// unusable reply is recognised as one (the scripted reply is a shape the reader refuses; the reader's own tests hold the rest).
import { expect, test, type Page } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import {
  answerAfterSmallerQuestion,
  COULD_NOT_ASSESS_LINE,
  firstRunToHome,
  nextPoint,
  pointOneToReveal,
  startSession,
  storeRows,
  UNREAD_ANSWER,
  useScript,
  withoutLessOrAsk,
} from './helpers';

type Point = { outcome: string | null; done: boolean };
type Session = { id: string; stage: string; points: Point[] };
type Evidence = { sessionId: string; outcome: string | null; quote: string };
type Habit = { habit: string; evidence: Evidence[] };

const session = async (page: Page): Promise<Session> => {
  const { sessions } = await storeRows(page);
  expect(sessions).toHaveLength(1);
  return sessions[0] as Session;
};
const evidence = async (page: Page): Promise<(Evidence & { habit: string })[]> =>
  ((await storeRows(page)).habits as Habit[]).flatMap((h) => h.evidence.map((e) => ({ ...e, habit: h.habit })));

test.beforeEach(async ({ page, browserName }) => {
  // In WebKit a locked screen takes no click: the spec is skipped, saying so, never passed.
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

test('a provider scripted to return unusable replies shows could-not-assess in the browser and records no outcome', async ({ page }) => {
  await withoutLessOrAsk(page);
  await useScript(page, 'unusable');
  await firstRunToHome(page);
  await startSession(page);
  await pointOneToReveal(page);
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Point 2 of 3/ })).toBeVisible();
  const before = await storeRows(page);

  // Every reading of the answer is unusable: the line, and no outcome.
  await page.getByLabel('Your answer', { exact: true }).fill(UNREAD_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const line = page.getByRole('alert').filter({ hasText: COULD_NOT_ASSESS_LINE });
  await expect(line).toBeVisible();
  // No acknowledgement, no read card: nothing on screen says how the answer went.
  await expect(page.getByText(/Scripted acknowledgement/)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Where it showed' })).toHaveCount(0);
  const held = await session(page);
  expect(held.points[1].outcome, 'the point while the line stands').toBeNull();
  expect(held.points[1].done).toBe(false);
  // Point 1, shown the answer, has its outcome: the store is read, and holds outcomes where there are any.
  expect(held.points[0].outcome).not.toBeNull();
  expect((await storeRows(page)).habits, 'the habit records while the line stands').toEqual(before.habits);

  // Move on: the point closes with no outcome.
  await line.getByRole('button', { name: 'Move on' }).click();
  await expect(page.getByRole('heading', { name: /Point 3 of 3/ })).toBeVisible();
  const moved = await session(page);
  expect(moved.points[1].outcome, 'the point after Move on').toBeNull();
  expect(moved.points[1].done).toBe(true);

  // The rest of the session, to Home.
  await answerAfterSmallerQuestion(page);
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  const draft = page.getByLabel('Your reply to Dana');
  await draft.fill("Short answer: not yet. What I'd offer them: a higher cap for data breaches at a stated sum.");
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted first note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await page.getByLabel('Your answer to the changed fact').fill('No, patient records change how large a breach could be.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted variant note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();

  // Finished: the point still has no outcome, and no habit's evidence carries one from the unread answer.
  const done = await session(page);
  expect(done.stage).toBe('done');
  expect(done.points.map((p) => p.outcome === null)).toEqual([false, true, false]);
  const rows = (await evidence(page)).filter((e) => e.sessionId === done.id);
  // The session's other points were recorded (so the check below reads real evidence), and the unread answer has no outcome.
  expect(rows.filter((e) => e.outcome !== null).length).toBeGreaterThan(0);
  expect(rows.filter((e) => e.outcome !== null && e.quote.includes(UNREAD_ANSWER))).toEqual([]);
});
