import { readReply, refusalOf } from './reply-text';
import type {
  CallResult,
  FailReason,
  ModelInfo,
  Provider,
  Purpose,
  StructuredRequest,
  TextRequest,
} from './types';

/**
 * One scripted reply. `{ fail: reason }` fails with that reason; `{ hang: true }` never answers
 * until the request's signal is aborted, and then fails as `cancelled`. With `gate`, the reply is
 * held until that gate is opened (`ScriptGates.open`), or the request's signal aborts (then `cancelled`).
 */
export type ScriptEntry = { purpose: Purpose; reply: unknown | { fail: FailReason } | { hang: true }; gate?: string };

/** One call as the scripted provider received it. */
export type ScriptedCall = { purpose: Purpose; system: string; user: string; afterTruncation?: boolean };

/** Named gates a script's entries can wait on. Opening a gate releases every reply held on it, now and later. */
export class ScriptGates {
  private opened = new Set<string>();
  private waiting = new Map<string, (() => void)[]>();

  open(name: string): void {
    this.opened.add(name);
    for (const go of this.waiting.get(name) ?? []) go();
    this.waiting.delete(name);
  }

  isOpen(name: string): boolean {
    return this.opened.has(name);
  }

  /** Resolves true once the gate is open, false if the signal aborts first. */
  wait(name: string, signal?: AbortSignal): Promise<boolean> {
    if (this.opened.has(name)) return Promise.resolve(true);
    if (signal?.aborted) return Promise.resolve(false);
    return new Promise((resolve) => {
      const list = this.waiting.get(name) ?? [];
      list.push(() => resolve(true));
      this.waiting.set(name, list);
      signal?.addEventListener('abort', () => resolve(false), { once: true });
    });
  }
}

export interface ScriptedOptions {
  /** Where gated entries wait; without it, a gated entry is held until its request aborts. */
  gates?: ScriptGates;
  /** Told of every call as it arrives, before its reply. */
  onCall?: (call: ScriptedCall) => void;
  /** The model it names: the end-to-end build's, as Settings saved it (e2e-harness.ts). "scripted" when none is given. */
  model?: string;
}

const isHang = (reply: unknown): boolean =>
  typeof reply === 'object' && reply !== null && 'hang' in reply && (reply as { hang: unknown }).hang === true;

const CANCELLED = { ok: false, reason: 'cancelled', message: 'the call was cancelled' } as const;

/** Resolves as cancelled once the signal aborts; never otherwise. */
function hang(signal: AbortSignal | undefined): Promise<CallResult<never>> {
  return new Promise((resolve) => {
    if (!signal) return;
    if (signal.aborted) return resolve(CANCELLED);
    signal.addEventListener('abort', () => resolve(CANCELLED), { once: true });
  });
}

function failOf(reply: unknown): FailReason | undefined {
  if (typeof reply === 'object' && reply !== null && 'fail' in reply) {
    const f = (reply as { fail: unknown }).fail;
    if (typeof f === 'string') return f as FailReason;
  }
  return undefined;
}

/** A provider that replays a fixed script. Used by every test; never touches a network. */
export class ScriptedProvider implements Provider {
  readonly id = 'scripted' as const;
  readonly model: string;
  calls: ScriptedCall[] = [];
  private script: ScriptEntry[];
  private options: ScriptedOptions;

  constructor(script: ScriptEntry[], options: ScriptedOptions = {}) {
    this.model = options.model ?? 'scripted';
    this.script = [...script];
    this.options = options;
  }

  async listModels(): Promise<CallResult<ModelInfo[]>> {
    return { ok: true, value: [{ id: 'scripted', name: 'Scripted' }] };
  }

  private async next(req: {
    purpose: Purpose;
    system: string;
    user: string;
    signal?: AbortSignal;
    afterTruncation?: boolean;
  }): Promise<CallResult<unknown>> {
    const call: ScriptedCall = { purpose: req.purpose, system: req.system, user: req.user };
    if (req.afterTruncation) call.afterTruncation = true;
    this.calls.push(call);
    this.options.onCall?.({ ...call });
    if (req.signal?.aborted) return CANCELLED;
    const i = this.script.findIndex((e) => e.purpose === req.purpose);
    if (i < 0) {
      return { ok: false, reason: 'provider', message: `script exhausted for ${req.purpose}` };
    }
    const [entry] = this.script.splice(i, 1);
    if (entry.gate !== undefined) {
      const released = this.options.gates ? await this.options.gates.wait(entry.gate, req.signal) : await hang(req.signal).then(() => false);
      if (!released || req.signal?.aborted) return CANCELLED;
    }
    if (isHang(entry.reply)) return hang(req.signal);
    const reason = failOf(entry.reply);
    if (reason) return { ok: false, reason, message: `scripted failure: ${reason}` };
    return { ok: true, value: entry.reply };
  }

  async structured<T>(req: StructuredRequest<T>): Promise<CallResult<T>> {
    const r = await this.next(req);
    if (!r.ok) return r;
    const parsed = req.schema.safeParse(r.value);
    if (!parsed.success) {
      // The schema's issues ride on the result as a real provider's do: read from the reply as text, by the one reading.
      const read = readReply(JSON.stringify(r.value) ?? '', req.schema);
      const refusal = !read.ok && read.parsed ? refusalOf(read) : undefined;
      return { ok: false, reason: 'unusable', message: 'reply did not match the expected shape', ...(refusal ?? {}) };
    }
    return { ok: true, value: parsed.data };
  }

  async text(req: TextRequest): Promise<CallResult<string>> {
    const r = await this.next(req);
    if (!r.ok) return r;
    if (typeof r.value !== 'string') {
      return { ok: false, reason: 'unusable', message: 'scripted text reply was not a string' };
    }
    req.onText?.(r.value);
    return { ok: true, value: r.value };
  }
}
