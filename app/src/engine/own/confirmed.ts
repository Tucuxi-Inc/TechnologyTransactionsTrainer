/**
 * The learner's own text after they confirmed the notice saying where it goes: the only text the reading call (`readOwn`)
 * and the planning call (`planOwn`) take. A plain string is not one, so typed text cannot reach a provider without the
 * notice. Made only in `ui/own/SendNotice.tsx`, by its private `confirm`, which has two callers: the notice's own Send, and
 * `confirmForTriage`, for a depth session seeded from a triage whose notice was accepted (it takes a `Cleared`). That file
 * re-exports the type.
 * Declared here, with no imports, so the engine depends on no screen for it.
 */
export type Confirmed = string & { readonly __confirmed: unique symbol };
