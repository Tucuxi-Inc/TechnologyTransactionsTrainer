// What the mentor did (M3 Task 9): the replay of a session's chain, in order, with the reasons its plan recorded, on the map with
// the chain numbered; the read-back's names opening the map once a session is done. The frozen test content only (its layout
// comes through the build's own `virtual:ttt-map`): no real card id is named.
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { catalogOf } from '@/content/catalog';
import { ScriptedProvider } from '@/provider/scripted';
import { at, freshStore, store } from '@/ui/session/session-test-kit';
import { SessionView } from '@/ui/session/SessionView';
import type { MapLayout } from '@/content/map-layout';
import type { Scenario } from '@/content/schema';
import { ownAt, ownScenario, TARGETS } from '@/engine/own/own-test-kit';
import { REASON, type Target } from '@/engine/picker';
import { startSession as begin, type SessionState } from '@/engine/session';
import { testContent } from '@/test-content';
import { FILTER_AI, FILTER_ALL, REPLAY_BEFORE_ANY, REPLAY_HEADING, REPLAY_LEAD, REPLAY_LINK, REPLAY_NO_PLAN, REPLAY_OWN, VIEW_LIST, VIEW_MAP } from '@/ui/copy-batch-5';
import { MAP_FAILED } from '@/ui/copy-batch-7';
import { content as writtenContent, finishedOn, written } from '@/ui/finished/finished-test-kit';
import { ReadBack } from '@/ui/session/ReadBack';
import { loadLayout } from './load-layout';
import { Replay, ReplayScreen } from './Replay';

/**
 * A session as a replay is opened on (from Reflect, or a finished view): every point done, so every step's habit is named. A replay
 * shows only named steps (live.ts `namedSteps`); a session mid-point is the guard's own test below.
 */
const startSession = (...a: Parameters<typeof begin>): SessionState => {
  const st = begin(...a);
  return { ...st, points: st.points.map((p) => ({ ...p, done: true })) };
};

const LOAD = { timeout: 5000 };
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

const seed = () => testContent().scenario('friday-signature');
const nameOf = (habit: string) => testContent().habit(habit).name;
const planOf = (s: Scenario, reasons: (string | undefined)[]): Target[] =>
  s.points.flatMap((p, i) => (reasons[i] === undefined ? [] : [{ habit: p.habit, criterion: p.target, reason: reasons[i]! }]));

let layout: MapLayout;
beforeAll(async () => {
  layout = await loadLayout();
});

function draw(scenario: Scenario | null, session: SessionState | null) {
  const onOpen = vi.fn();
  const view = render(<Replay layout={layout} scenario={scenario} session={session} onOpen={onOpen} />);
  return { onOpen, user: userEvent.setup({ delay: null }), ...view };
}
const steps = () => within(screen.getByRole('list', { name: REPLAY_LEAD })).getAllByRole('listitem');
const nodeEl = (id: string) => document.querySelector<SVGGElement>(`[data-node="${id}"]`);
const animated = () => [...document.querySelectorAll('[data-animate]')];

test('the replay lists the chain in order with each recorded reason', async () => {
  const s = seed();
  const reasons = [REASON.fresh, REASON.linked, REASON.closes];
  draw(s, startSession(s, 'guided', 1, 'sess', planOf(s, reasons)));
  expect(screen.getByRole('heading', { level: 2, name: REPLAY_HEADING })).toHaveFocus();
  expect(screen.getByText(REPLAY_LEAD)).toBeInTheDocument();
  // In the scenario's order (its names sort otherwise), each with its number and its reason as the picker wrote it.
  const items = steps();
  expect(items.map((li) => within(li).getByRole('button').textContent)).toEqual(s.points.map((p) => nameOf(p.habit)));
  items.forEach((li, i) => {
    expect(li).toHaveTextContent(`${i + 1}`);
    expect(within(li).getByText(reasons[i])).toBeInTheDocument();
  });
  expect(screen.queryByText(REPLAY_NO_PLAN)).toBeNull();
  expect(screen.queryByText(REPLAY_OWN)).toBeNull();
  // On the map, the chain and only the chain is numbered, each with its order.
  s.points.forEach((p, i) => {
    const node = nodeEl(p.habit)!;
    expect(node.getAttribute('data-order')).toBe(String(i + 1));
    expect(node.querySelector('[data-order-badge]')?.textContent).toBe(String(i + 1));
  });
  const chain = new Set(s.points.map((p) => p.habit));
  for (const n of layout.nodes.filter((n) => !chain.has(n.id))) expect(nodeEl(n.id)!.querySelector('[data-order-badge]')).toBeNull();
});

