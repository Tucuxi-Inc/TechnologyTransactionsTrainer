// The accessibility pass (M4 Task 9, Q15): every screen of the app, in both looks, read by axe-core (@axe-core/playwright, pinned)
// as the browser draws it. A violation axe rates serious or critical fails the spec, named by look, screen, rule and element; the
// lesser ones are printed for the record and fail nothing. The agreement is walked first, on a fresh page; every other walk presses
// "I agree" before it reaches its screen. The scripted provider only: no real host is reached (a request to any other origin is
// aborted before it is sent, and fails the spec).
//
// What this proves: what axe's rules can see on each screen, at the moment the walk stops there. What it does not: that a screen
// reads well to a screen-reader user, or anything axe cannot check (focus order and focus after a change are the keyboard specs').
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { requireDrivable } from '../e2e-prod/helpers';
import {
  agree,
  agreement,
  answerAfterSmallerQuestion,
  answerUnaided,
  asWrittenBeforeContexts,
  completeSample,
  confirmNotice,
  coverToHome,
  draftLine,
  FAKE_KEY,
  firstRunPractising,
  firstRunToHome,
  frameWork,
  nextPoint,
  openGate,
  OWN_TEXT,
  pointOneToReveal,
  putFinishedSessions,
  putHabits,
  storeRows,
  useScript,
  withoutLessOrAsk,
} from './helpers';

const HOME = 'What would you like to work on?';
const WELCOME = 'Practice thinking through a deal, with a mentor beside you.';
const MAP_HEADING = 'Your habit map';
const EXPLAINER = 'How the mentor was built';
const HABIT = 'Why now';
const TEACH_OFFER = 'Teach it back';
const TEACH_SEND = 'Send to the first-year';
const TEACH_LEAVE = 'Back to the map';
const TEACH_CREDITED = "Taught back. Your explanation covered when to use it and when not, and your answer took up the first-year's question.";
const EXPLANATION =
  'I use it when a client pushes a signing date at me: I ask what the date hangs on and what a slip would cost us. I leave it alone when a court or a statute fixes the date, because then nothing can move.';
const ANSWER = 'I would still ask, but only to confirm the bylaws really fix the date before I tell sales it cannot move.';
const FIRST_YEAR_QUESTION = 'Would you still ask what the March date hangs on before you tell sales it cannot move?';
const PASSPHRASE = 'a passphrase of my own';

/** The impacts that fail the spec (Q15). */
const FAILING = new Set(['serious', 'critical']);
/**
 * The elements whose colour axe leaves undecided (its "incomplete" color-contrast results) that were looked at and found readable,
 * each matched by its selector and axe's message, with the reason. Any other undecided colour fails the spec.
 */
type Undecided = { railText: boolean; mapText: boolean; sixText: boolean; cutByScrollBox: boolean };
const CONTRAST_UNDECIDED_REVIEWED: { message: RegExp; is: (u: Undecided) => boolean; reason: string }[] = [
  {
    message: /contains an image node|overlapped by another element|too short/,
    is: (u) => u.railText,
    reason: "A stage rail label: SVG text, whose colour is a fill axe cannot pair with a ground. stage-rail.css fills it --ink, beside the pools, on the page's --sheet or the margin's --margin: both in TEXT_PAIRS (tokens.test.ts).",
  },
  {
    message: /contains an image node|overlapped by another element|too short/,
    is: (u) => u.sixText,
    reason: "The explainer's six-questions diagram (hidden from screen readers; its list beside it is what is read): SixQuestions.test.tsx reads each SVG text with the shape under it and holds it to 4.5:1 in both themes.",
  },
  {
    message: /contains an image node|overlapped by another element|too short/,
    is: (u) => u.mapText,
    reason: "The habit map drawing's SVG text: HabitMap.test.tsx reads each text with the shape painted under it and holds it to 4.5:1 in both themes.",
  },
  {
    message: /partially obscured/,
    is: (u) => u.cutByScrollBox,
    reason: 'Text cut by its own scroll box (the terms body, a panel scrolled part way): axe cannot see its ground whole. Its colours are read whole by the contrast sweeps (terms.spec.ts, m3.spec.ts).',
  },
];

