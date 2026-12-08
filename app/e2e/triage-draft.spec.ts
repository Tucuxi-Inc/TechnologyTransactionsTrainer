// Draft triage end to end on a draft agreement (Task 20), on the scripted provider (e2e/scripts/triage-draft.json, replayed through the
// engine by src/engine/triage/e2e-triage-scripts.test.ts with the same words, e2e/triage-words.ts). What this proves: the app's own
// screens, storage, engine and exports carry a PDF from upload to reflect, with the notice before any call, the learner's corrections and
// calls kept, the coach and the press where the engine says they are due, a depth session that comes back to the triage, and exports
// that hold the learner's words in their order and none of the mentor's hidden reading. What it does not: any real provider's call.
// Chromium runs the flow; WebKit runs this file's accessibility pass only (playwright.config.ts).
import { strFromU8, unzipSync } from 'fflate';
import { expect, test } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import {
  addIssue,
  axeFindings,
  depthSession,
  exportIssues,
  firstRunToHome,
  heldQuote,
  HOME_HEADING,
  issueRow,
  saveDraftCall,
  sendTriageNotice,
  sentCalls,
  startTriage,
  storedTriages,
  triageNotice,
  useTriageScript,
} from './helpers';
import { WORDS } from './triage-words';

const d = WORDS.draft;
const AREA = { liability: 'Liability', term_and_exit: 'Term and exit', warranties: 'Warranties' } as const;
const [A, B, C] = d.issues;

test.beforeEach(async ({ page }) => {
  await useTriageScript(page, 'draft');
});

