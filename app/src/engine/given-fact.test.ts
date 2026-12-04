import { describe, expect, test } from 'vitest';
import { GIVEN_BEFORE_ADVISE_CELL as BEFORE } from '@/ui/copy-batch-2';
import { givenAtFirstPoint, lessScenario } from '@/engine/fixtures/less-scenario';
import { GIVEN_AT_POINT_CELL, routeCell, routeTable } from '@/engine/reflect';
import { submitDraft } from '@/engine/advise';
import { resumeSession } from '@/engine/analyse';
import { givenFacts, type SessionState } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';

// A fact the colleague handed over at a "do less" point (made-up content on the frozen test scenario).
const sc = lessScenario('f-who', 'Dana Reyes');
const WHO = sc.facts.find((f) => f.id === 'f-who')!;
const askedWho = { question: 'Which of our vendors sits behind this?', fact: 'f-who', reply: WHO.text };

describe('givenFacts', () => {
  test('lists each fact the colleague gave at a point, with the point as the learner counts it, and nothing else', () => {
    const st = givenAtFirstPoint(sc);
    expect(givenFacts(st, sc)).toEqual([{ fact: WHO, point: 1 }]);
    // A mark on a point whose statement turns on no fact lists nothing.
    const later = { ...st, points: st.points.map((p, i) => (i === 2 ? { ...p, factGiven: true as const } : p)) };
    expect(givenFacts(later, sc).map((g) => g.point)).toEqual([1]);
    // No mark, no fact.
    expect(givenFacts({ ...st, points: st.points.map((p) => ({ ...p, factGiven: undefined })) }, sc)).toEqual([]);
    // Not the learner's own questions: the helper never reads `asked`.
    const withAsked: SessionState = { ...givenAtFirstPoint(sc), asked: [askedWho] };
    expect(givenFacts(withAsked, sc)).toEqual([{ fact: WHO, point: 1 }]);
  });

  test('a session stored before this build, which holds the mark, shows the fact by the same rule after a reload', () => {
    const stored = JSON.parse(JSON.stringify(givenAtFirstPoint(sc))) as SessionState;
    expect(givenFacts(resumeSession(stored), sc)).toEqual([{ fact: WHO, point: 1 }]);
  });
});

describe('Reflect says it was not asked and by whom and where it was given', () => {
  const rowOf = (st: SessionState, scen = sc) => routeTable(st, scen).find((r) => r.word === 'who')!;

  test.each([
    ['a two-word name', 'Dana Reyes'],
    ['a one-word name', 'Dana'],
  ])('with %s', (_n, name) => {
    const scen = lessScenario('f-who', name);
    const row = rowOf(givenAtFirstPoint(scen), scen);
    expect(row.asked).toBe(false);
    expect(routeCell(row, BEFORE)).toBe(`Not asked. ${name} gave it at point 1.`);
    expect(GIVEN_AT_POINT_CELL).toBe('Not asked. {name} gave it at point {n}.');
  });

  test('a fact the learner asked is Asked, and one neither asked nor given is Missed', () => {
    expect(routeCell(rowOf({ ...givenAtFirstPoint(sc), asked: [askedWho] }), BEFORE)).toBe('Asked');
    const none = { ...givenAtFirstPoint(sc), points: givenAtFirstPoint(sc).points.map((p) => ({ ...p, factGiven: undefined })) };
    expect(routeCell(rowOf(none), BEFORE)).toBe('Missed');
  });

  test('a fact given at a point is not counted among the questions asked', () => {
    const st = givenAtFirstPoint(sc);
    expect(st.asked).toEqual([]);
    expect(routeTable(st, sc).filter((r) => r.asked)).toEqual([]);
  });
});

describe('the Advise note’s writer is told a fact given at a point', () => {
  const inAdvise = (st: SessionState): SessionState => ({ ...st, stage: 'advise' });
  const other = sc.facts.find((f) => f.id === 'f-where')!;

  test('as it is told a fact the learner found in Frame, and not the facts nobody had', async () => {
    const p = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'n' } }]);
    await submitDraft(inAdvise(givenAtFirstPoint(sc)), sc, 'my draft', p, 10);
    expect(p.calls[0].user).toContain(WHO.text.slice(0, 40));
    expect(p.calls[0].user).not.toContain(other.text.slice(0, 40));
    // The same fact asked in Frame is told once, in the same form.
    const q = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'n' } }]);
    await submitDraft(inAdvise({ ...givenAtFirstPoint(sc), asked: [askedWho] }), sc, 'my draft', q, 10);
    expect(q.calls[0].user).toBe(p.calls[0].user);
  });
});
