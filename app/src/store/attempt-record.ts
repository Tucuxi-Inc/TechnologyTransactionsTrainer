/**
 * Development builds only: a record of each call of `generateScenario` the app makes, the same record a measuring
 * script keeps, so a run in the browser can be read afterward. Nothing is written in a production build, and its bundle
 * does not hold this code (`devAttemptRecord` is the one place that reads `import.meta.env.DEV`).
 *
 * To read it back: in the browser's IndexedDB database `ttt`, object store `settings`, every key starting with
 * `dev:attempts:` (the rest of the key is the scenario id, `:`, the start time in ms); each value is an `AttemptRecord`.
 * Erase everything and Importing a file both replace everything in that store, so each removes these records too.
 * A call cancelled before any attempt came back, or whose only attempt is the cancel itself (React's StrictMode mounts, cleans up and mounts again) writes none.
 *
 * It sits in the `settings` store because that store has out-of-line keys and one fixed key in use: a second key per
 * record needs no database version, leaves the `Scenario` shape and the export alone, and Erase everything clears it. It
 * lives beside `db.ts`, which it writes through. It never holds a key, a prompt or a model's reply as such.
 */
import type { Context, Flip } from '@/content/context-poles';
import type { PointKind } from '@/content/depth';
import type { Attempt, ClashReport, Dropped, Fallback, ReviewReport, Written } from '@/engine/generate';
import type { GeneratePlan } from '@/engine/picker';
import type { FailReason, Provider } from '@/provider/types';

/** The key of every record starts with this; the rest is `<scenario id>:<start time in ms>`. */
export const DEV_ATTEMPTS_PREFIX = 'dev:attempts:';

/**
 * What the development switch (src/dev/force-less.ts) did to the pick of a plan, kept in the record of the plan it made.
 * `statement`: the id the address named, or null; `known`: that id is a statement of some card (true when none was named);
 * `history`: which history gave the plan, `stored` (the one in the browser) or `practice` (the fixed one the switch makes, written
 * nowhere), null when none did; `seed`: the seed of the fixed sequence (1, 2, 3, ...) whose draw gave it; `tries`: the draws made
 * in all, over both histories; `gave`: the plan has the "do less" point asked for (false: it is the ordinary pick); `anchor`: on a
 * plan from the practice history, its other habit (practised once, the plan's anchor; the "do less" point is on a companion), else
 * null; `notCarried`: why the practice history could not carry the named statement as a companion (no draw on it gave it, or no
 * other habit can), null when it was not tried or gave the plan; `passedOver`: on the stored history, the draws that gave the point
 * asked for in the shape no forced path takes (on the anchor, with its own line), the first such seed and how many, or null; `shape`
 * and `caseKind`: the plan given (the ordinary pick included), the shape of its "do less" point (null: none) and its kind of case.
 */
export interface ForcedPick {
  statement: string | null;
  known: boolean;
  history: 'stored' | 'practice' | null;
  seed: number | null;
  tries: number;
  gave: boolean;
  anchor: string | null;
  notCarried: string | null;
  passedOver: { shape: 'anchor'; first: number; count: number } | null;
  shape: 'companion' | 'look_alike' | 'anchor' | null;
  caseKind: string | null;
}

// By the plan object the pick returned, which is the object the screens pass on to the writing and to this record.
const forcedPicks = new WeakMap<object, ForcedPick>();
/** Said by the development switch only. */
export function noteForcedPick(plan: object, forced: ForcedPick): void {
  forcedPicks.set(plan, forced);
}
/** What the switch did to this plan's pick; undefined when it did nothing. */
export const forcedPickOf = (plan: object): ForcedPick | undefined => forcedPicks.get(plan);

export type AttemptOutcome =
  | { kind: 'kept'; habits: string[]; dropped: { habit: string; problems: string[] }[]; repairs: Fallback[] }
  | { kind: 'not_kept'; reason: FailReason; message: string }
  /** `handedOver`: the writing screen stopped the call itself once the situation had passed, to open the session on it. */
  | { kind: 'cancelled'; handedOver?: true };

export interface AttemptRecord {
  scenarioId: string;
  /** Milliseconds since the epoch. */
  startedAt: number;
  provider: string;
  model: string;
  /**
   * The plan in brief. Under a context: the context, the flip, the "do less" target (its place among the targets, its habit, its
   * level and its statement's id) and the target that asks the neutral question. No statement's words, and no basis's id.
   */
  plan: {
    level: string; kind: string; dealType: string; industry: string; anchor: string; habits: string[];
    context?: Context; flip?: Flip;
    less?: { target: number; habit: string; level: PointKind; statement: string };
    ask?: { target: number; habit: string };
    /** Present only when the development switch picked this plan (or tried to): how, and from what history. */
    forced?: ForcedPick;
  };
  attempts: Attempt[];
  outcome: AttemptOutcome;
  /**
   * The review pass after the points (Task 68), as the runner's record keeps it, without the two reveals' texts (the record never holds
   * a model's reply as such; `problems` may quote it, as an attempt's may). Absent where the writing did not reach the pass.
   */
  review?: Omit<ReviewReport, 'oldReveal' | 'newReveal'>;
  /**
   * The clash check after the situation (Task 69), as the runner's record keeps it, without the model's texts or the situation's: no
   * `clash`, `where`, problem `line` (which holds the clash), `situationBefore` or `situationAfter` (`problems` may quote a reply, as an
   * attempt's may). Absent where the situation step did not reach the check, and on the writing of the points (no check is made then).
   */
  clash?: Omit<ClashReport, ClashTextKey>;
}

