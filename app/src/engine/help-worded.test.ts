// A follow-up said after "I'm not sure" or a help button on a written point is worded on the deal (paid run 3, finding 3): the
// card's smaller step is general ("How many months of cash…" in a deal about a vendor's leverage), so on a written scenario it is the
// substance of a worded line, and stays only where the wording fails. Made-up content on the frozen test scenario only.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { openPoint, pressHelp, pressUnsure, pressWorded, submitAnswer, UNSURE_TEXT, wordsHelp } from '@/engine/analyse';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider } from '@/provider/types';

const content = testContent();
const written = writtenScenario('g-help');
const seed = content.scenario('friday-signature');
const at = (sc: Scenario): SessionState => {
  const c = content.withScenarios(sc.source === 'seed' ? [] : [sc]);
  return openPoint(toAnalyse(startSession(sc, 'guided', 1, 'sess'), 2), c, 3);
};
const cOf = (sc: Scenario) => content.withScenarios(sc.source === 'seed' ? [] : [sc]);
const crit = (sc: Scenario, i = 0) => content.habit(sc.points[i].habit).criteria.find((x) => x.id === sc.points[i].target)!;
const followUps = (p: ScriptedProvider) => p.calls.filter((x) => x.purpose === 'follow_up');
const WORDED = 'What does Dana lose if Friday slips by a week?';
const worded: ScriptEntry = { purpose: 'follow_up', reply: WORDED };

