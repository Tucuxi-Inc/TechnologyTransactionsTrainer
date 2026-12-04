// The words the cards use as ordinary words, for the on-device check of what a model writes in a session on the learner's
// own scenario (the finder in engine/own/identify.ts, asked by broughtIn in engine/own/read.ts):
// a capitalized word the cards never write in lower case is treated as a name. Built by the app's own build
// (vite-vocabulary.ts serves it as `virtual:ttt-vocabulary`, its own lazy chunk) and, in the tests, from the frozen or
// the bundled cards by this same function. It holds single words only, never a sentence.

/** Every word the cards write in lower case, and every all-capital token of two or more letters (the field's acronyms). */
export interface VocabularyData {
  words: string[];
  acronyms: string[];
}

// A word in lower case: lower-case letters, apostrophes and hyphens, with no letter (or apostrophe or hyphen) before it and
// no letter after it ("eBay" is not the word "e").
const LOWER_WORD = /(?<![\p{L}'’-])\p{Ll}[\p{Ll}'’-]*(?![\p{L}])/gu;
const ACRONYM = /(?<![\p{L}])\p{Lu}{2,}(?![\p{L}])/gu;

/** The vocabulary of `cards`: every string in them, at any depth, read for words. Sorted and without repeats. */
export function vocabularyData(cards: readonly unknown[]): VocabularyData {
  const words = new Set<string>();
  const acronyms = new Set<string>();
  const read = (v: unknown): void => {
    if (typeof v === 'string') {
      for (const m of v.matchAll(LOWER_WORD)) {
        const w = m[0].replace(/’/g, "'").replace(/['-]+$/, '');
        if (w) words.add(w);
      }
      for (const m of v.matchAll(ACRONYM)) acronyms.add(m[0]);
    } else if (Array.isArray(v)) v.forEach(read);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(read);
  };
  cards.forEach(read);
  return { words: [...words].sort(), acronyms: [...acronyms].sort() };
}
