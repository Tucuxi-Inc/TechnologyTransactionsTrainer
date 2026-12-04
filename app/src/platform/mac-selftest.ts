// The Mac app's self-test drive (M4 Task 3). Test builds only: it is compiled in by VITE_MAC_SELFTEST=1 (with VITE_E2E=1, so the
// provider is the scripted one and makes no call), reached only through a dynamic import() behind that flag in main.tsx, and run
// only when the native side's selftest_mode command (desktop/src-tauri/src/selftest.rs, behind the `selftest` cargo feature) says the
// app was launched with TTT_MAC_SELFTEST set. A release build holds neither: scripts/check-bundle.mjs fails a build holding this
// module's marker or a selftest command's name, and desktop/scripts/check-app.sh fails a release .app whose binary holds them.
//
// Launched by desktop/scripts/privacy-check.sh and update-check.sh, it drives the real screens from inside the page, as a learner
// would, then prints one line and quits:
//   drive         first run (Welcome, the sample, setup with Ollama and the scripted model) and one whole scripted session, to Home;
//   drive-ollama  the same, after one native call to Ollama's /api/tags (the app's own listOllamaModels, through native_fetch), so
//                 the check sees a loopback connection and knows it can see one. It fails unless the list comes back with a model.
//                 Never /api/chat; never a model;
//   count         nothing is pressed: it waits for the first screen and reads what is stored, for the update test.
// Every line it prints starts `result ` (a JSON object) or `fail ` (a sentence). It never touches the Keychain.
// First run starts at the terms gate (legal/Agreement.tsx): the drive asserts it is shown and agrees through its own "I agree", as a
// new user does. It tells the native side each step as it reaches it (selftest_step), so that when WebKit has suspended the page
// and the page's own timers cannot fire, the native side's deadline (selftest.rs) can say which step the drive stalled after.
import { listOllamaModels } from '@/provider/ollama';
import { AGREE, AGREEMENT_HEADING } from '@/ui/copy-batch-10';
import { nativeFetch } from './desktop';

/** This module's own string: a build that holds it shipped the drive. */
export const MAC_SELFTEST_MARKER = 'ttt-mac-selftest-9b4e';
/** The native side's self-test commands (desktop/src-tauri/src/selftest.rs). No release binary or page holds these names. */
export const SELFTEST_COMMANDS = ['selftest_mode', 'selftest_say', 'selftest_quit', 'selftest_step'] as const;
/** The drive's line when first run does not open on the terms gate. */
export const GATE_NOT_SHOWN = 'the terms gate was not shown on first run';

type Mode = 'drive' | 'drive-ollama' | 'count';
const MODES: readonly string[] = ['drive', 'drive-ollama', 'count'];

async function invoke<T>(command: (typeof SELFTEST_COMMANDS)[number], args: Record<string, unknown> = {}): Promise<T> {
  const core = await import('@tauri-apps/api/core');
  return core.invoke<T>(command, args);
}

const STEP_MS = 30_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const matches = (text: string, want: string | RegExp) => (typeof want === 'string' ? text === want : want.test(text));
const shown = (e: Element) => e instanceof HTMLElement && e.getClientRects().length > 0;

/** Polls `find` until it gives something, or fails naming `what`. */
async function waitFor<T>(what: string, find: () => T | null | undefined | false): Promise<T> {
  const end = Date.now() + STEP_MS;
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() > end) throw new Error(`waited ${STEP_MS / 1000} s for ${what}`);
    await sleep(50);
  }
}

/** Tells the native side the step the drive has reached: the name its deadline reports if the drive stalls there. */
async function step(name: string) {
  await invoke('selftest_step', { name });
}

const nameOf = (e: Element) => squash(e.getAttribute('aria-label') ?? e.textContent);

function buttonNamed(name: string | RegExp, within: ParentNode = document): HTMLButtonElement | null {
  const all = [...within.querySelectorAll('button')].filter((b) => shown(b) && !b.disabled && matches(nameOf(b), name));
  return all[0] ?? null;
}

async function press(name: string | RegExp) {
  await step(`press ${String(name)}`);
  (await waitFor(`the button ${String(name)}`, () => buttonNamed(name))).click();
}

async function heading(name: string | RegExp) {
  await step(`heading ${String(name)}`);
  await waitFor(`the heading ${String(name)}`, () => [...document.querySelectorAll('h1,h2,h3,h4,[role=heading]')].find((h) => shown(h) && matches(nameOf(h), name)));
}

async function text(want: RegExp) {
  await step(`text ${String(want)}`);
  await waitFor(`the text ${String(want)}`, () => want.test(document.body.innerText));
}

/** The terms gate as a user meets it: a shown modal dialog named by its heading, "Before you begin". */
function termsGate(): HTMLElement | null {
  for (const d of document.querySelectorAll<HTMLElement>('[role=dialog][aria-modal=true]')) {
    const named = d.getAttribute('aria-labelledby');
    const title = named ? document.getElementById(named) : null;
    if (shown(d) && title && d.contains(title) && squash(title.textContent) === AGREEMENT_HEADING) return d;
  }
  return null;
}

