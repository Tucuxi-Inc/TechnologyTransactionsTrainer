import { openDB } from 'idb';
import { z } from 'zod';
import type { CardCopy } from '@/content/catalog';
import { LevelSchema, type Level } from '@/content/schema';
import { forgetKeys } from './keys';

export type ThemeName = 'dawn' | 'lamplight';
export type StartingPoint = 'student' | 'new_lawyer' | 'practising' | 'not_lawyer';

export interface LevelEvent {
  at: number;
  from: Level;
  to: Level;
  why: 'chosen' | 'raised' | 'accepted_less';
  seen: boolean;
}

/** An agreement to the terms, as stored since M4 Task 7. */
export interface TermsAgreement {
  version: string;
  at: string;
}

/** The version of the terms a stored agreement is to, whichever form it was stored in; null when there is none. */
export function agreedVersion(stored: Settings['termsAccepted'] | undefined): string | null {
  if (typeof stored === 'string') return stored;
  if (stored && typeof stored === 'object' && typeof stored.version === 'string') return stored.version;
  return null;
}

export interface Settings {
  version: 1;
  /** null: no look chosen yet, so the look follows the system. A stored name is always a choice. */
  theme: ThemeName | null;
  level: Level;
  startingPoint: StartingPoint | null;
  provider: 'anthropic' | 'ollama' | 'openai' | null;
  model: string | null;
  /**
   * The terms agreed to on this device: the version, and when (an ISO date-time). A bare version string is an agreement stored
   * before the date was kept (M4 Task 7): it still counts for its version. null: none.
   */
  termsAccepted: TermsAgreement | string | null;
  glossary: boolean;
  /** null: the glossary follows the level. */
  glossaryChoice: boolean | null;
  coachSeen: string[];
  sampleDone: boolean;
  levelHistory: LevelEvent[];
  /** Id of the newest finished session when an offer of less help was declined. */
  lessDeclined: string | null;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  theme: null,
  level: 'guided',
  startingPoint: null,
  provider: null,
  model: null,
  termsAccepted: null,
  glossary: false,
  glossaryChoice: null,
  coachSeen: [],
  sampleDone: false,
  levelHistory: [],
  lessDeclined: null,
};

export interface ExportFile {
  app: 'technology-transactions-trainer';
  version: 2;
  exportedAt: string;
  settings: Settings;
  sessions: unknown[];
  habits: unknown[];
  scenarios: unknown[];
  /**
   * Whole triage records (draft triage), hidden reading included: the full export is the learner's backup of their own device. Written
   * only when there are any, so a device with none exports the file it always has; an import reads a file without it as [].
   */
  triages?: unknown[];
}

/**
 * A save refused because the scenario it requires is no longer in the store (ruling T26-k): it was deleted, perhaps in
 * another tab. Nothing was written.
 */
export class ScenarioGone extends Error {
  readonly scenarioId: string;
  constructor(scenarioId: string) {
    super(`The scenario ${scenarioId} is no longer in this browser, so nothing more is saved for it.`);
    this.name = 'ScenarioGone';
    this.scenarioId = scenarioId;
  }
}

/** `requireScenario`: the save is refused (ScenarioGone), in the same transaction as the write, when that scenario is gone. */
export interface SaveOptions {
  requireScenario?: string;
}

