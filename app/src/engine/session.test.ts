import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Level } from '@/content/schema';
import {
  adoptSession,
  askOwn,
  askLate,
  askOwnQuestion,
  askSuggestion,
  canAsk,
  canAskLate,
  FRAME_CAP,
  NO_FACT_REPLY,
  startOnDraft,
  startSession,
  suggestionsFor,
  toAnalyse,
  type SessionState,
} from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';
import { resumeSession } from '@/engine/analyse';
import type { SituationDraft } from '@/engine/generate';
import type { Target } from '@/engine/picker';

const s = testContent().scenario('friday-signature');
const start = (level: Level) => startSession(s, level, 1000, 'sess-1');
const fact = (id: string) => s.facts.find((f) => f.id === id)!;
const match = (reply: unknown) => new ScriptedProvider([{ purpose: 'match_fact', reply }]);

function deepFreeze<T>(o: T): T {
  if (typeof o === 'object' && o !== null && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
}

describe('startSession', () => {
  test("keeps the picker's targets as the session's plan when given, a copy, and has no plan otherwise", () => {
    const plan = [
      { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: 'Next in the order.' },
      { habit: 'why-now', criterion: 'what-date-is-for', reason: 'Practiced once; one more makes it a habit.' },
    ];
    const st = startSession(s, 'guided', 1000, 'sess-1', plan);
    expect(st.plan).toEqual(plan);
    expect(st.plan).not.toBe(plan);
    expect(st.plan![0]).not.toBe(plan[0]);
    expect('plan' in start('guided')).toBe(false);
  });

  test('creates the initial state with one empty PointState per point', () => {
    const st = start('guided');
    expect(st).toMatchObject({
      id: 'sess-1', scenarioId: s.id, level: 'guided', stage: 'frame', asked: [], current: 0, touched: [],
      draft: null, notes: [], revised: false, variantReply: null, variantNote: null, startedAt: 1000, updatedAt: 1000,
    });
    expect(st.points).toHaveLength(s.points.length);
    for (const p of st.points) {
      expect(p).toEqual({ followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [] });
    }
    expect(st.points[0]).not.toBe(st.points[s.points.length - 1]);
  });
});

describe('Frame', () => {
  test('question caps are 3, 4 and 5 by level', () => {
    expect(FRAME_CAP).toEqual({ guided: 3, supported: 4, independent: 5 });
    for (const level of ['guided', 'supported', 'independent'] as Level[]) {
      const cap = FRAME_CAP[level];
      let st = start(level);
      // a distinct suggestion per ask; guided has 6, so use them directly for every level
      for (let i = 0; i < cap; i++) {
        expect(canAsk(st)).toBe(true);
        st = askSuggestion(st, s, s.suggestions[i].id, 2000 + i);
      }
      expect(st.asked).toHaveLength(cap);
      expect(canAsk(st)).toBe(false);
      const after = askSuggestion(st, s, s.suggestions[cap].id, 9000);
      expect(after).toBe(st);
      expect(after.asked).toHaveLength(cap);
    }
  });

  test('at the cap an own question is refused without a model call', async () => {
    let st = start('guided');
    for (let i = 0; i < 3; i++) st = askSuggestion(st, s, s.suggestions[i].id, 2000);
    const p = match({ fact: 'f-what' });
    const r = await askOwnQuestion(st, s, 'What is it?', p, 3000);
    expect(r.state).toBe(st);
    expect(p.calls).toEqual([]);
  });

  test('suggestions are 6, 3 and 0 by level, and the 3 include the fact that matters most', () => {
    expect(suggestionsFor(s, 'guided').map((x) => x.id)).toEqual(s.suggestions.map((x) => x.id));
    expect(suggestionsFor(s, 'independent')).toEqual([]);
    const three = suggestionsFor(s, 'supported');
    expect(three).toHaveLength(3);
    const rank = { most: 0, yes: 1, no: 2 } as const;
    const ranks = s.suggestions.map((x) => rank[fact(x.fact).matters]);
    const chosen = three.map((x) => rank[fact(x.fact).matters]);
    expect(chosen).toEqual([...chosen].sort());
    expect(chosen).toContain(0);
    const best = [...ranks].sort().slice(0, 3);
    expect(chosen).toEqual(best);
    // within a tie the scenario's own order is kept
    const idx = three.map((x) => s.suggestions.findIndex((y) => y.id === x.id));
    three.forEach((_, i) => {
      if (i > 0 && chosen[i] === chosen[i - 1]) expect(idx[i]).toBeGreaterThan(idx[i - 1]);
    });
  });

  test('picking a suggestion makes no model call and replies with the fact text', () => {
    const p = match({ fact: 'f-what' });
    const sg = s.suggestions.find((x) => x.id === 'sg-why')!;
    const st = askSuggestion(start('guided'), s, sg.id, 2000);
    expect(st.asked).toEqual([{ question: sg.text, fact: sg.fact, reply: fact(sg.fact).text }]);
    expect(st.updatedAt).toBe(2000);
    expect(p.calls).toEqual([]);
  });

  test('an own question is matched to a fact by the model', async () => {
    const p = match({ fact: 'f-what' });
    const r = await askOwnQuestion(start('independent'), s, '  What exactly are we signing?  ', p, 2000);
    expect(r.failure).toBeUndefined();
    expect(r.state.asked).toEqual([{ question: 'What exactly are we signing?', fact: 'f-what', reply: fact('f-what').text }]);
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].purpose).toBe('match_fact');
  });

  test('an unmatched question gets the don’t-know reply and still uses a question', async () => {
    const st = start('independent');
    const r = await askOwnQuestion(st, s, 'What is the CEO’s favourite colour?', match({ fact: null }), 2000);
    expect(r.state.asked).toEqual([{ question: 'What is the CEO’s favourite colour?', fact: null, reply: NO_FACT_REPLY }]);
    expect(NO_FACT_REPLY).toBe("I don't know. You'd need to ask someone else.");
    expect(r.state.asked.length).toBe(1);
  });

  test('a fact id the scenario lacks is treated as unusable, not trusted', async () => {
    const st = start('independent');
    const p = new ScriptedProvider(Array.from({ length: 3 }, () => ({ purpose: 'match_fact' as const, reply: { fact: 'f-made-up' } })));
    const r = await askOwnQuestion(st, s, 'Anything?', p, 2000);
    expect(r.failure).toBe('unusable');
    expect(r.state).toBe(st);
    expect(r.state.asked).toEqual([]);
  });

  test('a provider failure leaves the state unchanged and reports the reason', async () => {
    const st = start('independent');
    const r = await askOwnQuestion(st, s, 'What is it?', match({ fail: 'rate_limit' }), 2000);
    expect(r.failure).toBe('rate_limit');
    expect(r.state).toBe(st);
    expect(r.state.asked).toHaveLength(0);
  });

  test('asking the same suggestion twice does not add a second entry', () => {
    const once = askSuggestion(start('guided'), s, 'sg-why', 2000);
    const twice = askSuggestion(once, s, 'sg-why', 3000);
    expect(twice).toBe(once);
    expect(twice.asked).toHaveLength(1);
    expect(canAsk(twice)).toBe(true);
  });

  test('an own question matching an asked fact uses no question and adds no entry', async () => {
    const once = askSuggestion(start('guided'), s, 'sg-what', 2000);
    const r = await askOwnQuestion(once, s, 'Remind me what it is?', match({ fact: 'f-what' }), 3000);
    expect(r.state).toBe(once);
    expect(r.state.asked).toHaveLength(1);
    expect(r.repeat).toBe(true);
    expect(r.failure).toBeUndefined();
  });

  test('a new own question is not marked as a repeat', async () => {
    const r = await askOwnQuestion(start('guided'), s, 'What is it?', match({ fact: 'f-what' }), 2000);
    expect(r.repeat).toBeUndefined();
  });

  test('a suggestion for a fact already asked by own wording is not added again', async () => {
    const r = await askOwnQuestion(start('guided'), s, 'What is it?', match({ fact: 'f-what' }), 2000);
    const again = askSuggestion(r.state, s, 'sg-what', 3000);
    expect(again).toBe(r.state);
  });

  test('an unknown suggestion id leaves the state unchanged', () => {
    const st = start('guided');
    expect(askSuggestion(st, s, 'sg-nope', 2000)).toBe(st);
  });

  test('an empty or whitespace own question is ignored with no model call', async () => {
    const st = start('independent');
    const p = match({ fact: 'f-what' });
    for (const q of ['', '   ', '\n\t ']) {
      const r = await askOwnQuestion(st, s, q, p, 2000);
      expect(r.state).toBe(st);
      expect(r.failure).toBeUndefined();
    }
    expect(p.calls).toEqual([]);
  });

  test('match_fact asks for a small reply', async () => {
    const calls: number[] = [];
    const base = match({ fact: null });
    const orig = base.structured.bind(base);
    base.structured = ((req: { maxTokens: number }) => {
      calls.push(req.maxTokens);
      return orig(req as never);
    }) as typeof base.structured;
    await askOwnQuestion(start('independent'), s, 'Hm?', base, 2000);
    expect(calls).toEqual([64]);
  });
});

