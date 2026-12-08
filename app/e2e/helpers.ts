// What the scripted provider proves, and what it does not: these tests run the app's own screens,
// storage and engine against a provider that replays e2e/scripts/*.json. It never exercises the real
// Anthropic or Ollama code paths and never contacts a real host, so nothing here shows that a real
// model call works. The setup check is also bypassed in this mode, but the screen's own save path
// (including the in-memory key store) still runs.
import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Download, type Page } from '@playwright/test';
import { DRAW_FLOOR } from './draw-floor';
import { WORDS } from './triage-words';

export const FAKE_KEY = 'sk-test-not-a-real-key';

/** The agreement before first use (M4 Task 7): the modal in front of every screen until "I agree". */
export const agreement = (page: Page) => page.getByRole('dialog', { name: 'Before you begin' });

/** "I agree" on the agreement, and the agreement gone. */
export async function agree(page: Page) {
  await agreement(page).getByRole('button', { name: 'I agree' }).click();
  await expect(agreement(page)).toHaveCount(0);
}

/** The agreement, then Welcome to the end of the sample, choosing "New lawyer" and the offered answers. */
export async function firstRunToSample(page: Page) {
  await page.goto('/');
  await agree(page);
  await expect(page.getByRole('heading', { name: 'Practice thinking through a deal, with a mentor beside you.' })).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /New lawyer/ }).click();
  await expect(page.getByRole('log', { name: 'Sample session' })).toBeVisible();
  // The sample says what it is about: the brief, and the colleague who asked, marked as simulated.
  const context = page.getByRole('group', { name: 'The scenario' });
  await expect(context).toContainText('Marcus, an account executive at a software company');
  await expect(context).toContainText('Marcus, Account Executive');
  await expect(context).toContainText('(simulated)');
  await expect(context).toContainText('Can I tell them we agree?');
}

/**
 * Focus is on some control or heading, never on the page itself. A screen change finishes a moment
 * after the key press (a save, then a render, then focus), so this waits briefly; focus that never
 * arrives still fails.
 */
export async function expectFocusNotOnBody(page: Page, when: string) {
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.tagName ?? ''), { message: `focus after ${when}`, timeout: 2000 })
    .not.toMatch(/^(BODY|HTML|)$/);
}

