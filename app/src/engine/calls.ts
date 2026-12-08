// The model calls of a session: counted as they are made (`counted`), and estimated per level from the build's call structure
// (`estimateCalls`), for the plain sentence the provider screen and Settings show (`estimateLine`). Nothing here knows a price.
import { POINT_CAPS, type Level } from '@/content/schema';
import { FOLLOW_UP } from '@/config/thresholds';
import { MAX_NOTES } from '@/engine/advise';
import { CLASH_ON } from '@/engine/clash';
import { REVIEW_ON } from '@/engine/review';
import { FRAME_CAP } from '@/engine/session';
import { MAX_REASKS, MAX_TRUNCATION_REASKS } from '@/provider/retry';
import type { Provider, Purpose, ReAskReason } from '@/provider/types';

/** Calls by purpose. */
export type CallCounts = Partial<Record<Purpose, number>>;

/**
 * The same provider, with every structured and every text call reported once, by its purpose, as it is made: before its reply, so a
 * call that fails or is cancelled is counted too, and a re-ask is a call like any other. Listing models is not a call to a model and is
 * not reported. A reporter that throws changes nothing about the call. The dev build's recorder is still told why a call is asked again.
 */
export function counted(p: Provider, onCall: (purpose: Purpose) => void): Provider {
  const tell = (purpose: Purpose) => {
    try {
      onCall(purpose);
    } catch {
      // the counter's fault never touches a call
    }
  };
  return {
    id: p.id,
    model: p.model,
    ...(p.onReask ? { onReask: (why: ReAskReason) => p.onReask?.(why) } : {}),
    listModels: () => p.listModels(),
    structured: (r) => {
      tell(r.purpose);
      return p.structured(r);
    },
    text: (r) => {
      tell(r.purpose);
      return p.text(r);
    },
  };
}

/** Two counts added, purpose by purpose; undefined when both are empty. */
export function addCalls(a: CallCounts | undefined, b: CallCounts | undefined): CallCounts | undefined {
  const out: CallCounts = { ...a };
  for (const [k, n] of Object.entries(b ?? {}) as [Purpose, number][]) out[k] = (out[k] ?? 0) + n;
  return Object.keys(out).length === 0 ? undefined : out;
}

/** Every call in a count. */
export const totalCalls = (c: CallCounts | undefined): number => Object.values(c ?? {}).reduce((s, n) => s + (n ?? 0), 0);

/**
 * The calls of the build's structure, term by term, for a session on a scenario written for it at a level with P points and Frame's
 * cap F, each with the purposes its calls are made under. A plan has at most one "do less" point (engine/generate-shape.ts:292
 * `lessTarget`; ORCHESTRATION.lessPerSession), and only such a plan makes the fit call and the review pass (`lessOnly`); that point
 * is never given a worded follow-up, so it takes `lessPoint`'s calls in place of a point in full's. `estimateCalls` takes the larger of
 * the two shapes a plan can have: every point in full, or one "do less" point among them.
 *
 * Re-asks are left out: a call made again inside one learner action after a reply that was refused, could not be used or was cut off
 * (`structuredWithRetry`, provider/retry.ts: MAX_REASKS, MAX_TRUNCATION_REASKS); the shortening calls on a reply refused for length
 * (engine/shorten.ts: MAX_SHORTENINGS); the fit call's one re-ask for a value off its list (engine/generate.ts:1666); the situation
 * written again on the brief path after its last re-ask failed (engine/generate.ts:1912); the clash check's one rewrite
 * (engine/generate.ts:1940); a worded follow-up asked again because it was not one question, on the question-of-fact pair, or because
 * the own-scenario check refused it, and for another script, on any scenario (engine/followup.ts:277, MAX_REASKS); an own scenario's
 * acknowledgement asked again while the check refuses it (engine/analyse.ts:731, MAX_REASKS); a written or bundled session's
 * acknowledgement asked again for another script (engine/analyse.ts:522, MAX_REASKS); an own scenario's narrative asked once more
 * (engine/readback.ts:139); and a written or bundled session's narrative asked once more for another script (engine/readback.ts:149).
 * The estimate and the ceiling leave every one of these re-asks out, as before (engine/script-check.ts adds no term).
 * So are calls whose result is not kept and which the learner makes again: a call that failed or could not
 * assess (the learner tries again), a question to the colleague that repeats one already answered (engine/session.ts `matchAndAsk`),
 * and the questions written again after the writing failed (Try the questions again).
 */
