// Copy batch 11, a draft: the notices page's two lines, M135 and M136 (M4 Task 8). This test holds them character for character, with
// the same guards as the batches before it, and that the file still says it is a draft until the lead marks it.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b11 from './copy-batch-11';

const FILE = 'copy-batch-11.ts';
const BATCH11: Array<[string, string, string]> = [
  ['M135', b11.MAPPER_ACK, 'The method behind the habit map comes from the Public Reasoning Mapper.'],
  ['M136', b11.NOTICES_HEADING, 'Notices'],
  ['M137', b11.HIDE_THE_READ('{habit}'), 'Hide the read for {habit}'],
  ['M138', b11.FULL_NAME, 'full name:'],
];

/** The number each `export const`'s doc comment gives it ('' when it has none). */
function numbersIn(file: string): Record<string, string> {
  const src = readFileSync(join(import.meta.dirname, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)\s*\nexport const (\w+)/g)) {
    out[m[2]] = /^\/\*\*\s*\*?\s*(M\d+)\b/.exec(m[1])?.[1] ?? '';
  }
  for (const m of src.matchAll(/^export (?:const|function|let|var)\s+(\w+)/gm)) if (!(m[1] in out)) out[m[1]] = '';
  return out;
}

function frozenIds(): string[] {
  const root = join(import.meta.dirname, '..', 'test-content');
  return readdirSync(join(root, 'cards'))
    .filter((n) => n.endsWith('.json'))
    .map((n) => (JSON.parse(readFileSync(join(root, 'cards', n), 'utf8')) as { id: string }).id);
}

describe('copy batch 11', () => {
  test('every line is exported, character for character', () => {
    for (const [num, got, want] of BATCH11) expect(got, num).toBe(want);
  });

  test('the link is part of M135, once, and is what the Mapper is called', () => {
    expect(b11.MAPPER_ACK.split(b11.MAPPER_ACK_LINK)).toHaveLength(2);
    expect(b11.MAPPER_ACK_LINK).toBe('Public Reasoning Mapper');
  });

  test('every numbered line is in the table, and the only export without a number is the link, which is part of M135', () => {
    const numbers = numbersIn(FILE);
    expect(Object.keys(b11).sort()).toEqual(Object.keys(numbers).sort());
    const numbered = Object.entries(numbers).filter(([, n]) => n !== '');
    expect(new Set(numbered.map(([, n]) => n))).toEqual(new Set(BATCH11.map(([n]) => n)));
    expect(Object.entries(numbers).filter(([, n]) => n === '').map(([name]) => name)).toEqual(['MAPPER_ACK_LINK']);
  });

  test('the acknowledgement describes the method and says nothing about where these habits came from', () => {
    for (const text of [b11.MAPPER_ACK, b11.NOTICES_HEADING]) {
      expect(text).not.toMatch(/\b(emails?|corpus|sources?|skills?|derived|trained|expert|cards?|habits?\s+(?:come|came))\b/i);
    }
    expect(b11.MAPPER_ACK).toMatch(/\bmethod\b/);
  });

  test('no line contains a card id of the frozen content', () => {
    for (const id of frozenIds()) for (const text of [b11.MAPPER_ACK, b11.NOTICES_HEADING]) expect(text.toLowerCase()).not.toContain(id.toLowerCase());
  });

  test('the header says Final, marked by the lead, 2026-12-02, with no draft left', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    expect(src.slice(0, 500)).toContain('Final: marked by the lead, 2026-12-02');
    expect(src).not.toMatch(/\bDraft\b/);
  });
});
