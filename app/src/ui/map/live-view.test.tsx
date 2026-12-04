// The live layer in a session and in its replay (M3 Task 18), on the frozen test content: the live view the learner opens from the
// stage rail (M90), which sends nothing, stores nothing and asks no provider, and the replay's steps (M93 to M97), which play one
// step every 1.6 s only where motion is welcome and the 3D view can draw. jsdom has no WebGL: the live view opens on the flat map
// with the chain numbered and M92, unless a test stands in for the 3D view.
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import type { MapLayout } from '@/content/map-layout';
import { catalogOf } from '@/content/catalog';
import { startSession as begin, type SessionState } from '@/engine/session';
import type { Target } from '@/engine/picker';
import { ScriptedProvider, ScriptGates } from '@/provider/scripted';
import { testContent } from '@/test-content';
import { LIVE_CLOSE, LIVE_NOW, LIVE_OPEN, REPLAY_NEXT, REPLAY_PAUSE, REPLAY_PLAY, REPLAY_PREVIOUS, REPLAY_STEP_OF } from '@/ui/copy-batch-8';
import { at, content, freshStore, MISS, mount, read, s, send, store } from '@/ui/session/session-test-kit';
import { VIEW_LIST, VIEW_MAP } from '@/ui/copy-batch-5';
import { SessionView } from '@/ui/session/SessionView';
import { loadLayout } from './load-layout';
import type { LiveLayer } from './live';
import { PLAY_STEP_MS, Replay } from './Replay';
import { forgetView } from './use-3d';
import { reopenCoachMarks } from '@/ui/CoachMark';

// The 3D view, stood in for where a test gives WebGL: it records the live layer it is given.
const stand = vi.hoisted(() => ({ live: [] as LiveLayer[] }));
vi.mock('./Map3D', () => ({
  default: function Stand(p: { live: LiveLayer }) {
    stand.live.push(p.live);
    return <div data-testid="map-3d" />;
  },
}));

const WIDE = '(min-width: 48rem)';
const MOTION = '(prefers-reduced-motion: reduce)';
const SIDE_Q = '(min-width: 80rem)';
/** `wide`: md and up; `side`: xl and up (where the live view stands beside the stage), by default as wide. */
const screenNow = { wide: true, reduced: false, side: true, listeners: new Set<() => void>() };
function media(wide: boolean, reduced = false, side = wide) {
  Object.assign(screenNow, { wide, reduced, side });
  screenNow.listeners.clear();
  window.matchMedia = ((q: string) => ({
    get matches() {
      return q === WIDE ? screenNow.wide : q === SIDE_Q ? screenNow.side : q === MOTION ? screenNow.reduced : false;
    },
    media: q,
    addEventListener: (_: string, f: () => void) => q === SIDE_Q && screenNow.listeners.add(f),
    removeEventListener: (_: string, f: () => void) => screenNow.listeners.delete(f),
  })) as unknown as typeof window.matchMedia;
}
/** The window crosses xl: the query's change event, as a browser sends it. */
const crossXl = (side: boolean) =>
  act(async () => {
    screenNow.side = side;
    for (const f of [...screenNow.listeners]) f();
  });
/** Every control a learner could reach outside the live view, and whether each is behind something inert. */
const behind = () =>
  [...document.querySelectorAll<HTMLElement>('button, textarea, input, a[href], [tabindex]')]
    .filter((el) => !el.closest('[data-live-view]'))
    .map((el) => ({ el, inert: el.closest('[inert]') !== null }));
function webgl() {
  vi.stubGlobal('WebGLRenderingContext', function WebGLRenderingContext() {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === 'webgl2' ? { getExtension: () => null } : null) as unknown as HTMLCanvasElement['getContext']);
}
/** A session as a replay is opened on (from Reflect, or a finished view): every point done, so every step's habit is named. */
const startSession = (...a: Parameters<typeof begin>): SessionState => {
  const st = begin(...a);
  return { ...st, points: st.points.map((p) => ({ ...p, done: true })) };
};
const realMatchMedia = window.matchMedia;
let layout: MapLayout;
beforeAll(async () => {
  layout = await loadLayout();
});
beforeEach(async () => {
  media(true);
  stand.live = [];
  await freshStore();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.matchMedia = realMatchMedia;
  forgetView();
});

