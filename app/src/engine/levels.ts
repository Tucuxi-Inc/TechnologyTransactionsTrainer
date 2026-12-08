import { ADJUST } from '@/config/thresholds';
import type { Content } from '@/content/load';
import type { Level, Scenario } from '@/content/schema';
import { helpCounted, practised } from '@/engine/progress';
import type { SessionState } from '@/engine/session';
import type { LevelEvent, Settings, Store } from '@/store/db';

/** The levels from the most help to the least. */
const ORDER: readonly Level[] = ['guided', 'supported', 'independent'];

export type Adjustment = { kind: 'raise'; to: Level } | { kind: 'offer_less'; to: Level };

/**
 * The points of a finished session that count toward adjustment: those with an outcome. A point with none (never opened, or
 * moved past after "could not assess") counts toward neither a raise nor an offer. Only the outcome, the help and the drifted
 * follow-ups are read, so a session stored before M2, and a point where less was the call (it closes with one of the same
 * three outcomes), count by their outcomes alone, as the habit map counts them.
 */
function counted(session: Pick<SessionState, 'points'>): Pick<SessionState['points'][number], 'outcome' | 'help' | 'drifted'>[] {
  return (session.points ?? []).filter((p) => p.outcome !== null && p.outcome !== undefined).map((p) => ({ outcome: p.outcome, help: helpCounted(p), drifted: p.drifted }));
}

/** More than `ADJUST.shownShare` of the session's counted points were shown. A session with none counted is not. */
function leanedOnShown(session: Pick<SessionState, 'points'>): boolean {
  const points = counted(session);
  return points.length > 0 && points.filter((p) => p.outcome === 'shown').length > ADJUST.shownShare * points.length;
}

/** Every counted point of the session was practised (unaided, or one nudge). A session with none counted is not. */
function neededLittle(session: Pick<SessionState, 'points'>): boolean {
  const points = counted(session);
  return points.length > 0 && points.every((p) => practised(p));
}

/**
 * What the last sessions call for (PRD §6.5). Only the finished sessions newer than the last change of level count (the window
 * restarts at each change, whatever its reason), and of those the newest `ADJUST.sessionsRunning`, which must all exist.
 * A raise is one step toward Guided when each leaned on being shown; an offer is one step toward Independent when each needed
 * little help, and is not made again while the newest of them is the session it was declined at.
 */
export function adjustment(finished: SessionState[], s: Pick<Settings, 'level' | 'levelHistory' | 'lessDeclined'>): Adjustment | null {
  const last = s.levelHistory.at(-1);
  const since = (last ? finished.filter((x) => x.updatedAt > last.at) : [...finished]).sort((a, b) => a.updatedAt - b.updatedAt);
  const run = since.slice(-ADJUST.sessionsRunning);
  if (run.length < ADJUST.sessionsRunning) return null;
  const at = ORDER.indexOf(s.level);
  if (run.every(leanedOnShown)) return at > 0 ? { kind: 'raise', to: ORDER[at - 1] } : null;
  if (run.every(neededLittle)) {
    const to = oneLess(s.level);
    if (!to || s.lessDeclined === run.at(-1)!.id) return null;
    return { kind: 'offer_less', to };
  }
  return null;
}

/** One step toward Independent from `level`; null at Independent (or for a level not known). */
export function oneLess(level: Level): Level | null {
  const at = ORDER.indexOf(level);
  return at < 0 || at >= ORDER.length - 1 ? null : ORDER[at + 1];
}

/**
 * Deletes a scenario (store.deleteScenario, which throws as before), keeping a declined offer of less help declined. When the
 * session the offer was declined at is one of the scenario's, the decline moves to the newest finished session that remains
 * and had finished by then, so the offer is still not made again until another session finishes; with none, nothing is
 * declined (any session after it finished after the decline). A decline that could not be moved is warned of; the delete stands.
 */
export async function deleteKeepingDecline(
  store: Pick<Store, 'deleteScenario' | 'getSettings' | 'saveSettings' | 'finishedSessions'>,
  scenarioId: string,
): Promise<void> {
  await removeKeepingDecline(store, async () => new Set([scenarioId]), () => store.deleteScenario(scenarioId));
}

/**
 * Deletes a triage (store.deleteTriage, which throws as before, and takes the scenarios its issues went into depth on with their
 * sessions), keeping a declined offer of less help declined as `deleteKeepingDecline` does: when the session it was declined at is on
 * one of those scenarios, the decline moves to the newest finished session that remains and had finished by then; with none, nothing
 * is declined.
 */