export async function completeSample(page: Page) {
  await firstRunToSample(page);
  await page.getByRole('button', { name: "I'm not sure" }).click();
  await page.getByRole('button', { name: 'Support takes the call and finance pays the credits' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** Setup with the scripted provider: an obviously fake key, which is only checked against the script. */
export async function setUpProvider(page: Page, provider: 'anthropic' | 'ollama' = 'anthropic') {
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  if (provider === 'anthropic') {
    // Real code path: ProviderSetup calls setKey (in-memory only) when the check passes.
    await page.getByText('Your own API key').click();
    await page.getByLabel('Anthropic API key').fill(FAKE_KEY);
    await page.getByRole('button', { name: 'Load models' }).click();
  } else {
    // Ollama needs no key, so a reload leaves nothing missing, as for a real learner.
    await page.getByText('Local or Ollama cloud models').click();
  }
  // The whole model card is one label stretched over the card, as for a real click.
  await page.locator('label', { hasText: 'Scripted' }).click();
  await expect(page.getByRole('radio', { name: 'Scripted' })).toBeChecked();
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
}

export async function firstRunToHome(page: Page, provider: 'anthropic' | 'ollama' = 'anthropic') {
  await completeSample(page);
  await setUpProvider(page, provider);
}

/** Home to the first Analyse question: two suggestions and one own question, then "I'm ready". */
export async function startSession(page: Page) {
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  await expect(page.getByRole('heading', { name: /Frame/ })).toBeVisible();
  await page.getByRole('button', { name: /Who else is affected if we agree/ }).click();
  await page.getByRole('button', { name: /What data do we hold for them/ }).click();
  await page.getByLabel('Your own question').fill('What is behind the Friday deadline?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('Friday is quarter end. If it slips, the deal moves to next quarter.')).toBeVisible();
  await page.getByRole('button', { name: "I'm ready" }).click();
  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Stage 2 of 4: Analyze' })).toBeVisible();
  expect(await page.locator('main').innerText()).not.toContain('Analyse');
}

const answer = (page: Page) => page.getByLabel('Your answer', { exact: true });
const mentorLines = (page: Page) => page.locator('[data-speaker="mentor"]');

/** Point 1 by pressing "I'm not sure" until the mentor shows the answer. */
export async function pointOneToReveal(page: Page) {
  await page.getByRole('button', { name: "I'm not sure" }).click();
  await expect(mentorLines(page)).toHaveCount(2);
  await page.getByRole('button', { name: "I'm not sure" }).click();
  await expect(mentorLines(page)).toHaveCount(3);
  await page.getByRole('button', { name: "I'm not sure" }).click();
  await expect(mentorLines(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
}

export async function nextPoint(page: Page) {
  await page.getByRole('button', { name: 'Next' }).click();
}

/** Point 2's answer in the seed session, which the first scripted reading counts as a hit with no help: the habit's evidence quote. */
export const UNAIDED_ANSWER = "It is attached to quarter end, so it is Dana's target and not a date Northwind needs.";

/** An answer that the first scripted reading counts as a hit, with no help. */
export async function answerUnaided(page: Page) {
  await answer(page).fill(UNAIDED_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted acknowledgement/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
}

/**
 * Point 3: a first answer the reading misses as incomplete, a follow-up (the smaller question, as the
 * mentor words it to the answer), then a hit.
 */
export async function answerAfterSmallerQuestion(page: Page) {
  await answer(page).fill('We could say no.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(mentorLines(page)).toHaveCount(2);
  await expect(page.getByText('smaller question', { exact: true })).toBeVisible();
  await expect(page.getByText(/^Scripted follow-up: /)).toBeVisible();
  await answer(page).fill('We could offer a higher cap for data breaches, at a stated number.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted acknowledgement/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
}

/** From Analyse point 1 through the end of the session, back on Home. */
export async function finishSession(page: Page) {
  await pointOneToReveal(page);
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Point 2 of 3/ })).toBeVisible();
  await answerUnaided(page);
  await finishFromPointTwo(page);
}

/** From point 2 answered (its Next enabled) through the end of the seed session, back on Home. */
export async function finishFromPointTwo(page: Page) {
  await nextPoint(page);
  await expect(page.getByRole('heading', { name: /Point 3 of 3/ })).toBeVisible();
  await answerAfterSmallerQuestion(page);
  await nextPoint(page);

  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  const draft = page.getByLabel('Your reply to Dana');
  await draft.fill('Short answer: not yet. What I\'d offer them: a higher cap for data breaches at a stated sum.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted first note/)).toBeVisible();
  await draft.fill('Short answer: not yet. Support and finance carry this after signing, so a higher cap at a stated sum is my offer.');
  await page.getByRole('button', { name: 'Revise' }).click();
  await expect(page.getByText(/Scripted second note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  // Reflect opens with the session read back: the mentor's narrative, then the table of points.
  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await expect(page.getByText(/^Scripted narrative: /)).toBeVisible();
  await expect(page.getByRole('table', { name: 'Your session, read back' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'What you asked, and what mattered here' })).toBeVisible();
  await page.getByLabel('Your answer to the changed fact').fill('No, patient records change how large a breach could be.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted variant note/)).toBeVisible();
  // The bundled content is unreviewed draft, and the standing line says so.
  await expect(page.getByText('Feedback here is written by an AI model working from draft teaching material that has not yet been reviewed by an expert. It is not legal advice.')).toBeVisible();
  await expect(page.getByText(/reviewed habits/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
}

/** Everything the learner may have typed that must never reach browser storage. */
export async function storageDump(page: Page): Promise<string> {
  return page.evaluate(async () => {
    const parts: string[] = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })];
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    for (const name of Array.from(db.objectStoreNames)) {
      const rows: unknown[] = await new Promise((res, rej) => {
        const r = db.transaction(name).objectStore(name).getAll();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      parts.push(JSON.stringify(rows));
      const keys: unknown[] = await new Promise((res, rej) => {
        const r = db.transaction(name).objectStore(name).getAllKeys();
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      parts.push(JSON.stringify(keys));
    }
    db.close();
    return parts.join('\n');
  });
}

// ---- The scripted provider's hook in the end-to-end build (src/provider/e2e-harness.ts) ----

type HookWindow = Window & {
  __tttE2EScript?: string;
  __tttE2E?: { calls: { purpose: string; system: string; user: string }[]; open(gate: string): void };
};

/**
 * A written plan on this page with no point where less is the call and no point that asks the neutral question: the "do less"
 * point and the neutral question are exercised by Task 10's spec, and the flows that call this were scripted for neither.
 * Test side only: every Math.random of the page, from its first load, is moved into [DRAW_FLOOR, 1) (draw-floor.ts). The
 * picker's two draws that could add them (due at the level's rate; asked at askOnFullRate) then never hold, as long as every
 * one of those rates is at most the floor; src/engine/e2e-pin.test.ts fails by name when one is raised above it.
 * Every other draw of the page is moved into the upper part of its range too, so these flows see narrower plans than a
 * learner does: a weighted draw (the anchor, a companion, the topic) never takes the first-ranked candidate of three; a fresh
 * anchor's kind, the industry, the deal type and the lens order come from the later part of their lists; a context is drawn
 * from the later part of the best ones. It does not stop the forced first contrast (from the third session, for a learner who
 * has not met one): a spec that calls this never writes a third scenario. Nor does it stop the look-alike's own "do less" point:
 * a look-alike Home offers has one, forced and with no draw, until the learner has met one (pickLookAlike, flipOf). The specs
 * that take the look-alike either stop before its points (dynamic.spec.ts) or are written for that point (less-point.spec.ts).
 */
export async function withoutLessOrAsk(page: Page) {
  await page.addInitScript((floor) => {
    const draw = Math.random.bind(Math);
    Math.random = () => floor + draw() * (1 - floor);
  }, DRAW_FLOOR);
}

/**
 * Every written scenario in this page's store, as if it had been written before contexts existed: its `context` taken off
 * (it has no `flipped`: only a look-alike's has one). Test side only, for a flow scripted before a look-alike could be built on a
 * stored scenario: the next written plan for a habit practiced once on it is then the contrast pair made before a flip existed
 * (Task 9's contrast-before-flip), never a flipped pair, whose first question and point order its script does not hold.
 */
export async function asWrittenBeforeContexts(page: Page) {
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const rows: { source?: string; context?: unknown; flipped?: unknown }[] = await new Promise((res, rej) => {
      const r = db.transaction('scenarios').objectStore('scenarios').getAll();
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    for (const row of rows.filter((s) => s.source === 'generated')) {
      if (row.flipped !== undefined) throw new Error('a stored look-alike cannot be taken back to before contexts');
      const { context: _gone, ...before } = row;
      await new Promise<void>((res, rej) => {
        const t = db.transaction('scenarios', 'readwrite');
        t.objectStore('scenarios').put(before);
        t.oncomplete = () => res();
        t.onerror = () => rej(t.error);
      });
    }
    db.close();
  });
}

/** The script every scripted provider of this page replays, from its first load (and after a reload). */
export async function useScript(page: Page, name: string) {
  await page.addInitScript((n) => {
    (window as HookWindow).__tttE2EScript = n;
  }, name);
}

/** Changes the script for the providers made from now on (each session start makes one), until the next load. */
export async function switchScript(page: Page, name: string) {
  await page.evaluate((n) => {
    (window as HookWindow).__tttE2EScript = n;
  }, name);
}

/** Releases every scripted reply held on this gate. */
export async function openGate(page: Page, gate: string) {
  await page.evaluate((g) => (window as HookWindow).__tttE2E!.open(g), gate);
}

/** Every call the page's scripted providers received, in order: what the app sent. */
export async function sentCalls(page: Page): Promise<{ purpose: string; system: string; user: string }[]> {
  return page.evaluate(() => (window as HookWindow).__tttE2E?.calls ?? []);
}

/** The rows of each store in the app's database, read through the page. */
export async function storeRows(page: Page): Promise<Record<'settings' | 'sessions' | 'habits' | 'scenarios', unknown[]>> {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const out: Record<string, unknown[]> = {};
    for (const name of ['settings', 'sessions', 'habits', 'scenarios']) {
      out[name] = Array.from(db.objectStoreNames).includes(name)
        ? await new Promise((res, rej) => {
            const r = db.transaction(name).objectStore(name).getAll();
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          })
        : [];
    }
    db.close();
    return out as Record<'settings' | 'sessions' | 'habits' | 'scenarios', unknown[]>;
  });
}

/** Habit records put straight into the app's store (each replaces any record of its habit), as the map and teach-back read them. */
export async function putHabits(page: Page, records: unknown[]) {
  await page.evaluate(async (rows) => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise<void>((res, rej) => {
      const t = db.transaction('habits', 'readwrite');
      for (const row of rows) t.objectStore('habits').put(row);
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
    db.close();
  }, records);
}

/**
 * Finished sessions put straight into the app's store, as startSession begins one and finish ends it (every point done, nothing
 * typed), each on a scenario of the build's catalog: what a seeded habit record's evidence points at.
 */
export async function putFinishedSessions(page: Page, sessions: { id: string; scenarioId: string; points: number; at: number }[]) {
  await page.evaluate(async (list) => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    await new Promise<void>((res, rej) => {
      const t = db.transaction('sessions', 'readwrite');
      for (const s of list) {
        t.objectStore('sessions').put({
          id: s.id, scenarioId: s.scenarioId, level: 'guided', stage: 'done', asked: [], current: s.points - 1, touched: [], draft: null, notes: [],
          revised: false, variantReply: null, variantNote: null, startedAt: s.at, updatedAt: s.at,
          points: Array.from({ length: s.points }, () => ({ followUps: 0, help: [], outcome: 'unaided', done: true, pending: false, turns: [] })),
        });
      }
      t.oncomplete = () => res();
      t.onerror = () => rej(t.error);
    });
    db.close();
  }, sessions);
}

/**
 * From this page's first load, every text the page's document ever holds that contains `needle` is recorded: each node added (its text
 * as added), each text node's every value (the value a change replaced, and the value it holds when read), and each field's value as
 * typed. A mutation's record keeps the value it replaced, so a text shown for a moment and changed again before the record is read is
 * still seen. `seenText` reads what was recorded.
 */
export async function watchForText(page: Page, needle: string) {
  await page.addInitScript((n) => {
    const w = window as unknown as { textSeen?: Record<string, string[]> };
    w.textSeen ??= {};
    const seen: string[] = (w.textSeen[n] = []);
    const note = (where: string, text: string | null | undefined) => {
      if (text && text.includes(n)) seen.push(`${where}: ${text.slice(0, 120)}`);
    };
    const observer = new MutationObserver((records) => {
      for (const r of records) {
        if (r.type === 'characterData') {
          note('replaced text', r.oldValue);
          note('text', (r.target as CharacterData).data);
        } else if (r.type === 'attributes') {
          note(`attribute ${r.attributeName}`, (r.target as Element).getAttribute(r.attributeName ?? ''));
        } else {
          for (const node of Array.from(r.addedNodes)) note('added', node.textContent);
        }
      }
    });
    const start = () => observer.observe(document, { subtree: true, childList: true, characterData: true, characterDataOldValue: true, attributes: true });
    if (document.documentElement) start();
    else document.addEventListener('readystatechange', start, { once: true });
    document.addEventListener('input', (e) => note('typed', (e.target as HTMLInputElement).value), true);
  }, needle);
}

/**
 * From this page's first load, every value the app writes to IndexedDB (each `put` and `add` of any object store, and each cursor's
 * `update`: the three ways a value is written), serialized as it is
 * at the moment of the write, is recorded in order. A value written and later overwritten is still in the record. `storeWrites` reads it.
 */
export async function recordStoreWrites(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { storeWrites: string[] };
    w.storeWrites = [];
    const serialize = (v: unknown) => {
      try {
        return JSON.stringify(v) ?? String(v);
      } catch {
        return String(v);
      }
    };
    for (const name of ['put', 'add'] as const) {
      const original = IDBObjectStore.prototype[name];
      IDBObjectStore.prototype[name] = function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
        w.storeWrites.push(`${this.name}.${name}: ${serialize(value)}`);
        return key === undefined ? original.call(this, value) : original.call(this, value, key);
      };
    }
    // The third way to write a value: a cursor's update, recorded under its store's name.
    const update = IDBCursor.prototype.update;
    IDBCursor.prototype.update = function (this: IDBCursor, value: unknown) {
      const store = this.source instanceof IDBIndex ? this.source.objectStore : (this.source as IDBObjectStore);
      w.storeWrites.push(`${store.name}.cursor.update: ${serialize(value)}`);
      return update.call(this, value);
    };
  });
}

/** Every write `recordStoreWrites` saw on this page since its last load. */
export const storeWrites = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { storeWrites?: string[] }).storeWrites ?? []);

/** What `watchForText` recorded of `needle` on this page since its last load. */
export const seenText = (page: Page, needle: string): Promise<string[]> =>
  page.evaluate((n) => (window as unknown as { textSeen?: Record<string, string[]> }).textSeen?.[n] ?? [], needle);

/** First run as "Practicing, new to tech deals" (Supported, a level with no reviewed scenario), the sample skipped. */
export async function firstRunPractising(page: Page) {
  await page.goto('/');
  await agree(page);
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /Practicing, new to tech deals/ }).click();
  await page.getByRole('button', { name: 'Skip' }).click();
  await setUpProvider(page);
}

// ---- A written session (e2e/scripts/written-session.json) ----

/** The end of the written scenario's title: the device writes it from the plan's deal type, which the picker draws, and the other side's name. */
export const WRITTEN_TITLE = ': Halverston Mills';
/** The whole title, whatever deal type the plan drew. */
export const titleEnding = (counterparty: string) => new RegExp(`^[A-Z][^:]*: ${counterparty}$`);
export const STILL_WRITING_LINE = 'The mentor is still writing its questions for this scenario. Your work here is saved once they are ready.';
export const TRIMMED = 'Who outside the deal team would have to keep this promise after signing?';
export const AS_WRITTEN = 'Given the short timeline, who outside the deal team would have to keep this promise after signing?';
export const AI_LINE = /^This scenario, its questions and its checklist were written by an AI model \(scripted\)\. No expert has reviewed them\.$/;

export const draftLine = (page: Page) => page.locator('[data-drafting-line] [role="status"]');
export const frameHeading = (page: Page) => page.getByRole('heading', { name: 'Frame: decide what to ask' });

/** Home's first door, through the waiting screen, to Frame on a written scenario's situation while its questions are still held by the script. */
/** `gate`: the gate its script holds the situation on (a gate, once open, stays open for the page). */
export async function toDraftFrame(page: Page, title = WRITTEN_TITLE, gate = 'situation'): Promise<string> {
  // Nothing is kept until the whole scenario has passed: the store, every part of it, is as it was before the press.
  const before = await settledDump(page);
  await page.getByRole('button', { name: 'Give me a scenario' }).click();
  // The waiting screen while the situation is written (the script holds it until the gate opens).
  await expect(page.getByRole('heading', { name: 'Writing a scenario for you…' })).toBeVisible();
  expect(await settledDump(page), 'the store while the situation is written').toBe(before);
  await openGate(page, gate);
  await expect(frameHeading(page)).toBeVisible();
  await expect(draftLine(page)).toHaveText(STILL_WRITING_LINE);
  await expect(page.getByText(title, { exact: false }).first()).toBeVisible();
  expect(await settledDump(page), 'the store on Frame while the questions are written').toBe(before);
  return before;
}

/** The whole store (every object store with its keys, localStorage, sessionStorage), read after the page has drawn twice. */
export async function settledDump(page: Page): Promise<string> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  return storageDump(page);
}

/** Frame on the written scenario: one suggested question, one of the learner's own, then I'm ready. */
export async function frameWork(page: Page) {
  await page.getByRole('button', { name: /Who keeps the servers running for this plan\?/ }).click();
  await expect(page.getByText('A hosting partner runs the servers, and its backup copies sit in a second region abroad.')).toBeVisible();
  await page.getByLabel('Your own question').fill('What is this order worth to us?');
  await page.getByRole('button', { name: 'Ask', exact: true }).click();
  await expect(page.getByText('The plan is worth about ninety thousand dollars a year for three years.')).toBeVisible();
}

/** From Analyze point 1 of a written session to Home: point 1 answered, every other point shown, Advise, Reflect. */
export async function finishWritten(
  page: Page,
  { first = TRIMMED, notAsked = AS_WRITTEN, answer = 'Before we agree, the hosting partner keeps the servers, so it has to agree too.' } = {},
) {
  const heading = page.getByRole('heading', { name: /^Analyze: Point 1 of \d$/ });
  await expect(heading).toBeVisible();
  const total = Number(/of (\d)$/.exec((await heading.innerText()).trim())![1]);
  expect(total).toBeGreaterThanOrEqual(2);
  // The question the model wrote with a premise is asked as the device repaired it.
  await expect(page.getByText(first, { exact: true })).toBeVisible();
  if (notAsked) await expect(page.getByText(notAsked)).toHaveCount(0);
  await expect(page.getByText(AI_LINE)).toBeVisible();

  await page.getByLabel('Your answer', { exact: true }).fill(answer);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted written acknowledgement/)).toBeVisible();
  // With the read on screen, the line is still said once (the design session, Task 20).
  await expect(page.getByText(AI_LINE)).toHaveCount(1);
  await page.getByRole('button', { name: 'Next' }).click();
  for (let n = 2; n <= total; n++) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of ${total}` })).toBeVisible();
    await page.getByRole('button', { name: 'Show me' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
  }

  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  await page.getByLabel(/^Your reply to /).fill('Not yet. The hosting partner keeps the backups abroad, so I would promise the main copies now and the backups by a set date.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted written margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await expect(page.getByText(/^Scripted written narrative: /)).toBeVisible();
  await page.getByLabel('Your answer to the changed fact').fill('Then the promise matches what the setup already does.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted written variant note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
}

// ---- The learner's own situation (e2e/scripts/own-session.json) ----

/** Invented: a company, an amount, a person and an email address. Sent as written, after the notice. */
export const OWN_TEXT =
  'Our reseller, Corvane Systems Inc, wants $1.8 million back, and I need to decide what to ask first. ' +
  'The reseller says the product did not do what was promised, and our sales team does not agree with that. ' +
  'Odalys Brennecke is their counsel; write to odalys.brennecke@example.com.';
export const OWN_TITLE = 'A reseller asks for its money back';
export const OWN_ANSWER = 'I think support and finance would carry the refund, so they need a say before we agree.';

/** Home to the paste screen, the text typed. Nothing is sent: the learner still has to press Send and confirm the notice. */
export async function pasteOwn(page: Page) {
  await page.getByRole('button', { name: 'Bring my own' }).click();
  await expect(page.getByRole('heading', { name: 'Bring your own' })).toBeVisible();
  const box = page.getByRole('textbox', { name: 'Your situation' });
  await box.fill(OWN_TEXT);
  await expect(page.getByText('This text will be sent to the scripted test provider, model scripted.')).toBeVisible();
}

/** Send on the notice that "Send to the mentor" opens: the press that sends the learner's own text. */
export async function confirmNotice(page: Page) {
  const notice = page.getByRole('dialog', { name: 'Before you send this' });
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Send', exact: true }).click();
}

/**
 * From the reading to Home: That's right, Frame with one question known and one to find out, Analyze, Advise, Reflect.
 * `stop`, when given, is awaited at each closed point in Analyze (`analyse-1` to `analyse-3`) and at Reflect once its
 * narrative shows (`reflect`), before the walk goes on.
 */
export async function ownSessionFromReading(page: Page, stop: (where: string) => Promise<void> = async () => {}) {
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
  await expect(page.getByText('Written by an AI model from your text. Check it before you go on.')).toBeVisible();
  await page.getByRole('button', { name: "That's right" }).click();

  await expect(frameHeading(page)).toBeVisible();
  // The two header lines only an own session has.
  await expect(page.getByText(/^This session uses the scripted test provider, model scripted\. What you write in this session is sent/)).toBeVisible();
  await expect(page.locator('[data-speaker="colleague"]')).toHaveCount(0);
  await page.getByRole('textbox', { name: 'Your question' }).fill('What exactly did the order form promise?');
  await page.getByRole('textbox', { name: 'What you know' }).fill('It lists three features and no uptime figure.');
  await page.getByRole('button', { name: 'Save what I know' }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('When did the reseller first complain?');
  await page.getByRole('button', { name: "I'd need to find out" }).click();
  await expect(page.getByRole('log', { name: 'Your questions' }).getByText('To find out')).toBeVisible();
  await page.getByRole('button', { name: "I'm ready" }).click();

  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await expect(page.getByText('Who will deal with the fallout if the reseller gets its money back?')).toBeVisible();
  await page.getByLabel('Your answer', { exact: true }).fill(OWN_ANSWER);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Where it showed' })).toContainText('Scripted own acknowledgement');
  await stop('analyse-1');
  await page.getByRole('button', { name: 'Next' }).click();
  for (const n of [2, 3]) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of 3` })).toBeVisible();
    await page.getByRole('button', { name: 'Show me' }).click();
    await expect(page.getByText('Here is how an experienced counsel reasons at a point like this.', { exact: false })).toBeVisible();
    await stop(`analyse-${n}`);
    await page.getByRole('button', { name: 'Next' }).click();
  }

  await expect(page.getByRole('heading', { name: 'Advise: write your advice' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Who are you writing to?' })).toBeVisible();
  await page.getByRole('radio', { name: 'A client' }).check();
  await page.getByRole('textbox', { name: 'Your advice' }).fill('Not yet. I need to know what the order form promised before we offer anything back.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted own margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Questions you raised' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Questions an experienced counsel would ask' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'A hypothetical, proposed by the AI mentor' })).toBeVisible();
  await expect(page.getByText(/^Scripted own narrative: /)).toBeVisible();
  await stop('reflect');
  await page.getByRole('textbox', { name: 'Your reply to the hypothetical' }).fill('Then the open invoices become part of what we negotiate.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted own hypothetical note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Your own scenarios' }).getByRole('listitem')).toHaveText([new RegExp(OWN_TITLE)]);
}

// ---- The keyboard: every step by key, and focus never on nothing ----

/**
 * The key a keyboard user presses for Tab (or Shift+Tab) in this browser: in WebKit, Option+Tab, since Safari's default skips buttons on
 * a plain Tab (unless the system's "Keyboard navigation" is on). The one choice, used by `keyboardWalk` and by e2e-prod/map.spec.ts.
 */
export const tabKeyFor = (browserName: string, key: 'Tab' | 'Shift+Tab' = 'Tab'): string =>
  browserName === 'webkit' ? (key === 'Tab' ? 'Alt+Tab' : 'Alt+Shift+Tab') : key;

/** How many elements of the page a Tab can reach: a bound for a walk that Tabs until it finds one (it must fail, not run on). */
export const tabStops = (page: Page): Promise<number> =>
  page.evaluate(
    () =>
      Array.from(document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')).filter(
        (e) => e.tabIndex >= 0 && !(e as HTMLButtonElement).disabled && e.getClientRects().length > 0,
      ).length,
  );

/**
 * The keyboard walk the keyboard specs share. `tabTo` presses Tab (or Shift+Tab) until the focused control's name matches,
 * checking after each press that focus is on something; `press` is a key that changes the screen, then focus is on
 * something before anything else is pressed; `watchFocus` records, every frame until the page loads again, each moment
 * focus rests on nothing, and `lostFocus` reads what it recorded (the screen's heading or status at that moment).
 * In WebKit each Tab is pressed as Option+Tab: Safari's default skips buttons on a plain Tab (unless the system's "Keyboard
 * navigation" is on), and Option+Tab is how a Safari user reaches every control (less-point.spec.ts does the same).
 */
export function keyboardWalk(page: Page, browserName: string = 'chromium') {
  const tabKeyOf = (key: 'Tab' | 'Shift+Tab') => tabKeyFor(browserName, key);
  const focused = () =>
    page.evaluate(() => {
      const a = document.activeElement as HTMLElement | null;
      const labelled = a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement ? a.labels?.[0]?.textContent : null;
      return { tag: a?.tagName ?? '', text: (labelled ?? a?.getAttribute('aria-label') ?? a?.textContent ?? '').replace(/\s+/g, ' ').trim() };
    });
  /**
   * A record, kept on the page, of every moment focus left an element for nothing: when, what it left, and, a frame later, whether
   * that element was still in the page and whether it was disabled. Installed once per page load; read when focus is found on nothing,
   * so a failure names the step and what was removed or disabled at that moment (Task 20, run 3's focus loss).
   */
  const installFocusLog = () =>
    page.evaluate(() => {
      const w = window as unknown as { focusLog?: { at: number; left: string; connected?: boolean; disabled?: boolean }[] };
      if (w.focusLog) return;
      const log: NonNullable<typeof w.focusLog> = [];
      w.focusLog = log;
      const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
      document.addEventListener('focusout', (e) => {
        if ((e as FocusEvent).relatedTarget !== null) return;
        const el = e.target as HTMLElement;
        const entry: (typeof log)[number] = { at: Math.round(performance.now()), left: describe(el) };
        log.push(entry);
        if (log.length > 20) log.shift();
        requestAnimationFrame(() => {
          entry.connected = el.isConnected;
          entry.disabled = (el as HTMLButtonElement).disabled === true;
        });
      }, true);
    });
  const focusLog = () => page.evaluate(() => (window as unknown as { focusLog?: unknown[] }).focusLog ?? []);
  const tabTo = async (name: RegExp, key: 'Tab' | 'Shift+Tab' = 'Tab') => {
    await installFocusLog();
    // Focus already on it (the screen put it there): nothing to press.
    const start = await focused();
    if (name.test(start.text)) return;
    // Every control the walk passed through, for the message if focus is found on nothing.
    const walked = [`${start.tag} "${start.text.slice(0, 30)}"`];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press(tabKeyOf(key));
      const f = await focused();
      walked.push(`${f.tag} "${f.text.slice(0, 30)}"`);
      if (/^(BODY|HTML|)$/.test(f.tag)) {
        const log = await focusLog();
        expect(f.tag, `after ${key} ${i + 1} looking for ${name}; walked: ${walked.join(' > ')}; focus left for nothing: ${JSON.stringify(log.slice(-5))}`).not.toMatch(/^(BODY|HTML|)$/);
      }
      if (name.test(f.text)) return;
    }
    throw new Error(`${key} never reached ${name}; walked: ${walked.join(' > ')}`);
  };
  const press = async (key: 'Enter' | 'Space' | 'Escape', what: string) => {
    await page.keyboard.press(key);
    await expectFocusNotOnBody(page, `${key} on ${what}`);
  };
  const typeInto = async (name: RegExp, text: string, key: 'Tab' | 'Shift+Tab' = 'Tab') => {
    await tabTo(name, key);
    await page.keyboard.type(text);
  };
  const watchFocus = () =>
    page.evaluate(() => {
      const w = window as unknown as { lostFocus: string[] };
      w.lostFocus = [];
      const look = () => {
        const a = document.activeElement;
        if (a === null || a === document.body) w.lostFocus.push(document.querySelector('main h2, main [role="status"]')?.textContent?.trim().slice(0, 60) ?? '(no heading)');
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
  const lostFocus = () => page.evaluate(() => (window as unknown as { lostFocus: string[] }).lostFocus);
  /** One Tab, as this browser's keyboard user presses it (see `tabKey`). */
  const tab = (key: 'Tab' | 'Shift+Tab' = 'Tab') => page.keyboard.press(tabKeyOf(key));
  return { focused, tabTo, press, typeInto, watchFocus, lostFocus, tab };
}

// ---- Contrast, as the browser draws it ----

export type Pair = { fg: string; bg: string; ratio: number; text: string };
type Mix = { mix: string; percent: number; over: string };

/**
 * Every piece of text on the page that a learner can read, with its colour and the colour behind it, as the browser
 * computes them, each named by the theme token it is (or by the TEXT_PAIRS mix it equals), and its contrast. Text in a
 * control that is disabled or dimmed (opacity below 1: an inactive component, which WCAG 1.4.3 exempts), text that is
 * not shown, and the stage rail's SVG labels (their colour is a fill, checked in TEXT_PAIRS as --ink) are left out.
 */
export async function textPairs(page: Page, mixes: Mix[]): Promise<Pair[]> {
  return page.evaluate((mixList) => {
    const TOKENS = ['--sheet', '--margin', '--line', '--ink', '--muted', '--accent', '--bubble', '--lantern', '--nudge'];
    const root = getComputedStyle(document.documentElement);
    const hex = (v: string) => v.trim().toUpperCase();
    const rgbOfHex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
    const tokens = new Map(TOKENS.map((t) => [t, rgbOfHex(hex(root.getPropertyValue(t)))]));
    const parse = (c: string): [number, number, number, number] => {
      const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/.exec(c);
      if (srgb) return [+srgb[1] * 255, +srgb[2] * 255, +srgb[3] * 255, srgb[4] === undefined ? 1 : +srgb[4]];
      const m = /^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/] ?([\d.]+))?\)$/.exec(c);
      if (!m) throw new Error(`cannot read the colour ${c}`);
      return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    };
    const over = (top: number[], under: number[]) => top.slice(0, 3).map((v, i) => v * top[3] + under[i] * (1 - top[3]));
    const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 1.01);
    const mixRgb = (m: Mix) => tokens.get(m.mix)!.map((v, i) => Math.round(v * (m.percent / 100) + tokens.get(m.over)![i] * (1 - m.percent / 100)));
    const name = (rgb: number[]) => {
      for (const [t, v] of tokens) if (near(rgb, v)) return t;
      for (const m of mixList) if (near(rgb, mixRgb(m))) return `${m.mix} ${m.percent}% over ${m.over}`;
      return `rgb(${rgb.map(Math.round).join(', ')})`;
    };
    const lum = (rgb: number[]) => {
      const c = rgb.map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
    };
    const backgroundOf = (el: Element | null): number[] => {
      const layers: number[][] = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) {
          layers.push(c);
          if (c[3] === 1) break;
        }
      }
      let rgb = [255, 255, 255];
      for (const layer of layers.reverse()) rgb = over(layer, rgb);
      return rgb;
    };
    const out: Pair[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      if (el.closest('svg')) continue;
      const own = Array.from(el.childNodes).some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim() !== '');
      if (!own) continue;
      const box = (el as HTMLElement).getClientRects();
      if (box.length === 0) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility !== 'visible' || cs.clipPath !== 'none' || cs.clip.startsWith('rect')) continue;
      if (el.closest(':disabled') || el.closest('[aria-disabled="true"]')) continue;
      let dim = false;
      for (let e: Element | null = el; e; e = e.parentElement) if (parseFloat(getComputedStyle(e).opacity) < 1) dim = true;
      if (dim) continue;
      const fgRaw = parse(cs.color);
      const bg = backgroundOf(el);
      const fg = over(fgRaw, bg);
      const [hi, lo] = [lum(fg), lum(bg)].sort((a, b) => b - a);
      out.push({ fg: name(fg), bg: name(bg), ratio: (hi + 0.05) / (lo + 0.05), text: (el.textContent ?? '').trim().slice(0, 50) });
    }
    return out;
  }, mixes);
}