/** Every write the store can make, watched from now on. */
function watchWrites() {
  const writes: string[] = [];
  let watched = 0;
  for (const [name, f] of Object.entries(store)) {
    if (typeof f !== 'function' || !/^(save|delete|put|import|erase|set|add|remove|clear|mark)/.test(name)) continue;
    vi.spyOn(store as unknown as Record<string, (...a: unknown[]) => unknown>, name).mockImplementation((...a: unknown[]) => {
      writes.push(name);
      return (f as (...a: unknown[]) => unknown).apply(store, a);
    });
    watched++;
  }
  // Never pass by watching nothing: the session's own save is among them.
  expect(watched).toBeGreaterThan(3);
  expect(vi.isMockFunction(store.saveSession)).toBe(true);
  return writes;
}
const control = () => screen.getByRole('button', { name: LIVE_OPEN });
const view = () => screen.queryByRole('complementary', { name: LIVE_OPEN });

describe('the live view in a session', () => {
  test('the live view sends nothing, stores nothing and asks no provider', async () => {
    const { provider, user } = await mount(at('analyse'));
    const calls = provider.calls.length;
    const writes = watchWrites();
    const fetches = vi.spyOn(globalThis, 'fetch');
    await user.click(control());
    const sheet = await screen.findByRole('complementary', { name: LIVE_OPEN });
    // No WebGL here: the flat map. Before the first answer nothing of the current point is marked (see the naming tests below).
    await waitFor(() => expect(sheet.querySelector('[data-node]')).not.toBeNull(), { timeout: 5000 });
    await user.click(within(sheet).getByRole('button', { name: LIVE_CLOSE }));
    await user.click(control());
    const again = await screen.findByRole('complementary', { name: LIVE_OPEN });
    await waitFor(() => expect(again.querySelector('[data-node]')).not.toBeNull(), { timeout: 5000 });
    expect(provider.calls.length).toBe(calls);
    expect(writes).toEqual([]);
    expect(fetches).not.toHaveBeenCalled();
  });

  test('the live view is closed when a session starts, and opening it never takes focus from the stage', async () => {
    const { user, view: v } = await mount(at('analyse'));
    expect(view()).toBeNull();
    expect(control()).toHaveAttribute('aria-expanded', 'false');
    await user.click(control());
    await screen.findByRole('complementary', { name: LIVE_OPEN });
    // From md it stands beside the stage, and focus stays on its control.
    expect(document.activeElement).toBe(control());
    expect(control()).toHaveAttribute('aria-expanded', 'true');
    // Another session: the view is closed.
    await store.saveSession(at('analyse', 'guided', 'other'));
    v.rerender(<SessionView store={store} catalog={catalogOf(content)} provider={new ScriptedProvider([])} sessionId="other" onExit={() => {}} />);
    await waitFor(() => expect(view()).toBeNull());
    cleanup();
    await mount(at('analyse', 'guided', 'third'));
    expect(view()).toBeNull();
  });

  test.each([
    ['below md', false],
    ['from md to xl', true],
  ])('%s the live view covers the stage, its close takes focus, and closing it returns focus to its control', async (_, md) => {
    media(md, false, false);
    const { user } = await mount(at('analyse'));
    await user.click(control());
    const sheet = await screen.findByRole('complementary', { name: LIVE_OPEN });
    expect(sheet.className).toMatch(/\bfixed\b/);
    expect(sheet.className).toMatch(/\binset-0\b/);
    const close = within(sheet).getByRole('button', { name: LIVE_CLOSE });
    expect(document.activeElement).toBe(close);
    await user.keyboard('{Escape}');
    expect(view()).toBeNull();
    expect(document.activeElement).toBe(control());
    await user.click(control());
    await user.click(within(await screen.findByRole('complementary', { name: LIVE_OPEN })).getByRole('button', { name: LIVE_CLOSE }));
    expect(document.activeElement).toBe(control());
  });

  test('while the overlay is open everything behind it is inert, and all of it is live again once it closes', async () => {
    media(true, false, false);
    const { user } = await mount(at('analyse'));
    // The stage's help coach mark (its Got it) opens only once the settings are read, after the screen is up: on a loaded run it
    // could arrive after the count below was taken. On a fresh store it is unseen, so it comes: wait for it, then count.
    await screen.findByRole('note', {}, { timeout: 5000 });
    const before = behind();
    expect(before.length).toBeGreaterThan(5);
    expect(before.filter((b) => b.inert)).toEqual([]);
    await user.click(control());
    const sheet = await screen.findByRole('complementary', { name: LIVE_OPEN });
    // Nothing behind the overlay can take focus or a click (inert), its control and the answer box among them; inside, nothing is.
    const now = behind();
    expect(now.length).toBe(before.length);
    expect(now.filter((b) => !b.inert).map((b) => b.el.outerHTML.slice(0, 80))).toEqual([]);
    expect(control().closest('[inert]')).not.toBeNull();
    expect(screen.getByRole('textbox', { name: 'Your answer', hidden: true }).closest('[inert]')).not.toBeNull();
    expect(sheet.closest('[inert]')).toBeNull();
    expect(within(sheet).getByRole('button', { name: LIVE_CLOSE }).closest('[inert]')).toBeNull();
    await user.click(within(sheet).getByRole('button', { name: LIVE_CLOSE }));
    expect(view()).toBeNull();
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    expect(document.activeElement).toBe(control());
  });

  test('a control that appears behind the open overlay (the help coach mark, reopened) is inert too', async () => {
    media(true, false, false);
    const { user } = await mount(at('analyse'));
    const note = await screen.findByRole('note', {}, { timeout: 5000 });
    await user.click(within(note).getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(screen.queryByRole('note')).toBeNull());
    await user.click(control());
    await screen.findByRole('complementary', { name: LIVE_OPEN });
    await act(async () => reopenCoachMarks(store, ['session-help']));
    const late = await screen.findByRole('note', { hidden: true }, { timeout: 5000 });
    expect(late.closest('[inert]')).not.toBeNull();
    expect(behind().filter((b) => !b.inert).map((b) => b.el.outerHTML.slice(0, 80))).toEqual([]);
  });

  test('from xl the side sheet leaves the stage live', async () => {
    media(true, false, true);
    const { user } = await mount(at('analyse'));
    await user.click(control());
    await screen.findByRole('complementary', { name: LIVE_OPEN });
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    expect(document.activeElement).toBe(control());
  });

  test('the view follows the width across xl while it is open: an overlay takes focus and makes the stage inert, a side sheet gives it back', async () => {
    media(true, false, true);
    const { user } = await mount(at('analyse'));
    await user.click(control());
    const sheet = await screen.findByRole('complementary', { name: LIVE_OPEN });
    expect(sheet).toHaveAttribute('data-live-mode', 'side');
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    // Narrowed below xl: an overlay, the stage inert, focus on M91.
    await crossXl(false);
    expect(sheet).toHaveAttribute('data-live-mode', 'overlay');
    expect(control().closest('[inert]')).not.toBeNull();
    expect(document.activeElement).toBe(within(sheet).getByRole('button', { name: LIVE_CLOSE }));
    // Widened again: a side sheet, nothing inert.
    await crossXl(true);
    expect(sheet).toHaveAttribute('data-live-mode', 'side');
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    await crossXl(false);
    await user.keyboard('{Escape}');
    expect(view()).toBeNull();
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);
    expect(document.activeElement).toBe(control());
  });

  test('with the 3D view the live view gives it the session\'s live layer, and follows the stage as it is shown', async () => {
    webgl();
    const { user } = await mount(at('analyse'));
    await user.click(control());
    await screen.findByTestId('map-3d', undefined, { timeout: 5000 });
    // Before the first answer: nothing active, nothing linked.
    const last = stand.live.at(-1)!;
    expect(Object.fromEntries(last.nodes)).toEqual({});
    expect(last.links.size).toBe(0);
    // M92 is the flat view's: the 3D graph names the active habit itself, once it is named.
    expect(screen.queryByText(LIVE_NOW(content.habit(s.points[0].habit).name))).toBeNull();
  });
});

