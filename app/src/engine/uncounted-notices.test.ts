// A notice that rests on a fact the learner has not got is not counted against them (paid run 3, finding 1; the controller's ruling):
// neither as missed in the read's count, nor in its placement or credit, until its fact is given. Once given, at that point or earlier,
// it counts as any other. Made-up content on the frozen test scenario only.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { ScenarioSchema, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { lessScenario } from '@/engine/fixtures/less-scenario';
import { nextPoint, openPoint, pressHelp, pressUnsure, pressWorded, skipPoint, submitAnswer, UNSURE_TEXT } from '@/engine/analyse';
import { reliedOn, withRelied } from '@/engine/generate-checks';
import { readAnswerPrompt } from '@/engine/prompts';
import type { Provider, StructuredRequest } from '@/provider/types';
import { ownScenario, withOwn } from '@/engine/own/own-test-kit';
import { loadContent } from '@/content/load';
import { wholeSetRaw } from '@/content/whole-set';
import { narrativeRows } from '@/engine/readback';
import { freeDue, knownFacts, startSession, toAnalyse, uncountedNotices, type Asked, type PointRead, type PointState, type SessionState } from '@/engine/session';
import { NOT_COUNTED_NOTE } from '@/ui/copy-batch-3';
import { capPlacement } from '@/engine/ladder';
import { applySession, practised } from '@/engine/progress';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { freshLabels, pointView, sessionReadInput } from '@/ui/session/read/view';

const content = testContent();

/** The written Friday scenario with what each notice relies on set by hand: `notices[i][j]` for point i's notice j. */
function relying(notices: Record<number, Record<number, string[]>>, points: Record<number, string[]> = {}): Scenario {
  const base = writtenScenario('g-uncounted');
  return ScenarioSchema.parse({
    ...base,
    points: base.points.map((p, i) => ({
      ...p,
      notices: p.notices.map((n, j) => (notices[i]?.[j] === undefined ? n : { ...n, relies: notices[i][j] })),
      ...(points[i] ? { relies: points[i] } : {}),
    })),
  });
}
const factOf = (sc: Scenario, id: string) => sc.facts.find((f) => f.id === id)!;
const asked = (sc: Scenario, id: string): Asked => ({ question: `About ${id}?`, fact: id, reply: factOf(sc, id).text });
const at = (sc: Scenario, ask: Asked[] = [], current = 0): SessionState => {
  const c = content.withScenarios([sc]);
  const st = openPoint(toAnalyse({ ...startSession(sc, 'guided', 1, 'sess'), asked: ask }, 2), c, 3);
  return current === 0 ? st : openPoint({ ...st, current }, c, 3);
};
const reply = (shown: boolean[], quotes: string[], placement = 'expert', gap = 'none') => ({
  specifics: shown.map((v, i) => ({ shown: v, quote: v ? quotes[i] : '' })),
  gap,
  touched: [],
  placement,
});
const read = (r: unknown): ScriptEntry => ({ purpose: 'read_answer', reply: r });
const ack: ScriptEntry = { purpose: 'acknowledge', reply: 'You named who carries it.' };
const FULL = 'Support takes the first call and finance pays the credits, and neither has seen the term.';
const KEY = 'Support takes the first call';
const SECOND = 'neither has seen the term';
const viewOf = (st: SessionState, sc: Scenario, i = 0) => pointView(sessionReadInput(st.points[i], sc.points[i])!);

