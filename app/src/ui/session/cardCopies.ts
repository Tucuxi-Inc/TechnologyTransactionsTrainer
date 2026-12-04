// A session's cards kept on the device beside it (the lead, 2026-11-25: "copy at session start, read on resume, erased with
// everything else"), so a session left unfinished opens with no network. A finished session keeps its copy too (Q2, the lead,
// 2026-11-27, reversing M2's Task 16 ruling that dropped it at finish), so its finished view opens with no network; erasing
// everything, an import and deleting the session's scenario remove copies, and nothing else does. Each card is kept with the mark of the content it was
// taken from (Catalog.stamp). On resume only the copies whose mark is this build's are used (Catalog.adopt); a missing copy, or
// one of other content (a session from before the copies, an older build's cards, an import), is ignored, and the cards are
// fetched as before, so offline the screen that says they could not be loaded is shown as before. The copies are never in the
// export file; after an import each session's copy, unfinished and finished alike (Q2: every finished session opens offline), is
// rebuilt from the cards as this build has them, where they can be loaded (best effort).
import type { Catalog } from '@/content/catalog';
import { cardIdsOf } from '@/content/compact';
import type { Scenario } from '@/content/schema';
import type { Store } from '@/store/db';
import { sessionContent } from './sessionContent';

/** Holds the session's kept cards that are this build's, before its content is resolved: the ids held. A copy that cannot be read holds none. */
export async function adoptKept(store: Pick<Store, 'getCardCopy'>, catalog: Pick<Catalog, 'adopt'>, sessionId: string): Promise<Set<string>> {
  try {
    const copies = await store.getCardCopy(sessionId);
    return new Set(Array.isArray(copies) ? catalog.adopt(copies) : []);
  } catch (e) {
    console.warn("Could not read this session's kept cards; they are loaded as before.", e);
    return new Set();
  }
}

/**
 * Keeps the scenario's cards beside the session, as this page now holds them, replacing any copy kept before. Nothing is kept
 * (false) unless every card is held whole with its mark, or when the session is no longer in the store. A failed write is said
 * in the console only: the session goes on.
 */
export async function keepCards(store: Pick<Store, 'saveCardCopy'>, catalog: Pick<Catalog, 'heldCopy'>, sessionId: string, scenario: Scenario): Promise<boolean> {
  const copies = cardIdsOf(scenario).map((id) => catalog.heldCopy(id));
  if (copies.some((c) => c === null)) return false;
  try {
    // False when the session has gone meanwhile (its scenario deleted, an erase or an import): nothing is written for it.
    return await store.saveCardCopy(sessionId, copies as NonNullable<(typeof copies)[number]>[]);
  } catch (e) {
    console.warn("Could not keep this session's cards on the device; it will need the network to open again.", e);
    return false;
  }
}

/**
 * After an import: each session's cards, unfinished and finished (Q2: a finished session opens offline too), loaded as now and kept
 * beside it, one session after another. How many were kept.
 */
export async function rebuildKept(store: Store, catalog: Catalog): Promise<number> {
  let kept = 0;
  let all: { id: string; scenarioId: string }[];
  try {
    const [open, done] = await Promise.all([
      store.unfinishedSessions<{ id: string; scenarioId: string }>(),
      store.finishedSessions<{ id: string; scenarioId: string }>(),
    ]);
    all = [...open, ...done];
  } catch {
    return 0;
  }
  for (const s of all) {
    try {
      const r = await sessionContent(catalog, store, s.scenarioId);
      if (r.kind === 'ready' && (await keepCards(store, catalog, s.id, r.scenario))) kept++;
    } catch {
      // best effort: the session falls back to loading its cards when it is opened
    }
  }
  return kept;
}
