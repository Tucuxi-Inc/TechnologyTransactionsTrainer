// Task 68 (ruling R-BZ, the lead's choice "Review pass"): one model call per scenario, after every point is written and the whole scenario
// has passed its checks, and before the scenario is handed back to be saved. It runs only where the scenario has a "do less" point with at
// least one point shown before it. It reads the whole session as shown and may return a new reveal for the "do less" point only; anything
// else stays as written. A new reveal goes through every check a "do less" point's reveal meets, and a byte guard holds that nothing else
// changed. The prompt and the user message are the replay's (proposal (b), run on 95 recorded sessions), byte for byte.
import { z } from 'zod';
import type { Content } from '@/content/load';
import type { Scenario } from '@/content/schema';
import { roomOf } from '@/engine/budget';
import { generatedProblems, LESS_REVEAL_MAX, pointFindings } from '@/engine/generate-checks';
import { REVEAL_MAX } from '@/engine/generate-shape';
import type { Situation, WrittenPoint } from '@/engine/generate-shape';
import { LEAD_OPENING } from '@/engine/less-point';
import type { GeneratePlan } from '@/engine/picker';
import { shortenReply } from '@/engine/shorten';
import type { Describe, Shortening } from '@/engine/shorten';
import { ownLimit } from '@/engine/own-limit';
import { structuredWithRetry } from '@/provider/retry';
import type { Provider, ReplyIssue, StructuredRequest } from '@/provider/types';

export const REVIEW_PURPOSE = 'review_reveal' as const;
/** The size of the reply the review wants: a reveal of at most 300 characters, or `{"keep": true}` (the replay's). */
export const REVIEW_MAX_TOKENS = 400;
/** The review runs by default; the runner may turn it off for a measured run (`TTT_REVIEW=off`). The app has no switch. */
export const REVIEW_ON = true;

/** The system prompt, as replayed. Not to be reworded: a change is a change to what a model is told, and needs its own measurement. */
export const REVIEW_SYSTEM = [
  'You review one training session for a technology transactions counsel after it was written. The session is a situation and its points, shown to the learner one after another in the order given.',
  'One point is the "do less" point: its statement says that here less than the full work on its habit is the call. Its reveal gives the reason in this context.',
  'Decide whether that reveal should be rewritten so that it answers what a point shown before it said or did, where the two would otherwise read as disagreeing, or as repeating or putting off work without saying so.',
  'If the reveal can stand, reply {"keep": true}. If it should be rewritten, reply {"reveal": "<the new reveal>"}. The new reveal is held to these bounds:',
  '- It may answer only points shown before the "do less" point. It does not mention or draw on any point shown after it.',
  '- It adds no fact, name, figure or date the situation does not hold.',
  "- It keeps the statement's call: it still gives the reason why less is right here.",
  `- It is at most ${LESS_REVEAL_MAX} characters, one or two sentences, the reason in this context only, and does not use the words "${LEAD_OPENING}": the app adds its own opening.`,
  'Change nothing else.',
].join('\n');

// ---- The user message, as replayed ----

const factLine = (f: Scenario['facts'][number]) => `- ${f.word} (matters: ${f.matters}): ${f.text} Why: ${f.why}`;

/** The situation as the learner reads it: the ask, the brief, the six facts with their marks and whys. */
export function situationText(s: Scenario): string {
  return [`Ask, from ${s.ask.name} (${s.ask.role}): ${s.ask.text}`, `Brief: ${s.brief}`, 'Facts:', ...s.facts.map(factLine)].join('\n');
}

/**
 * The "do less" statement as the point holds it: its kind, when, and what it does, does instead, gives up and notes for later. Only these
 * fields of the stored depth are read: the lead's own notes on a statement (Task 67) are never in the stored point, and never here.
 */
