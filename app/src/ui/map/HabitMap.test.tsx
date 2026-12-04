// The habit map screen: the drawing and the list, the filter by origin, roving focus by nextFocus, and the lantern rule.
// Every card here is a stub made in the test (or the frozen test content, through the build's own `virtual:ttt-map`): no
// real card id is named.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { layoutMap, type MapLayout, type MapNode, type Row } from '@/content/map-layout';
import type { HabitRecord, HabitState } from '@/engine/progress';
import { rawTestContent } from '@/test-content';
import {
  AI_READING_LINE,
  FILTER_AI,
  FILTER_ALL,
  FILTER_EXPERT,
  FILTER_GROUP,
  FILTER_RESEARCH,
  LAYER_EXPERT,
  LAYER_GENERAL,
  MAP_HEADING,
  MAP_HINT,
  NOT_MET_YET,
  STATE_LABEL,
  TIER_1,
  TIER_3,
  TOPIC_BAND,
  TOPIC_NODE_LABEL,
  VIEW_LIST,
  VIEW_MAP,
} from '@/ui/copy-batch-5';
import { MAP_FILTER_EMPTY } from '@/ui/copy-batch-7';
import { STATE_NAME } from '@/ui/state-names';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { contrast, mix } from './graph-colours';
import { FULL_NAME } from '@/ui/copy-batch-11';
import { drawnLines, HabitMap, isShortened, MAP_DRAWN, MAP_TEXT_PAIRS, nextFocus } from './HabitMap';
import { isCardFile } from '@/content/compact';
import { cssOf, type Bg } from './map-look';
import { loadLayout } from './load-layout';

// ---- Stub cards, laid out by the build's own function --------------------------------------------------------------------
type Origin = 'expert_work' | 'research' | 'model_drafted';
const habit = (id: string, name: string, layer: 'expert' | 'universal', tier: 1 | 2 | 3, origin: Origin, moves: string[] = []) => ({
  id, kind: 'habit', name, layer, tier, depth: 'teaching',
  links: { comes_after: [], works_with: [], general_moves: moves.map((card) => ({ card, adds: `What ${id} adds`, reviewed: true })) },
  provenance: { origin, reviewed: true },
});
const topic = (id: string, name: string, names: string[], origin: Origin) => ({
  id, kind: 'topic', name, links: { works_with: names }, provenance: { origin, reviewed: true },
});
// Names sort differently from the layout's order, so "ordered by name" is seen.
const STUBS = [
  habit('stub-e3-a', 'Zeta move', 'expert', 3, 'expert_work'),
  habit('stub-e3-b', 'Alpha move', 'expert', 3, 'research'),
  habit('stub-e1-c', 'Middle move', 'expert', 1, 'model_drafted', ['stub-u1-d']),
  habit('stub-u1-d', 'Yankee step', 'universal', 1, 'expert_work'),
  habit('stub-u1-e', 'Echo step', 'universal', 1, 'research'),
  topic('stub-t-1', 'Zulu terms', ['stub-e1-c', 'stub-u1-d'], 'expert_work'),
  topic('stub-t-2', 'Bravo terms', ['stub-e3-a'], 'research'),
];
const layout = (): MapLayout => layoutMap(STUBS);
const rec = (habit: string, state: HabitState): HabitRecord => ({ habit, state, evidence: [] });

