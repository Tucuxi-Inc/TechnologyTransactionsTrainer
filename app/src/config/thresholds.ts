import type { Level } from '../content/schema.ts';

/**
 * Every starting value the app's orchestration uses, in one file. None of them is measured yet:
 * each is a first setting, to be tuned against how sessions go.
 */
export const PICKER = {
  seedsFirst: true,          // PRD §7.3 as written; not decided by the lead
  linkScore: 3,              // a companion linked to the anchor
  topicScore: 2,             // a companion the scenario's topic card names
  moveScore: 1.5,            // times index().sharedMoves(anchor, companion): a shared general move, discounted by how common it is
  notWeight: 0.5,            // how much overlap with a card's "when not" takes away
  recentSessions: 5,         // a habit with evidence from the learner's last this-many sessions is "recent"
  recentPenalty: 2,          // taken from a recent habit's score
  drawFrom: 5,               // a weighted draw is made among this many best candidates
  guidedTier3: 1,            // the most tier 3 habits in a guided chain
} as const;

/** The follow-ups after a typed answer that misses. */
export const FOLLOW_UP = {
  worded: true,              // false: every follow-up is the card's own line (Q2)
} as const;

/**
 * The on-device reading and drift (PRD §6.5, §14): starting values, not measured. A statement is shown when at least
 * `ideaShare` of its content words, and at least `ideaMinWords`, are in the answer. Drift looks at the last `window` turns:
 * the share of key ideas shown falls to `fall` times the first or below, or uncertainty rises and ends at `hedgesHigh` or more.
 */
export const DEVICE = { ideaShare: 0.5, ideaMinWords: 2, window: 3, fall: 0.5, hedgesHigh: 2 } as const;

/**
 * Adjusting the level (PRD §6.5): support rises by one level after `sessionsRunning` finished sessions in a row in each of
 * which more than `shownShare` of the points were shown; less is offered after as many in which every point was practised.
 */
export const ADJUST = { sessionsRunning: 2, shownShare: 0.5 } as const;

/**
 * Teach-back (Q4): the learner's explanation is at most `wordsMax` words and the answer to the first-year's question at most
 * `answerWordsMax`; a quote that repeats `cardRun` or more consecutive words of any text of the card the learner can read (its one
 * line and every section "Read the whole card" shows, key ideas among them: `readableTexts` in engine/teachback.ts) is not the
 * learner's own and earns nothing. Starting values, not measured.
 */
export const TEACH_BACK = { wordsMax: 150, answerWordsMax: 120, cardRun: 8 } as const;

/** Where the app teaches that an experienced counsel does less than the whole habit. Placeholders the lead may change. */
export const ORCHESTRATION = {
  lessRate: { guided: 1 / 5, supported: 1 / 3, independent: 1 / 2 },   // the lead, 2026-11-23; placeholders he may change
  lessPerSession: 1,
  fullFirst: 1,            // practiced points in full on a habit before it can be a "do less" point
  firstContrastFrom: 3,    // from this session on, a learner who has not met a "do less" point gets one
  decidingShown: { guided: 'brief', supported: 'fact', independent: 'fact' } as Record<Level, 'brief' | 'fact'>,   // D2, before the lead
  askOnFullRate: 1 / 3,    // the share of points pressed in full that ask the neutral question; a placeholder the lead may change
} as const;