export function statementText(p: Scenario['points'][number]): string {
  const d = p.depth as Record<string, unknown>;
  const line = (label: string, v: unknown) => (typeof v === 'string' && v.trim() !== '' ? [`${label}: ${v}`] : []);
  return [
    `Kind: ${String(d.level)}`,
    ...line('When', d.when),
    ...line('Does', d.does),
    ...(typeof d.insteadSays === 'string' ? [`Instead${typeof d.instead === 'string' ? ` (${d.instead})` : ''}: ${d.insteadSays}`] : line('Instead', d.instead)),
    ...line('Gives up', d.givesUp),
    ...line('Note for later', d.noteForLater),
  ].join('\n');
}

/** A point as the learner reads it: its question, its notices with their labels, and its reveal under the label given. */
export function pointText(p: Scenario['points'][number], revealLabel = 'Reveal'): string {
  return [`Question: ${p.question}`, 'Notices:', ...p.notices.map((n) => `- ${n.label}: ${n.text}`), `${revealLabel}: ${p.reveal}`].join('\n');
}

/**
 * The user message: the situation, then every point in the order shown, each labelled as shown before the "do less" point, the "do less"
 * point itself (with its statement, and its reveal marked as the text that may be replaced), or shown after it. `k` is the "do less"
 * point's place among the scenario's points.
 */
export function reviewUser(sc: Scenario, k: number): string {
  const blocks = sc.points.map((p, i) => {
    if (i === k) return [`Point ${i + 1}: the "do less" point`, 'Statement:', statementText(p), pointText(p, 'Reveal (the text you may replace)')].join('\n');
    return [`Point ${i + 1}: shown ${i < k ? 'before' : 'after'} the "do less" point`, pointText(p)].join('\n');
  });
  return [situationText(sc), '', 'Points, in the order shown:', '', blocks.join('\n\n')].join('\n');
}

/**
 * The room the review's prompt is held to, in characters: the system text in the role slot; the user text in the scenario slot with the
 * room of every other slot lent to it (the prompt has no card, point, conversation or answer of its own). Together they are the whole room
 * of a prompt (budget.ts `SLOTS`). The user text is not cut: one over its room is not sent (`skipped`, "over its room").
 */
export const REVIEW_SYSTEM_ROOM = roomOf('role');
export const REVIEW_USER_ROOM = roomOf('scenario', ['card', 'point', 'conversation', 'answer']);

// ---- The reply ----

/**
 * The reply: `keep`, or a `reveal` (at most `REVEAL_MAX` at the schema; the "do less" point's own 300-character cap is a check, after).
 * Loose: a key the model adds is not dropped by the schema but carried to the point (`applyReply`), where the byte guard refuses it;
 * nothing a model adds can pass unseen.
 */
export const ReviewSchema = z.looseObject({ keep: z.boolean().optional(), reveal: z.string().max(REVEAL_MAX).optional() });
export type ReviewReply = z.infer<typeof ReviewSchema>;

/** The scenario with the reply's fields put on point k (every field but `keep`); every other point and field as it was. */
export function applyReply(before: Scenario, k: number, reply: Record<string, unknown>): Scenario {
  const { keep: _keep, ...fields } = reply;
  return { ...before, points: before.points.map((p, i) => (i === k ? { ...p, ...fields } : p)) } as Scenario;
}

// ---- The byte guard ----

/** Every leaf of a JSON value, by dotted path. */
function leaves(v: unknown, at = '', out = new Map<string, string>()): Map<string, string> {
  if (v !== null && typeof v === 'object') {
    const entries = Array.isArray(v) ? v.map((x, i) => [String(i), x] as const) : Object.entries(v as object);
    if (entries.length === 0) out.set(at, JSON.stringify(v));
    for (const [key, x] of entries) leaves(x, at === '' ? key : `${at}.${key}`, out);
  } else out.set(at, JSON.stringify(v));
  return out;
}

/** The paths whose values differ between two JSON values, added and removed paths included. */
export function diffPaths(a: unknown, b: unknown): string[] {
  const la = leaves(a);
  const lb = leaves(b);
  return [...new Set([...la.keys(), ...lb.keys()])].filter((p) => la.get(p) !== lb.get(p)).sort();
}