describe('each notice\'s own facts', () => {
  test('withRelied reads each notice by its label and text, and a notice\'s facts are among its point\'s', () => {
    const sc = writtenScenario('g-notices');
    const out = withRelied(sc);
    out.points.forEach((p, i) => p.notices.forEach((n, j) => {
      expect(n.relies).toEqual(reliedOn([sc.points[i].notices[j].label, sc.points[i].notices[j].text], sc));
      for (const id of n.relies!) expect(p.relies).toContain(id);
    }));
    expect(ScenarioSchema.safeParse(out).success).toBe(true);
  });

  test('a notice\'s fact id that is not the scenario\'s is refused when a scenario loads', () => {
    const sc = writtenScenario('g-notices');
    const bad = { ...sc, points: sc.points.map((p, i) => (i === 0 ? { ...p, notices: p.notices.map((n, j) => (j === 2 ? { ...n, relies: ['f-nowhere'] } : n)) } : p)) };
    expect(ScenarioSchema.safeParse(bad).success).toBe(false);
  });

  test('uncountedNotices: the notices whose facts the learner has not got; none on a stored scenario without them', () => {
    const sc = relying({ 0: { 0: ['f-who'], 2: ['f-why'] } });
    expect(uncountedNotices(at(sc), sc, 0)).toEqual([0, 2]);
    // A notice's facts are handed over free with the point's, even where the point's own list lacks them: none waits on a fact never given.
    expect(freeDue(at(sc), sc, 0).map((f) => f.id)).toEqual(['f-who', 'f-why']);
    expect(uncountedNotices(at(sc, [asked(sc, 'f-why')]), sc, 0)).toEqual([0]);
    expect(uncountedNotices(at(sc, [asked(sc, 'f-why'), asked(sc, 'f-who')]), sc, 0)).toEqual([]);
    const old = writtenScenario('g-old');
    expect(uncountedNotices(at(old), old, 0)).toEqual([]);
    // A point where less is the call has none: its fact is the deciding fact, given in place of the first follow-up (D2, R-T20-2).
    const base = lessScenario('f-who');
    const less = ScenarioSchema.parse({ ...base, points: base.points.map((p, i) => (i === 0 ? { ...p, notices: p.notices.map((n) => ({ ...n, relies: ['f-why'] })) } : p)) });
    expect(uncountedNotices(at(less), less, 0)).toEqual([]);
  });
});