// I1's guard on the replay: no screen opens one on a session mid-point today (Reflect and the finished views, where every point is
// done), but given one it lists, numbers and marks only the steps whose habit the session has named.
test('a replay given a session mid-point shows only the steps whose habit is named', () => {
  const s = seed();
  const mid = begin(s, 'guided', 1, 'sess', planOf(s, [REASON.fresh, REASON.linked, REASON.closes]));
  draw(s, { ...mid, stage: 'analyse', current: 1, points: mid.points.map((p, i) => (i === 0 ? { ...p, done: true } : p)) });
  expect(steps().map((li) => within(li).getByRole('button').textContent)).toEqual([nameOf(s.points[0].habit)]);
  expect(nodeEl(s.points[0].habit)!.getAttribute('data-order')).toBe('1');
  for (const p of s.points.slice(1)) {
    expect(nodeEl(p.habit)!.getAttribute('data-order')).toBeNull();
    expect(screen.queryByText(REASON.linked)).toBeNull();
  }
});

test('a session with no plan shows the chain and the no-reason line', () => {
  const s = seed();
  draw(s, startSession(s, 'guided', 1, 'sess'));
  expect(steps().map((li) => within(li).getByRole('button').textContent)).toEqual(s.points.map((p) => nameOf(p.habit)));
  // Once for the session, never per step.
  expect(screen.getAllByText(REPLAY_NO_PLAN)).toHaveLength(1);
  for (const li of steps()) expect(li.textContent).not.toContain(REPLAY_NO_PLAN);
  for (const r of Object.values(REASON)) expect(screen.queryByText(r)).toBeNull();
});

test('a plan with a reason for some steps only: those without show none, and the no-reason line does not show', () => {
  const s = seed();
  draw(s, startSession(s, 'guided', 1, 'sess', planOf(s, [undefined, REASON.linked, undefined])));
  const items = steps();
  expect(items[1]).toHaveTextContent(REASON.linked);
  for (const i of [0, 2]) expect(items[i].textContent).toBe(`${i + 1}${nameOf(s.points[i].habit)}`);
  expect(screen.queryByText(REPLAY_NO_PLAN)).toBeNull();
});

test("an own session's reasons are labelled as written by an AI model", () => {
  const own = ownScenario();
  const why = TARGETS.map((t, i) => ({ ...t, reason: `Your text names a step ${i + 1} worth taking.` }));
  draw(own, { ...ownAt('reflect', own), plan: why });
  expect(screen.getAllByText(REPLAY_OWN)).toHaveLength(1);
  own.points.forEach((p, i) => expect(steps()[i]).toHaveTextContent(why.find((t) => t.habit === p.habit)!.reason));
  // A written scenario's reasons are the picker's, and carry no such label.
  cleanup();
  const s = seed();
  draw(s, startSession(s, 'guided', 1, 'sess', planOf(s, [REASON.seed, REASON.seed, REASON.seed])));
  expect(screen.queryByText(REPLAY_OWN)).toBeNull();
});

test('an own session with no reason recorded shows the no-reason line once, and not the AI-model line', () => {
  const own = ownScenario();
  for (const session of [{ ...ownAt('reflect', own), plan: undefined }, { ...ownAt('reflect', own), plan: TARGETS.map((t) => ({ ...t, reason: '   ' })) }]) {
    draw(own, session);
    expect(steps()).toHaveLength(own.points.length);
    expect(screen.getAllByText(REPLAY_NO_PLAN)).toHaveLength(1);
    expect(screen.queryByText(REPLAY_OWN)).toBeNull();
    cleanup();
  }
});

