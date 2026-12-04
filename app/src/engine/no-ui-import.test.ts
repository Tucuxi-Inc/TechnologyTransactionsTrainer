import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { MODEL_PLACED_CONFIRMED as fromUi } from '@/ui/copy-batch-4';
import { MODEL_PLACED_CONFIRMED as fromEngine } from '@/engine/less-point';

/** Every value or type import (or re-export) in a source text whose module is under ui/. */
export const uiImports = (text: string): string[] =>
  [...text.matchAll(/(?:import|export)\s[^;]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)]
    .map((m) => m[1] ?? m[2])
    .filter((p) => /^@\/ui(\/|$)/.test(p) || /(^|\/)ui\//.test(p));

const dirs = [`${__dirname}`, `${__dirname}/../content`];
const files = dirs.flatMap((d) => readdirSync(d).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => `${d}/${f}`));

describe('the engine and the content take nothing from ui/', () => {
  test('the detector sees an import from ui', () => {
    expect(uiImports(`import { A } from '@/ui/copy-batch-4';`)).toEqual(['@/ui/copy-batch-4']);
    expect(uiImports(`import type { A } from "../ui/x";`)).toEqual(['../ui/x']);
    expect(uiImports(`export { A } from '@/ui/x';`)).toEqual(['@/ui/x']);
    expect(uiImports(`import { A } from '@/engine/x';`)).toEqual([]);
  });

  test.each(files)('%s imports nothing from ui/', (file) => {
    expect(uiImports(readFileSync(file, 'utf8'))).toEqual([]);
  });

  test('W1 has one text: the engine\'s, which the copy batch re-exports', () => {
    expect(fromUi).toBe(fromEngine);
    expect(readFileSync(`${__dirname}/../ui/copy-batch-4.ts`, 'utf8')).not.toContain('An AI model matched');
  });
});
