// No source file names a card or a statement of the real set. The frozen test cards (src/test-content) are copies of a few
// real cards, so their ids are in the real set too and tests name them: those ids are allowed. Every other real card id, and
// every id of the orchestration file (a depth statement's or a branch's, whole or its tail, the app's id for it), is not.
// Read from the real folder when it is present beside the app: the card ids whenever the folder is, the statements whenever
// its orchestration file is too; each skipped when what it reads is absent.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, test } from 'vitest';
import { isCardFile, ORCHESTRATION_FILE } from '@/content/compact';

const SRC = import.meta.dirname;
const CARDS = join(SRC, '..', '..', 'cards');
const TEST_CONTENT = join(SRC, 'test-content');

/** Every file under src/ but the frozen test content, by path. */
function sourceFiles(dir = SRC): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (p === TEST_CONTENT) return [];
    return statSync(p).isDirectory() ? sourceFiles(p) : [p];
  });
}

/** Every `id` the orchestration file holds, at any depth. */
function idsIn(x: unknown, out: string[] = []): string[] {
  if (Array.isArray(x)) for (const y of x) idsIn(y, out);
  else if (x !== null && typeof x === 'object') {
    const id = (x as { id?: unknown }).id;
    if (typeof id === 'string') out.push(id);
    for (const v of Object.values(x)) idsIn(v, out);
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The id as a whole token: not part of a longer id or word. */
const token = (id: string) => new RegExp(`(?<![A-Za-z0-9_-])${escape(id)}(?![A-Za-z0-9_-])`);

/**
 * Found by the search when this test was written (2026-11-23) and handed back to the lead, not rewritten: how many real card
 * ids each file names (the ids are not repeated here, since this file would then name them). In the first, a test's comment
 * and its expected list; in the second, a word in a local model's recorded reply. Exact: a new finding fails, and so does
 * one of these once it is gone.
 */
const HANDED_BACK: Record<string, number> = {
  'engine/own/identify.test.ts': 2,
  'engine/fixtures/generated-situation.bad.local-run7.json': 1,
};

/**
 * Which checks run, by what is present (`exists` is asked of a path): the card-id check whenever the cards folder is, the
 * statement check whenever its orchestration file is too. A cards folder without that file still has its card ids checked.
 */
function checksToRun(cards: string, exists: (path: string) => boolean): { cards: boolean; statements: boolean } {
  return { cards: exists(cards), statements: exists(cards) && exists(join(cards, ORCHESTRATION_FILE)) };
}
const RUN = checksToRun(CARDS, existsSync);

/** Each source file's words (the text split on every character that cannot be part of an id but the dot) and its text. */
function sources(): { at: string; words: Set<string>; text: string }[] {
  const files = sourceFiles();
  expect(files.length).toBeGreaterThan(100);
  return files.map((f) => {
    const text = readFileSync(f, 'utf8');
    return { at: relative(SRC, f), words: new Set(text.split(/[^A-Za-z0-9_-]+/)), text };
  });
}

describe('the real set', () => {
  test('the card-id check runs whenever the cards folder is present, the statement check whenever its orchestration file is', () => {
    const folder = '/made-up/cards';
    const file = join(folder, ORCHESTRATION_FILE);
    expect(checksToRun(folder, (p) => p === folder)).toEqual({ cards: true, statements: false });
    expect(checksToRun(folder, (p) => p === folder || p === file)).toEqual({ cards: true, statements: true });
    expect(checksToRun(folder, () => false)).toEqual({ cards: false, statements: false });
    expect(checksToRun(folder, (p) => p === file)).toEqual({ cards: false, statements: false });
  });

  test.skipIf(!RUN.cards)('no source file names a card of the real set', () => {
    const real = readdirSync(CARDS).filter(isCardFile).map((n) => (JSON.parse(readFileSync(join(CARDS, n), 'utf8')) as { id: string }).id);
    const ours = new Set(readdirSync(join(TEST_CONTENT, 'cards')).map((n) => (JSON.parse(readFileSync(join(TEST_CONTENT, 'cards', n), 'utf8')) as { id: string }).id));
    // One-word ids are not searched: each is a plain legal term, used as an ordinary word, that no search can tell from prose.
    const cards = real.filter((id) => !ours.has(id) && id.includes('-'));
    expect(cards.length).toBeGreaterThan(100);
    const byFile: Record<string, number> = {};
    for (const { at, words } of sources()) for (const id of cards) if (words.has(id)) byFile[at] = (byFile[at] ?? 0) + 1;
    expect(byFile).toEqual(HANDED_BACK);
  });

  test.skipIf(!RUN.statements)('no source file names a statement of the real set', () => {
    const statements = idsIn(JSON.parse(readFileSync(join(CARDS, ORCHESTRATION_FILE), 'utf8')));
    const tails = [...new Set(statements.map((id) => id.slice(id.lastIndexOf('.') + 1)))];
    expect(statements.length).toBeGreaterThan(100);
    // A whole token, as `token` reads it: a file's statement id holds dots, so it is found as text first, then checked as a token.
    const found: string[] = [];
    for (const { at, words, text } of sources()) {
      for (const id of tails) if (words.has(id)) found.push(`${at}: statement ${id}`);
      for (const id of statements) if (text.includes(id) && token(id).test(text)) found.push(`${at}: statement ${id}`);
    }
    expect(found).toEqual([]);
    // A scan, not a wait: every statement id of the real set against the text of every source file (about 2 s alone). Under a
    // full parallel run it passed the 5 s default once (2026-11-26), so it has its own limit; nothing in it waits on time.
  }, 30_000);
});