/** TEXT_PAIRS as src/theme/tokens.test.ts lists it: its mixes, and every pair named as `fg on bg`. */
export function listedPairs(): { mixes: Mix[]; listed: Set<string> } {
  const src = readFileSync(new URL('../src/theme/tokens.test.ts', import.meta.url), 'utf8');
  const list = src.slice(src.indexOf('const TEXT_PAIRS'), src.indexOf('];', src.indexOf('const TEXT_PAIRS')));
  const mixes = [...list.matchAll(/\{ mix: '(--[\w-]+)', percent: (\d+), over: '(--[\w-]+)' \}/g)].map((m) => ({ mix: m[1], percent: +m[2], over: m[3] }));
  const listed = new Set(
    [...list.matchAll(/\['(--[\w-]+)', (?:'(--[\w-]+)'|\{ mix: '(--[\w-]+)', percent: (\d+), over: '(--[\w-]+)' \})\]/g)].map((m) =>
      m[2] ? `${m[1]} on ${m[2]}` : `${m[1]} on ${m[3]} ${m[4]}% over ${m[5]}`,
    ),
  );
  return { mixes, listed };
}

/**
 * A contrast sweep over the screens a spec walks: `sweep(screen)` reads every pair on the page in both themes (and puts the
 * look back as it was); `failures` holds each pair under 4.5:1, and `unlisted()` each pair drawn that TEXT_PAIRS does not list.
 */
