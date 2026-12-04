import { MODEL_CALL_TIMEOUT_MS } from './types';

/** Why a call ended before it answered: the caller left, or the clock ran out. */
export type EndedEarly = 'cancelled' | 'timeout';

/** What `Deadline.race` settles with: the work's own result, or the reason it was cut short. */
export type Raced<T> = { done: true; value: T } | { done: false; why: EndedEarly };

export interface Deadline {
  /** Aborts when the caller's signal does, and when the time is up. Hand it to the request. */
  signal: AbortSignal;
  /** Why the call ended early, or null if it has not. The caller leaving wins over the clock. */
  ended(): EndedEarly | null;
  /**
   * The work's result, or the reason the deadline ended first. It settles at the deadline even if
   * the work never does, and it does not reject for a reason the deadline already explains.
   */
  race<T>(work: Promise<T>): Promise<Raced<T>>;
  /** Stops the clock and lets go of the caller's signal. Call it once the call is over. */
  done(): void;
}

/**
 * One call's limit: the caller's signal, and a clock that gives up after `ms`. A provider makes
 * one per call, so every step of that call shares the one limit.
 */
export function callDeadline(outer?: AbortSignal, ms: number = MODEL_CALL_TIMEOUT_MS): Deadline {
  const ctrl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, ms);
  const onAbort = () => ctrl.abort();
  if (outer?.aborted) ctrl.abort();
  else outer?.addEventListener('abort', onAbort, { once: true });

  const ended = (): EndedEarly | null => (outer?.aborted ? 'cancelled' : timedOut ? 'timeout' : null);
  const cut = new Promise<void>((resolve) => {
    if (ctrl.signal.aborted) resolve();
    else ctrl.signal.addEventListener('abort', () => resolve(), { once: true });
  });

  return {
    signal: ctrl.signal,
    ended,
    async race<T>(work: Promise<T>): Promise<Raced<T>> {
      try {
        const first = await Promise.race([work.then((value) => ({ value })), cut.then(() => null)]);
        const why = ended();
        if (first === null || why) return { done: false, why: why ?? 'cancelled' };
        return { done: true, value: first.value };
      } catch (err) {
        const why = ended();
        if (why) return { done: false, why };
        throw err;
      }
    },
    done() {
      clearTimeout(timer);
      outer?.removeEventListener('abort', onAbort);
    },
  };
}
