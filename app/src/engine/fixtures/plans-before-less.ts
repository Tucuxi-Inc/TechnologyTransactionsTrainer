// A test helper: the inputs of the plans recorded in plans-before-less.json, made by the picker as it stood before it decided when
// less is the call (Review Focus 1), on content with no depth index. Imported by tests only.
import { loadContent } from '@/content/load';
import type { Content } from '@/content/load';
import type { Level } from '@/content/schema';
import type { HabitRecord } from '@/engine/progress';
import { rawTestContent } from '@/test-content';
import { seeded, stubCards, stubContent } from './stub-cards';

export interface RecordedCase {
  name: string;
  fn: 'next' | 'lookAlike';
  content: 'stubs' | 'frozen';
  level: Level;
  /** The seed of the history's own generator. */
  history: number;
  finished: string[];
  /** The seed of the picker's rng. */
  seed: number;
}

/** The two contents, each with no depth index. */
export function recordedContents(): Record<RecordedCase['content'], Content> {
  return { stubs: stubContent(stubCards(120, 11)), frozen: loadContent(rawTestContent()) };
}

/** A history over the content's teachable habits, the same for the same seed: none, met, practiced once (in full) or repeated. */
export function recordedHistory(content: Content, seed: number): HabitRecord[] {
  const rng = seeded(seed);
  const out: HabitRecord[] = [];
  for (const c of content.teachable()) {
    const r = rng();
    if (r < 0.4) continue;
    const state = r < 0.6 ? 'met' : r < 0.85 ? 'practised' : 'repeated';
    const n = state === 'repeated' ? 2 : 1;
    out.push({
      habit: c.id,
      state,
      evidence: Array.from({ length: n }, (_, i) => ({
        sessionId: `h${Math.floor(rng() * 12)}`, scenarioId: i === 0 ? 'friday-signature' : `g${i}`, at: Math.floor(rng() * 100),
        outcome: state === 'met' ? 'shown' : 'unaided', help: [], quote: '',
      })),
    });
  }
  return out;
}

const LEVELS: Level[] = ['guided', 'supported', 'independent'];

/** Every recorded case, in a fixed order. */
export function recordedCases(): RecordedCase[] {
  const out: RecordedCase[] = [];
  for (const content of ['stubs', 'frozen'] as const) {
    for (let s = 0; s < 18; s++) {
      const level = LEVELS[s % 3];
      const finished = s % 2 === 0 ? [] : ['friday-signature', 'uptime-promise', 'g1'].slice(0, 1 + (s % 3));
      out.push({ name: `${content} next ${s}`, fn: 'next', content, level, history: 100 + s, finished, seed: 500 + s });
      out.push({ name: `${content} look-alike ${s}`, fn: 'lookAlike', content, level, history: 300 + s, finished, seed: 700 + s });
    }
  }
  return out;
}