describe('a notice resting on a fact the learner lacks is not counted against them', () => {
  // Point 1's third notice ("Saw that Dana is paid for the signature, not the aftermath") rests on the why fact, not asked.
  const sc = relying({ 0: { 2: ['f-why'] } }, { 0: ['f-why'] });
  const c = content.withScenarios([sc]);
  // The same scenario with that notice taken away: what "as if it were absent" means.
  const absent = ScenarioSchema.parse({ ...sc, id: 'g-absent', points: sc.points.map((p, i) => (i === 0 ? { ...p, notices: p.notices.slice(0, 2) } : p)) });

  test('a full answer is credited as if that notice were absent: count, outcome, placement and rows', async () => {
    // The reply has two entries: the dropped notice is not in the reading (re-review N2).
    const p = new ScriptedProvider([read(reply([true, true], [KEY, SECOND])), ack]);
    const st = (await submitAnswer(at(sc), c, FULL, p, 5)).state;
    const pt = st.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.read!.uncounted).toEqual([2]);
    // The reader was given the point with the kept notices only, and told nothing of the dropped one.
    const call = p.calls.find((x) => x.purpose === 'read_answer')!;
    const ca = content.withScenarios([absent]);
    const q = new ScriptedProvider([read(reply([true, true], [KEY, SECOND])), ack]);
    const without = (await submitAnswer(at(absent), ca, FULL, q, 5)).state;
    // Byte for byte the reading of the same scenario without the notice: no marker, no line, nothing of it.
    expect(call.system).toBe(q.calls[0].system);
    expect(call.user).toBe(q.calls[0].user);
    expect(call.user).not.toContain(sc.points[0].notices[2].text);
    expect(call.system).not.toContain('already found');
    // The reading mapped back onto the point's own notices: the key and the second ticked, the third empty.
    expect(pt.read!.found.map((f) => f?.text ?? null)).toEqual([KEY, SECOND, null]);
    // Nothing handed over at a credit, and nothing before the first answer.
    expect(pt.turns.filter((t) => t.role === 'colleague')).toEqual([]);

    const v = viewOf(st, sc);
    const w = viewOf(without, absent);
    expect(v.count).toBe('2 of 2 found');
    expect({ ...v, reason: null }).toEqual({ ...w, reason: null });
    expect(capPlacement(pt, pt.read!.placement)).toBe(capPlacement(without.points[0], without.points[0].read!.placement));
    // Nor is it open in the read-back's narrative.
    expect(narrativeRows(st, c)[0]).toMatchObject({ found: [sc.points[0].notices[0].label, sc.points[0].notices[1].label], open: [] });
  });

  test('asked for in Frame, the notice counts as any other: no mark, and missed it is "Not yet"', async () => {
    const p = new ScriptedProvider([read(reply([true, true, false], [KEY, SECOND])), ack]);
    const st = (await submitAnswer(at(sc, [asked(sc, 'f-why')]), c, FULL, p, 5)).state;
    expect(st.points[0].read!.uncounted).toBeUndefined();
    expect(p.calls[0].user).toContain(`3. ${sc.points[0].notices[2].text}`);
    const v = viewOf(st, sc);
    expect(v.count).toBe('2 of 3 found');
    expect(v.rows.at(-1)).toEqual({ kind: 'missed', label: sc.points[0].notices[2].label, note: 'Not yet' });
  });

  test('handed over after a miss, it counts from then on: on the open count and in the next reading', async () => {
    const p = new ScriptedProvider([read(reply([false, true], ['', SECOND], 'novice', 'missing_idea')), { purpose: 'follow_up', reply: 'Who takes the first call?' }]);
    const st = (await submitAnswer(at(sc), c, 'Neither team has seen the term.', p, 5)).state;
    const pt = st.points[0];
    // The fact came with the follow-up (R-T20-2), so the notice counts now.
    expect(pt.gave).toEqual(['f-why']);
    expect(pt.read!.uncounted).toBeUndefined();
    expect(viewOf(st, sc).count).toBe('1 of 3 found');
    const q = new ScriptedProvider([read(reply([true, false, false], [KEY])), ack]);
    const after = (await submitAnswer(st, c, `${KEY}.`, q, 6)).state;
    expect(q.calls[0].user).toContain(`3. ${sc.points[0].notices[2].text}`);
    expect(viewOf(after, sc).count).toBe('2 of 3 found');
  });

  test('a reply sized for every notice is not the reading\'s shape: the length is the kept notices\', set in code', async () => {
    // A reader that answers for the three notices, as if it had been shown the dropped one: refused by the schema, every time.
    const p = new ScriptedProvider(Array.from({ length: 4 }, () => read(reply([true, true, true], [KEY, SECOND, 'Dana is paid on signature']))));
    const r = await submitAnswer(at(sc), c, FULL, p, 5);
    expect(r.couldNotAssess ?? r.failure).toBeTruthy();
    expect(r.state.points[0].read).toBeUndefined();
  });

  test('the reading maps back onto the point\'s own notices when the dropped notice sits between two kept ones', async () => {
    // Notice 2 of 3 dropped: the reply's second entry is the point's third notice.
    const mid = relying({ 0: { 1: ['f-why'] } }, { 0: ['f-why'] });
    const cm = content.withScenarios([mid]);
    const THIRD = 'Dana is paid on signature';
    const p = new ScriptedProvider([read(reply([true, true], [KEY, THIRD])), ack]);
    const st = (await submitAnswer(at(mid), cm, `${KEY}, and ${THIRD}.`, p, 5)).state;
    const call = p.calls.find((x) => x.purpose === 'read_answer')!;
    expect(call.user).toContain(`2. ${mid.points[0].notices[2].text}`);
    expect(call.user).not.toContain(mid.points[0].notices[1].text);
    const read0 = st.points[0].read!;
    expect(read0.found.map((f) => f?.text ?? null)).toEqual([KEY, null, THIRD]);
    expect(read0.uncounted).toEqual([1]);
    expect(viewOf(st, mid).rows.map((r) => ('label' in r ? r.label : r.kind))).toEqual([mid.points[0].notices[0].label, mid.points[0].notices[2].label]);
  });

  test('placement is unaffected by a model that would weigh the notice: the reader never sees it (R-T20-3, R2; re-review N2)', async () => {
    // A reader that places lower whenever the notice's words are in front of it, and marks it missing; it answers to whatever length the
    // reading asks for.
    const text = sc.points[0].notices[2].text;
    const weighing = (): Provider => ({
      id: 'scripted', model: 'weighing', listModels: async () => ({ ok: true, value: [] }),
      text: async () => ({ ok: true, value: 'You named who carries it.' }),
      structured: async <T,>(req: StructuredRequest<T>) => {
        const sees = req.user.includes(text) || req.system.includes(text);
        for (const shown of [[true, true], [true, true, false]]) {
          const parsed = req.schema.safeParse(reply(shown, [KEY, SECOND], sees ? 'novice' : 'expert'));
          if (parsed.success) return { ok: true as const, value: parsed.data };
        }
        return { ok: false as const, reason: 'unusable' as const, message: 'shape' };
      },
    });
    const st = (await submitAnswer(at(sc), c, FULL, weighing(), 5)).state.points[0];
    expect(st.read!.placement).toBe('expert');
    expect(capPlacement(st, st.read!.placement)).toBe('expert');
    // Asked for in Frame, the same reader sees it and weighs it: the notice counts, as it should.
    const asked2 = (await submitAnswer(at(sc, [asked(sc, 'f-why')]), c, FULL, weighing(), 5)).state.points[0];
    expect(asked2.read!.placement).toBe('novice');
  });

  test('a closed point stays as it closed: a fact given at a later point does not reopen its count', async () => {
    const p = new ScriptedProvider([read(reply([true, true], [KEY, SECOND])), ack]);
    let st = (await submitAnswer(at(sc), c, FULL, p, 5)).state;
    st = nextPoint(st, c, 6);
    // The next point hands the why fact over, at its reveal.
    const later = relying({ 0: { 2: ['f-why'] } }, { 0: ['f-why'], 1: ['f-why'] });
    const cl = content.withScenarios([later]);
    st = pressHelp(st, cl, 'show', 7);
    expect(st.points[1].gave).toEqual(['f-why']);
    expect(uncountedNotices(st, later, 0)).toEqual([]);
    expect(viewOf(st, later).count).toBe('2 of 2 found');
  });

  test('the press is not asked on a notice that is not counted', async () => {
    // Point 3 presses on its second notice ("Kept the cap a stated number"): a written point has no press today (a press is the
    // expert's), so the seed's is put back; here the notice rests on the how fact, not asked.
    const base = relying({ 2: { 1: ['f-how'] } }, { 2: ['f-how'] });
    const pr = ScenarioSchema.parse({ ...base, points: base.points.map((p, i) => (i === 2 ? { ...p, press: content.scenario('friday-signature').points[2].press } : p)) });
    const cp = content.withScenarios([pr]);
    const YES = 'Yes if Northwind confirms';
    // Dropped with its notice: the reading has two entries and no press line.
    const p = new ScriptedProvider([read(reply([true, false], [YES])), ack]);
    const st = (await submitAnswer(at(pr, [], 2), cp, `${YES} the account holds no personal data.`, p, 5)).state;
    const pt = st.points[2];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.pressed).toBeUndefined();
    expect(p.calls[0].system).not.toContain('(follow-up)');
    // Counted, it is pressed as before.
    const q = new ScriptedProvider([read(reply([true, false, false], [YES])), ack]);
    const counted = (await submitAnswer(at(pr, [asked(pr, 'f-how')], 2), cp, `${YES} the account holds no personal data.`, q, 5)).state;
    expect(counted.points[2].pressed).toBe(true);
  });

  test('a press on a notice after a dropped one is renumbered to its place among the kept notices', async () => {
    // Point 3 pressed on its third notice; its second rests on the how fact, not asked, and is dropped.
    const base = relying({ 2: { 1: ['f-how'] } }, { 2: ['f-how'] });
    const seedPress = content.scenario('friday-signature').points[2].press!;
    const pr = ScenarioSchema.parse({ ...base, points: base.points.map((p, i) => (i === 2 ? { ...p, press: { ...seedPress, notice: 2 } } : p)) });
    const cp = content.withScenarios([pr]);
    const YES = 'Yes if Northwind confirms';
    // Two entries: the key and the third notice, the press's, which the reply leaves unshown.
    const p = new ScriptedProvider([read(reply([true, false], [YES])), ack]);
    const st = (await submitAnswer(at(pr, [], 2), cp, `${YES} the account holds no personal data.`, p, 5)).state;
    const call = p.calls.find((x) => x.purpose === 'read_answer')!;
    // The reader sees the press's notice as the second listed, marked as the press's, and not the dropped one.
    expect(call.user).toContain(`2 (follow-up). ${pr.points[2].notices[2].text}`);
    expect(call.user).not.toContain(pr.points[2].notices[1].text);
    expect(call.system).toContain('marked "(follow-up)"');
    // Credited without the pressed notice: the press is asked, as on any pressed point.
    expect(st.points[2].pressed).toBe(true);
    expect(st.points[2].turns.at(-1)).toEqual({ role: 'mentor', kind: 'press', text: seedPress.question });
  });

  test('a stored scenario with no notice facts reads exactly as before', async () => {
    const old = writtenScenario('g-old');
    const co = content.withScenarios([old]);
    const p = new ScriptedProvider([read(reply([true, true, false], [KEY, SECOND])), ack]);
    const st = (await submitAnswer(at(old), co, FULL, p, 5)).state;
    expect(st.points[0].read!.uncounted).toBeUndefined();
    for (const n of old.points[0].notices) expect(p.calls[0].user).toContain(n.text);
    expect(viewOf(st, old).count).toBe('2 of 3 found');
  });
});