export const CALL_TERMS = {
  /** Writing the scenario (engine/generate.ts `generateScenario`), whatever the plan. */
  writing: {
    /** The situation (engine/generate.ts:1900; on the Writing screen, ui/Writing.tsx). */
    situation: { typical: 1, most: 1, purposes: ['generate_scenario'] },
    /** The clash check after the situation (engine/generate.ts:1933), off in this build (engine/clash.ts:25 `CLASH_ON`). */
    clash: { typical: 0, most: CLASH_ON ? 1 : 0, purposes: ['clash_check'] },
    /** One call per point (engine/generate.ts:1971, :2047). */
    perPoint: { typical: 1, most: 1, purposes: ['generate_point'] },
  },
  /** Writing a plan with its one "do less" point: never typical. */
  lessOnly: {
    /** The fit call, on such a plan with no flip (engine/fit.ts:76 `fitDue`; engine/generate.ts:1864). */
    fit: { typical: 0, most: 1, purposes: ['fit'] },
    /** The review pass, where that point has a point shown before it (engine/review.ts:25 `REVIEW_ON`, :267). */
    review: { typical: 0, most: REVIEW_ON ? 1 : 0, purposes: ['review_reveal'] },
  },
  /** One point in full in Analyze (engine/analyse.ts `nextStep`, :139, and `submitAnswer`, :644). */
  point: {
    /**
     * A reading per typed answer: the first, and one after each of the two follow-ups at most (a point reveals after two,
     * engine/analyse.ts `nextStep`); and one more where the key rests on a fact the learner had not got, whose first miss is answered by
     * the free re-ask (engine/analyse.ts `nextStep`, `again` under `keyDue`; R-T20-3, R1), which uses no follow-up. A help button or
     * "I'm not sure" makes no reading (engine/analyse.ts `applyInput`).
     */
    readings: { typical: 1, most: 4, purposes: ['read_answer'] },
    /**
     * The follow-up worded to what the learner wrote, one call each (engine/analyse.ts `submitAnswer`; engine/followup.ts:271), while
     * worded; on a written point, a follow-up after a help button or "I'm not sure" too (engine/analyse.ts `pressWorded`). A point
     * says two follow-ups at most, however they come.
     */
    followUps: { typical: 0, most: FOLLOW_UP.worded ? 2 : 0, purposes: ['follow_up'] },
    /** The acknowledgement of the credit (engine/analyse.ts:742-763). */
    acknowledgement: { typical: 1, most: 1, purposes: ['acknowledge'] },
    /**
     * After the credit, the press or the neutral question (engine/analyse.ts:162, :164; one of them a point): one more reading of the
     * reply (:693 or :708) and one more acknowledgement (:756-763 or :797).
     */
    further: { typical: 0, most: 2, purposes: ['read_answer', 'acknowledge'] },
  },
  /** The one "do less" point, where a plan has it: the same as a point in full, with no worded follow-up (engine/analyse.ts:816 `!spec.depth`). */
  lessPoint: {
    readings: { typical: 1, most: 3, purposes: ['read_answer'] },
    acknowledgement: { typical: 1, most: 1, purposes: ['acknowledge'] },
    /** The neutral question after the whole habit (engine/analyse.ts:170), or the press or neutral question after the credit. */
    further: { typical: 0, most: 2, purposes: ['read_answer', 'acknowledge'] },
  },
  /** The rest of the session. */
  session: {
    /** Questions of the learner's own matched to a fact in Frame, up to Frame's cap (engine/session.ts:176 `FRAME_CAP`, :266 `canAsk`). */
    frame: { typical: 1, most: 'cap' as const, purposes: ['match_fact'] },
    /** The one later question to the colleague after Frame (engine/session.ts:271 `canAskLate`). */
    later: { typical: 0, most: 1, purposes: ['match_fact'] },
    /** Notes on the draft: the first, and one on a revision (engine/advise.ts:19 `MAX_NOTES`). */
    draftNotes: { typical: 1, most: MAX_NOTES, purposes: ['draft_note'] },
    /** The note on the reply to the changed fact, once (engine/reflect.ts:176). */
    changedFact: { typical: 1, most: 1, purposes: ['variant'] },
    /** The narrative at Reflect, once (engine/readback.ts:79). */
    narrative: { typical: 1, most: 1, purposes: ['reflect_narrative'] },
    /**
     * A follow-up worded after "I'm not sure" or a help button on a written point (engine/analyse.ts `pressWorded`): one a typical session
     * (paid run 3's guided learner pressed "I'm not sure" once). Its most is in each point's two follow-ups, so it adds none here.
     */
    pressed: { typical: 1, most: 0, purposes: ['follow_up'] },
  },
} as const satisfies Record<string, Record<string, { typical: number; most: number | 'cap'; purposes: readonly Purpose[] }>>;

