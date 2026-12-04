// The map's view switch with the 3D view (M3 Task 17): when it is offered, when it opens first, that the flat map and the list
// stay one press away, that a learner's switch is kept for the page session in memory only, and that a 3D view that cannot draw
// hands over to the flat map. jsdom has no WebGL, so the 3D drawing itself is stood in for here; scene.test.ts tests its parts.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { layoutMap, type MapLayout } from '@/content/map-layout';
import { FILTER_GROUP, FILTER_RESEARCH, VIEW_LIST, VIEW_MAP } from '@/ui/copy-batch-5';
import { MAP_3D_FAILED, VIEW_3D } from '@/ui/copy-batch-7';
import { HabitMap } from './HabitMap';
import { forgetView } from './use-3d';

const stand = vi.hoisted(() => ({ fail: false, props: [] as Record<string, unknown>[] }));
vi.mock('./Map3D', () => ({
  default: function Stand(p: { onFail: () => void } & Record<string, unknown>) {
    stand.props.push(p);
    useEffect(() => {
      if (stand.fail) p.onFail();
    }, []);
    return <div data-testid="map-3d" />;
  },
}));
// The real retrying loader, over an import that can be made to fail; a fresh one for each test.
type Loader = { load: () => Promise<unknown>; loaded: () => unknown };
const loader = vi.hoisted(() => ({ failNext: 0, calls: 0, current: null as unknown as Loader, fresh: null as unknown as () => Loader }));
vi.mock('./load-map3d', async () => {
  const real = await vi.importActual<typeof import('./load-map3d')>('./load-map3d');
  loader.fresh = () =>
    real.retrying(async () => {
      loader.calls++;
      if (loader.failNext > 0) {
        loader.failNext--;
        throw new Error('the chunk could not be fetched');
      }
      return import('./Map3D');
    });
  loader.current = loader.fresh();
  return { loadMap3D: () => loader.current.load(), loadedMap3D: () => loader.current.loaded() };
});

const habit = (id: string, name: string, layer: 'expert' | 'universal', tier: 1 | 2 | 3) => ({
  id, kind: 'habit', name, layer, tier, depth: 'teaching',
  links: { comes_after: [], works_with: [], general_moves: [] },
  provenance: { origin: 'expert_work', reviewed: true },
});
const layout = (): MapLayout =>
  layoutMap([habit('stub-e3-a', 'Zeta move', 'expert', 3), habit('stub-u1-d', 'Yankee step', 'universal', 1), {
    id: 'stub-t-1', kind: 'topic', name: 'Zulu terms', links: { works_with: ['stub-e3-a'] }, provenance: { origin: 'research', reviewed: true },
  }]);

const WIDE = '(min-width: 48rem)';
const MOTION = '(prefers-reduced-motion: reduce)';
function media(wide: boolean, reduced = false) {
  window.matchMedia = ((q: string) => ({ matches: q === WIDE ? wide : q === MOTION ? reduced : false, media: q })) as unknown as typeof window.matchMedia;
}
function webgl(on: boolean) {
  if (!on) return;
  vi.stubGlobal('WebGLRenderingContext', function WebGLRenderingContext() {});
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === 'webgl2' ? { getExtension: () => null } : null) as unknown as HTMLCanvasElement['getContext']);
}
const realMatchMedia = window.matchMedia;
afterEach(() => {
  cleanup();
  window.matchMedia = realMatchMedia;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetView();
  stand.fail = false;
  stand.props.length = 0;
  loader.current = loader.fresh();
  loader.failNext = 0;
  loader.calls = 0;
});

function draw() {
  const onOpen = vi.fn();
  const view = render(<HabitMap layout={layout()} records={[]} onOpen={onOpen} />);
  return { onOpen, user: userEvent.setup({ delay: null }), ...view };
}
const switchNames = () =>
  screen.getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed')).map((b) => b.textContent);
const pressed = () => screen.getAllByRole('button').find((b) => b.getAttribute('aria-pressed') === 'true')?.textContent;

test('with WebGL, motion allowed and a wide screen the 3D view opens first, and the flat map and the list are one press away', async () => {
  media(true);
  webgl(true);
  const { user } = draw();
  expect(switchNames()).toEqual([VIEW_MAP, VIEW_LIST, VIEW_3D]);
  expect(pressed()).toBe(VIEW_3D);
  expect(await screen.findByTestId('map-3d', undefined, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: /^Habit map:/ })).toBeNull();
  await user.click(screen.getByRole('button', { name: VIEW_MAP }));
  expect(screen.getByRole('group', { name: /^Habit map:/ })).toBeInTheDocument();
  expect(screen.queryByTestId('map-3d')).toBeNull();
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  expect(screen.getByTestId('map-list')).toBeInTheDocument();
});

test('without WebGL the 3D view is not offered: the switch shows only the flat map and the list', () => {
  for (const wide of [true, false]) {
    media(wide);
    webgl(false);
    draw();
    expect(switchNames()).toEqual([VIEW_MAP, VIEW_LIST]);
    expect(pressed()).toBe(wide ? VIEW_MAP : VIEW_LIST);
    expect(screen.queryByTestId('map-3d')).toBeNull();
    cleanup();
  }
});

