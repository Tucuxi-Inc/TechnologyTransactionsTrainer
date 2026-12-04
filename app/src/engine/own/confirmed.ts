/**
 * The learner's own text after they confirmed the notice saying where it goes: the only text the reading call (`readOwn`)
 * and the planning call (`planOwn`) take. A plain string is not one, so typed text cannot reach a provider without the
 * notice. Made only by `confirm` in `ui/own/SendNotice.tsx`, which only the notice's Send calls; that file re-exports it.
 * Declared here, with no imports, so the engine depends on no screen for it.
 */
export type Confirmed = string & { readonly __confirmed: unique symbol };