/**
 * What the page says of an element axe left undecided: SVG text of the stage rail, SVG text of the map's drawing, or an element its
 * own scroll box cuts (its box not wholly inside the box of the nearest ancestor that scrolls). Null when the selector finds nothing.
 */
const undecidedAt = (page: Page, selector: string): Promise<Undecided | null> =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const svgText = el instanceof SVGTextElement || (el instanceof SVGGElement && el.querySelector('text') !== null);
    const rail = el.closest('svg[role="img"]')?.getAttribute('aria-label')?.startsWith('Stage ') === true;
    const map = el.closest('svg[role="group"]')?.getAttribute('aria-label')?.startsWith('Habit map:') === true;
    let cut = false;
    for (let a = el.parentElement; a; a = a.parentElement) {
      const o = getComputedStyle(a);
      if (!/(auto|scroll)/.test(o.overflowY + o.overflowX)) continue;
      const r = el.getBoundingClientRect();
      const b = a.getBoundingClientRect();
      cut = r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5 || r.left < b.left - 0.5 || r.right > b.right + 0.5;
      break;
    }
    const six = el.closest('svg')?.querySelector('[data-six-gate]') != null;
    return { railText: svgText && rail, mapText: svgText && map, sixText: svgText && six, cutByScrollBox: cut };
  }, selector);

/**
 * An axe pass over the screens a walk reaches: `check(screen)` runs axe on the page as drawn, once in each look (and puts the look
 * back as it was). `found` holds each serious or critical violation; `minor` the rest, printed by `report`. `screens` counts the
 * checks, so a walk that silently stopped short is seen.
 */
function axePass(page: Page) {
  const found: string[] = [];
  const minor: string[] = [];
  const screens: string[] = [];
  const check = async (screen: string) => {
    screens.push(screen);
    // Arrivals finish first: a line fading in is read at its full colour, as it stands once it has arrived (an endless animation,
    // the waiting screen's, is not waited for).
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => Number.isFinite(Number(a.effect?.getComputedTiming().endTime)))
          .map((a) => a.finished.catch(() => undefined)),
      ),
    );
    const was = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    for (const theme of ['dawn', 'lamplight']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      // Two frames, so the new look is drawn before axe reads its colours.
      await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      const { violations, incomplete } = await new AxeBuilder({ page }).analyze();
      // A colour axe could not decide (text the colour of its ground, text over an image, a ground it could not read) fails too,
      // unless the element is on the reviewed list, each with its reason.
      for (const n of incomplete.find((v) => v.id === 'color-contrast')?.nodes ?? []) {
        const at = n.target.join(' ');
        const why = (n.any[0]?.message ?? '').split('\n')[0];
        const u = await undecidedAt(page, String(n.target[0]));
        const ok = u !== null && CONTRAST_UNDECIDED_REVIEWED.some((r) => r.message.test(why) && r.is(u));
        if (!ok) found.push(`${theme}, ${screen}: color-contrast undecided on ${at} [${why}]`);
      }
      for (const v of violations) {
        // Each element by its selector, and for a colour finding the colours axe read (its own words, first line).
        const nodes = v.nodes
          .slice(0, 4)
          .map((n) => `${n.target.join(' ')}${v.id === 'color-contrast' ? ` [${(n.any[0]?.message ?? '').split('\n')[0]}]` : ''}`);
        const line = `${theme}, ${screen}: ${v.id} (${v.impact}) on ${nodes.join(' | ')}`;
        (FAILING.has(v.impact ?? '') ? found : minor).push(line);
      }
    }
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t ?? 'dawn'), was);
  };
  const report = () => {
    if (minor.length) console.log(`Lesser axe findings (moderate or minor; these fail nothing):\n  ${minor.join('\n  ')}`);
  };
  return { check, found, minor, screens, report };
}

