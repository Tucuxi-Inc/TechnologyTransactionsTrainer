// Copy batch 9: the Mac app's lines M101 to M105 (M4 Task 1), the web key's M106b to M111 (M4 Task 4b) and M121 to M123 (M4 Task 2),
// and M124 to M127 (Task 4b's fix round: the stored key's step and the passphrase rules), marked final by the lead except M103 and
// M121 to M127. This test holds them character for character, as copy-batch-7.test.ts held
// batch 7, with the same wording, spelling and frozen-id guards over every export.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import * as b9 from './copy-batch-9';

const FILE = 'copy-batch-9.ts';
const BATCH9: Array<[string, string, string]> = [
  ['M101', b9.KEY_MAC_LINE, "Your key is kept in this Mac's Keychain. The app's screens never see it."],
  ['M102', b9.KEY_MAC_READ_FAILED, 'The key could not be read from the Keychain. Enter it again to go on.'],
  ['M103', b9.RELEASES_LINK, 'Releases page'],
  ['M104', b9.RELEASES_NOTE, 'Opens the releases page in your browser. The app never checks for updates on its own.'],
  ['M105', b9.OUTSIDE_LINK_FAILED, 'That link could not be opened.'],
  [
    'M106b',
    b9.KEY_WEB_LINE,
    'A browser has no Keychain. Unless you choose Remember on this device, your key is kept in memory and is gone when this tab closes. For a key kept securely, use the Mac app.',
  ],
  ['M107', b9.REMEMBER_KEY, 'Remember on this device'],
  [
    'M108',
    b9.REMEMBER_KEY_NOTE,
    'Your key is stored in this browser, encrypted under a passphrase you choose. Anyone who has this browser and your passphrase can read it.',
  ],
  ['M109', b9.PASSPHRASE_LABEL, 'Passphrase'],
  ['M110', b9.PASSPHRASE_FAILED, 'That passphrase does not open the stored key. Try again, or forget the stored key and enter it again.'],
  ['M111', b9.FORGET_STORED_KEY, 'Forget the stored key'],
  ['M121', b9.KEY_MAC_SAVE_FAILED, 'The key could not be saved to the Keychain. Nothing was changed. Try again.'],
  ['M122', b9.KEY_MAC_MISSING, 'No key is saved in the Keychain yet. Enter it to go on.'],
  ['M123', b9.KEY_MAC_SETUP_LINE, "When you save it, your key is kept in this Mac's Keychain, where the app's screens cannot read it."],
  ['M124', b9.STORED_KEY_STEP, 'A key is stored on this device. Enter your passphrase to use it.'],
  ['M125', b9.PASSPHRASE_TOO_SHORT, 'Use at least 8 characters.'],
  ['M126', b9.PASSPHRASE_AGAIN_LABEL, 'Passphrase again'],
  ['M127', b9.PASSPHRASES_DIFFER, 'The two passphrases are not the same.'],
  ['M112', b9.TAUGHT_BACK_ROW('placeholder'), 'Taught back, placeholder'],
  ['M113', b9.PART_IN_YOUR_WORDS('placeholder'), 'placeholder, in your words:'],
  ['M114', b9.NOTHING_CREDITED, 'Nothing was credited in this try.'],
  ['M115', b9.SAMPLE_PROVIDER_HINT, "You'll choose an AI provider after this sample. The sample is scripted and sends nothing."],
  ['M134', b9.TEACH_PART_ANSWER_NAME, "Your answer to the first-year's question"],
];

/** The number each `export const`'s doc comment gives it ('' when it has none); any other export is found and fails below. */
function numbersIn(file: string): Record<string, string> {
  const src = readFileSync(join(import.meta.dirname, file), 'utf8');
  const out: Record<string, string> = {};
  for (const m of src.matchAll(/(\/\*\*(?:(?!\*\/)[\s\S])*\*\/)\s*\nexport const (\w+)/g)) {
    out[m[2]] = /^\/\*\*\s*\*?\s*(M\d+[a-z]?)\b/.exec(m[1])?.[1] ?? '';
  }
  for (const m of src.matchAll(/^export (?:const|function|let|var)\s+(\w+)/gm)) if (!(m[1] in out)) out[m[1]] = '';
  for (const m of src.matchAll(/^export \{([^}]*)\}/gm)) for (const n of m[1].split(',').map((s) => s.trim()).filter(Boolean)) out[n] = '';
  return out;
}

/** Every text the module exports, whatever its form. */
function everyExportedText(): Array<{ label: string; text: string }> {
  return Object.entries(b9 as Record<string, unknown>).map(([name, v]) => {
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

describe('copy batch 9', () => {
  test('every line is exported, character for character', () => {
    for (const [num, got, want] of BATCH9) expect(got, num).toBe(want);
  });

  test('every export is a numbered line, and the numbers are exactly the table\'s', () => {
    const numbers = numbersIn(FILE);
    expect(Object.keys(b9).sort()).toEqual(Object.keys(numbers).sort());
    for (const name of Object.keys(b9)) expect(numbers[name], `${name} has no number in its doc comment`).toMatch(/^M\d+[a-z]?$/);
    expect(new Set(Object.values(numbers))).toEqual(new Set(BATCH9.map(([n]) => n)));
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

  test('the header says Final, marked by the lead, 2026-12-02, with no draft left in the file', () => {
    const src = readFileSync(join(import.meta.dirname, FILE), 'utf8');
    const head = src.slice(0, src.indexOf('*/'));
    // The header's lines, joined: the sentence may be wrapped across them.
    const said = head.split('\n').map((l) => l.replace(/^\s*\/?\*+\s?/, '').trim()).join(' ');
    expect(said).toContain('Final: marked by the lead, 2026-12-02.');
    expect(said).not.toMatch(/Draft:|except|drafts until/);
    // No line of the batch still calls itself a draft.
    expect(src).not.toMatch(/\bDraft\b/);
  });
});
