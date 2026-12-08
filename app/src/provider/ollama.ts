import { z } from 'zod';
import { isDesktop, nativeFetch } from '@/platform/desktop';
import { callDeadline } from './deadline';
import { readReply, refusalOf } from './reply-text';
import { replyTokens, type CallResult, type FailReason, type ModelInfo, type Provider, type StructuredRequest, type TextRequest } from './types';

/** Ollama runs on this computer. There is no other host in this build. */
export const OLLAMA_URL = 'http://localhost:11434';

const LIST_TIMEOUT_MS = 2500;

/**
 * Tokens added to every request's num_predict, for models that think even with `think: false`;
 * their thinking counts against num_predict.
 */
export const OLLAMA_HEADROOM = 1_024;

interface TagModel {
  name: string;
  remote_host?: string;
  /** Bytes on disk. A cloud entry holds only a stub, not a model. */
  size?: number;
  details?: { family?: string; parameter_size?: string; quantization_level?: string };
}

/** A cloud model: Ollama marks it with remote_host, or its name ends "-cloud" or ":cloud". */
export function isRemoteModel(m: { name: string; remote_host?: string }): boolean {
  return Boolean(m.remote_host) || /[-:]cloud$/.test(m.name);
}

/** Only what /api/tags reported. A cloud model is not on this disk, so its size is left out. */
function tagDetail(m: TagModel): string | undefined {
  const parts: string[] = [];
  const ps = m.details?.parameter_size;
  if (typeof ps === 'string' && ps.trim() !== '') parts.push(`${ps.trim()} parameters`);
  const q = m.details?.quantization_level;
  if (typeof q === 'string' && q.trim() !== '') parts.push(q.trim());
  if (!isRemoteModel(m) && typeof m.size === 'number' && Number.isFinite(m.size) && m.size > 0) {
    // A size that rounds to 0.0 would print a figure that means nothing, so it is left out.
    const rounded = (m.size / 1_000_000_000).toFixed(1);
    if (rounded !== '0.0') parts.push(`${rounded} GB`);
  }
  return parts.length ? parts.join(', ') : undefined;
}

function isEmbeddingOnly(m: TagModel): boolean {
  return /embed|minilm|bge-/i.test(m.name) || /bert/i.test(m.details?.family ?? '');
}

type Fail = { ok: false; reason: FailReason; message: string };

function fail(reason: FailReason, message: string): Fail {
  return { ok: false, reason, message };
}

const NETWORK = fail(
  'network',
  'Could not reach Ollama on this computer. Check that Ollama is running and try again.',
);
const UNUSABLE = fail('unusable', 'The model replied, but not in a form this app could use.');
const TRUNCATED = fail('truncated', 'The model ran out of room before it finished answering.');
const TIMEOUT = fail('timeout', 'The model took too long to answer.');
const CANCELLED = fail('cancelled', 'The call was cancelled.');

/**
 * One call's abort control: the caller's signal, and a clock that gives up after
 * the model call limit. `early()` says why the call ended early, if it did.
 */
function callControl(outer?: AbortSignal, ms?: number) {
  const deadline = callDeadline(outer, ms);
  return {
    signal: deadline.signal,
    early: (): Fail | null => {
      const why = deadline.ended();
      return why === 'cancelled' ? CANCELLED : why === 'timeout' ? TIMEOUT : null;
    },
    done: deadline.done,
  };
}

// Our own sentences. The server's error text is only read, never passed on.
function statusFailure(status: number, model: string): Fail {
  if (status === 401 || status === 403) {
    return fail('auth', 'Ollama did not allow this. Cloud models need Ollama to be signed in on this computer.');
  }
  if (status === 404) {
    return fail('provider', `Ollama does not have a model named ${model}. Check the name or pull it first.`);
  }
  return fail('provider', 'Ollama returned an error. Try again in a moment.');
}

async function errorText(res: Response): Promise<string> {
  try {
    const raw = await res.text();
    try {
      const j = JSON.parse(raw) as { error?: unknown };
      return typeof j.error === 'string' ? j.error : raw;
    } catch {
      return raw;
    }
  } catch {
    return '';
  }
}

/**
 * The fetch Ollama's calls use when none is given: the page's own on the web, and `nativeFetch` in the Mac app, where the page has
 * no network and the call is made natively.
 */
function defaultFetch(): typeof fetch {
  return isDesktop() ? nativeFetch : (...a: Parameters<typeof fetch>) => fetch(...a);
}