export interface Store {
  persistent: boolean;
  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Settings>): Promise<Settings>;
  saveSession(s: { id: string; stage: string; updatedAt: number }, options?: SaveOptions): Promise<void>;
  getSession<T>(id: string): Promise<T | undefined>;
  /** Sessions whose stage is not 'done', newest first by updatedAt. */
  unfinishedSessions<T>(): Promise<T[]>;
  /** Sessions whose stage is 'done', oldest first by updatedAt. */
  finishedSessions<T>(): Promise<T[]>;
  saveScenario(s: { id: string }): Promise<void>;
  getScenario<T>(id: string): Promise<T | undefined>;
  allScenarios<T>(): Promise<T[]>;
  /**
   * Removes a scenario, every session on it (finished or not), and the quote of every habit evidence entry those
   * sessions left (set to ''; the entry, its outcome and its date stay, so the habit map does not move). One step: a
   * failure leaves all of it as it was. Refuses nothing by source.
   */
  deleteScenario(id: string): Promise<void>;
  getHabits<T>(): Promise<T[]>;
  saveHabits(h: { habit: string }[], options?: SaveOptions): Promise<void>;
  exportAll(): Promise<ExportFile>;
  importAll(file: unknown): Promise<void>;
  eraseAll(): Promise<void>;
  /**
   * Keeps a session's cards on the device beside it (ui/session/cardCopies.ts), replacing any copy kept before. The copies are
   * never in the export file; deleting the session's scenario, an import and erasing everything remove them. Nothing is written,
   * and false is returned, when the session is not in the store: it is looked for in the same transaction as the write, so a
   * delete, an import or an erase elsewhere lands before or after it (as a session's save requires its scenario, T26-k).
   */
  saveCardCopy(sessionId: string, cards: CardCopy[]): Promise<boolean>;
  /** The cards kept beside a session; undefined when none are. */
  getCardCopy(sessionId: string): Promise<CardCopy[] | undefined>;
  /**
   * Removes the cards kept beside a session, if any. No screen calls it since Q2 (the lead, 2026-11-27): a finished session keeps
   * its copy, which its finished view reads offline, reversing M2's Task 16 ruling that dropped a reviewed or written session's copy
   * when it finished. Copies go with an erase, an import, or the delete of their session's scenario.
   */
  deleteCardCopy(sessionId: string): Promise<void>;
  /** Keeps a triage (engine/triage/types.ts), replacing any with its id. */
  saveTriage(t: { id: string; updatedAt: number }): Promise<void>;
  getTriage<T>(id: string): Promise<T | undefined>;
  /** Every triage, newest first by updatedAt. */
  allTriages<T>(): Promise<T[]>;
  /**
   * Removes a triage, every scenario its issues went into depth on (`issues[].depth.scenarioId`), their sessions and those sessions' kept
   * cards, and blanks the quote of each habit evidence entry left by those sessions, on those scenarios, or on the triage itself
   * (`scenarioId` 'triage:<id>'). One step: a failure leaves all of it as it was.
   */
  deleteTriage(id: string): Promise<void>;
  /** Development builds: keeps `value` under `key` in the settings store, beside the one settings key (store/attempt-record.ts). */
  putDevRecord(key: string, value: unknown): Promise<void>;
  /** The development records whose key starts with `prefix`, by key. */
  devRecords(prefix: string): Promise<{ key: string; value: unknown }[]>;
}

const SettingsSchema = z.object({
  version: z.literal(1),
  theme: z.enum(['dawn', 'lamplight']).nullable().default(null),
  level: LevelSchema,
  startingPoint: z.enum(['student', 'new_lawyer', 'practising', 'not_lawyer']).nullable(),
  provider: z.enum(['anthropic', 'ollama', 'openai']).nullable(),
  model: z.string().nullable(),
  termsAccepted: z.union([z.string(), z.object({ version: z.string(), at: z.string() })]).nullable(),
  glossary: z.boolean(),
  glossaryChoice: z.boolean().nullable().default(null),
  coachSeen: z.array(z.string()),
  sampleDone: z.boolean(),
  levelHistory: z
    .array(
      z.object({
        at: z.number(),
        from: LevelSchema,
        to: LevelSchema,
        why: z.enum(['chosen', 'raised', 'accepted_less']),
        seen: z.boolean(),
      }),
    )
    .default([]),
  lessDeclined: z.string().nullable().default(null),
});

const SessionSchema = z.looseObject({ id: z.string(), stage: z.string(), updatedAt: z.number() });
const HabitSchema = z.looseObject({ habit: z.string() });
const ScenarioSchema = z.looseObject({ id: z.string() });
const TriageRecordSchema = z.looseObject({ id: z.string() });

const ExportSchema = z.object({
  app: z.literal('technology-transactions-trainer'),
  version: z.union([z.literal(1), z.literal(2)]),
  exportedAt: z.string(),
  settings: SettingsSchema,
  sessions: z.array(SessionSchema),
  habits: z.array(HabitSchema),
  scenarios: z.array(ScenarioSchema).default([]),
  triages: z.array(TriageRecordSchema).default([]),
});

type SessionRecord = { id: string; stage: string; updatedAt: number };
type HabitRecord = { habit: string };
type ScenarioRecord = { id: string };
type CopyRecord = { sessionId: string; cards: CardCopy[] };
type TriageRecord = { id: string; updatedAt?: unknown; issues?: unknown };