test("each step's list number is its order in the chain", () => {
  const s = seed();
  draw(s, startSession(s, 'guided', 1, 'sess'));
  expect(steps().map((li) => li.getAttribute('value'))).toEqual(s.points.map((_, i) => String(i + 1)));
});

test('changing the view or the filter during the opening ends the arrival: it never plays again', async () => {
  const s = seed();
  const session = startSession(s, 'guided', 1, 'sess');
  for (const change of ['view', 'filter'] as const) {
    const { user } = draw(s, session);
    expect(animated().length).toBe(s.points.length);
    if (change === 'view') {
      await user.click(screen.getByRole('button', { name: VIEW_LIST }));
      await user.click(screen.getByRole('button', { name: VIEW_MAP }));
    } else {
      await user.click(screen.getByRole('radio', { name: FILTER_AI }));
      await user.click(screen.getByRole('radio', { name: FILTER_ALL }));
    }
    // The chain is drawn again, numbered, and nothing pops.
    for (const p of s.points) expect(nodeEl(p.habit)!.querySelector('[data-order-badge]')).not.toBeNull();
    expect(animated()).toEqual([]);
    cleanup();
  }
});

test('the chain is animated once in order as the replay opens, and a re-render never plays it again', () => {
  const s = seed();
  const session = startSession(s, 'guided', 1, 'sess');
  const { rerender, onOpen } = draw(s, session);
  // Each numbered place pops in turn: later in the chain, later to start.
  const delays = s.points.map((p) => parseFloat(nodeEl(p.habit)!.querySelector<SVGGElement>('[data-animate]')!.style.animationDelay));
  expect(delays).toEqual([...delays].sort((a, b) => a - b));
  expect(new Set(delays).size).toBe(delays.length);
  // Once the last has played, nothing is animated any more, and drawing the replay again does not bring it back.
  // As StageRail.test.tsx sends it: jsdom has no AnimationEvent, so React listens for the prefixed name there.
  const last = nodeEl(s.points[s.points.length - 1].habit)!.querySelector('[data-animate]')!;
  act(() => {
    fireEvent.animationEnd(last);
    fireEvent(last, new Event('webkitAnimationEnd', { bubbles: true }));
  });
  expect(animated()).toEqual([]);
  rerender(<Replay layout={layout} scenario={s} session={{ ...session }} onOpen={onOpen} />);
  expect(animated()).toEqual([]);
});

test('under reduced motion nothing animates', () => {
  media({ reduce: true });
  const s = seed();
  draw(s, startSession(s, 'guided', 1, 'sess'));
  // The chain is still numbered, at once.
  for (const p of s.points) expect(nodeEl(p.habit)!.querySelector('[data-order-badge]')).not.toBeNull();
  expect(animated()).toEqual([]);
  expect([...document.querySelectorAll<HTMLElement>('[style]')].filter((el) => el.style.animationDelay !== '')).toEqual([]);
});

test('with no session it says what it will show', () => {
  draw(null, null);
  expect(screen.getByRole('heading', { level: 2, name: REPLAY_HEADING })).toHaveFocus();
  expect(screen.getByText(REPLAY_BEFORE_ANY)).toBeInTheDocument();
  expect(screen.queryByText(REPLAY_LEAD)).toBeNull();
  expect(screen.queryByText(REPLAY_NO_PLAN)).toBeNull();
  expect(screen.queryByRole('list', { name: REPLAY_LEAD })).toBeNull();
  // The map is shown, with nothing on it numbered.
  expect(screen.getByRole('group', { name: /^Habit map:/ })).toBeInTheDocument();
  expect(document.querySelectorAll('[data-order], [data-order-badge]')).toHaveLength(0);
  expect(animated()).toEqual([]);
});

