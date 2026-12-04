/**
 * DEVELOPMENT ONLY. A record of each model call of a played session, so that a session played by hand in the browser can be
 * read afterward: for each call, its purpose, the time it took, whether it succeeded, the provider's reason when it failed, the
 * schema's issues where the provider gives them, and, for a call made AGAIN, that it was a re-ask and the device's own reason for
 * asking again (one word of the closed list `REASK_REASONS`). It never holds a prompt, a reply, a failure's message or any word
 * of the learner's: each entry is built field by field from a short list, so nothing else can come through.
 *
 * Reached only through a dynamic `import()` behind `import.meta.env.DEV` (ui/session/SessionView.tsx), so a production bundle
 * holds none of this code: `scripts/check-bundle.mjs` looks for CALL_RECORD_MARKER and for the key prefix in every built file
 * and fails the build that holds either.
 *
 * How it works: `watchProvider` wraps the session's provider in an object with the same id and model. Each `structured` and `text`
 * call is timed and its result read; the wrapper's `onReask` (which the engine's call sites call, with a fixed word, when they
 * decide to ask again) marks the next call as a re-ask. The call, its result and what it returns are the provider's own: the
 * wrapper changes nothing a caller sees. A record that cannot be written never touches the session.
 *
 * Where it is kept: the `settings` store, beside the writing's record (store/attempt-record.ts), under
 * `dev:calls:<session id>:<start time in ms>`: one record per sitting (a reload starts a new one). It is not in `exportAll`, and
 * Erase everything and Importing a file, which replace the whole settings store, remove it with the attempt records.
 * To read it, in the browser's console: `indexedDB.open('ttt').onsuccess = (e) => e.target.result.transaction('settings').objectStore('settings').getAll(IDBKeyRange.bound('dev:calls:', 'dev:calls:￿')).onsuccess = (r) => console.log(r.target.result)`.
 */
import type { CallResult, FailReason, Provider, Purpose, ReAskReason, ReplyIssue } from '@/provider/types';
import { REASK_REASONS } from '@/provider/types';
import type { RecordSink } from '@/store/attempt-record';

/** A string of this module alone, which the bundle check looks for. */
export const CALL_RECORD_MARKER = 'ttt-call-record-dev-4d27';
/** The key of every record starts with this; the rest is `<session id>:<start time in ms>`. */
export const DEV_CALLS_PREFIX = 'dev:calls:';

export interface CallEntry {
  purpose: Purpose;
  /** Milliseconds the call took. */
  ms: number;
  ok: boolean;
  /** The provider's reason, when the call failed. */
  reason?: FailReason;
  /** Where the schema refused a reply that parsed: path, kind, and for a text over its limit the limit and the length. No text. */
  issues?: ReplyIssue[];
  /** The call was made again, and the device's reason for asking again. */
  reAsk?: ReAskReason;
}

export interface CallRecord {
  sessionId: string;
  /** Milliseconds since the epoch. */
  startedAt: number;
  provider: string;
  model: string;
  calls: CallEntry[];
}

const FAIL_REASONS: readonly FailReason[] = ['unusable', 'truncated', 'refused', 'auth', 'rate_limit', 'network', 'provider', 'timeout', 'cancelled', 'key_missing', 'key_unreadable'];
const isReAsk = (r: unknown): r is ReAskReason => (REASK_REASONS as readonly unknown[]).includes(r);
const isFail = (r: unknown): r is FailReason => (FAIL_REASONS as readonly unknown[]).includes(r);

/** An issue as the record keeps it: its four fields and nothing else. */
const issueOf = (i: ReplyIssue): ReplyIssue => ({
  path: String(i.path),
  code: String(i.code),
  ...(typeof i.maximum === 'number' ? { maximum: i.maximum } : {}),
  ...(typeof i.length === 'number' ? { length: i.length } : {}),
});

/** What the record keeps of a result: whether it was a success, the provider's reason and the issues. Never a value or a message. */
const outcomeOf = (r: CallResult<unknown>): Pick<CallEntry, 'ok' | 'reason' | 'issues'> =>
  r.ok
    ? { ok: true }
    : { ok: false, reason: isFail(r.reason) ? r.reason : 'provider', ...(r.issues && r.issues.length > 0 ? { issues: r.issues.map(issueOf) } : {}) };

/**
 * Wraps `provider` in one that records its calls under this session. `done` settles when every write so far has been made.
 * Said once in the console, under the marker, so that a bundler cannot keep this module's code without the marker.
 */
export function watchProvider(args: { store: RecordSink; provider: Provider; sessionId: string; now?: () => number }): { provider: Provider; done: () => Promise<void> } {
  const { store, provider, sessionId } = args;
  const now = args.now ?? Date.now;
  const record: CallRecord = { sessionId, startedAt: now(), provider: provider.id, model: provider.model, calls: [] };
  const key = `${DEV_CALLS_PREFIX}${sessionId}:${record.startedAt}`;
  console.info(`${CALL_RECORD_MARKER} the calls of this session are recorded in the settings store under ${key}`);

  let writes: Promise<void> = Promise.resolve();
  const write = () => {
    const snapshot = structuredClone(record);
    writes = writes.then(() => store.putDevRecord(key, snapshot)).catch(() => {
      // A record that cannot be written never touches the session.
    });
  };

  let pending: ReAskReason | undefined;
  const observe = async <R>(purpose: Purpose, call: () => Promise<CallResult<R>>): Promise<CallResult<R>> => {
    // The re-ask word belongs to the one call made next.
    const reAsk = pending;
    pending = undefined;
    const t0 = now();
    let result: CallResult<R>;
    try {
      result = await call();
    } catch (e) {
      record.calls.push({ purpose, ms: now() - t0, ok: false, reason: 'provider', ...(reAsk ? { reAsk } : {}) });
      write();
      throw e;
    }
    record.calls.push({ purpose, ms: now() - t0, ...outcomeOf(result), ...(reAsk ? { reAsk } : {}) });
    write();
    return result;
  };

  const wrapped: Provider = {
    id: provider.id,
    model: provider.model,
    onReask: (reason) => {
      pending = isReAsk(reason) ? reason : 'refused reply';
    },
    listModels: () => provider.listModels(),
    structured: (req) => observe(req.purpose, () => provider.structured(req)),
    text: (req) => observe(req.purpose, () => provider.text(req)),
  };
  return { provider: wrapped, done: () => writes };
}
