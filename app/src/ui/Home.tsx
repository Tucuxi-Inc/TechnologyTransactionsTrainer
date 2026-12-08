import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { Catalog, Selection } from '@/content/catalog';
import type { Level, Scenario } from '@/content/schema';
import { adjustment, deleteKeepingDecline, deleteTriageKeepingDecline, oneLess, withLevel } from '@/engine/levels';
import type { HabitRecord } from '@/engine/progress';
import { cardTakesAgain, pickLookAlike, pickNext, type PickInput, type Plan } from '@/engine/picker';
import type { SessionState } from '@/engine/session';
import type { Settings, Store } from '@/store/db';
import { CHOICE_NOT_SAVED } from '@/ui/copy-batch-1';
import { COUNTS_NONE_TAUGHT, COUNTS_TAUGHT, SEE_MAP } from '@/ui/copy-batch-5';
import { HOW_BUILT_LINK } from '@/ui/copy-batch-6';
import { FocusHeading } from '@/ui/FocusHeading';
import { PastSessions } from '@/ui/finished/PastSessions';
import { FOCUS } from '@/ui/focus';
import { HabitChips } from '@/ui/HabitChips';
import { DELETE_FAILED_LINE, DELETE_OWN_LINE, DeleteAsk, DeleteConfirm } from '@/ui/own/DeleteOwn';
import { CONTINUE_OWN, OPEN_OWN } from '@/ui/own/finished-copy';
import { depthSessionCount } from '@/engine/triage/depth';
import { ISSUES_LIST_FROM, TriageSchema, type Triage } from '@/engine/triage/types';
import {
  DELETE_TRIAGE_FAILED, EXPORT_FAILED, TRIAGE_CONTINUE, TRIAGE_DELETE, TRIAGE_DOOR, TRIAGE_DOOR_LINE, TRIAGE_EXPORT, YOUR_TRIAGES,
} from '@/ui/copy-batch-13';
import { DELETE_TRIAGE_CONFIRM, DOCUMENT_REMOVED, KEEP_TRIAGE, QUESTION_REMOVED, TRIAGE_FAILED } from '@/ui/copy-batch-14';
import { OfflineLine } from '@/ui/OfflineLine';
import { heldForLookAlike, scenarioTitle } from '@/ui/session/sessionContent';