describe('a tick already drawn is not drawn in again where a notice is left out (review M1)', () => {
  test('the fresh ticks pair each label with its own notice in the stored read', () => {
    const sc = relying({ 0: { 1: ['f-why'] } });
    const span = (text: string) => ({ answer: 0, start: 0, end: text.length, text });
    const base: PointState = { followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [{ role: 'learner', text: 'x' }] };
    // Notices [key, the second (left out), the third (already found)]; the next read adds the key.
    const before: PointRead = { found: [null, null, span('third')], placement: null, reason: null, dropped: 0, uncounted: [1] };
    const after: PointRead = { ...before, found: [span('key'), null, span('third')] };
    const input = sessionReadInput({ ...base, read: after }, sc.points[0])!;
    expect(input.labels).toEqual([sc.points[0].notices[0].label, sc.points[0].notices[2].label]);
    expect(input.notices).toEqual([0, 2]);
    expect([...freshLabels(input, before)]).toEqual([sc.points[0].notices[0].label]);
    // With nothing left out, labels pair with notices by position, as before.
    expect(sessionReadInput({ ...base, read: { ...after, uncounted: undefined } }, sc.points[0])!.notices).toBeUndefined();
  });
});

describe('a point moved on with no read shows no label of a notice not counted (review M2)', () => {
  test('moved on after the first answer could not be assessed: those notices are kept on the point and left off its read', () => {
    const sc = relying({ 0: { 0: ['f-who'], 2: ['f-why'] } });
    const c = content.withScenarios([sc]);
    const st = skipPoint(at(sc), c, 5);
    const pt = st.points[0];
    expect(pt).toMatchObject({ done: true, outcome: null, uncounted: [0, 2] });
    expect(pt.read).toBeUndefined();
    const input = sessionReadInput(pt, sc.points[0])!;
    expect(input.labels).toEqual([sc.points[0].notices[1].label]);
    expect(pointView(input).rows).toEqual([{ kind: 'missed', label: sc.points[0].notices[1].label, note: 'Not yet' }]);
    // With every fact asked, every label shows, as before.
    const all = skipPoint(at(sc, [asked(sc, 'f-who'), asked(sc, 'f-why')]), c, 5).points[0];
    expect(all.uncounted).toBeUndefined();
    expect(sessionReadInput(all, sc.points[0])!.labels).toHaveLength(3);
  });
});

