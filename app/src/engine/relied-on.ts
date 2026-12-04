// What a written text relies on (`reliedOn`) and the word and figure rules it reads with: a leaf that imports no provider code and
// no prompt, so the route table (engine/route-table.ts), and through it the finished view, can use it under its import-graph guard.
// Moved unchanged out of engine/generate-checks.ts, which imports these from here and re-exports the ones it exported.
import { STOP_WORDS } from '@/content/index-cards';
import type { Scenario } from '@/content/schema';

/** A word that takes "es" in the plural: one ending in s, x, z, ch or sh. */
const SIBILANT = /(s|x|z|ch|sh)$/;
/**
 * The forms of a word that count as the same word: in another number. A final "es" comes off (or goes on)
 * only after s, x, z, ch or sh ("boxes" and "box", never "Andes" and "and"); a bare "s" only where four
 * letters or more are left ("rates" and "rate", never "bits" and "bit"). The rule runs the same both ways.
 */
export function sameWord(key: string, held: ReadonlySet<string>): boolean {
  const forms = [key];
  if (key.length >= 4) forms.push(`${key}s`);
  if (SIBILANT.test(key)) forms.push(`${key}es`);
  if (key.endsWith('s') && key.length - 1 >= 4) forms.push(key.slice(0, -1));
  if (key.endsWith('es') && SIBILANT.test(key.slice(0, -2))) forms.push(key.slice(0, -2));
  return forms.some((f) => held.has(f));
}

