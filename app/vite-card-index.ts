// The catalog's index, built by the app's own build: a Vite plugin serving `virtual:ttt-card-index`, read
// from cards/*.json (never _order.json or orchestration.json) and scenarios/*.json when Vite starts (dev,
// build and Vitest alike) and again when a card or scenario file changes in dev. No validation of the cards
// here: that is the loader's job, on the device and in the suite. "What selection reads" is compactOf's,
// defined once. Of cards/orchestration.json it takes the trigger marks and the depth statements, and only when the whole
// file passes its check; a file that fails gives neither and one warning line, never a failed build. The depth index (ids,
// tags, whose call; no text) goes in the index module; each habit's statement texts are their own module,
// `virtual:ttt-depth/<habit id>`, imported only dynamically, so each is a chunk of its own.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import type { CompactCard } from './src/content/compact.ts';
import { compactOf, isCardFile, ORCHESTRATION_FILE, sampleCardIds } from './src/content/compact.ts';
import type { DepthIndex, DepthProse } from './src/content/depth.ts';
import { depthFrom, packDepth } from './src/content/orchestration-index.ts';
import { marksFrom, orchestrationCardsOf } from './src/content/trigger-marks.ts';
import type { TriggerMarks } from './src/content/trigger-marks.ts';

export const CARD_INDEX_ID = 'virtual:ttt-card-index';
const RESOLVED = `\0${CARD_INDEX_ID}`;
/** A habit's depth statements: `virtual:ttt-depth/<habit id>`, whose default export is its prose by statement id. */
export const DEPTH_PREFIX = 'virtual:ttt-depth/';
const RESOLVED_DEPTH = `\0${DEPTH_PREFIX}`;
/** The tests' frozen content (cards/ and orchestration.json), whose depth index and prose the end-to-end build is given. */
const TEST_CONTENT_ROOT = fileURLToPath(new URL('./src/test-content', import.meta.url));

const jsonFiles = (dir: string) =>
  readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort();

/** What the build takes of an orchestration file. */
interface Taken {
  marks: TriggerMarks;
  depth: DepthIndex;
  prose: Record<string, Record<string, DepthProse>>;
}
const NOTHING: Taken = { marks: {}, depth: {}, prose: {} };

/**
 * What a build did with cards/orchestration.json, for scripts/check-bundle.mjs: written outside dist/, one file per output
 * folder, by the build that made that folder. `accepted`: the file was there and passed its check; `habits`: how many habits'
 * statements became chunks. Two more fields tie the record to what it describes, so it cannot be read against another build
 * or another version of the file: `file`, the sha-256 of the file's bytes as the build read them (null with no file), and
 * `entry`, the entry chunk's file name in that build. No text and no id of the file.
 */
export interface DepthBuildRecord {
  accepted: boolean;
  habits: number;
  file: string | null;
  entry: string;
}
/** Where the build writes its records: under the app's node_modules, never in dist/. */
export const BUILD_RECORD_DIR = fileURLToPath(new URL('./node_modules/.ttt/depth-build', import.meta.url));
/** The record of the build whose output folder is `outDir` (the check computes the same name). */
export const recordFileFor = (recordDir: string, outDir: string) => join(recordDir, `${createHash('sha256').update(resolve(outDir)).digest('hex').slice(0, 16)}.json`);
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

/**
 * The trigger marks and the depth statements of the orchestration file at `file`, checked against these cards: none when
 * there is no such file, and none, with one warning line naming the first problem, when it cannot be read or fails its check.
 */
function orchestrationAt(file: string, label: string, compact: CompactCard[], warn: (line: string) => void): Taken & { accepted: boolean; fileHash: string | null } {
  if (!existsSync(file)) return { ...NOTHING, accepted: false, fileHash: null };
  const unused = 'so neither its trigger marks nor its depth statements are used';
  const bytes = readFileSync(file);
  const fileHash = sha256(bytes);
  let raw: unknown;
  try {
    raw = JSON.parse(bytes.toString('utf8'));
  } catch (e) {
    warn(`${label} could not be read as JSON, ${unused}: ${(e as Error).message}`);
    return { ...NOTHING, accepted: false, fileHash };
  }
  const cards = orchestrationCardsOf(compact);
  // depthFrom runs the whole check and the rule on the app's ids; a file it refuses gives nothing at all.
  const { index, prose, problems } = depthFrom(raw, cards);
  if (problems.length > 0) {
    warn(`${label} fails its check, ${unused}: ${problems[0]}`);
    return { ...NOTHING, accepted: false, fileHash };
  }
  // The same check, passed: marksFrom cannot fail where depthFrom passed.
  const { marks } = marksFrom(raw, cards);
  return { marks, depth: index, prose, accepted: true, fileHash };
}