describe('a notice not counted is named on a closed point once the learner has its fact (copy batch 3, C3)', () => {
  test('hidden while open, or while the fact is still missing; named with C3, outside the count, once the fact is given or after "Show me"', async () => {
    const sc = relying({ 0: { 2: ['f-why'] } }, { 0: ['f-why'] });
    const c = content.withScenarios([sc]);
    const p = new ScriptedProvider([read(reply([true, true], [KEY, SECOND])), ack]);
    const st = (await submitAnswer(at(sc), c, FULL, p, 5)).state;
    const label = sc.points[0].notices[2].label;
    const rowsOf = (s: SessionState, pt = s.points[0]) => pointView(sessionReadInput(pt, sc.points[0], knownFacts(s, sc))!).rows;
    // Closed, the fact not given: hidden.
    expect(rowsOf(st).some((r) => 'label' in r && r.label === label)).toBe(false);
    // The fact given later (at a later point): named with C3, and still not in the count.
    const later = { ...st, points: st.points.map((x, i) => (i === 1 ? { ...x, gave: ['f-why'] } : x)) };
    expect(rowsOf(later).at(-1)).toEqual({ kind: 'missed', label, note: NOT_COUNTED_NOTE });
    expect(pointView(sessionReadInput(later.points[0], sc.points[0], knownFacts(later, sc))!).count).toBe('2 of 2 found');
    // Open, it is never named, the fact known or not.
    const open = { ...later.points[0], done: false };
    expect(rowsOf(later, open).some((r) => 'label' in r && r.label === label)).toBe(false);
    // After "Show me" on a point moved on with no read: named, whatever is known.
    const shown = { ...skipPoint(at(relying({ 0: { 2: ['f-why'] } })), c, 5).points[0], outcome: 'shown' as const };
    expect(rowsOf(st, shown).at(-1)).toEqual({ kind: 'missed', label, note: NOT_COUNTED_NOTE });
    expect(NOT_COUNTED_NOTE).toBe('Not counted: it rests on a fact you were not given.');
  });
});