export interface GuardResult { ok: boolean; byteEqual: boolean; paths: string[] }

/**
 * The scenario after the review, with the reveal of point k as it was put back, must equal the scenario before byte for byte
 * (JSON.stringify, so key order counts), and the only path that differs from the scenario before must be `points.<k>.reveal`.
 */
export function guard(before: Scenario, after: Scenario, k: number): GuardResult {
  const restored = { ...after, points: after.points.map((p, i) => (i === k ? { ...p, reveal: before.points[k].reveal } : p)) };
  const byteEqual = JSON.stringify(restored) === JSON.stringify(before);
  const paths = diffPaths(before, after);
  return { ok: byteEqual && paths.every((p) => p === `points.${k}.reveal`), byteEqual, paths };
}

// ---- The checks ----

/** What `reviewPass` checks a scenario against: the plan its points were kept on, the situation and the points as written, and the earlier text a look-alike's writer was given. */
export interface ReviewChecks {
  content: Content;
  /** The plan with the targets kept, in the scenario's order (generate.ts `keptPlan`). */
  plan: GeneratePlan;
  situation: Situation;
  /** The points as written, in the scenario's order. */
  points: readonly WrittenPoint[];
  /** As `generatedProblems` was given it for this scenario. */
  gave: { questions: boolean } | null;
}

/**
 * Every problem the app's checks find in a scenario for its "do less" point k: the whole-scenario check (`generatedProblems`: the schema,
 * the loader, the situation's rules and every point's rules, the 300-character cap and the no-lead rule, the point-string rules and the
 * name checks among them), and the point step's own check of the "do less" point (`pointFindings`) against every other point as kept. A
 * throw is a problem.
 */
export function problemsOf(sc: Scenario, k: number, c: ReviewChecks): string[] {
  const out: string[] = [];
  try {
    out.push(...generatedProblems(sc, c.content, c.plan, c.gave));
  } catch (e) {
    out.push(`(scenario): could not be checked: ${(e as Error).message}`);
  }
  try {
    const kept = c.points.map((point, i) => ({ target: i, point })).filter((x) => x.target !== k);
    const point: WrittenPoint = { ...c.points[k], reveal: sc.points[k].reveal };
    out.push(...pointFindings({ point, target: k, situation: c.situation, plan: c.plan, content: c.content, kept, pending: [] }).map((f) => f.problem));
  } catch (e) {
    out.push(`points.${k}: could not be checked: ${(e as Error).message}`);
  }
  return [...new Set(out)];
}

/** The one problem the "do less" reveal's length gives (`lessRules`): a refusal of it alone is mended by the shortening call. */
const isLength = (problem: string, k: number) =>
  new RegExp(`^points\\.${k}\\.reveal: is \\d+ characters; on a point where less is the call it is at most ${LESS_REVEAL_MAX}$`).test(problem);

// ---- The pass ----

export type ReviewOutcome = 'kept' | 'rewritten' | 'refused' | 'skipped';

/**
 * What the review did, for the developer and the runner (never shown to a learner, never stored with the scenario). `ran`: a review call
 * was asked for. `why`: for `skipped`, "switched off", "no do-less point", "none before" or "over its room"; for `refused`, "guard",
 * "checks", "length, after shortening", "unclear reply" or "call failed (<reason>)". `reasked`: the shortening route was taken on the new
 * reveal. `problems`: what the checks found in the new reveal that the scenario before did not have (they may quote it). `point`: the
 * "do less" point's place among the scenario's points. `oldReveal` / `newReveal`: the reveal before, and the one the reply proposed (as
 * shortened, where it was). `ms` / `calls`: time and model calls of the pass, the shortening's among them.
 */