// No spec here ends with an uncaught error on the page, and no request leaves for another origin.
const pageErrors = new WeakMap<Page, string[]>();
const elsewhere = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page, context, baseURL, browserName }) => {
  // In WebKit a locked screen takes no click: the spec is skipped, saying so, never passed.
  await requireDrivable(page, browserName, (reason) => test.skip(true, reason));
  // Playwright's Firefox (159) crashes the page when a script reads an element's ariaLabelledByElements (found by halving axe's rules
  // twice, then reading each ARIA element-reflection property alone on the agreement: that one alone crashes it). The app never reads
  // it; axe does, and falls back to the aria-labelledby attribute when the property is not there. So in Firefox it is taken off before
  // the page loads, and every axe rule runs.
  if (browserName === 'firefox') {
    await page.addInitScript(() => {
      delete (Element.prototype as unknown as Record<string, unknown>).ariaLabelledByElements;
    });
  }
  const errors: string[] = [];
  pageErrors.set(page, errors);
  page.on('pageerror', (e) => errors.push(e.message));
  const attempted: string[] = [];
  elsewhere.set(page, attempted);
  const own = new URL(baseURL!).origin;
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (new URL(url).origin === own || url.startsWith('about:')) return route.continue();
    attempted.push(url);
    return route.abort('blockedbyclient');
  });
});
test.afterEach(({ page }) => {
  if (test.info().status === 'skipped') return;
  expect(pageErrors.get(page), 'uncaught errors on the page').toEqual([]);
  expect(elsewhere.get(page), 'requests to another origin (aborted before they were sent)').toEqual([]);
});

/** A habit practised on two of the frozen scenarios: Repeated, so teach-back is offered, its evidence two finished sessions. */
async function seedRepeated(page: Page, habit: string) {
  const day = 24 * 60 * 60 * 1000;
  const sessions = [
    { id: 'a11y-seeded-1', scenarioId: 'friday-signature', points: 3, at: Date.now() - 2 * day, quote: 'The quarter end is what fixes Friday.' },
    { id: 'a11y-seeded-2', scenarioId: 'uptime-promise', points: 1, at: Date.now() - day, quote: 'The renewal date is what drives the ask.' },
  ];
  await putFinishedSessions(page, sessions);
  await putHabits(page, [
    { habit, state: 'repeated', evidence: sessions.map((s) => ({ sessionId: s.id, scenarioId: s.scenarioId, at: s.at, outcome: 'unaided', help: [], quote: s.quote })) },
  ]);
}

/** The stored settings with `model` taken off: the provider chosen but not usable, so the next load opens on setup's way in. */
async function forgetModel(page: Page) {
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise<void>((res, rej) => {
      const t = db.transaction('settings', 'readwrite');
      const s = t.objectStore('settings');
      const get = s.get('main');
      get.onsuccess = () => {
        const { model: _gone, ...rest } = get.result as Record<string, unknown>;
        s.put(rest, 'main');
      };
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
    db.close();
  });
}

/**
 * The Mac app's window, as far as the page can tell: Tauri's internals on the window before the page's scripts run, so
 * isDesktop() is true. Each native command answers as `window.__macAnswers` says (`key_present` true unless told; a command
 * listed in `__macRefuse` rejects); nothing native exists here, and the scripted provider makes no call through it.
 */
async function asTheMacApp(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __macRefuse: string[]; __macKeyPresent: boolean; __TAURI_INTERNALS__: unknown };
    w.__macRefuse = [];
    w.__macKeyPresent = true;
    let next = 1;
    w.__TAURI_INTERNALS__ = {
      invoke: async (cmd: string) => {
        if (w.__macRefuse.includes(cmd)) throw new Error(`${cmd} refused`);
        if (cmd === 'key_present') return w.__macKeyPresent;
        if (cmd === 'save_file') return false;
        return null;
      },
      transformCallback: () => next++,
      unregisterCallback: () => {},
      convertFileSrc: (p: string) => p,
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
    };
  });
}

