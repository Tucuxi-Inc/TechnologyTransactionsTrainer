// A production build holds none of the development record of a played session's calls (src/dev/call-record.ts): the module is
// reached only through a dynamic import() behind import.meta.env.DEV, and the bundle check (scripts/check-bundle.mjs) fails a
// dist/ that holds its marker or its key prefix. The same scan as the development switch's (force-less.build.test.ts).
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { tempPrefix } from '@/test-temp';
import { CALL_RECORD_MARKER, DEV_CALLS_PREFIX } from './call-record';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const MODULE = join('dev', 'call-record.ts');
/** The test kits under src/ today, by path: exactly these are skipped, so no shipped file can be skipped by its name. */
const TEST_KITS = [join('engine', 'own', 'own-test-kit.ts'), join('ui', 'session', 'session-test-kit.tsx'), join('ui', 'own', 'finished-test-kit.tsx')];

/** Every shipped source file under `root`: tests, the listed test kits and the frozen test content left out. */
const shipped = (root: string, dir = root): [string, string][] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    const f = relative(root, p);
    if (statSync(p).isDirectory()) return f === 'test-content' ? [] : shipped(root, p);
    if (!/\.(?:tsx?|mts|jsx?)$/.test(name) || /\.test\.(?:tsx?|mts|jsx?)$/.test(name) || TEST_KITS.includes(f)) return [];
    return [[f, readFileSync(p, 'utf8')]];
  });

const NAMES = /dev\/call-record/g;
/** A dynamic import of the module, whose own text starts with a development guard in the 400 characters before it. */
const guarded = (src: string, at: number) => /import\.meta\.env\.DEV\b/.test(src.slice(Math.max(0, at - 400), at)) && /^import\s*\(\s*['"]@\/dev\/call-record['"]\s*\)/.test(src.slice(at));
/** The text with its comments blanked (same length), so that a sentence naming the module is not an import of it. */
const code = (src: string) => src.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => ' '.repeat(c.length));
/** Each shipped file that reaches the module other than by a guarded dynamic import() (a type-only import is erased and allowed). */
const breaches = (root: string): string[] =>
  shipped(root).flatMap(([f, text]) => {
    if (f === MODULE) return [];
    const src = code(text);
    const out: string[] = [];
    for (const m of src.matchAll(NAMES)) {
      const line = src.slice(src.lastIndexOf('\n', m.index) + 1, src.indexOf('\n', m.index));
      if (/^\s*(?:import|export)\s+type\b/.test(line)) continue;
      const start = src.lastIndexOf('import', m.index);
      if (start < 0 || !guarded(src, start)) out.push(`${f}: reaches the development record outside a guarded import()`);
    }
    return out;
  });

describe('a production build holds none of it', () => {
  test('no shipped file reaches the module but by a dynamic import() behind import.meta.env.DEV', () => {
    expect(breaches(SRC)).toEqual([]);
    // And some file does reach it (the scan looks at something): the session screen, in the guarded form.
    const view = readFileSync(join(SRC, 'ui', 'session', 'SessionView.tsx'), 'utf8');
    expect(view).toMatch(/import\.meta\.env\.DEV[\s\S]{0,400}import\(\s*['"]@\/dev\/call-record['"]\s*\)/);
  });

  test('the scan catches the module imported outside the guard, however it is written', () => {
    const root = mkdtempSync(join(tmpdir(), tempPrefix('app')));
    try {
      const plant = (f: string, src: string) => {
        mkdirSync(join(root, dirname(f)), { recursive: true });
        writeFileSync(join(root, f), src);
      };
      plant('a/static.tsx', "import { watchProvider } from '@/dev/call-record';\nexport const x = watchProvider;\n");
      plant('a/bare.ts', "import '@/dev/call-record';\n");
      plant('a/reexport.ts', "export { watchProvider } from '@/dev/call-record';\n");
      plant('a/unguarded.tsx', "export const load = () => import('@/dev/call-record');\n");
      plant('a/far.tsx', `if (import.meta.env.DEV) { x(); }\n${'// pad\n'.repeat(80)}export const load = () => import('@/dev/call-record');\n`);
      plant('a/relative.ts', "export const load = () => import('../dev/call-record');\n");
      // Not breaches: the guarded form, and a type-only import.
      plant('a/guarded.tsx', "export function f() { if (import.meta.env.DEV) { import('@/dev/call-record').then((m) => m); } }\n");
      plant('a/types.ts', "import type { CallRecord } from '@/dev/call-record';\n");
      expect(breaches(root).sort()).toEqual(
        ['bare.ts', 'far.tsx', 'reexport.ts', 'relative.ts', 'static.tsx', 'unguarded.tsx'].map((f) => `${join('a', f)}: reaches the development record outside a guarded import()`),
      );
    } finally {
      rmSync(root, { recursive: true });
    }
  });

  test('the bundle check looks for the module\'s marker and its key prefix', () => {
    const check = readFileSync(join(SRC, '..', 'scripts', 'check-bundle.mjs'), 'utf8');
    expect(check).toContain(`'${CALL_RECORD_MARKER}'`);
    expect(check).toContain(`'${DEV_CALLS_PREFIX}'`);
    // The marker is written in the module, and nowhere else in what ships; the key prefix too.
    expect(shipped(SRC).filter(([f, s]) => f !== MODULE && s.includes(CALL_RECORD_MARKER)).map(([f]) => f)).toEqual([]);
    expect(shipped(SRC).filter(([f, s]) => f !== MODULE && s.includes(DEV_CALLS_PREFIX)).map(([f]) => f)).toEqual([]);
    expect(readFileSync(join(SRC, MODULE), 'utf8')).toContain(`'${CALL_RECORD_MARKER}'`);
  });
});
