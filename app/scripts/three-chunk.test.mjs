// @vitest-environment node
// The bundle check's rule for the 3D library's chunk (three-chunk.mjs), on made-up chunks and on real builds of a one-file app that
// imports the library dynamically, and statically.
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { afterAll, describe, expect, test } from 'vitest';
import { tempPrefix } from '../src/test-temp.ts';
import { randomBytes } from 'node:crypto';
import { THREE_GZIP_CAP, threeChunkProblems } from './three-chunk.mjs';

// The app's own copy of the library, for builds made outside the app's folder.
const THREE_MODULE = fileURLToPath(new URL('../node_modules/three/build/three.module.js', import.meta.url));
const made = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const THREE = 'window.__THREE__=r';
const COPY = 'console.warn("WARNING: Multiple instances of Three.js being imported.")';
const GRAPH = 'x.linkDirectionalParticles(4)';
const SPRITE = 'y._genCanvas()';
const LIB = `${THREE};${COPY};${GRAPH};${SPRITE}`;
const MAP = '{id:"a",modelAdditions:!1,row:"t"}';
// The app's own copies of the graph library and its sprite text.
const GRAPH_MODULE = fileURLToPath(new URL('../node_modules/3d-force-graph', import.meta.url));
const SPRITE_MODULE = fileURLToPath(new URL('../node_modules/three-spritetext', import.meta.url));

describe('the 3D library chunk rule', () => {
  test('the library in a chunk of its own passes, with its size', () => {
    const { problems, size } = threeChunkProblems([{ name: 'entry.js', text: 'x' }, { name: 'map.js', text: MAP }, { name: 'three.js', text: LIB }], 'entry.js', { required: true });
    expect(problems).toEqual([]);
    expect(size).toEqual({ name: 'three.js', bytes: LIB.length, gzip: expect.any(Number) });
  });
  test('a library chunk over the cap of 450,000 bytes gzipped fails, by its size; one under it passes', () => {
    expect(THREE_GZIP_CAP).toBe(450_000);
    // Random text barely compresses: base64 of 600,000 random bytes gzips to well over the cap, of 300,000 to well under it.
    const padded = (n) => `${LIB};"${randomBytes(n).toString('base64')}"`;
    const over = threeChunkProblems([{ name: 'e.js', text: '' }, { name: 'three.js', text: padded(600_000) }], 'e.js', { required: true });
    expect(over.size.gzip).toBeGreaterThan(THREE_GZIP_CAP);
    expect(over.problems).toEqual([`three.js is ${over.size.gzip} bytes gzipped, over the 3D chunk's cap of 450000`]);
    const under = threeChunkProblems([{ name: 'e.js', text: '' }, { name: 'three.js', text: padded(300_000) }], 'e.js', { required: true });
    expect(under.size.gzip).toBeLessThan(THREE_GZIP_CAP);
    expect(under.problems).toEqual([]);
  });
  test('two copies of the library, or the graph library or its sprite text outside its chunk or missing, fail', () => {
    const at = (chunks) => threeChunkProblems([{ name: 'e.js', text: '' }, ...chunks], 'e.js', { required: true }).problems.join();
    expect(at([{ name: 'three.js', text: `${LIB};${COPY}` }])).toMatch(/2 copies of the 3D library/);
    expect(at([{ name: 'three.js', text: `${THREE};${COPY};${SPRITE}` }])).toMatch(/does not hold the graph library/);
    expect(at([{ name: 'three.js', text: `${THREE};${COPY};${GRAPH}` }])).toMatch(/does not hold the sprite text/);
    expect(at([{ name: 'three.js', text: LIB }, { name: 'g.js', text: GRAPH }])).toMatch(/g\.js holds the graph library without the 3D library/);
    expect(at([{ name: 'three.js', text: LIB }, { name: 's.js', text: SPRITE }])).toMatch(/s\.js holds the sprite text without the 3D library/);
  });
  test('the library in the entry chunk, in the map chunk, in two chunks or nowhere fails', () => {
    expect(threeChunkProblems([{ name: 'entry.js', text: THREE }], 'entry.js', { required: true }).problems.join()).toMatch(/is the entry chunk/);
    expect(threeChunkProblems([{ name: 'e.js', text: '' }, { name: 'map.js', text: MAP + THREE }], 'e.js', { required: true }).problems.join()).toMatch(/habit map's layout/);
    expect(threeChunkProblems([{ name: 'e.js', text: '' }, { name: 'a.js', text: THREE }, { name: 'b.js', text: THREE }], 'e.js', { required: true }).problems.join()).toMatch(/in 2 chunks/);
    expect(threeChunkProblems([{ name: 'e.js', text: '' }], 'e.js', { required: true }).problems.join()).toMatch(/would look at nothing/);
    expect(threeChunkProblems([{ name: 'e.js', text: '' }], 'e.js', { required: false }).problems).toEqual([]);
  });

  /** A real build of a one-file app importing the library one way; its chunks as the check reads them. */
  async function built(main, view) {
    const app = mkdtempSync(join(tmpdir(), `${tempPrefix('app')}three-`));
    made.push(app);
    writeFileSync(join(app, 'main.js'), main);
    if (view !== undefined) writeFileSync(join(app, 'view.js'), view);
    const outDir = join(app, 'out');
    const alias = [
      { find: /^three$/, replacement: THREE_MODULE },
      { find: /^3d-force-graph$/, replacement: GRAPH_MODULE },
      { find: /^three-spritetext$/, replacement: SPRITE_MODULE },
    ];
    await build({ root: app, configFile: false, logLevel: 'silent', resolve: { alias }, build: { write: true, outDir, emptyOutDir: true, rollupOptions: { input: join(app, 'main.js') } } });
    const names = readdirSync(join(outDir, 'assets'));
    const chunks = names.map((n) => ({ name: n, text: readFileSync(join(outDir, 'assets', n), 'utf8') }));
    return { chunks, entry: names.find((n) => n.startsWith('main-')) };
  }

  test('a dynamic import of the library is its own chunk; a static one puts it in the entry, and fails', async () => {
    const lazy = await built(`import('three').then((t) => console.log(new t.Scene().type));\n`);
    expect(threeChunkProblems(lazy.chunks, lazy.entry, { required: true, companions: false }).problems).toEqual([]);
    const eager = await built(`import { Scene } from 'three';\nconsole.log(new Scene().type);\n`);
    expect(threeChunkProblems(eager.chunks, eager.entry, { required: true, companions: false }).problems.join()).toMatch(/is the entry chunk/);
  }, 60_000);

  // The 3D view's own shape (Task 18): a module importing the graph library and the sprite text, imported dynamically.
  const VIEW = `import ForceGraph3D from '3d-force-graph';\nimport SpriteText from 'three-spritetext';\nexport const make = (el) => [ForceGraph3D()(el), new SpriteText('a')];\n`;
  test('the graph library and its sprite text, imported dynamically, are one chunk with one copy of the library; statically, they fail', async () => {
    const lazy = await built(`import('./view.js').then((m) => console.log(m.make));\n`, VIEW);
    const lazyCheck = threeChunkProblems(lazy.chunks, lazy.entry, { required: true });
    expect(lazyCheck.problems).toEqual([]);
    expect(lazyCheck.size.name).not.toBe(lazy.entry);
    const eager = await built(`import { make } from './view.js';\nconsole.log(make);\n`, VIEW);
    expect(threeChunkProblems(eager.chunks, eager.entry, { required: true }).problems.join()).toMatch(/is the entry chunk/);
  }, 120_000);
});
