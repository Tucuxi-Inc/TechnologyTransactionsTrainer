import type { HabitCard } from '@/content/schema';
import { STOP_WORDS } from '@/content/index-cards';
import { DEVICE } from '@/config/thresholds';
import { words } from '@/engine/quote';

/**
 * A second reading of an answer, made on the device beside the model's. It is logged and used only to notice drift; it
 * never awards anything: no tick, no outcome, no placement.
 */
export interface DeviceRead {
  /** One per card.key_ideas: whether the answer shows it (showsStatement). */
  ideas: boolean[];
  /** One per card.misconceptions: whether the answer's words show it. */
  misconceptions: boolean[];
  /** How many of the HEDGES phrases the answer holds. */
  hedges: number;
  /** The turn was "I'm not sure". */
  unsure: boolean;
}

/** Phrases that hedge an answer. */
export const HEDGES: readonly string[] = ['maybe', 'probably', 'i think', 'i guess', 'not sure', 'unclear'];

/** The length a content word is compared by: its first five letters. */
const PREFIX = 5;
const MIN_CONTENT_LETTERS = 4;

/**
 * The forms a word is compared by: its first five letters; and, so a four-letter word meets its plural (ruling R-M2-1,
 * M-2), a five-letter word ending in one "s" also without it. The statement's words and the answer's both take these forms,
 * so "team" meets "teams" either way round.
 */
function keysOf(w: string): string[] {
  const keys = [w.slice(0, PREFIX)];
  if (w.length === PREFIX && w.endsWith('s') && !w.endsWith('ss')) keys.push(w.slice(0, PREFIX - 1));
  return keys;
}

/** A statement's content words, one per first five letters: words of four letters or more not on the stop list. */
function contentWords(text: string): string[][] {
  const byKey = new Map<string, string[]>();
  for (const { word } of words(text)) {
    if (word.length < MIN_CONTENT_LETTERS || STOP_WORDS.has(word)) continue;
    const keys = keysOf(word);
    if (!byKey.has(keys[0])) byKey.set(keys[0], keys);
  }
  return [...byKey.values()];
}

/** Every form of every word of the answer. */
const answerKeys = (answer: string): Set<string> => new Set(words(answer).flatMap((w) => keysOf(w.word)));

/**
 * True when at least DEVICE.ideaShare of the statement's content words, and at least DEVICE.ideaMinWords of them, occur in
 * the answer, each compared by its first five letters (a four-letter word also meets its plural).
 */
export function showsStatement(statement: string, answer: string): boolean {
  return showsIn(contentWords(statement), answerKeys(answer));
}

function showsIn(content: string[][], inAnswer: Set<string>): boolean {
  if (content.length === 0) return false;
  const hits = content.filter((keys) => keys.some((k) => inAnswer.has(k))).length;
  return hits >= DEVICE.ideaMinWords && hits >= DEVICE.ideaShare * content.length;
}

/** True when the phrase's words stand together, in order, among the answer's. */
function holdsPhrase(answer: string[], phrase: string): boolean {
  const p = words(phrase).map((w) => w.word);
  if (p.length === 0 || p.length > answer.length) return false;
  for (let i = 0; i + p.length <= answer.length; i++) if (p.every((w, j) => answer[i + j] === w)) return true;
  return false;
}

/** The on-device reading of a typed answer against the point's card. */
export function deviceRead(card: HabitCard, answer: string): DeviceRead {
  const inAnswer = answerKeys(answer);
  const said = words(answer).map((w) => w.word);
  return {
    ideas: card.key_ideas.map((k) => showsIn(contentWords(k), inAnswer)),
    misconceptions: card.misconceptions.map((m) => showsIn(contentWords(m), inAnswer)),
    hedges: HEDGES.filter((h) => holdsPhrase(said, h)).length,
    unsure: false,
  };
}

/** The reading of an "I'm not sure" turn: nothing shown, no hedge counted, unsure. */
export function unsureRead(card: HabitCard): DeviceRead {
  return { ideas: card.key_ideas.map(() => false), misconceptions: card.misconceptions.map(() => false), hedges: 0, unsure: true };
}

const ideaShare = (r: DeviceRead): number => (r.ideas.length === 0 ? 0 : r.ideas.filter(Boolean).length / r.ideas.length);
/** An unsure turn counts as two hedges. */
const uncertainty = (r: DeviceRead): number => (r.unsure ? 2 : r.hedges);

/**
 * Drift. Each rule needs DEVICE.window turns and looks at the last that many, oldest first.
 *
 * - Ideas falling, over `onPoint`, the learner turns on the current point only (ruling R-M2-1: the window starts again at each
 *   point, since a new point's card has other ideas): the share of key ideas shown in the first is above zero and the share
 *   in the last is at most DEVICE.fall times it.
 * - Uncertainty rising, over `reads`, the session's learner turns: it rises strictly across them and ends at
 *   DEVICE.hedgesHigh or more.
 *
 * `onPoint` defaults to `reads`, for a session read on one point.
 */
export function drift(reads: DeviceRead[], onPoint: DeviceRead[] = reads): boolean {
  // Unreachable in a session, and kept so (ruling R-M2-2). It is limited to the current point (R-M2-1), its window is 3, and a
  // point gives at most two follow-ups, so by the point's third turn the point reveals or closes before `rungAsked` is
  // consulted: the falling rule cannot choose a follow-up, and drift is the uncertainty rule alone. Kept until Task 20's
  // real runs count how often drift fires and on what; no new threshold without a measurement. Pinned by the test "the
  // falling rule never decides a follow-up" (analyse.test.ts), which fails the day a change makes it reachable.
  if (onPoint.length >= DEVICE.window) {
    const here = onPoint.slice(-DEVICE.window);
    const first = ideaShare(here[0]);
    if (first > 0 && ideaShare(here[here.length - 1]) <= DEVICE.fall * first) return true;
  }
  if (reads.length < DEVICE.window) return false;
  const u = reads.slice(-DEVICE.window).map(uncertainty);
  const rising = u.every((v, i) => i === 0 || v > u[i - 1]);
  return rising && u[u.length - 1] >= DEVICE.hedgesHigh;
}