export interface ReviewReport {
  ran: boolean;
  outcome: ReviewOutcome;
  why?: string;
  reasked: boolean;
  problems?: string[];
  point?: number;
  oldReveal?: string;
  newReveal?: string;
  extraKeys?: string[];
  guard?: GuardResult;
  shortened?: Shortening;
  ms: number;
  calls: number;
}

/**
 * The longest one call of the pass may take: the review call, each of its re-asks, and each shortening call, every one on its own clock
 * (ruling, Task 68 review F1: the learner waits for the pass, and the replay's longest review call took 19.9 s, p90 8.5 s). Not the
 * writing's `GENERATE_TIMEOUT_MS`. A call that runs out is not asked again: the scenario stands as written, recorded "timed out".
 */
export const REVIEW_TIMEOUT_MS = 45_000;

export interface ReviewArgs extends ReviewChecks {
  p: Provider;
  scenario: Scenario;
  /** The writing's signal: the learner leaving cancels the pass. Each call's time is `REVIEW_TIMEOUT_MS`, never the writing's. */
  call: { signal: AbortSignal | undefined };
  /** How the shortening call names and holds the reveal (generate.ts: the point step's own, `shortenItems('point')`). */
  describe: Describe;
  /** Default `REVIEW_ON`. */
  on?: boolean;
  /** Mutation seam for the guard's own test: how a reply is put on the scenario. Default `applyReply`. */
  apply?: typeof applyReply;
}

/**
 * The review pass. Returns the scenario to keep, which differs from the one given, if at all, only in the "do less" point's reveal, and
 * what was done; or `cancelled` where the signal was aborted during it. Never throws for a reply: a call that fails, a reply that cannot
 * be used, or one refused leaves the scenario as it was.
 */
