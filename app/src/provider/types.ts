import type { z } from 'zod';

export interface ModelInfo {
  id: string;
  name: string;
  /** true: runs outside this computer */
  remote?: boolean;
  /** Capability facts the provider itself reported, or absent. Never written by this app. */
  detail?: string;
}

/**
 * Why a call failed. `truncated`: the reply hit its token cap before it finished. `timeout`: the
 * call took longer than MODEL_CALL_TIMEOUT_MS. `cancelled`: the app aborted the call (the learner
 * left); it is never shown to the learner as an error. `key_missing` / `key_unreadable`: the Mac app only, the Keychain had no key
 * for the call, or would not give it (denied or locked); no request was sent.
 */
export type FailReason =
  | 'unusable'
  | 'truncated'
  | 'refused'
  | 'auth'
  | 'rate_limit'
  | 'network'
  | 'provider'
  | 'timeout'
  | 'cancelled'
  | 'key_missing'
  | 'key_unreadable';

/** The longest any one model call may take; each provider enforces it. */
export const MODEL_CALL_TIMEOUT_MS = 120_000;

/**
 * One thing the schema refused in a reply that parsed as JSON: where (`path`, dot-separated), which kind (`code`, the schema's
 * own), and for a text over its limit the limit (`maximum`) and the text's length (`length`) as the schema checked it, which is
 * its length after white space is tidied. No text of the reply is in it.
 */
export interface ReplyIssue { path: string; code: string; maximum?: number; length?: number }

/**
 * `unwrapped`: present (true) on a structured result only when the whole reply was one code fence and was read as its inside
 * (`unwrapFence`); absent on a bare reply. `among`: present (true) only when the reply did not parse as it stood and the one JSON object
 * among its words was read as the reply (`objectAmongWords`: words round the object, or a stray end inside a fence); such a reply is
 * never marked `unwrapped`, and a reply that was cut off is never read this way. `issues`: on an `unusable` structured result, where the reply parsed as JSON and the
 * schema refused it, at most 12. `refusedForLength`: on such an `unusable` result only where every issue was a text over its
 * limit, the parsed reply as the model wrote it, so that the caller that asks again can show it back to that same call. In
 * memory, and for that one use: nothing logs it, stores it, puts it in a message or shows it to a learner. It is not an accepted
 * value and is never used as one.
 */
export type CallResult<T> =
  | { ok: true; value: T; unwrapped?: true; among?: true }
  | { ok: false; reason: FailReason; message: string; issues?: readonly ReplyIssue[]; refusedForLength?: unknown };

export type Purpose =
  | 'model_check'
  | 'match_fact'
  | 'read_answer'
  | 'acknowledge'
  | 'draft_note'
  | 'variant'
  | 'reflect_narrative'
  /** Writing a scenario's situation. */
  | 'generate_scenario'
  /** Writing one point of a scenario. */
  | 'generate_point'
  /** Choosing the deal type and the topic a statement that does less is true of, before a scenario's situation is written. */
  | 'fit'
  /** Shortening the texts of a written reply that are over their limits, and nothing else (a reply the schema refused for length alone). */
  | 'shorten'
  /** Reviewing a written scenario's "do less" reveal against the points shown before it (Task 68): keep it, or a new reveal. */
  | 'review_reveal'
  /** Checking a written situation against its "do less" statement before it is handed over (Task 69): pass, or rewrite with the clash. */
  | 'clash_check'
  /** Wording a follow-up to what the learner wrote. */
  | 'follow_up'
  /** Reading a learner's own scenario: the restatement, the facts it states, and the habits that fit. */
  | 'read_own'
  /** Writing an own scenario's questions and labels, one per point, from its confirmed reading. */
  | 'plan_own'
  /** Teach-back: the simulated first-year writes a short look-alike case and asks one question about it (engine/teachback.ts). */
  | 'teachback_question'
  /** Teach-back: the mentor reads the learner's explanation and answer, quoting the learner's words, and writes one note. */
  | 'teachback_read'
  /** Draft triage: reading an uploaded document's kind, parties or product, main parts and, for a product document, its own answers to the product questions (engine/triage/structure.ts). */
  | 'read_structure'
  /** Draft triage: the mentor's hidden reading of a chunk of the document's sections. */
  | 'read_issues'
  /** Draft triage: coaching the learner's sweep of the document. */
  | 'coach_sweep'
  /** Draft triage: pressing on a call the learner made on an issue. */
  | 'press_call';

