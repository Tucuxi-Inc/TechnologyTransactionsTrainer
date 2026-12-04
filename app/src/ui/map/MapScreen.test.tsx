// The map screen's failed state: the layout or the records cannot be read, and the screen says so (M84) with Try again, never
// the map and never a state. Try again reads both again. Stub cards only; loadLayout is replaced here so it can fail.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Catalog } from '@/content/catalog';
import { layoutMap, type MapLayout } from '@/content/map-layout';
import type { HabitRecord } from '@/engine/progress';
import type { Store } from '@/store/db';
import {
  FILTER_ALL,
  FILTER_EXPERT,
  MAP_HEADING,
  NOT_MET_YET,
  PANEL_BUILDS_ON,
  PANEL_CLOSE,
  PANEL_TOPIC_CARDS,
  TOPIC_NODE_LABEL,
  TOPIC_PANEL_HABITS,
  VIEW_LIST,
} from '@/ui/copy-batch-5';
import { MAP_FAILED } from '@/ui/copy-batch-7';
import { STATE_NAME } from '@/ui/state-names';
import { MapScreen } from './MapScreen';

const loadLayout = vi.hoisted(() => vi.fn());
vi.mock('./load-layout', () => ({ loadLayout }));

const STUB = layoutMap([
  {
    id: 'stub-h', kind: 'habit', name: 'Stub habit', layer: 'expert', tier: 1, depth: 'teaching',
    links: { comes_after: [], works_with: [], general_moves: [] }, provenance: { origin: 'expert_work', reviewed: true },
  },
]);
const records: HabitRecord[] = [{ habit: 'stub-h', state: 'repeated', evidence: [] }];
const storeWith = (getHabits: () => Promise<unknown[]>) => ({ getHabits: vi.fn(getHabits) }) as unknown as Store & { getHabits: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  loadLayout.mockReset();
});

/** A catalog as the panel reads it, over the stub layout's names: compact entries only, and no load is expected here. */
const catalogOver = (layout: MapLayout) => {
  const node = (id: string) => layout.nodes.find((n) => n.id === id);
  return {
    name: (id: string) => node(id)?.name ?? null,
    provenance: () => ({ origin: 'expert_work', reviewed: true, source_skill: 'stub' }),
    summary: (id: string) => (node(id)?.kind === 'habit' ? { one_line: `The one line of ${id}`, when_to_use: `The first use of ${id}` } : null),
    topics: () => layout.nodes.filter((n) => n.kind === 'topic').map((n) => ({ id: n.id, name: n.name, what_it_is: `What ${n.id} is`, what_to_ask: [`Ask of ${n.id}`], links: { works_with: n.habits } })),
    scenario: (id: string) => {
      throw new Error(`No scenario with id ${id}`);
    },
    check: () => [],
    load: vi.fn(async () => {
      throw new Error('not loaded in these tests');
    }),
  } as unknown as Catalog;
};
const open = (store: Store, layout: MapLayout = STUB) =>
  render(<MapScreen store={store} catalog={catalogOver(layout)} onOpen={() => {}} onBack={() => {}} />);
const mapGroup = () => screen.queryByRole('group', { name: /^Habit map:/ });

/** The failed state: M84 and Try again, with no map, no place and no state anywhere on the screen. */
async function expectFailed() {
  expect(await screen.findByRole('alert')).toHaveTextContent(MAP_FAILED);
  expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: MAP_HEADING })).toBeInTheDocument();
  expect(mapGroup()).toBeNull();
  expect(document.body.textContent).not.toContain(NOT_MET_YET);
  expect(document.body.textContent).not.toContain(STATE_NAME.repeated);
}

test('records that cannot be read show M84 and Try again, never the map or a state; Try again reads them again', async () => {
  loadLayout.mockResolvedValue(STUB);
  let fail = true;
  const store = storeWith(async () => {
    if (fail) throw new Error('the store could not be read');
    return records;
  });
  open(store);
  await expectFailed();
  fail = false;
  await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(mapGroup()).not.toBeNull());
  expect(screen.getByRole('button', { name: `Stub habit, ${STATE_NAME.repeated}` })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
  expect(store.getHabits).toHaveBeenCalledTimes(2);
});

