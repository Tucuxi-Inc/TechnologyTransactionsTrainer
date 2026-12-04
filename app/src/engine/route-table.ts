// Reflect's route table and the lead's notes, read from plain data (the session's state, its scenario, the content's words): a leaf
// that imports no provider code, so the finished view can draw them and its import-graph guard still holds. Moved unchanged out of
// engine/reflect.ts (which re-exports them) and, for `givenFacts`, out of engine/session.ts (which re-exports it too); `reliedOn` is
// read from its own leaf (engine/relied-on.ts).
import type { Content } from '@/content/load';
import type { Fact, Matters, QuestionWord, Scenario } from '@/content/schema';
import { reliedOn } from '@/engine/relied-on';
import type { SessionState } from '@/engine/session';

/**
 * A fact the colleague handed over without being asked, with the point's number as the learner counts it (1-based), or null for one
 * given before Advise (`giveBeforeAdvise`).
 */
export interface GivenFact {
  fact: Fact;
  point: number | null;
}

/**
 * The facts the colleague gave at a point because the learner had not asked for them, in the order of the points. Derived from
 * the points' `factGiven` mark, so a session stored before this existed shows them by the same rule; never written into
 * `asked`, which Frame's limit counts and Reflect reads as what was asked.
 */
export function givenFacts(state: Pick<SessionState, 'points' | 'adviseGiven'>, s: Pick<Scenario, 'points' | 'facts'>): GivenFact[] {
  const out: GivenFact[] = [];
  const add = (id: string, point: number | null) => {
    const fact = s.facts.find((f) => f.id === id);
    if (fact && !out.some((g) => g.fact.id === fact.id)) out.push({ fact, point });
  };
  state.points.forEach((p, i) => {
    const deciding = s.points[i]?.depth?.fact;
    // `gave` lists every fact handed over on the point; a point stored before it existed names its deciding fact by `factGiven` alone.
    for (const id of p.gave ?? (p.factGiven === true && deciding !== undefined ? [deciding] : [])) add(id, i + 1);
  });
  // Then the facts given before Advise (copy batch 2, B4), after every point's.
  for (const id of state.adviseGiven ?? []) add(id, null);
  return out;
}

export interface RouteRow {
  question: string;
  word: QuestionWord;
  asked: boolean;
  /** null: the learner's own question matched no fact, so the scenario cannot say. */
  matters: Matters | null;
  why: string;
  /**
   * The point (as the learner counts it) where the colleague gave this fact, or null when it was given before Advise, and who. Absent
   * when the colleague did not give it.
   */
  given?: { point: number | null; by: string };
  /**
   * The row's own fact, as the scenario holds it, when the learner neither asked for it nor was given it: the fact the question would
   * have uncovered (paid run 3, finding 4; copy batch 3, C1). Carried apart from `unseen`, so the line that says so is decided by which
   * fact this is, never by its place in the scenario's order (re-review N1). Absent on every other row.
   */
  uncovered?: string;
  /**
   * The other facts the row's `why` relies on (`reliedOn`, as a point's notices are read) that the learner never saw, as the scenario
   * holds them, in its order (copy batch 3, C2). Shown before the why with `uncovered`, so no hidden fact reaches the learner
   * unexplained. Never the row's own fact. Absent when there is none.
   */
  unseen?: string[];
}

/**
 * The lead's own notes on the statement a session's "do less" point uses, in his order and exactly as the content holds them:
 * found by the point's statement id in the content in use (`depthProse`), never copied into the scenario or the session, so
 * a later Reflect finds them the same way. None when the session has no "do less" point, or its statement has no notes, or
 * the content does not hold its words. Shown at Reflect only; nothing here goes to a model.
 */
export function expertNotes(s: Pick<Scenario, 'points'>, content: Pick<Content, 'depthProse'>): readonly string[] {
  for (const p of s.points) {
    if (p.depth === undefined) continue;
    const notes = content.depthProse?.(p.depth.statement)?.expertNote;
    if (notes !== undefined && notes.length > 0) return notes;
  }
  return [];
}