export function contrastSweep(page: Page) {
  const { mixes, listed } = listedPairs();
  expect(listed.size).toBeGreaterThan(5);
  const seen = new Map<string, string>();
  const failures: string[] = [];
  const sweep = async (screen: string) => {
    const was = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
    for (const theme of ['dawn', 'lamplight']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      for (const p of await textPairs(page, mixes)) {
        const pair = `${p.fg} on ${p.bg}`;
        if (!seen.has(pair)) seen.set(pair, `${screen}: "${p.text}"`);
        if (p.ratio < 4.5) failures.push(`${theme}, ${screen}: ${pair} is ${p.ratio.toFixed(2)}:1 ("${p.text}")`);
      }
    }
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t ?? 'dawn'), was);
  };
  const unlisted = () => [...seen.keys()].filter((p) => !listed.has(p));
  const report = () => console.log(`Pairs drawn on these screens:\n${[...seen].map(([pair, where]) => `  ${pair}   (first seen: ${where})`).join('\n')}`);
  return { sweep, failures, seen, unlisted, report };
}

// ---- A written session whose later answers cannot be assessed (e2e/scripts/m2-cover.json, m2-cover-second.json) ----

/** Existing lines, as the learner reads them. */
export const COULD_NOT_ASSESS_LINE = 'The mentor could not assess that answer. Try again, or move on.';
export const STRUGGLING_LINE = "This model is struggling with the mentor's format. Try again, or choose a different model.";
export const CAPABILITY_NOTE = 'Our recommendation is about capability only. It is not a statement about privacy, confidentiality or legal privilege.';
export const RAISED = 'Your last two sessions leaned on being shown the answer, so the next ones come with more help. You can change this in Settings.';
export const OFFER_LESS = 'Your last two sessions needed little help. Would you like less of it next time?';
export const ESTIMATE = /^A session at your level usually makes about \d+ model calls, and at most about \d+\. Your provider bills you for them\. This app cannot see prices\.$/;
/** The colleague's reply to the later question in m2-cover.json (its fact f-when). */
export const LATE_REPLY = 'It would bind from the day of signing, before any move of the backups could be made.';
export const SECOND_ANSWER = 'Ashgrove pays the cloud host by usage, so a freeze leaves us carrying every rise.';
/** An answer at a point whose readings are all unusable: a real sentence, not "I'm not sure". */
export const UNREAD_ANSWER = 'I would want to know who signs off on this before anything is promised.';

