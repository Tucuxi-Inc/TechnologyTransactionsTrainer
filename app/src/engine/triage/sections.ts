// A draft's text cut into its own sections, packed into chunks a model call can hold, and the quotes a list may carry (draft triage,
// Task 3). Engine code: it imports no UI, and DocLine as a type only. A section keeps the number the document gave it and is never
// given one; a quote on a list must be the document's own text at its own place.
import type { DocLine } from '../../doc/types';
import { CHARS_PER_TOKEN, SLOTS } from '../budget';

export interface DocSection {
  id: string;
  number: string | null;
  heading: string;
  text: string;
  start: number;
  end: number;
}

export interface DocQuote {
  sectionId: string;
  start: number;
  end: number;
  text: string;
}

/** The longest quote a learner may hold from the document. */
export const QUOTE_MAX = 300;

const HEADING_NAME_CHARS = 60;
/** A `heading: true` line is a heading only when it is shorter than this. */
const HEADING_LINE_MAX = 120;
/** What a section costs in a chunk beyond its text and heading (its id and the framing around it). */
const SECTION_OVERHEAD = 8;

/** What a clause number must be followed by to be a heading and not a sentence that happens to open with a number: a capital or a quote. */
const LEAD = String.raw`\s+(?=[A-Z"“])`;
const DOTTED = new RegExp(String.raw`^(\d+(?:\.\d+)+)[.)]?` + LEAD);
const INTEGER = new RegExp(String.raw`^(\d+)[.)]` + LEAD);
const NAMED = new RegExp(String.raw`^(?:Section|Article|§)\s?(\d+(?:\.\d+)*)[.:]?` + LEAD);
/**
 * ARTICLE or SECTION in capitals, then a clause number, at the start of a line (Task 21's second wave, the design session's call): a
 * heading as agreements set them, with or without a title after it (the title often on the next line), and with a dash between the
 * two allowed. Capitals only: an ordinary-case "Section 5 of this Agreement" is still held to NAMED's rule. The number must end there
 * ("ARTICLE 8a" does not start a section).
 *
 * A PDF's lines are visual lines, so an all-capitals body line can wrap at "SECTION 9 (INDEMNIFICATION), IN NO EVENT SHALL…" (ruling
 * R38). So after the number the line must end; or a separator (. : - – —) follow and then the line end (ruling R40: the title is on
 * the next line, and the heading is the whole line, as for a bare number); or a separator follow, then whitespace and a title; or
 * whitespace follow and the rest of the line be a short title: capital words only (letters, spaces and &, so AND, OR and OF too), no
 * comma, parenthesis or sentence punctuation, at most CAPITAL_TITLE_MAX characters. "SECTION 8-10 OF THE ACT" is none of these.
 */
const CAPITAL_TITLE_MAX = 60;
const CAPITALS = new RegExp(
  String.raw`^(?:ARTICLE|SECTION)\s+(\d+(?:\.\d+)*)` +
    String.raw`(?:\s*$|(?:[.:]?\s*[-–—]|[.:])\s*$|(?:[.:]?\s*[-–—]|[.:])\s+(?=\S)|\s+(?=\p{Lu}[\p{Lu}& ]{0,${CAPITAL_TITLE_MAX - 1}}\s*$))`,
  'u',
);
/** A valid Roman numeral I to XXXIX, then a point. */
const ROMAN = new RegExp(String.raw`^(X{0,3}(?:IX|IV|V?I{0,3}))\.` + LEAD);
/** A bare clause marker ("1.", "(2)", "3.1"): never page furniture, even when it repeats. A bare "3" is a page number and is. */
const MARKER = /^(?:\d+(?:\.\d+)+|\(?\d+[.)]|\(\d+\))$/;

/** The clause number a line's text opens with, and the text after it (null when it opens with none, or only with a number a sentence begins with). */
function numberOf(text: string): { number: string; rest: string } | null {
  for (const re of [DOTTED, INTEGER, NAMED, CAPITALS, ROMAN]) {
    const m = re.exec(text);
    if (m && m[1] !== '') return { number: m[1], rest: text.slice(m[0].length).trim() };
  }
  return null;
}