/** A word as compared: no edge punctuation, no possessive "'s". */
const bare = (raw: string) => raw.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{N}]+$/u, '').replace(/['’]s$/iu, '');

/** A word is letters, digits, apostrophes and hyphens; anything else (a space, a dash, a slash) separates words. */
const WORD = /[\p{L}\p{N}'’-]+/gu;
/** Words that end in a full stop without ending a sentence, besides a single letter ("U.S.", "e.g.", "J."). */
const ABBREVIATIONS = new Set(['inc', 'ltd', 'co']);

/**
 * A word of a text: as written (bare), lower-cased, whether it starts its sentence, the text between it and the word
 * before, and where it starts in the text.
 */
export type Token = { word: string; key: string; first: boolean; gap: string; at: number };

/** Whether the text between two words ends a sentence, given the word before it. */
function endsSentence(before: string, gap: string): boolean {
  if (/[!?]/.test(gap)) return true;
  if (!gap.includes('.')) return false;
  // A full stop right after an abbreviation or a single letter does not end the sentence.
  return !(gap.startsWith('.') && (/^\p{L}$/u.test(before) || ABBREVIATIONS.has(before.toLowerCase())));
}

/** The words of a text, bare, each with whether it starts its sentence. The own reading's checks count with it too. */
export function tokens(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    const word = bare(m[0]);
    if (word === '') continue;
    const before = out.at(-1);
    const gap = text.slice(last, m.index);
    out.push({ word, key: word.toLowerCase(), first: !before || endsSentence(before.word, gap), gap, at: m.index });
    last = m.index + m[0].length;
  }
  return out;
}

export const capitalized = (t: Token) => /^\p{Lu}/u.test(t.word);

/**
 * Whether a lower-cased word is a held word in an inflected form, the whole of the held word and one of the closed endings "ed" and
 * "ing" (the plural is `sameWord`'s, which the check always had): "rated", "rating", "stopped", "stopping". Never the held word and a
 * derivational ending ("turn", "turner"), and never a held word that merely starts the word, or that the word starts ("matt",
 * "matter"; "bill", "billing" held).
 */
export function sameForm(word: string, held: string): boolean {
  if (word === held) return true;
  if (held.length < 3) return false;
  if (word === `${held}ed` || word === `${held}ing`) return true;
  // "rated", "rating": a final "e" gives way to the ending.
  if (held.endsWith('e') && (word === `${held}d` || word === `${held.slice(0, -1)}ing`)) return true;
  // "stopped", "stopping": a final consonant after one vowel is doubled.
  if (/[^aeiou][aeiou][^aeiouwxy]$/.test(held) && (word === `${held}${held.at(-1)}ed` || word === `${held}${held.at(-1)}ing`)) return true;
  // "carried": a final "y" becomes "ied".
  if (held.endsWith('y') && word === `${held.slice(0, -1)}ied`) return true;
  return false;
}

/**
 * A token as a figure is compared: letters, digits and "$ % . , -" run together, without the punctuation that
 * ends it ("$240,000", "3.5%", "30-day", "30th", "Q3").
 */
export const FIGURE_TOKEN = /[\p{L}\p{N}$%][\p{L}\p{N}$%.,'’-]*/gu;
/**
 * The figures of a text: each token that begins with a digit or "$" (so not "Q3" or "H1", where a letter comes
 * first), whole, without its "$" and its commas and without an ordinal ending, so "$240,000" is "240,000",
 * "30th" is "30" and "30-day" is "30-day". With `distinctive`, only a figure of two digits or more, or one
 * that carries "$", "%" or a decimal point: one digit alone ("3 weeks") tells nothing.
 */
export function figuresOf(text: string, distinctive = false): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(FIGURE_TOKEN)) {
    const raw = m[0].replace(/[.,'’-]+$/u, '');
    if (!/^\$?\d/.test(raw)) continue;
    const key = raw.replace(/[$,]/g, '').replace(/^(\d+)(?:st|nd|rd|th)$/i, '$1').toLowerCase();
    if (distinctive && !((raw.match(/\d/g) ?? []).length >= 2 || /[$%.]/.test(raw))) continue;
    out.add(key);
  }
  return out;
}

/** Unit words a figure may carry in a fact, singular (ruling T5-p). */
const FIGURE_UNIT = /(?<![\p{L}\p{N}.,])\$?(\d[\d,]*(?:\.\d+)?)\s+(day|week|month|year|hour|minute|mile|seat|user|store|person|people)s?(?![\p{L}\p{N}])/giu;

/**
 * The figures of a text as `figuresOf` gives them, and (ruling T5-p) each figure followed by a unit word also in its
 * hyphenated compound: "90 days" gives "90" and "90-day", "30 days' notice" gives "30-day", "40 people" gives
 * "40-person". So a question's "90-day" matches a fact's "90 days".
 */
export function figuresWithCompounds(text: string): Set<string> {
  const out = figuresOf(text);
  for (const m of text.matchAll(FIGURE_UNIT)) {
    const unit = m[2].toLowerCase() === 'people' ? 'person' : m[2].toLowerCase();
    out.add(`${m[1].replace(/,/g, '')}-${unit}`);
  }
  return out;
}

/** The fewest letters a word needs to be compared by the rule: a shorter one is too common to give a fact away. */
export const PRESUPPOSED_LETTERS = 4;

/** Every word of a text by its key, and each part of a hyphenated word as well ("eighteen-month": "eighteen", "month"). */
export function keysWithParts(text: string): Set<string> {
  return new Set(tokens(text).flatMap((t) => [t.key, ...(t.key.includes('-') ? t.key.split('-').filter((x) => x !== '') : [])]));
}

/** Whether `held` holds a word: as it is, in another number (`sameWord`), or with "ed" or "ing" either way (`sameForm`). */
export function holdsAsWord(word: string, held: ReadonlySet<string>): boolean {
  return sameWord(word, held) || [...held].some((h) => sameForm(word, h) || sameForm(h, word));
}

/** The fewest of a fact's own words a text holds to rely on that fact (`reliedOn`). */
export const RELIES_WORDS_MIN = 2;

/**
 * The facts a written text relies on, by id, in the scenario's order (Task 20, ruling R-T20-1): the facts a learner needs to follow it.
 * A fact's own words are its content words (PRESUPPOSED_LETTERS letters or more, not on STOP_WORDS, a hyphenated word by its parts too)
 * that no other fact's text holds and that the title, the colleague's name and role, the ask and the brief do not hold, compared as
 * `holdsAsWord` compares and each counted once; its own figures are its distinctive figures (`figuresOf`) that neither the told text nor
 * another fact holds; its own names are its words capitalized and not first in their sentence, or written in capitals ("MAU"), that neither the told
 * text nor another fact holds. A text relies on a fact when it holds RELIES_WORDS_MIN of the fact's own words, one of its own figures,
 * or one of its own names capitalized as a name.
 *
 * Read from the text, not asked of the writer: the writer of the three scenarios of the gemma4 run (Task 20) states the facts it relies
 * on in their own words, which the device reads exactly, while a list it names of itself would be one more field a small model gets
 * wrong unseen. By reading, the rule named every fact those points rely on but one (a good point that ties the exclusivity "to actual
 * registration volume", one word each of two facts), and one fact a reveal does not need (a fact on the agreement's term, for "the
 * specific date they intend to move"). Its stated misses: a fact said wholly in other words, or by one word of its own; a word or a
 * figure two facts share tells neither.
 */
export function reliedOn(texts: readonly string[], s: Pick<Scenario, 'title' | 'ask' | 'brief' | 'facts'>): string[] {
  const told = `${s.title}\n${s.ask.name}\n${s.ask.role}\n${s.ask.text}\n${s.brief}`;
  const toldKeys = keysWithParts(told);
  const toldFigures = figuresWithCompounds(told);
  const text = texts.join('\n');
  const textKeys = keysWithParts(text);
  const textFigures = figuresWithCompounds(text);
  const textNames = new Set(tokens(text).filter(capitalized).map((t) => t.key));
  return s.facts.filter((f) => {
    const others = keysWithParts(s.facts.filter((g) => g.id !== f.id).map((g) => g.text).join('\n'));
    const own: string[] = [];
    for (const k of keysWithParts(f.text)) {
      if (k.length < PRESUPPOSED_LETTERS || STOP_WORDS.has(k) || holdsAsWord(k, toldKeys) || holdsAsWord(k, others)) continue;
      if (!own.some((o) => holdsAsWord(k, new Set([o])))) own.push(k);
    }
    const words = own.filter((k) => holdsAsWord(k, textKeys));
    // A figure another fact also holds names neither, as a shared word does (review L4).
    const otherFigures = figuresWithCompounds(s.facts.filter((g) => g.id !== f.id).map((g) => g.text).join('\n'));
    const figures = [...figuresOf(f.text, true)].filter((n) => !toldFigures.has(n) && !otherFigures.has(n) && textFigures.has(n));
    // A name of the fact's own (capitalized there and not first in its sentence, or written in capitals), capitalized in the text too.
    const names = tokens(f.text)
      .filter((t) => (capitalized(t) && !t.first) || /^\p{Lu}{2,}$/u.test(t.word))
      .filter((t) => !holdsAsWord(t.key, toldKeys) && !holdsAsWord(t.key, others) && !STOP_WORDS.has(t.key))
      .filter((t) => textNames.has(t.key));
    return words.length >= RELIES_WORDS_MIN || figures.length > 0 || names.length > 0;
  }).map((f) => f.id);
}
