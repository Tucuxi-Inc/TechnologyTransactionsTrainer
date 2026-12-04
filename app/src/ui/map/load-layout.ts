// The habit map's layout, computed by the build (vite-map-layout.ts) and served as `virtual:ttt-map`. Imported here, and only
// here, dynamically: the build makes it a chunk of its own, fetched from the app's own origin when the map is first opened, and
// scripts/check-bundle.mjs then requires that chunk (never in the entry chunk). Nothing else is fetched to draw the map.
import type { MapLayout } from '@/content/map-layout';

let loading: Promise<MapLayout> | null = null;

/** The layout, imported once per page. A failed import (offline before the chunk was ever fetched) is tried again next time. */
export function loadLayout(): Promise<MapLayout> {
  loading ??= import('virtual:ttt-map').then(
    (m) => m.layout,
    (e: unknown) => {
      loading = null;
      throw e;
    },
  );
  return loading;
}
