// Task 69 (rulings R-CA, R-CB, R-CC): the clash check after the situation. One model call per scenario whose plan has a "do less" point,
// after the situation is written and has passed its checks and before it is handed to the learner (`onSituation`): after that the learner
// is reading it, and it cannot change. It reads the situation beside the "do less" statement and returns `pass`, or `rewrite` with the
// clash. On `rewrite`, ONE rewrite of the situation is asked for, through the situation's own re-ask, with one problem line naming the
// clash (`CLASH_LINE`, sent whole); the rewrite goes through every situation check and is not asked again for what they find. Anything
// refused or failed leaves the original situation and the planned "do less" point exactly as they were. No second clash check is made.
// The prompt, the user message and the reply schema are the replay's (proposal (a), Script A), byte for byte; the problem line is Script
// C's. Named "clash", not "fit": the engine's fit step chooses the deal type and topic.
import { z } from 'zod';
import type { PointDepth, Scenario } from '@/content/schema';
import { roomOf } from '@/engine/budget';
import type { Finding } from '@/engine/generate-checks';
import { ownLimit } from '@/engine/own-limit';
import { situationText, statementText } from '@/engine/review';
import { structuredWithRetry } from '@/provider/retry';
import type { CallResult, FailReason, Provider, StructuredRequest } from '@/provider/types';

export const CLASH_PURPOSE = 'clash_check' as const;
/** The reply's room, as replayed. */
export const CLASH_MAX_TOKENS = 300;
/**
 * The check is OFF by default (ruling R-CD: live false alarms, 12 of 32). The code stays; a caller turns it on with the `clash` option, and
 * the runner with `TTT_CLASH=on`. The app sets no option, so it does not run there.
 */
export const CLASH_ON = false;
/**
 * The longest the check's call may take, each call of it (a re-ask of an unusable reply among them) on its own clock, as the review pass's
 * calls (`REVIEW_TIMEOUT_MS`): the learner waits on the first screen for it. A call that runs out is not asked again: the situation stands,
 * recorded "timed out". The rewrite is a situation call and keeps the writing's limit (`GENERATE_TIMEOUT_MS`).
 */
export const CLASH_TIMEOUT_MS = 45_000;

/** The system prompt, as replayed. Not to be reworded: a change is a change to what a model is told, and needs its own measurement. */
export const CLASH_SYSTEM = [
  'You read a short work situation for a technology transactions counsel, and a statement about one habit of an experienced counsel: when it applies, less than the full work is done, and the statement says what is done instead and what is given up.',
  "Decide whether the statement's case holds in this situation as written.",
  'Reply in JSON with three fields:',
  '- verdict: "pass" if nothing in the situation makes the statement\'s case false or only partly true; "rewrite" if something does.',
  '- clash: for "rewrite", one sentence naming what in the situation makes the case false or only partly true; for "pass", an empty string.',
  '- where: for "rewrite", where that is: "anchor", "brief", "ask", "fact:<word>" with the fact\'s word (who, what, when, where, why or how), or "statement" if the statement itself does not fit this deal; for "pass", an empty string.',
].join('\n');

/**
 * The user message, as replayed: the anchor line the situation was written from (where there is one), the situation as the learner reads
 * it (the ask, the brief, the six facts with their marks and whys), then the statement as the "do less" point holds it. Only the fields
 * `statementText` reads are read: the lead's own notes on a statement (Task 67) are never in the point's depth, and never here.
 */
export function clashUser(situation: Pick<Scenario, 'ask' | 'brief' | 'facts'>, anchorLine: string | null, depth: PointDepth): string {
  return [
    ...(anchorLine ? [`Anchor (the line the situation was written from): ${anchorLine}`] : []),
    situationText(situation as Scenario),
    '',
    'Statement:',
    statementText({ depth } as Scenario['points'][number]),
  ].join('\n');
}

export const ClashSchema = z.object({ verdict: z.enum(['pass', 'rewrite']), clash: z.string().max(600), where: z.string().max(80) });
export type ClashReply = z.infer<typeof ClashSchema>;

/** The forms `where` is asked for (the replay's `formOk`): recorded, never a refusal. */
const WHERE = /^(anchor|brief|ask|statement|fact:(who|what|when|where|why|how))$/;
export const formOk = (v: ClashReply): boolean =>
  v.verdict === 'pass' ? v.clash.trim() === '' && (v.where.trim() === '' || WHERE.test(v.where.trim())) : v.clash.trim() !== '' && WHERE.test(v.where.trim());

