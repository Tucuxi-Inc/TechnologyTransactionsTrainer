import type { PointState, Turn } from '@/engine/session';

export const UNSURE_TEXT = "I'm not sure";
const MIN_RUN_WORDS = 3;
const SHORT_ANSWER_WORDS = 6;

/**
 * A run of the learner's own words: which answer (index into answersOn), its character span, and the text as written.
 * `from` is the index of the earlier point of the session whose answer holds the words, and `answer` then indexes that
 * point's answers; absent, the words are in an answer typed on this point (every span stored before carrying existed).
 */
export interface QuoteSpan {
  answer: number;
  start: number;
  end: number;
  text: string;
  from?: number;
}

/** The learner's typed answers on an earlier point of the session: `point` is its index. */
export interface EarlierAnswers {
  point: number;
  answers: string[];
}

/**
 * Apostrophes a matched word may carry at either end; a span never begins or ends on one. Double
 * quotation marks are not in the word pattern, so a word can never carry one.
 */
const EDGE_MARKS = /^['’]+|['’]+$/g;

/**
 * Lower case; ' and ’ dropped; every other punctuation mark or symbol is a space; spaces collapsed.
 * A combining mark belongs to its word. Offsets index the original and leave out a word's leading
 * and trailing apostrophes (quotation marks are never part of a word).
 */
export function words(text: string): { word: string; start: number; end: number }[] {
  const out: { word: string; start: number; end: number }[] = [];
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}'’]+/gu)) {
    const lead = m[0].length - m[0].replace(/^['’]+/, '').length;
    const core = m[0].replace(EDGE_MARKS, '');
    const word = core.replace(/['’]/g, '').toLowerCase();
    if (word) out.push({ word, start: m.index + lead, end: m.index + lead + core.length });
  }
  return out;
}

/** True when `needle` occurs as a contiguous run of `hay`. */
function contains(hay: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > hay.length) return false;
  for (let i = 0; i + needle.length <= hay.length; i++) {
    if (needle.every((w, j) => hay[i + j] === w)) return true;
  }
  return false;
}

/** The longest run of consecutive words shared by both, as the first such run in `b`. */
function longestRun(a: string[], b: string[]): { start: number; length: number } {
  let best = { start: 0, length: 0 };
  let prev = new Array<number>(a.length + 1).fill(0);
  for (let j = 1; j <= b.length; j++) {
    const row = new Array<number>(a.length + 1).fill(0);
    for (let i = 1; i <= a.length; i++) {
      if (a[i - 1] === b[j - 1]) {
        row[i] = prev[i - 1] + 1;
        if (row[i] > best.length) best = { start: j - row[i], length: row[i] };
      }
    }
    prev = row;
  }
  return best;
}

export function findQuote(quote: string, answers: string[]): QuoteSpan | null {
  const q = words(quote).map((w) => w.word);
  if (q.length === 0) return null;
  let best: (QuoteSpan & { count: number }) | null = null;
  answers.forEach((answer, index) => {
    const w = words(answer);
    if (w.length === 0) return;
    const aw = w.map((x) => x.word);
    let found: (QuoteSpan & { count: number }) | null = null;
    if (w.length < SHORT_ANSWER_WORDS) {
      // The quote's words must occur in the answer; an answer's words inside a longer quote are not a quote of it.
      if (contains(aw, q)) {
        const start = answer.length - answer.trimStart().length;
        const end = answer.trimEnd().length;
        found = { answer: index, start, end, text: answer.slice(start, end), count: w.length };
      }
    } else {
      const run = longestRun(q, aw);
      if (run.length >= MIN_RUN_WORDS) {
        const start = w[run.start].start;
        const end = w[run.start + run.length - 1].end;
        found = { answer: index, start, end, text: answer.slice(start, end), count: run.length };
      }
    }
    if (found && (!best || found.count > best.count)) best = found;
  });
  if (!best) return null;
  const { answer, start, end, text } = best as QuoteSpan;
  return { answer, start, end, text };
}

/** True when the words are exactly the words of UNSURE_TEXT, however typed. */
export function isUnsure(text: string): boolean {
  const a = words(text).map((w) => w.word);
  const b = words(UNSURE_TEXT).map((w) => w.word);
  return a.length === b.length && a.every((w, i) => w === b[i]);
}

/** The one rule for which turns are typed answers: the learner's, and not "I'm not sure" however typed. */
export function isAnswer(turn: Turn): boolean {
  return turn.role === 'learner' && !isUnsure(turn.text);
}

/** The learner's typed answers on a point, in order. */
export function answersOn(point: Pick<PointState, 'turns'>): string[] {
  return point.turns.filter(isAnswer).map((t) => t.text);
}

/**
 * The learner's typed answers on each point before `current`, in order, leaving out a point with none: by answersOn,
 * so never "I'm not sure", never a mentor's or colleague's turn. Nothing typed in Frame, Advise or Reflect is a turn
 * of a point.
 */
export function earlierAnswers(points: readonly Pick<PointState, 'turns'>[], current: number): EarlierAnswers[] {
  return points
    .slice(0, current)
    .map((p, point) => ({ point, answers: answersOn(p) }))
    .filter((e) => e.answers.length > 0);
}

/**
 * The learner's words for a quote: first in this point's answers, as findQuote finds them; only if not there, in the
 * earlier points' answers, earliest point first, as a span carrying `from`.
 */
export function findQuoteCarried(quote: string, answers: string[], earlier: readonly EarlierAnswers[] = []): QuoteSpan | null {
  const here = findQuote(quote, answers);
  if (here) return here;
  for (const e of earlier) {
    const span = findQuote(quote, e.answers);
    if (span) return { ...span, from: e.point };
  }
  return null;
}

/** True when the span holds words typed on this point: not carried from an earlier one. */
export const isHere = (span: QuoteSpan | null | undefined): boolean => span != null && span.from === undefined;

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
/** A point's place, by its index, as a word: "first" to "sixth"; beyond that, a number with its suffix ("7th", "21st", "111th"). */
export function pointOrdinal(index: number): string {
  if (ORDINALS[index]) return ORDINALS[index];
  const n = index + 1;
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const suffix = teen ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th';
  return `${n}${suffix}`;
}