/** Lines found on three or more pages, ignoring digits, and among the first two or last two lines of each of those pages, are page furniture. */
function dropFurniture(lines: readonly DocLine[]): DocLine[] {
  const key = (l: DocLine) => l.text.replace(/\d+/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  const onPage = new Map<number, number>();
  for (const l of lines) if (l.page !== null) onPage.set(l.page, (onPage.get(l.page) ?? 0) + 1);
  const seen = new Map<string, Map<number, boolean>>();
  const index = new Map<number, number>();
  for (const l of lines) {
    if (l.page === null) continue;
    const i = index.get(l.page) ?? 0;
    index.set(l.page, i + 1);
    const edge = i < 2 || i >= (onPage.get(l.page) ?? 0) - 2;
    const k = key(l);
    const pages = seen.get(k) ?? seen.set(k, new Map()).get(k)!;
    pages.set(l.page, (pages.get(l.page) ?? true) && edge);
  }
  const furniture = (l: DocLine): boolean => {
    const pages = seen.get(key(l));
    return pages !== undefined && pages.size >= 3 && [...pages.values()].every(Boolean);
  };
  return lines.filter((l) => l.page === null || MARKER.test(l.text.trim()) || !furniture(l));
}

/** The document's lines made one text (a line break between lines) and cut into sections at its own numbers and headings. */
export function splitSections(lines: readonly DocLine[]): { docText: string; sections: DocSection[] } {
  const kept = dropFurniture(lines).filter((l) => l.text.trim() !== '');
  const docText = kept.map((l) => l.text).join('\n');
  const sections: DocSection[] = [];
  let offset = 0;
  let open: { number: string | null; heading: string; start: number; end: number } | null = null;
  const close = () => {
    if (!open) return;
    sections.push({ id: `s${sections.length + 1}`, number: open.number, heading: open.heading, text: docText.slice(open.start, open.end), start: open.start, end: open.end });
    open = null;
  };
  for (const l of kept) {
    const start = offset;
    const end = offset + l.text.length;
    offset = end + 1;
    const parsed = l.number !== null ? { number: l.number, rest: l.text } : numberOf(l.text);
    const isHeading = parsed !== null || (l.heading && l.text.length < HEADING_LINE_MAX);
    if (isHeading || open === null) {
      close();
      open = { number: parsed?.number ?? null, heading: (parsed?.rest || l.text).slice(0, HEADING_NAME_CHARS), start, end };
    } else {
      open.end = end;
    }
  }
  close();
  return { docText, sections };
}

/** 0 -> a, 25 -> z, 26 -> aa. */
function letters(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(97 + ((n - 1) % 26)) + s;
  return s;
}

const cost = (s: DocSection): number => s.text.length + s.heading.length + SECTION_OVERHEAD;

/** A section too long for one chunk, as parts s7a, s7b, ... that together hold exactly its text, cut at line breaks (or, for a line longer than a part, at a space). */
function splitLong(s: DocSection, maxChars: number): DocSection[] {
  const room = Math.max(1, maxChars - s.heading.length - SECTION_OVERHEAD);
  const pieces: string[] = [];
  let cur = '';
  const push = (p: string) => {
    if (p) pieces.push(p);
  };
  for (const para of s.text.split(/(?<=\n)/)) {
    if (cur.length + para.length <= room) {
      cur += para;
      continue;
    }
    push(cur);
    cur = '';
    let rest = para;
    while (rest.length > room) {
      const at = rest.lastIndexOf(' ', room - 1);
      const cut = at > 0 ? at + 1 : room;
      push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    cur = rest;
  }
  push(cur);
  let at = s.start;
  return pieces.map((text, i) => {
    const part = { ...s, id: `${s.id}${letters(i)}`, text, start: at, end: at + text.length };
    at += text.length;
    return part;
  });
}

/** Sections packed in order into chunks whose sections' text, heading and framing fit `maxChars` (the scenario slot); a longer section is split first. */
export function chunkSections(sections: readonly DocSection[], maxChars: number = SLOTS.scenario * CHARS_PER_TOKEN): DocSection[][] {
  const chunks: DocSection[][] = [];
  let cur: DocSection[] = [];
  let used = 0;
  for (const s of sections.flatMap((x) => (cost(x) > maxChars ? splitLong(x, maxChars) : [x]))) {
    if (cur.length > 0 && used + cost(s) > maxChars) {
      chunks.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(s);
    used += cost(s);
  }
  if (cur.length > 0) chunks.push(cur);
  return chunks;
}

const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/**
 * True when the quote is the document's own text at its own place: [start,end) lies inside the section named by `sectionId` (a part's id
 * names its section), is no longer than QUOTE_MAX, and its text, runs of white space made one, equals the quote's. Stricter than findQuote.
 */
export function inDocument(docText: string, sections: readonly DocSection[], q: DocQuote): boolean {
  if (!Number.isInteger(q.start) || !Number.isInteger(q.end) || q.start < 0 || q.end > docText.length || q.start >= q.end) return false;
  if (q.end - q.start > QUOTE_MAX) return false;
  const parent = q.sectionId.replace(/[a-z]+$/, '');
  const sec = sections.find((x) => x.id === q.sectionId) ?? sections.find((x) => x.id === parent);
  if (!sec || q.start < sec.start || q.end > sec.end) return false;
  const at = squash(docText.slice(q.start, q.end));
  return at !== '' && at === squash(q.text);
}

/** A selection in the document text made a quote of the section that holds it, or refused: empty (only white space), too long, or across sections. */
export function quoteFromSelection(
  docText: string,
  sections: readonly DocSection[],
  start: number,
  end: number,
): DocQuote | { refused: 'too_long' | 'across_sections' | 'empty' } {
  let a = Math.max(0, Math.min(start, end));
  let b = Math.min(docText.length, Math.max(start, end));
  while (a < b && /\s/.test(docText[a])) a++;
  while (b > a && /\s/.test(docText[b - 1])) b--;
  if (a >= b) return { refused: 'empty' };
  if (b - a > QUOTE_MAX) return { refused: 'too_long' };
  const s = sections.find((x) => x.start <= a && b <= x.end);
  if (!s) return { refused: 'across_sections' };
  return { sectionId: s.id, start: a, end: b, text: docText.slice(a, b) };
}

/**
 * A section's text cut into the pieces a keyboard quote is chosen from (Task 21): its lines and sentences (ending at . ; : ? or !, never
 * at a clause number's point), and a sentence
 * longer than QUOTE_MAX cut again after its commas, then by length, so every piece can be quoted alone. Offsets are the text's own, white
 * space between pieces left out; nothing of the text is changed, so a quote from the first piece's start to the last piece's end is the
 * document's own words (`quoteFromSelection` then holds it to one section and to QUOTE_MAX).
 */
export function quotePieces(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const push = (a: number, b: number) => {
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (a < b) out.push({ start: a, end: b });
  };
  const cut = (a: number, b: number, at: RegExp | null) => {
    if (b - a <= QUOTE_MAX || at === null) {
      for (let x = a; x < b; x += QUOTE_MAX) push(x, Math.min(b, x + QUOTE_MAX));
      return;
    }
    let from = a;
    for (const m of text.slice(a, b).matchAll(at)) {
      const end = a + m.index + m[0].length;
      cut(from, end, null);
      from = end;
    }
    cut(from, b, null);
  };
  let from = 0;
  // A sentence ends at its mark (not the point of a clause number such as "9." or "9.2."), and a line ends a piece too (a heading).
  for (const m of text.matchAll(/(?<!(?:^|\s)\(?\d+(?:\.\d+)*)[.;:?!]+["”’)]*(?=\s|$)|\n/g)) {
    const end = m.index + m[0].length;
    cut(from, end, /,(?=\s)/g);
    from = end;
  }
  cut(from, text.length, /,(?=\s)/g);
  return out;
}