export interface StructuredRequest<T> {
  purpose: Purpose;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  /** The size of the reply the engine wants. Each provider adds its own room for thinking. */
  maxTokens: number;
  /**
   * Where `maxTokens` is a ceiling far above any real reply: the size a reply that keeps to the prompt's own limits needs. A provider
   * whose output limit bounds the wait rather than the spend (Ollama, where a runaway reply would otherwise run to the call's timeout)
   * sizes its reply by it (`replyTokens`), so a runaway is cut off early and re-asked. Absent: `maxTokens`.
   */
  expectedTokens?: number;
  /** Aborting it cancels the call, which then fails as `cancelled`. */
  signal?: AbortSignal;
  /** Set only on the one re-ask after a `truncated` reply; a provider may give it more room. */
  afterTruncation?: boolean;
  /** The longest this one call may take; when absent, `MODEL_CALL_TIMEOUT_MS`. */
  timeoutMs?: number;
}

export interface TextRequest {
  purpose: Purpose;
  system: string;
  user: string;
  /** The size of the reply the engine wants. Each provider adds its own room for thinking. */
  maxTokens: number;
  onText?: (delta: string) => void;
  /** Aborting it cancels the call, which then fails as `cancelled`. */
  signal?: AbortSignal;
}

/**
 * Why the device asks a model again, in one fixed word or phrase of this closed list: never a sentence that quotes a reply, a
 * prompt or the learner's words. `unusable reply` and `cut off` are the retry loop's own; `refused reply` is a value a caller
 * refused without saying why; the others are the device's checks on a reply that parsed.
 */
export const REASK_REASONS = [
  'unusable reply',
  'cut off',
  'refused reply',
  'quote not found',
  'verdict',
  'wrong word',
  'names a rung',
  'names a habit otherwise',
  'asks a question',
  'not one question',
  'brings in a name',
  'brings in a figure',
  'brings in a placeholder',
  'brings in a contact',
  'check could not run',
  'opens with praise',
  'another script',
  'internal term',
  // Draft triage (engine/triage/): the device's checks on the triage calls' replies.
  'states a rule',
  'says what it would do',
  'presumes the call',
  'names a section',
  'states a finding',
  'proposes the alternative',
] as const;
export type ReAskReason = (typeof REASK_REASONS)[number];

export interface Provider {
  id: 'anthropic' | 'ollama' | 'scripted';
  model: string;
  /**
   * Optional, and set only by the development build's recorder (src/dev/call-record.ts): told, by the code that decides to ask
   * a model again, why, just before the ask is made. Nothing is passed in a production build and nothing calls it; no call
   * site changes what it does with or without it (see `reportReask`).
   */
  onReask?: (reason: ReAskReason) => void;
  listModels(): Promise<CallResult<ModelInfo[]>>;
  structured<T>(req: StructuredRequest<T>): Promise<CallResult<T>>;
  text(req: TextRequest): Promise<CallResult<string>>;
}

/**
 * The reply size a provider that bounds the wait by its output limit asks for: `expectedTokens` when given, doubled on the one re-ask
 * after a `truncated` reply (so a real reply that ran past it still fits), and never above `maxTokens`; `maxTokens` otherwise.
 */
export function replyTokens(req: Pick<StructuredRequest<unknown>, 'maxTokens' | 'expectedTokens' | 'afterTruncation'>): number {
  if (req.expectedTokens === undefined) return req.maxTokens;
  return Math.min(req.maxTokens, req.expectedTokens * (req.afterTruncation ? 2 : 1));
}
