// How the mentor was built (M3 Task 10, PRD §6.8): four pieces on one page, reached from Welcome and Home (Settings in Task 11).
// The frozen test content only (the map's layout is the build's `virtual:ttt-map` on it): no real card id is named.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import type { MapLayout } from '@/content/map-layout';
import type { HabitRecord } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import type { Store } from '@/store/db';
import { rawTestContent, testContent } from '@/test-content';
import { AI_READING_LINE, MAP_HINT, NOT_MET_YET, REPLAY_BEFORE_ANY, REPLAY_LEAD } from '@/ui/copy-batch-5';
import {
  ABOUT_BULLET_1,
  ABOUT_BULLET_2,
  ABOUT_BULLET_3,
  ABOUT_HEADING,
  ABOUT_TEACHES,
  ABOUT_WHAT,
  ABOUT_WHO,
  ABOUT_WHY,
  EXPLAINER_HEADING,
  EXPLAINER_MAP_NO_EVIDENCE,
  EXPLAINER_SECTION_1,
  EXPLAINER_SECTION_2,
  EXPLAINER_SECTION_3,
  EXPLAINER_SECTION_4,
  MAPPER_LINK_TEXT,
} from '@/ui/copy-batch-6';
import { MAP_FAILED } from '@/ui/copy-batch-7';
import { finishedOn, written } from '@/ui/finished/finished-test-kit';
import { STATE_NAME } from '@/ui/state-names';
import { HowBuilt, type ExplainFrom } from './HowBuilt';
import { loadLayout } from './map/load-layout';