// I1, the lead's ruling: the live view keeps the session's naming guard. Mid-point, before the answer is read, the current habit is
// not marked, numbered, named by M92 or linked, in any view; once the reading names it, it is.
describe('the live view names the current habit only once the session does', () => {
  const name0 = () => content.habit(s.points[0].habit).name;
  const MISSED = 'Just Dana.';
  const WORDED = 'You named Dana. A year from now, when it goes badly, who else picks up the phone?';
  const script = () => [read(MISS, MISSED), { purpose: 'follow_up' as const, reply: WORDED }];
  /** Everything in the sheet a learner or a screen reader meets: its text and every accessible name given by aria-label. */
  const said = (sheet: HTMLElement) => [sheet.textContent ?? '', ...[...sheet.querySelectorAll('[aria-label]')].map((e) => e.getAttribute('aria-label') ?? '')].join('\n');
  const marked = (sheet: HTMLElement) => [...sheet.querySelectorAll('[data-order]')].map((e) => e.getAttribute('data-node') ?? e.getAttribute('data-card'));
  function expectUnmarked(sheet: HTMLElement) {
    expect(said(sheet)).not.toContain(LIVE_NOW(name0()));
    expect(said(sheet)).not.toMatch(new RegExp(`\\d+\\. ${name0()}`));
    expect(marked(sheet)).toEqual([]);
  }
  function expectMarked(sheet: HTMLElement) {
    expect(said(sheet)).toMatch(new RegExp(`1\\. ${name0()}`));
    expect(marked(sheet)).toEqual([s.points[0].habit]);
  }

  test('on the flat map and in the list: before the answer is read, nothing names, numbers or marks the current habit; once read, it is', async () => {
    const { user } = await mount(at('analyse'), script());
    await user.click(control());
    const sheet = await screen.findByRole('complementary', { name: LIVE_OPEN });
    await waitFor(() => expect(sheet.querySelector('[data-node]')).not.toBeNull(), { timeout: 5000 });
    expectUnmarked(sheet);
    await user.click(within(sheet).getByRole('button', { name: VIEW_LIST }));
    await waitFor(() => expect(sheet.querySelector('[data-card]')).not.toBeNull());
    expectUnmarked(sheet);
    // The answer is read (a miss: the point stays open, with its follow-up): the habit is named, and so it is here too.
    await send(user, MISSED);
    expect(await screen.findByText(WORDED)).toBeInTheDocument();
    await waitFor(() => expectMarked(sheet));
    await user.click(within(sheet).getByRole('button', { name: VIEW_MAP }));
    await waitFor(() => expect(sheet.querySelector('[data-node]')).not.toBeNull());
    expectMarked(sheet);
    expect(within(sheet).getByText(LIVE_NOW(name0()))).toBeInTheDocument();
  });

  test('in 3D: before the answer is read, nothing is active or linked; once read, the current habit is active and linked', async () => {
    webgl();
    const { user } = await mount(at('analyse'), script());
    await user.click(control());
    await screen.findByTestId('map-3d', undefined, { timeout: 5000 });
    for (const k of stand.live) {
      expect(k.nodes.size).toBe(0);
      expect(k.links.size).toBe(0);
    }
    await send(user, MISSED);
    expect(await screen.findByText(WORDED)).toBeInTheDocument();
    await waitFor(() => expect(Object.fromEntries(stand.live.at(-1)!.nodes)).toEqual({ [s.points[0].habit]: 'active' }));
    // Its links run from it, and never to a habit of the chain not yet named (the later points').
    const later = s.points.slice(1).map((p) => p.habit).filter((h) => h !== s.points[0].habit);
    for (const k of stand.live.at(-1)!.links) {
      const ends = k.split('\u0000');
      expect(ends).toContain(s.points[0].habit);
      for (const h of later) expect(ends).not.toContain(h);
    }
  });
});

