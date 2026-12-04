// The 3D view's own element (M3 Tasks 17 and 18): one canvas with a name (M81), outside the tab order, the whole map (M80), turning
// (M100, never under reduced motion), the two looks (M98, M99) where records are shown, and the hint (M82). jsdom has no WebGL, so
// the graph (Graph3D.ts, tested on its own) is stood in for here; a graph that cannot be made hands over to the flat map.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { layoutMap } from '@/content/map-layout';
import { MAP3D_HINT, MAP3D_LABEL, MAP3D_WHOLE } from '@/ui/copy-batch-7';
import { MODE_PROGRESS, MODE_TIERS, ROTATE_OFF, ROTATE_ON } from '@/ui/copy-batch-8';
import { forgetView, rememberedMode } from './use-3d';
import Map3D from './Map3D';

const fake = vi.hoisted(() => ({ fail: false, made: [] as { calls: [string, unknown[]][]; canvas: HTMLCanvasElement; opts: { onRotate?: (on: boolean) => void } }[] }));
vi.mock('./Graph3D', () => ({
  Graph3D: class {
    calls: [string, unknown[]][] = [];
    canvas: HTMLCanvasElement;
    layoutSettled = false;
    opts: { onRotate?: (on: boolean) => void };
    constructor(host: HTMLElement, opts: { onRotate?: (on: boolean) => void }) {
      if (fake.fail) throw new Error('no WebGL2');
      this.opts = opts;
      this.canvas = document.createElement('canvas');
      host.appendChild(this.canvas);
      fake.made.push(this);
      return new Proxy(this, {
        get: (t, name: string) =>
          name in t
            ? (t as unknown as Record<string, unknown>)[name]
            : (...a: unknown[]) => {
                t.calls.push([name, a]);
                // As the graph does: turning reported when it starts or stops.
                if (name === 'setAutoRotate') t.opts.onRotate?.(a[0] as boolean);
                if (name === 'reset') t.opts.onRotate?.(false);
              },
      });
    }
  },
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  fake.fail = false;
  fake.made = [];
  forgetView();
});

const layout = () =>
  layoutMap([
    { id: 'stub-e3-a', kind: 'habit', name: 'Zeta move', layer: 'expert', tier: 3, depth: 'teaching', links: { comes_after: [], works_with: [], general_moves: [] }, provenance: { origin: 'expert_work', reviewed: true } },
  ]);
const draw = (over: Partial<Parameters<typeof Map3D>[0]> = {}) => {
  const l = layout();
  const onFail = vi.fn();
  const view = render(<Map3D layout={l} records={[]} shown={new Set(l.nodes.map((n) => n.id))} reducedMotion={false} onOpen={() => {}} onHover={() => {}} onFail={onFail} {...over} />);
  return { onFail, view, g: fake.made.at(-1) };
};
const names = (g: { calls: [string, unknown[]][] }) => g.calls.map(([n]) => n);

test('without WebGL the 3D view hands over to the flat map, and draws no canvas', () => {
  fake.fail = true;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { onFail } = draw();
  expect(onFail).toHaveBeenCalledTimes(1);
  expect(document.querySelectorAll('canvas')).toHaveLength(0);
});

test('the 3D view is one named canvas, not in the tab order, with the whole map, turning and the hint', async () => {
  const { g, onFail, view } = draw();
  const canvas = screen.getByRole('img', { name: MAP3D_LABEL });
  expect(canvas.tagName).toBe('CANVAS');
  expect(canvas.tabIndex).toBe(-1);
  expect(document.querySelectorAll('canvas')).toHaveLength(1);
  expect(screen.getByRole('button', { name: MAP3D_WHOLE })).toBeInTheDocument();
  expect(screen.getByText(MAP3D_HINT)).toBeInTheDocument();
  expect(names(g!)).toEqual(expect.arrayContaining(['setData', 'setMode', 'setShown', 'setLive', 'setOpen']));
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: ROTATE_ON }));
  expect(g!.calls.filter(([n]) => n === 'setAutoRotate').at(-1)![1]).toEqual([true]);
  await user.click(screen.getByRole('button', { name: ROTATE_OFF }));
  expect(g!.calls.filter(([n]) => n === 'setAutoRotate').at(-1)![1]).toEqual([false]);
  await user.click(screen.getByRole('button', { name: MAP3D_WHOLE }));
  expect(names(g!)).toContain('reset');
  // A context lost while open hands over; giving it back on unmount does not.
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  expect(onFail).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(names(g!)).toContain('dispose');
  canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  expect(onFail).toHaveBeenCalledTimes(1);
});

test('the turning control says what the graph is doing, when the graph stops turning by itself (a click on a place, M80)', async () => {
  const { g } = draw();
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: ROTATE_ON }));
  expect(screen.getByRole('button', { name: ROTATE_OFF })).toBeInTheDocument();
  // A click on a place moves the camera there, and the graph stops turning: it says so.
  await act(async () => g!.opts.onRotate?.(false));
  expect(screen.getByRole('button', { name: ROTATE_ON })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: ROTATE_OFF })).toBeNull();
  await user.click(screen.getByRole('button', { name: ROTATE_ON }));
  await user.click(screen.getByRole('button', { name: MAP3D_WHOLE }));
  expect(screen.getByRole('button', { name: ROTATE_ON })).toBeInTheDocument();
});

test('under reduced motion turning is never offered', () => {
  draw({ reducedMotion: true });
  expect(screen.queryByRole('button', { name: ROTATE_ON })).toBeNull();
  expect(screen.getByRole('button', { name: MAP3D_WHOLE })).toBeInTheDocument();
});

test('the two looks are offered where records are shown, the choice kept for the page session in memory only, and never in no-evidence mode', async () => {
  const { g, view } = draw();
  const user = userEvent.setup();
  expect(screen.getByRole('button', { name: MODE_TIERS })).toHaveAttribute('aria-pressed', 'true');
  await user.click(screen.getByRole('button', { name: MODE_PROGRESS }));
  expect(g!.calls.filter(([n]) => n === 'setMode').at(-1)![1]).toEqual(['progress']);
  expect(rememberedMode()).toBe('progress');
  expect(localStorage.length).toBe(0);
  view.unmount();
  draw();
  expect(screen.getByRole('button', { name: MODE_PROGRESS })).toHaveAttribute('aria-pressed', 'true');
  cleanup();
  const none = draw({ records: null });
  expect(screen.queryByRole('button', { name: MODE_PROGRESS })).toBeNull();
  expect(none.g!.calls.filter(([n]) => n === 'setMode').at(-1)![1]).toEqual(['tiers']);
});