/** Reflect's cell for a fact the learner did not ask for in Frame and the colleague gave at a point; `{name}` is the colleague's name as the scenario holds it. */
export const GIVEN_AT_POINT_CELL = 'Not asked. {name} gave it at point {n}.'; // approved by the lead, 2026-11-24

/**
 * What the table's "You" cell says of a row: Asked; Not asked and where the colleague gave it; or Missed. `beforeAdvise`: the screen's
 * line for a fact given before Advise (copy batch 2, B5), with `{name}`. Required, so no line of the engine's own stands in for it.
 */
export function routeCell(row: RouteRow, beforeAdvise: string): string {
  if (row.asked) return 'Asked';
  // A fact given before Advise has no point: its line is the screen's (copy batch 2, B5), passed in, with the colleague's name put in.
  if (row.given?.point === null) return beforeAdvise.replace('{name}', () => row.given!.by);
  if (row.given) return GIVEN_AT_POINT_CELL.replace('{n}', String(row.given.point)).replace('{name}', () => row.given!.by);
  return 'Missed';
}

const ORDER: Matters[] = ['most', 'yes', 'no'];

/**
 * Every fact that matters ('most' first, then 'yes', each in the scenario's order), plus any
 * 'no' fact the learner asked about, each under its suggestion's wording; a fact no suggestion
 * asks about has no question to show, so it is left out. The learner's own questions that
 * matched no fact come last, in the order asked, with no verdict: the scenario holds nothing on
 * them. They have no question word, so they carry 'what'. The one question asked after Frame (`late`) is a question
 * asked like any other: it marks its fact asked, or, matching none, takes its row with the rest; but not a fact the
 * colleague had already given at a point, whose row stays "given".
 */
export function routeTable(state: SessionState, s: Scenario): RouteRow[] {
  const given = givenFacts(state, s);
  const givenIds = new Set(given.map((g) => g.fact.id));
  // A fact the colleague gave at a point wins over a later question on it: the give came first (a point gives no fact
  // already asked), so the row keeps "Not asked. {name} gave it at point {n}." (the lead's ruling, 2026-11-25).
  const askedFacts = new Set(
    state.asked
      .filter((a) => !(a.late === true && a.fact !== null && givenIds.has(a.fact)))
      .map((a) => a.fact)
      .filter((f): f is string => f !== null),
  );
  // Every fact the learner saw: asked for, at any stage, or given.
  const seen = new Set<string | null>([...state.asked.map((a) => a.fact), ...givenIds]);
  const rows: RouteRow[] = [];
  for (const level of ORDER) {
    for (const f of s.facts) {
      if (f.matters !== level) continue;
      const asked = askedFacts.has(f.id);
      // A fact given at a point is not asked (the learner did not ask) and is not left out as one that did not matter.
      const g = asked ? undefined : given.find((x) => x.fact.id === f.id);
      if (level === 'no' && !asked && !g) continue;
      const suggestion = s.suggestions.find((sg) => sg.fact === f.id);
      if (!suggestion) continue;
      // The facts the why rests on that the learner never saw: this row's own, by identity, and apart; then every other its why relies on,
      // in the scenario's order.
      const cited = new Set(reliedOn([f.why], s));
      const unseen = s.facts.filter((x) => x.id !== f.id && cited.has(x.id) && !seen.has(x.id)).map((x) => x.text);
      rows.push({
        question: suggestion.text, word: f.word, asked, matters: f.matters, why: f.why,
        ...(g ? { given: { point: g.point, by: s.ask.name } } : {}),
        ...(seen.has(f.id) ? {} : { uncovered: f.text }),
        ...(unseen.length > 0 ? { unseen } : {}),
      });
    }
  }
  for (const a of state.asked) {
    if (a.fact === null) rows.push({ question: a.question, word: 'what', asked: true, matters: null, why: '' });
  }
  return rows;
}
