// A test helper: the frozen test content with its four cards marked sample-only, as the bundled set marks its
// early drafts, beside invented cards of the set that may be taught, links from those to the sample-only cards,
// and one reviewed scenario on teachable cards. Built in memory: the frozen files are never changed. Tests only.
import type { RawContent } from '@/content/load';
import type { Evidence, HabitRecord } from '@/engine/progress';
import { habitCard, topicCard } from '@/engine/fixtures/stub-cards';
import { rawTestContent } from '@/test-content';

/** The frozen content's cards, all four marked sample-only here, plus the sample-only universal card built below. */
export const FROZEN_SAMPLE_ONLY = ['who-else-is-affected', 'why-now', 'offer-a-yes-if', 'liability-caps'] as const;
export const SAMPLE_ONLY_MOVE = 'u-old';
export const SAMPLE_ONLY = new Set<string>([...FROZEN_SAMPLE_ONLY, SAMPLE_ONLY_MOVE]);
/** The reviewed scenario built here on teachable cards only. */
export const PLAIN_SEED = 'plain-seed';
export const PLAIN_TOPIC = 'plain-topic';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
type RawCard = { id: string; [k: string]: unknown };
type RawScenario = { id: string; title: string; points: { habit: string; target: string }[]; topics: string[]; sample?: unknown };

/**
 * The raw set. Teachable: eleven invented habit cards (two universal), one of which (aa-plain) names sample-only
 * cards in works_with and comes_after and, with bb-plain, a sample-only universal card as its only general move.
 * The plain topic's works_with names a teachable card and a sample-only one; the sample-only topic's names both
 * kinds too. Each sample-only habit shares trigger
 * words with the teachable cards, so it would be drawn if it were teachable.
 */
export function sampleOnlyRaw(): RawContent {
  const raw = rawTestContent();
  const cards = (raw.cards as RawCard[]).map((c) => (SAMPLE_ONLY.has(c.id) ? { ...clone(c), sample_only: true } : clone(c)));
  // The sample-only topic names a teachable habit, so an index that followed it would carry it on that habit.
  const caps = cards.find((c) => c.id === 'liability-caps') as { links: { works_with: string[] } } | undefined;
  if (!caps) throw new Error('the frozen content has no liability-caps');
  caps.links.works_with = ['aa-plain', 'why-now'];
  // The frozen sample-only habits' own words, put into the teachable cards' triggers so relevance links them.
  const shared = ['affected', 'signature', 'deadline'];
  const extra: RawCard[] = [
    habitCard({ id: 'aa-plain', tier: 1, words: ['harbor', 'lantern', ...shared], worksWith: ['why-now'], comesAfter: ['who-else-is-affected'], moves: [SAMPLE_ONLY_MOVE] }),
    habitCard({ id: 'bb-plain', tier: 1, words: ['granite', 'hollow', ...shared], moves: [SAMPLE_ONLY_MOVE] }),
    habitCard({ id: 'cc-plain', tier: 1, words: ['velvet', 'cobble', 'affected'] }),
    habitCard({ id: 'dd-plain', tier: 2, words: ['amber', 'basket', 'signature'] }),
    habitCard({ id: 'ee-plain', tier: 2, words: ['candle', 'desert'] }),
    habitCard({ id: 'ff-plain', tier: 2, words: ['engine', 'falcon', 'deadline'] }),
    habitCard({ id: 'gg-plain', tier: 3, words: ['garden', 'hammer'] }),
    habitCard({ id: 'hh-plain', tier: 3, words: ['island', 'jacket'] }),
    habitCard({ id: 'ii-plain', tier: 1, words: ['kettle', 'ladder'] }),
    habitCard({ id: 'u-fresh', layer: 'universal', tier: 1, words: ['marble', 'needle', 'affected'] }),
    habitCard({ id: 'u-plain', layer: 'universal', tier: 2, words: ['orchard', 'pebble'] }),
    { ...habitCard({ id: SAMPLE_ONLY_MOVE, layer: 'universal', tier: 1, words: ['quarry', 'ribbon', ...shared] }), sample_only: true },
    topicCard(PLAIN_TOPIC, ['saddle', 'timber', 'signature', 'deadline'], ['aa-plain', 'offer-a-yes-if']),
  ];
  const friday = (raw.scenarios as RawScenario[]).find((s) => s.id === 'friday-signature');
  if (!friday) throw new Error('the frozen content has no friday-signature');
  const on = ['aa-plain', 'bb-plain', 'cc-plain'];
  const plain: RawScenario = {
    ...clone(friday),
    id: PLAIN_SEED,
    title: 'A plain reviewed scenario',
    points: friday.points.map((p, i) => ({ ...clone(p), habit: on[i % on.length], target: 'c1' })),
    topics: [PLAIN_TOPIC],
  };
  return { cards: [...cards, ...extra], scenarios: [...clone(raw.scenarios), plain] };
}

/** The ids of the cards a plan or a scenario names, or that a list of ids names, that are sample-only. */
export const sampleOnlyAmong = (ids: Iterable<string>) => [...ids].filter((id) => SAMPLE_ONLY.has(id));

const ev = (over: Partial<Evidence> = {}): Evidence => ({
  sessionId: 's1', scenarioId: 'friday-signature', at: 1, outcome: 'unaided', help: [], quote: '', ...over,
});

/**
 * A learner who practiced every sample-only habit once (the class the picker anchors on first, in order, with no
 * draw), met a teachable one and repeated another.
 */
export function historyOnSampleOnly(): HabitRecord[] {
  return [
    ...FROZEN_SAMPLE_ONLY.filter((id) => id !== 'liability-caps').map((habit, i) => ({ habit, state: 'practised' as const, evidence: [ev({ sessionId: `s${i}`, at: i })] })),
    { habit: 'cc-plain', state: 'met', evidence: [ev({ sessionId: 'm1', at: 5, outcome: 'shown', help: ['nudge', 'smaller'] })] },
    { habit: 'dd-plain', state: 'repeated', evidence: [ev({ sessionId: 'r1', at: 6 }), ev({ sessionId: 'r2', scenarioId: PLAIN_SEED, at: 7 })] },
  ];
}