test('the replay can be read by a screen reader as an ordered list', async () => {
  const s = seed();
  const { onOpen, user } = draw(s, startSession(s, 'guided', 1, 'sess', planOf(s, [REASON.fresh, REASON.linked, REASON.closes])));
  const list = screen.getByRole('list', { name: REPLAY_LEAD });
  expect(list.tagName).toBe('OL');
  // The number drawn beside each step is hidden from a screen reader, which reads the list's own order.
  for (const li of steps()) expect(li.querySelector('[data-step-number]')?.getAttribute('aria-hidden')).toBe('true');
  // Each step is a control named by its habit that opens the map at it, from the keyboard.
  const second = within(steps()[1]).getByRole('button', { name: nameOf(s.points[1].habit) });
  await focusOn(second);
  await user.keyboard('{Enter}');
  // Told it was the list, so a page returning here can give focus back to this button (its data-step-habit).
  expect(onOpen).toHaveBeenCalledWith(s.points[1].habit, 'list');
  expect(second.getAttribute('data-step-habit')).toBe(s.points[1].habit);
  // The map's numbered places say their number too, and open the map at their habit.
  const node = nodeEl(s.points[2].habit)!;
  expect(node.getAttribute('aria-label')).toBe(`3. ${nameOf(s.points[2].habit)}`);
  await user.click(node);
  expect(onOpen).toHaveBeenLastCalledWith(s.points[2].habit, 'map');
});

test('a layout that cannot be read shows M84 with Try again and Back, and Try again draws the replay', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const s = seed();
  const onBack = vi.fn();
  let fail = true;
  const load = vi.fn(async () => {
    if (fail) throw new Error('offline');
    return layout;
  });
  render(<ReplayScreen scenario={s} session={startSession(s, 'guided', 1, 'sess')} onOpen={() => {}} onBack={onBack} load={load} />);
  expect(await screen.findByRole('alert', {}, LOAD)).toHaveTextContent(MAP_FAILED);
  expect(screen.queryByRole('group', { name: /^Habit map:/ })).toBeNull();
  const user = userEvent.setup({ delay: null });
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(onBack).toHaveBeenCalledTimes(1);
  fail = false;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  expect(await screen.findByRole('group', { name: /^Habit map:/ }, LOAD)).toBeInTheDocument();
  expect(screen.getByRole('list', { name: REPLAY_LEAD })).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(onBack).toHaveBeenCalledTimes(2);
});

// The lead's walk, 2026-11-27: the replay screen's Back is at its top, the one first control after the heading, in every state.
const FOLLOWS = Node.DOCUMENT_POSITION_FOLLOWING;
function backIsFirst() {
  const backs = screen.getAllByRole('button', { name: 'Back' });
  expect(backs).toHaveLength(1);
  const back = backs[0]!;
  const heading = screen.getByRole('heading', { name: REPLAY_HEADING });
  expect(heading.compareDocumentPosition(back) & FOLLOWS).toBeTruthy();
  // Every other control on the screen (its steps, Try again, the map's own) comes after Back, in DOM order and so in tab order.
  const others = Array.from(document.body.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"])')).filter((e) => e !== back);
  expect(others.length).toBeGreaterThan(0);
  for (const e of others) expect(back.compareDocumentPosition(e) & FOLLOWS, `${e.textContent} follows Back`).toBeTruthy();
  return back;
}
function drawScreen(load: () => Promise<MapLayout>) {
  const s = seed();
  return render(<ReplayScreen scenario={s} session={startSession(s, 'guided', 1, 'sess')} onOpen={() => {}} onBack={() => {}} load={load} />);
}

test('the replay screen has one Back, before every control of the replay, once it is ready', async () => {
  drawScreen(async () => layout);
  expect(await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD)).toBeInTheDocument();
  expect(screen.getAllByRole('button').length).toBeGreaterThan(1);
  backIsFirst();
});

test('the replay screen has one Back, at its top, while the layout loads', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  drawScreen(() => new Promise<MapLayout>(() => {}));
  expect(screen.getAllByRole('button')).toHaveLength(1);
  const back = screen.getByRole('button', { name: 'Back' });
  expect(screen.getByRole('heading', { name: REPLAY_HEADING }).compareDocumentPosition(back) & FOLLOWS).toBeTruthy();
});

