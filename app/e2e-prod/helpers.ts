// Helpers for the production-build tests. These run against a normal build (dist/, no VITE_E2E): the app's
// real catalog, its real lazy card chunks and the real Ollama provider code. Nothing reaches a model: every
// request to Ollama is answered here, in the browser, by Playwright routing, and every request to any host
// other than the app's own and Ollama's is aborted and fails the test.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect, firefox, webkit, type Page, type Route } from '@playwright/test';
import { contentJson } from './content-files';

const app = fileURLToPath(new URL('..', import.meta.url));
const content = join(app, '..');
const dist = join(app, 'dist');

export const OLLAMA_ORIGIN = 'http://localhost:11434';
/** The one model the fake Ollama lists: a local one (no remote_host, no cloud suffix). */
export const FAKE_MODEL = 'fake-local:1b';

/** Whether Playwright's own build of this browser is on this machine. Nothing is installed by these tests. */
export function installed(browser: 'chromium' | 'webkit' | 'firefox'): boolean {
  try {
    return existsSync({ chromium, webkit, firefox }[browser].executablePath());
  } catch {
    return false;
  }
}

const BROWSER_NAME = { chromium: 'Chromium', webkit: 'WebKit', firefox: 'Firefox' } as const;

/**
 * Whether this browser can deliver a click at all right now: a blank page of the probe's own making, one
 * button whose handler sets a flag, clicked with a short timeout. WebKit on macOS cannot receive pointer input
 * while the screen is locked; a spec that drives the app there would time out, which says nothing about the app.
 */
export async function canClick(page: Page): Promise<boolean> {
  await page.setContent('<button id="probe" onclick="window.__clicked = true">probe</button>');
  try {
    await page.click('#probe', { timeout: 2000 });
  } catch {
    return false;
  }
  return (await page.evaluate(() => (window as unknown as { __clicked?: boolean }).__clicked === true)) === true;
}

/**
 * Call first in a production spec. In a browser that cannot receive a click the spec is skipped, by name and
 * with the reason. In Chromium, which the gate rests on, it fails instead: never skipped.
 */
export async function requireDrivable(page: Page, browserName: 'chromium' | 'webkit' | 'firefox', skip: (reason: string) => void) {
  if (await canClick(page)) return;
  const name = BROWSER_NAME[browserName];
  if (browserName === 'chromium') throw new Error('Chromium could not deliver a click to a blank page; the production-build specs cannot run');
  const reason = `${name} cannot receive pointer input on this machine right now (on macOS this happens while the screen is locked), so this spec did not run in ${name}`;
  // The list reporter does not print a skip's reason, so the run says it here.
  console.log(reason);
  skip(reason);
}

// Neither the order file nor the orchestration file is a card (content-files.ts).
const readJson = (dir: 'cards' | 'scenarios') => contentJson(content, dir);

interface RawScenario {
  id: string;
  title: string;
  level: string;
  points: { habit: string }[];
  topics?: string[];
  sample?: { answers: { label: string; kind: string }[]; smaller: { answers: { label: string; kind: string }[] } };
}

const cardsOf = (s: RawScenario) => [...new Set([...s.points.map((p) => p.habit), ...(s.topics ?? [])])];

interface RawCard {
  id: string;
  kind: 'habit' | 'topic';
  name: string;
  sample_only?: boolean;
  criteria?: { statement: string }[];
  what_it_is?: string;
}

/** The bundled cards, read from cards/ beside the app. */
export const bundledCards = () => readJson('cards') as RawCard[];

/**
 * The bundled scenarios, read from scenarios/ beside the app, and the reviewed scenario "Give me a scenario"
 * opens for a new learner at the guided level, if one is offered: a guided seed that names no sample-only card.
 * Null when none is, and then the door writes a scenario.
 */
export function scenarios() {
  const all = readJson('scenarios') as RawScenario[];
  const sample = all.find((s) => s.sample);
  if (!sample) throw new Error('no scenario carries a sample');
  const sampleOnly = new Set(bundledCards().filter((c) => c.sample_only === true).map((c) => c.id));
  const offered = all.filter((s) => s.level === 'guided' && !s.sample && !cardsOf(s).some((id) => sampleOnly.has(id)));
  // The door opens the first unfinished guided seed; there is at most one today.
  if (offered.length > 1) throw new Error(`expected at most one guided seed, found ${offered.map((s) => s.id).join(', ')}`);
  const held = new Set(cardsOf(sample));
  const seed = offered[0] ?? null;
  return {
    sample,
    seed,
    sampleOnly,
    /** The seed's cards that are not held from the start (the sample's are), so must be fetched when it opens. */
    seedFetched: seed ? cardsOf(seed).filter((id) => !held.has(id)) : [],
  };
}

