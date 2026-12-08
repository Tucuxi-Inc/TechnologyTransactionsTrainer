// @vitest-environment jsdom
// Every module loads as the first import of a fresh graph, as the dev server may load it.
//
// The dev server evaluates the app's modules one by one in import order, so whichever module the page enters first decides the
// order of a cycle. A module on a cycle that reads an imported binding at top level (a template string, a regex, a table) throws
// "Cannot access 'X' before initialization" when the cycle is entered from the far side. A production build orders its chunks and
// hides this, and so does vitest's own module runner: its import of a binding still in its temporal dead zone gives `undefined`
// rather than throwing (vite's SSR transform wraps every export getter in try/catch). So each module here is bundled on its own,
// as the entry, with rolldown (vite's bundler), keeping every module (no tree-shaking, no minifying) and every constant as a read
// (no const inlining). The bundle runs the modules in the order native ES modules would, in one scope, so a read in the dead zone throws.
// Packages and the vite plugins' virtual modules stay imports, resolved by vitest as the app's tests resolve them.
// Not covered: a read in the dead zone across a package boundary, and `import.meta.glob`, which rolldown leaves for vitest to expand
// relative to the bundle's folder (src/test-content/raw.ts, src/provider/e2e-harness.ts): such a module loads with another glob root.
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { rolldown, type Plugin as RolldownPlugin } from 'rolldown';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { tempPrefix } from './test-temp';

const SRC = import.meta.dirname;

// Only the app's own modules are bundled: anything not relative, absolute or under the `@/` alias is left as an import, for vitest
// to resolve as the app's tests do. A stylesheet is no module of the graph's order: it is bundled as an empty module.
const isOwn = (id: string): boolean => id.startsWith('.') || id.startsWith('/') || id.startsWith('@/');
const NO_STYLE = '\0load-order-style';
const noStyles: RolldownPlugin = {
  name: 'load-order-no-styles',
  resolveId: (id) => (/\.css$/.test(id) && isOwn(id) ? NO_STYLE : null),
  load: (id) => (id === NO_STYLE ? '' : null),
};

const bundle = async (entry: string): Promise<{ code: string; moduleIds: string[] }> => {
  const build = await rolldown({
    input: entry,
    cwd: SRC,
    resolve: { alias: { '@': SRC } },
    plugins: [noStyles],
    external: (id) => !isOwn(id),
    transform: { jsx: 'react-jsx' },
    // Every module is kept, and every constant stays a read: tree-shaking or inlining would hide a read in the dead zone.
    treeshake: false,
    optimization: { inlineConst: false },
    logLevel: 'silent',
  });
  try {
    // One file: a dynamic import is bundled too, run when it is called, as the dev server would run it. No minifying: its default
    // pass removes dead code and folds constants, which would hide a read in the dead zone as tree-shaking would.
    const { output } = await build.generate({ format: 'esm', codeSplitting: false, minify: false });
    return { code: output[0].code, moduleIds: [...output[0].moduleIds] };
  } finally {
    await build.close();
  }
};

// The modules the app can load: every module of src/ the entry reaches, by a static or a dynamic import. Test kits and fixtures
// are not among them.
const MODULES = (await bundle(join(SRC, 'main.tsx'))).moduleIds
  .filter((id) => id.startsWith(SRC + sep) && /\.tsx?$/.test(id))
  .map((id) => relative(SRC, id).split(sep).join('/'))
  .sort();

// The bundles are written beside src/, so vitest resolves their imports from the app's node_modules; removed when the file ends.
// The folder's name carries this run's id. A folder an earlier, killed run left is removed once it is an hour old, so a run going
// on at the same time keeps its own.
const APP = join(SRC, '..');
const LEFT_AFTER_MS = 60 * 60 * 1000;
beforeAll(() => {
  for (const name of readdirSync(APP)) {
    if (!name.startsWith('.load-order-')) continue;
    const path = join(APP, name);
    // A run going on at the same time may remove its own folder between the listing and this look.
    const seen = statSync(path, { throwIfNoEntry: false });
    if (seen !== undefined && Date.now() - seen.mtimeMs > LEFT_AFTER_MS) rmSync(path, { recursive: true, force: true });
  }
});
let made: string | null = null;
const dir = (): string => (made ??= mkdtempSync(join(APP, `.load-order-${tempPrefix('app')}`)));
afterAll(() => {
  if (made !== null) rmSync(made, { recursive: true, force: true });
});
const load = async (entry: string, name: string): Promise<unknown> => {
  const file = join(dir(), `${name}.mjs`);
  writeFileSync(file, (await bundle(entry)).code);
  return import(/* @vite-ignore */ file);
};

describe('every module loads as the first import of a fresh graph', () => {
  it('covers the engine, the content and the app entry', () => {
    expect(MODULES).toContain('engine/generate-checks.ts');
    expect(MODULES).toContain('engine/review.ts');
    expect(MODULES).toContain('main.tsx');
    expect(MODULES).toContain('App.tsx');
    expect(MODULES.some((m) => m.startsWith('content/'))).toBe(true);
    // Reached only by a dynamic import.
    expect(MODULES).toContain('dev/force-less.ts');
    expect(MODULES.some((m) => /\.test\.tsx?$|test-kit|fixtures\//.test(m))).toBe(false);
  });

  // The harness itself: a two-module cycle in which each reads the other's constant at load throws when entered, as native modules
  // would. Were the constant inlined, or the cycle's order lost, this would load.
  it('a read in the dead zone across a cycle throws under this harness', async () => {
    const cycle = mkdtempSync(join(dir(), 'cycle-'));
    writeFileSync(join(cycle, 'a.ts'), "import { B } from './b';\nexport const A = 300;\nexport const AB = `${B}`;\n");
    writeFileSync(join(cycle, 'b.ts'), "import { A } from './a';\nexport const B = `at most ${A}`;\n");
    await expect(load(join(cycle, 'a.ts'), 'cycle-a')).rejects.toThrow(/Cannot access 'A' before initialization/);
  });

  // The same, where the entry uses nothing that reaches the module reading the constant: that module still runs first, as natively.
  // Were modules tree-shaken or minified, it would be dropped and the cycle would load.
  it('a module on the cycle the entry does not use still runs under this harness', async () => {
    const cycle = mkdtempSync(join(dir(), 'unused-'));
    writeFileSync(join(cycle, 'e.ts'), "import { A } from './a';\nexport const shown = A;\n");
    writeFileSync(join(cycle, 'a.ts'), "import { B } from './b';\nexport const A = 300;\nexport const later = () => B;\n");
    // An object literal, which tree-shaking would count free of side effects and drop with its module.
    writeFileSync(join(cycle, 'b.ts'), "import { A } from './a';\nexport const B = { max: A };\n");
    await expect(load(join(cycle, 'e.ts'), 'unused-e')).rejects.toThrow(/Cannot access 'A' before initialization/);
  });

  for (const rel of MODULES) {
    it(rel, async () => {
      // main.tsx renders into #root.
      if (rel === 'main.tsx' && !document.getElementById('root')) {
        const root = document.createElement('div');
        root.id = 'root';
        document.body.appendChild(root);
      }
      await expect(load(join(SRC, rel), rel.replace(/[/.]/g, '_'))).resolves.toBeDefined();
    }, 30_000);
  }
});