/** The app drawn with no gate in front: Welcome, or Home. */
const appDrawn = () =>
  [...document.querySelectorAll('h1,h2')].some((h) => shown(h) && !h.closest('[role=dialog]') && /^(Practice thinking through a deal|What would you like to work on\?)/.test(nameOf(h)));

/**
 * First run opens on the terms gate, and the drive agrees through the gate's own "I agree". It fails with GATE_NOT_SHOWN if the app
 * is drawn without the gate, or if the gate never comes.
 */
async function agreeToTerms() {
  await step('the terms gate');
  const seen = await waitFor('the terms gate', () => (termsGate() ? 'gate' : appDrawn() ? 'app' : null)).catch(() => null);
  if (seen !== 'gate') throw new Error(GATE_NOT_SHOWN);
  await step(`press ${AGREE}`);
  (await waitFor(`the button ${AGREE} in the terms gate`, () => {
    const gate = termsGate();
    return gate && buttonNamed(AGREE, gate);
  })).click();
}

/** The control a label names exactly: a <label>'s control, or an element whose aria-label is the name. */
function control(label: string): HTMLInputElement | HTMLTextAreaElement | null {
  for (const l of document.querySelectorAll('label')) if (squash(l.textContent) === label && l.control) return l.control as HTMLInputElement;
  const byAria = [...document.querySelectorAll('input,textarea')].find((e) => e.getAttribute('aria-label') === label);
  return (byAria as HTMLInputElement | undefined) ?? null;
}