const WIDE = '(min-width: 48rem)';
function mediaWide(wide: boolean) {
  window.matchMedia = ((q: string) => ({
    matches: q === WIDE ? wide : false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
const realMatchMedia = window.matchMedia;
beforeEach(() => mediaWide(true));
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function draw(props: Partial<Parameters<typeof HabitMap>[0]> = {}) {
  const onOpen = vi.fn();
  const l = props.layout ?? layout();
  const view = render(<HabitMap layout={l} records={props.records ?? []} onOpen={onOpen} {...props} />);
  return { onOpen, layout: l, user: userEvent.setup(), ...view };
}
const group = () => screen.getByRole('group', { name: /^Habit map:/ });
const nodes = () => within(group()).getAllByRole('button');
const nodeEl = (id: string) => group().querySelector<SVGGElement>(`[data-node="${id}"]`);
const tabStops = () => [...group().querySelectorAll<SVGGElement>('[data-node][tabindex="0"]')];
const name = (el: Element | null) => el?.getAttribute('aria-label') ?? '';
/**
 * Focus an element as a test step, through an async act: React's own pending work, including a root schedule the Scheduler
 * moved to a macrotask, is drained before the step returns. A sync act(() => el.focus()) read straight after can find that
 * work not yet run when the suite is loaded (the caption test failed so, 1 run in 13 of the full suite, never alone).
 */
const focusOn = (el: Element) =>
  act(async () => {
    (el as HTMLElement).focus();
  });
const listButtons = () => within(screen.getByTestId('map-list')).getAllByRole('button');
const lanternUsers = (root: Element) =>
  [root, ...root.querySelectorAll('*')].filter((el) =>
    ['fill', 'stroke', 'style', 'class'].some((a) => (el.getAttribute(a) ?? '').includes('--lantern')),
  );

// ---- The tests -----------------------------------------------------------------------------------------------------------

// The production build's chunks (only the map's is fetched) are e2e-prod/map.spec.ts's guard; this one checks what jsdom can see.
test('with no records every habit node is not met, and loading and drawing the map calls neither fetch nor XMLHttpRequest', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  const xhr = vi.spyOn(XMLHttpRequest.prototype, 'open');
  // The build's own layout, through the one dynamic import (the frozen test content under Vitest), loaded once per page.
  const first = loadLayout();
  expect(loadLayout()).toBe(first);
  const built = await first;
  const frozen = (rawTestContent().cards as { id: string }[]).map((c) => c.id).sort();
  expect(built.nodes.map((n) => n.id).sort()).toEqual(frozen);
  draw({ layout: built, records: [] });
  const habits = built.nodes.filter((n) => n.kind === 'habit');
  expect(habits.length).toBeGreaterThan(0);
  for (const h of habits) {
    expect(name(nodeEl(h.id))).toBe(`${h.name}, ${NOT_MET_YET}`);
    expect(nodeEl(h.id)!.querySelector('[data-state-text]')?.textContent).toBe(NOT_MET_YET);
  }
  for (const t of built.nodes.filter((n) => n.kind === 'topic')) expect(name(nodeEl(t.id))).toBe(TOPIC_NODE_LABEL(t.name));
  // Nothing in the lantern colour: nothing is met.
  expect(lanternUsers(document.body)).toEqual([]);
  expect(fetchSpy).not.toHaveBeenCalled();
  expect(xhr).not.toHaveBeenCalled();
});

test('with records null (no-evidence mode) no habit shows a state, in the map or the list, and each is named by its name only', async () => {
  const l = layout();
  const { user } = draw({ layout: l, records: null });
  for (const n of l.nodes) {
    const el = nodeEl(n.id)!;
    expect(name(el)).toBe(n.kind === 'habit' ? n.name : TOPIC_NODE_LABEL(n.name));
    expect(el.getAttribute('data-state')).toBeNull();
    expect(el.querySelector('[data-state-text]')).toBeNull();
    expect([...el.classList].some((c) => c.startsWith('outline-'))).toBe(false);
    for (const label of Object.values(STATE_LABEL)) expect(el.textContent).not.toContain(label);
  }
  expect(lanternUsers(document.body)).toEqual([]);
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  for (const b of listButtons()) {
    expect(b.getAttribute('aria-label')).toBeNull();
    for (const label of Object.values(STATE_LABEL)) expect(b.textContent).not.toContain(label);
  }
  expect(listButtons().map((b) => b.textContent).sort()).toEqual(l.nodes.map((n) => n.name).sort());
});

test("each habit node's name says its habit and state, and state is never shown by colour alone", () => {
  const states: [string, HabitState | 'none'][] = [
    ['stub-e3-a', 'practised'],
    ['stub-e3-b', 'repeated'],
    ['stub-e1-c', 'taught_back'],
    ['stub-u1-d', 'met'],
    ['stub-u1-e', 'none'],
  ];
  const l = layout();
  draw({ layout: l, records: states.filter(([, s]) => s !== 'none').map(([id, s]) => rec(id, s as HabitState)) });
  const outlines = new Set<string>();
  const shapes = new Set<string>();
  for (const [id, s] of states) {
    const n = l.nodes.find((x) => x.id === id)!;
    const label = s === 'none' ? NOT_MET_YET : STATE_NAME[s];
    const el = nodeEl(id)!;
    expect(name(el)).toBe(`${n.name}, ${label}`);
    // The state is written on the node, in its own visible text (not the hover <title>), not only coloured.
    expect(el.querySelector('[data-state-text]')?.textContent).toBe(label);
    expect(el.getAttribute('data-state')).toBe(s);
    const outline = [...el.classList].find((c) => c.startsWith('outline-'));
    expect(outline).toBe(`outline-${s}`);
    outlines.add(outline!);
    const rects = [...el.querySelectorAll('rect[data-outline]')];
    shapes.add(rects.map((r) => `${r.getAttribute('stroke-width')}|${r.getAttribute('stroke-dasharray') ?? ''}`).join('+'));
  }
  // Five states, five outlines that differ in their drawing, not only their colour.
  expect(outlines.size).toBe(5);
  expect(shapes.size).toBe(5);
});

test("a topic node is named as deal knowledge, carries no state and is never in the lantern colour", async () => {
  // A stray record on a topic's id (a defect elsewhere) gives it no state all the same.
  const { user } = draw({ records: [rec('stub-t-1', 'repeated'), rec('stub-e3-a', 'met')] });
  for (const [id, n] of [['stub-t-1', 'Zulu terms'], ['stub-t-2', 'Bravo terms']] as const) {
    const el = nodeEl(id)!;
    expect(name(el)).toBe(TOPIC_NODE_LABEL(n));
    expect(el.getAttribute('data-state')).toBeNull();
    expect([...el.classList].some((c) => c.startsWith('outline-'))).toBe(false);
    for (const label of Object.values(STATE_LABEL)) expect(el.textContent).not.toContain(label);
    expect(lanternUsers(el)).toEqual([]);
  }
  // The topic band is labelled M59.
  expect(group().querySelector('[data-band="t"]')?.textContent).toBe(TOPIC_BAND);
  // In the list too: a topic's button carries no state.
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  const zulu = within(screen.getByTestId('map-list')).getByRole('button', { name: 'Zulu terms' });
  for (const label of Object.values(STATE_LABEL)) expect(zulu.textContent).not.toContain(label);
  expect(lanternUsers(zulu)).toEqual([]);
});

test('the filter shows only the chosen origin, habits and topics alike, in the map and in the list', async () => {
  const { user } = draw();
  const filter = screen.getByRole('group', { name: FILTER_GROUP });
  expect(within(filter).getByRole('radio', { name: FILTER_ALL })).toBeChecked();
  expect(nodes()).toHaveLength(7);
  await user.click(within(filter).getByRole('radio', { name: FILTER_RESEARCH }));
  expect(nodes().map(name).sort()).toEqual(['Alpha move, Not met yet', 'Echo step, Not met yet', TOPIC_NODE_LABEL('Bravo terms')].sort());
  // The group's name counts what is shown.
  expect(group().getAttribute('aria-label')).toMatch(/2 habits.*1 deal knowledge/);
  // Links are drawn only between shown nodes.
  for (const line of group().querySelectorAll('[data-link]')) {
    expect(nodeEl(line.getAttribute('data-from')!)).not.toBeNull();
    expect(nodeEl(line.getAttribute('data-to')!)).not.toBeNull();
  }
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  expect(listButtons().map((b) => b.getAttribute('aria-label') ?? b.textContent).sort()).toEqual(['Alpha move, Not met yet', 'Bravo terms', 'Echo step, Not met yet'].sort());
  await user.click(within(filter).getByRole('radio', { name: FILTER_EXPERT }));
  expect(listButtons().map((b) => b.getAttribute('aria-label') ?? b.textContent).sort()).toEqual(['Yankee step, Not met yet', 'Zeta move, Not met yet', 'Zulu terms'].sort());
  // Back to the map: the same filter holds there.
  await user.click(screen.getByRole('button', { name: VIEW_MAP }));
  expect(nodes().map(name).sort()).toEqual(['Yankee step, Not met yet', 'Zeta move, Not met yet', TOPIC_NODE_LABEL('Zulu terms')].sort());
});

test('hiding the focused node by a filter moves focus to a shown one', async () => {
  const { user } = draw();
  // The tab stop on an expert's-work habit; then the learner chooses a filter that hides it.
  await focusOn(nodeEl('stub-e3-a')!);
  await user.click(screen.getByRole('radio', { name: FILTER_RESEARCH }));
  // The node with focus is hidden: the map's one tab stop is now the next shown node, and focus is on the filter, never on nothing.
  expect(nodeEl('stub-e3-a')).toBeNull();
  expect(tabStops().map((e) => e.getAttribute('data-node'))).toEqual(['stub-e3-b']);
  expect(document.activeElement).toBe(screen.getByRole('radio', { name: FILTER_RESEARCH }));
  // Tab from the filter reaches, past the view switch, that shown node and no other in the drawing.
  for (let i = 0; i < 8 && !group().contains(document.activeElement); i++) await user.tab();
  expect(document.activeElement).toBe(nodeEl('stub-e3-b'));
  // A later node, hidden: the tab stop moves on to the next shown one in the map's order.
  await user.click(screen.getByRole('radio', { name: FILTER_ALL }));
  await focusOn(nodeEl('stub-u1-e')!);
  await user.click(screen.getByRole('radio', { name: FILTER_EXPERT }));
  expect(tabStops().map((e) => e.getAttribute('data-node'))).toEqual(['stub-t-1']);
  // The last node, hidden: with none after it, the tab stop moves back to the nearest shown one before it.
  await user.click(screen.getByRole('radio', { name: FILTER_ALL }));
  await focusOn(nodeEl('stub-t-1')!);
  await user.click(screen.getByRole('radio', { name: FILTER_RESEARCH }));
  expect(tabStops().map((e) => e.getAttribute('data-node'))).toEqual(['stub-t-2']);
  expect(document.activeElement).not.toBe(document.body);
});

// A layout made by hand, so the positions are known: three lines in e3's band (two wrapped), one in e1, one in u1, the topics.
function handLayout(): MapLayout {
  const n = (id: string, row: Row, x: number, y: number, kind: MapNode['kind'] = 'habit'): MapNode => ({
    id, kind, name: id, row, x, y, origin: 'expert_work', modelAdditions: false, topics: [], habits: [], related: [],
  });
  return {
    width: 1200,
    height: 400,
    bands: [],
    links: [],
    nodes: [
      n('a', 'e3', 100, 26), n('b', 'e3', 300, 26), n('c', 'e3', 500, 26), n('d', 'e3', 100, 78),
      n('e', 'e1', 280, 150), n('f', 'e1', 600, 150),
      n('g', 'u1', 500, 230),
      n('t1', 't', 120, 310, 'topic'), n('t2', 't', 420, 310, 'topic'),
    ],
  };
}

test('nextFocus moves along a row, and between rows to the nearest shown node, from the top row to the topic band and back, and stays put at an edge', () => {
  const l = handLayout();
  const all = new Set(l.nodes.map((x) => x.id));
  const go = (from: string, key: Parameters<typeof nextFocus>[3], shown: ReadonlySet<string> = all) => nextFocus(l, shown, from, key);
  // Along a row, in its reading order: left to right, then onto its next line.
  expect(go('a', 'ArrowRight')).toBe('b');
  expect(go('c', 'ArrowRight')).toBe('d');
  expect(go('d', 'ArrowLeft')).toBe('c');
  expect(go('e', 'ArrowRight')).toBe('f');
  // Between rows, to the nearest shown node on the next line.
  expect(go('b', 'ArrowDown')).toBe('d');
  expect(go('d', 'ArrowDown')).toBe('e');
  expect(go('f', 'ArrowDown')).toBe('g');
  expect(go('e', 'ArrowUp')).toBe('d');
  // From the last habit row to the topic band, and back.
  expect(go('g', 'ArrowDown')).toBe('t2');
  expect(go('t1', 'ArrowUp')).toBe('g');
  expect(go('t2', 'ArrowLeft')).toBe('t1');
  // Hidden nodes are passed over.
  const noG = new Set([...all].filter((x) => x !== 'g'));
  expect(go('f', 'ArrowDown', noG)).toBe('t2');
  expect(go('t2', 'ArrowUp', noG)).toBe('e');
  const noB = new Set([...all].filter((x) => x !== 'b'));
  expect(go('a', 'ArrowRight', noB)).toBe('c');
  // At an edge it stays put.
  expect(go('a', 'ArrowLeft')).toBe('a');
  expect(go('a', 'ArrowUp')).toBe('a');
  expect(go('d', 'ArrowRight')).toBe('d');
  expect(go('t2', 'ArrowRight')).toBe('t2');
  expect(go('t1', 'ArrowDown')).toBe('t1');
  expect(go('g', 'ArrowRight')).toBe('g');
  // A `from` the layout does not hold stays put too.
  expect(go('nowhere', 'ArrowDown')).toBe('nowhere');
});

test('the map can be walked by arrow keys and a panel opened with Enter, from one tab stop', async () => {
  const { user, onOpen } = draw();
  // One tab stop in the drawing.
  expect(tabStops()).toHaveLength(1);
  expect(nodes()).toHaveLength(7);
  await focusOn(nodeEl('stub-e3-a')!);
  await user.keyboard('{ArrowRight}');
  expect(name(document.activeElement)).toBe('Alpha move, Not met yet');
  await user.keyboard('{ArrowDown}');
  expect(name(document.activeElement)).toBe('Middle move, Not met yet');
  await user.keyboard('{ArrowDown}');
  expect(name(document.activeElement)).toBe('Yankee step, Not met yet');
  await user.keyboard('{ArrowDown}');
  expect(name(document.activeElement)).toBe(TOPIC_NODE_LABEL('Bravo terms'));
  // Still one tab stop, and it is the node with focus.
  expect(tabStops()).toEqual([document.activeElement]);
  await user.keyboard('{Enter}');
  expect(onOpen).toHaveBeenLastCalledWith('stub-t-2', 'topic');
  // Escape is Task 5's (it closes the panel): here it opens nothing and leaves focus where it is.
  const opened = onOpen.mock.calls.length;
  await user.keyboard('{Escape}');
  expect(onOpen.mock.calls.length).toBe(opened);
  expect(name(document.activeElement)).toBe(TOPIC_NODE_LABEL('Bravo terms'));
  await user.keyboard('{ArrowUp}');
  await user.keyboard(' ');
  expect(onOpen).toHaveBeenLastCalledWith('stub-u1-d', 'habit');
  // Tab leaves the drawing; Shift+Tab comes back to the same node.
  await user.tab();
  expect(group().contains(document.activeElement)).toBe(false);
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(nodeEl('stub-u1-d'));
  // A click opens too.
  await user.click(nodeEl('stub-e1-c')!);
  expect(onOpen).toHaveBeenLastCalledWith('stub-e1-c', 'habit');
});

test('the map opens at the habit it is given', () => {
  draw({ focus: 'stub-u1-e' });
  expect(document.activeElement).toBe(nodeEl('stub-u1-e'));
  expect(tabStops()).toEqual([nodeEl('stub-u1-e')]);
});

test("a topic's lines are drawn only while it has focus", async () => {
  const { user } = draw();
  const lines = () => [...group().querySelectorAll('[data-topic-line]')].map((l) => `${l.getAttribute('data-from')}>${l.getAttribute('data-to')}`).sort();
  expect(lines()).toEqual([]);
  await focusOn(nodeEl('stub-t-2')!);
  expect(lines()).toEqual(['stub-t-2>stub-e3-a']);
  await user.keyboard('{ArrowRight}');
  expect(document.activeElement).toBe(nodeEl('stub-t-1'));
  expect(lines()).toEqual(['stub-t-1>stub-e1-c', 'stub-t-1>stub-u1-d']);
  await user.keyboard('{ArrowUp}');
  expect(lines()).toEqual([]);
  // And none for a shown topic's hidden habits.
  await focusOn(nodeEl('stub-t-1')!);
  await user.click(screen.getByRole('radio', { name: FILTER_EXPERT }));
  await focusOn(nodeEl('stub-t-1')!);
  expect(lines()).toEqual(['stub-t-1>stub-u1-d']);
});

test('the list groups habits by layer and tier and topics under Deal knowledge, each group ordered by name', async () => {
  const { user, onOpen } = draw({ records: [rec('stub-e3-a', 'repeated')] });
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  expect(screen.getByRole('button', { name: VIEW_LIST })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('group', { name: /^Habit map:/ })).toBeNull();
  const list = screen.getByTestId('map-list');
  // Headings and buttons in the order they are read.
  const read = [...list.querySelectorAll('h3, h4, button')].map((e) => `${e.tagName.toLowerCase()} ${e.getAttribute('aria-label') ?? e.textContent}`);
  expect(read).toEqual([
    `h3 ${LAYER_EXPERT}`,
    `h4 ${TIER_3}`,
    'button Alpha move, Not met yet',
    `button Zeta move, ${STATE_NAME.repeated}`,
    `h4 ${TIER_1}`,
    'button Middle move, Not met yet',
    `h3 ${LAYER_GENERAL}`,
    `h4 ${TIER_1}`,
    'button Echo step, Not met yet',
    'button Yankee step, Not met yet',
    `h3 ${TOPIC_BAND}`,
    'button Bravo terms',
    'button Zulu terms',
  ]);
  // A habit's button shows its state in words.
  expect(within(list).getByRole('button', { name: `Zeta move, ${STATE_NAME.repeated}` }).textContent).toContain(STATE_NAME.repeated);
  await user.click(within(list).getByRole('button', { name: 'Bravo terms' }));
  expect(onOpen).toHaveBeenLastCalledWith('stub-t-2', 'topic');
  await user.click(within(list).getByRole('button', { name: 'Alpha move, Not met yet' }));
  expect(onOpen).toHaveBeenLastCalledWith('stub-e3-b', 'habit');
});

test('below md the list comes first', () => {
  mediaWide(false);
  draw();
  expect(screen.getByTestId('map-list')).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: /^Habit map:/ })).toBeNull();
  expect(screen.getByRole('button', { name: VIEW_LIST })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: VIEW_MAP })).toHaveAttribute('aria-pressed', 'false');
  cleanup();
  mediaWide(true);
  draw();
  expect(group()).toBeInTheDocument();
  expect(screen.queryByTestId('map-list')).toBeNull();
  expect(screen.getByRole('button', { name: VIEW_MAP })).toHaveAttribute('aria-pressed', 'true');
});

