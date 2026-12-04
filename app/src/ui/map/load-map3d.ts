// The 3D view (Map3D.tsx, with the `three` library): imported here, and only here, dynamically, so the build makes it a chunk of its
// own, fetched from the app's own origin when the 3D view first opens (scripts/check-bundle.mjs holds it out of the entry chunk).
// As loadLayout does, a failed import (offline before the chunk was ever fetched) is not kept: the next opening tries again.
// (React.lazy would keep the rejection for the life of the page.)
type Map3DModule = typeof import('./Map3D');

/**
 * An import made once and kept once it succeeds; a failure is forgotten, so the next call imports again. `loaded()` is the module
 * once it has arrived, so a view can draw at once with no empty frame.
 */
export function retrying<T>(importer: () => Promise<T>): { load: () => Promise<T>; loaded: () => T | null } {
  let loading: Promise<T> | null = null;
  let done: T | null = null;
  return {
    load: () =>
      (loading ??= importer().then(
        (m) => (done = m),
        (e: unknown) => {
          loading = null;
          throw e;
        },
      )),
    loaded: () => done,
  };
}

const map3D = retrying<Map3DModule>(() => import('./Map3D'));
/** The 3D view's module, imported once per page; a failure is tried again next time. */
export const loadMap3D = map3D.load;
/** The module, if it has already arrived. */
export const loadedMap3D = map3D.loaded;
