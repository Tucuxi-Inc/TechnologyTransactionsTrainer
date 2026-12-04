// The habit map's layout, built by the app's own build: a Vite plugin serving `virtual:ttt-map`, read from the same
// cards/*.json the card index reads (never _order.json or orchestration.json) when Vite starts (dev, build and Vitest alike)
// and again when a card changes in dev. In the end-to-end build it reads the tests' frozen cards (src/test-content/cards)
// instead, as the card index does. The app imports it only dynamically, so it is a chunk of its own; the module holds the
// layout (src/content/map-layout.ts) and nothing of a card's provenance but its origin and whether a model added to it.
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin, Rollup } from 'vite';
import { isCardFile } from './src/content/compact.ts';
import { layoutMap } from './src/content/map-layout.ts';
import { BUILD_RECORD_DIR, wantsTestContent } from './vite-card-index.ts';

export const MAP_ID = 'virtual:ttt-map';
const RESOLVED = `\0${MAP_ID}`;
/** The tests' frozen cards, which the end-to-end build lays out in place of cards/. */
const TEST_CARDS = fileURLToPath(new URL('./src/test-content/cards', import.meta.url));

/** The virtual module's source for the cards under `root` (the folder holding cards/), or for the frozen cards. */
export function mapLayoutSource(root: string, opts: { testContent?: boolean; testCardsDir?: string } = {}): string {
  const dir = (opts.testContent ?? wantsTestContent()) ? (opts.testCardsDir ?? TEST_CARDS) : join(root, 'cards');
  const cards = readdirSync(dir)
    .filter(isCardFile)
    .sort()
    .map((name) => {
      try {
        return JSON.parse(readFileSync(join(dir, name), 'utf8')) as unknown;
      } catch (e) {
        throw new Error(`${name} could not be read as JSON: ${(e as Error).message}`);
      }
    });
  return `export const layout = ${JSON.stringify(layoutMap(cards))};\n`;
}

/**
 * What a build did with the map, for scripts/check-bundle.mjs: written outside dist/, one file per output folder, by the build
 * that made that folder. `imported`: the app's code reached the map module in this build, so a chunk of it must be in dist/;
 * `entry`: that build's entry chunk, so the record cannot be read against another build. The check decides "a map chunk is
 * required" from this, never from a scan of the source.
 */
export interface MapBuildRecord {
  imported: boolean;
  entry: string;
}
/** Where a build's map record is written for the output folder `outDir` (the check computes the same name). */
export const mapRecordFileFor = (recordDir: string, outDir: string) => join(recordDir, `map-${createHash('sha256').update(resolve(outDir)).digest('hex').slice(0, 16)}.json`);

export function mapLayout(root: string, opts: { testContent?: boolean; testCardsDir?: string; recordDir?: string } = {}): Plugin {
  const dir = join(root, 'cards');
  let outDir: string | null = null;
  return {
    name: 'ttt-map-layout',
    configResolved(config) {
      outDir = config.command === 'build' ? resolve(config.root, config.build.outDir) : null;
    },
    writeBundle(_options, bundle) {
      if (outDir === null) return;
      const chunks = Object.values(bundle).filter((c): c is Rollup.OutputChunk => c.type === 'chunk');
      const record: MapBuildRecord = { imported: chunks.some((c) => RESOLVED in c.modules), entry: chunks.find((c) => c.isEntry)?.fileName ?? '' };
      const file = mapRecordFileFor(opts.recordDir ?? BUILD_RECORD_DIR, outDir);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, `${JSON.stringify(record)}\n`);
    },
    resolveId: (id) => (id === MAP_ID ? RESOLVED : null),
    load: (id) => (id === RESOLVED ? mapLayoutSource(root, opts) : null),
    configureServer(server) {
      server.watcher.add(dir);
      const changed = (file: string) => {
        if (!file.startsWith(dir + sep)) return;
        const mod = server.moduleGraph.getModuleById(RESOLVED);
        if (!mod) return;
        server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, changed);
    },
  };
}