/** The clash report's fields that hold a model's text or the situation's: never in the dev record. */
export const CLASH_TEXT_KEYS = ['clash', 'where', 'line', 'situationBefore', 'situationAfter'] as const;
type ClashTextKey = (typeof CLASH_TEXT_KEYS)[number];

/** The part of a store the record needs. */
export interface RecordSink {
  putDevRecord(key: string, value: unknown): Promise<void>;
}

export interface AttemptRecorder {
  onAttempt(a: Attempt): void;
  /** What the review pass did (`GenerateOptions.onReview`). */
  onReview(r: ReviewReport): void;
  /** What the clash check did (`GenerateOptions.onClash`). */
  onClash(r: ClashReport): void;
  /** The call is stopped on purpose, once the situation has been handed over. */
  handedOver(): void;
  /** The call has ended: writes the record. Never throws; a failed write is swallowed. */
  finish(result: { ok: true; value: Written } | { ok: false; reason: FailReason; message: string }): Promise<void>;
}

const INERT: AttemptRecorder = { onAttempt() {}, onReview() {}, onClash() {}, handedOver() {}, finish: async () => {} };

// Anything shaped like a provider key, wherever it turns up in a string of the record.
const KEY_SHAPED = /\b(?:sk|pk)-[A-Za-z0-9_-]{16,}/g;
const scrub = <T>(v: T): T =>
  JSON.parse(JSON.stringify(v), (_k, x: unknown) => (typeof x === 'string' ? x.replace(KEY_SHAPED, '[key removed]') : x)) as T;

let lastStart = 0;

/** Starts a record for one call. With `dev` false the recorder does nothing at all. */
export function startAttemptRecord(args: {
  dev: boolean;
  store: RecordSink | undefined;
  provider: Pick<Provider, 'id' | 'model'>;
  plan: GeneratePlan;
  scenarioId: string;
  now?: () => number;
}): AttemptRecorder {
  if (!args.dev || !args.store) return INERT;
  const { store, provider, plan, scenarioId } = args;
  // Strictly later than any start before it: a second call for the same scenario never lands on the first's key.
  const startedAt = Math.max((args.now ?? Date.now)(), lastStart + 1);
  lastStart = startedAt;
  const attempts: Attempt[] = [];
  let handed = false;
  let review: AttemptRecord['review'] | undefined;
  let clash: AttemptRecord['clash'] | undefined;
  return {
    onAttempt: (a) => void attempts.push(structuredClone(a)),
    onReview: (r) => {
      const { oldReveal: _old, newReveal: _new, ...kept } = r;
      review = structuredClone(kept);
    },
    onClash: (r) => {
      const kept = Object.fromEntries(Object.entries(r).filter(([k]) => !(CLASH_TEXT_KEYS as readonly string[]).includes(k))) as AttemptRecord['clash'];
      clash = structuredClone(kept);
    },
    handedOver: () => void (handed = true),
    async finish(result) {
      // A call cancelled before it learned anything (no attempt, or only the attempt the cancel itself ended) leaves no record.
      if (!result.ok && result.reason === 'cancelled' && attempts.every((a) => a.reason === 'cancelled')) return;
      try {
        const outcome: AttemptOutcome = result.ok
          ? {
              kind: 'kept',
              habits: result.value.targets.map((t) => t.habit),
              dropped: result.value.dropped.map((d: Dropped) => ({ habit: d.target.habit, problems: [...d.problems] })),
              repairs: result.value.fallbacks,
            }
          : result.reason === 'cancelled'
            ? { kind: 'cancelled', ...(handed ? { handedOver: true as const } : {}) }
            : { kind: 'not_kept', reason: result.reason, message: result.message };
        const record: AttemptRecord = {
          scenarioId,
          startedAt,
          // Only these two fields of the provider: nothing else it holds is read.
          provider: provider.id,
          model: provider.model,
          plan: {
            level: plan.level,
            kind: plan.kind,
            dealType: plan.dealType,
            industry: plan.industry,
            anchor: plan.anchor,
            habits: plan.targets.map((t) => t.habit),
            ...(plan.context ? { context: { ...plan.context } } : {}),
            ...(plan.flip ? { flip: { ...plan.flip } } : {}),
            ...lessAndAsk(plan),
            ...(forcedPicks.has(plan) ? { forced: { ...forcedPicks.get(plan)! } } : {}),
          },
          attempts,
          outcome,
          ...(review === undefined ? {} : { review }),
          ...(clash === undefined ? {} : { clash }),
        };
        await store.putDevRecord(`${DEV_ATTEMPTS_PREFIX}${scenarioId}:${startedAt}`, scrub(record));
      } catch {
        // A record that cannot be written never touches the session.
      }
    },
  };
}

/** The plan's "do less" target and the target that asks, each by its place and habit; the statement by its id alone. */
function lessAndAsk(plan: GeneratePlan): Pick<AttemptRecord['plan'], 'less' | 'ask'> {
  const less = plan.targets.findIndex((t) => t.depth !== undefined);
  const ask = plan.targets.findIndex((t) => t.ask !== undefined);
  const d = less < 0 ? undefined : plan.targets[less].depth!;
  return {
    ...(d ? { less: { target: less, habit: plan.targets[less].habit, level: d.level, statement: d.statement } } : {}),
    ...(ask < 0 ? {} : { ask: { target: ask, habit: plan.targets[ask].habit } }),
  };
}

/** The recorder the app uses: only in a development build; in a production build this is `INERT` and the rest is dropped. */
export function devAttemptRecord(args: Omit<Parameters<typeof startAttemptRecord>[0], 'dev'>): AttemptRecorder {
  return import.meta.env.DEV ? startAttemptRecord({ ...args, dev: true }) : INERT;
}