export async function listOllamaModels(fetchImpl: typeof fetch = defaultFetch()): Promise<CallResult<ModelInfo[]>> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), LIST_TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${OLLAMA_URL}/api/tags`, { signal: ctrl.signal });
    if (!res.ok) return statusFailure(res.status, '');
    const data = (await res.json()) as { models?: TagModel[] };
    const value = (data.models ?? [])
      .filter((m) => !isEmbeddingOnly(m))
      .map((m): ModelInfo => {
        const info: ModelInfo = { id: m.name, name: m.name, remote: isRemoteModel(m) };
        const detail = tagDetail(m);
        if (detail) info.detail = detail;
        return info;
      });
    return { ok: true, value };
  } catch {
    return NETWORK;
  } finally {
    clearTimeout(timer);
  }
}

function stripThink(s: string): string {
  return s.replace(/^\s*<think>[\s\S]*?<\/think>\s*/, '');
}

export function createOllamaProvider(opts: { model: string; fetchImpl?: typeof fetch }): Provider {
  const { model } = opts;
  const fetchImpl = opts.fetchImpl ?? defaultFetch();

  function post(payload: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
    return fetchImpl(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, ...payload }),
      signal,
    });
  }

  /**
   * Ask with think off. If the server rejects `think`, ask again once without it; whatever comes
   * back then is final. Returns the response, or the failure to hand to the caller.
   */
  async function postThinkOff(base: Record<string, unknown>, signal: AbortSignal): Promise<Response | Fail> {
    if (signal.aborted) return CANCELLED;
    let res = await post({ ...base, think: false }, signal);
    if (!res.ok) {
      const status = res.status;
      const text = await errorText(res);
      if (!/think/i.test(text)) return statusFailure(status, model);
      res = await post(base, signal);
      if (!res.ok) return statusFailure(res.status, model);
    }
    return res;
  }

  return {
    id: 'ollama',
    model,

    listModels: () => listOllamaModels(fetchImpl),

    async structured<T>(req: StructuredRequest<T>): Promise<CallResult<T>> {
      const base = {
        stream: false,
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.user },
        ],
        format: z.toJSONSchema(req.schema),
        // The reply a prompt-keeping reply needs (`expectedTokens`, when the engine gives one), not the parse ceiling: a runaway reply is
        // then cut off early, and re-asked, rather than run to the call's timeout.
        options: { num_predict: replyTokens(req) + OLLAMA_HEADROOM },
      };
      const ctl = callControl(req.signal, req.timeoutMs);
      try {
        const res = await postThinkOff(base, ctl.signal);
        if (!(res instanceof Response)) return ctl.early() ?? res;
        const data = (await res.json()) as { message?: { content?: unknown }; done_reason?: unknown };
        // Cut off by num_predict: an empty or unparseable reply is truncated, not unusable.
        const cut = data.done_reason === 'length' ? TRUNCATED : UNUSABLE;
        const content = typeof data.message?.content === 'string' ? stripThink(data.message.content).trim() : '';
        if (content === '') return cut;
        // Read from among words only where the daemon positively says the reply ended normally (`done_reason` "stop": `cut: false`). A
        // reply cut off by the limit ("length": `cut: true`), and one whose end is not named (missing, null, anything else: `cut` unset),
        // are read as they always were, and are never read from among words.
        const read = readReply(content, req.schema, { cut: data.done_reason === 'length' ? true : data.done_reason === 'stop' ? false : undefined });
        if (read.ok) return read;
        return read.parsed ? { ...UNUSABLE, ...refusalOf(read) } : cut;
      } catch {
        return ctl.early() ?? NETWORK;
      } finally {
        ctl.done();
      }
    },

    async text(req: TextRequest): Promise<CallResult<string>> {
      const ctl = callControl(req.signal);
      try {
        const res = await postThinkOff(
          {
            stream: true,
            messages: [
              { role: 'system', content: req.system },
              { role: 'user', content: req.user },
            ],
            options: { num_predict: req.maxTokens + OLLAMA_HEADROOM },
          },
          ctl.signal,
        );
        if (!(res instanceof Response)) return ctl.early() ?? res;
        if (!res.body) return UNUSABLE;

        const reader = res.body.getReader();
        // An abort ends the read loop even where the body does not watch the signal itself.
        ctl.signal.addEventListener('abort', () => void reader.cancel().catch(() => {}), { once: true });
        let cutOff = false;
        const decoder = new TextDecoder();
        let pending = '';
        let whole = '';
        let streamError = false;

        const emit = (t: string): void => {
          if (t === '') return;
          whole += t;
          req.onText?.(t);
        };
        // Older models open their content with a <think>…</think> block. Hold the start of the
        // reply until it is clear whether it is one, so none of it is shown.
        let lead = '';
        let decided = false;
        const content = (piece: string): void => {
          if (decided) return emit(piece);
          lead += piece;
          const t = lead.trimStart();
          const close = t.startsWith('<think>') ? t.indexOf('</think>') : -1;
          if (close >= 0) {
            decided = true;
            emit(t.slice(close + '</think>'.length).trimStart());
          } else if (!t.startsWith('<think>') && !('<think>'.startsWith(t) && t.length < '<think>'.length)) {
            decided = true;
            emit(lead);
          }
        };

        const handle = (line: string): void => {
          if (line.trim() === '') return;
          let j: { message?: { content?: unknown }; error?: unknown; done_reason?: unknown };
          try {
            j = JSON.parse(line);
          } catch {
            streamError = true;
            return;
          }
          if (j.error !== undefined) {
            streamError = true;
            return;
          }
          if (j.done_reason === 'length') cutOff = true;
          // Only `message.content` is the reply; `message.thinking` is never read.
          const piece = j.message?.content;
          if (typeof piece === 'string' && piece !== '') content(piece);
        };

        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          pending += decoder.decode(value, { stream: true });
          // A JSON line may be cut between reads: only complete lines are handled, the rest waits.
          const lines = pending.split('\n');
          pending = lines.pop() ?? '';
          for (const l of lines) handle(l);
        }
        pending += decoder.decode();
        handle(pending);
        // A reply that ended while still short of "<think>" was ordinary text; one that ended
        // inside an unclosed think block has no reply in it.
        if (!decided && '<think>'.startsWith(lead.trimStart())) emit(lead);

        const early = ctl.early();
        if (early) return early;
        if (streamError) return fail('provider', 'Ollama returned an error. Try again in a moment.');
        if (whole.trim() === '') return cutOff ? TRUNCATED : UNUSABLE;
        return { ok: true, value: whole };
      } catch {
        return ctl.early() ?? NETWORK;
      } finally {
        ctl.done();
      }
    },
  };
}
