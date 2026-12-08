// Draft triage and the network (Task 20), on the scripted provider (e2e/scripts/triage-draft.json), whose replies are made in the page
// and send nothing. What this proves: from upload to export no request goes to any host but the page's own, and nothing breaks the
// page's policy; reading a file on the device makes no request at all; and a file that cannot be read is turned away with nothing kept
// and nothing sent. What it does not: a real provider's own requests (the release build's specs cover those), or the Mac window.
import { expect, test } from '@playwright/test';
import {
  addIssue,
  exportIssues,
  firstRunToHome,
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
const [A] = d.issues;

test.beforeEach(async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Chromium only');
  await useTriageScript(page, 'draft');
});

test('from upload to export no request leaves for another host, and reading a file on the device makes none at all', async ({ page, context, baseURL }) => {
  const own = new URL(baseURL!).origin;
  const requested: string[] = [];
  const problems: string[] = [];
  context.on('request', (r) => requested.push(r.url()));
  page.on('worker', (w) => problems.push(`worker ${w.url()}`));
  await context.exposeFunction('reportViolation', (directive: string, url: string) => problems.push(`CSP violation of ${directive}: ${url}`));
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { reportViolation(d: string, u: string): void }).reportViolation(e.effectiveDirective, e.blockedURI);
    });
  });
  // A request to any other origin is refused before it is sent, and recorded.
  const foreign: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own) return route.continue();
    foreign.push(url);
    return route.abort('blockedbyclient');
  });

  await firstRunToHome(page);

  // A scanned PDF: turned away with its line; nothing kept, nothing sent.
  await startTriage(page, 'scan.pdf');
  await expect(page.getByText(/^This PDF has no text to read: /)).toBeVisible();
  expect(await storedTriages(page)).toEqual([]);
  expect(await sentCalls(page)).toEqual([]);
  await page.getByRole('button', { name: 'Cancel' }).click();

  // The agreement once, left at its notice (Go back sends nothing), so the reader's and the triage screen's own code is loaded.
  await startTriage(page, d.file);
  await expect(triageNotice(page)).toBeVisible();
  await triageNotice(page).getByRole('button', { name: 'Go back' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  expect(await sentCalls(page)).toEqual([]);

  // Again: from the file chosen to its notice, not one request of any kind.
  await page.getByRole('button', { name: 'Work through my draft or question' }).click();
  await expect(page.getByRole('heading', { name: 'What are you bringing?' })).toBeVisible();
  const before = requested.length;
  await page.locator('input[data-triage-file]').setInputFiles(`e2e/fixtures/${d.file}`);
  await expect(triageNotice(page)).toBeVisible();
  expect(requested.slice(before)).toEqual([]);
  // One: Go back at the first upload's first notice removed it (the lead's ruling on A7, Task 21 follow-on).
  expect(await storedTriages(page)).toHaveLength(1);

  // On to the export.
  await sendTriageNotice(page);
  await page.getByRole('button', { name: 'Go on to the context' }).click();
  await page.getByRole('radiogroup', { name: 'Which side are you on?' }).getByRole('radio', { name: 'The customer' }).check();
  await page.getByRole('radiogroup', { name: 'What is at stake?' }).getByRole('radio', { name: d.stakesLine }).check();
  await page.getByRole('radiogroup', { name: 'How much leverage do you have?' }).getByRole('radio', { name: d.leverageLine }).check();
  await page.getByRole('button', { name: 'Go on to the sweep' }).click();
  await expect(page.getByText('The mentor is still reading the document. You can keep going.')).toHaveCount(0);
  await addIssue(page, { title: A.title, area: 'Liability', quote: A.quote });
  await page.getByRole('button', { name: 'Done with the sweep' }).click();
  await page.getByRole('button', { name: 'Go on to the sort' }).click();
  await saveDraftCall(page, A);
  await expect(issueRow(page, A.title).getByText(d.press, { exact: true })).toBeVisible();
  const { md, docx } = await exportIssues(page);
  expect(md.bytes.length).toBeGreaterThan(0);
  expect(docx.bytes.length).toBeGreaterThan(0);
  expect((await sentCalls(page)).map((c) => c.purpose)).toEqual(['read_structure', 'read_issues', 'coach_sweep', 'coach_sweep', 'press_call']);

  expect(foreign, 'requests to another origin, aborted before they were sent').toEqual([]);
  expect(requested.filter((u) => !u.startsWith(own) && !/^(data|blob):/.test(u))).toEqual([]);
  expect(problems).toEqual([]);
});
