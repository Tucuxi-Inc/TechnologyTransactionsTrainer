// Copy batch 7, a draft: the habit map's lines M83 to M85, and the 3D view's M79 to M82 (Task 17). This test holds them character for character, as
// copy-batches-m3.test.ts holds batches 5 and 6, with the same wording, spelling and frozen-id guards over every export.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b7 from './copy-batch-7';

const FILE = 'copy-batch-7.ts';
const BATCH7: Array<[string, string, string]> = [
  ['M83', b7.MAP_FILTER_EMPTY, 'No habits or cards from this source.'],
  ['M84', b7.MAP_FAILED, 'Your habit map could not be opened.'],
  ['M85', b7.SCENARIO_UNREADABLE, 'A scenario that could not be read'],
  ['M86', b7.MAP_3D_FAILED, 'The 3D view could not be loaded, so this is the flat map.'],
  ['M79', b7.VIEW_3D, '3D'],
  ['M80', b7.MAP3D_WHOLE, 'See the whole map'],
  ['M81', b7.MAP3D_LABEL, 'A 3D drawing of your habit map. The flat map and the list show the same places and work with a keyboard.'],
  ['M82', b7.MAP3D_HINT, 'Drag to turn. Choose a place to go to it.'],
  ['M87', b7.TEACH_SAVE_FAILED, 'This teach-back could not be saved in this browser, so your map does not show it yet. Try again.'],
  ['M88', b7.TEACH_ANSWER_COUNT(7), '7 of 120 words'],
  ['M89', b7.TEACH_FIRST_YEAR_REFUSED, 'The provider declined to answer that. Try again, or change your explanation.'],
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
  return Object.entries(b7 as Record<string, unknown>).map(([name, v]) => {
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

describe('copy batch 7 (draft)', () => {
  test('every line is exported, character for character', () => {
    for (const [num, got, want] of BATCH7) expect(got, num).toBe(want);
  });

  test('every export is a numbered line, and the numbers are exactly the table\'s', () => {
    const numbers = numbersIn(FILE);
    expect(Object.keys(b7).sort()).toEqual(Object.keys(numbers).sort());
    for (const name of Object.keys(b7)) expect(numbers[name], `${name} has no number in its doc comment`).toMatch(/^M\d+$/);
    expect(new Set(Object.values(numbers))).toEqual(new Set(BATCH7.map(([n]) => n)));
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

  test('the header says Final, marked by the lead', () => {
    const head = readFileSync(join(import.meta.dirname, FILE), 'utf8').slice(0, 400);
    expect(head).toContain('Final: marked by the lead, 2026-11-27');
    expect(head).not.toMatch(/Draft:/);
  });
});
