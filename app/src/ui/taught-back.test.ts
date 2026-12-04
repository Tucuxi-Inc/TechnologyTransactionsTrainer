import { describe, expect, test, vi } from 'vitest';
import { testContent } from '@/test-content';
import { applySession, applyTeachBack, mapMoves, teachBackOffered, type Evidence, type HabitRecord, type HabitState, type TeachBack } from '@/engine/progress';
import { pickNext } from '@/engine/picker';
import { seeded } from '@/engine/fixtures/stub-cards';
import { startSession, type PointState, type SessionState } from '@/engine/session';
import { openStore } from '@/store/db';
import { countsLine } from '@/ui/Home';
import { STATE_LABEL, COUNTS_NONE_TAUGHT, COUNTS_TAUGHT } from '@/ui/copy-batch-5';
import { STATE_NAME } from '@/ui/state-names';

const content = testContent();
const s = content.scenario('friday-signature');
const H = s.points.map((p) => p.habit);

const ev = (over: Partial<Evidence> = {}): Evidence => ({ sessionId: 's1', scenarioId: 'sc-a', at: 1, outcome: 'unaided', help: [], quote: '', ...over });
const two = (): Evidence[] => [ev({ sessionId: 'r1', scenarioId: 'a' }), ev({ sessionId: 'r2', scenarioId: 'b', at: 2 })];
const record = (habit: string, state: HabitState, extra: Partial<HabitRecord> = {}): HabitRecord => ({
  habit,
  state,
  evidence: state === 'met' ? [ev({ outcome: 'shown', help: ['nudge', 'smaller'] })] : state === 'practised' ? [ev()] : two(),
  ...extra,
});
const tb = (over: Partial<TeachBack> = {}): TeachBack => ({
  id: 't1',
  at: 9,
  explanation: 'my words',
  caseText: 'a case',
  question: 'a question',
  answer: 'an answer',
  read: { when: { shown: true, quote: 'q' }, whenNot: { shown: true, quote: 'q' }, answered: { shown: true, quote: 'q' } },
  note: 'a note',
  taught: true,
  ...over,
});

