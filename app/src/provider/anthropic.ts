import Anthropic, {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AnthropicError,
  AuthenticationError,
  PermissionDeniedError,
  RateLimitError,
  type Middleware,
} from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { isDesktop, KeychainError, NATIVE_KEY_PLACEHOLDER, nativeFetch, setupFetch } from '@/platform/desktop';
import { KEY_MAC_MISSING, KEY_MAC_READ_FAILED } from '@/ui/copy-batch-9';
import { callDeadline, type Deadline } from './deadline';
import { readReply, refusalOf } from './reply-text';
import {
  MODEL_CALL_TIMEOUT_MS,
  type CallResult,
  type FailReason,
  type ModelInfo,
  type Provider,
  type StructuredRequest,
  type TextRequest,
} from './types';

export const RECOMMENDED_ANTHROPIC_MODEL = 'claude-opus-5-5';

/**
 * Tokens added to every request's max_tokens for the model's thinking, which current models do
 * whether asked or not and which counts against max_tokens. Doubled on the one re-ask after a
 * truncated reply. The largest request is above the SDK's non-streaming limit: read_issues asks
 * 17,680 + 6,000 = 23,680 tokens, and 29,680 on the re-ask, against the SDK's about 21,333 (it
 * refuses a non-streaming call whose max_tokens implies more than ten minutes). That check runs
 * only when no per-request timeout is given, and `options()` always gives one, so these calls are
 * not refused: the safety rests on that timeout. A model whose own cap is lower is held to it.
 */
export const ANTHROPIC_THINKING_HEADROOM = 6_000;

/** One SDK retry on a connection failure or timeout; the SDK default is two. */
export const ANTHROPIC_MAX_RETRIES = 1;

/** How long the one lookup of the chosen model's facts may take before calls go ahead without them. */
export const MODEL_LOOKUP_TIMEOUT_MS = 15_000;

const count = (n: number): string => n.toLocaleString('en-US');
const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Only what the Models API reported: the context window and the output cap. */
function anthropicDetail(m: { max_input_tokens?: number | null; max_tokens?: number | null }): string | undefined {
  const parts: string[] = [];
  if (isCount(m.max_input_tokens)) parts.push(`Context ${count(m.max_input_tokens)} tokens`);
  if (isCount(m.max_tokens)) parts.push(`${parts.length ? 'output' : 'Output'} up to ${count(m.max_tokens)}`);
  return parts.length ? parts.join(', ') : undefined;
}

interface ReplyLike {
  stop_reason: string | null;
  content: { type: string; text?: string }[];
}

interface StreamLike {
  on(event: 'text', listener: (delta: string, snapshot: string) => void): unknown;
  finalMessage(): Promise<ReplyLike>;
}

/** The per-request options this provider passes (names as in the SDK's RequestOptions). */
export interface CallOptions {
  timeout: number;
  signal?: AbortSignal;
}

/** The fields of the SDK's ModelInfo this provider reads. */
export interface ModelObjectLike {
  max_tokens?: number | null;
  capabilities?: { effort?: { supported?: boolean; low?: { supported?: boolean } | null } | null } | null;
}

/** The part of the SDK client this provider uses, so tests can pass a fake. */
export interface AnthropicLike {
  models: {
    list(params?: undefined, options?: CallOptions): AsyncIterable<{
      id: string;
      display_name: string;
      max_input_tokens?: number | null;
      max_tokens?: number | null;
    }>;
    retrieve(modelID: string, params?: undefined, options?: CallOptions): Promise<ModelObjectLike>;
  };
  messages: {
    create(params: Record<string, unknown>, options?: CallOptions): Promise<ReplyLike>;
    stream(params: Record<string, unknown>, options?: CallOptions): StreamLike;
  };
}

/** What the Models API said about the chosen model, as far as this provider uses it. */
interface ModelFacts {
  /** The model reports that it takes `output_config.effort: 'low'`. */
  lowEffort: boolean;
  /** The highest max_tokens the model accepts, when reported. */
  maxTokens: number | null;
}

const NO_FACTS: ModelFacts = { lowEffort: false, maxTokens: null };

// Our own sentences. The SDK's error text can echo request details, so it is never passed on.
const MESSAGES: Record<FailReason, string> = {
  unusable: 'The model replied, but not in a form this app could use.',
  refused: 'The model declined to answer this.',
  auth: 'Anthropic did not accept the API key.',
  rate_limit: 'Anthropic is limiting requests right now. Wait a moment and try again.',
  network: 'Could not reach Anthropic. Check the connection and try again.',
  provider: 'Anthropic returned an error. Try again in a moment.',
  truncated: 'The model ran out of room before it finished answering.',
  timeout: 'The model took too long to answer.',
  cancelled: 'The call was cancelled.',
  // The Mac app's Keychain lines (copy batch 9), the same as the screens show.
  key_missing: KEY_MAC_MISSING,
  key_unreadable: KEY_MAC_READ_FAILED,
};

