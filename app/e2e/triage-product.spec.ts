// Draft triage end to end on a product document (Task 20), on the scripted provider (e2e/scripts/triage-product.json, replayed through
// the engine by src/engine/triage/e2e-triage-scripts.test.ts with the same words, e2e/triage-words.ts). What this proves: a PRD that is
// silent on most product questions is read as a product document; the context shows the document's own words where it has them and
// says where it has none; the coach asks, at guided, about what the document leaves out, and a silence the learner says the document
// does address is never raised again; a gap is kept with the learner's question and pressed once on the team's goal, the press
// proposing nothing; the export holds the gap and the overall advice and none of the mentor's own lines. What it does not: any real
// provider's call. Chromium runs the flow; WebKit runs this file's accessibility pass only (playwright.config.ts).
import { expect, test, type Page } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import {
  addIssue,
  axeFindings,
  exportIssues,
  firstRunToHome,
  issueRow,
  MENTOR_STILL_READING,
  sendTriageNotice,
  sentCalls,
  startTriage,
  storedTriages,
  triageNotice,
  useTriageScript,
} from './helpers';
import { WORDS } from './triage-words';

const p = WORDS.product;
const DOES_ADDRESS = 'The document does address this';

test.beforeEach(async ({ page }) => {
  await useTriageScript(page, 'product');
});

/** Home to the product context, the PRD uploaded, the notice sent and the reading checked as a product document. */
async function toContext(page: Page) {
  await firstRunToHome(page);
  await startTriage(page, p.file);
  await expect(triageNotice(page)).toContainText('Your document will be sent to the scripted test provider, model scripted.');
  await sendTriageNotice(page);
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads your document' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'A product document' })).toBeChecked();
  await expect(page.getByRole('textbox', { name: 'The product or feature it describes' })).toHaveValue('Order status texts');
  await page.getByRole('button', { name: 'Go on to the context' }).click();
  await expect(page.getByRole('heading', { name: 'The product, before the law' })).toBeVisible();
}

/** The context set: the three answers the document lacks, its own words kept for the fourth, and the stage, audience and sector. */
async function setContext(page: Page) {
  const box = (q: string) => page.getByRole('group', { name: q }).getByRole('textbox');
  await box('What does the product do?').fill(p.context.does);
  await box('Who uses it?').fill(p.context.users);
  await box('What is the team trying to achieve?').fill(p.context.aim);
  await page.getByRole('radiogroup', { name: 'How far along is it?' }).getByRole('radio', { name: 'Being built' }).check();
  await page.getByRole('radiogroup', { name: 'Who is it sold to?' }).getByRole('radio', { name: 'Consumers' }).check();
  await page.getByRole('radiogroup', { name: 'What industry or sector does it serve?' }).getByRole('radio', { name: 'No sector with rules of its own' }).check();
  await page.getByRole('button', { name: 'Go on to the sweep' }).click();
  await expect(page.getByRole('heading', { name: 'List the issues you see' })).toBeVisible();
  await expect(page.getByText(MENTOR_STILL_READING)).toHaveCount(0);
}

/** The gap: what the document leaves out, under consumer protection, with the learner's question for the team. */
async function addGap(page: Page) {
  const form = page.getByRole('group', { name: "Add something the document doesn't address" });
  await form.getByRole('textbox', { name: 'What it leaves out, in your words' }).fill(p.gap.topic);
  await form.getByRole('combobox', { name: 'Its area' }).selectOption({ label: 'Consumer protection' });
  await form.getByRole('textbox', { name: 'Question for the team' }).fill(p.gap.question);
  await form.getByRole('button', { name: "Add something the document doesn't address" }).click();
  await expect(form.getByRole('textbox', { name: 'What it leaves out, in your words' })).toHaveValue('');
}

