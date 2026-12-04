// When the habit map offers its 3D view and when that view is the map's first drawing (M3 Task 17), read without the 3D library:
// this module is in the map's own code, and the library is fetched only when the 3D view opens.
// - Offered only where WebGL is: without it the switch shows only the flat map and the list.
// - The first drawing only with WebGL, motion allowed and a screen at md or wider. Under reduced motion it is offered, not chosen.

/** The ways the map can be shown: the flat drawing, the list, the 3D drawing. */
export type MapView = 'map' | 'list' | '3d';

export interface Env3D {
  webgl: boolean;
  reducedMotion: boolean;
  wide: boolean;
}

export function use3D(env: Env3D): { offered: boolean; byDefault: boolean } {
  return { offered: env.webgl, byDefault: env.webgl && !env.reducedMotion && env.wide };
}

/**
 * Whether this browser can draw the 3D view: a canvas is asked for a webgl2 context (three r163 and later draw WebGL 2 only, and
 * throw on WebGL 1, so a WebGL 1 browser is not offered the view), and the context it gives is given back at once, so the check
 * never keeps one of the browser's few. A browser with no WebGL at all (no WebGLRenderingContext, as jsdom) is not asked.
 */
export function hasWebGL(): boolean {
  if (typeof WebGLRenderingContext === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') as WebGL2RenderingContext | null;
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** The 3D canvas's height: shorter than the window, so the page around it can still be scrolled on a touch screen. */
export const CANVAS_HEIGHT = 'min(calc(100vh - 16rem), 44rem)';

/** Tailwind's `md`: below it the list comes first. The flat map reads the same query. */
export const WIDE = '(min-width: 48rem)';
const matches = (q: string) => typeof window.matchMedia === 'function' && window.matchMedia(q).matches;
/** Reduced motion, read as the flat map reads it. */
export const reducedMotion = () => matches('(prefers-reduced-motion: reduce)');

/** The environment, as the flat map reads it: a browser with no matchMedia is wide, with motion allowed. */
export function readEnv(): Env3D {
  return { webgl: !glHasFailed() && hasWebGL(), reducedMotion: reducedMotion(), wide: typeof window.matchMedia !== 'function' || window.matchMedia(WIDE).matches };
}

/**
 * The view a learner chose over the 3D default, for the rest of this page session: held in memory only, never in storage, so a
 * reload or a new tab starts from the default again.
 */
let chosen: MapView | null = null;
export const rememberedView = (): MapView | null => chosen;
export function rememberView(v: MapView) {
  chosen = v;
}
/**
 * A 3D view that could not draw (its renderer could not be made, or its context was lost), for the rest of this page session: the
 * view is no longer offered, on this map or the next one opened. In memory only, as the choice above. A chunk that could not be
 * fetched is not recorded here: it is tried again (load-map3d.ts).
 */
let glFailed = false;
export const glHasFailed = (): boolean => glFailed;
export function recordGlFailure() {
  glFailed = true;
}
/**
 * The 3D view's look the learner chose (Task 18): the layers (M98, the default) or their progress (M99), for the rest of this page
 * session, in memory only, as the view's choice is.
 */
let mode: 'tiers' | 'progress' = 'tiers';
export const rememberedMode = (): 'tiers' | 'progress' => mode;
export function rememberMode(m: 'tiers' | 'progress') {
  mode = m;
}
/** For tests: forget the choice, the look and any failure. */
export function forgetView() {
  chosen = null;
  glFailed = false;
  mode = 'tiers';
}