function fail(reason: FailReason): { ok: false; reason: FailReason; message: string } {
  return { ok: false, reason, message: MESSAGES[reason] };
}

function reasonOf(err: unknown): FailReason {
  if (err instanceof APIUserAbortError) return 'cancelled';
  if (err instanceof APIConnectionTimeoutError) return 'timeout';
  if (err instanceof AuthenticationError || err instanceof PermissionDeniedError) return 'auth';
  if (err instanceof RateLimitError) return 'rate_limit';
  // In the Mac app a Keychain with no key, or one that would not give it, is not a network failure: nothing was sent.
  const keychain = err instanceof KeychainError ? err : err instanceof AnthropicError && err.cause instanceof KeychainError ? err.cause : null;
  if (keychain) return keychain.why === 'missing' ? 'key_missing' : 'key_unreadable';
  if (err instanceof APIConnectionError) return 'network';
  if (err instanceof APIError) return 'provider';
  // The SDK throws a plain AnthropicError when it cannot parse the structured reply.
  if (err instanceof AnthropicError) return 'unusable';
  return 'provider';
}

/**
 * Runs one call under one limit, start to finish: `ms`, which is MODEL_CALL_TIMEOUT_MS unless the
 * request sets its own. The limit covers the model lookup, the request, the SDK's retry and the
 * whole of a streamed reply. The SDK's own timeout stops at the
 * response headers and starts again on a retry, so it cannot be the limit by itself. A call the
 * app aborted is cancelled, and one the clock ended is a timeout, whatever the SDK made of either.
 */
async function limited<T>(
  signal: AbortSignal | undefined,
  run: (deadline: Deadline) => Promise<CallResult<T>>,
  ms: number = MODEL_CALL_TIMEOUT_MS,
): Promise<CallResult<T>> {
  const deadline = callDeadline(signal, ms);
  try {
    const raced = await deadline.race(run(deadline));
    return raced.done ? raced.value : fail(raced.why);
  } catch (err) {
    return fail(reasonOf(err));
  } finally {
    deadline.done();
  }
}

/**
 * Mac only: a Keychain that has no key, or would not give it, ends the call at once. The SDK retries any error its fetch throws as
 * a connection failure, which would ask the Keychain again (a second unlock prompt for one call); an error a middleware throws
 * itself goes to the caller as it is. So a Keychain error is thrown again as a new KeychainError of the middleware's own. Any other
 * failure is passed on untouched and keeps the SDK's one retry.
 */
const keychainNotRetried: Middleware = async (request, next) => {
  try {
    return await next(request);
  } catch (e) {
    if (e instanceof KeychainError) throw new KeychainError(e.why, e.message);
    throw e;
  }
};

/**
 * The real SDK client, built the way this app uses it. In the Mac app the page holds no key and has no network: the client is given
 * a placeholder for `apiKey` (whatever was passed is not used) and `nativeFetch`, so every call is made natively, where the key is
 * added from the Keychain. The provider code above it is the same on both.
 */
export function anthropicClient(apiKey: string, opts: { pendingKey?: boolean } = {}): AnthropicLike {
  // The key is the learner's own, typed into their own browser; that is the case this switch is for. In the Mac app setup's
  // calls (`pendingKey`) carry the key setup holds natively, not the saved one.
  const where = isDesktop()
    ? { apiKey: NATIVE_KEY_PLACEHOLDER, fetch: opts.pendingKey ? setupFetch : nativeFetch, middleware: [keychainNotRetried] }
    : { apiKey };
  return new Anthropic({
    ...where,
    dangerouslyAllowBrowser: true,
    maxRetries: ANTHROPIC_MAX_RETRIES,
  }) as unknown as AnthropicLike;
}