/** The compact entries of every card file in `cardsDir`. */
function compactAt(cardsDir: string, root: string): { compact: CompactCard[]; cards: { name: string; card: unknown }[] } {
  const read = (name: string) => {
    try {
      return JSON.parse(readFileSync(join(cardsDir, name), 'utf8'));
    } catch (e) {
      throw new Error(`${cardsDir.slice(root.length + 1)}/${name} could not be read as JSON: ${(e as Error).message}`);
    }
  };
  const cards = jsonFiles(cardsDir)
    .filter(isCardFile)
    .map((name) => ({ name, card: read(name) }));
  const compact = cards.map(({ name, card }) => {
    try {
      return compactOf(card, name);
    } catch (e) {
      throw new Error(`cards/${name} could not be indexed: ${(e as Error).message}`);
    }
  });
  return { compact, cards };
}

/**
 * The virtual modules' sources for the content under `root` (the folder holding cards/ and scenarios/): the index module, and
 * `depthSource(habit)`, the module of one habit's depth statements (it throws for a habit with none). `testContentRoot`: the
 * tests' frozen content, whose depth index and prose the index module also exports (`testDepth`, `testDepthProse`) for the
 * end-to-end build; a normal build references neither, so neither reaches its dist/ (scripts/check-bundle.mjs).
 */
export function contentIndex(
  root: string,
  warn: (line: string) => void = console.warn,
  opts: { testContentRoot?: string } = {},
): { source: string; depthSource: (habit: string) => string; taken: Omit<DepthBuildRecord, 'entry'> } {
  const scenariosDir = join(root, 'scenarios');
  const scenarios = jsonFiles(scenariosDir).map((name) => {
    try {
      return JSON.parse(readFileSync(join(scenariosDir, name), 'utf8'));
    } catch (e) {
      throw new Error(`scenarios/${name} could not be read as JSON: ${(e as Error).message}`);
    }
  });
  const { compact, cards } = compactAt(join(root, 'cards'), root);
  const sample = new Set(sampleCardIds(scenarios));
  const eager = cards.filter(({ card }) => sample.has((card as { id?: string } | null)?.id ?? '')).map(({ card }) => card);
  const taken = orchestrationAt(join(root, 'cards', ORCHESTRATION_FILE), `cards/${ORCHESTRATION_FILE}`, compact, warn);
  const test = opts.testContentRoot === undefined
    ? NOTHING
    : orchestrationAt(join(opts.testContentRoot, ORCHESTRATION_FILE), `the test content's ${ORCHESTRATION_FILE}`, compactAt(join(opts.testContentRoot, 'cards'), opts.testContentRoot).compact, warn);
  // A mark of each card's content as this build has it: its body and its depth statements, hashed. The same content gives the
  // same mark in every build; any change to either gives a new one. A session's cards kept on the device are used only while
  // their mark is the build's (content/catalog.ts `adopt`).
  const stamps = Object.fromEntries(
    cards.map(({ card }) => {
      const id = (card as { id?: string } | null)?.id ?? '';
      const prose = Object.hasOwn(taken.prose, id) ? taken.prose[id] : null;
      return [id, sha256(Buffer.from(`${JSON.stringify(card)}\n${JSON.stringify(prose)}`, 'utf8')).slice(0, 16)];
    }),
  );
  // A habit id goes into its module id encoded, so a "?", "#" or space in it is never read as a query, a fragment or a break.
  const bodies = Object.keys(taken.depth).map((habit) => `${JSON.stringify(habit)}: () => import(${JSON.stringify(`${DEPTH_PREFIX}${encodeURIComponent(habit)}`)})`);
  const source = [
    `export const compact = ${JSON.stringify(compact)};`,
    `export const eager = ${JSON.stringify(eager)};`,
    `export const marks = ${JSON.stringify(taken.marks)};`,
    // Packed (depth.ts: PackedDepth), so the device parses a smaller module at start; the app unpacks it once. Its gain is
    // in what is parsed, not over the wire (gzip already folds the repeated field names).
    `export const packedDepth = ${JSON.stringify(packDepth(taken.depth))};`,
    `export const depthBodies = {${bodies.join(', ')}};`,
    `export const stamps = ${JSON.stringify(stamps)};`,
    `export const testDepth = ${JSON.stringify(test.depth)};`,
    `export const testDepthProse = ${JSON.stringify(test.prose)};`,
    '',
  ].join('\n');
  const depthSource = (habit: string) => {
    if (!Object.hasOwn(taken.prose, habit)) throw new Error(`${DEPTH_PREFIX}${habit}: no depth statements for that card in this build`);
    return `export default ${JSON.stringify(taken.prose[habit])};\n`;
  };
  return { source, depthSource, taken: { accepted: taken.accepted, habits: Object.keys(taken.depth).length, file: taken.fileHash } };
}

