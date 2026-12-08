// What the triage calls share in checking a reply (draft triage, Task 6): a finding in the generator's shape, and the re-ask loop the
// own-scenario reading uses (engine/own/read.ts `readOwn`): ask again while the device finds a problem, telling the model what it was,
// and refuse a reply still found wanting after the last ask. Engine code: it imports no UI.
import { assemble } from '@/engine/budget';
import type { Finding } from '@/engine/generate-checks';
import { readFeedback } from '@/engine/own/read';
import { structuredWithRetry } from '@/provider/retry';
import type { CallResult, Provider, ReAskReason, StructuredRequest } from '@/provider/types';

/** A finding on a field of a triage call's reply: `problem` for the record, `says` what the model is told (null: nothing it can act on). */
export const triageFinding = (path: string, problem: string, says: string | null): Finding => ({ path, problem: `${path}: ${problem}`, says });

/** The parts a triage prompt is assembled from; a re-ask adds the feedback in the conversation slot. */
export type TriageParts = Parameters<typeof assemble>[0];

/**
 * One structured call, asked again (MAX_REASKS at most, provider/retry.ts) while `findings` finds a problem in the reply, each time
 * with the prompt's parts and the findings the model can act on in the conversation slot. `word` gives the closed-list reason for the
 * re-ask. A reply still found wanting after the last ask is `unusable`; a failed call is returned as it failed. `assembleOpts`, when the
 * first ask was assembled with a loan of room, is passed to every re-ask's assembly too, so a re-ask has the same room.
 */
export async function retryWithFindings<T>(
  p: Provider,
  req: StructuredRequest<T>,
  parts: TriageParts,
  findings: (v: T) => Finding[],
  word: (f: Finding[]) => ReAskReason,
  assembleOpts?: Parameters<typeof assemble>[1],
): Promise<CallResult<T>> {
  const memo = new WeakMap<object, Finding[]>();
  const check = (v: T): Finding[] => {
    if (typeof v !== 'object' || v === null) return findings(v);
    if (!memo.has(v)) memo.set(v, findings(v));
    return memo.get(v)!;
  };
  const r = await structuredWithRetry(
    p,
    req,
    (v) => check(v).length > 0,
    (ask, v) => ({ ...ask, ...assemble({ ...parts, conversation: readFeedback(check(v).filter((f) => f.says !== null)) }, assembleOpts) }),
    undefined,
    (v) => word(check(v)),
  );
  if (!r.ok) return r;
  const left = check(r.value);
  if (left.length > 0) return { ok: false, reason: 'unusable', message: `The reply could not be kept: ${left.map((f) => f.problem).join('; ')}` };
  return r;
}
