import type { HabitState } from '@/engine/progress';
import { STATE_LABEL } from '@/ui/copy-batch-5';

/**
 * The name of each state a habit's record can hold, taken from the copy (M19) and never spelled again. `none` (M18, a habit with
 * no record) is not a record's state and is not here.
 */
export const STATE_NAME: Record<HabitState, string> = {
  met: STATE_LABEL.met,
  practised: STATE_LABEL.practised,
  repeated: STATE_LABEL.repeated,
  taught_back: STATE_LABEL.taught_back,
};

// The two cannot drift: the copy's labels, less `none`, are exactly the states. A state without a label, or a label without a state,
// stops the build here.
type SameKeys<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const STATES_AND_LABELS_AGREE: SameKeys<Exclude<keyof typeof STATE_LABEL, 'none'>, HabitState> = true;
