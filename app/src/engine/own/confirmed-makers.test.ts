// The casts that make a Confirmed or a Cleared are written in a short list of files, and no others. A tripwire, not a wall.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, test } from 'vitest';
import type { Cleared } from '@/engine/triage/consent';
import { confirmForTriage } from '@/ui/own/SendNotice';

const SRC = join(import.meta.dirname, '..', '..');
const sources = (dir = SRC): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return sources(p);
    return /\.(?:tsx?|mts|jsx?)$/.test(name) && !/\.test\.(?:tsx?|mts|jsx?)$/.test(name) ? [p] : [];
  });
const filesWith = (re: RegExp): string[] =>
  sources()
    .filter((p) => re.test(readFileSync(p, 'utf8')))
    .map((p) => relative(SRC, p).split('\\').join('/'))
    .sort();

test('`as Confirmed` is written only in the notice and the own-text test kit', () => {
  expect(filesWith(/\bas\s+Confirmed\b/)).toEqual(['engine/own/own-test-kit.ts', 'ui/own/SendNotice.tsx']);
});

test('`as Cleared` is written only in the triage notice, the consent module and the triage test kit', () => {
  const allowed = ['engine/triage/consent.ts', 'engine/triage/triage-test-kit.ts', 'ui/triage/TriageNotice.tsx'];
  const found = filesWith(/\bas\s+Cleared\b/);
  expect(found.filter((f) => !allowed.includes(f))).toEqual([]);
  expect(found).toContain('engine/triage/consent.ts');
  expect(found).toContain('engine/triage/triage-test-kit.ts');
});

test('the triage notice, once it exists, holds exactly one cast to Cleared', () => {
  let src: string | null = null;
  try {
    src = readFileSync(join(SRC, 'ui', 'triage', 'TriageNotice.tsx'), 'utf8');
  } catch {
    src = null;
  }
  if (src !== null) expect(src.match(/\bas\s+Cleared\b/g)?.length).toBe(1);
});

test('confirmForTriage takes a Cleared, and only a Cleared', () => {
  // @ts-expect-error a plain object, even one with the right fields, is not a Cleared
  const plain = () => confirmForTriage({ triageId: 't', provider: 'scripted', model: 'm' }, 'text');
  // @ts-expect-error a string is not a Cleared
  const str = () => confirmForTriage('cleared', 'text');
  const fn: (c: Cleared, text: string) => string = confirmForTriage;
  expect(typeof plain).toBe('function');
  expect(typeof str).toBe('function');
  expect(typeof fn).toBe('function');
});