describe('one more question for the colleague, after Frame', () => {
  const inStage = (stage: SessionState['stage'], over: Partial<SessionState> = {}): SessionState => ({ ...start('guided'), stage, ...over });

  test('one later question is allowed in Analyze or Advise, and a second is not', async () => {
    for (const stage of ['analyse', 'advise'] as const) {
      const st = inStage(stage);
      expect(canAskLate(st)).toBe(true);
      const r = await askLate(st, s, '  Who else knows?  ', match({ fact: 'f-who' }), 4000);
      expect(r.failure).toBeUndefined();
      expect(r.state.asked).toEqual([{ question: 'Who else knows?', fact: 'f-who', reply: fact('f-who').text, late: true }]);
      expect(r.state.updatedAt).toBe(4000);
      expect(canAskLate(r.state)).toBe(false);
      // A second is refused with no call, whatever it would have matched.
      const p = match({ fact: 'f-why' });
      const again = await askLate(r.state, s, 'And why?', p, 5000);
      expect(again.state).toBe(r.state);
      expect(p.calls).toEqual([]);
    }
    // Not in Frame (Frame's own questions are asked there), and not at Reflect or after.
    for (const stage of ['frame', 'reflect', 'done'] as const) {
      const st = inStage(stage);
      expect(canAskLate(st)).toBe(false);
      const p = match({ fact: 'f-who' });
      expect((await askLate(st, s, 'Who else knows?', p, 4000)).state).toBe(st);
      expect(p.calls).toEqual([]);
    }
  });

  test('a later question does not use up a Frame question', async () => {
    // Frame at one under its cap, with a later question in the list (as a stored session could hold): Frame may still ask.
    let st = start('guided');
    for (let i = 0; i < FRAME_CAP.guided - 1; i++) st = askSuggestion(st, s, s.suggestions[i].id, 2000 + i);
    const withLate: SessionState = { ...st, asked: [...st.asked, { question: 'Who else knows?', fact: null, reply: NO_FACT_REPLY, late: true }] };
    expect(canAsk(withLate)).toBe(true);
    const r = await askOwnQuestion(withLate, s, 'Is there a deadline?', match({ fact: null }), 3000);
    expect(r.state.asked.filter((a) => a.late !== true)).toHaveLength(FRAME_CAP.guided);
    expect(canAsk(r.state)).toBe(false);
    // And a session that used every Frame question may still ask its later one.
    const full = { ...r.state, asked: r.state.asked.filter((a) => a.late !== true), stage: 'analyse' as const };
    expect(canAskLate(full)).toBe(true);
  });

  test("the colleague answers from the scenario's facts only, and says they don't know otherwise", async () => {
    const known = await askLate(inStage('analyse'), s, 'Who needs to know?', match({ fact: 'f-who' }), 4000);
    expect(known.state.asked.at(-1)!.reply).toBe(fact('f-who').text);
    const unknown = await askLate(inStage('advise'), s, 'What is the CEO’s favourite colour?', match({ fact: null }), 4000);
    expect(unknown.state.asked).toEqual([{ question: 'What is the CEO’s favourite colour?', fact: null, reply: NO_FACT_REPLY, late: true }]);
    // The model's own words, sent beside the match, are never the reply.
    const chatty = await askLate(inStage('analyse'), s, 'Who?', match({ fact: 'f-who', reply: 'Made-up words from the model.' }), 4000);
    expect(chatty.state.asked.map((a) => a.reply)).toEqual([fact('f-who').text]);
    // Matched with the same prompt and the same small reply as a Frame question.
    const p = match({ fact: null });
    await askLate(inStage('analyse'), s, 'Hm?', p, 4000);
    const q = match({ fact: null });
    await askOwnQuestion(start('independent'), s, 'Hm?', q, 4000);
    expect(p.calls.map((c) => [c.purpose, c.system, c.user])).toEqual(q.calls.map((c) => [c.purpose, c.system, c.user]));
  });

  test('an unusable match adds nothing and can be tried again', async () => {
    const st = inStage('analyse');
    const bad = new ScriptedProvider(Array.from({ length: 3 }, () => ({ purpose: 'match_fact' as const, reply: { fact: 'f-made-up' } })));
    const r = await askLate(st, s, 'Anything?', bad, 4000);
    expect(r.failure).toBe('unusable');
    expect(r.state).toBe(st);
    expect(canAskLate(r.state)).toBe(true);
    const failed = await askLate(st, s, 'Anything?', match({ fail: 'rate_limit' }), 4000);
    expect(failed.failure).toBe('rate_limit');
    expect(failed.state).toBe(st);
    const again = await askLate(r.state, s, 'Anything?', match({ fact: 'f-why' }), 5000);
    expect(again.state.asked).toEqual([{ question: 'Anything?', fact: 'f-why', reply: fact('f-why').text, late: true }]);
  });

  test('a later question on a fact already asked about adds nothing and is still to be asked', async () => {
    const st = { ...askSuggestion(start('guided'), s, 'sg-what', 2000), stage: 'analyse' as const };
    const r = await askLate(st, s, 'Remind me what it is?', match({ fact: 'f-what' }), 4000);
    expect(r.repeat).toBe(true);
    expect(r.state).toBe(st);
    expect(canAskLate(r.state)).toBe(true);
  });

  test('never on the learner’s own scenario, where there is no colleague', async () => {
    const own = { ...s, source: 'own' } as unknown as typeof s;
    const st = inStage('analyse');
    const p = match({ fact: 'f-who' });
    expect((await askLate(st, own, 'Who?', p, 4000)).state).toBe(st);
    expect(p.calls).toEqual([]);
  });

  test('an empty later question is ignored with no call', async () => {
    const st = inStage('advise');
    const p = match({ fact: 'f-who' });
    expect((await askLate(st, s, '   ', p, 4000)).state).toBe(st);
    expect(p.calls).toEqual([]);
  });
});

