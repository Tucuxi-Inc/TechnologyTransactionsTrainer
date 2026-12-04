// The explainer's map where WebGL is, on a wide screen with motion welcome (M3 Task 10 review): the view it opens in, and that it is
// the page's one 3D view. jsdom has no WebGL, so WebGL is stubbed and the 3D drawing stood in for, as HabitMap.3d.test.tsx does.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { catalogOf } from '@/content/catalog';
import { testContent } from '@/test-content';
import { EXPLAINER_SECTION_2, EXPLAINER_SECTION_3 } from '@/ui/copy-batch-6';
import { VIEW_MAP } from '@/ui/copy-batch-5';
import { VIEW_3D } from '@/ui/copy-batch-7';
import { HowBuilt } from './HowBuilt';
import { forgetView } from './map/use-3d';

vi.mock('@/ui/map/Map3D', () => ({ default: () => <div data-testid="map-3d" /> }));

const WIDE = '(min-width: 48rem)';
function wideWithWebGL() {
  window.matchMedia = ((q: string) => ({ matches: q === WIDE, media: q, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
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
});

test('with WebGL on a wide screen the explainer\'s map opens in the 3D view, as the map does, and it is the page\'s only one', async () => {
  wideWithWebGL();
  render(<HowBuilt store={null} catalog={catalogOf(testContent())} from="welcome" onBack={() => {}} />);
  const map = screen.getByRole('region', { name: EXPLAINER_SECTION_2 });
  await waitFor(() => expect(within(map).getByRole('button', { name: VIEW_3D })).toHaveAttribute('aria-pressed', 'true'), { timeout: 5000 });
  expect(within(map).getByRole('button', { name: VIEW_MAP })).toHaveAttribute('aria-pressed', 'false');
  expect(await within(map).findByTestId('map-3d', {}, { timeout: 5000 })).toBeInTheDocument();
  // The replay, with no session, draws no map: one 3D view on the page.
  expect(within(screen.getByRole('region', { name: EXPLAINER_SECTION_3 })).queryByRole('button', { name: VIEW_3D })).toBeNull();
  expect(screen.getAllByTestId('map-3d')).toHaveLength(1);
}, 20_000);