test('the map carries the AI-reading line', async () => {
  const { user } = draw();
  const heading = screen.getByRole('heading', { level: 2, name: MAP_HEADING });
  expect(document.activeElement).toBe(heading);
  // Under the heading, then the hint, in the screen's order, whichever view is shown.
  const after = (el: Element | null) => el?.nextElementSibling ?? null;
  expect(after(heading)?.textContent).toBe(AI_READING_LINE);
  expect(after(after(heading))?.textContent).toBe(MAP_HINT);
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  expect(screen.getByText(AI_READING_LINE)).toBeInTheDocument();
});

test('the AI-reading line shows with records, even none, and not in no-evidence mode (records null)', () => {
  draw({ records: [] });
  expect(screen.getByText(AI_READING_LINE)).toBeInTheDocument();
  cleanup();
  draw({ records: null });
  expect(screen.getByRole('heading', { level: 2, name: MAP_HEADING })).toBeInTheDocument();
  expect(screen.queryByText(AI_READING_LINE)).toBeNull();
  // M29 goes with M5 (reversed in Task 10's review): its "a habit also shows your evidence" is false without records.
  expect(screen.queryByText(MAP_HINT)).toBeNull();
});

test('the lantern colour is used only on habits met or beyond', async () => {
  const records = [rec('stub-e3-a', 'met'), rec('stub-e3-b', 'taught_back'), rec('stub-t-2', 'repeated')];
  const { user } = draw({ records });
  const check = (root: Element, attr: string) => {
    const users = lanternUsers(root);
    expect(users.length).toBeGreaterThan(0);
    for (const el of users) {
      const owner = el.closest(`[${attr}]`);
      expect(owner?.getAttribute('data-kind'), el.outerHTML).toBe('habit');
      expect(['met', 'practised', 'repeated', 'taught_back']).toContain(owner?.getAttribute('data-state'));
    }
    // Both habits with a record carry it.
    const owners = new Set(users.map((el) => el.closest(`[${attr}]`)!.getAttribute(attr)));
    expect([...owners].sort()).toEqual(['stub-e3-a', 'stub-e3-b']);
  };
  check(document.body, 'data-node');
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  check(document.body, 'data-card');
});

