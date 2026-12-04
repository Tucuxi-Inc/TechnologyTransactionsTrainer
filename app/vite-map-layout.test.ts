// @vitest-environment node
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import type { Rollup } from 'vite';
import { afterAll, describe, expect, test } from 'vitest';
import { layoutMap } from './src/content/map-layout.ts';
import { rawTestContent } from './src/test-content/index.ts';
import { tempPrefix } from './src/test-temp.ts';
import { MAP_ID, mapLayout, mapLayoutSource, mapRecordFileFor } from './vite-map-layout.ts';
import type { MapBuildRecord } from './vite-map-layout.ts';
// @ts-expect-error a plain .mjs module, read by check-bundle.mjs too
import { mapChunkProblems } from './scripts/map-chunk.mjs';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
const tempDir = (kind: string) => {
  const dir = mkdtempSync(join(tmpdir(), `${tempPrefix('app')}${kind}-`));
  made.push(dir);
  return dir;
};

const stub = (id: string, kind: 'habit' | 'topic', extra: Record<string, unknown> = {}) => ({
  id, kind, name: `Name of ${id}`,
  provenance: { origin: 'expert_work', reviewed: true, reviewer: 'A Reviewer Name', reviewed_on: '2026-01-02', source_skill: 'a-private-source-skill' },
  ...(kind === 'habit'
    ? { layer: 'expert', tier: 2, depth: 'teaching', links: { comes_after: [], works_with: [], general_moves: [] } }
    : { links: { works_with: [] } }),
  ...extra,
});

/** A content folder whose cards/ holds two stub cards, the order file and the orchestration file. */
function fixtureRoot(): string {
  const root = tempDir('map');
  mkdirSync(join(root, 'cards'));
  writeFileSync(join(root, 'cards', 'stub-h.json'), JSON.stringify(stub('stub-h', 'habit')));
  writeFileSync(join(root, 'cards', 'stub-t.json'), JSON.stringify(stub('stub-t', 'topic', { links: { works_with: ['stub-h'] } })));
  // The two files that are not cards, each shaped like a card that would be placed if it were read as one.
  writeFileSync(join(root, 'cards', '_order.json'), JSON.stringify(stub('order-stub', 'habit')));
  writeFileSync(join(root, 'cards', 'orchestration.json'), JSON.stringify(stub('orchestration-stub', 'topic')));
  return root;
}
const layoutOf = (source: string): unknown => {
  const out: Record<string, unknown> = {};
  new Function('exports', source.replace(/^export const (\w+) =/gm, 'exports.$1 ='))(out);
  return out.layout;
};

describe('the map plugin', () => {
  test('it serves the layout of cards/*.json, never _order.json or orchestration.json', () => {
    const root = fixtureRoot();
    const layout = layoutOf(mapLayoutSource(root, { testContent: false })) as ReturnType<typeof layoutMap>;
    expect(layout.nodes.map((n) => n.id).sort()).toEqual(['stub-h', 'stub-t']);
    expect(layout).toEqual(JSON.parse(JSON.stringify(layoutMap([stub('stub-h', 'habit'), stub('stub-t', 'topic', { links: { works_with: ['stub-h'] } })]))));
    expect(JSON.stringify(layout)).not.toMatch(/source_skill|reviewer|reviewed_on|a-private-source-skill/);
  });

  test('in the end-to-end build it reads the frozen content instead of cards/', () => {
    const root = fixtureRoot();
    const layout = layoutOf(mapLayoutSource(root, { testContent: true })) as ReturnType<typeof layoutMap>;
    expect(layout.nodes.map((n) => n.id).sort()).not.toContain('stub-h');
    expect(layout).toEqual(JSON.parse(JSON.stringify(layoutMap(rawTestContent().cards as unknown[]))));
    expect(layout.nodes.length).toBeGreaterThan(0);
  });

  test('the map module is its own chunk, not in the entry', async () => {
    const root = fixtureRoot();
    const app = tempDir('mapbuild');
    writeFileSync(join(app, 'main.js'), `export const load = () => import('${MAP_ID}');\nload().then((m) => console.log(m.layout.nodes.length));\n`);
    const result = (await build({
      root: app, configFile: false, logLevel: 'silent', plugins: [mapLayout(root, { testContent: false })],
      build: { write: false, minify: true, rollupOptions: { input: join(app, 'main.js') } },
    })) as Rollup.RollupOutput | Rollup.RollupOutput[];
    const output = (Array.isArray(result) ? result[0]! : result).output;
    const chunks = output.filter((o): o is Rollup.OutputChunk => o.type === 'chunk');
    const entry = chunks.find((c) => c.isEntry)!;
    expect(chunks.length).toBeGreaterThan(1);
    const files = chunks.map((c) => ({ name: c.fileName, text: c.code }));
    // The entry holds no map; one other chunk does; check-bundle's rule reads that of this very output.
    expect(mapChunkProblems(files, entry.fileName, { required: true })).toEqual([]);
    expect(files.filter((f) => f.name !== entry.fileName && f.text.includes('modelAdditions'))).toHaveLength(1);
    expect(entry.code).not.toContain('modelAdditions');
  });
});

