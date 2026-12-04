import type { CallResult, Provider, ReAskReason, StructuredRequest } from './types';

/**
 * Says to the provider's optional `onReask` why the device is about to ask again, if it has one. A callback that throws changes
 * nothing: the ask is made as it would have been.
 */
export function reportReask(p: Pick<Provider, 'onReask'>, reason: ReAskReason): void {
  try {
    p.onReask?.(reason);
  } catch {
    // A recorder's fault never touches a call.
  }
}

/** A failed call, as an unusable reply is handed to `reviseUnusable`. */
type UnusableResult = Extract<CallResult<unknown>, { ok: false }>;

/** Extra asks after the first, when the reply was unusable or the caller asked for one again. */
export const MAX_REASKS = 2;
/** Extra asks after a reply that ran out of room: one, with `afterTruncation` set. */
export const MAX_TRUNCATION_REASKS = 1;

/**
 * Ask for a structured reply. An unusable reply is asked for again (at most MAX_REASKS times); a
 * truncated one is asked for again once, marked `afterTruncation` so the provider can give it more
 * room. A parsed value for which `reask` returns true is asked for again too, drawing on the same
 * MAX_REASKS; when none are left it is returned as it is (ok: true) for the caller to judge. With
 * `revise`, such a value is asked for again with `revise(req, value)` (the caller can say what was
 * wrong with it), still marked `afterTruncation` if the ask it replaces was; without it, with the
 * same request.
 * An unusable reply is asked for again with the same ask unless `reviseUnusable` is given: it is handed the ask just made and the
 * unusable result (which carries the schema's issues where the reply parsed and the schema refused it), and returns the ask to
 * send, which may be the same one.
 * Nothing else is retried, and nothing loops. Never substitutes a default value: after the last
 * failed reply the failure is returned as it is.
 */
export async function structuredWithRetry<T>(
  p: Provider,
  req: StructuredRequest<T>,
  reask?: (value: T) => boolean,
  revise?: (req: StructuredRequest<T>, value: T) => StructuredRequest<T>,
  reviseUnusable?: (ask: StructuredRequest<T>, failure: UnusableResult) => StructuredRequest<T>,
  /** Why `reask` refused a value, as one word of the closed list; absent: `refused reply`. Told to the provider's `onReask`, nothing else. */
  whyRefused?: (value: T) => ReAskReason,
): Promise<CallResult<T>> {
  let ask = req;
  let reasks = 0;
  let truncated = 0;
  let result = await p.structured(ask);
  while (!req.signal?.aborted) {
    if (result.ok) {
      if (reask && reasks < MAX_REASKS && reask(result.value)) {
        reasks++;
        reportReask(p, whyRefused ? whyRefused(result.value) : 'refused reply');
        if (revise) {
          // A revised ask after a truncated one still needs the room the truncation asked for.
          const next = revise(req, result.value);
          ask = ask.afterTruncation ? { ...next, afterTruncation: true } : next;
        }
      } else break;
    } else if (result.reason === 'unusable' && reasks < MAX_REASKS) {
      reasks++;
      reportReask(p, 'unusable reply');
      // Only a caller that gives a way to say what was wrong revises the ask; any other sends it again unchanged.
      if (reviseUnusable) {
        const next = reviseUnusable(ask, result);
        ask = ask.afterTruncation ? { ...next, afterTruncation: true } : next;
      }
    } else if (result.reason === 'truncated' && truncated < MAX_TRUNCATION_REASKS) {
      truncated++;
      reportReask(p, 'cut off');
      ask ={ ...ask, afterTruncation: true };
    } else break;
    result = await p.structured(ask);
  }
  // The parsed reply a refusal for length alone carries is for a caller that can ask again with it (`reviseUnusable`); a call that
  // gives no such way (every session call) hands up its failure without it, so engine and screen code never hold the reply.
  if (!result.ok && !reviseUnusable && 'refusedForLength' in result) {
    const { refusedForLength: _reply, ...rest } = result;
    return rest;
  }
  return result;
}
