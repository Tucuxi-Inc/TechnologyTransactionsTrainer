// Copy batch 10: the agreement screen's lines M128 to M133 (M4 Task 7), marked by the lead 2026-12-02. This test holds them character
// for character, as copy-batch-7.test.ts holds batch 7, with the same wording, spelling and frozen-id guards over every export.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b10 from './copy-batch-10';

const FILE = 'copy-batch-10.ts';
const BATCH10: Array<[string, string, string]> = [
  ['M128', b10.AGREE, 'I agree'],
  ['M129', b10.DISAGREE, 'I do not agree'],
  ['M130', b10.DISAGREED, 'Then the app cannot be used. You can close this window. If you change your mind, choose "I agree".'],
  ['M131', b10.COPYRIGHT, '© 2026 Tucuxi, Inc. All rights reserved.'],
  ['M132', b10.AGREEMENT_HEADING, 'Before you begin'],
  ['M133', b10.TERMS_OF('2026-12-02'), 'Terms of 2026-12-02.'],
];

/** The number each `export const`'s doc comment gives it ('' when it has none); any other export is found and fails below. */
function numbersIn(file: string): Record<string, string> {
  const src = readFileSync(join(import.meta.dirname, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)\s*\nexport const (\w+)/g)) {
    out[m[2]] = /^\/\*\*\s*\*?\s*(M\d+)\b/.exec(m[1])?.[1] ?? '';
  }
  for (const m of src.matchAll(/^export (?:const|function|let|var)\s+(\w+)/gm)) if (!(m[1] in out)) out[m[1]] = '';
  for (const m of src.matchAll(/^export \{([^}]*)\}/gm)) for (const n of m[1].split(',').map((s) => s.trim()).filter(Boolean)) out[n] = '';
  return out;
}

/** Every text the module exports, whatever its form. */
function everyExportedText(): Array<{ label: string; text: string }> {
  return Object.entries(b10 as Record<string, unknown>).map(([name, v]) => {
    const text = typeof v === 'function' ? (v as (...a: string[]) => string)('placeholder', 'placeholder') : v;
    expect(typeof text, name).toBe('string');
    return { label: name, text: text as string };
  });
}

/** The frozen test content's card ids, statement ids and their tails. */
function frozenIds(): string[] {
  const root = join(import.meta.dirname, '..', 'test-content');
  const cards = readdirSync(join(root, 'cards')).filter((n) => n.endsWith('.json'))
    .map((n) => (JSON.parse(readFileSync(join(root, 'cards', n), 'utf8')) as { id: string }).id);
  const statements: string[] = [];
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x !== null && typeof x === 'object') {
      const id = (x as { id?: unknown }).id;
      if (typeof id === 'string') statements.push(id);
      Object.values(x).forEach(walk);
    }
  };
  walk(JSON.parse(readFileSync(join(root, 'orchestration.json'), 'utf8')));
  return [...new Set([...cards, ...statements, ...statements.map((s) => s.slice(s.lastIndexOf('.') + 1))])];
}

describe('copy batch 10', () => {
  test('every line is exported, character for character', () => {
    for (const [num, got, want] of BATCH10) expect(got, num).toBe(want);
  });

  test("every export is a numbered line, and the numbers are exactly the table's", () => {
    const numbers = numbersIn(FILE);
    expect(Object.keys(b10).sort()).toEqual(Object.keys(numbers).sort());
    for (const name of Object.keys(b10)) expect(numbers[name], `${name} has no number in its doc comment`).toMatch(/^M\d+$/);
    expect(new Set(Object.values(numbers))).toEqual(new Set(BATCH10.map(([n]) => n)));
  });

  test('no exported text says wrong or incorrect, a percent, a score or a rank', () => {
    for (const { label, text } of everyExportedText()) {
      expect(text, label).not.toMatch(/\b(wrong|incorrect)\b/i);
      expect(text, label).not.toMatch(/%|\bpercent|\bscor(e|es|ed|ing)\b|\brank/i);
    }
  });

  test('no exported text uses British spelling of practice, judgment, analyze or recognize', () => {
    for (const { label, text } of everyExportedText()) expect(text, label).not.toMatch(/practis|judgement|analys|recognis/i);
  });

  test('no exported text contains a card id or a statement id of the frozen content, or its tail', () => {
    const ids = frozenIds();
    expect(ids.length).toBeGreaterThan(8);
    for (const { label, text } of everyExportedText()) {
      for (const id of ids) expect(text.toLowerCase().includes(id.toLowerCase()), `${label} names ${id}`).toBe(false);
    }
  });

  test('no exported text says "source_skill", "email" or "corpus", or has the shape of an id', () => {
    for (const { label, text } of everyExportedText()) {
      expect(text, label).not.toMatch(/source_skill|\bemails?\b|\bcorpus\b/i);
      expect(text, label).not.toMatch(/\b[a-z]+(?:[._-][a-z0-9]+){2,}\b/);
    }
  });

  test('the header says Final, marked by the lead, 2026-12-02, with no draft left', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    expect(src.slice(0, 400)).toContain('Final: marked by the lead, 2026-12-02.');
    expect(src).not.toMatch(/\bDraft\b/);
  });
});