/** Types into a field as React sees typing: the value set through the element's own setter, then an input event. */
async function fill(label: string, value: string) {
  await step(`fill ${label}`);
  const field = await waitFor(`the field ${label}`, () => {
    const c = control(label);
    return c && shown(c) && !c.disabled ? c : null;
  });
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Clicks the smallest shown element whose own text is `want` (a label, or a card's line), as a learner clicks words. */
async function clickText(want: string) {
  await step(`click ${want}`);
  const el = await waitFor(`the words "${want}"`, () =>
    [...document.querySelectorAll('label,span,p,div')].filter((e) => shown(e) && squash(e.textContent) === want).sort((a, b) => a.textContent!.length - b.textContent!.length)[0],
  );
  (el as HTMLElement).click();
}

const mentorLines = () => document.querySelectorAll('[data-speaker="mentor"]').length;
async function mentorCount(n: number) {
  await step(`wait for ${n} mentor lines`);
  await waitFor(`${n} mentor lines`, () => mentorLines() === n);
}

/** First run to Home: the same path as e2e/helpers.ts's firstRunToHome with Ollama, which needs no key and no Keychain. */
async function firstRun() {
  await agreeToTerms();
  await heading('Practice thinking through a deal, with a mentor beside you.');
  await press('Start');
  await press(/New lawyer/);
  await press("I'm not sure");
  await press('Support takes the call and finance pays the credits');
  await press('Continue');
  await heading('Choose what powers the mentor');
  await clickText('Local or Ollama cloud models');
  await clickText('Scripted');
  await step('wait for the Scripted model chosen');
  await waitFor('the Scripted model chosen', () => [...document.querySelectorAll('input[type=radio]')].some((r) => (r as HTMLInputElement).checked && squash((r as HTMLInputElement).labels?.[0]?.textContent).startsWith('Scripted')));
  await press('Test and save');
  await heading('What would you like to work on?');
}

/** One whole scripted session, Home to Home: e2e/helpers.ts's startSession and finishSession, on the default script. */
async function oneSession() {
  await press('Give me a scenario');
  await heading(/Frame/);
  await press(/Who else is affected if we agree/);
  await press(/What data do we hold for them/);
  await fill('Your own question', 'What is behind the Friday deadline?');
  await press('Ask');
  await text(/Friday is quarter end\. If it slips, the deal moves to next quarter\./);
  await press("I'm ready");
  await heading('Analyze: Point 1 of 3');
  for (const n of [2, 3, 4]) {
    await press("I'm not sure");
    await mentorCount(n);
  }
  await press('Next');
  await heading(/Point 2 of 3/);
  await fill('Your answer', "It is attached to quarter end, so it is Dana's target and not a date Northwind needs.");
  await press('Send');
  await text(/Scripted acknowledgement/);
  await press('Next');
  await heading(/Point 3 of 3/);
  await fill('Your answer', 'We could say no.');
  await press('Send');
  await mentorCount(2);
  await text(/Scripted follow-up: /);
  await fill('Your answer', 'We could offer a higher cap for data breaches, at a stated number.');
  await press('Send');
  await text(/Scripted acknowledgement/);
  await press('Next');
  await heading(/Advise/);
  await fill('Your reply to Dana', "Short answer: not yet. What I'd offer them: a higher cap for data breaches at a stated sum.");
  await press('Send');
  await text(/Scripted first note/);
  await fill('Your reply to Dana', 'Short answer: not yet. Support and finance carry this after signing, so a higher cap at a stated sum is my offer.');
  await press('Revise');
  await text(/Scripted second note/);
  await press('Continue');
  await heading('Your session, read back');
  await fill('Your answer to the changed fact', 'No, patient records change how large a breach could be.');
  await press('Send');
  await text(/Scripted variant note/);
  await press('Done for now');
  await heading('What would you like to work on?');
}

/** What is stored, read from the app's own database ('ttt') as it is: the sessions' ids, the habits' count, the provider chosen. */
async function stored(): Promise<{ sessions: string[]; habits: number; provider: unknown }> {
  const db: IDBDatabase = await new Promise((res, rej) => {
    const r = indexedDB.open('ttt');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  try {
    const all = (store: string, keys: boolean): Promise<unknown[]> =>
      db.objectStoreNames.contains(store)
        ? new Promise((res, rej) => {
            const os = db.transaction(store).objectStore(store);
            const r = keys ? os.getAllKeys() : os.getAll();
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          })
        : Promise.resolve([]);
    const settings = (await all('settings', false)) as Array<{ provider?: unknown }>;
    return {
      sessions: ((await all('sessions', true)) as IDBValidKey[]).map(String).sort(),
      habits: (await all('habits', true)).length,
      provider: settings.find((s) => s && typeof s === 'object' && 'provider' in s)?.provider ?? null,
    };
  } finally {
    db.close();
  }
}

/**
 * drive-ollama's first step: the app's own model list (listOllamaModels), through native_fetch unless a test gives another fetch.
 * It throws, so the drive prints `fail`, unless the list came back with at least one model: that is what shows a real reply came
 * through the built app's native body path, not only that a call was made. Says the count and the reply's size in bytes.
 */
export async function ollamaStep(fetchImpl: typeof fetch = nativeFetch): Promise<string> {
  let bytes = 0;
  const counting: typeof fetch = async (input, init) => {
    const res = await fetchImpl(input, init);
    const body = new Uint8Array(await res.arrayBuffer());
    bytes += body.length;
    return new Response(body, { status: res.status, headers: res.headers });
  };
  const tags = await listOllamaModels(counting);
  if (!tags.ok) throw new Error(`Ollama's model list did not come back (${tags.reason})`);
  if (tags.value.length === 0) throw new Error(`Ollama's model list came back with no model (${bytes} bytes)`);
  return `ok, ${tags.value.length} models, ${bytes} bytes`;
}

/**
 * How long a drive mode keeps the app open after its line, before it quits. privacy-check.sh lists the app's connections with lsof
 * every 250 ms, and each listing takes time of its own; the drive itself is over in about a second, which gave 4 or 5 listings.
 * Three more seconds give roughly ten more, so a connection the page's last steps opened late is still seen. `count` is not held.
 */
export const HOLD_OPEN_MS = 3000;

async function run(mode: Mode): Promise<Record<string, unknown>> {
  const out: Record<string, unknown> = { mode };
  if (mode === 'count') {
    // Whatever the first screen is: Home if the data came through, Welcome if it did not. Either is read, never pressed.
    await step('wait for the first screen');
    await waitFor('the first screen', () => [...document.querySelectorAll('h1,h2')].some((h) => shown(h) && /What would you like to work on\?|Practice thinking through a deal/.test(nameOf(h))));
    out.home = [...document.querySelectorAll('h1,h2')].some((h) => shown(h) && nameOf(h) === 'What would you like to work on?');
    await step('read what is stored');
    return { ...out, ...(await stored()) };
  }
  if (mode === 'drive-ollama') {
    // The app's own call, natively, to http://localhost:11434/api/tags; the drive fails unless the list came back. Then a pause so
    // the check's sampling sees the connection (the native client keeps it open a while for reuse).
    await step("Ollama's model list");
    out.ollamaTags = await ollamaStep();
    await step('pause after the model list');
    await sleep(1500);
  }
  await firstRun();
  await oneSession();
  await step('read what is stored');
  return { ...out, ...(await stored()) };
}

/** Runs once, if and only if the native side says the app was launched for it; otherwise the page is the app as it is. */
export async function runMacSelftest(): Promise<void> {
  let mode: string;
  try {
    mode = await invoke<string>('selftest_mode');
  } catch {
    return;
  }
  if (!mode) return;
  let code = 0;
  try {
    if (!MODES.includes(mode)) throw new Error(`no self-test mode "${mode}"`);
    await invoke('selftest_say', { line: `result ${JSON.stringify({ marker: MAC_SELFTEST_MARKER, ...(await run(mode as Mode)) })}` });
  } catch (e) {
    code = 1;
    await invoke('selftest_say', { line: `fail ${e instanceof Error ? e.message : String(e)} (screen: ${squash(document.querySelector('h1,h2')?.textContent).slice(0, 80)})` }).catch(() => {});
  }
  if (mode === 'drive' || mode === 'drive-ollama') await sleep(HOLD_OPEN_MS);
  await invoke('selftest_quit', { code });
}
