import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { loadEnv } from 'vite';
import { configDefaults, defineConfig } from 'vitest/config';
import { devAnthropicKey } from './dev-key.config.ts';
import { cardIndex } from './vite-card-index.ts';
import { desktopPage, TAURI_CONF } from './vite-desktop.ts';
import { mapLayout } from './vite-map-layout.ts';
import { vocabulary } from './vite-vocabulary.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const appVersion: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;

export default defineConfig(({ command, mode }) => ({
  // The catalog's index of cards/ and scenarios/, which sit beside the app, and the cards' vocabulary (its own lazy chunk).
  plugins: [
    react(),
    tailwindcss(),
    cardIndex(fileURLToPath(new URL('..', import.meta.url))),
    vocabulary(fileURLToPath(new URL('..', import.meta.url))),
    // The habit map's layout, computed at build time (its own lazy chunk).
    mapLayout(fileURLToPath(new URL('..', import.meta.url))),
    // The Mac app's build (desktop/): the page under tauri.conf.json's policy (vite-desktop.ts). No other mode is touched.
    ...(mode === 'desktop' ? [desktopPage(new URL(TAURI_CONF, import.meta.url))] : []),
  ],
  // The Mac app's build goes to its own folder, so the web build in dist/ is never overwritten by it.
  build: {
    ...(mode === 'desktop' ? { outDir: 'dist-desktop' } : {}),
    // zod and its configuration (src/zod-config.ts: jitless, so it never probes `new Function` under the page's policy) share one
    // chunk, so the configuration runs as soon as zod is loaded, before any chunk builds a schema. Left to the bundler, a shared chunk
    // that builds schemas at load (the triage's, for one) is evaluated before the entry chunk, where main.tsx's configuration sits.
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'zod', test: /[\\/]node_modules[\\/]zod[\\/]|[\\/]src[\\/]zod-config\.ts$/ }] },
      },
    },
  },
  define: {
    // The developer's own key from .env.local, under `npm run dev` only; '' everywhere else.
    __TTT_DEV_ANTHROPIC_KEY__: JSON.stringify(devAnthropicKey(command, mode, loadEnv(mode, here, 'TTT_'))),
    // The version Settings shows, from package.json.
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    exclude: [...configDefaults.exclude, 'e2e/**', 'e2e-prod/**'],
    setupFiles: ['./src/test-setup.ts'],
    // A run fails if it leaves behind a temp folder it made itself: one named with this run's id (tempPrefix, ttt-app-<id>- or
    // ttt-suite-<id>-). Folders other runs made, and folders made without the prefix, are not counted.
    globalSetup: ['./src/test-temp-guard.ts'],
  },
}));