/**
 * The cards a written scenario's plan names, read from the situation prompt the app sent: each habit is a line
 * "- {name}: {the statement of the criterion it practices}" and each topic "Topic: {name}" then "What it is: …".
 * Two cards may share a name, so a card is matched by its name with the start of one of its own statements (a
 * habit) or of what it is (a topic). Ids of every bundled card the prompt names that way.
 */
export function planCardsIn(prompt: string): string[] {
  const start = (text: string) => text.slice(0, 24);
  return bundledCards()
    .filter((c) =>
      c.kind === 'habit'
        ? (c.criteria ?? []).some((k) => prompt.includes(`\n- ${c.name}: ${start(k.statement)}`))
        : prompt.includes(`Topic: ${c.name}\nWhat it is: ${start(c.what_it_is ?? '')}`),
    )
    .map((c) => c.id);
}

// A card chunk is a module whose default export is one card: it opens with the card's id, then its kind.
const CARD_CHUNK = /^\s*var\s+[\w$]+\s*=\s*\{\s*"?id"?\s*:\s*([`"'])([^`"']+)\1\s*,\s*"?kind"?\s*:\s*([`"'])(habit|topic)\3/;

/**
 * Every card chunk the build emitted, by card id, found by reading dist/: each .js asset other than the entry
 * chunk that is one card's body. Throws unless there is exactly one chunk per card under cards/, so a build
 * that put the bodies back into the entry chunk cannot pass by finding nothing.
 */
export function cardChunks(): Map<string, { file: string; text: string }> {
  const html = readFileSync(join(dist, 'index.html'), 'utf8');
  const entry = html.match(/<script[^>]*type="module"[^>]*src="\/?([^"]+\.js)"/)?.[1];
  if (!entry) throw new Error('dist/index.html names no module script');
  const chunks = new Map<string, { file: string; text: string }>();
  for (const name of readdirSync(join(dist, 'assets'))) {
    const file = `assets/${name}`;
    if (!name.endsWith('.js') || file === entry) continue;
    const text = readFileSync(join(dist, file), 'utf8');
    const m = text.match(CARD_CHUNK);
    if (!m) continue;
    if (chunks.has(m[2])) throw new Error(`two chunks hold card ${m[2]}`);
    chunks.set(m[2], { file: `/${file}`, text });
  }
  const cards = (readJson('cards') as { id: string }[]).map((c) => c.id).sort();
  if (JSON.stringify([...chunks.keys()].sort()) !== JSON.stringify(cards)) {
    throw new Error(`expected one chunk per card (${cards.join(', ')}); found chunks for ${[...chunks.keys()].sort().join(', ') || 'none'}`);
  }
  return chunks;
}

/** What the page did on the network, for the test to assert on. */
export interface Net {
  /** Requests to any host other than the app's own and Ollama's, and Ollama requests the fake does not answer. */
  unexpected: string[];
  /** Card chunk paths the page asked for, in order, whether or not they were answered. */
  chunkRequests: string[];
  /** The bodies of chat requests sent to the fake Ollama. */
  chats: { model: string; format?: unknown; stream?: boolean }[];
  /**
   * The prompts of the calls that write a written scenario's situation, in order. The fake holds each one and
   * never answers it, so a waiting screen stays on its first line.
   */
  writes: string[];
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

type JsonSchema = { properties?: Record<string, { enum?: unknown[]; minItems?: number }> };

/** A structured reply that fits the schema the app asked for, or null for one this fake does not know. */
function structuredReply(format: JsonSchema | undefined): unknown {
  const props = format?.properties ?? {};
  if ('ready' in props) return { ready: true };
  if ('fact' in props) return { fact: null };
  if ('specifics' in props) {
    const n = props.specifics.minItems ?? 0;
    return {
      specifics: Array.from({ length: n }, () => ({ shown: false, quote: '' })),
      gap: 'incomplete',
      touched: [],
      placement: props.placement?.enum?.[0] ?? 'novice',
    };
  }
  return null;
}

async function answerOllama(route: Route, net: Net) {
  const req = route.request();
  const path = new URL(req.url()).pathname;
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  if (req.method() === 'GET' && path === '/api/tags') {
    return route.fulfill({
      status: 200,
      headers: CORS,
      contentType: 'application/json',
      body: JSON.stringify({ models: [{ name: FAKE_MODEL, size: 1_300_000_000, details: { family: 'llama', parameter_size: '1B', quantization_level: 'Q4_K_M' } }] }),
    });
  }
  if (req.method() === 'POST' && path === '/api/chat') {
    const body = JSON.parse(req.postData() ?? '{}') as { model: string; format?: JsonSchema; stream?: boolean; messages?: { content: string }[] };
    net.chats.push({ model: body.model, format: body.format, stream: body.stream });
    const props = body.format?.properties ?? {};
    // A written scenario's situation: recorded and held, never answered (the test ends with the request open).
    if ('brief' in props && 'variant' in props) {
      net.writes.push((body.messages ?? []).map((m) => m.content).join('\n'));
      return;
    }
    if (body.stream) {
      // A streamed text reply: NDJSON, one line per piece, then the closing line.
      const lines = [{ message: { role: 'assistant', content: 'Noted.' }, done: false }, { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' }];
      return route.fulfill({ status: 200, headers: CORS, contentType: 'application/x-ndjson', body: lines.map((l) => JSON.stringify({ model: body.model, ...l })).join('\n') + '\n' });
    }
    const value = structuredReply(body.format);
    if (value !== null) {
      return route.fulfill({
        status: 200,
        headers: CORS,
        contentType: 'application/json',
        body: JSON.stringify({ model: body.model, message: { role: 'assistant', content: JSON.stringify(value) }, done: true, done_reason: 'stop' }),
      });
    }
  }
  net.unexpected.push(`unanswered Ollama request ${req.method()} ${req.url()}`);
  return route.fulfill({ status: 500, headers: CORS, contentType: 'application/json', body: '{"error":"not faked"}' });
}

/**
 * Fakes the network for this page's context: the app's own origin goes through (card chunks counted), Ollama
 * is answered here, and anything else is aborted and recorded. Call before the first navigation.
 */
export async function fakeNetwork(page: Page, baseURL: string, chunks: Map<string, { file: string }>): Promise<Net> {
  const net: Net = { unexpected: [], chunkRequests: [], chats: [], writes: [] };
  const own = new URL(baseURL).origin;
  const chunkFiles = new Set([...chunks.values()].map((c) => c.file));
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.origin === own && chunkFiles.has(u.pathname)) net.chunkRequests.push(u.pathname);
  });
  await page.context().route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === own) return route.continue();
    if (u.origin === OLLAMA_ORIGIN) return answerOllama(route, net);
    net.unexpected.push(`${route.request().method()} ${route.request().url()}`);
    return route.abort('blockedbyclient');
  });
  return net;
}