describe('a written point words the follow-up after "I\'m not sure" or a help button', () => {
  test('only on a written scenario, on a point in full', () => {
    expect(wordsHelp(written, written.points[0])).toBe(true);
    expect(wordsHelp(seed, seed.points[0])).toBe(false);
    expect(wordsHelp({ source: 'own' }, written.points[0])).toBe(false);
    expect(wordsHelp(written, { depth: { level: 'lightly' } as never })).toBe(false);
  });

  test('"I\'m not sure" after the nudge: the smaller step, worded on the deal, with the card\'s step as its substance', async () => {
    const c = cOf(written);
    const st = pressUnsure(at(written), c, 4);
    expect(st.points[0].help).toEqual(['nudge']);
    const p = new ScriptedProvider([worded]);
    const r = await pressWorded(st, c, 'unsure', p, 5);
    const pt = r.state.points[0];
    expect(pt).toMatchObject({ followUps: 2, help: ['nudge', 'smaller'] });
    expect(pt.turns.at(-2)).toEqual({ role: 'learner', text: UNSURE_TEXT });
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: WORDED, worded: true });
    expect(followUps(p)).toHaveLength(1);
    // The writer gets the card's smaller step as the substance, the question put, and "I'm not sure" as the answer.
    const call = followUps(p)[0];
    expect(call.user).toContain(crit(written).smaller_steps[0]);
    expect(call.user).toContain(written.points[0].question);
    expect(call.user).toContain(UNSURE_TEXT);
    expect(call.user).toContain('Kind of line: a smaller question');
  });

  test('the card\'s step stays only where the wording fails, and its turn carries no worded mark', async () => {
    const c = cOf(written);
    const st = pressUnsure(at(written), c, 4);
    for (const reply of [{ fail: 'unusable' }, 'It was wrong, so what now? And why?']) {
      const r = await pressWorded(st, c, 'unsure', new ScriptedProvider([{ purpose: 'follow_up', reply }]), 5);
      expect(r.failure).toBeUndefined();
      expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: crit(written).smaller_steps[0] });
      // The same step as the card's line alone would be.
      expect(r.state.points[0]).toEqual(pressUnsure(st, c, 5).points[0]);
    }
  });

  test('a help button words its line too, fitted to the last answer; Show me makes no call', async () => {
    const c = cOf(written);
    const st0 = at(written);
    const st = { ...st0, points: st0.points.map((x, i) => (i === 0 ? { ...x, turns: [...x.turns, { role: 'learner' as const, text: 'Friday is just a date.' }] } : x)) };
    const p = new ScriptedProvider([worded]);
    const r = await pressWorded(st, c, 'smaller', p, 5);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: WORDED, worded: true });
    expect(followUps(p)[0].user).toContain('Friday is just a date.');
    const nudged = await pressWorded(st, c, 'nudge', new ScriptedProvider([worded]), 5);
    expect(nudged.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: WORDED, worded: true });
    const q = new ScriptedProvider([worded]);
    const shown = await pressWorded(st, c, 'show', q, 5);
    expect(followUps(q)).toHaveLength(0);
    expect(shown.state).toEqual(pressHelp(st, c, 'show', 5));
  });

  test('a help button pressed before any answer makes no call: the card\'s line (review M6)', async () => {
    const c = cOf(written);
    const st = at(written);
    for (const which of ['nudge', 'smaller'] as const) {
      const p = new ScriptedProvider([worded]);
      const r = await pressWorded(st, c, which, p, 5);
      expect(followUps(p)).toHaveLength(0);
      expect(r.state).toEqual(pressHelp(st, c, which, 5));
    }
    // "I'm not sure" is the learner's own turn, so it is still worded on it.
    const q = new ScriptedProvider([worded]);
    await pressWorded(st, c, 'unsure', q, 5);
    expect(followUps(q)).toHaveLength(1);
  });

  test('a typed "I\'m not sure" is the button: worded on a written point', async () => {
    const c = cOf(written);
    const p = new ScriptedProvider([worded]);
    const r = await submitAnswer(at(written), c, "i'm not sure", p, 5);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: WORDED, worded: true });
    expect(p.calls.map((x) => x.purpose)).toEqual(['follow_up']);
  });

  test('a reviewed scenario keeps the card\'s line, with no call', async () => {
    const c = cOf(seed);
    const st = pressUnsure(at(seed), c, 4);
    const p = new ScriptedProvider([worded]);
    const r = await pressWorded(st, c, 'unsure', p, 5);
    expect(p.calls).toHaveLength(0);
    expect(r.state).toEqual(pressUnsure(st, c, 5));
  });

  test('cancelled: the state as it was, nothing said', async () => {
    const c = cOf(written);
    const st = at(written);
    const ctrl = new AbortController();
    const p = new ScriptedProvider([{ purpose: 'follow_up', reply: { hang: true } }]);
    const pending = pressWorded(st, c, 'unsure', p, 5, ctrl.signal);
    ctrl.abort();
    const r = await pending;
    expect(r).toEqual({ state: st, failure: 'cancelled' });
  });

  test('"I\'m not sure" after an answer holding a run of another script: the worded line may quote it; one never typed is asked for again', async () => {
    const c = cOf(written);
    const withTurn = (text: string): SessionState => {
      const st0 = at(written);
      return { ...st0, points: st0.points.map((x, i) => (i === 0 ? { ...x, turns: [...x.turns, { role: 'learner' as const, text }] } : x)) };
    };
    const quoting: ScriptEntry = { purpose: 'follow_up', reply: 'What does 東京精密 lose if Friday slips by a week?' };
    const typed = new ScriptedProvider([quoting]);
    const why: string[] = [];
    (typed as Provider).onReask = (w) => void why.push(w);
    const r = await pressWorded(withTurn('I would ask 東京精密 first.'), c, 'unsure', typed, 5);
    expect(followUps(typed)).toHaveLength(1);
    expect(why).toEqual([]);
    expect(r.state.points[0].turns.at(-1)).toMatchObject({ text: 'What does 東京精密 lose if Friday slips by a week?', worded: true });

    const untyped = new ScriptedProvider([quoting, worded]);
    const u = await pressWorded(withTurn('I would ask them first.'), c, 'unsure', untyped, 5);
    expect(followUps(untyped)).toHaveLength(2);
    expect(u.state.points[0].turns.at(-1)).toMatchObject({ text: WORDED, worded: true });
  });
});
