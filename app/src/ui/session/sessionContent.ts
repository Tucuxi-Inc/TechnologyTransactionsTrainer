import { z } from 'zod';
import type { Catalog } from '@/content/catalog';
import { cardIdsOf } from '@/content/compact';
import { withCurrentMarks } from '@/content/current-marks';
import type { Content } from '@/content/load';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import type { Store } from '@/store/db';

/**
 * What a session runs on, resolved from its scenario id: ready (the scenario and its checked cards), missing
 * (nothing a session can be shown on), or cards_failed (the scenario is fine, its cards could not be loaded). Asking
 * again may work only when `error` is a CardLoadError with `why: 'fetch'`; with `why: 'check'` the cards arrived and
 * failed their checks (or the catalog has no such card), and asking again cannot help. `unreadable` is the stored
 * scenario's read rejecting: it may well be there, so it is neither missing nor a reason to mark the session, and
 * asking again may work.
 */
export type SessionContent =
  | { kind: 'ready'; scenario: Scenario; content: Content }
  | { kind: 'missing' }
  | { kind: 'unreadable' }
  | { kind: 'cards_failed'; error: unknown };

/** The sources a scenario kept on the device may have: one a model wrote, or the learner's own. */
const STORED_SOURCES: ReadonlySet<Scenario['source']> = new Set(['generated', 'own']);

/**
 * What only the app's own code sets, and never sets on a scenario it keeps on the device: no such scenario is marked
 * reviewed or carries a sample, and one a model wrote has no press on any point (a press is the expert's). A stored
 * record that has any of them did not come from this app's own writing of it (an imported file could carry one), so
 * it is not run. ScenarioSchema already refuses all three on an own scenario; this holds for both sources.
 */
const KEPT_ON_DEVICE = z.looseObject({ reviewed: z.literal(false), sample: z.undefined().optional() });
const WRITTEN_BY_A_MODEL = z.looseObject({ points: z.array(z.looseObject({ press: z.undefined().optional() })) });
const writtenHere = (s: Scenario): boolean =>
  KEPT_ON_DEVICE.safeParse(s).success && (s.source !== 'generated' || WRITTEN_BY_A_MODEL.safeParse(s).success);

/**
 * A scenario kept on the device, read back: the scenario; null when it is absent, does not parse, is of another source
 * or carries what only the code sets; or 'unreadable' when the read itself rejected (nothing is known about the record).
 */
async function storedScenario(store: Pick<Store, 'getScenario'>, id: string): Promise<Scenario | null | 'unreadable'> {
  let raw: unknown;
  try {
    raw = await store.getScenario<unknown>(id);
  } catch (e) {
    console.warn('Could not read a saved scenario.', e);
    return 'unreadable';
  }
  if (raw === undefined) return null;
  return readStored(raw);
}

/** A stored record as a scenario: null when it does not parse, is of another source or carries what only the code sets. */
function readStored(raw: unknown): Scenario | null {
  const r = ScenarioSchema.safeParse(raw);
  if (!r.success || !STORED_SOURCES.has(r.data.source) || !writtenHere(r.data)) return null;
  return r.data;
}

/** The bundled scenario with this id, or null. */
function bundled(catalog: Pick<Catalog, 'scenario'>, id: string): Scenario | null {
  try {
    return catalog.scenario(id);
  } catch {
    return null;
  }
}

/**
 * Whether a scenario about to be kept on the device may take this id: false when the catalog bundles a scenario with
 * it. A stored scenario under a bundled one's id would never run (sessionContent takes the bundled one), so a writer
 * calls this before saving one.
 */
export function freeScenarioId(catalog: Catalog, id: string): boolean {
  return bundled(catalog, id) === null;
}

/**
 * The one place a session's content is produced. A bundled scenario runs on catalog.forScenario. Any other
 * id is read from the store, parsed with ScenarioSchema, accepted only when its source is 'generated' or
 * 'own' and it carries nothing only the app's own code sets (writtenHere), its cards loaded with catalog.load,
 * wrapped with withScenarios, and content.check run on it, which must be empty. Absent, unparsed, another source,
 * carrying what only the code sets, or a failed check: missing. A rejected read of the store: unreadable. A rejected
 * load of the cards: cards_failed.
 *
 * The content returned holds only this session's cards. Anything that chooses what to teach next (the
 * picker) is given the Catalog (with the written scenarios heldForLookAlike holds), never this content.
 */
