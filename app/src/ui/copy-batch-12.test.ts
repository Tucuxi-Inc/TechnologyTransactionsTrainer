// Copy batch 12: the look-alike's two-model label (M139) and its two title forms (M140, M141), as the lead marked them (doc c920a58b,
// rev 3: label A, title C). This test holds them character for character, with the same guards as the batches before it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b12 from './copy-batch-12';
import { SECOND_LOOK_FALLBACK_FORM, SECOND_LOOK_TITLE_FORM } from '@/engine/generate-shape';

const FILE = 'copy-batch-12.ts';
const BATCH12: Array<[string, string, string]> = [
  [
    'M139', b12.BUILT_ON_EARLIER_LINE('MODEL-NOW', 'MODEL-EARLIER'),
    'This scenario, its questions and its checklist were written by AI models (MODEL-NOW, building on one by MODEL-EARLIER). No expert has reviewed them.',
  ],
  ['M140', b12.SECOND_LOOK_TITLE_FORM, '{Deal type}: {counterparty}, a second look'],
  ['M141', b12.SECOND_LOOK_FALLBACK_FORM, "{Deal type}: {name}'s question, a second look"],
];

/** The number each export's doc comment gives it ('' when it has none): an `export const`, or a re-export of one name. */
function numbersIn(file: string): Record<string, string> {
  const src = readFileSync(join(import.meta.dirname, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)\s*\nexport (?:const (\w+)|\{ (\w+) \} from)/g)) {
    out[m[2] ?? m[3]] = /^\/\*\*\s*\*?\s*(M\d+)\b/.exec(m[1])?.[1] ?? '';
  }
  for (const m of src.matchAll(/^export (?:const|function|let|var)\s+(\w+)|^export \{ (\w+) \} from/gm)) {
    const name = m[1] ?? m[2];
    if (!(name in out)) out[name] = '';
  }
  return out;
}

function frozenIds(): string[] {
  const root = join(import.meta.dirname, '..', 'test-content');
  return readdirSync(join(root, 'cards'))
    .filter((n) => n.endsWith('.json'))
    .map((n) => (JSON.parse(readFileSync(join(root, 'cards', n), 'utf8')) as { id: string }).id);
}

describe('copy batch 12', () => {
  test('every line is exported, character for character', () => {
    for (const [num, got, want] of BATCH12) expect(got, num).toBe(want);
  });

  test('the title forms have one text: the engine\'s, which the batch re-exports', () => {
    expect(b12.SECOND_LOOK_TITLE_FORM).toBe(SECOND_LOOK_TITLE_FORM);
    expect(b12.SECOND_LOOK_FALLBACK_FORM).toBe(SECOND_LOOK_FALLBACK_FORM);
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    expect(src).not.toContain(', a second look');
  });

  test('a model name goes in as given: a "$" in it is a character, never a replacement pattern', () => {
    expect(b12.BUILT_ON_EARLIER_LINE('a$&b', "c$'d")).toContain("(a$&b, building on one by c$'d)");
  });

  test('every export is numbered, and every number is in the table', () => {
    const numbers = numbersIn(FILE);
    expect(Object.keys(b12).sort()).toEqual(Object.keys(numbers).sort());
    expect(Object.values(numbers).filter((n) => n === '')).toEqual([]);
    expect(new Set(Object.values(numbers))).toEqual(new Set(BATCH12.map(([n]) => n)));
  });

  test('no line contains a card id of the frozen content', () => {
    for (const id of frozenIds()) for (const [, text] of BATCH12) expect(text.toLowerCase()).not.toContain(id.toLowerCase());
  });

  test('the header says Final, marked by the lead, 2026-12-03, on doc c920a58b rev 3, with no draft left', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    const header = /^\s*\/\*([\s\S]*?)\*\//.exec(src)?.[1] ?? '';
    expect(header).toContain('Final: marked by the lead, 2026-12-03 (doc c920a58b, rev 3');
    expect(src).not.toMatch(/\bDraft\b/);
  });
});