test('a filter that shows nothing says so (M83), leaves the tab stop on the filter control, and focus never on nothing', async () => {
  // The stubs with no card drafted by an AI model, so that filter shows nothing.
  const l = layoutMap(STUBS.filter((c) => c.provenance.origin !== 'model_drafted'));
  const { user } = draw({ layout: l });
  await focusOn(nodeEl('stub-e3-a')!);
  const ai = screen.getByRole('radio', { name: FILTER_AI });
  await user.click(ai);
  // M83 in place of the drawing, and no place left to tab to.
  expect(screen.getByRole('status')).toHaveTextContent(MAP_FILTER_EMPTY);
  expect(screen.queryByRole('group', { name: /^Habit map:/ })).toBeNull();
  expect(document.querySelectorAll('[data-node]')).toHaveLength(0);
  expect(document.activeElement).toBe(ai);
  // In the list too.
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  expect(screen.getByRole('status')).toHaveTextContent(MAP_FILTER_EMPTY);
  expect(screen.queryByTestId('map-list')).toBeNull();
  await user.click(screen.getByRole('button', { name: VIEW_MAP }));
  await focusOn(ai);
  // Tab from the filter reaches the view switch, never a hidden place; Shift+Tab comes back to the filter.
  await user.tab();
  expect(document.activeElement).toBe(screen.getByRole('button', { name: VIEW_MAP }));
  await user.tab({ shift: true });
  expect(document.activeElement).toBe(ai);
  // Showing them again gives the drawing its one tab stop back, and M83 goes.
  await user.click(screen.getByRole('radio', { name: FILTER_ALL }));
  expect(tabStops()).toHaveLength(1);
  expect(screen.queryByText(MAP_FILTER_EMPTY)).toBeNull();
});

