// Reflect's "did it matter" cell names no fact the learner never saw without the fact itself (paid run 3, finding 4; the principle of
// ruling R-T20-1): each row carries the row's own fact when the learner missed it (`uncovered`, copy batch 3's C1), apart from the other
// facts its why rests on that the learner neither asked for nor was given (`unseen`, C2). Made-up content on the frozen test scenario only.
import { describe, expect, test } from 'vitest';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { routeTable } from '@/engine/reflect';
import { startSession, type Asked, type SessionState } from '@/engine/session';

/**
 * The written Friday scenario with the why fact's why citing the how fact by its own figure ("4%"), which comes after it in the
 * scenario's order; and the how fact's why citing the who fact, which comes before it (re-review N1).
 */
function citing(): Scenario {
  const base = writtenScenario('g-unseen');
  const who = base.facts.find((f) => f.id === 'f-who')!.text;
  expect(who).toContain('support takes the first call from Northwind');
  return ScenarioSchema.parse({
    ...base,
    facts: base.facts.map((f) =>
      f.id === 'f-why'
        ? { ...f, why: 'Slipping costs the quarter, and the deal is 4% of its target.' }
        : f.id === 'f-how'
          ? { ...f, why: 'The size weighs most because support takes the first call from Northwind.' }
          : f),
  });
}
const sc = citing();
const factOf = (id: string) => sc.facts.find((f) => f.id === id)!;
const asked = (id: string): Asked => ({ question: `About ${id}?`, fact: id, reply: factOf(id).text });
const reflecting = (ask: Asked[], patch: Partial<SessionState> = {}): SessionState => ({ ...startSession(sc, 'guided', 1, 'sess'), stage: 'reflect', asked: ask, ...patch });
const rowOf = (st: SessionState, id: string) => routeTable(st, sc).find((r) => r.question === sc.suggestions.find((g) => g.fact === id)!.text)!;

describe('a Reflect row carries the facts its why rests on that the learner never saw', () => {
  test('a missed row: the fact the question would have uncovered, apart; then any other its why cites', () => {
    const row = rowOf(reflecting([]), 'f-why');
    expect(row.asked).toBe(false);
    expect(row.uncovered).toBe(factOf('f-why').text);
    expect(row.unseen).toEqual([factOf('f-how').text]);
    // A missed row whose why cites nothing else: its own fact alone.
    expect(rowOf(reflecting([]), 'f-who')).toMatchObject({ uncovered: factOf('f-who').text });
    expect(rowOf(reflecting([]), 'f-who').unseen).toBeUndefined();
  });

  test('the row\'s own fact is decided by identity: a cited fact earlier in the scenario\'s order is never taken for it (re-review N1)', () => {
    expect(sc.facts.findIndex((f) => f.id === 'f-who')).toBeLessThan(sc.facts.findIndex((f) => f.id === 'f-how'));
    const row = rowOf(reflecting([]), 'f-how');
    expect(row.uncovered).toBe(factOf('f-how').text);
    expect(row.unseen).toEqual([factOf('f-who').text]);
  });

  test('an asked row whose why cites a fact the learner never saw: that fact alone; asked too, none', () => {
    const row = rowOf(reflecting([asked('f-why')]), 'f-why');
    expect(row.uncovered).toBeUndefined();
    expect(row.unseen).toEqual([factOf('f-how').text]);
    expect(rowOf(reflecting([asked('f-why'), asked('f-how')]), 'f-why').unseen).toBeUndefined();
  });

  test('a fact the colleague gave counts as seen, at a point or before Advise', () => {
    const st = reflecting([asked('f-why')]);
    const atPoint = { ...st, points: st.points.map((p, i) => (i === 0 ? { ...p, gave: ['f-how'] } : p)) };
    expect(rowOf(atPoint, 'f-why').unseen).toBeUndefined();
    expect(rowOf(atPoint, 'f-how')).toMatchObject({ given: { point: 1 } });
    expect(rowOf(atPoint, 'f-how').uncovered).toBeUndefined();
    expect(rowOf(reflecting([asked('f-why')], { adviseGiven: ['f-how'] }), 'f-why').unseen).toBeUndefined();
  });

  test('a session that asked every fact has no row with anything unseen', () => {
    const all = reflecting(sc.facts.map((f) => asked(f.id)));
    expect(routeTable(all, sc).every((r) => r.unseen === undefined && r.uncovered === undefined)).toBe(true);
  });
});
