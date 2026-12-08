// Counting a triage's model calls by purpose, for its `calls` (draft triage, Tasks 16 and 17): the read step, the hidden reading and the
// sweep's coach each count theirs this way.
import type { Triage } from '@/engine/triage/types';
import type { Provider, Purpose } from '@/provider/types';

/** A provider that counts each call by its purpose into `tally`, for the triage's `calls`; it is the same provider in every other way. */
export function counting(p: Provider, tally: Partial<Record<Purpose, number>>): Provider {
  const count = (purpose: Purpose) => (tally[purpose] = (tally[purpose] ?? 0) + 1);
  return {
    id: p.id,
    model: p.model,
    ...(p.onReask ? { onReask: (r) => p.onReask?.(r) } : {}),
    listModels: () => p.listModels(),
    structured: (req) => (count(req.purpose), p.structured(req)),
    text: (req) => (count(req.purpose), p.text(req)),
  };
}

/** A triage's call counts with a tally added. */
export const added = (calls: Triage['calls'], tally: Partial<Record<Purpose, number>>): Triage['calls'] => {
  const out = { ...calls };
  for (const [k, n] of Object.entries(tally) as [Purpose, number][]) out[k] = (out[k] ?? 0) + n;
  return out;
};