test('the agreement, before anything else, has no serious or critical violation in either look', async ({ page }) => {
  const { check, found, screens, report } = axePass(page);
  await page.goto('/');
  await expect(agreement(page)).toBeVisible();
  await check('the agreement');
  await agreement(page).getByRole('button', { name: 'I do not agree' }).click();
  await expect(agreement(page).locator('[aria-live="polite"]')).not.toHaveText('');
  await check('the agreement, with its refusal line');
  await agree(page);
  await expect(page.getByRole('heading', { name: WELCOME })).toBeVisible();
  await check('Welcome');
  report();
  expect.soft(screens).toHaveLength(3);
  expect(found).toEqual([]);
});

test('first run: Welcome to setup, the sample with its provider hint, and Home, with no serious or critical violation', async ({ page }) => {
  const { check, found, screens, report } = axePass(page);
  await page.goto('/');
  await agree(page);
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('button', { name: /New lawyer/ })).toBeVisible();
  await check('the starting point');
  await page.getByRole('button', { name: /New lawyer/ }).click();
  await expect(page.getByText("You'll choose an AI provider after this sample. The sample is scripted and sends nothing.")).toBeVisible();
  await check("the sample's opening, with the provider hint");
  await page.getByRole('button', { name: "I'm not sure" }).click();
  await expect(page.getByRole('button', { name: 'Support takes the call and finance pays the credits' })).toBeVisible();
  await check('the sample, its smaller question');
  await page.getByRole('button', { name: 'Support takes the call and finance pays the credits' }).click();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
  await check("the sample's end");
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  await check('setup');
  await page.getByText('Your own API key').click();
  await page.getByLabel('Anthropic API key').fill(FAKE_KEY);
  await page.getByRole('button', { name: 'Load models' }).click();
  await page.locator('label', { hasText: 'Scripted' }).click();
  await check('setup, a key typed and a model chosen');
  await page.getByText('Local or Ollama cloud models').click();
  await expect(page.locator('label', { hasText: 'Scripted' })).toBeVisible();
  await check('setup, Ollama');
  await page.locator('label', { hasText: 'Scripted' }).click();
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await check('Home, first time');
  report();
  expect.soft(screens).toHaveLength(8);
  expect(found).toEqual([]);
});

