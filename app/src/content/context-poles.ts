/**
 * The closed lists the expert's orchestration data is written in: the dimensions a situation is described along and the
 * ends of each, what is done in place of a habit that is not done at all, and the features of a matter a pattern's
 * statement can turn on. This module imports nothing, so a run-time module may import it by value; the schema that
 * uses these lists (orchestration.ts) may not reach the browser bundle.
 */

/**
 * The dimensions a situation is described along, and the two (or three) ends of each. "Who is watching" has three values:
 * nobody (`unwatched`), watched and in line with what others do (`in_line`), watched and an outlier (`outlier`). It had a
 * two-valued form, whose first value was `unremarked`; a scenario stored with `context.watching: 'unremarked'` would no
 * longer load. None can exist outside tests (nothing in the app writes a context yet), so there is no migration.
 */
export const CONTEXT_POLES = {
  stakes: ['low', 'high'],
  complexity: ['low', 'high'],
  reversibility: ['easy', 'hard'],
  time: ['short', 'ample'],
  leverage: ['ours_weak', 'even', 'ours_strong'],
  resources: ['scarce', 'ample'],
  relationship: ['one_off', 'ongoing'],
  watching: ['unwatched', 'in_line', 'outlier'],
} as const;
export type Dimension = keyof typeof CONTEXT_POLES;
export type Tag = { [D in Dimension]: { dimension: D; pole: (typeof CONTEXT_POLES)[D][number] } }[Dimension];
/** One fact of a situation changed: a dimension and two poles of its own list. */
export type Flip = { [D in Dimension]: { dimension: D; from: (typeof CONTEXT_POLES)[D][number]; to: (typeof CONTEXT_POLES)[D][number] } }[Dimension];
/** One situation's facts: a pole for every dimension. */
export type Context = { [D in Dimension]: (typeof CONTEXT_POLES)[D][number] };

/** What is done in place of a habit that is not done at all. */
export const INSTEAD = ['accept', 'sign', 'defer', 'do_not_raise', 'escalate', 'flag_and_proceed', 'trade', 'comply', 'proceed', 'hold_firm', 'walk_away', 'other'] as const;
export type Instead = (typeof INSTEAD)[number];

/** What a pattern's statement can turn on in the matter itself, as a closed second list. */
export const FEATURES = [
  'intent_unread',
  'cross_team_dependency',
  'regulator_or_rule',
  'timing_or_sequence',
  'stage_or_outcome',
  'several_stakeholders',
  'history_or_recurrence',
  'incomplete_knowledge',
  'conflicting_accounts',
  'entity_or_deal_structure',
  'competing_objectives',
  'authority_boundary',
] as const;
export type Feature = (typeof FEATURES)[number];