describe('the live view during a provider call', () => {
  test('while a call is in flight the next point is never active early, and a failed call leaves the view as the stage shows it', async () => {
    webgl();
    const gates = new ScriptGates();
    const provider = new ScriptedProvider([{ purpose: 'read_answer', reply: { fail: 'network' }, gate: 'answer' }], { gates });
    const { user } = await mount(at('analyse'), [], provider);
    await user.click(control());
    await screen.findByTestId('map-3d', undefined, { timeout: 5000 });
    // Before the first answer is read nothing is active (I1); a failed reading names nothing either.
    const first = {};
    expect(Object.fromEntries(stand.live.at(-1)!.nodes)).toEqual(first);
    await send(user, 'Support and finance live with this after the sale.');
    await waitFor(() => expect(provider.calls.length).toBe(1));
    // In flight: the mentor is reading; the layer is the same.
    expect(screen.getByText('The mentor is reading…')).toBeInTheDocument();
    for (const k of stand.live) expect(k.nodes.get(s.points[1].habit)).toBeUndefined();
    expect(Object.fromEntries(stand.live.at(-1)!.nodes)).toEqual(first);
    await act(async () => gates.open('answer'));
    await waitFor(() => expect(provider.calls.length).toBe(1));
    await waitFor(() => expect(screen.queryByText('The mentor is reading…')).toBeNull());
    // Failed: the stage still works the first point, and so does the view.
    for (const k of stand.live) expect(k.nodes.get(s.points[1].habit)).toBeUndefined();
    expect(Object.fromEntries(stand.live.at(-1)!.nodes)).toEqual(first);
  });
});