test('a draft agreement from upload to reflect: notice, reading corrected, context, sweep with its coach, sort with a press, depth, revise, export', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', "Chromium runs the flow; this browser runs the file's accessibility pass");
  await firstRunToHome(page);
  expect(await sentCalls(page)).toEqual([]);

  // The notice names the provider and the model, and nothing is sent until Send.
  await startTriage(page, d.file);
  await expect(triageNotice(page)).toContainText('Your document will be sent to the scripted test provider, model scripted.');
  expect(await sentCalls(page)).toEqual([]);
  await sendTriageNotice(page);

  // The reading, corrected in the learner's words, and kept so.
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads your document' })).toBeVisible();
  const kind = page.getByRole('textbox', { name: 'Kind of agreement' });
  await expect(kind).toHaveValue('Master services agreement');
  await kind.fill(d.agreementAsCorrected);
  await page.getByRole('textbox', { name: /^Sections / }).nth(1).fill(d.partAsCorrected);
  await page.getByRole('button', { name: 'Go on to the context' }).click();
  await expect(page.getByRole('heading', { name: 'The deal, before the clauses' })).toBeVisible();
  const [kept] = (await storedTriages(page)) as { reading: { agreement: string; parts: { title: string }[] } }[];
  expect(kept.reading.agreement).toBe(d.agreementAsCorrected);
  expect(kept.reading.parts.map((p) => p.title)).toEqual(['Opening and definitions', d.partAsCorrected, 'Protections', 'Liability and general terms']);

  // The context: the side, what the business needs and what the deal is worth, and the two poles as the sentences they are.
  await page.getByRole('radiogroup', { name: 'Which side are you on?' }).getByRole('radio', { name: 'The customer' }).check();
  await page.getByRole('textbox', { name: 'What does the business need from this deal?' }).fill(d.context.needs);
  await page.getByRole('textbox', { name: 'What is the deal worth?' }).fill(d.context.value);
  await page.getByRole('radiogroup', { name: 'What is at stake?' }).getByRole('radio', { name: d.stakesLine }).check();
  await page.getByRole('radiogroup', { name: 'How much leverage do you have?' }).getByRole('radio', { name: d.leverageLine }).check();
  await page.getByRole('button', { name: 'Go on to the sweep' }).click();

  // The sweep: the hidden reading finishes in the background and is never shown.
  await expect(page.getByRole('heading', { name: 'List the issues you see' })).toBeVisible();
  await expect(page.getByText('The mentor is still reading the document. You can keep going.')).toHaveCount(0);
  for (const h of d.hidden) await expect(page.getByText(h)).toHaveCount(0);

  // Three issues. The first is quoted by the pointer's own drag; at guided the coach asks as it is added, about the earlier area
  // the learner has not reached.
  await addIssue(page, { title: A.title, area: AREA[A.area], quote: A.quote }, 'drag');
  await expect(page.getByText(d.coachAdded, { exact: true })).toBeVisible();
  await addIssue(page, { title: B.title, area: AREA[B.area], quote: B.quote });
  await addIssue(page, { title: C.title, area: AREA[C.area], quote: C.quote });
  await expect(heldQuote(page)).toHaveCount(0);
  // Neither of the later two left a coach due: one coach line still.
  expect((await sentCalls(page)).filter((c) => c.purpose === 'coach_sweep')).toHaveLength(1);
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await expect(page.getByText(d.coachDone, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();

  // The sort: the cap traded and pressed, the answer given and the call kept; the two fights not pressed.
  await expect(page.getByRole('heading', { name: 'Make a call on each issue' })).toBeVisible();
  await saveDraftCall(page, A);
  await expect(issueRow(page, A.title).getByText(d.press, { exact: true })).toBeVisible();
  await issueRow(page, A.title).getByRole('textbox', { name: 'Your answer to the mentor' }).fill(d.pressReply);
  await issueRow(page, A.title).getByRole('button', { name: 'Keep my call' }).click();
  await expect(issueRow(page, A.title).getByText(`Your answer to the mentor: ${d.pressReply}`)).toBeVisible();
  for (const i of [B, C]) {
    await saveDraftCall(page, i);
    await expect(issueRow(page, i.title).getByText('Saved.')).toBeVisible();
  }
  expect((await sentCalls(page)).filter((c) => c.purpose === 'press_call')).toHaveLength(1);
  // The order: the warranties moved above ending for breach.
  await page.getByRole('button', { name: `Move up: ${C.title}` }).click();
  await expect.poll(() => page.getByRole('article').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).toEqual([A.title, C.title, B.title]);
  await page.getByRole('button', { name: 'Done sorting' }).click();

  // Depth: one issue through a whole own session, back to the triage, its outcome on its row, and the call revised.
  await expect(page.getByRole('heading', { name: 'Go deep on the few that matter' })).toBeVisible();
  await page.getByRole('button', { name: `Go deep on this issue ${A.title}` }).click();
  await depthSession(page);
  const row = issueRow(page, A.title);
  await expect(row.getByText('You worked through this issue in depth.')).toBeVisible();
  await row.getByRole('button', { name: 'Revise my call' }).click();
  await row.getByRole('textbox', { name: 'Your reason, in your own words' }).fill(d.revised.reason);
  await row.getByRole('textbox', { name: 'What you will ask for' }).fill(d.revised.ask);
  await row.getByRole('button', { name: 'Save this call' }).click();
  await expect(row.getByText('Your revised call is saved, and your habit map with it.')).toBeVisible();

  // The exports: the learner's reasons in their order (the revised one first), and nothing of the coach, the press or the hidden reading.
  const { md, docx } = await exportIssues(page);
  expect(md.name).toMatch(/\.md$/);
  const text = md.bytes.toString('utf8');
  const at = [d.revised.reason, C.reason, B.reason].map((r) => text.indexOf(r));
  expect(at.every((n) => n >= 0)).toBe(true);
  expect([...at].sort((x, y) => x - y)).toEqual(at);
  expect(text).not.toContain(A.reason);
  for (const never of [...d.hidden, d.coachAdded, d.coachDone, 'Hidden reading']) expect(text).not.toContain(never);
  expect(docx.name).toMatch(/\.docx$/);
  const xml = strFromU8(unzipSync(new Uint8Array(docx.bytes))['word/document.xml']);
  const inWord = [d.revised.reason, C.reason, B.reason].map((r) => xml.indexOf(r));
  expect(inWord.every((n) => n >= 0)).toBe(true);
  expect([...inWord].sort((x, y) => x - y)).toEqual(inWord);
  expect(xml).not.toContain('Hidden reading');

  // Reflect: where the mentor pressed, and the call kept; then finished.
  await page.getByRole('button', { name: 'Go on to reflect' }).click();
  await expect(page.getByRole('heading', { name: 'Looking back on this triage' })).toBeVisible();
  const pressed = page.getByRole('region', { name: 'Where the mentor pressed' });
  await expect(pressed).toContainText(d.press);
  await expect(pressed).toContainText('You kept your call.');
  await page.getByRole('button', { name: 'Finish this triage' }).click();
  await expect(page.getByText('This triage is finished. Your issues list stays here to export.')).toBeVisible();

  // Every call, once, in order: nothing sent before the notice, and nothing more.
  expect((await sentCalls(page)).map((c) => c.purpose)).toEqual([
    'read_structure', 'read_issues', 'coach_sweep', 'coach_sweep', 'press_call',
    'read_own', 'plan_own', 'read_answer', 'acknowledge', 'draft_note', 'reflect_narrative', 'variant',
  ]);

  // The habit map: the habit the cap's call moved carries the triage as its evidence.
  await page.getByRole('button', { name: 'Back to Home' }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.getByRole('button', { name: 'See your habit map' }).click();
  const list = page.getByRole('button', { name: 'List', exact: true });
  if ((await list.getAttribute('aria-pressed')) !== 'true') await list.click();
  await page.getByTestId('map-list').getByRole('button', { name: /^Who else is affected, / }).click();
  const evidence = page.getByRole('dialog', { name: 'Who else is affected' }).getByRole('list', { name: 'Your evidence' });
  await expect(evidence).toContainText(`From a triage: ${d.title}`);
});

test('a scanned PDF is turned away with its line: nothing kept, nothing sent', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', "Chromium runs the flow; this browser runs the file's accessibility pass");
  await firstRunToHome(page);
  await startTriage(page, 'scan.pdf');
  await expect(page.getByRole('status').filter({ hasText: 'This PDF has no text to read' })).toHaveText(
    'This PDF has no text to read: its pages look like scanned images, and the app cannot read scanned pages. Nothing was stored or sent.',
  );
  await expect(triageNotice(page)).toHaveCount(0);
  expect(await storedTriages(page)).toEqual([]);
  expect(await sentCalls(page)).toEqual([]);
});

test('accessibility: the draft triage screens, from the start to the depth step, have no serious or critical axe finding', async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
  const found: string[] = [];
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'Work through my draft or question' }).click();
  await expect(page.getByRole('heading', { name: 'What are you bringing?' })).toBeVisible();
  found.push(...(await axeFindings(page, 'the start')));
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await startTriage(page, d.file);
  await expect(triageNotice(page)).toBeVisible();
  found.push(...(await axeFindings(page, 'the notice')));
  await sendTriageNotice(page);
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads your document' })).toBeVisible();
  found.push(...(await axeFindings(page, 'the reading')));
  await page.getByRole('button', { name: 'Back to Home' }).click();
  await page.getByRole('button', { name: `Continue ${d.title}` }).click();
  await page.getByRole('button', { name: 'Go on to the context' }).click();
  await expect(page.getByRole('heading', { name: 'The deal, before the clauses' })).toBeVisible();
  found.push(...(await axeFindings(page, 'the context')));
  await page.getByRole('button', { name: 'Back to Home' }).click();
  // The rest from the context on, as the flow's own helper walks it.
  await page.getByRole('button', { name: `Continue ${d.title}` }).click();
  await page.getByRole('radiogroup', { name: 'Which side are you on?' }).getByRole('radio', { name: 'The customer' }).check();
  await page.getByRole('radiogroup', { name: 'What is at stake?' }).getByRole('radio', { name: d.stakesLine }).check();
  await page.getByRole('radiogroup', { name: 'How much leverage do you have?' }).getByRole('radio', { name: d.leverageLine }).check();
  await page.getByRole('button', { name: 'Go on to the sweep' }).click();
  await expect(page.getByText('The mentor is still reading the document. You can keep going.')).toHaveCount(0);
  await addIssue(page, { title: A.title, area: AREA[A.area], quote: A.quote });
  await expect(page.getByText(d.coachAdded, { exact: true })).toBeVisible();
  found.push(...(await axeFindings(page, 'the sweep')));
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await expect(page.getByText(d.coachDone, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();
  await saveDraftCall(page, A);
  await expect(issueRow(page, A.title).getByText(d.press, { exact: true })).toBeVisible();
  found.push(...(await axeFindings(page, 'the sort')));
  await issueRow(page, A.title).getByRole('textbox', { name: 'Your answer to the mentor' }).fill(d.pressReply);
  await issueRow(page, A.title).getByRole('button', { name: 'Keep my call' }).click();
  await page.getByRole('button', { name: 'Done sorting' }).click();
  await expect(page.getByRole('heading', { name: 'Go deep on the few that matter' })).toBeVisible();
  found.push(...(await axeFindings(page, 'the depth step')));
  await page.getByRole('button', { name: 'Go on to reflect' }).click();
  await expect(page.getByRole('heading', { name: 'Looking back on this triage' })).toBeVisible();
  found.push(...(await axeFindings(page, 'reflect')));
  expect(found).toEqual([]);
});