/**
 * From Analyze point 1 of a cover session to Home, by pointer: point 1 answered and read as a hit with no help; at each later
 * point the answer cannot be assessed (every reading unusable, asked again until none are left), then Move on. With `retry`,
 * Try again once at point 2 (its second could-not-assess raises the struggling lines). `stop` is awaited at the could-not-assess
 * line (`cannot-assess`), after Try again (`struggling`), on Analyze point 1 once the later question's reply shows (`late`), and
 * once point 1's acknowledgement shows (`acknowledged`). The gates m2-cover.json holds a reply on are opened as each is reached.
 */
export async function coverToHome(
  page: Page,
  { answer, late, retry = false, stop = async () => {} }: { answer: string; late?: string; retry?: boolean; stop?: (where: string) => Promise<void> },
) {
  const heading = page.getByRole('heading', { name: /^Analyze: Point 1 of \d$/ });
  await expect(heading).toBeVisible();
  const total = Number(/of (\d)$/.exec((await heading.innerText()).trim())![1]);
  expect(total).toBeGreaterThanOrEqual(2);
  if (late) {
    await page.getByRole('textbox', { name: /^Ask .+ one more question$/ }).fill(late);
    await page.getByRole('button', { name: 'Ask', exact: true }).click();
    await openGate(page, 'late');
    await expect(page.getByRole('list', { name: 'From your questions' })).toContainText(LATE_REPLY);
    await stop('late');
  }
  await page.getByLabel('Your answer', { exact: true }).fill(answer);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^Scripted cover acknowledgement/)).toBeVisible();
  await stop('acknowledged');
  await page.getByRole('button', { name: 'Next' }).click();
  for (let n = 2; n <= total; n++) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of ${total}` })).toBeVisible();
    await page.getByLabel('Your answer', { exact: true }).fill(UNREAD_ANSWER);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    // m2-cover.json holds point 2's first reading, and the first reading of its Try again, on these gates.
    await openGate(page, 'reading');
    const line = page.getByRole('alert').filter({ hasText: COULD_NOT_ASSESS_LINE });
    await expect(line).toBeVisible();
    if (n === 2) {
      await stop('cannot-assess');
      if (retry) {
        await line.getByRole('button', { name: 'Try again' }).click();
        await openGate(page, 'retry');
        await expect(page.getByRole('alert').filter({ hasText: STRUGGLING_LINE })).toContainText(CAPABILITY_NOTE);
        await stop('struggling');
      }
    }
    await page.getByRole('alert').getByRole('button', { name: 'Move on' }).click();
  }
  await expect(page.getByRole('heading', { name: /Advise/ })).toBeVisible();
  await page.getByLabel(/^Your reply to /).fill('Not yet. I would promise what the setup keeps today and the rest by a set date.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^Scripted cover margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Your session, read back' })).toBeVisible();
  await page.getByLabel('Your answer to the changed fact').fill('Then the promise matches what the setup already does.');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/^Scripted cover variant note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
}

/** Home to Analyze point 1 of the second cover session (m2-cover-second.json), its own gates opened. */
export async function toSecondCover(page: Page) {
  await switchScript(page, 'm2-cover-second');
  await toDraftFrame(page, ': Pellmont Dairy', 'situation-2');
  await openGate(page, 'questions-2');
  await expect(draftLine(page)).toHaveText('');
  await page.getByRole('button', { name: /Who pays for the hosting behind this account\?/ }).click();
  await expect(page.getByText('Ashgrove pays a cloud host by usage, and the host raised its rates twice in the last two years.')).toBeVisible();
  await page.getByRole('button', { name: "I'm ready" }).click();
}

// ---- Draft triage (Task 20): the triage specs' steps, on e2e/scripts/triage-*.json and the files in e2e/fixtures ----

export const TRIAGE_DOOR = 'Work through my draft or question';
export const HOME_HEADING = 'What would you like to work on?';
export const MENTOR_STILL_READING = 'The mentor is still reading the document. You can keep going.';
export const RESUME_NOTICE_LINE =
  'The provider or model has changed since you last worked on this triage, so the notice shows again before anything more is sent.';

/** The script every scripted provider of this page replays (e2e/scripts/triage-<name>.json), from its first load and after a reload. */
export async function useTriageScript(page: Page, name: 'draft' | 'product' | 'question') {
  await useScript(page, `triage-${name}`);
}

/** Home's third door to the start screen, and `file` (one of e2e/fixtures) chosen through the file chooser's own input. */
export async function startTriage(page: Page, file: string) {
  await page.getByRole('button', { name: TRIAGE_DOOR }).click();
  await expect(page.getByRole('heading', { name: 'What are you bringing?' })).toBeVisible();
  await page.locator('input[data-triage-file]').setInputFiles(`e2e/fixtures/${file}`);
}

/** The upload notice (before a document is first sent, and again when the provider or model changed). */
export const triageNotice = (page: Page) => page.getByRole('dialog', { name: 'Before your document is sent' });

/** Send on the upload notice, and the notice gone. */
export async function sendTriageNotice(page: Page) {
  await triageNotice(page).getByRole('button', { name: 'Send', exact: true }).click();
  await expect(triageNotice(page)).toHaveCount(0);
}

/** The sweep's document, and the paragraph of its text that holds `quote`. */
const documentRegion = (page: Page) => page.getByRole('region', { name: 'Your document' });

/**
 * `quote` selected in the sweep's document as a script would: a range over its words in the section's text, then the mouse-up the
 * learner's release makes. The pointer's own drag is `dragQuote`'s.
 */
export async function selectQuote(page: Page, quote: string) {
  await expect(documentRegion(page)).toContainText(quote);
  await page.evaluate((q) => {
    const p = Array.from(document.querySelectorAll('[data-document] [data-text]')).find((el) => (el.textContent ?? '').includes(q));
    if (!p || !p.firstChild) throw new Error(`No section holds: ${q}`);
    const at = (p.textContent ?? '').indexOf(q);
    const r = document.createRange();
    r.setStart(p.firstChild, at);
    r.setEnd(p.firstChild, at + q.length);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(r);
    p.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  }, quote);
}

/** `quote` selected by the pointer: pressed at its first letter, dragged to its last, released, as a learner's drag. */
export async function dragQuote(page: Page, quote: string) {
  await expect(documentRegion(page)).toContainText(quote);
  const at = await page.evaluate((q) => {
    const p = Array.from(document.querySelectorAll('[data-document] [data-text]')).find((el) => (el.textContent ?? '').includes(q));
    if (!p || !p.firstChild) throw new Error(`No section holds: ${q}`);
    p.scrollIntoView({ block: 'center' });
    const start = (p.textContent ?? '').indexOf(q);
    const rectOf = (i: number) => {
      const r = document.createRange();
      r.setStart(p.firstChild!, i);
      r.setEnd(p.firstChild!, i + 1);
      return r.getBoundingClientRect();
    };
    const a = rectOf(start);
    const b = rectOf(start + q.length - 1);
    return { x1: a.left + 1, y1: a.top + a.height / 2, x2: b.right - 1, y2: b.top + b.height / 2 };
  }, quote);
  await page.mouse.move(at.x1, at.y1);
  await page.mouse.down();
  await page.mouse.move(at.x2, at.y2, { steps: 8 });
  await page.mouse.up();
}

/** The quote the sweep's "Add an issue" holds now. */
export const heldQuote = (page: Page) => page.getByRole('group', { name: 'Add an issue' }).locator('q');

/** One issue added in the sweep: its title and area, and its quote (by selection) or, for a question, its fact. */
export async function addIssue(page: Page, issue: { title: string; area: string; quote?: string; fact?: string }, how: 'select' | 'drag' = 'select') {
  const form = page.getByRole('group', { name: 'Add an issue' });
  if (issue.quote !== undefined) {
    await (how === 'drag' ? dragQuote(page, issue.quote) : selectQuote(page, issue.quote));
    await expect(form.locator('q')).toHaveText(issue.quote);
  }
  await form.getByRole('textbox', { name: 'The issue, in your words' }).fill(issue.title);
  await form.getByRole('combobox', { name: 'Its area' }).selectOption({ label: issue.area });
  if (issue.fact !== undefined) await form.getByRole('combobox', { name: 'The fact it is about' }).selectOption({ label: issue.fact });
  await form.getByRole('button', { name: 'Add an issue' }).click();
  await expect(form.getByRole('textbox', { name: 'The issue, in your words' })).toHaveValue('');
}

/** An issue's row in the sort (or the depth step), by its title. */
export const issueRow = (page: Page, title: string) => page.getByRole('article', { name: title, exact: true });

/** A draft call on an issue in the sort, saved: the call, the reason, and for a fight or trade the ask and the fallback. */
export async function saveDraftCall(page: Page, i: { title: string; call: string; reason: string; ask: string; fallback: string }) {
  const row = issueRow(page, i.title);
  const names: Record<string, string> = { fight: 'Fight', trade: 'Trade', accept: 'Accept', let_go: 'Let go' };
  await row.getByRole('group', { name: 'Your call' }).getByRole('radio', { name: names[i.call], exact: true }).check();
  await row.getByRole('textbox', { name: 'Your reason, in your own words' }).fill(i.reason);
  await row.getByRole('textbox', { name: 'What you will ask for' }).fill(i.ask);
  await row.getByRole('textbox', { name: 'What you would settle for' }).fill(i.fallback);
  await row.getByRole('button', { name: 'Save this call' }).click();
}

/** The download a press makes, and its bytes. */
export async function downloaded(page: Page, press: () => Promise<void>): Promise<{ name: string; bytes: Buffer }> {
  const [d]: [Download, void] = await Promise.all([page.waitForEvent('download'), press()]);
  const path = await d.path();
  return { name: d.suggestedFilename(), bytes: readFileSync(path) };
}

/** The issues list's two exports, each downloaded. */
export async function exportIssues(page: Page) {
  const list = page.getByRole('region', { name: 'Your issues list' });
  const md = await downloaded(page, () => list.getByRole('button', { name: 'Export as Markdown' }).click());
  const docx = await downloaded(page, () => list.getByRole('button', { name: 'Export as Word' }).click());
  return { md, docx };
}

/** Every triage kept in the app's database, read through the page. */
export async function storedTriages(page: Page): Promise<Record<string, unknown>[]> {
  return page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((res, rej) => {
      const r = indexedDB.open('ttt');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const rows: Record<string, unknown>[] = Array.from(db.objectStoreNames).includes('triages')
      ? await new Promise((res, rej) => {
          const r = db.transaction('triages').objectStore('triages').getAll();
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        })
      : [];
    db.close();
    return rows;
  });
}

/**
 * A depth session from its reading to its end, on triage-draft.json's replies: That's right, Frame with one question known and one to
 * find out, the first point answered in the learner's words and the other two shown, Advise, Reflect with the hypothetical answered,
 * and Done for now, which comes back to the triage's depth step.
 */
export async function depthSession(page: Page) {
  const d = WORDS.draft;
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads it' })).toBeVisible();
  await page.getByRole('button', { name: "That's right" }).click();
  await expect(frameHeading(page)).toBeVisible();
  await page.getByRole('textbox', { name: 'Your question' }).fill('What would a breach of our data cost us?');
  await page.getByRole('textbox', { name: 'What you know' }).fill('The reports hold store sales, not shopper data.');
  await page.getByRole('button', { name: 'Save what I know' }).click();
  await page.getByRole('textbox', { name: 'Your question' }).fill('Has the vendor had a breach before?');
  await page.getByRole('button', { name: "I'd need to find out" }).click();
  await page.getByRole('button', { name: "I'm ready" }).click();

  await expect(page.getByRole('heading', { name: 'Analyze: Point 1 of 3' })).toBeVisible();
  await expect(page.getByText(d.depthQuestions[0])).toBeVisible();
  await page.getByLabel('Your answer', { exact: true }).fill(d.depthAnswer);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Where it showed' })).toContainText('Scripted depth acknowledgement');
  await page.getByRole('button', { name: 'Next' }).click();
  for (const n of [2, 3]) {
    await expect(page.getByRole('heading', { name: `Analyze: Point ${n} of 3` })).toBeVisible();
    await page.getByRole('button', { name: 'Show me' }).click();
    await expect(page.getByText('Here is how an experienced counsel reasons at a point like this.', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
  }

  await expect(page.getByRole('heading', { name: 'Advise: write your advice' })).toBeVisible();
  await page.getByRole('radio', { name: 'A client' }).check();
  await page.getByRole('textbox', { name: 'Your advice' }).fill(d.depthAdvice);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted depth margin note/)).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByText(/^Scripted depth narrative: /)).toBeVisible();
  await page.getByRole('textbox', { name: 'Your reply to the hypothetical' }).fill(d.depthVariant);
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(page.getByText(/Scripted depth hypothetical note/)).toBeVisible();
  await page.getByRole('button', { name: 'Done for now' }).click();
  await expect(page.getByRole('heading', { name: 'Go deep on the few that matter' })).toBeVisible();
}

/**
 * The draft triage, from Home to its sort's start on triage-draft.json: the PDF uploaded, the notice sent, the reading read, the
 * context set, the hidden reading finished, and `issues` added (each quoted by a script's selection unless `drag` names it).
 */
export async function draftToSweep(page: Page) {
  const d = WORDS.draft;
  await startTriage(page, d.file);
  await expect(triageNotice(page)).toBeVisible();
  await sendTriageNotice(page);
  await expect(page.getByRole('heading', { name: 'Here is how the mentor reads your document' })).toBeVisible();
  await page.getByRole('button', { name: 'Go on to the context' }).click();
  await expect(page.getByRole('heading', { name: 'The deal, before the clauses' })).toBeVisible();
  await page.getByRole('radiogroup', { name: 'Which side are you on?' }).getByRole('radio', { name: 'The customer' }).check();
  await page.getByRole('radiogroup', { name: 'What is at stake?' }).getByRole('radio', { name: d.stakesLine }).check();
  await page.getByRole('radiogroup', { name: 'How much leverage do you have?' }).getByRole('radio', { name: d.leverageLine }).check();
  await page.getByRole('button', { name: 'Go on to the sweep' }).click();
  await expect(page.getByRole('heading', { name: 'List the issues you see' })).toBeVisible();
  await expect(page.getByText(MENTOR_STILL_READING)).toHaveCount(0);
}

/** The serious and critical axe findings on the page as it stands, in both themes, each named with `screen`. */
export async function axeFindings(page: Page, screen: string): Promise<string[]> {
  const found: string[] = [];
  const was = await page.evaluate(() => document.documentElement.getAttribute('data-theme'));
  for (const theme of ['dawn', 'lamplight']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const { violations } = await new AxeBuilder({ page }).analyze();
    for (const v of violations) {
      if (v.impact !== 'serious' && v.impact !== 'critical') continue;
      found.push(`${theme}, ${screen}: ${v.id} (${v.impact}) on ${v.nodes.slice(0, 4).map((n) => n.target.join(' ')).join(' | ')}`);
    }
  }
  await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t ?? 'dawn'), was);
  return found;
}