const CARD = { border: '1.5px solid var(--line)', background: 'var(--sheet)', color: 'var(--ink)' };
const PRIMARY = { background: 'var(--accent)', color: 'var(--sheet)' };
const SECONDARY = { border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' };

interface Loaded {
  level: Level;
  habits: HabitRecord[];
  unfinished: SessionState | undefined;
  /** The unfinished session's scenario title; empty when that scenario cannot be had, and then it is not offered. */
  unfinishedTitle: string;
  /** Scenario ids of finished sessions, oldest first: what the picker counts as done. */
  finished: string[];
  /** The look-alike for a habit practiced once, and that habit's id; null when there is none. */
  lookAlike: { plan: Plan; habit: string } | null;
  /** The learner's own scenarios kept in this browser, by id and title, in the store's order. */
  own: { id: string; title: string; finished: boolean; resumeId?: string }[];
  /** The written scenarios kept in this browser that a look-alike may be built on (heldForLookAlike); never an own scenario. */
  held: Scenario[];
  /** The last change of level was a raise the learner has not yet seen: the raised line shows until Got it. */
  raised: boolean;
  /** The level less help would be, when the last sessions call for offering it; null when they do not. */
  offer: Level | null;
  /** Id of the newest finished session: what Keep it as it is records. */
  newest: string | null;
  /** The learner's triages, newest first (draft triage); read only when Home offers the third door, else empty. */
  triages: TriageRow[];
}

/** A triage as Home lists it: Continue, Export once the sort has begun, and Delete, which says first how many depth sessions go with it. */
interface TriageRow {
  id: string;
  title: string;
  exportable: boolean;
  depthSessions: number;
}

/** The steps from which a triage's issues list can be exported (spec §6.8: once the sort has begun), the same as the list's own. */
const EXPORTABLE: ReadonlySet<Triage['step']> = ISSUES_LIST_FROM;

/** The scenario ids the triages' issues went into depth on: Home lists those under their triage, not under "Your own scenarios". */
export const linkedScenarios = (triages: readonly Pick<Triage, 'issues'>[]): Set<string> =>
  new Set(triages.flatMap((t) => t.issues.flatMap((i) => (i.depth ? [i.depth.scenarioId] : []))));

export const RAISED_LINE = 'Your last two sessions leaned on being shown the answer, so the next ones come with more help. You can change this in Settings.';
export const OFFER_LESS_LINE = 'Your last two sessions needed little help. Would you like less of it next time?';

/** A raise is applied one at a time per store, each reading the settings afresh, so two loads at once never raise twice. */
const raising = new WeakMap<Store, Promise<unknown>>();
function raiseIfDue(store: Store, finished: SessionState[]): Promise<Settings> {
  const next = (raising.get(store) ?? Promise.resolve())
    .catch(() => undefined)
    .then(async () => {
      const s = await store.getSettings();
      const a = adjustment(finished, s);
      return a?.kind === 'raise' ? store.saveSettings(withLevel(s, a.to, 'raised', Date.now())) : s;
    });
  raising.set(store, next);
  return next;
}

/** The last change of level, when it is a raise not yet seen. */
const unseenRaise = (s: Pick<Settings, 'levelHistory'> | undefined): boolean => {
  const last = s?.levelHistory.at(-1);
  return last?.why === 'raised' && !last.seen;
};

/**
 * The learner's own scenarios among the stored ones, by id and title, in the store's order: the rows Home lists. `leaveOut`: ids not
 * to list (the scenarios a triage went into depth on, which belong to their triage).
 */
export function ownRows(
  scenarios: { id?: unknown; title?: unknown; source?: unknown }[],
  leaveOut: ReadonlySet<string> = new Set(),
): { id: string; title: string }[] {
  return scenarios.flatMap((s) =>
    s.source === 'own' && typeof s.id === 'string' && typeof s.title === 'string' && !leaveOut.has(s.id) ? [{ id: s.id, title: s.title }] : [],
  );
}

/** Where focus goes on Home once a step has finished (ruling T26-f for a delete). */
export type HomeFocus =
  | { to: 'open' | 'delete' | 'keep'; id: string }
  | { to: 'heading' }
  | { to: 'main' }
  /** Back from the habit map: the link that opened it (M1), or the chip of the habit it was opened at. */
  | { to: 'map' }
  | { to: 'chip'; id: string }
  /** Back from the explainer opened from Home: its link (X31). */
  | { to: 'explain' }
  /** Back from a finished view opened from Past sessions: that session's row (PastSessions gives it focus once its list is read). */
  | { to: 'past'; id: string }
  /** A triage's row (draft triage): its Keep it or its Delete, during and after the delete's second step; its list's heading. */
  | { to: 'triageKeep' | 'triageDelete'; id: string }
  | { to: 'triages' };

/** Where focus goes once the row `id` has been deleted from `own`: the next row's Delete, else the section's heading, else Home's. */
export function focusAfterDelete(own: { id: string }[], id: string): HomeFocus {
  const next = own[own.findIndex((o) => o.id === id) + 1];
  return next ? { to: 'delete', id: next.id } : own.length > 1 ? { to: 'heading' } : { to: 'main' };
}

/** The learner's triages as Home lists them, each checked against its schema (one that does not read is left out). */
async function triageRows(store: Store): Promise<{ rows: TriageRow[]; linked: Set<string> }> {
  const all = (await store.allTriages<unknown>()).flatMap((raw) => {
    const parsed = TriageSchema.safeParse(raw);
    return parsed.success ? [parsed.data] : [];
  });
  const rows = all.map((t) => ({
    id: t.id,
    title: t.title,
    exportable: EXPORTABLE.has(t.step),
    depthSessions: depthSessionCount(t),
  }));
  return { rows, linked: linkedScenarios(all) };
}

/**
 * `raise: false`: the reload after a delete, which applies no raise (Home's next ordinary load does). `triages`: Home offers the third
 * door, so the learner's triages are read too; without it they are not read at all, and Home is as it was before them.
 */
async function load(store: Store, catalog: Catalog, { raise = true, triages = false }: { raise?: boolean; triages?: boolean } = {}): Promise<Loaded> {
  const warn = (what: string) => (e: unknown) => {
    console.warn(`Could not read ${what}; Home shows what it can.`, e);
    return undefined;
  };
  const triaged = triages ? await triageRows(store).catch(warn('your triages')) : undefined;
  // The store's scenarios are read once: for the learner's own list, and for the written ones a look-alike may be built on.
  const rows = store.allScenarios<unknown>();
  const [read, habits, open, done, scenarios, held] = await Promise.all([
    store.getSettings().catch(warn('your settings')),
    store.getHabits<HabitRecord>().catch(warn('your habits')),
    store.unfinishedSessions<SessionState>().catch(warn('your unfinished sessions')),
    store.finishedSessions<SessionState>().catch(warn('your finished sessions')),
    (rows as Promise<{ id?: unknown; title?: unknown; source?: unknown }[]>).catch(warn('your own scenarios')),
    // Checked against the catalog's index, loading no card; a failure holds none.
    // The spread keeps the store's other methods: it relies on them not using `this` (makeStore's are closures over its backend).
    heldForLookAlike({ ...store, allScenarios: <T,>() => rows as Promise<T[]> }, catalog).catch(
      (e: unknown) => (warn('the written scenarios a look-alike is built on')(e), [] as Scenario[]),
    ),
  ]);
  // Two sessions running that leaned on being shown raise the level here, at once; it needs the settings and the finished
  // sessions both read. A failed raise leaves the level as it was read.
  let settings = read;
  if (raise && read && done) settings = (await raiseIfDue(store, done).catch(warn('your level'))) ?? read;
  const suggested = settings && done ? adjustment(done, settings) : null;
  // A row offers Open when a finished session exists for it (the store's finished sessions, by scenario id).
  const finishedIds = new Set((done ?? []).map((s) => s.scenarioId));
  // A row offers Continue for the newest unfinished session of its scenario that is not marked unable to open (the store
  // lists them newest first; Pick up passes over a marked one the same way).
  const resumable = new Map<string, string>();
  for (const s of open ?? []) if (!s.cannotOpen && !resumable.has(s.scenarioId)) resumable.set(s.scenarioId, s.id);
  const own = ownRows(scenarios ?? [], triaged?.linked).map((o) => ({ ...o, finished: finishedIds.has(o.id), resumeId: resumable.get(o.id) }));
  // The newest unfinished session that is not marked unable to open and that Home can title; one it cannot
  // open or title is passed over for the next. Nothing is marked here and no card is loaded: the title comes
  // from the catalog's index (bundled) or the store (kept on the device, checked against the index).
  let unfinished: SessionState | undefined;
  let title: string | null = null;
  for (const s of open ?? []) {
    if (s.cannotOpen) continue;
    const t = await scenarioTitle(catalog, store, s.scenarioId).catch(warn('the scenario of an unfinished session'));
    if (t) {
      unfinished = s;
      title = t;
      break;
    }
  }
  const level = settings?.level ?? 'guided';
  const finished = (done ?? []).map((s) => s.scenarioId);
  let lookAlike: Loaded['lookAlike'] = null;
  try {
    lookAlike = lookAlikeOf({ content: holding(catalog, held), level, habits: habits ?? [], finished });
  } catch (e) {
    warn('what a look-alike would be')(e);
  }
  return {
    level,
    habits: habits ?? [],
    unfinished,
    unfinishedTitle: title ?? '',
    finished,
    lookAlike,
    own,
    held,
    raised: unseenRaise(settings),
    offer: suggested?.kind === 'offer_less' ? suggested.to : null,
    newest: (done ?? []).reduce<SessionState | null>((n, s) => (!n || s.updatedAt >= n.updatedAt ? s : n), null)?.id ?? null,
    triages: triaged?.rows ?? [],
  };
}

/**
 * What the picker reads on Home: the catalog, whose scenario() also answers the written scenarios held on this device, so a
 * look-alike can be built on the one its habit was practiced on. A bundled id is the catalog's. With none held, the catalog itself.
 */
function holding(catalog: Catalog, held: Scenario[]): Selection {
  if (held.length === 0) return catalog;
  const byId = new Map(held.map((s) => [s.id, s]));
  return {
    teachable: () => catalog.teachable(),
    topics: () => catalog.topics(),
    index: () => catalog.index(),
    order: () => catalog.order(),
    seeds: (level) => catalog.seeds(level),
    scenario: (id) => {
      try {
        return catalog.scenario(id);
      } catch (e) {
        const s = byId.get(id);
        if (!s) throw e;
        return s;
      }
    },
    depth: () => catalog.depth(),
  };
}

/** The same cards with no seed: what the picker would write when it has no seed to offer. */
const withoutSeeds = (c: Selection): Selection => ({
  teachable: () => c.teachable(),
  topics: () => c.topics(),
  index: () => c.index(),
  order: () => c.order(),
  seeds: () => [],
  scenario: (id) => c.scenario(id),
  depth: () => c.depth(),
});

/**
 * The look-alike, with Math.random, and the habit it is for. A written plan names it: its anchor. A seed plan cannot
 * (it holds its habits only among its points), so its anchor is found by asking again with no seed and the same draws,
 * which give the same anchor (the anchor is fixed by the first draw), and reading the written plan's anchor.
 */
function lookAlikeOf(input: Omit<PickInput, 'rng'>): { plan: Plan; habit: string } | null {
  const drawn: number[] = [];
  const plan = pickLookAlike({
    ...input,
    rng: () => {
      const n = Math.random();
      drawn.push(n);
      return n;
    },
  });
  if (!plan) return null;
  if (plan.source === 'generate') return { plan, habit: plan.anchor };
  let i = 0;
  const replay = () => (i < drawn.length ? drawn[i++] : Math.random());
  const written = pickLookAlike({ ...input, content: withoutSeeds(input.content), rng: replay });
  return written?.source === 'generate' ? { plan, habit: written.anchor } : null;
}

export function countsLine(habits: HabitRecord[]): string {
  if (habits.length === 0) return 'Nothing practiced yet. Your first scenario starts the map.';
  const n = (state: HabitRecord['state']) => habits.filter((h) => h.state === state).length;
  // Each state is counted apart: a taught-back habit is in {t} only, never again among practiced or repeated.
  const t = n('taught_back');
  return t === 0 ? COUNTS_NONE_TAUGHT(n('practised'), n('repeated')) : COUNTS_TAUGHT(n('practised'), n('repeated'), t);
}

export const NEEDS_PROVIDER_LINE = 'Choose what powers the mentor to start a scenario.';
export const DRAFTS_LINE = 'The scenarios in this build are drafts that an expert has not yet reviewed.';
export const NEEDS_PROVIDER_OWN_LINE = 'Choose what powers the mentor to bring your own.';
export const OWN_FAILED_LINE = "Bring my own couldn't be opened. Try again.";
export const US_PRACTICE_LINE = 'Scenarios lean on United States practice.';
export const LOOK_ALIKE_HEADING = 'A look-alike is ready';
export const lookAlikeLine = (habit: string) => `A case that calls on ${habit}, where the usual answer may not hold.`; // approved by the lead, 2026-11-24
export const OWN_SCENARIOS_HEADING = 'Your own scenarios';
export { DELETE_OWN_LINE, DELETE_FAILED_LINE };

export function Home({
  store,
  catalog,
  onStart,
  onResume,
  needsProvider = false,
  onChooseProvider,
  onBringOwn,
  reread = 0,
  onOpenOwn,
  focusOn,
  afterDelete = false,
  onOpenMap,
  onOpenSession,
  onExplain,
  onTriage,
  onOpenTriage,
  onExportTriage,
  triageDeleteLine,
  triageRemoved,
}: {
  store: Store;
  /** Names, seeds and whether all is reviewed: read from the catalog, so Home loads no card. */
  catalog: Catalog;
  /**
   * The picker's plan, computed when a door is pressed: a seed to start, or a scenario to write. Resolves false
   * when it could not be started.
   */
  onStart: (plan: Plan) => Promise<boolean> | void;
  onResume: (sessionId: string) => Promise<boolean> | void;
  /** No provider is ready: the first door says so and offers setup. */
  needsProvider?: boolean;
  onChooseProvider?: () => void;
  /** The second door: opens the page where the learner's own text is checked on the device. Without it the door stays closed. */
  onBringOwn?: () => Promise<boolean> | void;
  /** Changed when something Home shows has been stored since it opened (a written session saved after leaving it). */
  reread?: number;
  /** Opens the finished session of an own scenario to read; without it no row offers Open. It needs no provider. */
  onOpenOwn?: (scenarioId: string) => void;
  /** Where focus goes when Home first loads, coming back from that view (Back, or a delete there); a target no longer here is ignored. */
  focusOn?: HomeFocus;
  /** Home is shown straight after a delete elsewhere: its first load applies no raise (a later read of Home does). */
  afterDelete?: boolean;
  /** Opens the habit map (M1), at a habit when one is given (a chip). Without it Home offers no map. It needs no provider. */
  onOpenMap?: (focus?: string) => void;
  /** Opens a finished session to read, from Past sessions (M50). Without it Home shows no Past sessions. It needs no provider. */
  onOpenSession?: (sessionId: string) => void;
  /** Opens How the mentor was built (X31). Without it Home offers no link. It needs no provider. */
  onExplain?: () => void;
  /**
   * The third door, "Work through my draft or question" (draft triage): opens its start screen; resolves false when it could not. Home
   * draws the door, and reads and lists the learner's triages, only when it is given: without it Home is as it was before the feature.
   */
  onTriage?: () => Promise<boolean> | void;
  /** Continue on a triage's row: opens that triage where it was left; resolves false when it could not (TRIAGE_FAILED is said). */
  onOpenTriage?: (id: string) => Promise<boolean> | void;
  /**
   * Export on a triage's row, offered once its sort has begun: resolves false when the learner dismissed the save (nothing is said),
   * and rejects when the issues list could not be saved (EXPORT_FAILED).
   */
  onExportTriage?: (id: string) => Promise<boolean>;
  /**
   * The words of a triage's delete for a triage with this many depth sessions: the triage's own `deleteTriageLine`, the lead's sentence
   * with it, reached through the triage's chunk (the design session's call on A6). Without it no row offers Delete.
   */
  triageDeleteLine?: (sessions: number) => Promise<string>;
  /** A new triage was removed at its first notice, nothing sent: Home says what went (DOCUMENT_REMOVED or QUESTION_REMOVED). */
  triageRemoved?: 'document' | 'question';
}) {
  const [data, setData] = useState<Loaded | null>(null);
  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const [ownFailed, setOwnFailed] = useState(false);
  // Delete on Home is two steps in place, with no dialog (ruling T26-f): the row asking, and one that could not delete.
  const [confirming, setConfirming] = useState<string | null>(null);
  /** The delete sentence, which both controls of the second step are described by (R4); one row asks at a time. */
  const deleteLineId = useId();
  const [deleteFailed, setDeleteFailed] = useState<string | null>(null);
  const deleting = useRef(false);
  // Bumped by each delete here: Past sessions reads its rows again (the deleted scenario's sessions are gone).
  const [deletes, setDeletes] = useState(0);
  /** One answer at a time to the raised line or the offer. */
  const levelBusy = useRef(false);
  /** Yes, less help could not be saved: the offer says so (copy line 14) and stays. */
  const [choiceFailed, setChoiceFailed] = useState(false);
  const levelLineId = useId();
  const [focusTo, setFocusTo] = useState<HomeFocus | null>(focusOn ?? null);
  // The third door and the triages' rows (draft triage): its failure line, the row whose delete is asking, one that could not delete,
  // and one whose export could not be saved.
  const withTriage = onTriage !== undefined;
  const [triageFailed, setTriageFailed] = useState(false);
  /** Which control last tried to open a triage ('door' or a triage's id): the offline line, if one comes, is said beside it. */
  const [offlineAt, setOfflineAt] = useState<string | null>(null);
  const [triageConfirming, setTriageConfirming] = useState<string | null>(null);
  const [triageDeleteFailed, setTriageDeleteFailed] = useState<string | null>(null);
  // The asking row's delete words: the triage's own `deleteTriageLine` (with the lead's sentence), read when Delete is pressed.
  const [triageLine, setTriageLine] = useState('');
  const [exportFailed, setExportFailed] = useState<string | null>(null);
  // A new triage removed at its first notice: said once Home has loaded, where the third door's line is (a live region).
  const [removedLine, setRemovedLine] = useState<string | null>(null);
  const triageLineId = useId();
  const sectionRef = useRef<HTMLElement>(null);
  // One start at a time: a double press must not create two sessions.
  const busy = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const begin = async (go: () => Promise<boolean> | void) => {
    if (busy.current) return;
    busy.current = true;
    setStarting(true);
    setStartFailed(false);
    const ok = await go();
    busy.current = false;
    if (!mounted.current) return;
    setStarting(false);
    if (ok === false) setStartFailed(true);
  };

  // While a start is out, the door pressed is disabled, and a disabled control that has focus drops it to the page: in the
  // commit that disables it, focus goes to Home's heading (the next screen takes it from there; after a failed start, the
  // failure line is announced and the learner goes on from the heading).
  useLayoutEffect(() => {
    if (!starting) return;
    const a = document.activeElement as (HTMLElement & { disabled?: boolean }) | null;
    if (a && a !== document.body && a.isConnected && a.disabled !== true) return;
    sectionRef.current?.querySelector<HTMLElement>('[data-stage-heading]')?.focus({ preventScroll: true });
  }, [starting]);

  // The reread Home was shown with: while it holds, a Home shown after a delete is still on its first read (twice under StrictMode).
  const shownAt = useRef(reread);
  useEffect(() => {
    let live = true;
    load(store, catalog, { raise: !(afterDelete && reread === shownAt.current), triages: withTriage }).then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, [store, catalog, reread]);

  // A new triage removed at its first notice: said once Home is drawn, into the third door's live region, so it is heard.
  const loaded = data !== null;
  useEffect(() => {
    if (loaded && withTriage && triageRemoved) setRemovedLine(triageRemoved === 'question' ? QUESTION_REMOVED : DOCUMENT_REMOVED);
  }, [loaded]);

  // Focus after a step of Delete, in the commit that shows the step's result, so it never rests on nothing.
  useLayoutEffect(() => {
    if (!focusTo) return;
    // A Past sessions row is focused by the list itself, once it has read its rows; until then Home's heading holds focus.
    if (focusTo.to === 'past') return setFocusTo(null);
    const root = sectionRef.current;
    const el =
      focusTo.to === 'main' ? root?.querySelector<HTMLElement>('[data-stage-heading]')
      : focusTo.to === 'heading' ? root?.querySelector<HTMLElement>('[data-own-heading]')
      : focusTo.to === 'map' ? root?.querySelector<HTMLElement>('[data-see-map]')
      : focusTo.to === 'explain' ? root?.querySelector<HTMLElement>('[data-how-built]')
      : focusTo.to === 'chip' ? root?.querySelector<HTMLElement>(`[data-chip="${CSS.escape(focusTo.id)}"]`)
      : focusTo.to === 'keep' ? root?.querySelector<HTMLElement>(`[data-own-row="${CSS.escape(focusTo.id)}"] [data-keep]`)
      : focusTo.to === 'open' ? root?.querySelector<HTMLElement>(`[data-own-row="${CSS.escape(focusTo.id)}"] [data-open]`)
      : focusTo.to === 'triages' ? root?.querySelector<HTMLElement>('[data-triages-heading]')
      : focusTo.to === 'triageKeep' ? root?.querySelector<HTMLElement>(`[data-triage-row="${CSS.escape(focusTo.id)}"] [data-keep]`)
      : focusTo.to === 'triageDelete' ? root?.querySelector<HTMLElement>(`[data-triage-row="${CSS.escape(focusTo.id)}"] [data-delete]`)
      : root?.querySelector<HTMLElement>(`[data-own-row="${CSS.escape(focusTo.id)}"] [data-delete]`);
    if (el) {
      el.focus({ preventScroll: true });
      setFocusTo(null);
    } else if (data && (focusTo.to === 'open' || focusTo === focusOn)) {
      // A row that is no longer here (deleted elsewhere): Home's own heading already has focus; nothing waits.
      setFocusTo(null);
    }
  }, [focusTo, data, confirming, triageConfirming]);

  // The heading is there from the first commit, before what Home reads has arrived, so the screen that hands over
  // to Home (Cancel on the waiting screen, Done for now) never leaves focus resting on the page.
  // Keyed, so the heading is the same element whether Home is loading or loaded (an unkeyed fragment alone is unwrapped).
  const head = (
    <Fragment key="head">
      {!store.persistent && (
        <p role="status" className="mb-4 rounded p-3 text-sm" style={{ border: '1px solid var(--line)', background: 'var(--margin)' }}>
          Your progress won't be saved in this window.
        </p>
      )}
      <FocusHeading className="mb-5 text-2xl">What would you like to work on?</FocusHeading>
    </Fragment>
  );
  const sectionStyle = { fontFamily: 'var(--font-ui)' };
  if (!data) {
    return (
      <section className="mx-auto max-w-3xl px-4 py-10" style={sectionStyle}>
        {head}
      </section>
    );
  }

  // The map: a record on a sample-only card is kept in the store and never shown or counted.
  const mapped = data.habits.filter((h) => !catalog.sampleOnly(h.habit));
  const practiced = mapped.filter((h) => h.state !== 'met');
  const met = mapped.filter((h) => h.state === 'met');
  // A card's name, or its id if this build no longer has the card, so a stale record never breaks Home.
  const chipsFor = (hs: HabitRecord[]) => hs.map((h) => ({ id: h.habit, name: catalog.name(h.habit) ?? h.habit }));
  // A saved session whose scenario this build no longer has, or whose stored scenario no longer passes its
  // checks, is ignored, as if it were not there.
  const { unfinishedTitle } = data;
  const unfinished = unfinishedTitle ? data.unfinished : undefined;
  // A seed with an unfinished session on it is resumed, not started a second time; a written plan goes up as it is.
  const go = (plan: Plan | null) => {
    if (busy.current) return;
    if (!plan) return begin(async () => false);
    if (plan.source === 'seed' && unfinished?.scenarioId === plan.scenarioId) return begin(() => onResume(unfinished.id));
    begin(() => onStart(plan));
  };
  // The plan is made when the door is pressed, from what Home loaded; the picker is given the catalog, which loads no card,
  // holding the written scenarios kept here.
  const lookAlike = !needsProvider ? data.lookAlike : null;
  const giveMe = () => {
    if (busy.current) return;
    // While the look-alike card offers a habit practiced once, the door passes over those habits: the card is the way to a
    // look-alike (finding (h)). A card for a repeated habit (owed after a "do less" session) leaves them to the door (review 2, M-3).
    const skipAgain = cardTakesAgain(data.habits, lookAlike?.habit ?? null);
    const input: PickInput = { content: holding(catalog, data.held), level: data.level, habits: data.habits, finished: data.finished, rng: Math.random, ...(skipAgain ? { skipAgain: true } : {}) };
    // The development build only: an address that asks for a "do less" point has the pick redrawn (src/dev/force-less.ts, loaded
    // here and nowhere else, so that a production bundle holds none of it). Held as one press across the load.
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('less') === 'force') {
      busy.current = true;
      const ordinary = () => pickNext(input);
      import('@/dev/force-less')
        .then((m) => m.forcedPick({ search: window.location.search, ...input }))
        .then((r) => (r ? r.plan : ordinary()), ordinary)
        .then((plan) => {
          busy.current = false;
          go(plan);
        });
      return;
    }
    go(pickNext(input));
  };
  const failedLine = (
    <p aria-live="polite" className="mt-2 text-sm">
      {startFailed ? "That scenario couldn't be started. Try again." : ''}
    </p>
  );

  /** Confirmed: the scenario, its sessions and its quotes go in one step; Home reads again, and focus moves on. */
  const confirmDelete = async (id: string) => {
    if (deleting.current) return;
    deleting.current = true;
    const after = focusAfterDelete(data.own, id);
    try {
      await deleteKeepingDecline(store, id);
    } catch (e) {
      console.warn('Could not delete your scenario; nothing was removed.', e);
      deleting.current = false;
      if (mounted.current) {
        setDeleteFailed(id);
        setFocusTo({ to: 'keep', id });
      }
      return;
    }
    // A raise the delete made possible is not applied in the middle of it; Home's next ordinary load applies it.
    const fresh = await load(store, catalog, { raise: false, triages: withTriage });
    deleting.current = false;
    if (!mounted.current) return;
    setConfirming(null);
    setDeleteFailed(null);
    setData(fresh);
    setDeletes((n) => n + 1);
    setFocusTo(after);
  };
  const keepIt = (id: string) => {
    setConfirming(null);
    setDeleteFailed(null);
    setFocusTo({ to: 'delete', id });
  };

  /**
   * A triage's delete, confirmed: the document, the triage, its issues list and its depth sessions go in one step (`deleteTriage`);
   * Home reads again, and focus moves to the next row's Delete, else the list's heading, else Home's.
   */
  const confirmTriageDelete = async (id: string) => {
    if (deleting.current) return;
    deleting.current = true;
    const rows = data.triages;
    const next = rows[rows.findIndex((r) => r.id === id) + 1];
    const after: HomeFocus = next ? { to: 'triageDelete', id: next.id } : rows.length > 1 ? { to: 'triages' } : { to: 'main' };
    try {
      // A declined offer of less help stays declined when the session it was declined at is one of the triage's depth sessions.
      await deleteTriageKeepingDecline(store, id);
    } catch (e) {
      console.warn('Could not delete the triage; nothing was removed.', e);
      deleting.current = false;
      if (mounted.current) {
        setTriageDeleteFailed(id);
        setFocusTo({ to: 'triageKeep', id });
      }
      return;
    }
    const fresh = await load(store, catalog, { raise: false, triages: true });
    deleting.current = false;
    if (!mounted.current) return;
    setTriageConfirming(null);
    setTriageDeleteFailed(null);
    setData(fresh);
    setDeletes((n) => n + 1);
    setFocusTo(after);
  };
  const keepTriage = (id: string) => {
    setTriageConfirming(null);
    setTriageDeleteFailed(null);
    setFocusTo({ to: 'triageDelete', id });
  };
  /**
   * A triage's Delete: its words are read first (`deleteTriageLine`, through the triage's chunk), then the row asks with them. Words that
   * could not be had ask nothing: the delete is never asked without the lead's sentence. The row's failure slot says the triage could
   * not be deleted (a stale chunk or no connection), so the press is not silent; focus stays on its Delete, for another try.
   */
  const askTriageDelete = async (id: string, sessions: number, lineOf: (sessions: number) => Promise<string>) => {
    setTriageDeleteFailed(null);
    let line: string;
    try {
      line = await lineOf(sessions);
    } catch (e) {
      console.warn("Could not load the triage delete's words; nothing is asked.", e);
      if (mounted.current) setTriageDeleteFailed(id);
      return;
    }
    if (!mounted.current) return;
    setTriageLine(line);
    setTriageConfirming(id);
    setFocusTo({ to: 'triageKeep', id });
  };
  const exportTriage = async (id: string) => {
    if (!onExportTriage) return;
    setExportFailed(null);
    // Resolving false is a dismissed save panel, which says nothing; only a save that failed (a rejection) shows the line.
    const failed = await onExportTriage(id).then(
      () => false,
      (e: unknown) => (console.warn('Could not export the issues list.', e), true),
    );
    if (mounted.current && failed) setExportFailed(id);
  };
  /**
   * The raised line's Got it, and the offer's two answers: each writes the settings read afresh, then the line or the offer goes
   * and focus moves to Home's heading. Only Yes, less help changes the level. A Yes that could not be saved leaves the offer.
   */
  const settle = async (write: () => Promise<Partial<Loaded> | null>, what: string) => {
    if (levelBusy.current) return;
    levelBusy.current = true;
    let after: Partial<Loaded> | null;
    try {
      after = await write();
    } catch (e) {
      console.warn(`Could not save ${what}.`, e);
      after = null;
    }
    levelBusy.current = false;
    if (!mounted.current) return;
    // Only Yes, less help can fail here (the others carry on unsaved): the offer stays, and says so, for another try.
    setChoiceFailed(!after);
    if (!after) return;
    setData((d) => d && { ...d, ...after });
    setFocusTo({ to: 'main' });
  };
  const gotIt = () =>
    settle(async () => {
      const s = await store.getSettings().catch(() => null);
      const last = s?.levelHistory.at(-1);
      // Not saved, the line shows again next time; it goes now either way.
      if (s && last?.why === 'raised' && !last.seen) {
        await store
          .saveSettings({ levelHistory: [...s.levelHistory.slice(0, -1), { ...last, seen: true }] })
          .catch((e: unknown) => console.warn('Could not save that the change of level was seen.', e));
      }
      return { raised: false };
    }, 'that the change of level was seen');
  // One step toward Independent from the level as read now (it may have changed in another tab); none possible, nothing changes.
  const lessHelp = () =>
    settle(async () => {
      const s = await store.getSettings();
      const to = oneLess(s.level);
      if (!to) return { level: s.level, offer: null };
      const saved = await store.saveSettings(withLevel(s, to, 'accepted_less', Date.now()));
      return { level: saved.level, offer: null };
    }, 'the level you chose');
  const keepLevel = () =>
    settle(async () => {
      await store.saveSettings({ lessDeclined: data.newest }).catch((e: unknown) => console.warn('Could not save that you kept the level.', e));
      return { offer: null };
    }, 'that you kept the level');

  const onConfirmKey = (id: string) => (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      keepIt(id);
    }
  };

  return (
    <section ref={sectionRef} className="mx-auto max-w-3xl px-4 py-10" style={sectionStyle}>
      {head}

      {data.raised ? (
        <div data-level-change="" className="mb-5 rounded p-4" style={CARD}>
          <p id={levelLineId} className="mb-3 text-sm">
            {RAISED_LINE}
          </p>
          <button type="button" aria-describedby={levelLineId} onClick={() => void gotIt()} className={`rounded px-4 py-2 ${FOCUS}`} style={SECONDARY}>
            Got it
          </button>
        </div>
      ) : (
        data.offer && (
          <div data-level-change="" className="mb-5 rounded p-4" style={CARD}>
            <p id={levelLineId} className="mb-3 text-sm">
              {OFFER_LESS_LINE}
            </p>
            <span className="flex flex-wrap gap-2">
              <button
                type="button"
                aria-describedby={levelLineId}
                onClick={() => void lessHelp()}
                className={`rounded px-4 py-2 ${FOCUS}`}
                style={SECONDARY}
              >
                Yes, less help
              </button>
              <button type="button" aria-describedby={levelLineId} onClick={() => void keepLevel()} className={`rounded px-4 py-2 ${FOCUS}`} style={SECONDARY}>
                Keep it as it is
              </button>
            </span>
            <p role="alert" className="mt-2 text-sm">
              {choiceFailed ? CHOICE_NOT_SAVED : ''}
            </p>
          </div>
        )
      )}

      {unfinished && (
        <button
          type="button"
          onClick={() => begin(() => onResume(unfinished.id))}
          disabled={starting}
          className={`mb-5 w-full rounded p-3 text-left ${FOCUS}`}
          style={{ ...CARD, borderColor: 'var(--accent)' }}
        >
          <span className="block font-semibold">Pick up where you left off</span>
          <span className="block text-sm" style={{ color: 'var(--muted)' }}>
            {unfinishedTitle}
          </span>
        </button>
      )}

      <div className={`grid gap-4 ${onTriage ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
        <div className="rounded p-4" style={CARD}>
          <p className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
            About ten minutes. Picked for where you are.
          </p>
          <button
            type="button"
            onClick={giveMe}
            disabled={starting}
            className={`rounded px-4 py-2 font-semibold disabled:opacity-50 ${FOCUS}`}
            style={PRIMARY}
          >
            Give me a scenario
          </button>
          {failedLine}
          {needsProvider && onChooseProvider && (
            <div className="mt-4 border-t pt-3" style={{ borderColor: 'var(--line)' }}>
              <p className="mb-2 text-sm">{NEEDS_PROVIDER_LINE}</p>
              <button
                type="button"
                onClick={onChooseProvider}
                className={`rounded px-4 py-2 ${FOCUS}`}
                style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
              >
                Choose a provider
              </button>
            </div>
          )}
        </div>
        {/* Not dimmed as a whole: its line must stay readable. The inactive button is muted instead. */}
        <div className="rounded p-4" style={CARD}>
          {onBringOwn && !needsProvider ? (
            <button
              type="button"
              onClick={async () => {
                if (busy.current) return;
                busy.current = true;
                setOwnFailed(false);
                const ok = await onBringOwn();
                busy.current = false;
                if (mounted.current && ok === false) setOwnFailed(true);
              }}
              disabled={starting}
              className={`rounded px-4 py-2 font-semibold disabled:opacity-50 ${FOCUS}`}
              style={PRIMARY}
            >
              Bring my own
            </button>
          ) : (
            <>
              <p className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
                {onBringOwn ? NEEDS_PROVIDER_OWN_LINE : 'In a later build'}
              </p>
              <button
                type="button"
                disabled
                className="rounded px-4 py-2 font-semibold"
                style={{ ...CARD, border: '1.5px dashed var(--line)', color: 'var(--muted)' }}
              >
                Bring my own
              </button>
            </>
          )}
          <p aria-live="polite" className="mt-2 text-sm">
            {ownFailed ? OWN_FAILED_LINE : ''}
          </p>
        </div>
        {onTriage && (
          <div className="rounded p-4" style={CARD}>
            <p className="mb-3 text-sm" style={{ color: 'var(--muted)' }}>
              {TRIAGE_DOOR_LINE}
            </p>
            <button
              type="button"
              onClick={async () => {
                if (busy.current) return;
                busy.current = true;
                setTriageFailed(false);
                setRemovedLine(null);
                // The last line goes at once; this press's is said under it once its answer is in.
                setOfflineAt(null);
                const ok = await onTriage();
                busy.current = false;
                if (mounted.current) setOfflineAt('door');
                if (mounted.current && ok === false) setTriageFailed(true);
              }}
              disabled={starting}
              className={`rounded px-4 py-2 font-semibold disabled:opacity-50 ${FOCUS}`}
              style={PRIMARY}
            >
              {TRIAGE_DOOR}
            </button>
            <p aria-live="polite" className="mt-2 text-sm">
              {triageFailed ? TRIAGE_FAILED : (removedLine ?? '')}
            </p>
            <OfflineLine show={offlineAt === 'door'} />
          </div>
        )}
      </div>
      {!catalog.allReviewed() && (
        <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
          {DRAFTS_LINE}
        </p>
      )}
      <p className="mt-3 text-sm" style={{ color: 'var(--muted)' }}>
        {US_PRACTICE_LINE}
      </p>

      {lookAlike && (
        <div className="mt-5 rounded p-4" style={CARD}>
          <h3 className="mb-1 font-semibold">{LOOK_ALIKE_HEADING}</h3>
          <p className="mb-3 text-sm">{lookAlikeLine(catalog.name(lookAlike.habit) ?? lookAlike.habit)}</p>
          <button
            type="button"
            onClick={() => go(lookAlike.plan)}
            disabled={starting}
            className={`rounded px-4 py-2 disabled:opacity-50 ${FOCUS}`}
            style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
          >
            Try the look-alike
          </button>
        </div>
      )}

      {onTriage && data.triages.length > 0 && (
        <>
          <h3 data-triages-heading="" tabIndex={-1} className={`mt-8 mb-2 text-lg font-semibold rounded ${FOCUS}`}>
            {YOUR_TRIAGES}
          </h3>
          <ul aria-label={YOUR_TRIAGES} className="grid gap-2">
            {data.triages.map((t) => (
              <li
                key={t.id}
                data-triage-row={t.id}
                className="rounded p-3"
                style={CARD}
                onKeyDown={
                  triageConfirming === t.id
                    ? (e: KeyboardEvent) => {
                        if (e.key !== 'Escape') return;
                        e.preventDefault();
                        keepTriage(t.id);
                      }
                    : undefined
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>{t.title}</span>
                  {triageConfirming !== t.id && (
                    <span className="flex flex-wrap items-center gap-2">
                      {onOpenTriage && (
                        <button
                          type="button"
                          aria-label={`${TRIAGE_CONTINUE} ${t.title}`}
                          onClick={async () => {
                            if (busy.current) return;
                            busy.current = true;
                            setTriageFailed(false);
                            setOfflineAt(null);
                            const ok = await onOpenTriage(t.id);
                            busy.current = false;
                            if (mounted.current) setOfflineAt(t.id);
                            if (mounted.current && ok === false) setTriageFailed(true);
                          }}
                          className={`rounded px-3 py-1 ${FOCUS}`}
                          style={SECONDARY}
                        >
                          {TRIAGE_CONTINUE}
                        </button>
                      )}
                      {t.exportable && onExportTriage && (
                        <button
                          type="button"
                          aria-label={`${TRIAGE_EXPORT} ${t.title}`}
                          onClick={() => void exportTriage(t.id)}
                          className={`rounded px-3 py-1 ${FOCUS}`}
                          style={SECONDARY}
                        >
                          {TRIAGE_EXPORT}
                        </button>
                      )}
                      {triageDeleteLine && (
                        <DeleteAsk
                          label={TRIAGE_DELETE}
                          name={`${TRIAGE_DELETE} ${t.title}`}
                          onAsk={() => void askTriageDelete(t.id, t.depthSessions, triageDeleteLine)}
                        />
                      )}
                    </span>
                  )}
                </div>
                <p aria-live="polite" className="text-sm">
                  {/* An export that failed; a Delete that could not ask (its words did not load). The confirm shows its own failure. */}
                  {[exportFailed === t.id ? EXPORT_FAILED : '', triageConfirming !== t.id && triageDeleteFailed === t.id ? DELETE_TRIAGE_FAILED : '']
                    .filter((x) => x !== '')
                    .join(' ')}
                </p>
                <OfflineLine show={offlineAt === t.id} className="mt-1 text-sm" />
                {triageConfirming === t.id && (
                  <DeleteConfirm
                    lineId={triageLineId}
                    failed={triageDeleteFailed === t.id}
                    onDelete={() => void confirmTriageDelete(t.id)}
                    onKeep={() => keepTriage(t.id)}
                    words={{ line: triageLine, confirm: DELETE_TRIAGE_CONFIRM, keep: KEEP_TRIAGE, failed: DELETE_TRIAGE_FAILED }}
                  />
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {data.own.length > 0 && (
        <>
          <h3 data-own-heading="" tabIndex={-1} className={`mt-8 mb-2 text-lg font-semibold rounded ${FOCUS}`}>
            {OWN_SCENARIOS_HEADING}
          </h3>
          <ul aria-label={OWN_SCENARIOS_HEADING} className="grid gap-2">
            {data.own.map((o) => (
              <li key={o.id} data-own-row={o.id} className="rounded p-3" style={CARD} onKeyDown={confirming === o.id ? onConfirmKey(o.id) : undefined}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>{o.title}</span>
                  {confirming !== o.id && (
                    <span className="flex flex-wrap items-center gap-2">
                      {o.resumeId && (
                        <button
                          type="button"
                          data-continue=""
                          aria-label={`${CONTINUE_OWN} ${o.title}`}
                          onClick={() => begin(() => onResume(o.resumeId!))}
                          disabled={starting}
                          className={`rounded px-3 py-1 disabled:opacity-50 ${FOCUS}`}
                          style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
                        >
                          {CONTINUE_OWN}
                        </button>
                      )}
                      {o.finished && onOpenOwn && (
                        <button
                          type="button"
                          data-open=""
                          aria-label={`Open ${o.title}`}
                          onClick={() => onOpenOwn(o.id)}
                          className={`rounded px-3 py-1 ${FOCUS}`}
                          style={{ border: '1px solid var(--line)', color: 'var(--accent)', background: 'var(--sheet)' }}
                        >
                          {OPEN_OWN}
                        </button>
                      )}
                      <DeleteAsk
                        onAsk={() => {
                          setDeleteFailed(null);
                          setConfirming(o.id);
                          setFocusTo({ to: 'keep', id: o.id });
                        }}
                      />
                    </span>
                  )}
                </div>
                {confirming === o.id && (
                  <DeleteConfirm lineId={deleteLineId} failed={deleteFailed === o.id} onDelete={() => void confirmDelete(o.id)} onKeep={() => keepIt(o.id)} />
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {onOpenSession && (
        // Read again whenever Home is (`reread`) and after a delete here.
        <PastSessions
          key={`${reread}:${deletes}`}
          store={store}
          catalog={catalog}
          onOpen={onOpenSession}
          focusOn={focusOn?.to === 'past' ? focusOn.id : undefined}
        />
      )}

      <h3 className="mt-8 mb-2 text-lg font-semibold">Habits you've practiced</h3>
      {/* With the map offered, each chip opens it at that habit (Q11). */}
      <HabitChips label="Habits you've practiced" chips={chipsFor(practiced)} onOpen={onOpenMap} />
      {met.length > 0 && (
        <>
          <h4 className="mt-4 mb-2 text-sm font-semibold" style={{ color: 'var(--muted)' }}>
            Habits you've met
          </h4>
          <HabitChips quiet label="Habits you've met" chips={chipsFor(met)} onOpen={onOpenMap} />
        </>
      )}
      <p className="mt-2 text-sm" style={{ color: 'var(--muted)' }}>
        {countsLine(mapped)}
      </p>
      {onOpenMap && (
        <button
          type="button"
          data-see-map=""
          onClick={() => onOpenMap()}
          className={`mt-2 rounded text-sm font-semibold underline underline-offset-2 ${FOCUS}`}
          style={{ color: 'var(--accent)', background: 'var(--sheet)' }}
        >
          {SEE_MAP}
        </button>
      )}
      {onExplain && (
        <p className="mt-6">
          <button
            type="button"
            data-how-built=""
            onClick={() => onExplain()}
            className={`rounded text-sm font-semibold underline underline-offset-2 ${FOCUS}`}
            style={{ color: 'var(--accent)', background: 'var(--sheet)' }}
          >
            {HOW_BUILT_LINK}
          </button>
        </p>
      )}
    </section>
  );
}