test('an arrow key scrolls the place it moves focus to into view inside the frame, nearest, and not smoothly under reduced motion', async () => {
  const all: { id: string | null; caption: boolean; opts: ScrollIntoViewOptions | undefined }[] = [];
  const had = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element, opts?: boolean | ScrollIntoViewOptions) {
    // On the drawing, the place's own shape is what is scrolled, never its group: Firefox scrolls nothing for an SVG <g>.
    const place = this.closest('[data-node]');
    if (place) expect(this.tagName, 'what is scrolled into view on the drawing').toBe('rect');
    all.push({ id: place?.getAttribute('data-node') ?? null, caption: this.hasAttribute('data-map-caption'), opts: typeof opts === 'object' ? opts : undefined });
  };
  // The places scrolled into view; each is followed by the caption, so the frame and the caption stay in sight together.
  const calls = {
    get length() {
      return all.filter((c) => c.id !== null).length;
    },
    at: (i: number) => {
      const nodes = all.filter((c) => c.id !== null);
      return nodes.at(i) && { id: nodes.at(i)!.id, opts: nodes.at(i)!.opts };
    },
  };
  const captionAfterLast = () => all.at(-1)?.caption === true && all.at(-2)?.id !== null;
  try {
    const { user } = draw();
    await focusOn(nodeEl('stub-e3-a')!);
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement).toBe(nodeEl('stub-e1-c'));
    expect(calls.at(-1)).toEqual({ id: 'stub-e1-c', opts: { block: 'nearest', inline: 'nearest', behavior: 'smooth' } });
    expect(captionAfterLast()).toBe(true);
    // An edge moves nothing, and scrolls nothing.
    const n = all.length;
    await user.keyboard('{ArrowLeft}');
    expect(all).toHaveLength(n);
    cleanup();
    // Under reduced motion: no smooth scroll.
    window.matchMedia = ((q: string) => ({ matches: q === WIDE || q === '(prefers-reduced-motion: reduce)', media: q })) as unknown as typeof window.matchMedia;
    const again = draw();
    await focusOn(nodeEl('stub-e3-a')!);
    await again.user.keyboard('{ArrowRight}');
    expect(calls.at(-1)).toEqual({ id: 'stub-e3-b', opts: { block: 'nearest', inline: 'nearest', behavior: 'auto' } });
  } finally {
    Element.prototype.scrollIntoView = had;
  }
});