const seed = () => testContent().scenario('friday-signature');
const planOf = (sc: ReturnType<typeof seed>): Target[] => sc.points.map((p) => ({ habit: p.habit, criterion: p.target, reason: 'fresh' }));
function drawReplay(session?: SessionState) {
  const sc = seed();
  render(<Replay layout={layout} scenario={sc} session={session ?? startSession(sc, 'guided', 1, 'sess', planOf(sc))} onOpen={() => {}} />);
  return sc;
}
const stepLine = () => screen.getByRole('status', { name: '' });
const atStep = () => document.querySelector('[data-replay-at]')!.getAttribute('data-replay-at');

describe('the replay\'s steps', () => {
  test('the replay plays one step every 1.6 s and stops on the last; pause holds; step moves one; under reduced motion nothing plays by itself', async () => {
    webgl();
    vi.useFakeTimers();
    const sc = drawReplay();
    // The 3D view's chunk arrives: the graph is the view shown.
    await act(async () => {});
    expect(screen.getByTestId('map-3d')).toBeInTheDocument();
    const total = sc.points.length;
    expect(total).toBeGreaterThan(2);
    expect(PLAY_STEP_MS).toBe(1600);
    expect(screen.getByText(REPLAY_STEP_OF(1, total))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: REPLAY_PAUSE })).toBeInTheDocument();
    await act(async () => vi.advanceTimersByTime(1599));
    expect(atStep()).toBe('0');
    await act(async () => vi.advanceTimersByTime(1));
    expect(atStep()).toBe('1');
    expect(screen.getByText(REPLAY_STEP_OF(2, total))).toBeInTheDocument();
    // The 3D view is given the step's layer: step 2 active, step 1 lit.
    expect(Object.fromEntries(stand.live.at(-1)!.nodes)).toEqual({ [sc.points[0].habit]: 'lit', [sc.points[1].habit]: 'active' });
    // Pause holds.
    await act(async () => screen.getByRole('button', { name: REPLAY_PAUSE }).click());
    await act(async () => vi.advanceTimersByTime(PLAY_STEP_MS * 5));
    expect(atStep()).toBe('1');
    // A step moves one, and stops play.
    await act(async () => screen.getByRole('button', { name: REPLAY_NEXT }).click());
    expect(atStep()).toBe('2');
    await act(async () => screen.getByRole('button', { name: REPLAY_PREVIOUS }).click());
    expect(atStep()).toBe('1');
    // Play runs to the last step and stops there.
    await act(async () => screen.getByRole('button', { name: REPLAY_PLAY }).click());
    await act(async () => vi.advanceTimersByTime(PLAY_STEP_MS * (total + 3)));
    expect(atStep()).toBe(String(total - 1));
    expect(screen.getByRole('button', { name: REPLAY_PLAY })).toBeInTheDocument();
    // At the last step Next goes nowhere, and keeps focus.
    const next = screen.getByRole('button', { name: REPLAY_NEXT });
    next.focus();
    await act(async () => next.click());
    expect(atStep()).toBe(String(total - 1));
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(document.activeElement).toBe(next);
    cleanup();

    media(true, true);
    drawReplay();
    expect(screen.queryByRole('button', { name: REPLAY_PLAY })).toBeNull();
    expect(screen.queryByRole('button', { name: REPLAY_PAUSE })).toBeNull();
    await act(async () => vi.advanceTimersByTime(PLAY_STEP_MS * 5));
    expect(atStep()).toBe('0');
    await act(async () => screen.getByRole('button', { name: REPLAY_NEXT }).click());
    expect(atStep()).toBe('1');
    expect(stepLine()).toHaveTextContent(REPLAY_STEP_OF(2, total));
  });

  test('below md, where the list comes first, nothing plays by itself and no Play is offered', async () => {
    webgl();
    media(false);
    vi.useFakeTimers();
    drawReplay();
    await act(async () => {});
    expect(screen.queryByTestId('map-3d')).toBeNull();
    expect(screen.getByRole('button', { name: 'List' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: REPLAY_PLAY })).toBeNull();
    expect(screen.queryByRole('button', { name: REPLAY_PAUSE })).toBeNull();
    await act(async () => vi.advanceTimersByTime(PLAY_STEP_MS * 5));
    expect(atStep()).toBe('0');
  });

  test.each(['Map', 'List'])('with %s chosen over the 3D graph, the replay stops playing and offers no Play; back on 3D it plays', async (view) => {
    webgl();
    vi.useFakeTimers();
    drawReplay();
    await act(async () => {});
    expect(screen.getByTestId('map-3d')).toBeInTheDocument();
    await act(async () => screen.getByRole('button', { name: view }).click());
    expect(screen.queryByTestId('map-3d')).toBeNull();
    expect(screen.queryByRole('button', { name: REPLAY_PAUSE })).toBeNull();
    expect(screen.queryByRole('button', { name: REPLAY_PLAY })).toBeNull();
    await act(async () => vi.advanceTimersByTime(PLAY_STEP_MS * 5));
    expect(atStep()).toBe('0');
    // Only the step controls move it.
    await act(async () => screen.getByRole('button', { name: REPLAY_NEXT }).click());
    expect(atStep()).toBe('1');
    await act(async () => screen.getByRole('button', { name: '3D' }).click());
    await act(async () => {});
    expect(screen.getByRole('button', { name: REPLAY_PLAY })).toBeInTheDocument();
  });

  test('the explainer\'s embedded replay, showing no graph, plays nothing by itself', async () => {
    vi.useFakeTimers();
    const sc = seed();
    render(<Replay layout={layout} scenario={sc} session={startSession(sc, 'guided', 1, 'sess', planOf(sc))} onOpen={() => {}} embedded />);
    await act(async () => {});
    expect(screen.queryByTestId('map-3d')).toBeNull();
    expect(screen.queryByRole('button', { name: REPLAY_PLAY })).toBeNull();
    expect(screen.queryByRole('button', { name: REPLAY_PAUSE })).toBeNull();
    const before = stepLine().textContent;
    await act(async () => vi.advanceTimersByTime(PLAY_STEP_MS * 5));
    expect(atStep()).toBe('0');
    expect(stepLine().textContent).toBe(before);
  });

  test('without WebGL nothing plays by itself, and the flat map numbers the chain', async () => {
    vi.useFakeTimers();
    drawReplay();
    expect(screen.queryByRole('button', { name: REPLAY_PLAY })).toBeNull();
    await act(async () => vi.advanceTimersByTime(PLAY_STEP_MS * 5));
    expect(atStep()).toBe('0');
    expect(document.querySelectorAll('[data-order-badge]').length).toBeGreaterThan(0);
  });
});
