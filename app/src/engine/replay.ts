// What the mentor did (M3 Task 9, PRD §6.8 piece 3): the habits a session's scenario chains, in its order, each with the reason
// the session's plan recorded for it when it began. Nothing is guessed: a step the plan does not name, a plan that is absent
// (a session stored before M2), or a reason that is not one the picker writes, has no reason (null), and the screen says so.
import type { Scenario } from '@/content/schema';
import { REASON } from '@/engine/picker';
import type { SessionState } from '@/engine/session';

export interface ReplayStep {
  /** The step's place in the chain, from 1: an order, never a rank. */
  order: number;
  habit: string;
  reason: string | null;
}

const TEXTS: ReadonlySet<string> = new Set(Object.values(REASON));
const isKey = (k: string): k is keyof typeof REASON => Object.prototype.hasOwnProperty.call(REASON, k);

/**
 * A recorded reason as it may be shown. On a written or reviewed scenario only the picker's own lines (E1 to E11) are shown, the
 * line itself where it is stored, its text where its key is; anything else is none, so a raw key or a stray string never reaches
 * the screen. On an own scenario the reason is the model's, written from the learner's text: shown verbatim, and none when blank.
 */
function shown(reason: string | undefined, own: boolean): string | null {
  if (reason === undefined) return null;
  if (own) return reason.trim() === '' ? null : reason;
  if (TEXTS.has(reason)) return reason;
  return isKey(reason) ? REASON[reason] : null;
}

/**
 * The scenario's points' habits in order, each with the reason the session's plan holds for it, matched by habit (a plan's own
 * order is not the chain's) and each plan entry used once; null where the plan is absent or does not name it. `byModel`: the
 * reasons are an own scenario's, written by a model from the learner's text (M57).
 */
export function replayOf(s: Scenario, state: SessionState): { steps: ReplayStep[]; byModel: boolean } {
  const own = s.source === 'own';
  const left = [...(state.plan ?? [])];
  const steps = s.points.map((p, i): ReplayStep => {
    const at = left.findIndex((t) => t.habit === p.habit);
    const target = at === -1 ? undefined : left.splice(at, 1)[0];
    return { order: i + 1, habit: p.habit, reason: shown(target?.reason, own) };
  });
  return { steps, byModel: own };
}