describe('toAnalyse', () => {
  test('moves from frame to analyse with zero questions, changing only stage and updatedAt', () => {
    const st = start('guided');
    const next = toAnalyse(st, 5000);
    expect(next.stage).toBe('analyse');
    expect(next).toEqual({ ...st, stage: 'analyse', updatedAt: 5000 });
    expect(st.stage).toBe('frame');
  });

  test('outside the frame stage it returns the state unchanged', () => {
    const analyse = toAnalyse(start('guided'), 5000);
    expect(toAnalyse(analyse, 6000)).toBe(analyse);
  });

  test('after Frame, no further question can be asked', () => {
    const st = toAnalyse(start('guided'), 5000);
    expect(canAsk(st)).toBe(false);
    expect(askSuggestion(st, s, 'sg-why', 6000)).toBe(st);
  });
});

describe('purity', () => {
  test('functions never mutate a deeply frozen input state', async () => {
    const frozen: SessionState = deepFreeze(start('guided'));
    const a = askSuggestion(frozen, s, 'sg-why', 2000);
    const r = await askOwnQuestion(a, s, 'What is it?', match({ fact: 'f-what' }), 3000);
    const none = await askOwnQuestion(r.state, s, 'Unknown?', match({ fact: null }), 3500);
    const t = toAnalyse(none.state, 4000);
    expect(frozen.asked).toEqual([]);
    expect(a.asked).toHaveLength(1);
    expect(r.state.asked).toHaveLength(2);
    expect(none.state.asked).toHaveLength(3);
    expect(t.stage).toBe('analyse');
    expect(frozen.stage).toBe('frame');
  });
});