describe('the map plugin build record', () => {
  /** A real build (written to disk) of a one-file app, with or without the map imported; its record is read back. */
  async function built(withMap: boolean) {
    const root = fixtureRoot();
    const app = tempDir('maprec');
    const recordDir = tempDir('maprecords');
    const outDir = join(app, 'out');
    writeFileSync(join(app, 'main.js'), withMap ? `import('${MAP_ID}').then((m) => console.log(m.layout.nodes.length));\n` : `console.log('no map here');\n`);
    await build({
      root: app, configFile: false, logLevel: 'silent', plugins: [mapLayout(root, { testContent: false, recordDir })],
      build: { write: true, outDir, emptyOutDir: true, rollupOptions: { input: join(app, 'main.js') } },
    });
    const record = JSON.parse(readFileSync(mapRecordFileFor(recordDir, outDir), 'utf8')) as MapBuildRecord;
    const entry = readdirSync(join(outDir, 'assets')).filter((n) => n.startsWith('main-'));
    return { record, entry: entry.map((n) => `assets/${n}`) };
  }

  test('the record says the map was reached when the app imports it, and was not when it does not, and names the entry chunk', async () => {
    const yes = await built(true);
    expect(yes.record.imported).toBe(true);
    expect(yes.entry).toEqual([yes.record.entry]);
    const no = await built(false);
    expect(no.record.imported).toBe(false);
    expect(no.entry).toEqual([no.record.entry]);
  });
});

describe('the bundle check for the map chunk', () => {
  const mapText = 'export const layout={nodes:[{id:"x",row:"t",modelAdditions:!1}]}';
  const entry = { name: 'index-1.js', text: 'import("./map-2.js")' };
  const map = { name: 'map-2.js', text: mapText };

  test('a map chunk apart from the entry, with none of the provenance fields, passes', () => {
    expect(mapChunkProblems([entry, map], 'index-1.js', { required: true })).toEqual([]);
  });

  test('a map in the entry chunk fails', () => {
    const problems: string[] = mapChunkProblems([{ name: 'index-1.js', text: mapText }], 'index-1.js', { required: true });
    expect(problems.join('\n')).toContain('entry chunk');
  });

  test('a map chunk that holds source_skill, reviewer or reviewed_on fails, for each', () => {
    for (const word of ['source_skill', 'reviewer', 'reviewed_on']) {
      const problems: string[] = mapChunkProblems([entry, { name: 'map-2.js', text: `${mapText};var a={${word}:1}` }], 'index-1.js', { required: true });
      expect(problems.join('\n')).toContain(word);
    }
  });

  test('a card name that uses the word reviewer is not a reviewer field', () => {
    const text = 'export const layout={nodes:[{id:"x",name:"Ask the reviewer for a second look",row:"t",modelAdditions:!1}]}';
    expect(mapChunkProblems([entry, { name: 'map-2.js', text }], 'index-1.js', { required: true })).toEqual([]);
  });

  test('no map chunk fails where the app imports one, and passes where it does not yet', () => {
    expect(mapChunkProblems([entry], 'index-1.js', { required: true }).join('\n')).toContain('no chunk');
    expect(mapChunkProblems([entry], 'index-1.js', { required: false })).toEqual([]);
  });
});