test('a layout that cannot be loaded shows M84 and Try again; Try again calls loadLayout again, and the retry succeeds', async () => {
  loadLayout.mockRejectedValueOnce(new Error('the chunk could not be fetched')).mockResolvedValue(STUB);
  const store = storeWith(async () => records);
  open(store);
  await expectFailed();
  expect(loadLayout).toHaveBeenCalledTimes(1);
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(mapGroup()).not.toBeNull());
  expect(loadLayout).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: `Stub habit, ${STATE_NAME.repeated}` })).toBeInTheDocument();
});

test('a retry that fails again keeps M84 and Try again on screen, with focus on Try again', async () => {
  loadLayout.mockRejectedValue(new Error('still offline'));
  open(storeWith(async () => records));
  await expectFailed();
  const user = userEvent.setup();
  const again = screen.getByRole('button', { name: 'Try again' });
  await user.click(again);
  await waitFor(() => expect(loadLayout).toHaveBeenCalledTimes(2));
  await expectFailed();
  expect(screen.getByRole('button', { name: 'Try again' })).toHaveFocus();
});

// Task 14's finding: a learner who tabbed onto Back while the map loaded lost focus when the loaded screen replaced that Back.
test('Back focused while the map loads keeps focus once it has loaded: the loaded screen\'s Back takes it', async () => {
  let arrive: (l: MapLayout) => void = () => {};
  loadLayout.mockReturnValue(new Promise<MapLayout>((res) => (arrive = res)));
  open(storeWith(async () => records));
  const loadingBack = screen.getByRole('button', { name: 'Back' });
  await act(async () => {
    loadingBack.focus();
  });
  expect(loadingBack).toHaveFocus();
  await act(async () => arrive(STUB));
  await waitFor(() => expect(mapGroup()).not.toBeNull(), { timeout: 5000 });
  const back = screen.getByRole('button', { name: 'Back' });
  expect(back).toHaveFocus();
  expect(document.activeElement).not.toBe(document.body);
});

test('without Back focused while it loads, the loaded map takes focus at its heading as before', async () => {
  let arrive: (l: MapLayout) => void = () => {};
  loadLayout.mockReturnValue(new Promise<MapLayout>((res) => (arrive = res)));
  open(storeWith(async () => records));
  await act(async () => arrive(STUB));
  await waitFor(() => expect(mapGroup()).not.toBeNull(), { timeout: 5000 });
  expect(screen.getByRole('heading', { name: MAP_HEADING })).toHaveFocus();
});

// The lead's note, "a back button at the top of the screen": the map screen's Back is its one first control after the heading, in
// every state, as the replay's is.
const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING;
function backIsFirst() {
  const backs = screen.getAllByRole('button', { name: 'Back' });
  expect(backs).toHaveLength(1);
  const back = backs[0]!;
  expect(screen.getByRole('heading', { name: MAP_HEADING }).compareDocumentPosition(back) & FOLLOWS).toBeTruthy();
  // Every other control on the screen (the filter, the view switch, the map's places, Try again) comes after Back, in DOM order and
  // so in tab order.
  const others = Array.from(document.body.querySelectorAll<HTMLElement>('button, input, a[href], [tabindex]:not([tabindex="-1"])')).filter((e) => e !== back);
  expect(others.length).toBeGreaterThan(0);
  for (const e of others) expect(back.compareDocumentPosition(e) & FOLLOWS, `${e.outerHTML.slice(0, 60)} follows Back`).toBeTruthy();
  return back;
}

test('the ready map screen has one Back, the first control after its heading', async () => {
  loadLayout.mockResolvedValue(STUB);
  open(storeWith(async () => records));
  await waitFor(() => expect(mapGroup()).not.toBeNull(), { timeout: 5000 });
  expect(screen.getAllByRole('radio').length).toBeGreaterThan(0);
  backIsFirst();
});