/** The index module's source for the content under `root` (the folder holding cards/ and scenarios/). */
export function cardIndexSource(root: string, warn: (line: string) => void = console.warn, opts: { testContentRoot?: string } = {}): string {
  return contentIndex(root, warn, opts).source;
}

/**
 * Whether the build reads the tests' frozen content: only for the end-to-end build (`VITE_E2E=1`) and under Vitest. A normal
 * build and a dev start never read it, so nothing there can fail them.
 */
export function wantsTestContent(env: Record<string, string | undefined> = process.env): boolean {
  return env.VITE_E2E === '1' || env.VITEST !== undefined;
}

export function cardIndex(root: string, opts: { testContent?: boolean; testContentRoot?: string; warn?: (line: string) => void; recordDir?: string } = {}): Plugin {
  const dirs = [join(root, 'cards'), join(root, 'scenarios')];
  const withTest = opts.testContent ?? wantsTestContent();
  const testContentRoot = withTest ? (opts.testContentRoot ?? TEST_CONTENT_ROOT) : undefined;
  // Read once per build (or per change in dev): the index module and every habit's module come from one reading.
  let built: ReturnType<typeof contentIndex> | null = null;
  const current = () => (built ??= contentIndex(root, opts.warn ?? console.warn, { testContentRoot }));
  let outDir: string | null = null;
  return {
    name: 'ttt-card-index',
    configResolved(config) {
      outDir = config.command === 'build' ? resolve(config.root, config.build.outDir) : null;
    },
    buildStart() {
      built = null;
    },
    // A build says what it did with the orchestration file, for the bundle check, outside dist/.
    writeBundle(_options, bundle) {
      if (outDir === null) return;
      const entry = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry);
      const record: DepthBuildRecord = { ...current().taken, entry: entry?.fileName ?? '' };
      const file = recordFileFor(opts.recordDir ?? BUILD_RECORD_DIR, outDir);
      mkdirSync(join(file, '..'), { recursive: true });
      writeFileSync(file, `${JSON.stringify(record)}\n`);
    },
    resolveId: (id) => (id === CARD_INDEX_ID ? RESOLVED : id.startsWith(DEPTH_PREFIX) ? `\0${id}` : null),
    load: (id) => (id === RESOLVED ? current().source : id.startsWith(RESOLVED_DEPTH) ? current().depthSource(decodeURIComponent(id.slice(RESOLVED_DEPTH.length).split('?')[0])) : null),
    configureServer(server) {
      server.watcher.add(dirs);
      const changed = (file: string) => {
        if (!dirs.some((d) => file.startsWith(d + sep))) return;
        built = null;
        const mods = [...server.moduleGraph.idToModuleMap.entries()].filter(([id]) => id === RESOLVED || id.startsWith(RESOLVED_DEPTH)).map(([, m]) => m);
        if (mods.length === 0) return;
        for (const mod of mods) server.moduleGraph.invalidateModule(mod);
        server.ws.send({ type: 'full-reload' });
      };
      for (const event of ['add', 'change', 'unlink'] as const) server.watcher.on(event, changed);
    },
  };
}