test('the list is two columns from sm, and while a panel is open one column below lg, with the panel\'s width kept clear from md', () => {
  mediaWide(false);
  const { rerender, onOpen } = draw();
  const lists = () => [...screen.getByTestId('map-list').querySelectorAll('ul')];
  const section = () => document.querySelector('[data-map-section]')!;
  expect(lists().length).toBeGreaterThan(0);
  for (const ul of lists()) expect(ul.className.split(/\s+/)).toContain('sm:grid-cols-2');
  expect(section().className.split(/\s+/)).not.toContain('md:pr-[30rem]');
  rerender(<HabitMap layout={layout()} records={[]} onOpen={onOpen} openId="stub-e3-a" />);
  for (const ul of lists()) {
    expect(ul.className.split(/\s+/)).toContain('lg:grid-cols-2');
    expect(ul.className.split(/\s+/)).not.toContain('sm:grid-cols-2');
  }
  expect(section().className.split(/\s+/)).toContain('md:pr-[30rem]');
  expect(section().className).not.toMatch(/\bsm:pr-/);
});

test('the drawing scrolls inside its own frame, with the caption after the frame', () => {
  draw();
  const frame = document.querySelector<HTMLElement>('[data-map-frame]')!;
  expect(frame.className).toMatch(/\boverflow-auto\b/);
  expect(frame.style.maxHeight).not.toBe('');
  expect(frame.nextElementSibling?.hasAttribute('data-map-caption')).toBe(true);
});

test("the caption under the drawing shows the whole name and state of the place with focus or under the pointer", async () => {
  const { user } = draw({ records: [rec('stub-e3-a', 'repeated')] });
  const caption = () => document.querySelector('[data-map-caption]')!.textContent;
  expect(caption()).toBe('');
  await focusOn(nodeEl('stub-e3-a')!);
  expect(caption()).toBe(`Zeta move, ${STATE_NAME.repeated}`);
  await user.hover(nodeEl('stub-t-2')!);
  expect(caption()).toBe(TOPIC_NODE_LABEL('Bravo terms'));
  await user.unhover(nodeEl('stub-t-2')!);
  expect(caption()).toBe(`Zeta move, ${STATE_NAME.repeated}`);
});

// ---- Contrast and label in name, read from the drawing (M4 Task 9) --------------------------------------------------------

