// What the production build does on the network, through the gated path a learner takes: the agreement before first use (I agree), the
// sample (the scripted seed session of a first run) and provider setup, the "Give me a scenario" door, an own session, and every section
// of Settings, ending in Erase. The network is
// intercepted at the context: every request is recorded, any host but the app's own is aborted before it is sent, and the spec fails on
// any such attempt. The one exception is Ollama's local address, which the learner chooses in setup and which this spec answers itself
// (the real Ollama code runs against it; nothing leaves the machine and no model is reached). A request to any other host, including
// Anthropic's and any font or CDN, fails the spec.
//
// What this does and does not show. The production build has no scripted provider, so the model's replies in the own session are
// those of e2e/scripts/own-session.json, given back by the Ollama fake in this file. A reply is matched to a call by the shape the app
// asked for (a structured call by the keys its schema names, a text call by being a stream), taking the first script entry of that
// shape not yet used; a call that finds no entry is recorded and fails the spec. So the own session and Settings run for real through
// the app's own provider code, but what a real model would say is not exercised, and a real provider's hosts other than Ollama's local
// address are not contacted (a learner with an Anthropic key would reach api.anthropic.com, the one other host the policy allows; this
// spec uses no key).
// A seed session cannot be scripted on this build: every bundled seed (a scenario that is not the sample) names a sample-only card, so
// the production door writes a scenario instead (cards.spec.ts says the same). What is covered of it is the door's first call: it is
// sent to the Ollama fake alone and held, then cancelled. A whole written scenario is not walked: its replies are written against the
// tests' frozen content, and hand-fitting them to the real catalog would be per-scenario tuning. The sample session of the first run
// is the scripted session of this build, and it runs here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page, type Route } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';
import {
  addIssue,
  exportIssues,
  HOME_HEADING,
  issueRow,
  OWN_ANSWER,
  OWN_TEXT,
  OWN_TITLE,
  saveDraftCall,
  sendTriageNotice,
  startTriage,
  storedTriages,
  triageNotice,
  withoutLessOrAsk,
} from '../e2e/helpers';
import { WORDS } from '../e2e/triage-words';
import { UPLOAD_LEGAL } from '../src/legal/upload';
import { agree, cardChunks, FAKE_MODEL, fakeNetwork, firstRunToHome, installed, OLLAMA_ORIGIN, requireDrivable, scenarios } from './helpers';

test.skip(({ browserName }) => browserName !== 'chromium' || !installed('chromium'), 'Chromium only');
test.beforeEach(async ({ page, browserName }) => {
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
});

interface Entry { purpose: string; reply: unknown }
const scriptFile = (name: string): Entry[] => JSON.parse(readFileSync(fileURLToPath(new URL(`../e2e/scripts/${name}.json`, import.meta.url)), 'utf8'));

/** The replies the Ollama fake gives the session calls, in the shape each call asks for. */
class Replies {
  private left: Entry[] = [];
  /** Calls no remaining entry fits. */
  readonly unmatched: string[] = [];
  /** How many calls were answered from the script. */
  answered = 0;
  load(name: string) {
    this.left = scriptFile(name);
  }
  remaining() {
    return this.left.length;
  }
  take(stream: boolean, properties: string[]): unknown | undefined {
    const i = this.left.findIndex((e) => {
      if (stream) return typeof e.reply === 'string';
      if (typeof e.reply !== 'object' || e.reply === null || Array.isArray(e.reply)) return false;
      const keys = Object.keys(e.reply);
      return keys.length > 0 && keys.every((k) => properties.includes(k));
    });
    if (i < 0) return undefined;
    this.answered += 1;
    return this.left.splice(i, 1)[0]!.reply;
  }
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };

/** In front of fakeNetwork's own Ollama answers: a chat the session script answers is answered here, anything else falls through to it. */
async function scriptSession(page: Page, replies: Replies) {
  await page.context().route(`${OLLAMA_ORIGIN}/api/chat`, async (route: Route) => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fallback();
    type Schema = { properties?: Record<string, { items?: { properties?: { id?: { enum?: string[] } } } }> };
    const body = JSON.parse(req.postData() ?? '{}') as { model: string; format?: Schema; stream?: boolean };
    const properties = Object.keys(body.format?.properties ?? {});
    // The model check of setup and Settings ("ready") is the base fake's.
    if (properties.includes('ready')) return route.fallback();
    // So is the door's situation write, which the base fake records and holds unanswered.
    if (properties.includes('brief') && properties.includes('variant')) return route.fallback();
    let reply = replies.take(body.stream === true, properties);
    // The script's own reading names the tests' cards. The production catalog offers the reading its own set of cards (the enum of
    // the schema it sent), so the script's picks are taken in order from that set: one rule for any catalog, no card named here.
    const offered = body.format?.properties?.cards?.items?.properties?.id?.enum;
    if (typeof reply === 'object' && reply !== null && Array.isArray((reply as { cards?: unknown }).cards) && offered?.length) {
      const r = reply as { cards: { id: string }[] };
      reply = { ...r, cards: r.cards.slice(0, offered.length).map((c, i) => ({ ...c, id: offered[i]! })) };
    }
    if (reply === undefined) {
      replies.unmatched.push(`${body.stream ? 'text' : `structured {${properties.join(',')}}`}`);
      return route.fulfill({ status: 500, headers: CORS, contentType: 'application/json', body: '{"error":"no scripted reply"}' });
    }
    if (typeof reply === 'string') {
      const lines = [{ message: { role: 'assistant', content: reply }, done: false }, { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' }];
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/x-ndjson', body: lines.map((l) => JSON.stringify({ model: body.model, ...l })).join('\n') + '\n' });
    }
    return route.fulfill({
      status: 200,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify({ model: body.model, message: { role: 'assistant', content: JSON.stringify(reply) }, done: true, done_reason: 'stop' }),
    });
  });
}

/** Home to the own session's end, on the production build's wording (the provider is Ollama here, not the scripted test one). */
async function ownSession(page: Page) {
  await page.getByRole('button', { name: 'Bring my own' }).click();
  await expect(page.getByRole('heading', { name: 'Bring your own' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Your situation' }).fill(OWN_TEXT);
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  const notice = page.getByRole('dialog', { name: 'Before you send this' });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
  await page.getByRole('button', { name: "That's right" }).click();

  await page.getByRole('textbox', { name: 'Your question' }).fill('What exactly did the order form promise?');
  await page.getByRole('textbox', { name: 'What you know' }).fill('It lists three features and no uptime figure.');
  await page.getByRole('button', { name: 'Save what I know' }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('When did the reseller first complain?');
  await page.getByRole('button', { name: "I'd need to find out" }).click();
  await page.getByRole('button', { name: "I'm ready" }).click();

  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await page.getByLabel('Your answer', { exact: true }).fill(OWN_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Where it showed' })).toContainText('Scripted own acknowledgement');
  await page.getByRole('button', { name: 'Next' }).click();
  for (const n of [2, 3]) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of 3` })).toBeVisible();
    await page.getByRole('button', { name: 'Show me' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
  }
  await expect(page.getByRole('heading', { name: 'Advise: write your advice' })).toBeVisible();
  await page.getByRole('radio', { name: 'A client' }).check();
  await page.getByRole('textbox', { name: 'Your advice' }).fill('Not yet. I need to know what the order form promised before we offer anything back.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted own margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByText(/^Scripted own narrative: /)).toBeVisible();
  await page.getByRole('textbox', { name: 'Your reply to the hypothetical' }).fill('Then the open invoices become part of what we negotiate.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted own hypothetical note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Your own scenarios' }).getByRole('listitem')).toHaveText([new RegExp(OWN_TITLE)]);
}

test('the production build contacts no other host through first run, a session, an own session and Settings', async ({ page, context, baseURL }) => {
  await withoutLessOrAsk(page);
  const own = new URL(baseURL!).host;
  const ollama = new URL(OLLAMA_ORIGIN).host;
  const hosts = new Set<string>();
  const seen: string[] = [];
  // Things the app has none of: any of these appearing at all fails the test.
  const forbidden: string[] = [];
  const note = (url: string) => {
    const u = new URL(url);
    // data: and blob: URLs never leave the page.
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
    hosts.add(u.host);
    seen.push(url);
  };
  context.on('request', (r) => note(r.url()));
  context.on('requestfailed', (r) => note(r.url()));
  context.on('serviceworker', (w) => forbidden.push(`service worker ${w.url()}`));
  context.on('page', (p) => {
    if (p !== page) forbidden.push(`new page or tab ${p.url()}`);
  });
  page.on('popup', (p) => forbidden.push(`popup ${p.url()}`));
  page.on('websocket', (ws) => forbidden.push(`WebSocket ${ws.url()}`));
  page.on('worker', (w) => forbidden.push(`worker ${w.url()}`));
  // The policy may stop a request before the network sees it; a blocked URL still counts as a host contacted.
  await context.exposeFunction('reportViolation', (directive: string, url: string) => {
    forbidden.push(`CSP violation of ${directive}: ${url}`);
    if (/^https?:|^wss?:/.test(url)) note(url);
  });
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { reportViolation(d: string, u: string): void }).reportViolation(e.effectiveDirective, e.blockedURI);
    });
  });

  // fakeNetwork aborts and records any host that is neither the app's own nor Ollama's local address; the session's replies come first.
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  const replies = new Replies();
  await scriptSession(page, replies);

  // The agreement is the first thing the app asks: nothing but the app's own files is requested until it is agreed to.
  await page.goto('/');
  const dialog = page.getByRole('dialog', { name: 'Before you begin' });
  await expect(dialog).toBeVisible();
  expect(seen.filter((u) => new URL(u).host !== own), 'before I agree').toEqual([]);

  // First run: the agreement (I agree), the sample, and provider setup against the Ollama fake. It opens the page afresh and agrees.
  await firstRunToHome(page);
  // The door: on the production catalog every bundled seed names a sample-only card, so "Give me a scenario" is not a seed session but
  // writes a scenario, and the situation's first call goes to the Ollama fake, which holds it. A seed offered one day would need
  // scripting here; failing says so, rather than walking a different path unseen.
  expect(scenarios().seed, 'a bundled seed is now offered at the guided level: this spec must script its session').toBeNull();
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Writing the situation…' })).toBeVisible();
  expect(net.writes).toHaveLength(1);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();

  // The own session, a whole one, the model's replies those of e2e/scripts/own-session.json.
  replies.load('own-session');
  await ownSession(page);
  expect(replies.remaining(), 'every reply of the own script was asked for').toBe(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: "Habits you've practiced" })).toBeVisible();

  // Settings, every section: the mentor's Test (the model check on the fake), the look, the level, Export (a blob: link, which never
  // leaves the page), Import of that file, and Erase.
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  for (const name of ['Lamplight', 'Independent', 'Off']) {
    await page.getByRole('radio', { name, exact: true }).click();
    await expect(page.getByRole('radio', { name, exact: true })).toBeChecked();
  }
  await page.getByRole('button', { name: 'Export everything' }).click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: /\.json$/ }).click()]);
  expect(download.url()).toMatch(/^blob:/);
  await page.locator('input[data-import-file]').setInputFiles({ name: 'export.json', mimeType: 'application/json', buffer: readFileSync((await download.path())!) });
  await page.getByRole('button', { name: 'Replace everything' }).click();
  await expect(page.getByText('Imported. This browser now holds what was in the file.')).toBeVisible();
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await page.getByRole('button', { name: 'Erase everything' }).click();
  await agree(page);
  await expect(page.getByRole('heading', { name: 'Practice thinking through a deal, with a mentor beside you.' })).toBeVisible();
  // The restarted app settles before anything is counted.
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(500);

  expect(replies.unmatched, 'model calls the script had no reply of that shape for').toEqual([]);
  expect(replies.answered, 'every scripted reply was really given').toBe(scriptFile('own-session').length);
  expect(forbidden, 'the app used something it has none of').toEqual([]);
  expect(net.unexpected, 'requests to any other host, aborted before they were sent').toEqual([]);
  // The set, not a list of names: anything else, fonts and CDNs included, fails here. Ollama's local address is the learner's chosen
  // provider and is answered by this spec; Anthropic's host is never contacted without a key.
  expect([...hosts].sort(), `requests: ${seen.join(', ')}`).toEqual([own, ollama].sort());
  expect(seen.some((u) => new URL(u).host === 'api.anthropic.com')).toBe(false);
});

// Draft triage on the release build (Task 22, the lead's text in): upload, the notice, the triage's calls to the learner's provider, the
// sweep, the sort, both exports and the delete from Home. The model's replies are e2e/scripts/triage-draft.json's, given back by the
// Ollama fake by the shape each call asks for (as the own session's are above). What this shows: no host but the app's own and Ollama's
// local address is contacted; nothing is sent before the notice, and the notice is the lead's, naming the provider and the model; the
// document's file itself never leaves the page, only text read from it; the exports carry the lead's export line; and the delete
// says the lead's delete line. What it does not: what a real model says, or the Mac window.
test('the production build runs a draft triage from upload to delete, sending only text, only to the chosen provider, after the notice', async ({ page, context, baseURL }) => {
  const d = WORDS.draft;
  const [A] = d.issues;
  const own = new URL(baseURL!).host;
  const ollama = new URL(OLLAMA_ORIGIN).host;
  const hosts = new Set<string>();
  const forbidden: string[] = [];
  const bodies: Buffer[] = [];
  let chats = 0;
  context.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin === OLLAMA_ORIGIN && u.pathname === '/api/chat' && r.method() === 'POST') chats += 1;
    if (u.protocol === 'data:' || u.protocol === 'blob:' || u.protocol === 'about:') return;
    hosts.add(u.host);
    const body = r.postDataBuffer();
    if (body) bodies.push(body);
  });
  context.on('serviceworker', (w) => forbidden.push(`service worker ${w.url()}`));
  page.on('websocket', (ws) => forbidden.push(`WebSocket ${ws.url()}`));
  page.on('worker', (w) => forbidden.push(`worker ${w.url()}`));
  await context.exposeFunction('reportViolation', (directive: string, url: string) => forbidden.push(`CSP violation of ${directive}: ${url}`));
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { reportViolation(d: string, u: string): void }).reportViolation(e.effectiveDirective, e.blockedURI);
    });
  });
  const net = await fakeNetwork(page, baseURL!, cardChunks());
  const replies = new Replies();
  await scriptSession(page, replies);

  await firstRunToHome(page);
  replies.load('triage-draft');
  const chatsBefore = chats;

  // The file is read on the device and the notice shown: not one call is made before Send.
  await startTriage(page, d.file);
  await expect(triageNotice(page)).toBeVisible();
  await expect(triageNotice(page).getByText(UPLOAD_LEGAL.notice('Ollama', FAKE_MODEL), { exact: true })).toBeVisible();
  await expect(triageNotice(page)).toContainText(FAKE_MODEL);
  expect(chats, 'calls before the notice was answered').toBe(chatsBefore);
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
  await expect(issueRow(page, A.title).getByRole('radio', { name: 'Trade', exact: true })).toBeChecked();
  expect(chats, 'the triage sent its text to the provider after Send').toBeGreaterThan(chatsBefore);
  expect(replies.answered, 'the reading, the issues and the sweep were answered from the script').toBeGreaterThanOrEqual(3);

  // Both exports carry the lead's export line.
  const { md, docx } = await exportIssues(page);
  expect(md.bytes.toString('utf8')).toContain(UPLOAD_LEGAL.exportLine);
  const parts = unzipSync(new Uint8Array(docx.bytes));
  expect(strFromU8(parts['word/document.xml'])).toContain(UPLOAD_LEGAL.exportLine);

  // Deleted from Home, with the lead's delete line after M259.
  await page.getByRole('button', { name: 'Back to Home' }).first().click();
  await expect(page.getByRole('heading', { name: HOME_HEADING })).toBeVisible();
  await page.getByRole('button', { name: `Delete this triage ${d.title}` }).click();
  await expect(page.getByText(new RegExp(`${UPLOAD_LEGAL.deleteLine.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))).toBeVisible();
  await page.getByRole('button', { name: 'Yes, delete it' }).click();
  expect(await storedTriages(page)).toEqual([]);
  await page.waitForLoadState('networkidle');

  // The document's file never left the page: no request body holds its bytes, only text read from it.
  const file = readFileSync(fileURLToPath(new URL(`../e2e/fixtures/${d.file}`, import.meta.url)));
  const head = file.subarray(0, 64);
  expect(bodies.filter((b) => b.includes(head) || b.includes(Buffer.from('%PDF-'))), 'a request body holding the file').toEqual([]);
  expect(replies.unmatched, 'model calls the script had no reply of that shape for').toEqual([]);
  expect(forbidden, 'the app used something it has none of').toEqual([]);
  expect(net.unexpected, 'requests to any other host, aborted before they were sent').toEqual([]);
  expect([...hosts].sort()).toEqual([own, ollama].sort());
});