const LOAD = { timeout: 5000 };
// Each test waits up to LOAD for the map to be drawn, and some for the replay too.
vi.setConfig({ testTimeout: 20_000 });
const REDUCE = '(prefers-reduced-motion: reduce)';
function media({ reduce = false } = {}) {
  window.matchMedia = ((q: string) => ({
    matches: q === '(min-width: 48rem)' ? true : q === REDUCE ? reduce : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
const realMatchMedia = window.matchMedia;
beforeEach(() => media());
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
});

/** Focus an element as a test step, through an async act (as HabitMap.test.tsx does: React's pending work is drained). */
const focusOn = (el: Element) =>
  act(async () => {
    (el as HTMLElement).focus();
  });

const T = Date.UTC(2026, 9, 1, 12);
let layout: MapLayout;
beforeAll(async () => {
  layout = await loadLayout();
});

/** A learner with one finished session on a written scenario and the records it left: what Home or Settings would open over. */
function learner() {
  const scenario = written();
  const f = finishedOn(scenario, 'done-x', T);
  const store = {
    finishedSessions: async () => [f.session],
    getHabits: async () => f.records,
  } as unknown as Store;
  return { scenario, session: f.session as SessionState, records: f.records as HabitRecord[], store };
}

function draw(from: ExplainFrom, opts: { store?: Store | null; session?: { scenario: ReturnType<typeof written>; state: SessionState }; load?: () => Promise<MapLayout> } = {}) {
  const onBack = vi.fn();
  const onOpenHabit = vi.fn();
  const view = render(
    <HowBuilt
      store={opts.store === undefined ? learner().store : opts.store}
      catalog={catalogOf(testContent())}
      from={from}
      session={opts.session}
      onBack={onBack}
      onOpenHabit={onOpenHabit}
      load={opts.load}
    />,
  );
  return { onBack, onOpenHabit, user: userEvent.setup({ delay: null }), ...view };
}
const region = (name: string) => screen.getByRole('region', { name });
const mapRegion = () => region(EXPLAINER_SECTION_2);
/** Once the map section has drawn its map. */
const mapDrawn = () => waitFor(() => expect(within(mapRegion()).getByRole('group', { name: /^Habit map:/ })).toBeInTheDocument(), LOAD);
const habitNodes = (root: HTMLElement) => [...root.querySelectorAll<SVGGElement>('[data-node]')].filter((n) => layout.nodes.find((x) => x.id === n.getAttribute('data-node'))?.kind === 'habit');
const stateWords = [NOT_MET_YET, ...Object.values(STATE_NAME)];

test('focus starts on the heading', async () => {
  draw('welcome');
  expect(screen.getByRole('heading', { name: EXPLAINER_HEADING })).toHaveFocus();
  await mapDrawn();
  // Nothing that arrives later takes focus from it: not the map, not the replay.
  expect(screen.getByRole('heading', { name: EXPLAINER_HEADING })).toHaveFocus();
});

test('its four sections and the about section are reachable from the list at its top, each named by its heading', async () => {
  const { user } = draw('welcome');
  await mapDrawn();
  const nav = screen.getByRole('navigation');
  const links = within(nav).getAllByRole('link');
  // Opened from anywhere but the about page, the about section is last (Task 11).
  expect(links.map((l) => l.textContent)).toEqual([EXPLAINER_SECTION_1, EXPLAINER_SECTION_2, EXPLAINER_SECTION_3, EXPLAINER_SECTION_4, ABOUT_HEADING]);
  // The list stands at the top: before every section.
  for (const name of [EXPLAINER_SECTION_1, EXPLAINER_SECTION_2, EXPLAINER_SECTION_3, EXPLAINER_SECTION_4, ABOUT_HEADING]) {
    expect(nav.compareDocumentPosition(region(name)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }
  const before = window.location.hash;
  for (const link of links) {
    const name = link.textContent!;
    const target = region(name);
    // Each link points at its section, and its section is named by its heading.
    expect(link.getAttribute('href')).toBe(`#${target.id}`);
    const heading = within(target).getAllByRole('heading')[0];
    expect(heading.textContent).toBe(name);
    await focusOn(link);
    await user.keyboard('{Enter}');
    expect(heading).toHaveFocus();
  }
  // The page's address is left alone: the app's own routes are not touched by an in-page link.
  expect(window.location.hash).toBe(before);
});

test('the about section holds the lead\'s lines in order', async () => {
  const sectionNames = [EXPLAINER_SECTION_1, EXPLAINER_SECTION_2, EXPLAINER_SECTION_3, EXPLAINER_SECTION_4];
  /** The page's sections, by their names, in the order they stand on the page. */
  const pageOrder = () =>
    [...document.querySelectorAll('section[aria-labelledby]')]
      .map((s) => document.getElementById(s.getAttribute('aria-labelledby')!)?.textContent)
      .filter((n) => n === ABOUT_HEADING || sectionNames.includes(n!));
  for (const from of ['about', 'welcome', 'home', 'settings'] as const) {
    draw(from);
    await mapDrawn();
    const about = region(ABOUT_HEADING);
    const nav = screen.getByRole('navigation');
    const links = within(nav).getAllByRole('link').map((l) => l.textContent);
    // First on the about page, in the list and on the page; last from anywhere else.
    const order = from === 'about' ? [ABOUT_HEADING, ...sectionNames] : [...sectionNames, ABOUT_HEADING];
    expect(links, from).toEqual(order);
    expect(pageOrder(), from).toEqual(order);
    expect(within(nav).getByRole('link', { name: ABOUT_HEADING }).getAttribute('href')).toBe(`#${about.id}`);
    // Named by X23 (its heading); then X24, X25 with its three bullets as a list, X29 and X30, each whole and in this order.
    const [heading, ...rest] = [...about.children];
    expect(heading.tagName).toBe('H3');
    expect(heading.textContent).toBe(ABOUT_HEADING);
    expect(rest.map((e) => e.tagName)).toEqual(['P', 'P', 'UL', 'P', 'P']);
    expect(rest.map((e) => e.textContent)).toEqual([ABOUT_WHY, ABOUT_TEACHES, ABOUT_BULLET_1 + ABOUT_BULLET_2 + ABOUT_BULLET_3, ABOUT_WHAT, ABOUT_WHO]);
    expect([...rest[2].children].map((li) => [li.tagName, li.textContent])).toEqual([
      ['LI', ABOUT_BULLET_1],
      ['LI', ABOUT_BULLET_2],
      ['LI', ABOUT_BULLET_3],
    ]);
    cleanup();
  }
});

test('the only link to another host is the Mapper\'s, and it makes no request until pressed', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open');
  const l = learner();
  draw('home', { store: l.store, session: { scenario: l.scenario, state: l.session } });
  await mapDrawn();
  await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD);
  const here = window.location.origin;
  const away = [...document.querySelectorAll<HTMLAnchorElement>('a[href]')].filter((a) => new URL(a.getAttribute('href')!, here).origin !== here);
  expect(away).toHaveLength(1);
  const [mapper] = away;
  expect(mapper.textContent).toBe(MAPPER_LINK_TEXT);
  expect(new URL(mapper.href).host).toBe('github.com');
  expect(mapper).toHaveAttribute('target', '_blank');
  const rel = (mapper.getAttribute('rel') ?? '').split(/\s+/);
  expect(rel).toContain('noopener');
  expect(rel).toContain('noreferrer');
  // Nothing on the page reaches its host before it is pressed: no fetch, no request, no element that loads from it.
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(xhr).not.toHaveBeenCalled();
  const loaders = [...document.querySelectorAll('[src], link[href], [srcset], [data], [poster]')];
  expect(loaders.filter((el) => /github\.com/.test(el.outerHTML))).toEqual([]);
  // In the source: the explainer's modules name one absolute address, the Mapper's.
  const dir = import.meta.dirname;
  const sources = ['HowBuilt.tsx', 'explain/Story.tsx', 'explain/SixQuestions.tsx'].map((f) => readFileSync(join(dir, f), 'utf8'));
  const urls = sources.flatMap((s) => [...s.matchAll(/[a-z][a-z0-9+.-]*:\/\/[^\s'"`)]+/gi)].map((m) => m[0]));
  expect(urls).toEqual([mapper.getAttribute('href')]);
});

test('from Welcome the map shows no evidence and says why', async () => {
  // A learner whose records exist: from Welcome (and the about page) they are still not shown.
  // Even handed a session (the app reads none from there): the gate is `from`.
  for (const from of ['welcome', 'about'] as const) {
    const l = learner();
    draw(from, { store: l.store, session: { scenario: l.scenario, state: l.session } });
    await mapDrawn();
    const map = mapRegion();
    expect(within(map).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument();
    // No state on any habit, and no M5: the map is not a reading of anyone's answers here.
    expect(within(map).queryByText(AI_READING_LINE)).toBeNull();
    const habits = habitNodes(map);
    expect(habits.length).toBeGreaterThan(0);
    for (const h of habits) for (const w of stateWords) expect(h.getAttribute('aria-label') ?? '').not.toContain(w);
    expect(map.querySelector('[data-state-text]')).toBeNull();
    cleanup();
  }
  // From Home, once a session exists, the learner's own records are shown, with M5 and M29, and X32 is not.
  const l = learner();
  draw('home', { store: l.store, session: { scenario: l.scenario, state: l.session } });
  await mapDrawn();
  expect(within(mapRegion()).getByText(AI_READING_LINE)).toBeInTheDocument();
  expect(within(mapRegion()).getByText(MAP_HINT)).toBeInTheDocument();
  expect(within(mapRegion()).queryByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeNull();
  expect(mapRegion().querySelector('[data-state-text]')).not.toBeNull();
});

test('from Welcome the replay shows M58 alone, with no map of its own', async () => {
  draw('welcome');
  await mapDrawn();
  const replay = region(EXPLAINER_SECTION_3);
  expect(within(replay).getByText(REPLAY_BEFORE_ANY)).toBeInTheDocument();
  expect(within(replay).queryByRole('group', { name: /^Habit map:/ })).toBeNull();
  expect(replay.querySelector('[data-map-section], svg, canvas, [data-node]')).toBeNull();
  // One map on the page: the map section's.
  expect(screen.getAllByRole('group', { name: /^Habit map:/ })).toHaveLength(1);
});

test('from Home with no finished session the map shows no evidence either, and the replay says what it will show', async () => {
  // Records stored but no session read with its scenario (none finished, or its scenario unreadable): the map and the replay agree.
  const l = learner();
  draw('home', { store: l.store });
  await mapDrawn();
  expect(within(mapRegion()).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument();
  expect(within(mapRegion()).queryByText(AI_READING_LINE)).toBeNull();
  expect(within(mapRegion()).queryByText(MAP_HINT)).toBeNull();
  expect(mapRegion().querySelector('[data-state-text]')).toBeNull();
  const replay = region(EXPLAINER_SECTION_3);
  expect(within(replay).getByText(REPLAY_BEFORE_ANY)).toBeInTheDocument();
  expect(replay.querySelector('[data-order-badge]')).toBeNull();
  expect(within(replay).queryByRole('alert')).toBeNull();
  // Without a store at all (the about page before first run), the same.
  cleanup();
  draw('settings', { store: null });
  await mapDrawn();
  expect(within(mapRegion()).getByText(EXPLAINER_MAP_NO_EVIDENCE)).toBeInTheDocument();
});

test('the replay shows the newest finished session\'s chain, and a habit chosen there or on the map opens the map at it', async () => {
  const l = learner();
  const { user, onOpenHabit } = draw('home', { store: l.store, session: { scenario: l.scenario, state: l.session } });
  const steps = await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD);
  const habit = l.scenario.points[0].habit;
  await user.click(within(steps).getByRole('button', { name: testContent().habit(habit).name }));
  expect(onOpenHabit).toHaveBeenLastCalledWith(habit, 'replay', 'list');
  await mapDrawn();
  const node = mapRegion().querySelector<SVGGElement>(`[data-node="${habit}"]`)!;
  await focusOn(node);
  await user.keyboard('{Enter}');
  expect(onOpenHabit).toHaveBeenLastCalledWith(habit, 'map', 'map');
});

test('shown again on Back from the map, focus returns to the section and place left, and the story does not arrive again', async () => {
  const l = learner();
  const habit = l.scenario.points[1].habit;
  const cases = [
    { section: 'replay', via: 'map' },
    { section: 'replay', via: 'list' },
    { section: 'map', via: 'map' },
  ] as const;
  for (const { section, via } of cases) {
    render(
      <HowBuilt
        store={l.store}
        catalog={catalogOf(testContent())}
        from="home"
        session={{ scenario: l.scenario, state: l.session }}
        returnTo={{ section, id: habit, via }}
        onBack={() => {}}
      />,
    );
    const name = section === 'map' ? EXPLAINER_SECTION_2 : EXPLAINER_SECTION_3;
    // As it is shown, before the map is read: the section's heading, never X1 and never nothing.
    expect(within(region(name)).getByRole('heading', { name })).toHaveFocus();
    // Once drawn, the control it was chosen with, in that section: the replay's step button, or the place on the map.
    const attr = via === 'list' ? 'data-step-habit' : 'data-node';
    await waitFor(() => expect(document.activeElement?.getAttribute(attr)).toBe(habit), LOAD);
    expect(region(name).contains(document.activeElement)).toBe(true);
    // The story is there at once: no step arrives.
    const steps = [...document.querySelectorAll('[data-story-step]')];
    expect(steps).toHaveLength(3);
    for (const s of steps) expect(s).not.toHaveAttribute('data-arrive');
    cleanup();
  }
});

test('a layout that cannot be read shows M84 with Try again in the map\'s place, and Try again reads it again', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let fail = true;
  const load = vi.fn(() => (fail ? Promise.reject(new Error('offline')) : loadLayout()));
  const { user } = draw('welcome', { load });
  const alert = await within(mapRegion()).findByRole('alert', {}, LOAD);
  expect(alert).toHaveTextContent(MAP_FAILED);
  // The rest of the page is there: the story and the six questions do not need the map.
  expect(region(EXPLAINER_SECTION_1)).toBeInTheDocument();
  expect(region(EXPLAINER_SECTION_4)).toBeInTheDocument();
  // No error stands in the replay's place: with no session it says what it will show.
  expect(within(region(EXPLAINER_SECTION_3)).getByText(REPLAY_BEFORE_ANY)).toBeInTheDocument();
  fail = false;
  await user.click(within(mapRegion()).getByRole('button', { name: 'Try again' }));
  await mapDrawn();
  expect(load).toHaveBeenCalledTimes(2);
  // The button that had focus is gone: the map section's heading has it, never the page.
  expect(within(mapRegion()).getByRole('heading', { name: EXPLAINER_SECTION_2 })).toHaveFocus();
});

test('the explainer\'s text holds no card id, "source_skill", "email" or "corpus"', async () => {
  const l = learner();
  draw('home', { store: l.store, session: { scenario: l.scenario, state: l.session } });
  await mapDrawn();
  await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD);
  // What is read and what is heard: the text, and every accessible name and label.
  const heard = [...document.body.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label')).join('\n');
  const text = `${document.body.textContent}\n${heard}`;
  const ids = (rawTestContent().cards as { id: string }[]).map((c) => c.id);
  const cardIds = [...new Set([...layout.nodes.map((n) => n.id), ...ids])];
  expect(cardIds.length).toBeGreaterThan(0);
  for (const id of cardIds) expect(text).not.toMatch(new RegExp(`(?<![A-Za-z0-9_-])${id}(?![A-Za-z0-9_-])`));
  expect(text).not.toMatch(/source_skill|provenance/i);
  expect(text).not.toMatch(/e-?mail/i);
  expect(text).not.toMatch(/corpus/i);
  // And in the source: the explainer's modules and its copy name none of them, in a string or anywhere else.
  const dir = import.meta.dirname;
  for (const f of ['HowBuilt.tsx', 'explain/Story.tsx', 'explain/SixQuestions.tsx', 'copy-batch-6.ts']) {
    const src = readFileSync(join(dir, f), 'utf8');
    expect(src, f).not.toMatch(/source_skill|provenance/i);
    expect(src, f).not.toMatch(/e-?mail/i);
    expect(src, f).not.toMatch(/corpus/i);
  }
});

test('Back calls onBack', async () => {
  const { user, onBack } = draw('welcome');
  await mapDrawn();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(onBack).toHaveBeenCalledTimes(1);
});