/**
 * The room the check's prompt is held to, in characters, as the review's: the system text in the role slot, the user text in the scenario
 * slot with every other slot's room lent to it. One over its room is not sent (`skipped`, "over its room").
 */
export const CLASH_SYSTEM_ROOM = roomOf('role');
export const CLASH_USER_ROOM = roomOf('scenario', ['card', 'point', 'conversation', 'answer']);

// ---- The rewrite's one problem line ----

/** The one problem line the clash adds to the situation's re-ask, after the field name the app gives a path it does not name ("the reply"). */
export const CLASH_LINE = "the situation makes the statement's case false or only partly true: {clash}";

/** The finding the rewrite is asked with: its line sent whole (`whole`: FEEDBACK_LINE_MAX is raised for this line only). */
export const clashFinding = (clash: string): Finding => ({
  path: 'situation', problem: `situation: clash: ${clash}`, says: CLASH_LINE.replace('{clash}', () => clash.trim()), whole: true,
});

// ---- The check ----

export type ClashOutcome = 'passed' | 'rewritten' | 'refused' | 'failed' | 'skipped';

/**
 * What the check did, for the developer and the runner (never shown to a learner, never stored with the scenario).
 * - `ran`: a check call was asked for. `outcome`: `passed` (the situation stands), `rewritten` (the rewrite is the situation shown and
 *   used for the points), `refused` (the rewrite failed a situation check: the original stands), `failed` (a call failed or a reply was
 *   unusable: the original stands), `skipped` (no call).
 * - `why`: for `skipped`, "switched off", "no do-less point" or "over its room"; for `failed`, "timed out", "call failed (<reason>)",
 *   "unclear reply" (a `rewrite` with no clash), "rewrite timed out" or "rewrite failed (<reason>)"; for `refused`, "checks".
 * - `verdict`, `clash`, `where`, `formOk`: the check's reply (`clash` and `where` are the model's text).
 * - `rewritten`: the rewrite is the situation used. `problems`: what the situation checks found in the rewrite, or the failure's message.
 * - `line`: the problem line as sent; `shown`: whether the re-ask showed the original reply back (only where the whole fits its room).
 * - `situationBefore` / `situationAfter`: the situation as the check reads it (`situationText`), before and as rewritten (where a rewrite parsed).
 * - `msCheck` / `msRewrite`: time of the check's calls and of the rewrite's. `callsCheck` / `callsRewrite`: their model calls; `calls` both.
 */
export interface ClashReport {
  ran: boolean;
  outcome: ClashOutcome;
  why?: string;
  verdict?: 'pass' | 'rewrite';
  clash?: string;
  where?: string;
  formOk?: boolean;
  rewritten: boolean;
  problems?: string[];
  line?: string;
  shown?: boolean;
  situationBefore?: string;
  situationAfter?: string;
  msCheck: number;
  msRewrite: number;
  callsCheck: number;
  callsRewrite: number;
  calls: number;
}

/** What the one rewrite came to, as the writing's situation step reads it (generate.ts makes the call and runs the checks). */
export type RewriteResult<S> =
  | { kind: 'kept'; situation: S; after: string }
  | { kind: 'refused'; problems: string[]; after: string }
  | { kind: 'failed'; reason: FailReason; message: string }
  | { kind: 'cancelled' };

export interface ClashArgs<S> {
  p: Provider;
  /** The writing's signal: the learner leaving cancels the check. The check's calls' time is `CLASH_TIMEOUT_MS`, never the writing's. */
  signal: AbortSignal | undefined;
  /** Default `CLASH_ON`. */
  on?: boolean;
  /** The situation as the learner would read it (the draft's ask, brief and facts). */
  draft: Pick<Scenario, 'ask' | 'brief' | 'facts'>;
  anchorLine: string | null;
  /** The "do less" point's depth as it will be stored; null where the plan has no "do less" point. */
  depth: PointDepth | null;
  /**
   * The one rewrite: the situation's re-ask with `finding` as its one problem line, every situation check on the reply, and no re-ask for
   * what they find. Its calls are counted by `count`. Returns what it came to and what the re-ask said.
   */
  rewrite: (finding: Finding, count: () => void) => Promise<{ result: RewriteResult<S>; line: string; shown: boolean }>;
}