test('a seed session: each stage, the live view and Reflect, then Home with Past sessions, with no serious or critical violation', async ({ page }) => {
  await withoutLessOrAsk(page);
  const { check, found, screens, report } = axePass(page);
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
  await check('Frame');
  await page.getByRole('button', { name: /Who else is affected if we agree/ }).click();
  await page.getByLabel('Your own question').fill('What is behind the Friday deadline?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Friday is quarter end. If it slips, the deal moves to next quarter.')).toBeVisible();
  await check('Frame, with answers to questions');
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await check('Analyze, point 1');
  await page.getByRole('button', { name: 'Watch it on the map' }).click();
  const live = page.getByRole('complementary', { name: 'Watch it on the map' });
  await expect(live).toBeVisible();
  await check('the live view');
  await live.getByRole('button', { name: 'Close the map' }).click();
  await expect(live).toHaveCount(0);
  await pointOneToReveal(page);
  await check('Analyze, point 1 revealed');
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Point 2 of 3/ })).toBeVisible();
  await answerUnaided(page);
  await check('Analyze, point 2 read and acknowledged');
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Point 3 of 3/ })).toBeVisible();
  await answerAfterSmallerQuestion(page);
  await check('Analyze, point 3 after its smaller question');
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  await check('Advise');
  const draft = page.getByLabel('Your reply to Dana');
  await draft.fill("Short answer: not yet. What I'd offer them: a higher cap for data breaches at a stated sum.");
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted first note/)).toBeVisible();
  await check("Advise, the mentor's note");
  await draft.fill('Short answer: not yet. Support and finance carry this after signing, so a higher cap at a stated sum is my offer.');
  await page.getByRole('button', { name: 'Revise' }).click();
  await expect(page.getByText(/Scripted second note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await check('Reflect');
  await page.getByLabel('Your answer to the changed fact').fill('No, patient records change how large a breach could be.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted variant note/)).toBeVisible();
  await check("Reflect, the changed fact's note");
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
  await check('Home, with Past sessions');
  report();
  expect.soft(screens).toHaveLength(12);
  expect(found).toEqual([]);
});

test('the map flat, as a list and in 3D, a panel, teach-back and its rows, a finished session and its replay, with no serious or critical violation', async ({ page }) => {
  await withoutLessOrAsk(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { check, found, screens, report } = axePass(page);
  await useScript(page, 'teach-back');
  await firstRunToHome(page, 'ollama');
  await seedRepeated(page, 'why-now');
  await page.reload();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();

  await page.getByRole('button', { name: 'See your habit map' }).click();
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  const drawing = page.getByRole('group', { name: /^Habit map:/ });
  await expect(drawing).toBeVisible();
  await check('the flat map');
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect(page.getByTestId('map-list')).toBeVisible();
  await check('the map as a list');
  // The 3D view where this browser has WebGL2 (it is not offered without it, and the flat map and the list above are the map then).
  const threeD = page.getByRole('button', { name: '3D', exact: true });
  if ((await threeD.count()) > 0) {
    await threeD.click();
    await expect(page.getByRole('img', { name: /^A 3D drawing of your habit map\./ })).toBeVisible();
    await check('the map in 3D');
  }
  await page.getByRole('button', { name: 'Map', exact: true }).click();
  await drawing.locator('[data-kind="topic"]').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await check("a topic's panel");
  await page.getByRole('dialog').getByRole('button', { name: 'Read the whole card' }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Usual positions' })).toBeVisible();
  await check("a topic's whole card");
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await drawing.locator(`[aria-label="${HABIT}, Repeated"]`).click();
  await expect(page.getByRole('dialog', { name: HABIT })).toBeVisible();
  await check("a habit's panel, its evidence and the teach-back offer");

  await page.getByRole('dialog').getByRole('button', { name: TEACH_OFFER }).click();
  await expect(page.getByRole('heading', { name: HABIT })).toBeFocused();
  await check('teach-back');
  await page.getByRole('textbox', { name: /^Explain Why now to a first-year/ }).fill(EXPLANATION);
  await page.getByRole('button', { name: TEACH_SEND }).click();
  await expect(page.getByText(FIRST_YEAR_QUESTION)).toBeVisible();
  await check("teach-back, the first-year's question");
  await page.getByRole('textbox', { name: 'Your answer' }).fill(ANSWER);
  await page.getByRole('button', { name: 'Send your answer' }).click();
  await expect(page.getByRole('region', { name: TEACH_CREDITED })).toBeVisible();
  await check("teach-back's reading");
  await page.getByRole('button', { name: TEACH_LEAVE }).click();
  await expect(page.getByRole('heading', { name: MAP_HEADING })).toBeVisible();
  await page.getByRole('button', { name: 'List', exact: true }).click();
  await page.getByTestId('map-list').getByRole('button', { name: `${HABIT}, Taught back` }).click();
  const panel = page.getByRole('dialog', { name: HABIT });
  await expect(panel).toBeVisible();
  await expect(panel.getByText("Your answer to the first-year's question").first()).toBeAttached();
  await check("a habit's panel with its teach-back rows");
  await panel.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();

  await page.getByRole('list', { name: 'Past sessions' }).getByRole('button').first().click();
  await expect(page.getByRole('heading', { level: 2, name: /^Scenario: / })).toBeFocused();
  await check('a finished session');
  await page.getByRole('button', { name: 'See what the mentor chose, on the map' }).click();
  await expect(page.getByRole('heading', { name: 'What the mentor did' })).toBeFocused();
  await check('the replay');
  report();
  expect(screens.length).toBeGreaterThanOrEqual(12);
  expect(found).toEqual([]);
});

test('an own scenario: the paste screen, the notice, the reading and its session, with no serious or critical violation', async ({ page }) => {
  const { check, found, screens, report } = axePass(page);
  await useScript(page, 'own-session');
  await firstRunToHome(page);
  await page.getByRole('button', { name: 'Bring my own' }).click();
  await expect(page.getByRole('heading', { name: 'Bring your own' })).toBeVisible();
  await check('the paste screen, empty');
  await page.getByRole('textbox', { name: 'Your situation' }).fill(OWN_TEXT);
  await expect(page.getByText('This text will be sent to the scripted test provider, model scripted.')).toBeVisible();
  await check('the paste screen, with text');
  await page.getByRole('button', { name: 'Send to the mentor' }).click();
  await expect(page.getByRole('dialog', { name: 'Before you send this' })).toBeVisible();
  await check('the notice before sending');
  await confirmNotice(page);
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
  await check('the reading');
  await page.getByRole('button', { name: "That's right" }).click();
  await expect(page.getByRole('heading', { name: 'Frame: decide what to ask' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What exactly did the order form promise?');
  await page.getByRole('textbox', { name: 'What you know' }).fill('It lists three features and no uptime figure.');
  await page.getByRole('button', { name: 'Save what I know' }).click();
  await check("an own session's Frame");
  report();
  expect.soft(screens).toHaveLength(5);
  expect(found).toEqual([]);
});

test('a written session: the waiting screen, the drafting line, could-not-assess and the struggling lines, with no serious or critical violation', async ({ page }) => {
  await withoutLessOrAsk(page);
  const { check, found, screens, report } = axePass(page);
  await useScript(page, 'm2-cover');
  await firstRunPractising(page);
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: 'Writing a scenario for you…' })).toBeVisible();
  await check('the waiting screen');
  await openGate(page, 'situation');
  await expect(draftLine(page)).not.toHaveText('');
  await check('Frame, while its questions are written');
  await openGate(page, 'questions');
  await expect(draftLine(page)).toHaveText('');
  await expect.poll(async () => (await storeRows(page)).scenarios.length).toBe(1);
  await asWrittenBeforeContexts(page);
  await frameWork(page);
  await page.getByRole('button', { name: "I'm ready" }).click();
  await coverToHome(page, {
    answer: 'Before we agree, the hosting partner keeps the servers, so it has to agree too.',
    late: 'When would the promise start to bind?',
    retry: true,
    stop: async (where) => {
      if (where === 'cannot-assess') await check('the could-not-assess line');
      if (where === 'struggling') await check('the struggling lines');
      if (where === 'acknowledged') await check("a written session's read card");
    },
  });
  report();
  expect.soft(screens).toHaveLength(5);
  expect(found).toEqual([]);
});

test('the explainer, about, Settings with Remember on this device, the passphrase step, terms, privacy and notices, with no serious or critical violation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { check, found, screens, report } = axePass(page);
  await firstRunToHome(page);
  await page.getByRole('button', { name: EXPLAINER }).click();
  await expect(page.getByRole('heading', { name: EXPLAINER })).toBeFocused();
  await check('the explainer');
  await page.getByRole('button', { name: 'Back', exact: true }).click();

  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  await check('Settings');
  const mentor = page.getByRole('region', { name: 'Mentor' });
  await mentor.getByRole('checkbox', { name: 'Remember on this device' }).check();
  await expect(mentor.getByLabel('Passphrase again', { exact: true })).toBeVisible();
  await check('Settings, Remember on this device asking for a passphrase');
  await mentor.getByLabel('Passphrase', { exact: true }).fill('short');
  await mentor.getByLabel('Passphrase again', { exact: true }).fill('short');
  await mentor.getByRole('button', { name: 'Continue' }).click();
  await expect(mentor.getByRole('alert').filter({ hasText: 'Use at least 8 characters.' })).toBeVisible();
  await check('Settings, a passphrase too short');
  await mentor.getByLabel('Passphrase', { exact: true }).fill(PASSPHRASE);
  await mentor.getByLabel('Passphrase again', { exact: true }).fill(PASSPHRASE);
  await mentor.getByRole('button', { name: 'Continue' }).click();
  await expect(mentor.getByLabel('Passphrase', { exact: true })).toHaveCount(0);
  await check('Settings, the key remembered');

  const legal = page.getByRole('region', { name: 'Legal and about' });
  for (const name of ['Terms of use', 'Privacy notice', 'Notices']) {
    await legal.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { name, level: 2 })).toBeFocused();
    await check(name);
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByRole('heading', { name: 'Settings', level: 2 })).toBeVisible();
  }

  // A new load: the stored key asked for in Settings, a wrong passphrase refused there.
  await page.reload();
  await page.getByRole('button', { name: 'Settings' }).click();
  await mentor.getByLabel('Passphrase', { exact: true }).fill('not my passphrase');
  await mentor.getByRole('button', { name: 'Continue' }).click();
  await expect(mentor.getByText('That passphrase does not open the stored key.', { exact: false })).toBeVisible();
  await check("Settings' passphrase step, a wrong passphrase");

  // The passphrase step a new load opens on, when the saved provider has no usable key: the chosen model taken off the stored
  // settings, so the e2e build's scripted provider (made only for a chosen model) is not there either.
  await forgetModel(page);
  await page.reload();
  await expect(page.getByLabel('Passphrase', { exact: true })).toBeVisible();
  await check('the passphrase step a new load opens on');

  await page.goto('about:blank');
  await page.goto('/#about');
  await expect(page.getByRole('heading', { name: 'About this app' })).toBeVisible();
  await check('the about page');
  report();
  expect.soft(screens).toHaveLength(11);
  expect(found).toEqual([]);
});