const TOKENS_CSS = readFileSync(resolve(process.cwd(), 'src/theme/tokens.css'), 'utf8');
/** A theme's token values, read from tokens.css. */
function themeTokens(theme: 'dawn' | 'lamplight'): Record<string, string> {
  const block = new RegExp(`\\[data-theme='${theme}'\\]\\s*\\{([^}]*)\\}`).exec(TOKENS_CSS)![1];
  return Object.fromEntries([...block.matchAll(/(--[\w-]+)\s*:\s*(#[0-9A-Fa-f]{6})\s*;/g)].map((d) => [d[1], d[2]]));
}
/** A colour as the drawing writes it (cssOf's two forms), read back as a token or a mix; anything else fails the test, by name. */
function colourOf(css: string | null): Bg {
  const v = /^var\((--[\w-]+)\)$/.exec(css ?? '');
  if (v) return v[1];
  const m = /^color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%, var\((--[\w-]+)\)\)$/.exec(css ?? '');
  if (m) return { mix: m[1], percent: Number(m[2]), over: m[3] };
  throw new Error(`the drawing writes a colour this test cannot read: ${css}`);
}
const hexIn = (t: Record<string, string>, c: Bg) => (typeof c === 'string' ? t[c] : mix(t[c.mix], c.percent, t[c.over]));
const pairKey = (fg: string, bg: Bg) => `${fg} on ${cssOf(bg)}`;
const translateOf = (el: Element) => {
  const m = /translate\(([-\d.]+)[ ,]+([-\d.]+)\)/.exec(el.getAttribute('transform') ?? '');
  return m ? [Number(m[1]), Number(m[2])] : [0, 0];
};
const num = (el: Element, a: string, d = 0) => Number(el.getAttribute(a) ?? d);
/** Whether a shape (a rect or a circle) of the drawing covers the point, in its own coordinates. */
function covers(shape: Element, x: number, y: number): boolean {
  if (shape.tagName === 'circle') return Math.hypot(x - num(shape, 'cx'), y - num(shape, 'cy')) <= num(shape, 'r');
  if (shape.tagName === 'rect') {
    const [rx, ry] = [num(shape, 'x'), num(shape, 'y')];
    return x >= rx && x <= rx + num(shape, 'width') && y >= ry && y <= ry + num(shape, 'height');
  }
  return false;
}
/**
 * What a text of the drawing stands on, as painted: the last filled shape before it (in paint order, which is document order) that
 * covers the middle of its line, looked for among its siblings and then its ancestors' siblings; else the frame's own background.
 */
function underText(text: SVGTextElement): Bg {
  let x = num(text, 'x');
  let y = num(text, 'y') - num(text, 'font-size', 16) * 0.35;
  for (let el: Element = text; el.parentElement && el.tagName !== 'svg'; el = el.parentElement) {
    for (let s = el.previousElementSibling; s; s = s.previousElementSibling) {
      const fill = s.getAttribute('fill');
      if (fill && fill !== 'none' && covers(s, x, y)) return colourOf(fill);
    }
    const [dx, dy] = translateOf(el.parentElement);
    x += dx;
    y += dy;
  }
  return colourOf((text.closest('[data-map-frame]') as HTMLElement).style.background);
}

test("the flat map's SVG text pairs are read from the drawing and meet 4.5:1, each one of MAP_TEXT_PAIRS", () => {
  // A habit met (the lantern fill), one taught back, the rest not met, the topics, and the replay's number on a met habit.
  const records = [rec('stub-e3-a', 'met'), rec('stub-u1-d', 'taught_back')];
  draw({ records, highlight: [{ id: 'stub-e3-a', order: 1 }] });
  const texts = [...group().querySelectorAll('text')];
  expect(texts.length).toBeGreaterThan(10);
  const drawn = new Map<string, string>();
  for (const t of texts) {
    const fg = colourOf(t.getAttribute('fill'));
    expect(typeof fg, `a text drawn in a mix: ${t.outerHTML}`).toBe('string');
    drawn.set(pairKey(fg as string, underText(t)), (t.textContent ?? '').trim());
  }
  // Every kind of text the drawing has is seen: band labels, a habit not met, a habit met, a topic, an order number.
  for (const k of ['bandLabel', 'habit', 'met', 'topic', 'onAccent'] as const) expect([...drawn.keys()]).toContain(pairKey(MAP_DRAWN[k].fg, MAP_DRAWN[k].bg));
  const listed = new Set(MAP_TEXT_PAIRS.map(([fg, bg]) => pairKey(fg, bg)));
  expect([...drawn.keys()].filter((k) => !listed.has(k))).toEqual([]);
  for (const theme of ['dawn', 'lamplight'] as const) {
    const t = themeTokens(theme);
    for (const [key, sample] of drawn) {
      const [fg, bg] = key.split(' on ');
      const ratio = contrast(hexIn(t, fg), hexIn(t, colourOf(bg)));
      expect(ratio, `${theme}: ${key} ("${sample}")`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

/**
 * The map's HTML text pairs, read back from the DOM as drawn (jsdom computes no inherited colour, so the inline styles are read as
 * the browser would apply them): an element's colour is its own or its nearest ancestor's inline `color` (the page's --ink when none
 * is set), and what it stands on is its own or its nearest ancestor's inline background (the page's --sheet when none is set).
 */
function htmlPairs(root: Element): Map<string, string> {
  const inline = (el: Element | null, prop: 'color' | 'background' | 'backgroundColor'): string | null => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const v = (e as HTMLElement).style?.[prop];
      if (v) return v;
    }
    return null;
  };
  const out = new Map<string, string>();
  for (const el of [root, ...root.querySelectorAll('*')]) {
    if (el.closest('svg')) continue;
    const own = Array.from(el.childNodes).some((c) => c.nodeType === Node.TEXT_NODE && (c.nodeValue ?? '').trim() !== '');
    if (!own) continue;
    const fg = colourOf(inline(el, 'color') ?? 'var(--ink)');
    const bg = colourOf(inline(el, 'backgroundColor') ?? inline(el, 'background') ?? 'var(--sheet)');
    expect(typeof fg, `a text drawn in a mix: ${el.outerHTML.slice(0, 120)}`).toBe('string');
    out.set(pairKey(fg as string, bg), (el.textContent ?? '').trim().slice(0, 40));
  }
  return out;
}

test("the map's HTML text pairs (list buttons, states, hint, view switch) are read back from the DOM and meet 4.5:1, each one of MAP_TEXT_PAIRS", async () => {
  const records = [rec('stub-e3-a', 'met'), rec('stub-u1-d', 'taught_back')];
  const { user } = draw({ records, highlight: [{ id: 'stub-e3-a', order: 1 }] });
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  const section = document.querySelector('[data-map-section]')!;
  const drawn = htmlPairs(section);
  // Each kind of HTML text the map has is read: a habit's button, a met state, a topic's button, a not-met state and the hint, a view
  // not pressed, and the pressed view and the order number.
  for (const k of ['habit', 'met', 'topic', 'quiet', 'view', 'onAccent'] as const) expect([...drawn.keys()], k).toContain(pairKey(MAP_DRAWN[k].fg, MAP_DRAWN[k].bg));
  const listed = new Set(MAP_TEXT_PAIRS.map(([fg, bg]) => pairKey(fg, bg)));
  expect([...drawn].filter(([k]) => !listed.has(k)).map(([k, t]) => `${k} ("${t}")`)).toEqual([]);
  for (const theme of ['dawn', 'lamplight'] as const) {
    const t = themeTokens(theme);
    for (const [key, sample] of drawn) {
      const [fg, bg] = key.split(' on ');
      expect(contrast(hexIn(t, fg), hexIn(t, colourOf(bg))), `${theme}: ${key} ("${sample}")`).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test('MAP_TEXT_PAIRS is made from MAP_DRAWN: every pair it names, each once, and none other', () => {
  const fromDrawn = new Set(Object.values(MAP_DRAWN).map(({ fg, bg }) => pairKey(fg, bg)));
  const listed = MAP_TEXT_PAIRS.map(([fg, bg]) => pairKey(fg, bg));
  expect(new Set(listed)).toEqual(fromDrawn);
  expect(listed.length).toBe(fromDrawn.size);
});

/** Words as axe-core's label-in-name rule reads them: parentheticals out, lower case, split at anything not a letter or number. */
const words = (s: string) => s.replace(/\([^()]*\)/g, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** The words an element shows, in document order: its text nodes as they are, a <title> (never drawn) left out. */
function shownWords(el: Element): string[] {
  const parts: string[] = [];
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) parts.push(n.nodeValue ?? '');
    else if ((n as Element).tagName !== 'title') n.childNodes.forEach(walk);
  };
  walk(el);
  return words(parts.join(''));
}
const inOrderWithin = (shown: string[], name: string[]) => shown.length === 0 || name.some((_, i) => shown.every((w, j) => name[i + j] === w));

/**
 * The real catalogue's layout, as the build makes `virtual:ttt-map` for a normal build (vite-map-layout.ts's mapLayoutSource): the
 * build's own layoutMap over cards/*.json, every card file the build reads. No card is named here.
 */
function catalogueLayout(): MapLayout {
  const dir = resolve(process.cwd(), '..', 'cards');
  const cards = readdirSync(dir)
    .filter(isCardFile)
    .sort()
    .map((f) => JSON.parse(readFileSync(resolve(dir, f), 'utf8')) as unknown);
  return layoutMap(cards as Parameters<typeof layoutMap>[0]);
}

test("every place the real catalogue's map shortens shows its words in its name, in order, with a state and without (ruling (a))", () => {
  const l = catalogueLayout();
  expect(l.nodes.length).toBeGreaterThan(150);
  // Which names shorten is computed, never listed: the drawing's own lines for each place.
  const cut = l.nodes.filter((n) => isShortened(n));
  expect(cut.length).toBeGreaterThan(0);
  expect(cut.every((n) => drawnLines(n).join(' ').endsWith('…'))).toBe(true);
  const habits = cut.filter((n) => n.kind === 'habit');
  expect(habits.length).toBeGreaterThan(0);
  const failures: string[] = [];
  // Each habit with no state (no-evidence mode), not met, and met; a topic has no state.
  const cases: [string, HabitRecord[] | null][] = [
    ['no evidence', null],
    ['not met', []],
    ['met', habits.map((n) => rec(n.id, 'met'))],
  ];
  for (const [label, records] of cases) {
    draw({ layout: l, records });
    for (const n of cut) {
      const el = nodeEl(n.id)!;
      expect(el, n.id).not.toBeNull();
      if (!inOrderWithin(shownWords(el), words(name(el)))) failures.push(`${label}: shows "${shownWords(el).join(' ')}", named "${name(el)}"`);
      // The whole name is still said, after M138.
      if (!name(el).endsWith(`${FULL_NAME} ${n.kind === 'topic' ? TOPIC_NODE_LABEL(n.name) : n.name}`)) failures.push(`${label}: ${n.id} does not end in its full name`);
    }
    cleanup();
  }
  expect(failures).toEqual([]);
});

test('every place on the flat map and every button in the list shows its words in its name, in the same order (WCAG 2.5.3)', async () => {
  // Two names that take two lines, and one shortened (cut at a word), beside the stubs; numbered, met, taught back and not met.
  const l = layoutMap([
    ...STUBS,
    habit('stub-e2-long', 'Ask who else carries the promise', 'expert', 2, 'research'),
    habit('stub-e2-cut', 'Allocate scarce resources under uncertainty', 'expert', 2, 'expert_work'),
    topic('stub-t-3', 'Supply and manufacturing agreements', ['stub-e2-long'], 'research'),
  ]);
  const records = [rec('stub-e3-a', 'met'), rec('stub-e2-long', 'taught_back')];
  const { user } = draw({ layout: l, records, highlight: [{ id: 'stub-e3-a', order: 1 }, { id: 'stub-e2-long', order: 2 }] });
  const fail = (el: Element) => `${el.getAttribute('data-node') ?? el.getAttribute('data-card')}: shows "${shownWords(el).join(' ')}", named "${name(el)}"`;
  const places = [...group().querySelectorAll('[data-node]')];
  expect(places.length).toBe(l.nodes.length);
  // The drawing shows a wrapped name on two lines and a shortened one with an ellipsis: both are read here.
  expect(group().querySelectorAll('[data-node="stub-e2-long"] [data-name-text]')).toHaveLength(2);
  expect(group().querySelector('[data-node="stub-e2-cut"]')!.textContent).toContain('…');
  // Every place, the shortened one with its state among them (ruling (a): its drawn form, its state, M138, the full name).
  expect(places.filter((p) => !inOrderWithin(shownWords(p), words(name(p)))).map(fail)).toEqual([]);
  expect(name(nodeEl('stub-e2-cut'))).toBe(`Allocate scarce resources under…, ${NOT_MET_YET}, ${FULL_NAME} Allocate scarce resources under uncertainty`);
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  // A list button without its own aria-label is named by what it shows, so only the named ones can differ.
  const named = listButtons().filter((b) => b.hasAttribute('aria-label'));
  expect(named.length).toBeGreaterThan(2);
  expect(named.filter((b) => !inOrderWithin(shownWords(b), words(name(b)))).map(fail)).toEqual([]);
});
