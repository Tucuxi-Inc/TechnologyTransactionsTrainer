// Draft triage left and resumed (Task 20), on the scripted provider (e2e/scripts/triage-draft.json). What this proves: a triage left in
// the middle of its sweep comes back from Home after a reload with no notice, for the provider and model its notice named; once the
// model is changed in Settings, Continue shows the notice again, saying why, before any call is made; and deleting the triage from
// Home removes the depth session started from it, so its words leave the habit map's evidence. What it does not: any real provider's
// call. Chromium only.
import { expect, test, type Page } from '@playwright/test';
import {
  addIssue,
  depthSession,
  draftToSweep,
  firstRunToHome,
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
import { UPLOAD_LEGAL } from '../src/legal/upload';

const d = WORDS.draft;
const [A, B] = d.issues;

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium only');
  await useTriageScript(page, 'draft');
});

/** The habit map's panel for Who else is affected, from Home, as a list. */
async function whoElsePanel(page: Page) {
  await page.getByRole('button', { name: 'See your habit map' }).click();
  const list = page.getByRole('button', { name: 'List', exact: true });
  if ((await list.getAttribute('aria-pressed')) !== 'true') await list.click();
  await page.getByTestId('map-list').getByRole('button', { name: /^Who else is affected, / }).click();
  return page.getByRole('dialog', { name: 'Who else is affected' });
}

test('left mid-sweep, a triage resumes with no notice; with the model changed, the notice shows before any call; deleted, its depth session goes with it', async ({
  page,
}) => {
  // Ollama's setup keeps no key in memory only, so the provider is still usable after a reload, as for a real learner.
  await firstRunToHome(page, 'ollama');
  await draftToSweep(page);
  await addIssue(page, { title: A.title, area: 'Liability', quote: A.quote });
  await expect(page.getByText(d.coachAdded, { exact: true })).toBeVisible();

  // Left mid-sweep and reloaded: Continue from Home opens it where it was, with no notice and its issue kept.
  await page.reload();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.getByRole('button', { name: `Continue ${d.title}` }).click();
  await expect(page.getByRole('heading', { name: 'List the issues you see' })).toBeVisible();
  await expect(triageNotice(page)).toHaveCount(0);
  await expect(page.getByText(A.quote, { exact: true }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Back to Home' }).click();

  // The model changed in Settings: Continue shows the notice again, naming the new model and saying why, and nothing is sent until Send.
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
  const before = (await sentCalls(page)).length;
  await page.getByRole('button', { name: `Continue ${d.title}` }).click();
  await expect(triageNotice(page)).toBeVisible();
  await expect(triageNotice(page)).toContainText(RESUME_NOTICE_LINE);
  await expect(triageNotice(page)).toContainText('Your document will be sent to the scripted test provider, model scripted-second.');
  expect((await sentCalls(page)).length).toBe(before);
  await sendTriageNotice(page);
  const [kept] = (await storedTriages(page)) as { consent: { model: string } }[];
  expect(kept.consent.model).toBe('scripted-second');

  // On through the sort, and one issue taken into a depth session.
  await addIssue(page, { title: B.title, area: 'Term and exit', quote: B.quote });
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();
  await saveDraftCall(page, A);
  await expect(issueRow(page, A.title).getByText(d.press, { exact: true })).toBeVisible();
  await issueRow(page, A.title).getByRole('textbox', { name: 'Your answer to the mentor' }).fill(d.pressReply);
  await issueRow(page, A.title).getByRole('button', { name: 'Keep my call' }).click();
  await saveDraftCall(page, B);
  await page.getByRole('button', { name: 'Done sorting' }).click();
  await page.getByRole('button', { name: `Go deep on this issue ${A.title}` }).click();
  await depthSession(page);
  await page.getByRole('button', { name: 'Back to Home' }).click();

  // The depth session's answer is on the map as evidence, before the delete.
  let panel = await whoElsePanel(page);
  await expect(panel.getByRole('list', { name: 'Your evidence' }).locator('q').filter({ hasText: d.depthAnswer })).toHaveCount(1);
  await panel.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();

  // Deleted from Home: the line counts the depth session it removes, with the lead's sentence after it, as the triage's own delete says
  // it (the design session's call on A6, Task 21 follow-on).
  await page.getByRole('button', { name: `Delete this triage ${d.title}` }).click();
  await expect(
    page.getByText(
      'This removes the document, the triage, its issues list and the 1 depth session started from it, with the words you wrote in them, from this device. It cannot be undone. ' +
        UPLOAD_LEGAL.deleteLine,
      { exact: true },
    ),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  await expect(page.getByRole('list', { name: 'Your triages' })).toHaveCount(0);
  expect(await storedTriages(page)).toEqual([]);

  // The depth session's words have left the map's evidence, and so has the triage.
  await page.getByRole('button', { name: 'See your habit map' }).click();
  const list = page.getByRole('button', { name: 'List', exact: true });
  if ((await list.getAttribute('aria-pressed')) !== 'true') await list.click();
  await expect(page.getByTestId('map-list')).toBeVisible();
  const card = page.getByTestId('map-list').getByRole('button', { name: /^Who else is affected, / });
  if ((await card.count()) > 0) {
    await card.click();
    panel = page.getByRole('dialog', { name: 'Who else is affected' });
    await expect(panel).toBeVisible();
  }
  await expect(page.getByText(d.depthAnswer)).toHaveCount(0);
  await expect(page.getByText(`From a triage: ${d.title}`)).toHaveCount(0);
});