describe('applyTeachBack', () => {
  test('a credited teach-back on a repeated habit makes it taught back', () => {
    const out = applyTeachBack([record(H[0], 'repeated')], H[0], tb());
    expect(out[0].state).toBe('taught_back');
    expect(out[0].teachBacks).toEqual([tb()]);
  });

  test('an uncredited teach-back is kept and the state stays', () => {
    const out = applyTeachBack([record(H[0], 'repeated')], H[0], tb({ taught: false }));
    expect(out[0].state).toBe('repeated');
    expect(out[0].teachBacks).toEqual([tb({ taught: false })]);
  });

  test('an uncredited try on a taught-back habit never lowers it, and a credited one is kept beside the first', () => {
    const first = tb();
    const base = applyTeachBack([record(H[0], 'repeated')], H[0], first);
    const out = applyTeachBack(applyTeachBack(base, H[0], tb({ id: 't2', taught: false })), H[0], tb({ id: 't3' }));
    expect(out[0].state).toBe('taught_back');
    expect(out[0].teachBacks!.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  });

  test.each<HabitState>(['met', 'practised'])('a teach-back on a habit below Repeated (%s) changes nothing and is not kept', (state) => {
    const before = [record(H[0], state)];
    const out = applyTeachBack(before, H[0], tb());
    expect(out).toEqual([record(H[0], state)]);
    expect(out[0].teachBacks).toBeUndefined();
  });

  test('a habit with no record changes nothing and nothing is kept', () => {
    const before = [record(H[1], 'repeated')];
    expect(applyTeachBack(before, H[0], tb())).toEqual([record(H[1], 'repeated')]);
  });

  test('it is pure: the records handed in are not changed', () => {
    const before = [record(H[0], 'repeated')];
    applyTeachBack(before, H[0], tb());
    expect(before).toEqual([record(H[0], 'repeated')]);
  });

  test('teach-back is offered on repeated and taught back only', () => {
    const offered = (st: HabitState) => teachBackOffered(record(H[0], st));
    expect([offered('met'), offered('practised'), offered('repeated'), offered('taught_back')]).toEqual([false, false, true, true]);
    expect(teachBackOffered(undefined)).toBe(false);
  });
});

describe('a session after a teach-back', () => {
  const session = (points: Partial<PointState>[], id = 'later'): SessionState => {
    const st = startSession(s, 'guided', 1, id);
    return { ...st, updatedAt: 50, points: st.points.map((p, i) => ({ ...p, ...(points[i] ?? {}) })) };
  };
  const unaided: Partial<PointState> = { outcome: 'unaided', done: true, help: [], turns: [{ role: 'learner', text: 'an answer' }] };

  test('applySession after a teach-back leaves taught_back', () => {
    const records = [record(H[0], 'taught_back', { teachBacks: [tb()] })];
    expect(applySession(records, session([unaided]), s).find((r) => r.habit === H[0])!.state).toBe('taught_back');
  });

  test('applySession keeps teachBacks', () => {
    const records = [record(H[0], 'taught_back', { teachBacks: [tb()] }), record(H[1], 'repeated', { teachBacks: [tb({ id: 'u', taught: false })] })];
    const out = applySession(records, session([unaided, unaided]), s);
    expect(out.find((r) => r.habit === H[0])!.teachBacks).toEqual([tb()]);
    expect(out.find((r) => r.habit === H[1])!.teachBacks).toEqual([tb({ id: 'u', taught: false })]);
  });

  test('mapMoves keeps taught back as the before state, so the line says "stays", not a rise', () => {
    // The record already holds this session's evidence; leaving it out would derive Repeated.
    const records = [record(H[0], 'taught_back', { evidence: [...two(), ev({ sessionId: 'later', scenarioId: 'c', at: 3 })] })];
    const moves = mapMoves(records, session([unaided]), s);
    expect(moves.find((m) => m.habit === H[0])).toMatchObject({ before: 'taught_back', after: 'taught_back' });
  });
});

describe('the picker', () => {
  const asHistory = (state: HabitState): HabitRecord[] =>
    content.teachable().map((c, i) => ({ habit: c.id, state, evidence: [ev({ sessionId: `r${i}a`, scenarioId: `ga${i}`, at: i }), ev({ sessionId: `r${i}b`, scenarioId: `gb${i}`, at: 10 + i })] }));
  const plan = (habits: HabitRecord[], seed: number) =>
    pickNext({ content, level: 'guided', habits, finished: ['friday-signature', 'uptime-promise'], rng: seeded(seed) });

  test('the picker treats a taught-back habit as repeated', () => {
    for (let seed = 0; seed < 12; seed++) {
      expect(plan(asHistory('taught_back'), seed), String(seed)).toEqual(plan(asHistory('repeated'), seed));
      const mixed = asHistory('repeated').map((r, i) => (i % 2 === 0 ? { ...r, state: 'taught_back' as const } : r));
      expect(plan(mixed, seed), String(seed)).toEqual(plan(asHistory('repeated'), seed));
    }
  });
});

describe('Home counts line', () => {
  test('says none taught back yet, then one', () => {
    const none = [record(H[0], 'practised'), record(H[1], 'repeated')];
    expect(countsLine(none)).toBe(COUNTS_NONE_TAUGHT(1, 1));
    const one = [record(H[0], 'practised'), record(H[1], 'repeated'), record(H[2], 'taught_back')];
    expect(countsLine(one)).toBe(COUNTS_TAUGHT(1, 1, 1));
    expect(countsLine(one)).toBe('1 practiced, 1 repeated, 1 taught back.');
  });

  test('a taught-back habit is counted once, as taught back, and not among practiced or repeated', () => {
    expect(countsLine([record(H[0], 'taught_back')])).toBe('0 practiced, 0 repeated, 1 taught back.');
  });

  test('with no habits it is as it was', () => {
    expect(countsLine([])).toBe('Nothing practiced yet. Your first scenario starts the map.');
  });
});

describe('state names', () => {
  test('every state has a name, from the copy, and the move line reads "Repeated to Taught back"', () => {
    const states: HabitState[] = ['met', 'practised', 'repeated', 'taught_back'];
    expect(Object.keys(STATE_NAME).sort()).toEqual([...states].sort());
    expect(Object.keys(STATE_LABEL).filter((k) => k !== 'none').sort()).toEqual([...states].sort());
    for (const st of states) expect(STATE_NAME[st]).toBe(STATE_LABEL[st]);
    expect(`${STATE_NAME.repeated} to ${STATE_NAME.taught_back}`).toBe('Repeated to Taught back');
  });
});

describe('the export', () => {
  const round = async (records: unknown[]) => {
    vi.stubGlobal('indexedDB', undefined);
    try {
      const store = await openStore();
      await store.saveHabits(records as never);
      const file = JSON.parse(JSON.stringify(await store.exportAll()));
      await store.eraseAll();
      await store.importAll(file);
      return await store.getHabits();
    } finally {
      vi.unstubAllGlobals();
    }
  };

  test('an export from before M3 imports, and an export holding teach-backs round-trips them', async () => {
    const before = [record(H[0], 'repeated'), record(H[1], 'practised')];
    expect(await round(before)).toEqual(before);
    const after = [record(H[0], 'taught_back', { teachBacks: [tb(), tb({ id: 't2', taught: false, cardWords: true })] }), record(H[1], 'met')];
    expect(await round(after)).toEqual(after);
  });
});