/** The chunk paths of these card ids. */
export const chunkPaths = (chunks: Map<string, { file: string }>, ids: string[]) =>
  ids.map((id) => {
    const c = chunks.get(id);
    if (!c) throw new Error(`no chunk for card ${id}`);
    return c.file;
  });

/** "I agree" on the agreement before first use (M4 Task 7), and the agreement gone. */
export async function agree(page: Page) {
  const dialog = page.getByRole('dialog', { name: 'Before you begin' });
  await dialog.getByRole('button', { name: 'I agree' }).click();
  await expect(dialog).toHaveCount(0);
}

/** The agreement, then Welcome to the end of the scripted sample (no provider), as a new lawyer: guided level. */
export async function completeSample(page: Page) {
  const { sample } = scenarios();
  const unsure = sample.sample!.answers.find((a) => a.kind === 'unsure')!.label;
  const hit = sample.sample!.smaller.answers.find((a) => a.kind === 'hit')!.label;
  await page.goto('/');
  await agree(page);
  await expect(page.getByRole('heading', { name: 'Practice thinking through a deal, with a mentor beside you.' })).toBeVisible();
  await page.getByRole('button', { name: 'Start' }).click();
  await page.getByRole('button', { name: /New lawyer/ }).click();
  await expect(page.getByRole('log', { name: 'Sample session' })).toBeVisible();
  await page.getByRole('button', { name: unsure, exact: true }).click();
  await page.getByRole('button', { name: hit, exact: true }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
}

/** Provider setup with the real Ollama code against the fake: the one listed model, then the real model check. */
export async function setUpOllama(page: Page) {
  await expect(page.getByRole('heading', { name: 'Choose what powers the mentor' })).toBeVisible();
  await page.getByText('Local or Ollama cloud models').click();
  await page.locator('label', { hasText: FAKE_MODEL }).click();
  await expect(page.getByRole('radio', { name: FAKE_MODEL })).toBeChecked();
  await page.getByRole('button', { name: 'Test and save' }).click();
  await expect(page.getByRole('heading', { name: 'What would you like to work on?' })).toBeVisible();
}

export async function firstRunToHome(page: Page) {
  await completeSample(page);
  await setUpOllama(page);
}