/** The purposes a session's calls are made under, by the terms: with `less`, those of a plan with its "do less" point too. */
export function termPurposes(less: boolean): Set<Purpose> {
  const { lessOnly, ...rest } = CALL_TERMS;
  const groups = less ? [...Object.values(rest), lessOnly] : Object.values(rest);
  return new Set(groups.flatMap((g) => Object.values(g).filter((t) => t.most !== 0).flatMap((t) => [...t.purposes])));
}

type Which = 'typical' | 'most';
const sum = (terms: Record<string, Record<Which, number | 'cap'>>, which: Which, cap: number): number =>
  Object.values(terms).reduce((s, t) => s + (t[which] === 'cap' ? cap : (t[which] as number)), 0);

/**
 * How many model calls a session at this level usually makes and makes at most, re-asks left out (`CALL_TERMS`): with P points
 * (`POINT_CAPS`) and Frame's cap F (`FRAME_CAP`), writing its scenario, its points and the rest of the session. Typical is a plan with
 * every point in full and one worded press: (1 + P) + 2P + 5 = 3P + 6. Most is the larger of the two shapes: every point in full,
 * (1 + P) + 9P + (F + 5) = 10P + F + 6, or one "do less" point among them, (3 + P) + 9(P - 1) + 6 + (F + 5) = 10P + F + 5.
 */
export function estimateCalls(level: Level): { typical: number; most: number } {
  const P = POINT_CAPS[level];
  const F = FRAME_CAP[level];
  const { writing, lessOnly, point, lessPoint, session } = CALL_TERMS;
  const { perPoint, ...once } = writing;
  const shape = (which: Which, less: boolean) =>
    sum(once, which, F) + P * perPoint[which] + sum(session, which, F) +
    (less ? sum(lessOnly, which, F) + (P - 1) * sum(point, which, F) + sum(lessPoint, which, F) : P * sum(point, which, F));
  return { typical: shape('typical', false), most: Math.max(shape('most', false), shape('most', true)) };
}

/**
 * A teach-back's calls (engine/teachback.ts): the first-year's question and the mentor's reading, `calls` in all, each with its re-asks
 * (`structuredWithRetry`: MAX_REASKS for a reply that could not be used or was refused, MAX_TRUNCATION_REASKS after one cut off), so
 * `most` asks at the worst. "I'm not sure" as the answer makes no reading. A teach-back is made from the map, outside any session: it is
 * not part of a session's estimate (`estimateCalls`, `CALL_TERMS`, `termPurposes` hold none of its purposes).
 */
export const TEACH_BACK_CALLS = {
  calls: 2,
  most: 2 * (1 + MAX_REASKS + MAX_TRUNCATION_REASKS),
  purposes: ['teachback_question', 'teachback_read'],
} as const satisfies { calls: number; most: number; purposes: readonly Purpose[] };

// Draft triage's calls (engine/triage/: read_structure, read_issues, coach_sweep, press_call) are counted on the triage record
// (`Triage.calls`), not in a session's estimate: `CALL_TERMS`, `termPurposes` and `estimateCalls` hold none of their purposes.

/** The estimate as the learner reads it (the plan's Estimate copy): plain counts, no price and no currency. */
export const ESTIMATE_LINE = 'A session at your level usually makes about {typical} model calls, and at most about {most}. Your provider bills you for them. This app cannot see prices.';

/** The estimate sentence for a level. */
export function estimateLine(level: Level): string {
  const { typical, most } = estimateCalls(level);
  return ESTIMATE_LINE.replace('{typical}', String(typical)).replace('{most}', String(most));
}