export async function reviewPass(a: ReviewArgs): Promise<{ scenario: Scenario; report: ReviewReport } | { cancelled: true }> {
  const before = a.scenario;
  const apply = a.apply ?? applyReply;
  const skipped = (why: string, more: Partial<ReviewReport> = {}) => ({ scenario: before, report: { ran: false, outcome: 'skipped' as const, why, reasked: false, ms: 0, calls: 0, ...more } });
  if (!(a.on ?? REVIEW_ON)) return skipped('switched off');
  const k = before.points.findIndex((p) => p.depth !== undefined);
  if (k < 0) return skipped('no do-less point');
  if (k === 0) return skipped('none before', { point: k });
  const user = reviewUser(before, k);
  if (REVIEW_SYSTEM.length > REVIEW_SYSTEM_ROOM || user.length > REVIEW_USER_ROOM) return skipped('over its room', { point: k });

  const outer = a.call.signal;
  // Every call of the pass, the shortening's among them: counted, and each held to `REVIEW_TIMEOUT_MS` on its own clock. The provider is
  // told the same limit; where it does not keep it, the call's own signal is aborted at the limit and the call counts as timed out. The
  // dev build's recorder is still told why a call is asked again (`onReask`).
  let calls = 0;
  const counted: Provider = ownLimit(a.p, outer, REVIEW_TIMEOUT_MS, `the review call took longer than ${REVIEW_TIMEOUT_MS / 1000} s`, () => calls++);
  const t0 = Date.now();
  const oldReveal = before.points[k].reveal;
  const done = (outcome: Exclude<ReviewOutcome, 'skipped'>, scenario: Scenario, more: Partial<ReviewReport>) =>
    ({ scenario, report: { ran: true, outcome, reasked: false, point: k, oldReveal, ...more, ms: Date.now() - t0, calls } });
  const aborted = () => outer?.aborted === true;
  const failed = (reason: string) => (reason === 'timeout' ? 'timed out' : `call failed (${reason})`);
  try {
    return await judgeReply();
  } catch (e) {
    // A provider that throws: the scenario stands as written; the record keeps where the pass was and the calls it made.
    if (aborted()) return { cancelled: true };
    return done('refused', before, { why: 'call failed (threw)', problems: [e instanceof Error ? e.message : String(e)] });
  }

  async function judgeReply(): Promise<{ scenario: Scenario; report: ReviewReport } | { cancelled: true }> {
  const req: StructuredRequest<ReviewReply> = { purpose: REVIEW_PURPOSE, system: REVIEW_SYSTEM, user, schema: ReviewSchema, maxTokens: REVIEW_MAX_TOKENS, timeoutMs: REVIEW_TIMEOUT_MS, ...(outer ? { signal: outer } : {}) };
  const r = await structuredWithRetry(counted, req);
  if (aborted()) return { cancelled: true };
  if (!r.ok) return done('refused', before, { why: failed(r.reason), problems: [r.message] });
  const reply = r.value as Record<string, unknown>;
  const extraKeys = Object.keys(reply).filter((x) => x !== 'keep' && x !== 'reveal');
  const hasReveal = typeof reply.reveal === 'string';
  const extra = extraKeys.length > 0 ? { extraKeys } : {};
  if (!hasReveal && extraKeys.length === 0) return reply.keep === true ? done('kept', before, {}) : done('refused', before, { why: 'unclear reply' });
  if (reply.keep === true && hasReveal) return done('refused', before, { why: 'unclear reply', newReveal: reply.reveal as string, ...extra });
  if (hasReveal && reply.reveal === oldReveal && extraKeys.length === 0) return done('kept', before, {});

  // The scenario with the reply in place, the app's checks on it beside the same checks on the scenario before, then the guard.
  const baseline = problemsOf(before, k, a);
  const judged = (fields: Record<string, unknown>) => {
    const after = apply(before, k, fields);
    const problems = problemsOf(after, k, a).filter((p) => !baseline.includes(p));
    return { after, problems, guard: guard(before, after, k) };
  };
  const newReveal = hasReveal ? (reply.reveal as string) : oldReveal;
  const first = judged(reply);
  const seen = { newReveal, ...extra, problems: first.problems, guard: first.guard };
  if (!first.guard.ok) return done('refused', before, { why: 'guard', ...seen });
  if (first.problems.length === 0) return done('rewritten', first.after, seen);
  if (!first.problems.every((p) => isLength(p, k))) return done('refused', before, { why: 'checks', ...seen });

  // Refused for its length alone: one pass of the shortening route over-long point texts take (shorten.ts, the same call and rules), on
  // the reveal held to the "do less" point's cap, then every check and the guard again. That route keeps its own rule of up to
  // `MAX_SHORTENINGS` (2) shortening calls, the second only after a first that failed, was cut off or left the reveal still too long.
  const issue: ReplyIssue = { path: 'reveal', code: 'too_big', maximum: LESS_REVEAL_MAX, length: newReveal.length };
  const refused = { ok: false as const, reason: 'unusable' as const, message: `the reveal is over ${LESS_REVEAL_MAX} characters`, issues: [issue], refusedForLength: { reveal: newReveal } };
  const m = await shortenReply<{ reveal: string }>(counted, { schema: z.object({ reveal: z.string().max(LESS_REVEAL_MAX) }), timeoutMs: REVIEW_TIMEOUT_MS, ...(outer ? { signal: outer } : {}) }, refused, a.describe);
  if (aborted()) return { cancelled: true };
  const asked = { reasked: true, shortened: m.report };
  if (!m.result.ok) return done('refused', before, { why: m.result.reason === 'timeout' ? 'timed out' : 'length, after shortening', ...seen, ...asked, problems: [...first.problems, m.result.message] });
  const second = judged({ reveal: m.result.value.reveal });
  const now = { ...seen, ...asked, newReveal: m.result.value.reveal, problems: second.problems, guard: second.guard };
  if (!second.guard.ok) return done('refused', before, { ...now, why: 'guard' });
  if (second.problems.length > 0) return done('refused', before, { ...now, why: 'length, after shortening' });
  return done('rewritten', second.after, now);
  }
}