test('the map screen has one Back, at its top, while the map loads', async () => {
  loadLayout.mockReturnValue(new Promise<MapLayout>(() => {}));
  open(storeWith(async () => records));
  expect(screen.getAllByRole('button')).toHaveLength(1);
  expect(screen.getByRole('heading', { name: MAP_HEADING }).compareDocumentPosition(screen.getByRole('button', { name: 'Back' })) & FOLLOWS).toBeTruthy();
});

test('the map screen has one Back, before Try again, when the map cannot be read', async () => {
  loadLayout.mockRejectedValue(new Error('offline'));
  open(storeWith(async () => records));
  await expectFailed();
  const back = backIsFirst();
  expect(back.compareDocumentPosition(screen.getByRole('button', { name: 'Try again' })) & FOLLOWS).toBeTruthy();
});

// ---- The panel, opened from the map (Task 5)-------------------------------------------------------------------------------

const stubHabit = (id: string, name: string, layer: 'expert' | 'universal', moves: string[] = []) => ({
  id, kind: 'habit', name, layer, tier: 1, depth: 'teaching',
  links: { comes_after: [], works_with: [], general_moves: moves.map((card) => ({ card, adds: `What ${id} adds`, reviewed: true })) },
  provenance: { origin: 'expert_work', reviewed: true },
});
const PANEL_STUB = layoutMap([
  stubHabit('stub-e', 'Stub expert habit', 'expert', ['stub-u']),
  stubHabit('stub-u', 'Stub general move', 'universal'),
  stubHabit('stub-x', 'Stub other habit', 'expert'),
  { id: 'stub-t', kind: 'topic', name: 'Stub terms', links: { works_with: ['stub-e', 'stub-x'] }, provenance: { origin: 'research', reviewed: true } },
]);
const nodeOf = (id: string) => document.querySelector<SVGGElement>(`[data-node="${id}"]`)!;
/** Focus an element as a test step, through an async act (HabitMap.test.tsx's pattern). */
const focusOn = (el: Element) =>
  act(async () => {
    (el as HTMLElement).focus();
  });
const MAP = { timeout: 5000 };
// jsdom has no scrollIntoView: these tests give one that records what was scrolled, and take it away again after each.
const realScroll = Element.prototype.scrollIntoView;
afterEach(() => {
  Element.prototype.scrollIntoView = realScroll;
});

async function mapWithPanel() {
  loadLayout.mockResolvedValue(PANEL_STUB);
  const scrolled: Element[] = [];
  // A place on the drawing is scrolled by its shape (Firefox scrolls nothing for an SVG group): recorded as the place it belongs to.
  Element.prototype.scrollIntoView = vi.fn(function (this: Element) {
    scrolled.push(this.closest('[data-node]') ?? this);
  });
  open(storeWith(async () => []), PANEL_STUB);
  await waitFor(() => expect(mapGroup()).not.toBeNull(), MAP);
  return { user: userEvent.setup({ delay: null }), scrolled };
}