describe('a session begun on a draft and adopted once its scenario is whole', () => {
  // The situation as the learner sees it before the questions are written: every field but the points.
  const { points: _points, ...draft } = s;
  const asDraft: SituationDraft = draft;
  const targets: Target[] = s.points.map((p) => ({ habit: p.habit, criterion: p.target, reason: 'Fits this scenario.' }));
  /** What the store would hand back: plain data, read again. */
  const readBack = (x: SessionState) => resumeSession(JSON.parse(JSON.stringify(x)) as SessionState);

  test('a draft session is in Frame, on the draft\'s id, with no point and no plan', () => {
    const d = startOnDraft(asDraft, 'supported', 1000, 'sess-d');
    expect(d).toMatchObject({ id: 'sess-d', scenarioId: s.id, level: 'supported', stage: 'frame', points: [], asked: [], startedAt: 1000 });
    expect('plan' in d).toBe(false);
    // Everything but the points is as a session started on the whole scenario.
    const { points: a, ...restD } = d;
    const { points: b, ...restS } = startSession(s, 'supported', 1000, 'sess-d');
    expect(restD).toEqual(restS);
    expect(a).toEqual([]);
    expect(b).toHaveLength(s.points.length);
  });

  test("adopting keeps Frame's fields, builds the points as startSession does, and sets the plan to a copy of the targets", () => {
    let d = startOnDraft(asDraft, 'guided', 1000, 'sess-d');
    d = askSuggestion(d, asDraft, s.suggestions[0].id, 2000);
    d = { ...d, notes: ['a note'], touched: ['x'] };
    const adopted = adoptSession(d, s, targets);
    const { points, plan, ...frame } = adopted;
    const { points: _none, ...before } = d;
    expect(frame).toEqual(before);
    expect(points).toEqual(startSession(s, 'guided', 1, 'x').points);
    expect(plan).toEqual(targets);
    expect(plan).not.toBe(targets);
    expect(plan![0]).not.toBe(targets[0]);
  });

  test('adopting on a scenario of another id is refused', () => {
    const d = startOnDraft(asDraft, 'guided', 1000, 'sess-d');
    expect(() => adoptSession(d, { ...s, id: 'another' }, targets)).toThrow();
  });

  /** A small seeded generator, so a failure can be replayed. */
  function rng(seed: number) {
    let x = seed >>> 0 || 1;
    return () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return (x >>> 0) / 4294967296;
    };
  }
  type Action = { kind: 'suggestion'; id: string } | { kind: 'own'; q: string; fact: string | null };

  test('for any Frame state reachable on the draft, adopting then reading back equals starting on the whole scenario and replaying', async () => {
    const levels: Level[] = ['guided', 'supported', 'independent'];
    for (let seed = 1; seed <= 200; seed++) {
      const r = rng(seed);
      const level = levels[Math.floor(r() * levels.length)];
      const n = Math.floor(r() * 8);
      const actions: Action[] = Array.from({ length: n }, (_, i): Action => {
        if (r() < 0.5) return { kind: 'suggestion', id: s.suggestions[Math.floor(r() * s.suggestions.length)].id };
        const pick = Math.floor(r() * (s.facts.length + 1));
        return { kind: 'own', q: `Question ${i}?`, fact: pick === s.facts.length ? null : s.facts[pick].id };
      });
      const replay = async (from: SessionState, on: SituationDraft) => {
        let st = from;
        let t = 2000;
        for (const a of actions) {
          t += 10;
          st = a.kind === 'suggestion' ? askSuggestion(st, on, a.id, t) : (await askOwnQuestion(st, on, a.q, match({ fact: a.fact }), t)).state;
        }
        return st;
      };
      const onDraft = await replay(startOnDraft(asDraft, level, 1000, 'sess-p'), asDraft);
      const onWhole = await replay(startSession(s, level, 1000, 'sess-p', targets), s);
      expect(readBack(adoptSession(onDraft, s, targets)), `seed ${seed}`).toEqual(readBack(onWhole));
    }
  });
});