test('a product document: its own words in the context, the coach on what it leaves out, a gap pressed on the goal, and the export', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', "Chromium runs the flow; this browser runs the file's accessibility pass");
  await toContext(page);

  // The document's own words for how data moves; for the rest, it says the document doesn't.
  const group = (q: string) => page.getByRole('group', { name: q });
  await expect(group('How does data move through it?')).toContainText("The document's words:");
  await expect(group('How does data move through it?').locator('q')).toHaveText(p.dataFlow);
  await expect(group('How does data move through it?').getByRole('textbox')).toHaveValue(p.dataFlow);
  for (const q of ['What does the product do?', 'Who uses it?', 'What is the team trying to achieve?']) {
    await expect(group(q)).toContainText("The document doesn't say");
    await expect(group(q)).not.toContainText("The document's words:");
  }
  await setContext(page);

  // A passage issue quoted from the Experience section: at guided the coach asks about permission to receive texts, as a question for
  // the team.
  await addIssue(page, { title: p.passage.title, area: 'Consumer protection', quote: p.passage.quote });
  const [kept] = (await storedTriages(page)) as { issues: { quote: { sectionId: string } | null }[] }[];
  expect(kept.issues[0].quote?.sectionId).toBe('s4');
  await expect(page.getByRole('region', { name: 'Your document' }).getByRole('region', { name: 'Experience' })).toContainText(p.passage.quote);
  await expect(page.getByText(p.coachTexts, { exact: true })).toBeVisible();

  // The gap, kept with the learner's question: no coach is due on it.
  await addGap(page);
  await expect(page.getByText(`Question for the team: ${p.gap.question}`)).toBeVisible();
  expect((await sentCalls(page)).filter((c) => c.purpose === 'coach_sweep')).toHaveLength(1);

  // Done: the coach raises a silence; the learner says the document does address it, and it is not raised again.
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await expect(page.getByText(p.coachDismissed, { exact: true })).toBeVisible();
  // Each line raised from a silence carries the button: the permission line's and this one's. This one's is the later.
  const dismissals = page.getByRole('button', { name: DOES_ADDRESS });
  await expect(dismissals).toHaveCount(2);
  await dismissals.last().click();
  await expect(dismissals).toHaveCount(1);
  await expect.poll(async () => ((await storedTriages(page))[0] as { hidden: { dismissed: string[] } }).hidden.dismissed).toEqual(['data_stored']);
  await page.getByRole('button', { name: 'Nudge me' }).click();
  await expect(page.getByText(p.coachAfter, { exact: true })).toBeVisible();
  await expect(page.getByText(p.coachDismissed, { exact: true })).toHaveCount(1);
  expect(((await storedTriages(page))[0] as { hidden: { dismissed: string[] } }).hidden.dismissed).toEqual(['data_stored']);
  await page.getByRole('button', { name: 'Go on to the sort' }).click();

  // The sort: the gap as a change before launch that cannot be undone, with its cost and no lighter alternative. One press, on the
  // team's goal, that proposes nothing: the alternative stays the learner's to write.
  await expect(page.getByRole('heading', { name: 'Make a call on each issue' })).toBeVisible();
  const gap = issueRow(page, p.gap.topic);
  await expect(gap).toContainText('Not addressed in the document');
  await gap.getByRole('group', { name: 'If this turns out to be a mistake, can it be undone?' }).getByRole('radio', { name: 'No' }).check();
  await gap.getByRole('textbox', { name: 'Why, in your own words' }).fill(p.gap.fields.undoReason);
  await gap.getByRole('group', { name: 'Your call' }).getByRole('radio', { name: 'Change before launch' }).check();
  await gap.getByRole('textbox', { name: 'The change you would require' }).fill(p.gap.fields.ask);
  await gap.getByRole('textbox', { name: 'What it costs the team' }).fill(p.gap.fields.cost);
  await gap.getByRole('textbox', { name: 'Your reason, in your own words' }).fill(p.gap.fields.reason);
  await gap.getByRole('button', { name: 'Save this call' }).click();
  await expect(gap.getByText(p.press, { exact: true })).toBeVisible();
  await expect(gap.getByRole('textbox', { name: /^The lighter change or alternative/ })).toHaveValue('');
  expect((await sentCalls(page)).filter((c) => c.purpose === 'press_call')).toHaveLength(1);

  // The overall advice.
  await page.getByRole('radiogroup', { name: 'Your overall advice to the team' }).getByRole('radio', { name: 'Launch with these changes' }).check();
  await page.getByRole('textbox', { name: 'Your overall advice to the team' }).fill(p.advice);
  await page.getByRole('button', { name: 'Save my advice' }).click();

  // The export: the overall advice at the top, the gap's row with its question, and none of the coach's or the hidden reading's words.
  const { md } = await exportIssues(page);
  const text = md.bytes.toString('utf8');
  const advice = text.indexOf(p.advice);
  expect(advice).toBeGreaterThanOrEqual(0);
  expect(text).toContain('Launch with these changes');
  const row = text.split('\n').find((l) => l.includes(p.gap.question)) ?? '';
  expect(row).toContain('Not addressed in the document');
  expect(row).toContain(p.gap.topic);
  expect(advice).toBeLessThan(text.indexOf(row));
  // The passage's row, by its quote (the list names a passage by its words, not by the learner's title).
  const passage = text.indexOf(`“${p.passage.quote}”`);
  expect(passage).toBeGreaterThan(advice);
  for (const never of [...p.hidden, p.coachTexts, p.coachDismissed, p.coachAfter, p.press, 'Hidden reading']) expect(text).not.toContain(never);

  expect((await sentCalls(page)).map((c) => c.purpose)).toEqual(['read_structure', 'read_issues', 'coach_sweep', 'coach_sweep', 'coach_sweep', 'press_call']);
});

test('accessibility: a product document\'s context, sweep and sort have no serious or critical axe finding', async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
  const found: string[] = [];
  await toContext(page);
  found.push(...(await axeFindings(page, 'the product context')));
  await setContext(page);
  await addGap(page);
  found.push(...(await axeFindings(page, 'the product sweep')));
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  // The script's replies come in order: the first coach line here is its first.
  await expect(page.getByText(p.coachTexts, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();
  await expect(page.getByRole('heading', { name: 'Make a call on each issue' })).toBeVisible();
  await issueRow(page, p.gap.topic).getByRole('group', { name: 'Your call' }).getByRole('radio', { name: 'Change before launch' }).check();
  found.push(...(await axeFindings(page, 'the product sort')));
  expect(found).toEqual([]);
});
