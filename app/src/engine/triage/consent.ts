/**
 * The binding between a triage's notice and the provider and model it named. Every triage engine call takes a `Cleared` and
 * calls `assertCleared` before any provider call, so a call cannot reach a provider the learner was not told about.
 * The UI makes one when the notice is accepted (`ui/triage/TriageNotice.tsx`); `resumeCleared` is the only engine-side maker,
 * for a triage whose recorded consent still matches. Tests make theirs with `asCleared` in `triage-test-kit.ts`.
 */
import type { Provider } from '@/provider/types';
import type { Triage } from './types';

export type Cleared = {
  readonly triageId: string;
  readonly provider: Provider['id'];
  readonly model: string;
} & { readonly __cleared: unique symbol };

/** The notice has not been accepted for this triage, provider and model. */
export class NoticeNeeded extends Error {
  constructor(message = 'The notice for this provider and model has not been accepted for this triage') {
    super(message);
    this.name = 'NoticeNeeded';
  }
}

/** Throws `NoticeNeeded` unless the clearance names this triage, this provider and this model. */
export function assertCleared(c: Cleared, p: Pick<Provider, 'id' | 'model'>, triageId: string): void {
  if (c.triageId !== triageId || c.provider !== p.id || c.model !== p.model) throw new NoticeNeeded();
}

/** A clearance for a triage whose recorded consent names this provider and model; null otherwise. */
export function resumeCleared(t: Pick<Triage, 'id' | 'consent'>, p: Pick<Provider, 'id' | 'model'>): Cleared | null {
  if (t.consent === null || t.consent.provider !== p.id || t.consent.model !== p.model) return null;
  return { triageId: t.id, provider: p.id, model: p.model } as Cleared;
}