test('under reduced motion the 3D view is offered, and the flat map opens first', async () => {
  media(true, true);
  webgl(true);
  const { user } = draw();
  expect(switchNames()).toEqual([VIEW_MAP, VIEW_LIST, VIEW_3D]);
  expect(pressed()).toBe(VIEW_MAP);
  await user.click(screen.getByRole('button', { name: VIEW_3D }));
  expect(await screen.findByTestId('map-3d', undefined, { timeout: 5000 })).toBeInTheDocument();
  // The 3D view is told, so its camera jumps.
  expect(stand.props.at(-1)!.reducedMotion).toBe(true);
});

test('below md the list still opens first, with WebGL', () => {
  media(false);
  webgl(true);
  draw();
  expect(switchNames()).toEqual([VIEW_MAP, VIEW_LIST, VIEW_3D]);
  expect(pressed()).toBe(VIEW_LIST);
});

test("a learner's switch away from the default 3D view holds when the map opens again this page session, and nothing is stored", async () => {
  media(true);
  webgl(true);
  const setItem = vi.spyOn(Storage.prototype, 'setItem');
  const { user } = draw();
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  cleanup();
  draw();
  expect(pressed()).toBe(VIEW_LIST);
  cleanup();
  draw();
  expect(pressed()).toBe(VIEW_LIST);
  expect(setItem).not.toHaveBeenCalled();
  expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
});

test('a 3D view that cannot draw hands over to the flat map, and is no longer offered', async () => {
  media(true);
  webgl(true);
  stand.fail = true;
  draw();
  const map = await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 5000 });
  expect(map).toBeInTheDocument();
  expect(switchNames()).toEqual([VIEW_MAP, VIEW_LIST]);
  expect(pressed()).toBe(VIEW_MAP);
  // For the rest of the page session: the map opened again offers no 3D view, and opens on the flat map.
  cleanup();
  stand.fail = false;
  draw();
  expect(switchNames()).toEqual([VIEW_MAP, VIEW_LIST]);
  expect(pressed()).toBe(VIEW_MAP);
  expect(screen.queryByTestId('map-3d')).toBeNull();
});

test('a 3D chunk that cannot be loaded shows M86 above the flat map, with Map selected; a retry that loads clears it', async () => {
  media(true);
  webgl(true);
  loader.failNext = 1;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { user } = draw();
  const line = await screen.findByText(MAP_3D_FAILED, undefined, { timeout: 5000 });
  expect(line).toHaveAttribute('role', 'status');
  expect(pressed()).toBe(VIEW_MAP);
  const map = screen.getByRole('group', { name: /^Habit map:/ });
  expect(line.compareDocumentPosition(map) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // The retry: 3D pressed again, and the chunk now loads.
  await user.click(screen.getByRole('button', { name: VIEW_3D }));
  expect(await screen.findByTestId('map-3d', undefined, { timeout: 5000 })).toBeInTheDocument();
  expect(screen.queryByText(MAP_3D_FAILED)).toBeNull();
});

test('a 3D view that cannot draw shows M86 above the flat map; picking a view clears it', async () => {
  media(true);
  webgl(true);
  stand.fail = true;
  const { user } = draw();
  expect(await screen.findByText(MAP_3D_FAILED, undefined, { timeout: 5000 })).toBeInTheDocument();
  expect(pressed()).toBe(VIEW_MAP);
  await user.click(screen.getByRole('button', { name: VIEW_LIST }));
  expect(screen.queryByText(MAP_3D_FAILED)).toBeNull();
});

test('a 3D chunk that cannot be fetched shows the flat map, keeps 3D offered, and pressing 3D again fetches it', async () => {
  media(true);
  webgl(true);
  loader.failNext = 1;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { user } = draw();
  expect(await screen.findByRole('group', { name: /^Habit map:/ }, { timeout: 5000 })).toBeInTheDocument();
  expect(switchNames()).toEqual([VIEW_MAP, VIEW_LIST, VIEW_3D]);
  expect(pressed()).toBe(VIEW_MAP);
  await user.click(screen.getByRole('button', { name: VIEW_3D }));
  expect(await screen.findByTestId('map-3d', undefined, { timeout: 5000 })).toBeInTheDocument();
  expect(loader.calls).toBe(2);
});

test('the 3D view is given the places the filter shows, the open place and a way to open one', async () => {
  media(true);
  webgl(true);
  const onOpen = vi.fn();
  const { rerender } = render(<HabitMap layout={layout()} records={[]} onOpen={onOpen} />);
  await screen.findByTestId('map-3d', undefined, { timeout: 5000 });
  const last = () => stand.props.at(-1)! as { shown: Set<string>; openId?: string; onOpen: (id: string, k: string) => void };
  expect([...last().shown].sort()).toEqual(['stub-e3-a', 'stub-t-1', 'stub-u1-d']);
  await act(async () => last().onOpen('stub-t-1', 'topic'));
  expect(onOpen).toHaveBeenCalledWith('stub-t-1', 'topic');
  rerender(<HabitMap layout={layout()} records={[]} onOpen={onOpen} openId="stub-t-1" />);
  expect(last().openId).toBe('stub-t-1');
  // The filter: research only leaves the topic.
  const user = userEvent.setup({ delay: null });
  await user.click(within(screen.getByRole('group', { name: FILTER_GROUP })).getByRole('radio', { name: FILTER_RESEARCH }));
  expect([...last().shown]).toEqual(['stub-t-1']);
});
