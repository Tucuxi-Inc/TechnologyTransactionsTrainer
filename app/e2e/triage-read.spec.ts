// The draft-triage reader (Task 2) in a real browser, under the page's real Content-Security-Policy (worker-src 'none', no eval), on
// the end-to-end build: a PDF and a .docx read through `window.__tttE2E.readDocument` (src/provider/e2e-harness.ts, test builds only),
// which loads the reader as the app will, by loadReader's dynamic import. Run in Chromium and WebKit (playwright.config.ts).
// What this proves: pdf.js (its worker module imported on the page's own thread) and fflate with DOMParser read the fixtures in each
// browser with no policy violation, no worker, and no request to any host but the page's own. What it does not: the triage screens
// (none yet), or the Mac window's own tauri:// page (the desktop page check is where that is shown).
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import { firstRunToHome, startSession } from './helpers';

type DocLine = { text: string; page: number | null; number: string | null; heading: boolean };
type DocRead = { ok: true; kind: string; name: string; lines: DocLine[]; pages: number | null } | { ok: false; why: string };
type ReaderWindow = { __tttE2E?: { readDocument?(file: { name: string; bytes: ArrayBuffer }): Promise<DocRead> } };

const fixture = (name: string): number[] => Array.from(readFileSync(`src/doc/fixtures/${name}`));

test('the reader takes the text of a PDF and a .docx in the page, with no policy violation and no other host', async ({ page, context, baseURL, browserName }) => {
  // In WebKit a locked screen takes no click: the spec is skipped, saying so, never passed.
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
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
  // A request to any other origin is refused before it is sent, and recorded: the reader must not try.
  const foreign: string[] = [];
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own) return route.continue();
    foreign.push(url);
    return route.abort('blockedbyclient');
  });

  // The hook is made with the page's first scripted provider: past setup, and into a session if Home has not made one yet.
  await firstRunToHome(page);
  const hooked = () => page.evaluate(() => typeof (window as ReaderWindow).__tttE2E?.readDocument === 'function');
  if (!(await hooked())) await startSession(page);
  expect(await hooked()).toBe(true);

  const read = (name: string) =>
    page.evaluate(
      ({ name, bytes }) => (window as ReaderWindow).__tttE2E!.readDocument!({ name, bytes: new Uint8Array(bytes).buffer }),
      { name, bytes: fixture(name) },
    );

  const pdf = await read('msa-numbered.pdf');
  if (!pdf.ok) throw new Error(`msa-numbered.pdf not read: ${pdf.why}`);
  expect(pdf.kind).toBe('pdf');
  expect(pdf.pages).toBe(3);
  expect(pdf.lines).toHaveLength(38);
  expect(pdf.lines.filter((l) => l.page === 3)).toHaveLength(11);
  expect(pdf.lines.find((l) => l.text.startsWith('9.2 '))?.page).toBe(3);

  const docx = await read('msa-autonumber.docx');
  if (!docx.ok) throw new Error(`msa-autonumber.docx not read: ${docx.why}`);
  expect(docx.kind).toBe('docx');
  expect(docx.lines).toHaveLength(12);
  expect(docx.lines.filter((l) => l.number).map((l) => l.number)).toEqual(['1', '1.1', '1.2', '2', '2.1']);

  // A refusal in the page too: the password check is pdf.js's own, in this browser.
  expect(await read('encrypted.pdf')).toEqual({ ok: false, why: 'encrypted' });

  // pdf.js's worker module came as a script from the page's own origin (not a Worker, which the policy blocks).
  expect(requested.some((u) => u.startsWith(own) && /pdf\.worker/.test(u))).toBe(true);
  expect(problems).toEqual([]);
  expect(foreign).toEqual([]);
  expect(requested.filter((u) => !u.startsWith(own) && !/^(data|blob|about):/.test(u))).toEqual([]);
});
