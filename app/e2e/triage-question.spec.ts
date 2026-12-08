// Draft triage end to end on a typed product-counsel question (Task 20), on the scripted provider (e2e/scripts/triage-question.json,
// replayed through the engine by src/engine/triage/e2e-triage-scripts.test.ts with the same words, e2e/triage-words.ts). What this
// proves: a question goes out only after Bring my own's notice, is read fact by fact, and is swept with each issue tied to one of its
// facts; an issue that lets a one-way door follow after launch is pressed once; a specialist flag and the overall advice are kept and
// exported with the learner's words, and none of the mentor's own lines. What it does not: any real provider's call. Chromium runs the
// flow; WebKit runs this file's accessibility pass only (playwright.config.ts).
import { expect, test, type Page } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import { addIssue, axeFindings, confirmNotice, exportIssues, firstRunToHome, issueRow, sentCalls, useTriageScript } from './helpers';
import { WORDS } from './triage-words';

const q = WORDS.question;

test.beforeEach(async ({ page }) => {
  await useTriageScript(page, 'question');
});

/** Home to the question's reading: the question typed, its destination named, nothing sent until the notice's Send. */
async function toReading(page: Page) {
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'Work through my draft or question' }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill(q.text);
  await expect(page.getByText('Your question will be sent to the scripted test provider, model scripted.')).toBeVisible();
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await expect(page.getByRole('dialog', { name: 'Before you send this' })).toBeVisible();
  expect(await sentCalls(page)).toEqual([]);
  await confirmNotice(page);
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads your question' })).toBeVisible();
}

/** The reading to the sweep: the facts as read, and the context in the learner's words. */
async function toSweep(page: Page) {
  for (const [i, f] of q.facts.entries()) await expect(page.getByRole('textbox', { name: `Fact ${i + 1}` })).toHaveValue(f);
  await page.getByRole('button', { name: 'Go on to the context' }).click();
  await expect(page.getByRole('heading', { name: 'The product, before the law' })).toBeVisible();
  // A question has no document: nothing is said of what one does or doesn't say.
  await expect(page.getByText("The document doesn't say")).toHaveCount(0);
  const box = (label: string) => page.getByRole('group', { name: label }).getByRole('textbox');
  await box('What does the product do?').fill(q.context.does);
  await box('How does data move through it?').fill(q.context.dataFlow);
  await box('Who uses it?').fill(q.context.users);
  await box('What is the team trying to achieve?').fill(q.context.aim);
  await page.getByRole('radiogroup', { name: 'How far along is it?' }).getByRole('radio', { name: 'About to launch' }).check();
  await page.getByRole('radiogroup', { name: 'Who is it sold to?' }).getByRole('radio', { name: 'Consumers' }).check();
  await page.getByRole('radiogroup', { name: 'What industry or sector does it serve?' }).getByRole('radio', { name: 'No sector with rules of its own' }).check();
  await page.getByRole('button', { name: 'Go on to the sweep' }).click();
  await expect(page.getByRole('heading', { name: 'List the issues you see' })).toBeVisible();
}

test('a typed question: read fact by fact, swept with its coach, a one-way door after launch pressed, a specialist flag, the overall advice, and the export', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', "Chromium runs the flow; this browser runs the file's accessibility pass");
  await toReading(page);
  await toSweep(page);

  await addIssue(page, { title: q.issue.title, area: 'Consumer protection', fact: q.facts[q.issue.fact] });
  await expect(page.getByText(q.coachAdded, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await expect(page.getByText(q.coachDone, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();

  // The call: it cannot be undone, and it follows after launch, with a specialist to ask. The mentor presses on the one-way door.
  await expect(page.getByRole('heading', { name: 'Make a call on each issue' })).toBeVisible();
  const row = issueRow(page, q.issue.title);
  await expect(row).toContainText(q.facts[q.issue.fact]);
  await row.getByRole('group', { name: 'If this turns out to be a mistake, can it be undone?' }).getByRole('radio', { name: 'No' }).check();
  await row.getByRole('textbox', { name: 'Why, in your own words' }).fill(q.issue.fields.undoReason);
  await row.getByRole('group', { name: 'Your call' }).getByRole('radio', { name: 'Can follow after launch' }).check();
  await row.getByRole('textbox', { name: 'Your reason, in your own words' }).fill(q.issue.fields.reason);
  await row.getByRole('checkbox', { name: 'Bring in a specialist' }).check();
  await row.getByRole('textbox', { name: 'What you would ask them' }).fill(q.issue.fields.specialist);
  await row.getByRole('button', { name: 'Save this call' }).click();
  await expect(row.getByText(q.press, { exact: true })).toBeVisible();
  await row.getByRole('textbox', { name: 'Your answer to the mentor' }).fill(q.pressReply);
  await row.getByRole('button', { name: 'Keep my call' }).click();
  await expect(row.getByText(`Your answer to the mentor: ${q.pressReply}`)).toBeVisible();

  // The overall advice, in the learner's words: written, so the mentor does not press on it.
  await page.getByRole('radiogroup', { name: 'Your overall advice to the team' }).getByRole('radio', { name: 'Not yet' }).check();
  await page.getByRole('textbox', { name: 'Your overall advice to the team' }).fill(q.advice);
  await page.getByRole('button', { name: 'Save my advice' }).click();
  await page.getByRole('button', { name: 'Done sorting' }).click();
  await expect(page.getByRole('heading', { name: 'Go deep on the few that matter' })).toBeVisible();

  // The export: the overall advice at the top, then the issue (named by its fact) with its call, reason and question for a specialist;
  // none of the mentor's own lines.
  const { md } = await exportIssues(page);
  const text = md.bytes.toString('utf8');
  const at = [q.advice, q.facts[q.issue.fact], q.issue.fields.reason, q.issue.fields.specialist].map((s) => text.indexOf(s));
  expect(at.every((n) => n >= 0)).toBe(true);
  expect(at[0]).toBeLessThan(at[1]);
  expect(text).toContain('Not yet');
  expect(text).toContain('Can follow after launch');
  for (const never of [...q.hidden, q.coachAdded, q.coachDone, q.press, 'Hidden reading']) expect(text).not.toContain(never);

  await page.getByRole('button', { name: 'Go on to reflect' }).click();
  const pressed = page.getByRole('region', { name: 'Where the mentor pressed' });
  await expect(pressed).toContainText(q.press);
  await expect(pressed).toContainText('You kept your call.');

  expect((await sentCalls(page)).map((c) => c.purpose)).toEqual(['read_own', 'read_issues', 'coach_sweep', 'coach_sweep', 'press_call']);
});

test("accessibility: a question's reading, context, sweep and sort have no serious or critical axe finding", async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
  const found: string[] = [];
  await toReading(page);
  found.push(...(await axeFindings(page, "the question's reading")));
  await toSweep(page);
  await addIssue(page, { title: q.issue.title, area: 'Consumer protection', fact: q.facts[q.issue.fact] });
  await expect(page.getByText(q.coachAdded, { exact: true })).toBeVisible();
  found.push(...(await axeFindings(page, "the question's sweep")));
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await expect(page.getByText(q.coachDone, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();
  await expect(page.getByRole('heading', { name: 'Make a call on each issue' })).toBeVisible();
  found.push(...(await axeFindings(page, "the question's sort")));
  expect(found).toEqual([]);
});
