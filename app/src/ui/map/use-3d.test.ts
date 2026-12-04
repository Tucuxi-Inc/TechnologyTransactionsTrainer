// When the 3D view is offered and when it is the map's first drawing (M3 Task 17), and how WebGL is read. Nothing here draws.
import { forgetView, glHasFailed, hasWebGL, readEnv, recordGlFailure, rememberView, rememberedView, use3D } from './use-3d';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  forgetView();
});

test('the 3D view is the default only with WebGL, motion allowed and a wide screen; without WebGL it is not offered', () => {
  for (const webgl of [true, false]) {
    for (const reducedMotion of [true, false]) {
      for (const wide of [true, false]) {
        const got = use3D({ webgl, reducedMotion, wide });
        const env = JSON.stringify({ webgl, reducedMotion, wide });
        expect(got.offered, env).toBe(webgl);
        expect(got.byDefault, env).toBe(webgl && !reducedMotion && wide);
      }
    }
  }
});

test('WebGL is read by asking a canvas for a webgl2 context only: a WebGL 1 browser, which three cannot draw in, has none', () => {
  // jsdom: no WebGL at all.
  expect(hasWebGL()).toBe(false);
  const asked: string[] = [];
  const lose = vi.fn();
  vi.stubGlobal('WebGLRenderingContext', function WebGLRenderingContext() {});
  const answer = (kinds: string[]) =>
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) => {
      asked.push(kind);
      return kinds.includes(kind) ? { getExtension: (n: string) => (n === 'WEBGL_lose_context' ? { loseContext: lose } : null) } : null;
    }) as unknown as HTMLCanvasElement['getContext']);
  answer(['webgl2']);
  expect(hasWebGL()).toBe(true);
  expect(asked).toEqual(['webgl2']);
  // The probe's context is given back at once, so it never holds one of the browser's few.
  expect(lose).toHaveBeenCalledTimes(1);
  vi.restoreAllMocks();
  asked.length = 0;
  answer(['webgl']);
  expect(hasWebGL()).toBe(false);
  expect(asked).toEqual(['webgl2']);
  vi.restoreAllMocks();
  asked.length = 0;
  answer([]);
  expect(hasWebGL()).toBe(false);
  // A canvas that throws is a browser without WebGL.
  vi.restoreAllMocks();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    throw new Error('no');
  });
  expect(hasWebGL()).toBe(false);
});

test('the environment reads reduced motion and the md breakpoint as the flat map does', () => {
  const media = (matches: string[]) => {
    window.matchMedia = ((q: string) => ({ matches: matches.includes(q), media: q })) as unknown as typeof window.matchMedia;
  };
  const real = window.matchMedia;
  try {
    media(['(min-width: 48rem)']);
    expect(readEnv()).toEqual({ webgl: false, reducedMotion: false, wide: true });
    media(['(prefers-reduced-motion: reduce)']);
    expect(readEnv()).toEqual({ webgl: false, reducedMotion: true, wide: false });
  } finally {
    window.matchMedia = real;
  }
});

test('a 3D view that could not draw is recorded for the page session: WebGL then reads as absent, with no canvas asked', () => {
  vi.stubGlobal('WebGLRenderingContext', function WebGLRenderingContext() {});
  const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((kind: string) =>
    kind === 'webgl2' ? { getExtension: () => null } : null) as unknown as HTMLCanvasElement['getContext']);
  const setItem = vi.spyOn(Storage.prototype, 'setItem');
  expect(glHasFailed()).toBe(false);
  expect(readEnv().webgl).toBe(true);
  recordGlFailure();
  expect(glHasFailed()).toBe(true);
  getContext.mockClear();
  expect(readEnv().webgl).toBe(false);
  expect(use3D(readEnv()).offered).toBe(false);
  expect(getContext).not.toHaveBeenCalled();
  expect(setItem).not.toHaveBeenCalled();
  forgetView();
  expect(glHasFailed()).toBe(false);
});

test('a choice of view is remembered for the page session, in memory only', () => {
  const setItem = vi.spyOn(Storage.prototype, 'setItem');
  expect(rememberedView()).toBeNull();
  rememberView('map');
  expect(rememberedView()).toBe('map');
  rememberView('list');
  expect(rememberedView()).toBe('list');
  expect(setItem).not.toHaveBeenCalled();
  forgetView();
  expect(rememberedView()).toBeNull();
});