test("the Mac app's Keychain lines, in setup and Settings, have no serious or critical violation", async ({ page }) => {
  await asTheMacApp(page);
  const { check, found, screens, report } = axePass(page);
  await completeSample(page);
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  await page.getByText('Your own API key').click();
  await expect(page.getByText("When you save it, your key is kept in this Mac's Keychain, where the app's screens cannot read it.")).toBeVisible();
  await check('setup in the Mac app, the Keychain line');
  await page.getByLabel('Anthropic API key').fill(FAKE_KEY);
  await page.getByRole('button', { name: 'Load models' }).click();
  await page.locator('label', { hasText: 'Scripted' }).click();
  await page.evaluate(() => (window as unknown as { __macRefuse: string[] }).__macRefuse.push('key_commit'));
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByText('The key could not be saved to the Keychain. Nothing was changed. Try again.')).toBeVisible();
  await check('setup in the Mac app, the Keychain refusing the key');
  await page.evaluate(() => (window as unknown as { __macRefuse: string[] }).__macRefuse.splice(0));
  await setUpProviderAgain(page);
  // Settings' own Keychain line (M101) is drawn only for a saved Anthropic provider; the e2e build's mentor is the scripted one, so
  // it is not drawn here. Its paragraph is plain --ink on --sheet text, as the line beside it that is drawn here.
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.locator('a[data-releases]')).toBeVisible();
  await check('Settings in the Mac app, the releases link');

  // The saved provider with no key in the Keychain, then a Keychain that will not answer: setup says which.
  await forgetModel(page);
  await page.evaluate(() => {
    (window as unknown as { __macKeyPresent: boolean }).__macKeyPresent = false;
  });
  await page.addInitScript(() => {
    (window as unknown as { __macKeyPresent: boolean }).__macKeyPresent = false;
  });
  await page.reload();
  await expect(page.getByText('No key is saved in the Keychain yet. Enter it to go on.')).toBeVisible();
  await check('setup in the Mac app, no key in the Keychain');
  await page.addInitScript(() => {
    (window as unknown as { __macRefuse: string[] }).__macRefuse = ['key_present'];
  });
  await page.reload();
  await expect(page.getByText('The key could not be read from the Keychain. Enter it again to go on.')).toBeVisible();
  await check('setup in the Mac app, the Keychain not answering');
  report();
  expect.soft(screens).toHaveLength(5);
  expect(found).toEqual([]);
});

/** Setup's Test and save once more, the model still chosen, through to Home. */
async function setUpProviderAgain(page: Page) {
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByRole('heading', { name: HOME })).toBeVisible();
}