export async function deleteTriageKeepingDecline(
  store: Pick<Store, 'getTriage' | 'deleteTriage' | 'getSettings' | 'saveSettings' | 'finishedSessions'>,
  triageId: string,
): Promise<void> {
  await removeKeepingDecline(store, async () => depthScenarioIds(await store.getTriage<unknown>(triageId)), () => store.deleteTriage(triageId));
}

/** The scenario ids a triage record's issues went into depth on, read as the store's delete reads them (a record it cannot read: none). */
function depthScenarioIds(raw: unknown): Set<string> {
  const ids = new Set<string>();
  const issues = (raw as { issues?: unknown } | undefined)?.issues;
  if (!Array.isArray(issues)) return ids;
  for (const issue of issues as { depth?: { scenarioId?: unknown } | null }[]) {
    const sc = issue?.depth?.scenarioId;
    if (typeof sc === 'string') ids.add(sc);
  }
  return ids;
}

/**
 * The rule both deletes share: `remove` takes the scenarios `going` names with their sessions; a decline made at one of those sessions
 * moves to the newest finished session that remains and had finished by then (none: nothing is declined). A failure to read before
 * the delete is warned of and leaves the decline alone; `remove` throws as it does; a decline that could not be moved is warned of.
 */
async function removeKeepingDecline(
  store: Pick<Store, 'getSettings' | 'saveSettings' | 'finishedSessions'>,
  going: () => Promise<ReadonlySet<string>>,
  remove: () => Promise<void>,
): Promise<void> {
  let moveTo: string | null | undefined;
  try {
    const s = await store.getSettings();
    const done = s.lessDeclined === null ? [] : await store.finishedSessions<SessionState>();
    const declined = done.find((x) => x.id === s.lessDeclined);
    const gone = declined ? await going() : new Set<string>();
    if (declined && gone.has(declined.scenarioId)) {
      const before = done.filter((x) => !gone.has(x.scenarioId) && x.updatedAt <= declined.updatedAt);
      moveTo = before.reduce<SessionState | null>((n, x) => (!n || x.updatedAt >= n.updatedAt ? x : n), null)?.id ?? null;
    }
  } catch (e) {
    console.warn('Could not read the declined offer of less help before deleting.', e);
  }
  await remove();
  if (moveTo !== undefined) {
    await store.saveSettings({ lessDeclined: moveTo }).catch((e: unknown) => console.warn('Could not keep the declined offer of less help.', e));
  }
}

/** The level set to `to`, with the change recorded and its reason. A raise is not yet seen; the learner made every other change. */
export function withLevel(s: Settings, to: Level, why: LevelEvent['why'], now: number): Pick<Settings, 'level' | 'levelHistory'> {
  return { level: to, levelHistory: [...s.levelHistory, { at: now, from: s.level, to, why, seen: why !== 'raised' }] };
}

/**
 * Whether legal terms are glossed: the learner's own choice when they have made one (Settings), and otherwise the
 * level's default, on where there is more help (Guided, Supported) and off at Independent.
 */
export function glossaryOn(s: Pick<Settings, 'glossaryChoice'>, level: Level): boolean {
  if (s.glossaryChoice !== null) return s.glossaryChoice;
  return level === 'guided' || level === 'supported';
}

export interface GlossTerm {
  term: string;
  meaning: string;
}

/**
 * The terms a scenario's screens may gloss: every glossary entry of the scenario's topic cards, in the cards' order,
 * one entry per term (the first card to define it wins, the case of the letters aside), longest term first so that a
 * longer term is matched before a shorter one inside it. A topic id that names no loaded topic card adds nothing.
 */
export function glossTerms(content: Pick<Content, 'card'>, s: Pick<Scenario, 'topics'>): GlossTerm[] {
  const out: GlossTerm[] = [];
  const have = new Set<string>();
  for (const id of s.topics) {
    let card;
    try {
      card = content.card(id);
    } catch {
      continue;
    }
    if (card.kind !== 'topic') continue;
    for (const g of card.glossary) {
      const term = g.term.trim();
      const meaning = g.meaning.trim();
      const key = term.toLowerCase();
      if (term === '' || meaning === '' || have.has(key)) continue;
      have.add(key);
      out.push({ term, meaning });
    }
  }
  // A stable sort: terms of one length keep the cards' order.
  return out.sort((a, b) => b.term.length - a.term.length);
}