export async function sessionContent(catalog: Catalog, store: Pick<Store, 'getScenario'>, scenarioId: string): Promise<SessionContent> {
  // The bundled scenario comes first, even when the store also holds a scenario under its id: the build's own copy
  // is the reviewed one, and the store's could be anything (an import, or an id written before freeScenarioId).
  const seed = bundled(catalog, scenarioId);
  if (seed) {
    try {
      return { kind: 'ready', scenario: seed, content: await catalog.forScenario(seed) };
    } catch (error) {
      return { kind: 'cards_failed', error };
    }
  }
  const stored = await storedScenario(store, scenarioId);
  if (stored === 'unreadable') return { kind: 'unreadable' };
  if (!stored) return { kind: 'missing' };
  let loaded: Content;
  try {
    loaded = await catalog.load(cardIdsOf(stored));
  } catch (error) {
    return { kind: 'cards_failed', error };
  }
  // Each statement as the build has it now (R-T20-3, R3; re-review N4): its marks from the index, and the words they label from the
  // statements' words this content holds, together. A scenario written before the lead confirmed or reworded a statement shows it as it
  // stands. The store keeps the scenario as written.
  const s = withCurrentMarks(stored, catalog.depth(), (id) => loaded.depthProse?.(id));
  const content = loaded.withScenarios([s]);
  if (content.check(s).length > 0) return { kind: 'missing' };
  return { kind: 'ready', scenario: s, content };
}

/**
 * The stored scenarios a look-alike may be built on, for the picker on Home and for the writer: each one a model wrote on
 * this device (`source` 'generated') that parses, carries nothing only the app's own code sets (writtenHere), is not under a
 * bundled id, and passes the checks the catalog runs against the cards as they are now (catalog.check: the index's, loading
 * no card, as Home's titles are checked). Never a scenario of the learner's own: one would put the learner's text in the
 * prompt of another scenario. A store that cannot be read holds none, and nothing is shown about it.
 */
export async function heldForLookAlike(store: Store, catalog: Catalog): Promise<Scenario[]> {
  // (mayHold below is the one definition of what may be held; earlierHeld applies it again to what it reads.)
  let all: unknown[];
  try {
    all = await store.allScenarios<unknown>();
  } catch (e) {
    console.warn('Could not read the saved scenarios; a look-alike is planned without them.', e);
    return [];
  }
  return all.flatMap((raw) => {
    const s = readStored(raw);
    return s && mayHold(s, catalog) ? [s] : [];
  });
}

/**
 * A stored scenario a look-alike may be built on: one a model wrote here (never the learner's own), under no bundled id, passing the
 * catalog's check. Exported for the private runner's rate simulation, which holds its simulated scenarios by this same rule.
 */
export function mayHold(s: Scenario, catalog: Pick<Catalog, 'check' | 'scenario'>): boolean {
  return s.source === 'generated' && !bundled(catalog, s.id) && catalog.check(s).length === 0;
}

/**
 * The one earlier scenario a written plan names (`contrastWith`), when it is held for a look-alike and its session content can
 * be had now (sessionContent: its cards loaded and the whole check run on them); null otherwise, and the plan is then written
 * with nothing to contrast with. A bundled earlier scenario is already in every content the catalog loads: null here.
 */
export async function earlierHeld(catalog: Catalog, store: Store, plan: { contrastWith: string | null }): Promise<Scenario | null> {
  const id = plan.contrastWith;
  if (id === null || !freeScenarioId(catalog, id)) return null;
  if (!(await heldForLookAlike(store, catalog)).some((s) => s.id === id)) return null;
  // Read again, with its cards: what may be held is asked of this read too (sessionContent itself also runs an own scenario).
  const r = await sessionContent(catalog, store, id);
  return r.kind === 'ready' && mayHold(r.scenario, catalog) ? r.scenario : null;
}

/**
 * The title Home shows for a session's scenario, loading no card: a bundled one's from the catalog; a stored
 * one's when it parses, is of a stored source and passes the checks the index can run. Null otherwise: the
 * session is not offered.
 */
export async function scenarioTitle(catalog: Catalog, store: Pick<Store, 'getScenario'>, scenarioId: string): Promise<string | null> {
  const seed = bundled(catalog, scenarioId);
  if (seed) return seed.title;
  const s = await storedScenario(store, scenarioId);
  // A store that cannot be read gives no title now; the session is passed over, not marked.
  if (!s || s === 'unreadable' || catalog.check(s).length > 0) return null;
  return s.title;
}

/**
 * A scenario's title for a habit's evidence on the map's panel, with whether it is the learner's own (M25), loading no card. Its
 * own rule, not Home's: Home's title decides what is offered, and this one only names where evidence came from. So a stored
 * scenario that parses but no longer passes the checks (the cards changed under it) still gives its title. Null only where no
 * record is stored (deleted, or imported without it): the panel says M24. 'unreadable' where a record is there but cannot be
 * used (the store's read rejected, or the record does not parse as a scenario this app keeps): the panel says M85, never that
 * the learner deleted it. A bundled scenario is never the learner's own.
 */
export async function scenarioLabel(
  catalog: Catalog,
  store: Pick<Store, 'getScenario'>,
  scenarioId: string,
): Promise<{ title: string; own: boolean } | null | 'unreadable'> {
  const seed = bundled(catalog, scenarioId);
  if (seed) return { title: seed.title, own: false };
  let raw: unknown;
  try {
    raw = await store.getScenario<unknown>(scenarioId);
  } catch (e) {
    console.warn('Could not read a saved scenario.', e);
    return 'unreadable';
  }
  if (raw === undefined) return null;
  const s = readStored(raw);
  if (!s) return 'unreadable';
  return { title: s.title, own: s.source === 'own' };
}