export function createAnthropicProvider(opts: {
  apiKey: string;
  model: string;
  client?: AnthropicLike;
}): Provider {
  const client: AnthropicLike = opts.client ?? anthropicClient(opts.apiKey);
  const { model } = opts;

  // Fetched once, on the first call, and kept. A fetch that fails, or is still out after
  // MODEL_LOOKUP_TIMEOUT_MS, means no effort setting and no cap from the model; the headroom
  // alone then has to do. It has its own short limit because every call shares its answer.
  let facts: Promise<ModelFacts> | null = null;
  const lookUp = async (): Promise<ModelFacts> => {
    const deadline = callDeadline(undefined, MODEL_LOOKUP_TIMEOUT_MS);
    try {
      const raced = await deadline.race(
        client.models.retrieve(model, undefined, { timeout: MODEL_LOOKUP_TIMEOUT_MS, signal: deadline.signal }),
      );
      if (!raced.done) return NO_FACTS;
      const effort = raced.value.capabilities?.effort;
      return {
        lowEffort: effort?.supported === true && effort.low?.supported === true,
        maxTokens: isCount(raced.value.max_tokens) ? raced.value.max_tokens : null,
      };
    } catch {
      return NO_FACTS;
    } finally {
      deadline.done();
    }
  };
  const modelFacts = (): Promise<ModelFacts> => (facts ??= lookUp());

  /** max_tokens and output_config for one call: the engine's reply size plus room for thinking. */
  const sizing = async (maxTokens: number, wider: boolean) => {
    const f = await modelFacts();
    const wanted = maxTokens + ANTHROPIC_THINKING_HEADROOM * (wider ? 2 : 1);
    return {
      max_tokens: f.maxTokens === null ? wanted : Math.min(wanted, f.maxTokens),
      effort: f.lowEffort ? ({ effort: 'low' } as const) : {},
    };
  };
  const options = (deadline: Deadline, ms: number = MODEL_CALL_TIMEOUT_MS): CallOptions => ({ timeout: ms, signal: deadline.signal });

  return {
    id: 'anthropic',
    model,

    listModels(): Promise<CallResult<ModelInfo[]>> {
      return limited(undefined, async (deadline) => {
        const out: ModelInfo[] = [];
        for await (const m of client.models.list(undefined, options(deadline))) {
          const info: ModelInfo = { id: m.id, name: m.display_name };
          const detail = anthropicDetail(m);
          if (detail) info.detail = detail;
          out.push(info);
        }
        return { ok: true, value: out };
      });
    },

    structured<T>(req: StructuredRequest<T>): Promise<CallResult<T>> {
      const ms = req.timeoutMs ?? MODEL_CALL_TIMEOUT_MS;
      return limited(req.signal, async (deadline) => {
        const size = await sizing(req.maxTokens, req.afterTruncation === true);
        // The lookup can outlast a call that was left or timed out; nothing is sent after that.
        const early = deadline.ended();
        if (early) return fail(early);
        const reply = await client.messages.create(
          {
            model,
            max_tokens: size.max_tokens,
            system: req.system,
            messages: [{ role: 'user', content: req.user }],
            output_config: { format: zodOutputFormat(req.schema as unknown as z.ZodType), ...size.effort },
          },
          options(deadline, ms),
        );
        // A refusal is decided first, and nothing else on the reply is read.
        if (reply.stop_reason === 'refusal') return fail('refused');
        // A reply cut off, by its token limit or by the model's context window, is truncated before any reading.
        if (reply.stop_reason === 'max_tokens' || reply.stop_reason === 'model_context_window_exceeded') return fail('truncated');
        const block = reply.content.find((b) => b.type === 'text');
        if (!block || typeof block.text !== 'string') return fail('unusable');
        // Read from among words only where the API says the turn ended normally; any other stop reason (missing, null, "pause_turn", a new one) is the strict reading.
        const read = readReply(block.text, req.schema, { cut: reply.stop_reason === 'end_turn' || reply.stop_reason === 'stop_sequence' ? false : undefined });
        if (read.ok) return read;
        return read.parsed ? { ...fail('unusable'), ...refusalOf(read) } : fail('unusable');
      }, ms);
    },

    text(req: TextRequest): Promise<CallResult<string>> {
      return limited(req.signal, async (deadline) => {
        const size = await sizing(req.maxTokens, false);
        const early = deadline.ended();
        if (early) return fail(early);
        const stream = client.messages.stream(
          {
            model,
            max_tokens: size.max_tokens,
            system: req.system,
            messages: [{ role: 'user', content: req.user }],
            ...('effort' in size.effort ? { output_config: size.effort } : {}),
          },
          options(deadline),
        );
        if (req.onText) {
          const onText = req.onText;
          // A call that was left or timed out has already answered; its late text goes nowhere.
          stream.on('text', (delta) => {
            if (!deadline.signal.aborted) onText(delta);
          });
        }
        const reply = await stream.finalMessage();
        if (reply.stop_reason === 'refusal') return fail('refused');
        if (reply.stop_reason === 'max_tokens' || reply.stop_reason === 'model_context_window_exceeded') return fail('truncated');
        const text = reply.content
          .filter((b) => b.type === 'text')
          .map((b) => b.text ?? '')
          .join('');
        return text.trim() === '' ? fail('unusable') : { ok: true, value: text };
      });
    },
  };
}

/** One small structured call: does this key and model answer in the shape the app needs? */
export function modelCheck(p: Provider): Promise<CallResult<{ ready: true }>> {
  return p.structured({
    purpose: 'model_check',
    system: 'You are checking that a connection works. Reply with the JSON object {"ready": true} and nothing else.',
    user: 'Are you ready?',
    schema: z.object({ ready: z.literal(true) }),
    maxTokens: 64,
  });
}