/**
 * The clash check. Returns the situation to hand over (the rewrite, or null where the original stands) and what was done; or `cancelled`
 * where the signal was aborted during it. Never throws: a call that throws, fails or gives an unusable reply leaves the original.
 */
export async function clashCheck<S>(a: ClashArgs<S>): Promise<{ rewritten: S | null; report: ClashReport } | { cancelled: true }> {
  const zero = { rewritten: false, msCheck: 0, msRewrite: 0, callsCheck: 0, callsRewrite: 0, calls: 0 };
  const skipped = (why: string) => ({ rewritten: null, report: { ran: false, outcome: 'skipped' as const, why, ...zero } });
  if (!(a.on ?? CLASH_ON)) return skipped('switched off');
  if (a.depth === null) return skipped('no do-less point');
  const user = clashUser(a.draft, a.anchorLine, a.depth);
  if (CLASH_SYSTEM.length > CLASH_SYSTEM_ROOM || user.length > CLASH_USER_ROOM) return skipped('over its room');

  const outer = a.signal;
  const aborted = () => outer?.aborted === true;
  let callsCheck = 0;
  let callsRewrite = 0;
  let msCheck = 0;
  let msRewrite = 0;
  const situationBefore = situationText(a.draft as Scenario);
  const done = (outcome: Exclude<ClashOutcome, 'skipped'>, more: Partial<ClashReport>, rewritten: S | null = null) => ({
    rewritten,
    report: { ran: true, outcome, rewritten: rewritten !== null, situationBefore, ...more, msCheck, msRewrite, callsCheck, callsRewrite, calls: callsCheck + callsRewrite },
  });
  const checker = ownLimit(a.p, outer, CLASH_TIMEOUT_MS, `the clash check took longer than ${CLASH_TIMEOUT_MS / 1000} s`, () => callsCheck++);
  const t0 = Date.now();
  let r: CallResult<ClashReply>;
  try {
    // The app's structured call with its usual re-asks of an unusable or cut-off reply, as the replay made it.
    const req: StructuredRequest<ClashReply> = { purpose: CLASH_PURPOSE, system: CLASH_SYSTEM, user, schema: ClashSchema, maxTokens: CLASH_MAX_TOKENS, timeoutMs: CLASH_TIMEOUT_MS, ...(outer ? { signal: outer } : {}) };
    r = await structuredWithRetry(checker, req);
  } catch (e) {
    msCheck = Date.now() - t0;
    if (aborted()) return { cancelled: true };
    return done('failed', { why: 'call failed (threw)', problems: [e instanceof Error ? e.message : String(e)] });
  }
  msCheck = Date.now() - t0;
  if (aborted()) return { cancelled: true };
  if (!r.ok) return done('failed', { why: r.reason === 'timeout' ? 'timed out' : `call failed (${r.reason})`, problems: [r.message] });
  const v = r.value;
  const seen = { verdict: v.verdict, clash: v.clash, where: v.where, formOk: formOk(v) };
  if (v.verdict === 'pass') return done('passed', seen);
  // A rewrite that names no clash gives the writer nothing to act on: unusable, and the original stands.
  if (v.clash.trim() === '') return done('failed', { ...seen, why: 'unclear reply' });

  const t1 = Date.now();
  let made: Awaited<ReturnType<ClashArgs<S>['rewrite']>>;
  try {
    made = await a.rewrite(clashFinding(v.clash), () => callsRewrite++);
  } catch (e) {
    msRewrite = Date.now() - t1;
    if (aborted()) return { cancelled: true };
    return done('failed', { ...seen, why: 'rewrite failed (threw)', problems: [e instanceof Error ? e.message : String(e)] });
  }
  msRewrite = Date.now() - t1;
  const res = made.result;
  if (res.kind === 'cancelled' || aborted()) return { cancelled: true };
  const asked = { line: made.line, shown: made.shown };
  if (res.kind === 'failed') return done('failed', { ...seen, ...asked, why: res.reason === 'timeout' ? 'rewrite timed out' : `rewrite failed (${res.reason})`, problems: [res.message] });
  if (res.kind === 'refused') return done('refused', { ...seen, ...asked, why: 'checks', problems: res.problems, situationAfter: res.after });
  return done('rewritten', { ...seen, ...asked, situationAfter: res.after }, res.situation);
}