test('the replay screen has one Back, before Try again, when the layout cannot be read', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  drawScreen(async () => {
    throw new Error('offline');
  });
  await screen.findByRole('alert', {}, LOAD);
  const back = backIsFirst();
  const retry = screen.getByRole('button', { name: 'Try again' });
  expect(back.compareDocumentPosition(retry) & FOLLOWS).toBeTruthy();
});

test('Back focused while the layout loads keeps focus once the replay is ready', async () => {
  let arrive: (l: MapLayout) => void = () => {};
  drawScreen(() => new Promise<MapLayout>((res) => (arrive = res)));
  const loadingBack = screen.getByRole('button', { name: 'Back' });
  await focusOn(loadingBack);
  expect(loadingBack).toHaveFocus();
  await act(async () => arrive(layout));
  await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD);
  expect(screen.getByRole('button', { name: 'Back' })).toHaveFocus();
  expect(document.activeElement).not.toBe(document.body);
});

test('without Back focused while the layout loads, the ready replay takes focus at its heading and nothing is stolen', async () => {
  let arrive: (l: MapLayout) => void = () => {};
  drawScreen(() => new Promise<MapLayout>((res) => (arrive = res)));
  await act(async () => arrive(layout));
  await screen.findByRole('list', { name: REPLAY_LEAD }, LOAD);
  expect(screen.getByRole('heading', { name: REPLAY_HEADING })).toHaveFocus();
});

test("Reflect shows M54, which opens the replay on this session's scenario and state", async () => {
  await freshStore();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const state: SessionState = { ...at('reflect', 'guided', 'reflect-r'), narrative: 'The session, told.' };
  await store.saveSession(state);
  const onReplay = vi.fn();
  render(<SessionView store={store} catalog={catalogOf(testContent())} provider={new ScriptedProvider([])} sessionId={state.id} onReplay={onReplay} />);
  const link = await screen.findByRole('button', { name: REPLAY_LINK }, LOAD);
  const user = userEvent.setup({ delay: null });
  await focusOn(link);
  await user.keyboard('{Enter}');
  expect(onReplay).toHaveBeenCalledTimes(1);
  const [scenario, given] = onReplay.mock.calls[0] as [Scenario, SessionState];
  expect(scenario.id).toBe(state.scenarioId);
  expect(given.id).toBe(state.id);
  // Without a way to open it, Reflect draws no link.
  cleanup();
  render(<SessionView store={store} catalog={catalogOf(testContent())} provider={new ScriptedProvider([])} sessionId={state.id} />);
  await screen.findByRole('table', { name: 'Your session, read back' }, LOAD);
  expect(screen.queryByRole('button', { name: REPLAY_LINK })).toBeNull();
});

test('a habit\'s name in "What moved on your map" opens the map at it, after the session is done', async () => {
  const w = written();
  const c = writtenContent();
  const { session, records } = finishedOn(w, 'done-1', 1000);
  const onOpenHabit = vi.fn();
  const moved = () => screen.getByRole('list', { name: 'What moved on your map' });
  // Before the session is done (Reflect), the names are text, even with a way to open the map.
  const { rerender } = render(<ReadBack state={{ ...session, stage: 'reflect' }} content={c} records={records} streaming="" onOpenHabit={onOpenHabit} />);
  await waitFor(() => expect(moved()).toBeInTheDocument());
  expect(within(moved()).queryAllByRole('button')).toEqual([]);
  // Done: each name opens the map at its habit.
  rerender(<ReadBack state={session} content={c} records={records} streaming="" onOpenHabit={onOpenHabit} />);
  const first = session.map![0];
  const button = within(moved()).getByRole('button', { name: nameOf(first.habit) });
  const user = userEvent.setup({ delay: null });
  await focusOn(button);
  await user.keyboard('{Enter}');
  expect(onOpenHabit).toHaveBeenCalledWith(first.habit);
  // With no way to open the map, done or not, the names stay text.
  rerender(<ReadBack state={session} content={c} records={records} streaming="" />);
  expect(within(moved()).queryAllByRole('button')).toEqual([]);
});
