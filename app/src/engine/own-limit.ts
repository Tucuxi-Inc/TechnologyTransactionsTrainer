// A provider whose every structured call is held to its own limit, on its own clock, and counted: the review pass's calls (Task 68) and the
// clash check's call (Task 69). The writing's signal still cancels a call; the provider is told the limit too, and where it does not keep it
// the call's own signal is aborted at the limit and the call comes back as timed out (a timeout is never asked again: `structuredWithRetry`).
import type { CallResult, Provider, ReAskReason, StructuredRequest } from '@/provider/types';

/**
 * `p` with each structured call held to `ms` (its own clock) and counted (`count`, before the call is made). `says`: the message of a call
 * that ran out. The dev build's recorder is still told why a call is asked again (`onReask`).
 */
export function ownLimit(p: Provider, outer: AbortSignal | undefined, ms: number, says: string, count: () => void): Provider {
  return {
    id: p.id,
    model: p.model,
    ...(p.onReask ? { onReask: (why: ReAskReason) => p.onReask?.(why) } : {}),
    listModels: () => p.listModels(),
    text: (r) => p.text(r),
    structured: async <U,>(r: StructuredRequest<U>): Promise<CallResult<U>> => {
      count();
      const own = new AbortController();
      const leave = () => own.abort();
      if (outer?.aborted) own.abort();
      else outer?.addEventListener('abort', leave, { once: true });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const ranOut = new Promise<CallResult<U>>((resolve) => {
        timer = setTimeout(() => {
          // Settled before the call's signal is aborted, so the race takes "timeout", not what the provider makes of the abort.
          resolve({ ok: false, reason: 'timeout', message: says });
          own.abort();
        }, ms);
      });
      try {
        return await Promise.race([p.structured({ ...r, signal: own.signal, timeoutMs: ms }), ranOut]);
      } finally {
        clearTimeout(timer);
        outer?.removeEventListener('abort', leave);
      }
    },
  };
}