/** The raw storage underneath a Store: IndexedDB, or memory when that is unavailable. */
interface Backend {
  persistent: boolean;
  getSettings(): Promise<Settings | undefined>;
  putSettings(s: Settings): Promise<void>;
  getSession(id: string): Promise<SessionRecord | undefined>;
  allSessions(): Promise<SessionRecord[]>;
  putSession(s: SessionRecord, requireScenario?: string): Promise<void>;
  allHabits(): Promise<HabitRecord[]>;
  putHabits(h: HabitRecord[], requireScenario?: string): Promise<void>;
  getScenario(id: string): Promise<ScenarioRecord | undefined>;
  allScenarios(): Promise<ScenarioRecord[]>;
  putScenario(s: ScenarioRecord): Promise<void>;
  getCardCopy(sessionId: string): Promise<CopyRecord | undefined>;
  /** Writes the copy only when its session is in the store, checked in the same transaction; false when it is not. */
  putCardCopy(c: CopyRecord): Promise<boolean>;
  deleteCardCopy(sessionId: string): Promise<void>;
  putDevRecord(key: string, value: unknown): Promise<void>;
  devRecords(prefix: string): Promise<{ key: string; value: unknown }[]>;
  /** deleteScenario, in one atomic step. */
  deleteScenario(id: string): Promise<void>;
  getTriage(id: string): Promise<TriageRecord | undefined>;
  allTriages(): Promise<TriageRecord[]>;
  putTriage(t: TriageRecord): Promise<void>;
  /** deleteTriage, in one atomic step. */
  deleteTriage(id: string): Promise<void>;
  /** Replace everything in one atomic step. */
  replaceAll(data: {
    settings: Settings | null;
    sessions: SessionRecord[];
    habits: HabitRecord[];
    scenarios: ScenarioRecord[];
    triages: TriageRecord[];
  }): Promise<void>;
}

const SETTINGS_KEY = 'main';

type EvidenceRecord = { sessionId?: unknown; scenarioId?: unknown; quote?: unknown };

/** The ids of the sessions on scenario `id`. */
const sessionsOn = (sessions: SessionRecord[], id: string): Set<string> =>
  new Set(sessions.filter((s) => (s as SessionRecord & { scenarioId?: unknown }).scenarioId === id).map((s) => s.id));

/** The ids of the sessions on any of the scenarios `ids`. */
const sessionsOnAny = (sessions: SessionRecord[], ids: Set<string>): Set<string> =>
  new Set(sessions.filter((s) => ids.has((s as SessionRecord & { scenarioId?: unknown }).scenarioId as string)).map((s) => s.id));

/** The scenario ids a triage's issues went into depth on. */
function depthScenarios(t: TriageRecord | undefined): Set<string> {
  const ids = new Set<string>();
  if (!t || !Array.isArray(t.issues)) return ids;
  for (const issue of t.issues as { depth?: { scenarioId?: unknown } | null }[]) {
    const sc = issue?.depth?.scenarioId;
    if (typeof sc === 'string') ids.add(sc);
  }
  return ids;
}

/** The scenarioId a triage's own habit evidence carries (evidence from the sort itself, not a depth session). */
export const triageScenarioId = (id: string): string => `triage:${id}`;

/**
 * The habit record with the quote of each evidence entry left by `gone` sessions (or on a scenario in `ids`) set to '';
 * null when it has none to blank. Nothing else in the record changes.
 */
/**
 * A habit record a triage's pruning left with no evidence (`emptied`, engine/progress.ts; Task 21's second wave): kept in the store
 * and in the export, and read by `getHabits` as no record, so the habit is not met again. One that holds evidence again, or a
 * taught-back one, reads as ever.
 */
function emptied(h: HabitRecord): boolean {
  const r = h as HabitRecord & { emptied?: unknown; evidence?: unknown; state?: unknown };
  return r.emptied === true && Array.isArray(r.evidence) && r.evidence.length === 0 && r.state !== 'taught_back';
}