describe('askOwn: Frame in an own session, with no colleague', () => {
  test('a question is kept with what the learner knows, or marked to find out, and nothing else changes', () => {
    const before = deepFreeze(start('guided'));
    const one = askOwn(before, '  Who signed the order form? ', '  The sales lead did. ', 2000);
    expect(one.asked).toEqual([{ question: 'Who signed the order form?', fact: null, reply: 'The sales lead did.' }]);
    expect('findOut' in one.asked[0]).toBe(false);
    const two = askOwn(one, 'When does the quarter close?', null, 3000);
    expect(two.asked[1]).toEqual({ question: 'When does the quarter close?', fact: null, reply: '', findOut: true });
    expect(two.updatedAt).toBe(3000);
    expect({ ...two, asked: [], updatedAt: 0 }).toEqual({ ...before, asked: [], updatedAt: 0 });
  });

  test('an empty question, or an empty answer that is not "find out", changes nothing', () => {
    const st = start('guided');
    expect(askOwn(st, '   ', 'something', 2)).toBe(st);
    expect(askOwn(st, 'Who pays?', '  ', 2)).toBe(st);
  });

  test.each(['guided', 'supported', 'independent'] as const)('the Frame cap for the level holds at %s', (level) => {
    let st = start(level);
    for (let i = 0; i < FRAME_CAP[level] + 2; i++) st = askOwn(st, `Question ${i}?`, i % 2 ? null : 'known', i);
    expect(st.asked).toHaveLength(FRAME_CAP[level]);
    expect(canAsk(st)).toBe(false);
    expect(askOwn(toAnalyse(start(level), 1), 'Late?', null, 2).asked).toEqual([]);
  });
});