describe('the reading prompt fits at its fullest (review M3)', () => {
  test('every role line at once, on every point of the content, a press and holding back together included, builds without overflow', () => {
    const whole = loadContent(wholeSetRaw());
    const frozen = testContent();
    const scenarios: [Scenario, ReturnType<typeof testContent>][] = [
      ...(['guided', 'supported', 'independent'] as const).flatMap((l) => whole.seeds(l).map((s): [Scenario, ReturnType<typeof testContent>] => [s, whole])),
      ...(['guided', 'supported', 'independent'] as const).flatMap((l) => frozen.seeds(l).map((s): [Scenario, ReturnType<typeof testContent>] => [s, frozen])),
      [writtenScenario('g-fit'), content.withScenarios([writtenScenario('g-fit')])],
      // The learner's own scenario carries its own reader lines and rules.
      [ownScenario(), withOwn(ownScenario())],
    ];
    const earlier = [{ point: 0, answers: ['An earlier answer.'] }];
    const press = frozen.scenario('friday-signature').points[2].press!;
    let built = 0;
    for (const [s, cs] of scenarios) {
      for (const p0 of s.points) {
        // A press on every point in full, so the follow-up line is in too; the key unfound, every other notice but the press found.
        const p = p0.depth === undefined && p0.notices.length > press.notice ? { ...p0, press } : p0;
        const found = p.notices.map((_, i) => i !== 0 && i !== p.press?.notice);
        // The longest of the role's lines that can stand together: carried, already found, the key, the press, and holding back (or,
        // on a point where less is the call, its two lines). A notice not counted adds nothing: it is dropped from the reading (re-review N2).
        const r = readAnswerPrompt(s, cs.habit(p.habit), p, 'x'.repeat(1500), ['mentor: a question'], found, earlier, { holdingBack: p.depth === undefined });
        if (p.notices.length > 1) expect(r.system).toContain('Do not judge notices marked already found');
        built++;
      }
    }
    expect(built).toBeGreaterThanOrEqual(6);
  });
});