function withoutQuotes(h: HabitRecord, gone: Set<string>, ids: Set<string>): HabitRecord | null {
  const evidence = (h as HabitRecord & { evidence?: unknown }).evidence;
  if (!Array.isArray(evidence)) return null;
  const left = (e: EvidenceRecord) =>
    (typeof e.sessionId === 'string' && gone.has(e.sessionId)) || (typeof e.scenarioId === 'string' && ids.has(e.scenarioId));
  if (!evidence.some((e: EvidenceRecord) => left(e) && e.quote !== '')) return null;
  return { ...h, evidence: evidence.map((e: EvidenceRecord) => (left(e) ? { ...e, quote: '' } : e)) } as HabitRecord;
}

async function idbBackend(onBlocked?: () => void): Promise<Backend> {
  const db = await openDB('ttt', 4, {
    // An older version is open in another tab and has not let go: the screen asks the learner to close it (M10).
    blocked: () => onBlocked?.(),
    // Another tab opens a newer version: this connection closes, so that open is not stalled behind it.
    blocking: () => db.close(),
    upgrade(d, oldVersion) {
      if (oldVersion < 1) {
        d.createObjectStore('settings');
        d.createObjectStore('sessions', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
        d.createObjectStore('habits', { keyPath: 'habit' });
      }
      if (oldVersion < 2) d.createObjectStore('scenarios', { keyPath: 'id' });
      // A session's cards kept beside it, by session id: never exported.
      if (oldVersion < 3) d.createObjectStore('cardCopies', { keyPath: 'sessionId' });
      // Draft triages (engine/triage/types.ts), by id: exported whole.
      if (oldVersion < 4) d.createObjectStore('triages', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
    },
  });
  return {
    persistent: true,
    getSettings: () => db.get('settings', SETTINGS_KEY),
    putSettings: async (s) => {
      await db.put('settings', s, SETTINGS_KEY);
    },
    putDevRecord: async (key, value) => {
      await db.put('settings', value, key);
    },
    devRecords: async (prefix) => {
      const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
      const keys = await db.getAllKeys('settings', range);
      return Promise.all(keys.map(async (k) => ({ key: String(k), value: await db.get('settings', k) })));
    },
    getSession: (id) => db.get('sessions', id),
    allSessions: () => db.getAll('sessions'),
    putSession: async (s, requireScenario) => {
      if (requireScenario === undefined) {
        await db.put('sessions', s);
        return;
      }
      // The scenario is looked for in the same transaction as the write: a delete elsewhere lands before or after it.
      const tx = db.transaction(['sessions', 'scenarios'], 'readwrite');
      const done = tx.done;
      done.catch(() => {});
      if ((await tx.objectStore('scenarios').getKey(requireScenario)) === undefined) {
        tx.abort();
        throw new ScenarioGone(requireScenario);
      }
      await Promise.all([tx.objectStore('sessions').put(s), done]);
    },
    allHabits: () => db.getAll('habits'),
    putHabits: async (h, requireScenario) => {
      if (requireScenario === undefined) {
        const tx = db.transaction('habits', 'readwrite');
        await Promise.all([...h.map((x) => tx.store.put(x)), tx.done]);
        return;
      }
      const tx = db.transaction(['habits', 'scenarios'], 'readwrite');
      const done = tx.done;
      done.catch(() => {});
      if ((await tx.objectStore('scenarios').getKey(requireScenario)) === undefined) {
        tx.abort();
        throw new ScenarioGone(requireScenario);
      }
      await Promise.all([...h.map((x) => tx.objectStore('habits').put(x)), done]);
    },
    getScenario: (id) => db.get('scenarios', id),
    allScenarios: () => db.getAll('scenarios'),
    putScenario: async (s) => {
      await db.put('scenarios', s);
    },
    getCardCopy: (sessionId) => db.get('cardCopies', sessionId),
    putCardCopy: async (c) => {
      const tx = db.transaction(['sessions', 'cardCopies'], 'readwrite');
      const done = tx.done;
      done.catch(() => {});
      if ((await tx.objectStore('sessions').getKey(c.sessionId)) === undefined) {
        tx.abort();
        return false;
      }
      await Promise.all([tx.objectStore('cardCopies').put(c), done]);
      return true;
    },
    deleteCardCopy: async (sessionId) => {
      await db.delete('cardCopies', sessionId);
    },
    deleteScenario: async (id) => {
      // One transaction across the stores: if any step fails, it is aborted and nothing changes.
      const tx = db.transaction(['scenarios', 'sessions', 'habits', 'cardCopies'], 'readwrite');
      const done = tx.done;
      done.catch(() => {});
      try {
        const sessions = tx.objectStore('sessions');
        const habits = tx.objectStore('habits');
        const gone = sessionsOn(await sessions.getAll(), id);
        const records = await habits.getAll();
        const ops: Promise<unknown>[] = [];
        // Each request's own failure is the transaction's, reported once through `done`; an aborted one is not a second error.
        const op = (r: Promise<unknown>) => {
          r.catch(() => {});
          ops.push(r);
        };
        op(tx.objectStore('scenarios').delete(id));
        for (const k of gone) op(sessions.delete(k));
        for (const k of gone) op(tx.objectStore('cardCopies').delete(k));
        for (const h of records) {
          const next = withoutQuotes(h, gone, new Set([id]));
          if (next) op(habits.put(next));
        }
        await Promise.all([...ops, done]);
      } catch (e) {
        try {
          tx.abort();
        } catch {
          // already finished or aborted
        }
        throw e;
      }
    },
    getTriage: (id) => db.get('triages', id),
    allTriages: () => db.getAll('triages'),
    putTriage: async (t) => {
      await db.put('triages', t);
    },
    deleteTriage: async (id) => {
      // One transaction across the stores, as deleteScenario: if any step fails, it is aborted and nothing changes.
      const tx = db.transaction(['triages', 'scenarios', 'sessions', 'habits', 'cardCopies'], 'readwrite');
      const done = tx.done;
      done.catch(() => {});
      try {
        const sessions = tx.objectStore('sessions');
        const habits = tx.objectStore('habits');
        const scenarios = depthScenarios(await tx.objectStore('triages').get(id));
        const gone = sessionsOnAny(await sessions.getAll(), scenarios);
        const records = await habits.getAll();
        const ops: Promise<unknown>[] = [];
        const op = (r: Promise<unknown>) => {
          r.catch(() => {});
          ops.push(r);
        };
        op(tx.objectStore('triages').delete(id));
        for (const k of scenarios) op(tx.objectStore('scenarios').delete(k));
        for (const k of gone) op(sessions.delete(k));
        for (const k of gone) op(tx.objectStore('cardCopies').delete(k));
        const ids = new Set([...scenarios, triageScenarioId(id)]);
        for (const h of records) {
          const next = withoutQuotes(h, gone, ids);
          if (next) op(habits.put(next));
        }
        await Promise.all([...ops, done]);
      } catch (e) {
        try {
          tx.abort();
        } catch {
          // already finished or aborted
        }
        throw e;
      }
    },
    replaceAll: async ({ settings, sessions, habits, scenarios, triages }) => {
      // The kept cards go too: an import brings none (ui/session/cardCopies.ts rebuilds them), and erasing leaves none.
      const tx = db.transaction(['settings', 'sessions', 'habits', 'scenarios', 'cardCopies', 'triages'], 'readwrite');
      const ops: Promise<unknown>[] = [
        tx.objectStore('settings').clear(),
        tx.objectStore('sessions').clear(),
        tx.objectStore('habits').clear(),
        tx.objectStore('scenarios').clear(),
        tx.objectStore('cardCopies').clear(),
        tx.objectStore('triages').clear(),
      ];
      if (settings) ops.push(tx.objectStore('settings').put(settings, SETTINGS_KEY));
      for (const s of sessions) ops.push(tx.objectStore('sessions').put(s));
      for (const h of habits) ops.push(tx.objectStore('habits').put(h));
      for (const x of scenarios) ops.push(tx.objectStore('scenarios').put(x));
      for (const t of triages) ops.push(tx.objectStore('triages').put(t));
      await Promise.all([...ops, tx.done]);
    },
  };
}

function memoryBackend(): Backend {
  let settings: Settings | undefined;
  const sessions = new Map<string, SessionRecord>();
  const habits = new Map<string, HabitRecord>();
  const scenarios = new Map<string, ScenarioRecord>();
  const copies = new Map<string, CopyRecord>();
  const triages = new Map<string, TriageRecord>();
  const dev = new Map<string, unknown>();
  return {
    persistent: false,
    getCardCopy: async (sessionId) => {
      const c = copies.get(sessionId);
      return c ? structuredClone(c) : undefined;
    },
    putCardCopy: async (c) => {
      if (!sessions.has(c.sessionId)) return false;
      copies.set(c.sessionId, structuredClone(c));
      return true;
    },
    deleteCardCopy: async (sessionId) => {
      copies.delete(sessionId);
    },
    putDevRecord: async (key, value) => {
      dev.set(key, structuredClone(value));
    },
    devRecords: async (prefix) =>
      [...dev.entries()].filter(([k]) => k.startsWith(prefix)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => ({ key, value: structuredClone(value) })),
    getSettings: async () => (settings ? structuredClone(settings) : undefined),
    putSettings: async (s) => {
      settings = structuredClone(s);
    },
    getSession: async (id) => {
      const s = sessions.get(id);
      return s ? structuredClone(s) : undefined;
    },
    allSessions: async () => [...sessions.values()].map((s) => structuredClone(s)),
    putSession: async (s, requireScenario) => {
      if (requireScenario !== undefined && !scenarios.has(requireScenario)) throw new ScenarioGone(requireScenario);
      sessions.set(s.id, structuredClone(s));
    },
    allHabits: async () => [...habits.values()].map((h) => structuredClone(h)),
    putHabits: async (h, requireScenario) => {
      if (requireScenario !== undefined && !scenarios.has(requireScenario)) throw new ScenarioGone(requireScenario);
      for (const x of h) habits.set(x.habit, structuredClone(x));
    },
    getScenario: async (id) => {
      const s = scenarios.get(id);
      return s ? structuredClone(s) : undefined;
    },
    allScenarios: async () => [...scenarios.values()].map((s) => structuredClone(s)),
    putScenario: async (s) => {
      scenarios.set(s.id, structuredClone(s));
    },
    deleteScenario: async (id) => {
      // Everything is worked out before anything is changed, so a failure changes nothing.
      const gone = sessionsOn([...sessions.values()], id);
      const changed = [...habits.values()].flatMap((h) => {
        const next = withoutQuotes(h, gone, new Set([id]));
        return next ? [structuredClone(next)] : [];
      });
      scenarios.delete(id);
      for (const k of gone) sessions.delete(k);
      for (const k of gone) copies.delete(k);
      for (const h of changed) habits.set(h.habit, h);
    },
    getTriage: async (id) => {
      const t = triages.get(id);
      return t ? structuredClone(t) : undefined;
    },
    allTriages: async () => [...triages.values()].map((t) => structuredClone(t)),
    putTriage: async (t) => {
      triages.set(t.id, structuredClone(t));
    },
    deleteTriage: async (id) => {
      // Everything is worked out before anything is changed, so a failure changes nothing.
      const linked = depthScenarios(triages.get(id));
      const gone = sessionsOnAny([...sessions.values()], linked);
      const ids = new Set([...linked, triageScenarioId(id)]);
      const changed = [...habits.values()].flatMap((h) => {
        const next = withoutQuotes(h, gone, ids);
        return next ? [structuredClone(next)] : [];
      });
      triages.delete(id);
      for (const k of linked) scenarios.delete(k);
      for (const k of gone) sessions.delete(k);
      for (const k of gone) copies.delete(k);
      for (const h of changed) habits.set(h.habit, h);
    },
    replaceAll: async (data) => {
      settings = data.settings ? structuredClone(data.settings) : undefined;
      dev.clear();
      sessions.clear();
      habits.clear();
      scenarios.clear();
      copies.clear();
      triages.clear();
      for (const s of data.sessions) sessions.set(s.id, structuredClone(s));
      for (const h of data.habits) habits.set(h.habit, structuredClone(h));
      for (const x of data.scenarios) scenarios.set(x.id, structuredClone(x));
      for (const t of data.triages) triages.set(t.id, structuredClone(t));
    },
  };
}

/** The sentence an import of a newer version's export is refused with; Settings shows it as it is. */
export const NEWER_EXPORT = 'This file was made by a newer version of the app. Update the app to import it.';

/** The file as this app's export, or a throw saying why it is not one. Reads nothing and writes nothing. */
export function checkImport(file: unknown): ExportFile {
  const head = (typeof file === 'object' && file !== null ? file : {}) as Record<string, unknown>;
  if (head.app !== 'technology-transactions-trainer') {
    throw new Error('This file is not a Technology Transactions Trainer export.');
  }
  if (typeof head.version === 'number' && head.version > 2) {
    throw new Error(NEWER_EXPORT);
  }
  const parsed = ExportSchema.safeParse(file);
  if (!parsed.success) {
    throw new Error(`This file is not a Technology Transactions Trainer export that can be read: ${parsed.error.message}`);
  }
  return { ...parsed.data, version: 2 } as ExportFile;
}

function makeStore(b: Backend): Store {
  const getSettings = async (): Promise<Settings> => ({ ...DEFAULT_SETTINGS, ...(await b.getSettings()) });
  return {
    persistent: b.persistent,
    getSettings,
    async saveSettings(patch) {
      const next = SettingsSchema.parse({ ...(await getSettings()), ...patch });
      await b.putSettings(next);
      return next;
    },
    saveSession: (s, options) => b.putSession(s, options?.requireScenario),
    saveScenario: (s) => b.putScenario(s),
    async getScenario<T>(id: string) {
      return (await b.getScenario(id)) as T | undefined;
    },
    async allScenarios<T>() {
      return (await b.allScenarios()) as T[];
    },
    deleteScenario: (id) => b.deleteScenario(id),
    async finishedSessions<T>() {
      const done = (await b.allSessions()).filter((s) => s.stage === 'done');
      return done.sort((x, y) => x.updatedAt - y.updatedAt) as T[];
    },
    async getSession<T>(id: string) {
      return (await b.getSession(id)) as T | undefined;
    },
    async unfinishedSessions<T>() {
      const open = (await b.allSessions()).filter((s) => s.stage !== 'done');
      return open.sort((x, y) => y.updatedAt - x.updatedAt) as T[];
    },
    async getHabits<T>() {
      return (await b.allHabits()).filter((h) => !emptied(h)) as T[];
    },
    saveHabits: (h, options) => b.putHabits(h, options?.requireScenario),
    async exportAll() {
      const triages = await b.allTriages();
      return {
        app: 'technology-transactions-trainer',
        version: 2,
        exportedAt: new Date().toISOString(),
        settings: await getSettings(),
        sessions: await b.allSessions(),
        habits: await b.allHabits(),
        scenarios: await b.allScenarios(),
        // Only when there are any, so a file from a device with none is the file this app has always written.
        ...(triages.length > 0 ? { triages } : {}),
      };
    },
    async importAll(file) {
      const f = checkImport(file); // validate everything before touching storage
      await b.replaceAll({
        settings: f.settings,
        sessions: f.sessions as SessionRecord[],
        habits: f.habits as HabitRecord[],
        scenarios: f.scenarios as ScenarioRecord[],
        triages: (f.triages ?? []) as TriageRecord[],
      });
    },
    saveCardCopy: (sessionId, cards) => b.putCardCopy({ sessionId, cards }),
    async getCardCopy(sessionId) {
      return (await b.getCardCopy(sessionId))?.cards;
    },
    deleteCardCopy: (sessionId) => b.deleteCardCopy(sessionId),
    saveTriage: (t) => b.putTriage(t),
    async getTriage<T>(id: string) {
      return (await b.getTriage(id)) as T | undefined;
    },
    async allTriages<T>() {
      const all = await b.allTriages();
      const at = (t: TriageRecord) => (typeof t.updatedAt === 'number' ? t.updatedAt : 0);
      return all.sort((x, y) => at(y) - at(x)) as T[];
    },
    deleteTriage: (id) => b.deleteTriage(id),
    putDevRecord: (key, value) => b.putDevRecord(key, value),
    devRecords: (prefix) => b.devRecords(prefix),
    async eraseAll() {
      // Both are attempted, whichever fails: the stores are emptied, and the key forgotten (in the Mac app the Keychain's item is
      // removed). Then the first failure is reported, so Erase all never says it worked when part of it did not.
      let failure: { error: unknown } | null = null;
      try {
        await b.replaceAll({ settings: null, sessions: [], habits: [], scenarios: [], triages: [] });
      } catch (error) {
        failure = { error };
      }
      try {
        await forgetKeys();
      } catch (error) {
        failure ??= { error };
      }
      if (failure) throw failure.error;
    },
  };
}

/** `onBlocked`: the open waits on an older version held open in another tab; it completes once that tab closes. */
export async function openStore(onBlocked?: () => void): Promise<Store> {
  if (typeof indexedDB !== 'undefined') {
    try {
      return makeStore(await idbBackend(onBlocked));
    } catch {
      // fall through to memory
    }
  }
  return makeStore(memoryBackend());
}
