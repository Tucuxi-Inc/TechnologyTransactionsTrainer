// The habit map's layout the app's own build serves (vite-map-layout.ts). Imported dynamically only: its own chunk.
declare module 'virtual:ttt-map' {
  /** The layout of every teachable habit and every topic, computed once at build time: a fixed width, seven labelled bands (`bands`, each with its y-range), each wrapped onto the lines it needs. */
  export const layout: import('@/content/map-layout').MapLayout;
}