test('Escape returns focus to the node it was opened from', async () => {
  const { user, scrolled } = await mapWithPanel();
  await focusOn(nodeOf('stub-x'));
  await user.keyboard('{Enter}');
  const d = await screen.findByRole('dialog', { name: 'Stub other habit' });
  expect(d).toContainElement(document.activeElement as HTMLElement);
  scrolled.length = 0;
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(nodeOf('stub-x')).toHaveFocus();
  expect(nodeOf('stub-x')).toHaveAttribute('tabindex', '0');
  expect(scrolled).toContain(nodeOf('stub-x'));

  // Close (M28) does the same, from a click on the node.
  await user.click(nodeOf('stub-e'));
  await screen.findByRole('dialog', { name: 'Stub expert habit' });
  await user.click(screen.getByRole('button', { name: PANEL_CLOSE }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(nodeOf('stub-e')).toHaveFocus();
  expect(nodeOf('stub-e')).toHaveAttribute('tabindex', '0');
});

test('a link in the panel moves the panel and the map to that node, and Escape returns there', async () => {
  const { user } = await mapWithPanel();
  await focusOn(nodeOf('stub-e'));
  await user.keyboard('{Enter}');
  const d = await screen.findByRole('dialog', { name: 'Stub expert habit' });
  await user.click(within(screen.getByRole('list', { name: PANEL_BUILDS_ON })).getByRole('button', { name: 'Stub general move' }));
  const moved = await screen.findByRole('dialog', { name: 'Stub general move' });
  expect(d).not.toBeInTheDocument();
  expect(moved).toContainElement(document.activeElement as HTMLElement);
  expect(nodeOf('stub-u')).toHaveAttribute('tabindex', '0');
  await user.keyboard('{Escape}');
  expect(nodeOf('stub-u')).toHaveFocus();
});

test("a topic's lines are drawn while its panel is open", async () => {
  const { user } = await mapWithPanel();
  await user.click(screen.getByRole('button', { name: TOPIC_NODE_LABEL('Stub terms') }));
  const d = await screen.findByRole('dialog', { name: 'Stub terms' });
  expect(d).toContainElement(document.activeElement as HTMLElement);
  const lines = [...document.querySelectorAll('[data-topic-line]')].map((l) => l.getAttribute('data-to'));
  expect(lines.sort()).toEqual(['stub-e', 'stub-x']);
  expect(within(screen.getByRole('list', { name: TOPIC_PANEL_HABITS })).getAllByRole('button')).toHaveLength(2);
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: TOPIC_NODE_LABEL('Stub terms') })).toHaveFocus();
});

test('a link to a place the filter hides shows every place again, draws it, and Escape returns focus to it', async () => {
  const { user, scrolled } = await mapWithPanel();
  // The expert's-work filter hides the topic (its origin is research).
  await user.click(screen.getByRole('radio', { name: FILTER_EXPERT }));
  expect(document.querySelector('[data-node="stub-t"]')).toBeNull();
  await user.click(nodeOf('stub-e'));
  await screen.findByRole('dialog', { name: 'Stub expert habit' });
  scrolled.length = 0;
  await user.click(within(screen.getByRole('list', { name: PANEL_TOPIC_CARDS })).getByRole('button', { name: 'Stub terms' }));
  const d = await screen.findByRole('dialog', { name: 'Stub terms' });
  expect(d).toContainElement(document.activeElement as HTMLElement);
  // The place is drawn, the filter is All, and the place was brought into view.
  expect(nodeOf('stub-t')).not.toBeNull();
  expect(screen.getByRole('radio', { name: FILTER_ALL })).toBeChecked();
  expect(nodeOf('stub-t')).toHaveAttribute('tabindex', '0');
  expect(scrolled).toContain(nodeOf('stub-t'));
  await user.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(nodeOf('stub-t')).toHaveFocus();
});

test('a place with no name opens no panel, so no dialog is ever left without its name', async () => {
  const NAMELESS = layoutMap([stubHabit('stub-e', 'Stub expert habit', 'expert'), stubHabit('stub-n', '', 'expert')]);
  loadLayout.mockResolvedValue(NAMELESS);
  open(storeWith(async () => []), NAMELESS);
  await waitFor(() => expect(mapGroup()).not.toBeNull(), MAP);
  const user = userEvent.setup({ delay: null });
  await focusOn(nodeOf('stub-n'));
  await user.keyboard('{Enter}');
  await user.click(nodeOf('stub-n'));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(nodeOf('stub-n')).toHaveFocus();
  // A named place beside it still opens.
  await user.click(nodeOf('stub-e'));
  expect(await screen.findByRole('dialog', { name: 'Stub expert habit' })).toBeInTheDocument();
});

test('in the list, Escape returns focus to the card the panel was opened from', async () => {
  const { user } = await mapWithPanel();
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  const list = screen.getByTestId('map-list');
  await user.click(within(list).getByRole('button', { name: `Stub other habit, ${NOT_MET_YET}` }));
  await screen.findByRole('dialog', { name: 'Stub other habit' });
  await user.keyboard('{Escape}');
  expect(within(screen.getByTestId('map-list')).getByRole('button', { name: `Stub other habit, ${NOT_MET_YET}` })).toHaveFocus();
});
