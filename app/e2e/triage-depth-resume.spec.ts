// A depth session resumed on another model (Task 21, finding A1; spec §4), on the scripted provider (e2e/scripts/triage-draft.json).
// What this proves: a depth session left unfinished and picked up from Home after the model was changed in Settings shows the triage's
// upload notice, saying why, before the session is drawn, and no call is made until Send; Send records the new model on the triage and
// opens the session, whose exit goes back to its triage. What it does not: any real provider's call. Chromium only.
import { expect, test } from '@playwright/test';
import {
  addIssue,
  draftToSweep,
  firstRunToHome,
  frameHeading,
  HOME_HEADING,
  issueRow,
  RESUME_NOTICE_LINE,
  saveDraftCall,
  sendTriageNotice,
  sentCalls,
  storedTriages,
  triageNotice,
  useTriageScript,
} from './helpers';
import { WORDS } from './triage-words';

const d = WORDS.draft;
const [A, B] = d.issues;

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium only');
  await useTriageScript(page, 'draft');
});

test('a depth session picked up after a change of model shows the notice before any call, and opens only on Send', async ({ page }) => {
  await firstRunToHome(page, 'ollama');
  await draftToSweep(page);
  await addIssue(page, { title: A.title, area: 'Liability', quote: A.quote });
  await expect(page.getByText(d.coachAdded, { exact: true })).toBeVisible();
  await addIssue(page, { title: B.title, area: 'Term and exit', quote: B.quote });
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();
  await saveDraftCall(page, A);
  await expect(issueRow(page, A.title).getByText(d.press, { exact: true })).toBeVisible();
  await issueRow(page, A.title).getByRole('textbox', { name: 'Your answer to the mentor' }).fill(d.pressReply);
  await issueRow(page, A.title).getByRole('button', { name: 'Keep my call' }).click();
  await saveDraftCall(page, B);
  await page.getByRole('button', { name: 'Done sorting' }).click();

  // Into depth on the first issue, and left at the session's first step: back on the triage, then Home.
  await page.getByRole('button', { name: `Go deep on this issue ${A.title}` }).click();
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
  await page.getByRole('button', { name: "That's right" }).click();
  await expect(frameHeading(page)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'Go deep on the few that matter' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to Home' }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();

  // The model changed in Settings.
  await page.evaluate(() => {
    (window as unknown as { __tttE2ESecondModel?: boolean }).__tttE2ESecondModel = true;
  });
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Change provider' }).click();
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  await page.getByText('Local or Ollama cloud models').click();
  await page.locator('label', { hasText: 'Second test model' }).click();
  await expect(page.getByRole('radio', { name: 'Second test model' })).toBeChecked();
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();

  // Picked up from Home: the notice, naming the new model and saying why, and the session not drawn; nothing sent.
  const before = (await sentCalls(page)).length;
  await page.getByRole('button', { name: /Pick up where you left off/ }).click();
  await expect(triageNotice(page)).toBeVisible();
  await expect(triageNotice(page)).toContainText(RESUME_NOTICE_LINE);
  await expect(triageNotice(page)).toContainText('Your document will be sent to the scripted test provider, model scripted-second.');
  await expect(frameHeading(page)).toHaveCount(0);
  expect((await sentCalls(page)).length).toBe(before);
  const [held] = (await storedTriages(page)) as { consent: { model: string } }[];
  expect(held.consent.model).toBe('scripted');

  // Send: the consent names the new model, and the session opens where it was left; its exit goes back to the triage.
  await sendTriageNotice(page);
  await expect(frameHeading(page)).toBeVisible();
  const [kept] = (await storedTriages(page)) as { consent: { model: string } }[];
  expect(kept.consent.model).toBe('scripted-second');
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'Go deep on the few that matter' })).toBeVisible();
});