describe('a key notice resting on a fact the learner lacks', () => {
  const sc = relying({ 0: { 0: ['f-who'] } }, { 0: ['f-who'] });
  const c = content.withScenarios([sc]);

  test('a miss is not held against them: the fact, the question again, and no follow-up used; then credited unaided', async () => {
    const p = new ScriptedProvider([read(reply([false, true, false], ['', SECOND], 'novice', 'missing_idea'))]);
    const st = (await submitAnswer(at(sc), c, 'Neither team has seen the term.', p, 5)).state;
    const pt = st.points[0];
    expect(p.calls.map((x) => x.purpose)).toEqual(['read_answer']);
    expect(pt).toMatchObject({ followUps: 0, help: [], done: false, gave: ['f-who'] });
    expect(pt.turns.slice(-2)).toEqual([
      { role: 'colleague', text: factOf(sc, 'f-who').text },
      { role: 'mentor', kind: 'question', text: sc.points[0].question },
    ]);
    const q = new ScriptedProvider([read(reply([true, true, false], [KEY, SECOND])), ack]);
    const after = (await submitAnswer(st, c, FULL, q, 6)).state.points[0];
    expect(after).toMatchObject({ done: true, outcome: 'unaided', followUps: 0 });
  });

  test('asked for in Frame, a miss on it is a miss: the follow-up', async () => {
    const p = new ScriptedProvider([read(reply([false, true, false], ['', SECOND], 'novice', 'missing_idea')), { purpose: 'follow_up', reply: 'Who takes the first call?' }]);
    const pt = (await submitAnswer(at(sc, [asked(sc, 'f-who')]), c, 'Neither team has seen the term.', p, 5)).state.points[0];
    expect(pt).toMatchObject({ followUps: 1, help: ['nudge'] });
  });

  test('found anyway, it credits as on any point', async () => {
    const p = new ScriptedProvider([read(reply([true, true, false], [KEY, SECOND])), ack]);
    const pt = (await submitAnswer(at(sc), c, FULL, p, 5)).state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.turns.filter((t) => t.role === 'colleague')).toEqual([]);
  });

  /** The re-ask as every path ends it: the fact, then the question, no follow-up, nothing of the ladder said or passed over. */
  const reAsked = (st: SessionState) => {
    const pt = st.points[0];
    expect(pt).toMatchObject({ followUps: 0, help: [], done: false, gave: ['f-who'] });
    expect(pt.turns.slice(-2)).toEqual([
      { role: 'colleague', text: factOf(sc, 'f-who').text },
      { role: 'mentor', kind: 'question', text: sc.points[0].question },
    ]);
    return pt;
  };

  test('"I\'m not sure", "Nudge me" and "Make it smaller" re-ask at no cost too, as a miss does (R-T20-3, R1a); "Show me" shows', async () => {
    const unsure = reAsked(pressUnsure(at(sc), c, 5));
    expect(unsure.turns.at(-3)).toEqual({ role: 'learner', text: UNSURE_TEXT });
    reAsked(pressHelp(at(sc), c, 'nudge', 5));
    reAsked(pressHelp(at(sc), c, 'smaller', 5));
    // Typed, and through the worded press on a written point: the same, with no call (the re-ask is the question, not a line to word).
    const p = new ScriptedProvider([]);
    reAsked((await submitAnswer(at(sc), c, "I'm not sure", p, 5)).state);
    reAsked((await pressWorded(at(sc), c, 'unsure', p, 5)).state);
    expect(p.calls).toEqual([]);
    expect(pressHelp(at(sc), c, 'show', 5).points[0]).toMatchObject({ done: true, outcome: 'shown', gave: ['f-who'] });
    // After the re-ask the key counts: "I'm not sure" now says the nudge and uses a follow-up (the ladder is whole).
    const next = pressUnsure(pressUnsure(at(sc), c, 5), c, 6).points[0];
    expect(next).toMatchObject({ followUps: 1, help: ['nudge'] });
    expect(next.turns.at(-1)).toMatchObject({ role: 'mentor', kind: 'nudge' });
  });

  test('a help button the learner pressed counts as help though it only handed over the facts; the mentor\'s own re-ask stays free (finding (e))', async () => {
    const HIT = read(reply([true, true, false], [KEY, SECOND], 'expert'));
    const MISS = read(reply([false, true, false], ['', SECOND], 'novice', 'missing_idea'));
    const close = async (st: SessionState) => {
      const done = (await submitAnswer(st, c, FULL, new ScriptedProvider([HIT, ack]), 6)).state;
      const pt = done.points[0];
      const evidence = applySession([], { ...done, updatedAt: 7 }, sc).find((r) => r.habit === sc.points[0].habit)!.evidence[0];
      return { outcome: pt.outcome, followUps: pt.followUps, help: pt.help, rung: capPlacement(pt, pt.read!.placement), practised: practised(evidence) };
    };
    // Pressed: with help, Competent at most, and no line of the ladder used up (the re-ask said none of them).
    expect(await close(pressHelp(at(sc), c, 'nudge', 5))).toEqual({ outcome: 'with_help', followUps: 0, help: [], rung: 'competent', practised: true });
    expect(await close(pressUnsure(at(sc), c, 5))).toEqual({ outcome: 'with_help', followUps: 0, help: [], rung: 'competent', practised: true });
    // "Make it smaller" answered only with the facts counts as the help given, a nudge, for no smaller question was asked (ruling
    // on review 2, M-6): practiced, as after one nudge, and stored as one.
    const smaller = await pressHelp(at(sc), c, 'smaller', 5);
    expect(smaller.points[0].handedHelp).toEqual(['nudge']);
    expect(await close(smaller)).toEqual({ outcome: 'with_help', followUps: 0, help: [], rung: 'competent', practised: true });
    // The mentor's own re-ask after a miss (R-T20-3): free, as before.
    const missed = (await submitAnswer(at(sc), c, 'Neither team has seen the term.', new ScriptedProvider([MISS]), 5)).state;
    expect(await close(missed)).toEqual({ outcome: 'unaided', followUps: 0, help: [], rung: 'expert', practised: true });
    // The ladder after a pressed re-ask is whole: the next "I'm not sure" says the nudge and uses a follow-up.
    expect(pressUnsure(pressHelp(at(sc), c, 'nudge', 5), c, 6).points[0]).toMatchObject({ followUps: 1, help: ['nudge'] });
  });

  test('the same answers, asked in Frame or not: what each path yields (review I2, kept by R-T20-3 R1)', async () => {
    const MISS = read(reply([false, true, false], ['', SECOND], 'novice', 'missing_idea'));
    const HIT = read(reply([true, true, false], [KEY, SECOND], 'expert'));
    const play = async (ask: Asked[], first: 'miss' | 'unsure') => {
      const p = new ScriptedProvider([...(first === 'miss' ? [MISS] : []), { purpose: 'follow_up', reply: 'Who takes the first call?' }, HIT, ack]);
      let st = at(sc, ask);
      st = first === 'miss' ? (await submitAnswer(st, c, 'Neither team has seen the term.', p, 5)).state : pressUnsure(st, c, 5);
      const pt = (await submitAnswer(st, c, FULL, p, 6)).state.points[0];
      return { outcome: pt.outcome, followUps: pt.followUps, rung: capPlacement(pt, pt.read!.placement) };
    };
    // Not asked: a miss costs nothing, and the full answer then reads unaided, Expert. "I'm not sure", a button the learner pressed,
    // counts as help (the design session's ruling on hands-on finding (e), PRD §6.5): with help, Competent at most, no follow-up used.
    expect(await play([], 'miss')).toEqual({ outcome: 'unaided', followUps: 0, rung: 'expert' });
    expect(await play([], 'unsure')).toEqual({ outcome: 'with_help', followUps: 0, rung: 'competent' });
    // Asked in Frame: the same miss is a miss (the nudge), and the same full answer reads with help, Competent at most.
    expect(await play([asked(sc, 'f-who')], 'miss')).toEqual({ outcome: 'with_help', followUps: 1, rung: 'competent' });
    expect(await play([asked(sc, 'f-who')], 'unsure')).toEqual({ outcome: 'with_help', followUps: 1, rung: 'competent' });
  });
});
