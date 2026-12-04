import { z } from 'zod';
import { afterEach, describe, expect, test } from 'vitest';
import { rawTestContent, testContent } from '@/test-content';
import { loadContent, type Content } from '@/content/load';
import { wholeSetRaw } from '@/content/whole-set';
import { DEVICE, FOLLOW_UP } from '@/config/thresholds';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { MAX_ANSWER_CHARS, MODEL_QUOTE_SHOWN_CHARS } from '@/engine/budget';
import {
  CARRIED_ASK,
  markPending,
  nextPoint,
  nextStep,
  openPoint,
  PAUSE_LINE,
  pauseShown,
  pressHelp,
  sessionDeviceReads,
  pressUnsure,
  readAnswer,
  readPressReply,
  firstParagraph,
  FOLLOW_UP_FOR_GAP,
  habitAtWork,
  splitAcknowledgement,
  resumeSession,
  skipPoint,
  submitAnswer,
  type Gap,
  type Input,
  type PointWay,
  type Reading,
} from '@/engine/analyse';
import { startSession, toAnalyse, type PointState, type SessionState, type Turn } from '@/engine/session';
import { capPlacement, ENDING_FOR_MODEL } from '@/engine/ladder';
import { answersOn, UNSURE_TEXT, type QuoteSpan } from '@/engine/quote';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider } from '@/provider/types';
import { ownScenario, withOwn } from '@/engine/own/own-test-kit';
import { OWN_RULES } from '@/engine/own/read';
import { ScenarioSchema, type Point, type PointDepth, type Scenario } from '@/content/schema';
import { acknowledgePrompt, EARLIER_HEADING, hasNothingEntry, readAnswerPrompt, sessionNarrativePrompt } from '@/engine/prompts';
import { ending, fixedReason, lessFixedReason } from '@/engine/ladder';
import { depthSourceLine, DIMENSION_ASK, FULL_HERE, fullHere, LESS_LEVELS, LESS_NUDGE, LESS_SMALLER, lessReveal, MODEL_PLACED, MODEL_REASON, WEIGHED_HOLDING_BACK, WORTH_PRESSING } from '@/engine/less-point';
import { MAX_REASKS } from '@/provider/retry';
import { BRINGS_OUT_FACT, DOES_IT_MATTER } from '@/engine/followup';
import pin from '@/engine/fixtures/read-before-less.json';
import { deviceRead, unsureRead, type DeviceRead } from '@/engine/device-read';
import { holdBackOpener } from '@/engine/opener';
import { applySession, practised } from '@/engine/progress';

const content = testContent();
const s = content.scenario('friday-signature');
const spec0 = s.points[0];
const card0 = content.habit(spec0.habit);
const crit0 = card0.criteria.find((c) => c.id === spec0.target)!;
/** The device's sentence after a crediting acknowledgement at point 0 (Task 11). */
const LINE0 = habitAtWork(card0.name);
const LINE1 = habitAtWork(content.habit(s.points[1].habit).name);

const fresh = (over: Partial<PointState> = {}): PointState => ({ followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [], ...over });
const SPAN: QuoteSpan = { answer: 0, start: 0, end: 19, text: 'support and finance' };
/** A reading as nextStep sees it: `shows` follows the ticks the app could back. */
const asReading = (found: (QuoteSpan | null)[], gap: Reading['gap'] = 'incomplete'): Reading => ({
  shows: found.map((f) => f !== null),
  found,
  gap,
  touched: [],
  placement: 'expert',
  dropped: 0,
  carriedKey: null,
});
const hit = asReading([SPAN, null, null]);
const miss = asReading([null, null, null], 'missing_idea');
const given = (r: Reading): Input => ({ kind: 'reading', reading: r });

const analysing = (): SessionState => openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
const read = (reply: unknown): ScriptEntry => ({ purpose: 'read_answer', reply });
/** The model's reply to a reading: one { shown, quote } per notice, and a placement on the habit's levels. */
const replyOf = (shown: boolean[], quotes: string[] = [], placement = 'expert', touched: string[] = []) => ({
  specifics: shown.map((v, i) => ({ shown: v, quote: quotes[i] ?? '' })),
  gap: shown[0] ? 'none' : 'missing_idea',
  touched,
  placement,
});
const reading = (shown: boolean[], quotes: string[] = [], placement = 'expert'): ScriptEntry => read(replyOf(shown, quotes, placement));
const MISS = [false, false, false];
const readCalls = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'read_answer').length;

describe('nextStep ladder', () => {
  const rows: [string, Partial<PointState>, Input, string, Partial<PointState>][] = [
    ['reading true, no follow-ups', {}, given(hit), 'acknowledge', { done: true, outcome: 'unaided', followUps: 0 }],
    ['reading true, one follow-up', { followUps: 1, help: ['nudge'] }, given(hit), 'acknowledge', { done: true, outcome: 'with_help', followUps: 1 }],
    ['reading true, two follow-ups', { followUps: 2, help: ['nudge', 'smaller'] }, given(hit), 'acknowledge', { done: true, outcome: 'with_help', followUps: 2 }],
    ['reading false, 0', {}, given(miss), 'nudge', { followUps: 1, help: ['nudge'], done: false }],
    ['reading false, 1', { followUps: 1, help: ['nudge'] }, given(miss), 'smaller', { followUps: 2, help: ['nudge', 'smaller'], done: false }],
    ['reading false, 2', { followUps: 2, help: ['nudge', 'smaller'] }, given(miss), 'reveal', { done: true, outcome: 'shown', followUps: 2 }],
    ['unsure, 0', {}, { kind: 'unsure' }, 'nudge', { followUps: 1, help: ['nudge'] }],
    ['unsure, 1', { followUps: 1, help: ['nudge'] }, { kind: 'unsure' }, 'smaller', { followUps: 2 }],
    ['unsure, 2', { followUps: 2, help: ['nudge', 'smaller'] }, { kind: 'unsure' }, 'reveal', { done: true, outcome: 'shown' }],
    ['help nudge, 0', {}, { kind: 'help', help: 'nudge' }, 'nudge', { followUps: 1, help: ['nudge'] }],
    ['help nudge, 1', { followUps: 1, help: ['nudge'] }, { kind: 'help', help: 'nudge' }, 'smaller', { followUps: 2, help: ['nudge', 'smaller'] }],
    ['help nudge, 2', { followUps: 2, help: ['nudge', 'smaller'] }, { kind: 'help', help: 'nudge' }, 'reveal', { done: true, outcome: 'shown' }],
    ['help smaller, 0', {}, { kind: 'help', help: 'smaller' }, 'smaller', { followUps: 1, help: ['smaller'] }],
    ['help smaller, 1', { followUps: 1, help: ['nudge'] }, { kind: 'help', help: 'smaller' }, 'smaller', { followUps: 2, help: ['nudge', 'smaller'] }],
    ['help smaller, 2', { followUps: 2, help: ['nudge', 'smaller'] }, { kind: 'help', help: 'smaller' }, 'reveal', { done: true, outcome: 'shown' }],
    ['help show, 0', {}, { kind: 'help', help: 'show' }, 'reveal', { done: true, outcome: 'shown', followUps: 0 }],
    ['help show, 1', { followUps: 1, help: ['nudge'] }, { kind: 'help', help: 'show' }, 'reveal', { done: true, outcome: 'shown', followUps: 1 }],
    ['help show, 2', { followUps: 2, help: ['nudge', 'smaller'] }, { kind: 'help', help: 'show' }, 'reveal', { done: true, outcome: 'shown', followUps: 2 }],
  ];
  test.each(rows)('%s', (_name, start, input, say, expected) => {
    const before = fresh(start);
    const snapshot = structuredClone(before);
    const st = nextStep(before, input)!;
    expect(st.say).toBe(say);
    expect(st.point).toMatchObject(expected);
    expect(before).toEqual(snapshot);
  });

  test.each<[string, Input]>([
    ['reading', given(hit)],
    ['unsure', { kind: 'unsure' }],
    ['help', { kind: 'help', help: 'show' }],
  ])('a done point returns null for %s', (_n, input) => {
    expect(nextStep(fresh({ done: true, outcome: 'shown', followUps: 2 }), input)).toBeNull();
  });

  test('a learner who is never sure reaches the reveal after exactly two follow-ups', () => {
    let p = fresh();
    const said: string[] = [];
    while (!p.done) {
      const st = nextStep(p, { kind: 'unsure' })!;
      said.push(st.say);
      p = st.point;
    }
    expect(said).toEqual(['nudge', 'smaller', 'reveal']);
    expect(p.outcome).toBe('shown');
    expect(p.followUps).toBe(2);
  });

  test('no sequence of six inputs produces a third follow-up or a second outcome', () => {
    const inputs: Input[] = [
      given(hit),
      given(miss),
      { kind: 'unsure' },
      { kind: 'help', help: 'nudge' },
      { kind: 'help', help: 'smaller' },
      { kind: 'help', help: 'show' },
    ];
    let sequences = 0;
    const walk = (p: PointState, depth: number) => {
      if (depth === 6) {
        sequences++;
        expect(p.done).toBe(true);
        return;
      }
      for (const input of inputs) {
        const st = nextStep(p, input);
        if (p.done) {
          expect(st).toBeNull();
          walk(p, depth + 1);
          continue;
        }
        expect(st).not.toBeNull();
        const q = st!.point;
        expect(q.followUps).toBeLessThanOrEqual(2);
        expect(q.help.length).toBe(q.followUps);
        expect(q.followUps).toBeGreaterThanOrEqual(p.followUps);
        if (p.outcome !== null) expect(q.outcome).toBe(p.outcome);
        expect(q.done).toBe(q.outcome !== null);
        walk(q, depth + 1);
      }
    };
    walk(fresh(), 0);
    expect(sequences).toBe(6 ** 6);
  });
});

describe('readAnswer', () => {
  const NONE = [null, null, null];
  const ask = (p: ScriptedProvider, answer = 'x') => readAnswer(p, s, card0, spec0, answer, [], [answer], NONE);
  const hitReply = replyOf([true, false, false], ['x']);
  test('a reading whose specifics length differs from the notices is unusable', async () => {
    const short = read({ ...hitReply, specifics: [{ shown: true, quote: 'x' }] });
    const p = new ScriptedProvider([short, short, short]);
    expect(await ask(p)).toMatchObject({ ok: false, reason: 'unusable' });
  });
  test.each([
    ['a touched that is not an array of strings', { ...hitReply, touched: [3] }],
    ['a quote over 2,000 characters', replyOf([true, false, false], ['q'.repeat(2001)])],
    ['an unknown gap', { ...hitReply, gap: 'nope' }],
    ['an unknown placement', { ...hitReply, placement: 'master' }],
    ['no placement', { ...hitReply, placement: undefined }],
  ])('%s is unusable', async (_n, bad) => {
    const p = new ScriptedProvider([read(bad), read(bad), read(bad)]);
    expect(await ask(p)).toMatchObject({ ok: false, reason: 'unusable' });
  });
  test('a touched id that is not a habit of the scenario is dropped; the reading is accepted, with no re-ask', async () => {
    const reply = { ...replyOf([true, false, false], ['x'], 'competent'), touched: ['why-now', 'scenario-based-contigency-planning'] };
    const p = new ScriptedProvider([read(reply)]);
    const r = await ask(p);
    expect(readCalls(p)).toBe(1);
    expect(r).toMatchObject({ ok: true, value: { shows: [true, false, false], gap: 'none', touched: ['why-now'], placement: 'competent', droppedTouched: ['scenario-based-contigency-planning'] } });
  });
  test('an unknown id written twice in one reply is dropped once', async () => {
    const r = await ask(new ScriptedProvider([read({ ...hitReply, touched: ['typo', 'why-now', 'typo'] })]));
    expect(r).toMatchObject({ ok: true, value: { touched: ['why-now'], droppedTouched: ['typo'] } });
  });
  test('a reading through the uncounted-notice path (a notice not asked of the learner) still carries the dropped id', async () => {
    const two = replyOf([true, false], ['x']);
    const p = new ScriptedProvider([read({ ...two, touched: ['why-now', 'typo'] })]);
    const r = await readAnswer(p, s, card0, spec0, 'x', [], ['x'], NONE, undefined, [], { uncounted: [2] });
    expect(r).toMatchObject({ ok: true, value: { shows: [true, false, false], touched: ['why-now'], droppedTouched: ['typo'] } });
  });
  test('a reading with no unknown touched id records nothing dropped', async () => {
    const r = await ask(new ScriptedProvider([read({ ...hitReply, touched: ['why-now'] })]));
    expect(r.ok && 'droppedTouched' in r.value).toBe(false);
  });
  test('the leniency is limited to touched: any other bad field, beside an unknown touched id, is still unusable', async () => {
    const odd = { touched: ['why-now', 'not-a-habit'] };
    for (const bad of [
      { ...hitReply, ...odd, gap: 'nope' },
      { ...hitReply, ...odd, placement: 'master' },
      { ...hitReply, ...odd, specifics: [{ shown: true, quote: 'x' }] },
    ]) {
      const p = new ScriptedProvider([read(bad), read(bad), read(bad)]);
      expect(await ask(p)).toMatchObject({ ok: false, reason: 'unusable' });
    }
  });
  test('a well-formed reading with a 300-character quote and scenario habits is usable', async () => {
    const answer = Array.from({ length: 60 }, (_, i) => `w${String(i).padStart(3, '0')}`).join(' ').slice(0, 299) + '.';
    expect(answer).toHaveLength(300);
    const good = { ...replyOf([true, false, false], [answer], 'competent'), touched: ['why-now', 'offer-a-yes-if'] };
    const r = await ask(new ScriptedProvider([read(good)]), answer);
    // The span is the run of words; the closing full stop is not a word.
    const span = { answer: 0, start: 0, end: 299, text: answer.slice(0, 299) };
    expect(r).toEqual({
      ok: true,
      value: { shows: [true, false, false], found: [span, null, null], gap: 'none', touched: ['why-now', 'offer-a-yes-if'], placement: 'competent', dropped: 0, carriedKey: null },
    });
  });
  test('a long model quote is not rejected, and only the learner’s own words are kept from it', async () => {
    const answer = `${Array.from({ length: 70 }, (_, i) => `w${i}`).join(' ')}.`;
    const quote = `${answer} And then the model added words of its own.`;
    expect(quote.length).toBeGreaterThan(300);
    const r = await ask(new ScriptedProvider([reading([true, false, false], [quote])]), answer);
    expect(r.ok && r.value.found[0]).toEqual({ answer: 0, start: 0, end: answer.length - 1, text: answer.slice(0, -1) });
    expect(JSON.stringify(r)).not.toContain('model added');
  });
  test('the reading schema can be sent to a provider as JSON Schema', async () => {
    const p = new ScriptedProvider([read(hitReply)]);
    let schema: unknown;
    const orig = p.structured.bind(p);
    p.structured = ((req) => ((schema = req.schema), orig(req))) as typeof p.structured;
    await ask(p);
    expect(() => z.toJSONSchema(schema as z.ZodType)).not.toThrow();
  });
  test('uses the read_answer purpose and 700 tokens', async () => {
    const p = new ScriptedProvider([read(hitReply)]);
    const seen: number[] = [];
    const orig = p.structured.bind(p);
    p.structured = ((req) => (seen.push(req.maxTokens), orig(req))) as typeof p.structured;
    await ask(p);
    expect(p.calls[0].purpose).toBe('read_answer');
    expect(seen).toEqual([700]);
  });
});

describe('submitAnswer', () => {
  test('an unusable reading records no outcome and uses no follow-up', async () => {
    const st = analysing();
    const bad = read({ nonsense: true });
    const p = new ScriptedProvider([bad, bad, bad]);
    const r = await submitAnswer(st, content, 'x', p, 5);
    expect(r.couldNotAssess).toBe(true);
    expect(r.failure).toBeUndefined();
    expect(r.state.points[0]).toEqual({ ...st.points[0], pending: false });
    expect(r.state.points[0]).toMatchObject({ followUps: 0, outcome: null, done: false, help: [] });
    expect(r.state.touched).toEqual([]);
    expect(readCalls(p)).toBe(3);
  });

  test.each(['auth', 'rate_limit', 'network', 'provider', 'refused'] as const)(
    'a %s failure keeps the point as it was, with no learner turn, so a retry does not duplicate it',
    async (reason) => {
      let st = analysing();
      st = pressUnsure(st, content, 4); // one follow-up already used
      const before = st.points[0];
      const p = new ScriptedProvider([read({ fail: reason })]);
      const r = await submitAnswer(st, content, 'my answer', p, 6);
      expect(r.failure).toBe(reason);
      expect(r.couldNotAssess).toBeUndefined();
      expect(r.state.points[0]).toEqual({ ...before, pending: false });
      expect(r.state.points[0].followUps).toBe(1);

      const retry = new ScriptedProvider([reading(MISS)]);
      const r2 = await submitAnswer(r.state, content, 'my answer', retry, 8);
      expect(r2.state.points[0].turns.filter((t) => t.role === 'learner' && t.text === 'my answer')).toHaveLength(1);
      expect(r2.state.points[0].followUps).toBe(2);
    },
  );

  test('a second submit while one is pending is ignored and makes no model call', async () => {
    const pending = markPending(analysing(), 4);
    expect(pending.points[0].pending).toBe(true);
    const p = new ScriptedProvider([reading([true, false, false], ['again']), { purpose: 'acknowledge', reply: 'ok' }]);
    const r = await submitAnswer(pending, content, 'again', p, 5);
    expect(r.state).toBe(pending);
    expect(p.calls).toHaveLength(0);
  });

  test('a hit with no follow-ups closes unaided with a streamed acknowledgement', async () => {
    const st = analysing();
    const p = new ScriptedProvider([read(replyOf([true, false, false], ['support and finance'], 'expert', ['who-else-is-affected', 'why-now'])), { purpose: 'acknowledge', reply: 'You named support and finance.' }]);
    const r = await submitAnswer(st, content, '  support and finance  ', p, 5);
    const pt = r.state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided', followUps: 0, pending: false });
    expect(pt.turns.slice(-2)).toEqual([
      { role: 'learner', text: 'support and finance' },
      // The model's words, then the device's sentence naming the card (Task 11).
      { role: 'mentor', kind: 'acknowledge', text: `You named support and finance. ${LINE0}` },
    ]);
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_answer', 'acknowledge']);
    expect(r.state.touched).toEqual(['who-else-is-affected', 'why-now']);
    expect(r.state.updatedAt).toBe(5);
  });

  test.each<[string, unknown, string, string]>([
    ['the call fails and the quote is in the answer', { fail: 'network' }, 'I think we need support and finance', 'You have it: "support and finance".'],
    ['the call returns empty text and the quote is in the answer', '  ', 'I think we need support and finance', 'You have it: "support and finance".'],
    ['the call fails and the quoted sentence ends with its own full stop', { fail: 'network' }, 'Support and finance pay.', 'You have it: "Support and finance pay."'],
    ['the call fails and the quoted sentence ends with a question mark', { fail: 'network' }, 'Who pays?', 'You have it: "Who pays?"'],
  ])('fallback acknowledgement when %s', async (_n, reply, answer, expected) => {
    const quote = expected.match(/"(.*)"/)![1];
    const p = new ScriptedProvider([reading([true, false, false], [quote]), { purpose: 'acknowledge', reply }]);
    const r = await submitAnswer(analysing(), content, answer, p, 5);
    expect(r.state.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
    // The device's own line, then the device's sentence naming the card.
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `${expected} ${LINE0}` });
    expect(r.failure).toBeUndefined();
  });

  // Before quotes were checked on the device, a quote the learner never wrote fell back to "You have it.".
  // Now such a reading is asked for again and, if it never quotes the learner, cannot be assessed: no
  // acknowledgement of any kind quotes words the learner did not write.
  test.each<[string, unknown]>([
    ['the call fails', { fail: 'network' }],
    ['the call returns empty text', ''],
  ])('fallback acknowledgement when %s and the quote is not in the answer: never shown', async (_n, reply) => {
    const p = new ScriptedProvider([...[0, 1, 2].map(() => reading([true, false, false], ['support and finance'])), { purpose: 'acknowledge', reply }]);
    const r = await submitAnswer(analysing(), content, 'the other teams', p, 5);
    expect(r.couldNotAssess).toBe(true);
    expect(r.state.points[0].turns.some((t) => t.kind === 'acknowledge')).toBe(false);
    expect(JSON.stringify(r.state)).not.toContain('support and finance');
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_answer', 'read_answer', 'read_answer']);
  });

  test('acknowledgement deltas reach onText, and omitting it still works', async () => {
    const deltas: string[] = [];
    const p = new ScriptedProvider([reading([true, false, false], ['support and finance']), { purpose: 'acknowledge', reply: 'You named support.' }]);
    await submitAnswer(analysing(), content, 'support and finance', p, 5, (d) => deltas.push(d));
    expect(deltas.join('')).toBe('You named support.');
    const q = new ScriptedProvider([reading([true, false, false], ['support and finance']), { purpose: 'acknowledge', reply: 'Fine.' }]);
    const r = await submitAnswer(analysing(), content, 'support and finance', q, 5);
    expect(r.state.points[0].turns.at(-1)!.text).toBe(`Fine. ${LINE0}`);
  });

  test('a clean acknowledgement streams the same partials as before the check on another script: word by word', async () => {
    const pieces = ['You named ', 'support and finance ', 'as the two teams who ', 'carry the cost once the ', 'customer leaves early, ', 'and why. ', 'That holds.'];
    const whole = pieces.join('');
    const scripted = new ScriptedProvider([reading([true, false, false], ['support and finance'])]);
    const p: Provider = {
      id: 'scripted', model: 'scripted', listModels: () => scripted.listModels(), structured: (req) => scripted.structured(req),
      text: async (req) => {
        for (const d of pieces) req.onText?.(d);
        return { ok: true, value: whole };
      },
    };
    const now: string[] = [];
    await submitAnswer(analysing(), content, 'support and finance', p, 5, (d, how) => void now.push(how?.replace ? `REPLACE:${d}` : d));
    // The pipeline as it stood before this work: the first paragraph's cut over the hold-back that takes a praise opener off.
    const before: string[] = [];
    const held = holdBackOpener((d) => before.push(d))!;
    const first = firstParagraph(held.onText)!;
    for (const d of pieces) first(d);
    held.end();
    expect(now).toEqual(before);
    expect(now.length).toBeGreaterThan(1);
  });

  test('misses climb nudge, smaller, reveal with the criterion text', async () => {
    let st = analysing();
    const p = new ScriptedProvider([reading(MISS), reading(MISS), reading(MISS)]);
    const kinds: (string | undefined)[] = [];
    for (const a of ['one', 'two', 'three']) {
      st = (await submitAnswer(st, content, a, p, 5)).state;
      kinds.push(st.points[0].turns.at(-1)!.kind);
    }
    expect(kinds).toEqual(['nudge', 'smaller', 'reveal']);
    const turns = st.points[0].turns;
    expect(turns[2].text).toBe(crit0.nudge);
    expect(turns[4].text).toBe(crit0.smaller_steps[0]);
    expect(turns[6].text).toBe(`${spec0.reveal}\n\n${crit0.reasoning}`);
    expect(st.points[0]).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
  });

  test('a hit after a follow-up is with_help', async () => {
    let st = pressUnsure(analysing(), content, 4);
    const p = new ScriptedProvider([reading([true, false, false], ['support']), { purpose: 'acknowledge', reply: 'Yes.' }]);
    st = (await submitAnswer(st, content, 'support', p, 6)).state;
    expect(st.points[0]).toMatchObject({ done: true, outcome: 'with_help', followUps: 1 });
  });

  test('drops accumulate across answers, each with the point it was named at', async () => {
    const st0 = analysing();
    const p = new ScriptedProvider([
      read(replyOf([true, false, false], ['a'], 'expert', ['typo-one'])),
      read(replyOf([true, false, false], ['b'], 'expert', ['typo-two', 'typo-two'])),
    ]);
    // The first answer is read at point 0 and, the key found, the point closes; the learner moves on, and the next is read at point 1.
    const r1 = await submitAnswer(st0, content, 'a', p, 5);
    expect(r1.state.droppedTouched).toEqual([{ point: 0, id: 'typo-one' }]);
    const moved = nextPoint(r1.state, content, 6);
    const at1 = moved.current;
    expect(at1).toBe(1);
    const r2 = await submitAnswer(moved, content, 'b', p, 7);
    expect(r2.couldNotAssess).toBeUndefined();
    expect(r2.state.droppedTouched).toEqual([{ point: 0, id: 'typo-one' }, { point: at1, id: 'typo-two' }]);
  });
  test('touched habits accumulate without duplicates, only name known habit cards, and an unknown id is dropped and recorded', async () => {
    let st = analysing();
    expect(st.droppedTouched).toBeUndefined();
    const p = new ScriptedProvider([
      read(replyOf(MISS, [], 'expert', ['why-now', 'why-now'])),
      read(replyOf(MISS, [], 'expert', ['why-now', 'offer-a-yes-if'])),
      read(replyOf(MISS, [], 'expert', ['liability-caps', 'why-now'])), // an unknown habit: dropped, the reading kept
    ]);
    st = (await submitAnswer(st, content, 'a', p, 5)).state;
    expect(st.touched).toEqual(['why-now']);
    expect(st.droppedTouched).toBeUndefined();
    st = (await submitAnswer(st, content, 'b', p, 6)).state;
    expect(st.touched).toEqual(['why-now', 'offer-a-yes-if']);
    const r = await submitAnswer(st, content, 'c', p, 7);
    expect(r.couldNotAssess).toBeUndefined();
    expect(r.state.touched).toEqual(['why-now', 'offer-a-yes-if']);
    expect(r.state.droppedTouched).toEqual([{ point: 0, id: 'liability-caps' }]);
    expect(readCalls(p)).toBe(3);
  });

  test.each([
    ['empty', ''],
    ['whitespace', '  \n\t '],
    ['too long', 'a'.repeat(MAX_ANSWER_CHARS + 1)],
  ])('an answer that is %s returns the state unchanged with no model call', async (_n, answer) => {
    const st = analysing();
    const p = new ScriptedProvider([reading([true, false, false], ['x'])]);
    const r = await submitAnswer(st, content, answer, p, 9);
    expect(r.state).toBe(st);
    expect(p.calls).toHaveLength(0);
  });

  test('an answer of exactly the maximum length is read', async () => {
    const p = new ScriptedProvider([reading(MISS)]);
    await submitAnswer(analysing(), content, 'a'.repeat(MAX_ANSWER_CHARS), p, 9);
    expect(readCalls(p)).toBe(1);
  });

  test('a done point or another stage returns the state unchanged with no model call', async () => {
    const p = new ScriptedProvider([reading([true, false, false], ['x'])]);
    const done = pressHelp(analysing(), content, 'show', 4);
    expect((await submitAnswer(done, content, 'late', p, 5)).state).toBe(done);
    const frame = startSession(s, 'guided', 1, 'x');
    expect((await submitAnswer(frame, content, 'early', p, 5)).state).toBe(frame);
    expect(p.calls).toHaveLength(0);
  });
});

describe('pressUnsure, pressHelp, openPoint, markPending', () => {
  test('openPoint adds the question once', () => {
    const st = analysing();
    expect(st.points[0].turns).toEqual([{ role: 'mentor', kind: 'question', text: spec0.question }]);
    expect(openPoint(st, content, 9)).toBe(st);
    expect(openPoint(startSession(s, 'guided', 1, 'x'), content, 9).points[0].turns).toEqual([]);
  });

  test('pressUnsure adds a learner turn then the ladder step, without a model call', () => {
    let st = analysing();
    st = pressUnsure(st, content, 4);
    expect(st.points[0].turns.slice(-2)).toEqual([
      { role: 'learner', text: "I'm not sure" },
      { role: 'mentor', kind: 'nudge', text: crit0.nudge },
    ]);
    st = pressUnsure(pressUnsure(st, content, 5), content, 6);
    expect(st.points[0]).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
    expect(st.points[0].turns.at(-1)).toMatchObject({ kind: 'reveal', text: `${spec0.reveal}\n\n${crit0.reasoning}` });
  });

  test('pressHelp show before any answer goes straight to the reveal as shown', () => {
    const st = pressHelp(analysing(), content, 'show', 4);
    expect(st.points[0]).toMatchObject({ done: true, outcome: 'shown', followUps: 0, help: [] });
    expect(st.points[0].turns.at(-1)).toMatchObject({ kind: 'reveal' });
  });

  test('pressHelp smaller and nudge count as follow-ups', () => {
    let st = pressHelp(analysing(), content, 'smaller', 4);
    expect(st.points[0]).toMatchObject({ followUps: 1, help: ['smaller'] });
    expect(st.points[0].turns.at(-1)).toMatchObject({ kind: 'smaller', text: crit0.smaller_steps[0] });
    // The nudge button after the smaller step: the nudge, never the smaller step a second time.
    st = pressHelp(st, content, 'nudge', 5);
    expect(st.points[0]).toMatchObject({ followUps: 2, help: ['smaller', 'nudge'] });
    expect(st.points[0].turns.at(-1)).toMatchObject({ kind: 'nudge', text: crit0.nudge });
    st = pressHelp(st, content, 'nudge', 6);
    expect(st.points[0]).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
  });

  test('rapid or out-of-order presses never produce a third follow-up or a second outcome', async () => {
    let st = analysing();
    const pending = markPending(st, 4);
    // help while a submit is pending is ignored
    expect(pressHelp(pending, content, 'nudge', 5)).toBe(pending);
    expect(pressUnsure(pending, content, 5)).toBe(pending);
    expect(markPending(pending, 5)).toBe(pending);
    // hammer the buttons
    for (const h of ['nudge', 'nudge', 'smaller', 'nudge', 'show', 'nudge'] as const) st = pressHelp(st, content, h, 6);
    st = pressUnsure(st, content, 7);
    expect(st.points[0]).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
    const final = st;
    const p = new ScriptedProvider([reading([true, false, false], ['late'])]);
    expect(pressHelp(final, content, 'show', 8)).toBe(final);
    expect(pressUnsure(final, content, 8)).toBe(final);
    expect(markPending(final, 8)).toBe(final);
    expect((await submitAnswer(final, content, 'late', p, 8)).state).toBe(final);
    expect(p.calls).toHaveLength(0);
  });

  test('presses outside the analyse stage change nothing', () => {
    const frame = startSession(s, 'guided', 1, 'x');
    expect(pressUnsure(frame, content, 2)).toBe(frame);
    expect(pressHelp(frame, content, 'show', 2)).toBe(frame);
    expect(markPending(frame, 2)).toBe(frame);
  });

  test('every returned state leaves the input untouched', () => {
    const st = JSON.parse(JSON.stringify(analysing())) as SessionState;
    const copy = structuredClone(st);
    pressUnsure(st, content, 5);
    pressHelp(st, content, 'show', 5);
    markPending(st, 5);
    expect(st).toEqual(copy);
  });
});

describe('resumeSession', () => {
  test('a state saved mid-call ignores every input until resumed, then proceeds normally', async () => {
    const saved = markPending(analysing(), 4);
    const p = new ScriptedProvider([reading(MISS), reading([true, false, false], ['x']), { purpose: 'acknowledge', reply: 'Yes.' }]);
    expect((await submitAnswer(saved, content, 'x', p, 5)).state).toBe(saved);
    expect(pressUnsure(saved, content, 5)).toBe(saved);
    expect(pressHelp(saved, content, 'show', 5)).toBe(saved);
    expect(p.calls).toHaveLength(0);

    const r1 = resumeSession(saved);
    expect(r1.points[0].pending).toBe(false);
    const a = await submitAnswer(r1, content, 'x', p, 6);
    expect(a.state.points[0]).toMatchObject({ followUps: 1, pending: false });
    const b = pressUnsure(resumeSession(saved), content, 7);
    expect(b.points[0]).toMatchObject({ followUps: 1, help: ['nudge'] });
    const c = pressHelp(resumeSession(saved), content, 'show', 8);
    expect(c.points[0]).toMatchObject({ done: true, outcome: 'shown' });
    expect(nextPoint(c, content, 9).current).toBe(1);
  });

  test('a non-pending state comes back as the same object', () => {
    const st = analysing();
    expect(resumeSession(st)).toBe(st);
  });

  test('clears pending on every point, changes nothing else, and does not mutate its input', () => {
    const base = analysing();
    const saved = { ...base, points: base.points.map((p) => ({ ...p, pending: true })) };
    const copy = structuredClone(saved);
    const r = resumeSession(saved);
    expect(saved).toEqual(copy);
    expect(r.points.every((p) => !p.pending)).toBe(true);
    expect(r).toEqual({ ...copy, points: copy.points.map((p) => ({ ...p, pending: false })) });
    expect(r.updatedAt).toBe(saved.updatedAt);
  });
});

describe('nextPoint', () => {
  test('does nothing unless the current point is done', () => {
    const st = analysing();
    expect(nextPoint(st, content, 9)).toBe(st);
  });

  test('moves to the next point and opens it with its question', () => {
    const st = nextPoint(pressHelp(analysing(), content, 'show', 4), content, 5);
    expect(st.current).toBe(1);
    expect(st.stage).toBe('analyse');
    expect(st.points[1].turns).toEqual([{ role: 'mentor', kind: 'question', text: s.points[1].question }]);
    expect(nextPoint(st, content, 6)).toBe(st);
  });

  test('after the last point the stage becomes advise', () => {
    let st = analysing();
    for (let i = 0; i < s.points.length; i++) {
      st = pressHelp(st, content, 'show', 4);
      st = nextPoint(st, content, 5);
    }
    expect(st.stage).toBe('advise');
    expect(st.current).toBe(s.points.length - 1);
    expect(st.points.every((p) => p.done)).toBe(true);
    expect(nextPoint(st, content, 6)).toBe(st);
  });
});

describe('skipPoint ("Move on" after could-not-assess)', () => {
  test('closes the current point with no outcome, adds no mentor turn, and opens the next point', () => {
    const before = analysing();
    const snap = structuredClone(before);
    const st = skipPoint(before, content, 5);
    expect(before).toEqual(snap);
    expect(st.points[0]).toEqual({ ...before.points[0], done: true, outcome: null });
    expect(st.points[0].turns).toEqual(before.points[0].turns);
    expect(st.current).toBe(1);
    expect(st.stage).toBe('analyse');
    expect(st.points[1].turns).toEqual([{ role: 'mentor', kind: 'question', text: s.points[1].question }]);
    expect(st.updatedAt).toBe(5);
  });

  test('keeps the help already given and never records a shown outcome', () => {
    const helped = pressHelp(analysing(), content, 'nudge', 4);
    const st = skipPoint(helped, content, 5);
    expect(st.points[0]).toMatchObject({ done: true, outcome: null, help: ['nudge'], followUps: 1 });
    expect(st.points[0].turns.filter((t) => t.kind === 'reveal')).toEqual([]);
  });

  test('after the last point the stage becomes advise', () => {
    let st = analysing();
    for (let i = 0; i < s.points.length; i++) st = skipPoint(st, content, 5 + i);
    expect(st.stage).toBe('advise');
    expect(st.points.every((p) => p.done && p.outcome === null)).toBe(true);
  });

  test('does nothing while pending, on a done point, or outside analyse', () => {
    const pending = markPending(analysing(), 4);
    expect(skipPoint(pending, content, 5)).toBe(pending);
    const shown = pressHelp(analysing(), content, 'show', 4);
    expect(skipPoint(shown, content, 5)).toBe(shown);
    const framing = startSession(s, 'guided', 1, 'f');
    expect(skipPoint(framing, content, 5)).toBe(framing);
  });
});

describe('the press: one more question on a credited point', () => {
  const spec2 = s.points[2];
  const PRESS = spec2.press!;
  const N = PRESS.notice;
  /** The device's sentence after the acknowledgement that closes the point (the credit given before the press has none). */
  const LINE2 = habitAtWork(content.habit(spec2.habit).name);
  const both = asReading([SPAN, SPAN, null], 'none');
  const keyOnly = asReading([SPAN, null, null]);
  const pressOnly = asReading([null, SPAN, null]);
  /** The scripted reading of an answer that credits the key specific alone, quoting the learner. */
  const keyOnlyOn = (quote: string): ScriptEntry => read(replyOf([true, false, false], [quote], 'expert', ['offer-a-yes-if']));
  const pressed = (over: Partial<PointState> = {}) => fresh({ pressed: true, ...over });
  const reply = (supplies: boolean): Input => ({ kind: 'reply', supplies });
  /** The scripted reading of a reply to the press: one yes or no. */
  const readReply = (supplies: boolean, quote = ''): ScriptEntry => ({ purpose: 'read_answer', reply: { supplies, quote } });

  /** A session at the yes-if point, the two points before it closed. */
  const atPress = (): SessionState => {
    const st = analysing();
    const points = st.points.map((p, i) => (i < 2 ? { ...p, done: true, outcome: 'unaided' as const } : p));
    return openPoint({ ...st, current: 2, points }, content, 3);
  };
  const ackEntry = (reply: unknown): ScriptEntry => ({ purpose: 'acknowledge', reply });

  test('the yes-if point presses on a notice that is not the key one', () => {
    expect(N).toBeGreaterThanOrEqual(1);
    expect(N).toBeLessThan(spec2.notices.length);
    expect(s.points[0].press).toBeUndefined();
  });

  describe('nextStep', () => {
    test('credited with the pressed notice shown closes as before, with no press', () => {
      const st = nextStep(fresh(), given(both), N)!;
      expect(st.say).toBe('acknowledge');
      expect(st.point).toMatchObject({ done: true, outcome: 'unaided' });
      expect(st.point.pressed).toBeUndefined();
    });

    test('credited without the pressed notice asks the press: open, no outcome yet, no follow-up used', () => {
      const st = nextStep(fresh(), given(keyOnly), N)!;
      expect(st.say).toBe('press');
      expect(st.point).toMatchObject({ done: false, outcome: null, pressed: true, followUps: 0, help: [] });
    });

    test('a point with no press closes on the same reading exactly as before', () => {
      const st = nextStep(fresh(), given(keyOnly))!;
      expect(st.say).toBe('acknowledge');
      expect(st.point).toMatchObject({ done: true, outcome: 'unaided' });
      expect(st.point.pressed).toBeUndefined();
    });

    test('the pressed notice alone does not credit the point', () => {
      const st = nextStep(fresh(), given(pressOnly), N)!;
      // A follow-up, routed by the reading's gap ('incomplete' asks for the smaller step).
      expect(pressOnly.gap).toBe('incomplete');
      expect(st.say).toBe('smaller');
      expect(st.point).toMatchObject({ done: false, followUps: 1 });
      expect(st.point.pressed).toBeUndefined();
    });

    test('a reply that supplies the pressed idea closes with an acknowledgement', () => {
      const st = nextStep(pressed(), reply(true), N)!;
      expect(st.say).toBe('acknowledge');
      expect(st.point).toMatchObject({ done: true, outcome: 'unaided', pressed: true });
    });

    test('a reply that does not supply it closes with the telling line, and the credit stands', () => {
      const st = nextStep(pressed(), reply(false), N)!;
      expect(st.say).toBe('tell');
      expect(st.point).toMatchObject({ done: true, outcome: 'unaided', followUps: 0, help: [] });
    });

    test('once pressed, a full reading is not what closes the point: only a reply to the press can earn the acknowledgement', () => {
      for (const r of [both, keyOnly, pressOnly, miss]) {
        const st = nextStep(pressed(), given(r), N)!;
        expect(st.say).toBe('tell');
        expect(st.point).toMatchObject({ done: true, outcome: 'unaided' });
      }
    });

    test('a reply with nothing pressed is not credit: it climbs the ladder as a miss does', () => {
      for (const supplies of [true, false]) {
        const st = nextStep(fresh(), reply(supplies), N)!;
        expect(st.say).toBe('nudge');
        expect(st.point).toMatchObject({ done: false, followUps: 1, outcome: null });
      }
    });

    test.each<[string, Input]>([
      ["I'm not sure", { kind: 'unsure' }],
      ['Nudge me', { kind: 'help', help: 'nudge' }],
      ['Make it smaller', { kind: 'help', help: 'smaller' }],
      ['Show me', { kind: 'help', help: 'show' }],
    ])('%s while pressed closes with the telling line: never a reveal, never shown, no follow-up', (_n, input) => {
      const st = nextStep(pressed(), input, N)!;
      expect(st.say).toBe('tell');
      expect(st.point).toMatchObject({ done: true, outcome: 'unaided', followUps: 0, help: [] });
    });

    test('credit earned after a nudge stays with_help through the press and its close', () => {
      const nudged = nextStep(fresh(), given(miss), N)!.point;
      const asked = nextStep(nudged, given(keyOnly), N)!;
      expect(asked.say).toBe('press');
      expect(asked.point).toMatchObject({ followUps: 1, outcome: null, done: false });
      for (const input of [reply(true), reply(false), { kind: 'unsure' } as Input]) {
        expect(nextStep(asked.point, input, N)!.point).toMatchObject({ done: true, outcome: 'with_help', followUps: 1 });
      }
    });

    test('over every sequence of inputs the press is asked at most once, and only a shown point ends as shown', () => {
      const inputs: Input[] = [
        given(both),
        given(keyOnly),
        given(pressOnly),
        given(miss),
        reply(true),
        reply(false),
        { kind: 'unsure' },
        { kind: 'help', help: 'nudge' },
        { kind: 'help', help: 'smaller' },
        { kind: 'help', help: 'show' },
      ];
      let paths = 0;
      let pressedPaths = 0;
      const walk = (p: PointState, presses: number, depth: number) => {
        if (p.done || depth === 5) {
          paths++;
          if (presses) pressedPaths++;
          if (p.done && presses) expect(p.outcome === 'unaided' || p.outcome === 'with_help').toBe(true);
          return;
        }
        for (const input of inputs) {
          const st = nextStep(p, input, N)!;
          const q = st.point;
          const now = presses + (st.say === 'press' ? 1 : 0);
          expect(now).toBeLessThanOrEqual(1);
          expect(q.followUps).toBeLessThanOrEqual(2);
          expect(q.help.length).toBe(q.followUps);
          expect(q.done).toBe(q.outcome !== null);
          if (p.pressed) expect(q.done).toBe(true);
          walk(q, now, depth + 1);
        }
      };
      walk(fresh(), 0, 0);
      expect(paths).toBeGreaterThan(100);
      expect(pressedPaths).toBeGreaterThan(10);
    });
  });

  describe('submitAnswer', () => {
    test('credits the habit in the model’s words, then asks the scripted press as its own turn', async () => {
      const p = new ScriptedProvider([keyOnlyOn('if the contract confirms'), ackEntry('You named a condition Northwind can meet.')]);
      const deltas: string[] = [];
      const r = await submitAnswer(atPress(), content, 'Yes, if the contract confirms no personal data.', p, 5, (d) => deltas.push(d));
      const pt = r.state.points[2];
      expect(pt).toMatchObject({ done: false, outcome: null, pressed: true, followUps: 0, pending: false });
      expect(pt.turns.slice(-3)).toEqual([
        { role: 'learner', text: 'Yes, if the contract confirms no personal data.' },
        // The point is still open and the press follows: the name waits for the close (the design session, 2026-11-24).
        { role: 'mentor', kind: 'acknowledge', text: 'You named a condition Northwind can meet.' },
        { role: 'mentor', kind: 'press', text: PRESS.question },
      ]);
      expect(p.calls.map((c) => c.purpose)).toEqual(['read_answer', 'acknowledge']);
      // What streamed is the model's; the device's sentence is added after it and stored with it.
      expect(deltas.join('')).toBe('You named a condition Northwind can meet.');
      expect(r.state.touched).toEqual(['offer-a-yes-if']);
    });

    test('the press question is asked even when the acknowledgement call fails', async () => {
      const p = new ScriptedProvider([keyOnlyOn('if they confirm it'), ackEntry({ fail: 'network' })]);
      const r = await submitAnswer(atPress(), content, 'Yes, if they confirm it.', p, 5);
      expect(r.failure).toBeUndefined();
      expect(r.state.points[2].turns.slice(-2)).toEqual([
        // The fallback quotes the learner's words the app checked: here the whole short answer.
        { role: 'mentor', kind: 'acknowledge', text: 'You have it: "Yes, if they confirm it."' },
        { role: 'mentor', kind: 'press', text: PRESS.question },
      ]);
      expect(r.state.points[2]).toMatchObject({ done: false, pressed: true });
    });

    const pressedState = async () =>
      (await submitAnswer(atPress(), content, 'Yes, if they confirm it.', new ScriptedProvider([keyOnlyOn('if they confirm it'), ackEntry('A condition.')]), 5)).state;

    test('a reply that supplies the pressed idea closes the point with an acknowledgement', async () => {
      const p = new ScriptedProvider([readReply(true, 'Three times the fees'), ackEntry('Three times the fees is a number finance can plan for.')]);
      const r = await submitAnswer(await pressedState(), content, 'Three times the fees.', p, 7);
      expect(r.state.points[2]).toMatchObject({ done: true, outcome: 'unaided', followUps: 0 });
      // The reply closes the point, so the acknowledgement that closes it carries the card's name.
      expect(r.state.points[2].turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `Three times the fees is a number finance can plan for. ${LINE2}` });
      // The closing line is about what the reply added, so its writer is told the idea.
      const ackCall = p.calls.find((c) => c.purpose === 'acknowledge')!;
      expect(ackCall.user).toContain(`Idea their reply supplied: ${spec2.notices[N].text}`);
    });

    test('the credit before the press is an ordinary acknowledgement, with no idea supplied yet', async () => {
      const p = new ScriptedProvider([keyOnlyOn('if they confirm it'), ackEntry('A condition.')]);
      await submitAnswer(atPress(), content, 'Yes, if they confirm it.', p, 5);
      const ackCall = p.calls.find((c) => c.purpose === 'acknowledge')!;
      expect(ackCall.user).not.toContain('Idea their reply supplied');
      expect(ackCall.system).not.toMatch(/name the habit/);
    });

    test('a reply that does not supply it closes with the scripted telling line and no acknowledgement call', async () => {
      const p = new ScriptedProvider([readReply(false)]);
      const r = await submitAnswer(await pressedState(), content, 'It could be anything, I suppose.', p, 7);
      expect(r.state.points[2]).toMatchObject({ done: true, outcome: 'unaided', followUps: 0, help: [] });
      expect(r.state.points[2].turns.slice(-2)).toEqual([
        { role: 'learner', text: 'It could be anything, I suppose.' },
        { role: 'mentor', kind: 'tell', text: PRESS.tell },
      ]);
      expect(p.calls.map((c) => c.purpose)).toEqual(['read_answer']);
    });

    test('the reply is read with its own question: the press and the one idea pressed, and one yes or no back', async () => {
      const p = new ScriptedProvider([readReply(false)]);
      await submitAnswer(await pressedState(), content, 'It could be anything.', p, 7);
      expect(p.calls[0].purpose).toBe('read_answer');
      expect(p.calls[0].user).toContain(`Follow-up question put to the learner: ${PRESS.question}`);
      expect(p.calls[0].user).toContain(`Idea looked for: ${spec2.notices[N].text}`);
      expect(p.calls[0].system).toContain('{ "supplies": boolean, "quote": ');
      expect(p.calls[0].system).not.toContain('"specifics"');
    });

    test('the reply’s reader sees the learner’s earlier answer and both questions, but not the mentor’s praise', async () => {
      // Measured on a small local model: with the praise in view it called a non-answer a yes.
      const p = new ScriptedProvider([readReply(false)]);
      await submitAnswer(await pressedState(), content, 'It could be anything.', p, 7);
      const user = p.calls[0].user;
      expect(user).toContain('learner: Yes, if they confirm it.');
      expect(user).toContain(`mentor: ${spec2.question}`);
      expect(user).toContain(`mentor: ${PRESS.question}`);
      expect(user).not.toContain('A condition.');
    });

    test('a reply that comes back in the shape of a full reading cannot be assessed, and the press stays open', async () => {
      const before = await pressedState();
      const full = read(replyOf([true, true, false], ['Three times the fees', 'Three times the fees']));
      const p = new ScriptedProvider([full, full, full]);
      const r = await submitAnswer(before, content, 'Three times the fees.', p, 7);
      expect(r.couldNotAssess).toBe(true);
      expect(r.state.points[2]).toEqual({ ...before.points[2], pending: false });
    });

    test('what a reply touches is not asked for, so the habits touched stay as they were', async () => {
      const before = await pressedState();
      const r = await submitAnswer(before, content, 'Three times the fees.', new ScriptedProvider([readReply(true, 'Three times the fees'), ackEntry('A number.')]), 7);
      expect(r.state.touched).toEqual(before.touched);
    });

    test('a failed reading of the reply leaves the press open to answer again', async () => {
      const before = await pressedState();
      const r = await submitAnswer(before, content, 'Three times the fees.', new ScriptedProvider([read({ fail: 'network' })]), 7);
      expect(r.failure).toBe('network');
      expect(r.state.points[2]).toEqual({ ...before.points[2], pending: false });
    });
  });

  describe('a session pressed under an older version of its scenario', () => {
    // The point's spec no longer has a press, so there is no question to read a reply against.
    const stale = (): SessionState => {
      const st = analysing();
      return { ...st, points: st.points.map((p, i) => (i === 0 ? { ...p, pressed: true as const } : p)) };
    };

    test('a reply closes the point with its credit, keeps the learner’s words, and calls no model', async () => {
      const p = new ScriptedProvider([]);
      const r = await submitAnswer(stale(), content, 'Three times the fees.', p, 7);
      expect(r.failure).toBeUndefined();
      expect(r.couldNotAssess).toBeUndefined();
      expect(p.calls).toHaveLength(0);
      expect(r.state.points[0]).toMatchObject({ done: true, outcome: 'unaided', pending: false });
      expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'learner', text: 'Three times the fees.' });
    });

    test('the help buttons close it too, with no empty mentor line', () => {
      const st = pressHelp(stale(), content, 'show', 7);
      expect(st.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
      expect(st.points[0].turns.every((t) => t.text !== '')).toBe(true);
      expect(st.points[0].turns.some((t) => t.kind === 'reveal' || t.kind === 'tell')).toBe(false);
    });
  });

  describe('readPressReply', () => {
    test('asks for 200 tokens under the read_answer purpose and gives back the yes or no, with the learner’s words', async () => {
      const p = new ScriptedProvider([readReply(true, 'three times the fees'), readReply(false)]);
      const seen: number[] = [];
      const orig = p.structured.bind(p);
      p.structured = ((req) => (seen.push(req.maxTokens), orig(req))) as typeof p.structured;
      const span = { answer: 1, start: 0, end: 21, text: 'Three times the fees.' };
      expect(await readPressReply(p, s, spec2, 'Three times the fees.', [], ['Yes, if they confirm it.', 'Three times the fees.'])).toEqual({
        ok: true,
        value: { supplies: true, quote: span },
      });
      expect(await readPressReply(p, s, spec2, 'No number.', [], ['No number.'])).toEqual({ ok: true, value: { supplies: false, quote: null } });
      expect(p.calls.map((c) => c.purpose)).toEqual(['read_answer', 'read_answer']);
      expect(seen).toEqual([200, 200]);
    });

    test('a reply with anything but one boolean and a quote is unusable', async () => {
      for (const bad of [{ supplies: 'yes', quote: '' }, {}, { supplies: true }, { shows: [true, true, true] }]) {
        const entry: ScriptEntry = { purpose: 'read_answer', reply: bad };
        const r = await readPressReply(new ScriptedProvider([entry, entry, entry]), s, spec2, 'x', [], ['x']);
        expect(r).toMatchObject({ ok: false, reason: 'unusable' });
      }
    });
  });

  describe('the controls while pressed', () => {
    const pressedNow = async () =>
      (await submitAnswer(atPress(), content, 'Yes, if they confirm it.', new ScriptedProvider([keyOnlyOn('if they confirm it'), ackEntry('A condition.')]), 5)).state;

    test("I'm not sure adds the learner's turn and the telling line, and the credit stands", async () => {
      const st = pressUnsure(await pressedNow(), content, 8);
      expect(st.points[2]).toMatchObject({ done: true, outcome: 'unaided', followUps: 0, help: [] });
      expect(st.points[2].turns.slice(-2)).toEqual([
        { role: 'learner', text: "I'm not sure" },
        { role: 'mentor', kind: 'tell', text: PRESS.tell },
      ]);
    });

    test.each(['nudge', 'smaller', 'show'] as const)('%s closes with the telling line, not the reveal', async (help) => {
      const st = pressHelp(await pressedNow(), content, help, 8);
      expect(st.points[2]).toMatchObject({ done: true, outcome: 'unaided', followUps: 0, help: [] });
      expect(st.points[2].turns.at(-1)).toEqual({ role: 'mentor', kind: 'tell', text: PRESS.tell });
      expect(st.points[2].turns.some((t) => t.kind === 'reveal')).toBe(false);
    });

    test('Move on while pressed keeps the credit instead of closing with no outcome', async () => {
      const st = skipPoint(await pressedNow(), content, 8);
      expect(st.points[2]).toMatchObject({ done: true, outcome: 'unaided' });
      expect(st.stage).toBe('advise');
    });

    test('a press saved mid-call resumes still pressed, and takes the reply', async () => {
      const saved = markPending(await pressedNow(), 8);
      const loaded = resumeSession(structuredClone(saved));
      expect(loaded.points[2]).toMatchObject({ pressed: true, pending: false, done: false });
      const r = await submitAnswer(loaded, content, 'Three times the fees.', new ScriptedProvider([readReply(true, 'Three times the fees'), ackEntry('A number.')]), 9);
      expect(r.state.points[2]).toMatchObject({ done: true, outcome: 'unaided' });
    });
  });
});

describe('the mentor’s read: quotes checked on the device, ticks that accumulate, a placement', () => {
  const ANSWER = 'Support and finance carry this after the sale, and neither has seen the term.';
  const KEY_Q = 'Support and finance carry this';
  const ack: ScriptEntry = { purpose: 'acknowledge', reply: 'A line.' };
  const scripted = (reads: ScriptEntry[]) => new ScriptedProvider([...reads, ack]);
  const unusable = read({ nonsense: true });
  const st = analysing();

  test('a reading whose quote is not in the answer ticks nothing it cannot back', async () => {
    // secondary: key quoted well, notice 1 "shown" with a quote absent from the answer, three times
    const r1 = await submitAnswer(st, content, ANSWER, scripted([0, 1, 2].map(() => reading([true, true, false], [KEY_Q, 'words never typed']))), 9);
    expect(r1.state.points[0].read!.found[1]).toBeNull();
    expect(r1.state.points[0].read!.dropped).toBe(1);
    expect(r1.state.points[0].read!.found[0]!.text).toBe(KEY_Q);
    // key: the same for notice 0 → could not assess, nothing recorded
    const r2 = await submitAnswer(st, content, ANSWER, scripted([0, 1, 2].map(() => reading([true, false, false], ['words never typed']))), 9);
    expect(r2.couldNotAssess).toBe(true);
    expect(r2.state.points[0]).toEqual({ ...st.points[0], pending: false });
  });

  test('three paraphrased key quotes end in could-not-assess with nothing recorded', async () => {
    const p = scripted([0, 1, 2].map(() => reading([true, false, false], ['the teams who pay and take the calls'])));
    const r = await submitAnswer(st, content, ANSWER, p, 9);
    expect(r.couldNotAssess).toBe(true);
    expect(readCalls(p)).toBe(3);
    const pt = r.state.points[0];
    expect(pt.read).toBeUndefined();
    expect(pt.outcome).toBeNull();
    expect(pt.followUps).toBe(0);
    expect(pt.turns).toEqual(st.points[0].turns);
  });

  test('a bad quote is asked for again, and a good one on the re-ask is kept', async () => {
    const p = scripted([reading([true, false, false], ['the teams who pay']), reading([true, false, false], [KEY_Q])]);
    const r = await submitAnswer(st, content, ANSWER, p, 9);
    expect(readCalls(p)).toBe(2);
    expect(r.state.points[0].read!.found[0]).toEqual({ answer: 0, start: 0, end: KEY_Q.length, text: KEY_Q });
    expect(r.state.points[0].read!.dropped).toBe(0);
    expect(r.state.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('unusable readings record no tick, placement or outcome', async () => {
    const r = await submitAnswer(st, content, ANSWER, scripted([unusable, unusable, unusable]), 9);
    expect(r.couldNotAssess).toBe(true);
    const p = r.state.points[0];
    expect(p.read).toBeUndefined(); expect(p.outcome).toBeNull(); expect(p.followUps).toBe(0); expect(p.done).toBe(false);
  });

  test('ticks accumulate: a later reading cannot remove a found specific, and the prompt marks it already found', async () => {
    const first = 'Only Dana has to agree, though neither has seen the term.';
    const p = scripted([
      reading([false, true, false], ['', 'neither has seen the term'], 'novice'),
      // The second reading says nothing of notice 2, and claims it again with words never typed: neither counts.
      reading([true, true, false], [KEY_Q, 'words never typed'], 'competent'),
    ]);
    const a = await submitAnswer(st, content, first, p, 9);
    expect(a.state.points[0].read).toEqual({
      found: [null, { answer: 0, start: first.indexOf('neither'), end: first.length - 1, text: 'neither has seen the term' }, null],
      placement: null,
      reason: null,
      dropped: 0,
    });
    expect(a.state.points[0]).toMatchObject({ done: false, followUps: 1 });
    const b = await submitAnswer(a.state, content, ANSWER, p, 10);
    const read2 = b.state.points[0].read!;
    expect(read2.found[1]).toEqual(a.state.points[0].read!.found[1]);
    expect(read2.found[0]).toMatchObject({ answer: 1, text: KEY_Q });
    expect(read2.dropped).toBe(0);
    expect(readCalls(p)).toBe(2);
    const second = p.calls.filter((c) => c.purpose === 'read_answer')[1];
    expect(second.user).toContain(`2 (already found). ${spec0.notices[1].text}`);
    expect(second.user).not.toContain(`1 (already found)`);
  });

  test('the placement comes from the reading that credits the key specific and is stored before caps', async () => {
    const p = scripted([reading(MISS, [], 'novice'), reading([true, false, false], [KEY_Q], 'expert')]);
    const a = await submitAnswer(st, content, 'Only Dana.', p, 9);
    expect(a.state.points[0].read!.placement).toBeNull();
    const b = await submitAnswer(a.state, content, ANSWER, p, 10);
    const pt = b.state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'with_help' });
    expect(pt.read!.placement).toBe('expert');
    expect(capPlacement(pt, pt.read!.placement)).toBe('competent');
  });

  test('a quote is checked against every answer typed on the point, not the I’m not sure presses', async () => {
    const first = 'Finance pays for every credit we give away.';
    const p = scripted([
      reading(MISS),
      ...[0, 1, 2].map(() => reading([true, true, false], ['Finance pays for every credit', UNSURE_TEXT])),
    ]);
    let state = (await submitAnswer(st, content, first, p, 9)).state;
    state = pressUnsure(state, content, 10);
    const r = await submitAnswer(state, content, 'And support too.', p, 11);
    const pt = r.state.points[0];
    expect(answersOn(pt)).toEqual([first, 'And support too.']);
    expect(pt.read!.found[0]).toEqual({ answer: 0, start: 0, end: 29, text: 'Finance pays for every credit' });
    // "I'm not sure" is on the point's turns, but it is not the learner's answer: no tick from it.
    expect(pt.read!.found[1]).toBeNull();
    expect(pt.read!.dropped).toBe(1);
    expect(pt).toMatchObject({ done: true, outcome: 'with_help' });
  });

  describe('at the yes-if point, which presses', () => {
    const spec2 = s.points[2];
    const N = spec2.press!.notice;
    const atPress = (): SessionState => {
      const base = analysing();
      const points = base.points.map((p, i) => (i < 2 ? { ...p, done: true, outcome: 'unaided' as const } : p));
      return openPoint({ ...base, current: 2, points }, content, 3);
    };
    const CONDITION = 'Yes, if the contract confirms no personal data.';
    const pressedState = async () => {
      const r = await submitAnswer(atPress(), content, CONDITION, scripted([reading([true, false, false], ['if the contract confirms'])]), 5);
      expect(r.state.points[2].pressed).toBe(true);
      return r.state;
    };
    const readReply = (supplies: boolean, quote = ''): ScriptEntry => ({ purpose: 'read_answer', reply: { supplies, quote } });

    test('typed "I’m not sure" is the button: no model call, no tick', async () => {
      // unpressed: the nudge, as the button gives it
      const open = analysing();
      const p = new ScriptedProvider([]);
      const r = await submitAnswer(open, content, '  i’m NOT sure!  ', p, 9);
      expect(p.calls).toHaveLength(0);
      expect(r.state).toEqual(pressUnsure(open, content, 9));
      expect(r.state.points[0].turns.slice(-2)).toEqual([
        { role: 'learner', text: UNSURE_TEXT },
        { role: 'mentor', kind: 'nudge', text: crit0.nudge },
      ]);
      expect(r.state.points[0].read).toBeUndefined();
      // pressed: the telling line, and the pressed specific stays unticked
      const pressed = await pressedState();
      const q = new ScriptedProvider([]);
      const t = await submitAnswer(pressed, content, "I'm not sure.", q, 9);
      expect(q.calls).toHaveLength(0);
      expect(t.state).toEqual(pressUnsure(pressed, content, 9));
      expect(t.state.points[2].turns.at(-1)).toEqual({ role: 'mentor', kind: 'tell', text: spec2.press!.tell });
      expect(t.state.points[2].read!.found[N]).toBeNull();
    });

    test('a credited answer is not pressed when the pressed specific was found earlier', async () => {
      const first = 'We could cap it at three times the annual fees.';
      const p = scripted([
        reading([false, true, false], ['', 'three times the annual fees']),
        reading([true, false, false], ['if the contract confirms']),
      ]);
      const a = await submitAnswer(atPress(), content, first, p, 5);
      expect(a.state.points[2]).toMatchObject({ done: false, followUps: 1 });
      expect(a.state.points[2].read!.found[N]).toMatchObject({ answer: 0, text: 'three times the annual fees' });
      const b = await submitAnswer(a.state, content, CONDITION, p, 6);
      const pt = b.state.points[2];
      expect(pt).toMatchObject({ done: true, outcome: 'with_help' });
      expect(pt.pressed).toBeUndefined();
      expect(pt.turns.some((t) => t.kind === 'press')).toBe(false);
      expect(pt.read!.found.map((f) => f?.answer ?? null)).toEqual([1, 0, null]);
    });

    test('the press reply ticks the pressed specific only with the learner’s words; without them it closes with the telling line', async () => {
      const pressed = await pressedState();
      const placement = pressed.points[2].read!.placement;
      expect(placement).toBe('expert');
      // With the learner's words: ticked, and the acknowledgement closes it.
      const ok = await submitAnswer(pressed, content, 'Three times the annual fees.', scripted([readReply(true, 'three times the annual fees')]), 7);
      const done = ok.state.points[2];
      expect(done).toMatchObject({ done: true, outcome: 'unaided', pressed: true });
      expect(done.turns.at(-1)).toMatchObject({ kind: 'acknowledge' });
      expect(done.read!.found[N]).toEqual({ answer: 1, start: 0, end: 28, text: 'Three times the annual fees.' });
      expect(done.read!.found[0]).toEqual(pressed.points[2].read!.found[0]);
      expect(done.read!.placement).toBe(placement);
      // Declined: the telling line, as before.
      const p = scripted([readReply(false)]);
      const no = await submitAnswer(pressed, content, 'Something sensible.', p, 7);
      const told = no.state.points[2];
      expect(told).toMatchObject({ done: true, outcome: 'unaided' });
      expect(told.turns.at(-1)).toEqual({ role: 'mentor', kind: 'tell', text: spec2.press!.tell });
      expect(told.read!.found[N]).toBeNull();
      expect(told.read!.placement).toBe(placement);
      expect(p.calls.some((c) => c.purpose === 'acknowledge')).toBe(false);
    });

    // Changed in the final fix wave: this case used to close with the telling line, which may be
    // false ("3x fees" against a quote of "three times the fees"). It is now could-not-assess.
    test('a reply the reader says supplies the idea, with no words of the reply to show for it after the re-asks, cannot be assessed', async () => {
      const pressed = await pressedState();
      for (const quote of ['three times the fees', 'if the contract confirms']) {
        // Words never typed, or words from the answer before the press: neither is the reply's own.
        const p = scripted([0, 1, 2].map(() => readReply(true, quote)));
        const r = await submitAnswer(pressed, content, '3x fees', p, 7);
        expect(readCalls(p)).toBe(3);
        expect(r.couldNotAssess).toBe(true);
        expect(r.failure).toBeUndefined();
        // Nothing recorded: still open and pressed, no telling line, the read as it was.
        expect(r.state.points[2]).toEqual({ ...pressed.points[2], pending: false });
        expect(r.state.points[2].turns.some((t) => t.kind === 'tell')).toBe(false);
        expect(p.calls.some((c) => c.purpose === 'acknowledge')).toBe(false);
      }
      // Moving on from there keeps the credit already earned.
      expect(skipPoint(pressed, content, 8).points[2]).toMatchObject({ done: true, outcome: 'unaided' });
    });

    test('a press reply on a point pressed before the read existed leaves the point without a read', async () => {
      const pressed = await pressedState();
      const legacy: PointState = { ...pressed.points[2] };
      delete legacy.read;
      const st = { ...pressed, points: pressed.points.map((p, i) => (i === 2 ? legacy : p)) };
      const r = await submitAnswer(st, content, 'Three times the annual fees.', scripted([readReply(true, 'three times the annual fees')]), 7);
      const pt = r.state.points[2];
      expect(pt).toMatchObject({ done: true, outcome: 'unaided', pressed: true });
      expect(pt.read).toBeUndefined();
      expect('read' in pt).toBe(false);
    });

    test('a press reply’s span is stored at the reply’s own index among the point’s answers', async () => {
      const pressed = await pressedState();
      const r = await submitAnswer(pressed, content, 'Cap it at three times the annual fees.', scripted([readReply(true, 'three times the annual fees')]), 7);
      expect(r.state.points[2].read!.found[N]).toEqual({ answer: 1, start: 10, end: 37, text: 'three times the annual fees' });
    });

    test('a reply judged not to supply the idea ticks nothing, even with a quote of its own words', async () => {
      const pressed = await pressedState();
      const said = 'Three times the annual fees, maybe.';
      const r = await submitAnswer(pressed, content, said, scripted([readReply(false, 'three times the annual fees')]), 7);
      const pt = r.state.points[2];
      expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
      expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'tell', text: spec2.press!.tell });
      expect(pt.read!.found[N]).toBeNull();
    });

    test('a press reply drops nothing: a reply that claims nothing, or one that supplies it in its own words', async () => {
      const pressed = await pressedState();
      const declined = await submitAnswer(pressed, content, 'Something sensible.', scripted([readReply(false)]), 7);
      expect(declined.state.points[2].read!.dropped).toBe(0);
      const supplied = await submitAnswer(pressed, content, 'Three times the annual fees.', scripted([readReply(true, 'three times the annual fees')]), 7);
      expect(supplied.state.points[2].read!.dropped).toBe(0);
    });
  });

  test('a stored read whose key is already found is not re-placed by a later reading (state built literally: the ladder closes a point once its key is found)', async () => {
    const said = 'Support and finance carry this after the sale.';
    const keyed: PointState = {
      followUps: 1,
      help: ['nudge'],
      outcome: null,
      done: false,
      pending: false,
      turns: [
        { role: 'mentor', kind: 'question', text: spec0.question },
        { role: 'learner', text: said },
        { role: 'mentor', kind: 'nudge', text: crit0.nudge },
      ],
      read: { found: [{ answer: 0, start: 0, end: 30, text: KEY_Q }, null, null], placement: 'novice', reason: null, dropped: 0 },
    };
    const base = analysing();
    const state = { ...base, points: base.points.map((p, i) => (i === 0 ? keyed : p)) };
    const r = await submitAnswer(state, content, 'And neither has seen the term yet.', scripted([reading([false, true, false], ['', 'neither has seen the term'], 'expert')]), 9);
    const pt = r.state.points[0];
    expect(pt.read!.found[1]).not.toBeNull();
    expect(pt.read!.placement).toBe('novice');
  });

  test.each<[string, number, boolean]>([
    ['at the limit is quoted', MODEL_QUOTE_SHOWN_CHARS, true],
    ['one over the limit is not', MODEL_QUOTE_SHOWN_CHARS + 1, false],
  ])('the fallback acknowledgement: a span %s', async (_n, length, quoted) => {
    const words = Array.from({ length: 59 }, (_, i) => `w${String(i).padStart(3, '0')}`);
    const answer = `${words.join(' ')} ${'z'.repeat(length - 59 * 5)}`;
    expect(answer).toHaveLength(length);
    const p = new ScriptedProvider([reading([true, false, false], [answer]), { purpose: 'acknowledge', reply: { fail: 'network' } }]);
    const r = await submitAnswer(analysing(), content, answer, p, 9);
    expect(r.state.points[0].read!.found[0]!.text).toBe(answer);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `${quoted ? `You have it: "${answer}".` : 'You have it.'} ${LINE0}` });
  });

  test('a point stored mid-way before the read existed takes its next answer and builds its read', async () => {
    // literal PointState with no read and no pressed: turns [question, learner 'Probably just Dana', nudge], followUps 1, pending true
    const legacy: PointState = {
      followUps: 1,
      help: ['nudge'],
      outcome: null,
      done: false,
      pending: true,
      turns: [
        { role: 'mentor', kind: 'question', text: spec0.question },
        { role: 'learner', text: 'Probably just Dana' },
        { role: 'mentor', kind: 'nudge', text: crit0.nudge },
      ],
    };
    const base = analysing();
    const loaded = resumeSession({ ...base, points: base.points.map((p, i) => (i === 0 ? legacy : p)) });
    const r = await submitAnswer(loaded, content, 'Support and finance, not just Dana.', scripted([reading([true, false, false], ['Probably just Dana'])]), 9);
    const pt = r.state.points[0];
    expect(pt.read!.found[0]).toEqual({ answer: 0, start: 0, end: 18, text: 'Probably just Dana' });
    expect(pt.outcome).toBe('with_help');
    expect(capPlacement(pt, pt.read!.placement)).toBe('competent');
  });

  test('a 1,500-character answer with its quote at the end is read and its span stored', async () => {
    const tail = 'support and finance carry it after the sale';
    const head = 'filler '.repeat(300).slice(0, MAX_ANSWER_CHARS - tail.length - 1).trimEnd();
    const long = `${head.padEnd(MAX_ANSWER_CHARS - tail.length - 1, '.')} ${tail}`;
    expect(long).toHaveLength(MAX_ANSWER_CHARS);
    const r = await submitAnswer(st, content, long, scripted([reading([true, false, false], [tail])]), 9);
    expect(r.state.points[0].read!.found[0]).toEqual({ answer: 0, start: MAX_ANSWER_CHARS - tail.length, end: MAX_ANSWER_CHARS, text: tail });
    expect(r.state.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('markPending and resumeSession never touch the read', async () => {
    const a = await submitAnswer(st, content, 'Only Dana, though neither has seen the term.', scripted([reading([false, true, false], ['', 'neither has seen the term'])]), 9);
    const read = a.state.points[0].read;
    expect(read).toBeDefined();
    const pending = markPending(a.state, 10);
    expect(pending.points[0].read).toBe(read);
    expect(resumeSession(pending).points[0].read).toBe(read);
  });
});

describe('the placement’s reason: a second paragraph of the crediting acknowledgement', () => {
  const ANSWER = 'Support and finance carry this after the sale, and neither has seen the term.';
  const KEY_Q = 'Support and finance carry this';
  const ack = (reply: unknown): ScriptEntry => ({ purpose: 'acknowledge', reply });
  const ackCall = (p: ScriptedProvider, n = 0) => p.calls.filter((c) => c.purpose === 'acknowledge')[n];
  const spec2 = s.points[2];
  const card2 = content.habit(spec2.habit);
  const atPress = (): SessionState => {
    const st = analysing();
    const points = st.points.map((p, i) => (i < 2 ? { ...p, done: true, outcome: 'unaided' as const } : p));
    return openPoint({ ...st, current: 2, points }, content, 3);
  };
  const PRESS_ANSWER = 'Yes, if the contract confirms no personal data.';
  const keyOnlyOn = (quote: string, placement = 'expert'): ScriptEntry => read(replyOf([true, false, false], [quote], placement, ['offer-a-yes-if']));
  const ASK_REASON = 'Then a blank line, then one sentence on why the answer reads at that level and what would move it up. Speak of the answer, never of the learner as a person.';

  test('the crediting acknowledgement asks for a reason at the capped rung, speaking of the answer', async () => {
    // Unaided, no press: the model's Expert stands.
    const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack('A line.')]);
    await submitAnswer(analysing(), content, ANSWER, p, 5);
    const c = ackCall(p);
    expect(c.system).toContain(ASK_REASON);
    expect(c.user).toContain(`This answer reads as: Expert ("${card0.levels.expert}")`);
    expect(c.user).toContain(`How the point went: ${ENDING_FOR_MODEL.unaided}`);
    // A press step: still open, but it will close pressed, so the model's Expert is capped at Competent.
    const q = new ScriptedProvider([keyOnlyOn('if the contract confirms', 'expert'), ack('A line.')]);
    const r = await submitAnswer(atPress(), content, PRESS_ANSWER, q, 5);
    expect(r.state.points[2]).toMatchObject({ pressed: true, done: false });
    const d = ackCall(q);
    expect(d.system).toContain(ASK_REASON);
    expect(d.user).toContain(`This answer reads as: Competent ("${card2.levels.competent}")`);
    expect(d.user).not.toContain('Expert');
    // Found at the first ask, then pressed: the note says so, never that the key idea came after a question.
    expect(d.user).toContain(`How the point went: ${ENDING_FOR_MODEL.unaided_pressed}`);
    expect(d.user).not.toContain('Found, one further question');
    // After a nudge and a press: with help, one further question.
    const nudged = (await submitAnswer(atPress(), content, 'We could say no.', new ScriptedProvider([reading(MISS)]), 5)).state;
    const w = new ScriptedProvider([keyOnlyOn('if the contract confirms', 'novice'), ack('A line.')]);
    await submitAnswer(nudged, content, PRESS_ANSWER, w, 6);
    expect(ackCall(w).user).toContain(`This answer reads as: Novice ("${card2.levels.novice}")`);
    expect(ackCall(w).user).toContain(`How the point went: ${ENDING_FOR_MODEL.with_help_pressed}`);
  });

  test('the acknowledgement of a press reply asks for no reason', async () => {
    // Placed Competent by the reader, so the cap does not set the rung and the model's reason is kept (copy batch 2: a capped one is not).
    const p = new ScriptedProvider([
      keyOnlyOn('if the contract confirms', 'competent'),
      ack('You named a condition.\n\nThis answer reads as Competent because it needed a further question.'),
      { purpose: 'read_answer', reply: { supplies: true, quote: 'three times the annual fees' } },
      ack('Your reply added a number.\n\nA reason nobody asked for.'),
    ]);
    const a = await submitAnswer(atPress(), content, PRESS_ANSWER, p, 5);
    const reason = 'This answer reads as Competent because it needed a further question.';
    expect(a.state.points[2].read!.reason).toBe(reason);
    const b = await submitAnswer(a.state, content, 'Up to three times the annual fees.', p, 6);
    const c = ackCall(p, 1);
    expect(c.system).not.toContain('blank line');
    expect(c.user).not.toContain('This answer reads as');
    expect(c.user).not.toContain('How the point went');
    const pt = b.state.points[2];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.read!.reason).toBe(reason);
    // Every acknowledgement streams and keeps only its first paragraph; a reason nobody asked for is dropped.
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `Your reply added a number. ${habitAtWork(content.habit(spec2.habit).name)}` });
    expect(JSON.stringify(b.state)).not.toContain('nobody asked');
  });

  test('a crediting reading hands over the point as it will stand, once, before the acknowledgement call; a miss and a press reply never do', async () => {
    const order: string[] = [];
    const previews: SessionState[] = [];
    const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack('You named support.')]);
    const orig = p.text.bind(p);
    p.text = ((req) => (order.push('acknowledge'), orig(req))) as typeof p.text;
    const r = await submitAnswer(analysing(), content, ANSWER, p, 5, undefined, undefined, (st) => (order.push('preview'), previews.push(st)));
    expect(order).toEqual(['preview', 'acknowledge']);
    expect(previews).toHaveLength(1);
    const pv = previews[0].points[0];
    expect(pv.read!.found[0]).toMatchObject({ text: KEY_Q });
    expect(pv).toMatchObject({ done: true, outcome: 'unaided', pending: false });
    expect(pv.turns.at(-1)).toEqual({ role: 'learner', text: ANSWER });
    expect(pv.turns.some((t) => t.kind === 'acknowledge')).toBe(false);
    // The stored state is the preview plus the acknowledgement: the same ticks.
    expect(r.state.points[0].read!.found).toEqual(pv.read!.found);
    expect(r.state.points[0].turns.slice(0, -1)).toEqual(pv.turns);
    // A pressing reading previews pressed and open, with no press turn yet.
    const pressPreviews: SessionState[] = [];
    const q = new ScriptedProvider([keyOnlyOn('if the contract confirms'), ack('A condition.')]);
    const pressed = await submitAnswer(atPress(), content, PRESS_ANSWER, q, 5, undefined, undefined, (st) => pressPreviews.push(st));
    expect(pressPreviews).toHaveLength(1);
    expect(pressPreviews[0].points[2]).toMatchObject({ pressed: true, done: false });
    expect(pressPreviews[0].points[2].turns.some((t) => t.kind === 'press')).toBe(false);
    // A miss: no preview. A reply to the press: no preview.
    const none: SessionState[] = [];
    await submitAnswer(analysing(), content, 'Sales.', new ScriptedProvider([reading([false, false, false])]), 5, undefined, undefined, (st) => none.push(st));
    await submitAnswer(pressed.state, content, 'Three times the annual fees.', new ScriptedProvider([{ purpose: 'read_answer', reply: { supplies: true, quote: 'three times the annual fees' } }, ack('A number.')]), 6, undefined, undefined, (st) => none.push(st));
    expect(none).toHaveLength(0);
  });

  test('splitAcknowledgement keeps the first paragraph as said and the next as the reason', () => {
    expect(splitAcknowledgement('You named support.\n\nIt reads as Expert.')).toEqual({ said: 'You named support.', reason: 'It reads as Expert.' });
    expect(splitAcknowledgement('  \nYou named support.  \n \t\n  It reads as Expert. \n\nA third.')).toEqual({ said: 'You named support.', reason: 'It reads as Expert.' });
    expect(splitAcknowledgement('You named support.\nStill the first paragraph.')).toEqual({ said: 'You named support.\nStill the first paragraph.', reason: null });
    expect(splitAcknowledgement('You named support.\n\n   ')).toEqual({ said: 'You named support.', reason: null });
    expect(splitAcknowledgement('')).toEqual({ said: '', reason: null });
  });

  test('only the first paragraph streams', () => {
    const run = (deltas: string[]) => {
      const got: string[] = [];
      const f = firstParagraph((d) => got.push(d))!;
      for (const d of deltas) f(d);
      return got;
    };
    // The blank line arrives across two deltas: nothing after it is forwarded.
    expect(run(['You named ', 'support.\n', '\nIt reads', ' as Expert.']).join('')).toBe('You named support.\n');
    // The first delta already holds the blank line: only the part before it is forwarded.
    expect(run(['You named support.\n\nIt reads as Expert.', ' More.'])).toEqual(['You named support.']);
    // No blank line ever: everything streams.
    expect(run(['You named ', 'support.\nAnd ', 'finance.'])).toEqual(['You named ', 'support.\nAnd ', 'finance.']);
    // Leading blank lines are not the end of the first paragraph.
    expect(run(['\n\nYou named', ' support.\n\nReason.']).join('')).toBe('\n\nYou named support.');
    expect(firstParagraph(undefined)).toBeUndefined();
  });

  test('the reason is stored on the read and kept out of the mentor turn', async () => {
    const reason = 'This answer reads as Expert because it named both teams unprompted; nothing further would move it.';
    const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack(`You named support and finance.\n\n${reason}`)]);
    const deltas: string[] = [];
    const r = await submitAnswer(analysing(), content, ANSWER, p, 5, (d) => deltas.push(d));
    const pt = r.state.points[0];
    expect(pt.read!.reason).toBe(reason);
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `You named support and finance. ${LINE0}` });
    expect(JSON.stringify(pt.turns)).not.toContain('nothing further');
    expect(deltas.join('')).not.toContain('nothing further');
    // A reason that would not fit whole within 300 characters is not stored (it is never cut for display): the fixed line shows.
    const long = `${'This answer reads as Expert. '.repeat(20)}`.trim();
    const q = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack(`Said.\n\n${long}`)]);
    expect((await submitAnswer(analysing(), content, ANSWER, q, 5)).state.points[0].read!.reason).toBeNull();
    // On a press step the reason is stored with the read while the point is still open.
    const w = new ScriptedProvider([keyOnlyOn('if the contract confirms', 'competent'), ack('A condition.\n\nIt reads as Competent.')]);
    const pressedPt = (await submitAnswer(atPress(), content, PRESS_ANSWER, w, 5)).state.points[2];
    expect(pressedPt.read!.reason).toBe('It reads as Competent.');
    expect(pressedPt.turns.slice(-2).map((t) => t.text)).toEqual(['A condition.', spec2.press!.question]);
  });

  test('where the cap, not the answer, set the rung, the model\'s reason is not stored (copy batch 2, B1 to B3)', async () => {
    // Placed Expert by the reader, lowered to Competent by the press: the model's sentence would explain the rung from the content.
    const w = new ScriptedProvider([keyOnlyOn('if the contract confirms', 'expert'), ack('A condition.\n\nIt would move up by adding a short condition up front.')]);
    const pt = (await submitAnswer(atPress(), content, PRESS_ANSWER, w, 5)).state.points[2];
    expect(pt.read!.placement).toBe('expert');
    expect(pt.read!.reason).toBeNull();
    expect(JSON.stringify(pt)).not.toContain('move up');
  });

  test.each([
    ['a percent sign', 'This answer reads as Competent; about 60% of what moves it up is there.'],
    ['the word percent', 'This answer reads as Competent at forty percent of the way up.'],
    ['N of M', 'This answer reads as Competent with 2 of 3 found.'],
    ['N out of M', 'This answer reads as Competent with 2 out of 3 found.'],
    ['N/M', 'This answer reads as Competent at 2/3.'],
    ['score', 'This answer would score as Competent.'],
    ['rank', 'This answer would rank as Competent.'],
    ['streak', 'This answer keeps a streak going at Competent.'],
    ['half', 'This answer has half of what an expert would say.'],
    ['you are a novice', 'Here you are a novice, and naming the cost would move it up.'],
    ['you are competent', 'You are competent at this, and naming the cost would move it up.'],
    ['you are an expert', 'You are an expert here.'],
    ['you are a beginner', 'You are a beginner at this.'],
  ])('a reason that says %s is not stored, so the fixed line shows instead', async (_name, reason) => {
    const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack(`You named support and finance.\n\n${reason}`)]);
    const pt = (await submitAnswer(analysing(), content, ANSWER, p, 5)).state.points[0];
    expect(pt.read!.reason).toBeNull();
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `You named support and finance. ${LINE0}` });
  });

  test('a reason with an ordinary date, time span, half or rank in it is stored; a share or a ranking is not', async () => {
    const run = async (reason: string) => {
      const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack(`Said.\n\n${reason}`)]);
      return (await submitAnswer(analysing(), content, ANSWER, p, 5)).state.points[0].read!.reason;
    };
    for (const r of ['Support runs 24/7 under the plan.', 'The deal closes on 11/22.', 'It slips into the second half of the quarter.', 'You named who ranks first among the risks.']) {
      expect(await run(r)).toBe(r);
    }
    for (const r of ['You found 2/3.', 'You have half of it.', 'Your ranking is high.']) expect(await run(r)).toBeNull();
  });

  test('the reasons Opus wrote in the real runs are stored unchanged', async () => {
    for (const reason of [
      'This reads as Competent because the list came with a prompt; it would move up if you named support and finance on your own before answering the deal question, and said what each needs to see before signing.',
      'The answer reads at Competent because it suggests an alternative to a plain yes, and adding a line on why that condition matters would move it to "Offers a short, specific condition up front and says why it matters."',
    ]) {
      const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack(`Said.\n\n${reason}`)]);
      expect((await submitAnswer(analysing(), content, ANSWER, p, 5)).state.points[0].read!.reason).toBe(reason);
    }
  });

  test('CRLF paragraphs split as LF ones do: the first is the mentor’s turn and the only part streamed, the second the reason', async () => {
    for (const sep of ['\r\n\r\n', '\n\r\n', '\r\n\n', '\r\n \t\r\n']) {
      expect(splitAcknowledgement(`You named support.${sep}It reads as Expert.`)).toEqual({ said: 'You named support.', reason: 'It reads as Expert.' });
    }
    const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack('You named support and finance.\r\n\r\nIt reads as Expert.')]);
    const deltas: string[] = [];
    const pt = (await submitAnswer(analysing(), content, ANSWER, p, 5, (d) => deltas.push(d))).state.points[0];
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `You named support and finance. ${LINE0}` });
    expect(pt.read!.reason).toBe('It reads as Expert.');
    expect(deltas.join('')).toBe('You named support and finance.');
    // Streamed across deltas: nothing after the blank line is forwarded.
    const got: string[] = [];
    const f = firstParagraph((d) => got.push(d))!;
    for (const d of ['You named ', 'support.\r\n', '\r\nIt reads', ' as Expert.']) f(d);
    expect(got.join('').trimEnd()).toBe('You named support.');
  });

  test('a failed acknowledgement leaves the reason null', async () => {
    for (const reply of [{ fail: 'network' }, '', 'Only one paragraph, no reason.']) {
      const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack(reply)]);
      const r = await submitAnswer(analysing(), content, ANSWER, p, 5);
      expect(r.failure).toBeUndefined();
      expect(r.state.points[0].read!.reason).toBeNull();
      expect(r.state.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
    }
    const p = new ScriptedProvider([reading([true, false, false], [KEY_Q], 'expert'), ack({ fail: 'network' })]);
    const r = await submitAnswer(analysing(), content, ANSWER, p, 5);
    expect(r.state.points[0].turns.at(-1)!.text).toBe(`You have it: "${KEY_Q}". ${LINE0}`);
  });
});

describe('which follow-up: routed by the gap, and no line said twice', () => {
  const wording = (on: boolean) => {
    (FOLLOW_UP as { worded: boolean }).worded = on;
  };
  afterEach(() => wording(true));

  const GAPS: Gap[] = ['none', 'missing_idea', 'misapplied', 'misconception', 'incomplete'];
  type Move = { kind: 'miss'; gap: Gap } | { kind: 'unsure' } | { kind: 'help'; help: 'nudge' | 'smaller' };
  const MOVES: Move[] = [
    ...GAPS.map((gap): Move => ({ kind: 'miss', gap })),
    { kind: 'unsure' },
    { kind: 'help', help: 'nudge' },
    { kind: 'help', help: 'smaller' },
  ];
  const missOf = (gap: Gap): ScriptEntry => read({ specifics: MISS.map(() => ({ shown: false, quote: '' })), gap, touched: [], placement: 'novice' });
  async function apply(st: SessionState, c: Content, m: Move): Promise<SessionState> {
    if (m.kind === 'unsure') return pressUnsure(st, c, 5);
    if (m.kind === 'help') return pressHelp(st, c, m.help, 5);
    return (await submitAnswer(st, c, 'Probably just Dana.', new ScriptedProvider([missOf(m.gap)]), 5)).state;
  }
  /** The frozen content with a second smaller step on the first point's criterion. */
  const SECOND_STEP = 'Whose budget pays for the credits if the service is down for a day?';
  function withTwoSteps(): Content {
    const raw = structuredClone(rawTestContent());
    const cardRaw = raw.cards.find((c) => (c as { id?: string }).id === spec0.habit) as { criteria: { id: string; smaller_steps: string[] }[] };
    cardRaw.criteria.find((c) => c.id === spec0.target)!.smaller_steps.push(SECOND_STEP);
    return loadContent(raw);
  }
  const followUpsSaid = (st: SessionState) => st.points[0].turns.filter((t) => t.kind === 'nudge' || t.kind === 'smaller');

  test('no line is said twice on a point, over every sequence of inputs', async () => {
    wording(false);
    const two = withTwoSteps();
    expect(two.habit(spec0.habit).criteria.find((c) => c.id === spec0.target)!.smaller_steps).toHaveLength(2);
    for (const c of [content, two]) {
      const start = openPoint(toAnalyse(startSession(c.scenario('friday-signature'), 'guided', 1, 'sess'), 2), c, 3);
      let visited = 0;
      const walk = async (st: SessionState, depth: number) => {
        visited++;
        const said = followUpsSaid(st).map((t) => t.text);
        expect(new Set(said).size).toBe(said.length);
        expect(said.length).toBeLessThanOrEqual(2);
        expect(st.points[0].help).toHaveLength(said.length);
        expect(said.every((t) => typeof t === 'string' && t !== '')).toBe(true);
        if (depth === 4) return;
        for (const m of MOVES) await walk(await apply(st, c, m), depth + 1);
      };
      await walk(start, 0);
      expect(visited).toBe(1 + 8 + 64 + 512 + 4096);
    }
  });

  test('an incomplete answer gets the smaller question first; a missing idea gets the nudge', async () => {
    wording(false);
    expect(FOLLOW_UP_FOR_GAP).toEqual({ none: 'nudge', missing_idea: 'nudge', misapplied: 'nudge', misconception: 'nudge', incomplete: 'smaller' });
    const incomplete = await apply(analysing(), content, { kind: 'miss', gap: 'incomplete' });
    expect(incomplete.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: crit0.smaller_steps[0] });
    expect(incomplete.points[0].help).toEqual(['smaller']);
    // The card has one smaller step, already said: the next incomplete answer gets the nudge.
    const again = await apply(incomplete, content, { kind: 'miss', gap: 'incomplete' });
    expect(again.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
    expect(again.points[0].help).toEqual(['smaller', 'nudge']);
    for (const gap of ['none', 'missing_idea', 'misapplied', 'misconception'] as const) {
      const st = await apply(analysing(), content, { kind: 'miss', gap });
      expect(st.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
      const next = await apply(st, content, { kind: 'miss', gap });
      expect(next.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: crit0.smaller_steps[0] });
    }
  });

  test('"Make it smaller" twice on a card with one smaller step gives that step and then the nudge; with two, both steps in order', () => {
    let st = pressHelp(pressHelp(analysing(), content, 'smaller', 4), content, 'smaller', 5);
    expect(followUpsSaid(st).map((t) => [t.kind, t.text])).toEqual([
      ['smaller', crit0.smaller_steps[0]],
      ['nudge', crit0.nudge],
    ]);
    expect(st.points[0].help).toEqual(['smaller', 'nudge']);
    const two = withTwoSteps();
    st = openPoint(toAnalyse(startSession(two.scenario('friday-signature'), 'guided', 1, 'sess'), 2), two, 3);
    st = pressHelp(pressHelp(st, two, 'smaller', 4), two, 'smaller', 5);
    expect(followUpsSaid(st).map((t) => t.text)).toEqual([crit0.smaller_steps[0], SECOND_STEP]);
    expect(st.points[0].help).toEqual(['smaller', 'smaller']);
    // And through the ladder alone.
    expect(nextStep(fresh({ followUps: 1, help: ['smaller'] }), { kind: 'help', help: 'smaller' })!.say).toBe('nudge');
    expect(nextStep(fresh({ followUps: 1, help: ['smaller'] }), { kind: 'help', help: 'smaller' }, undefined, { smallerSteps: 2, drift: false })!.say).toBe('smaller');
  });

  test('a ladder that drifts asks for the smaller rung on a miss or "I\'m not sure", and Nudge me still gives the nudge', () => {
    const drift = { smallerSteps: 1, drift: true };
    expect(nextStep(fresh(), given(miss), undefined, drift)!.say).toBe('smaller');
    expect(nextStep(fresh(), { kind: 'unsure' }, undefined, drift)!.say).toBe('smaller');
    expect(nextStep(fresh(), { kind: 'help', help: 'nudge' }, undefined, drift)!.say).toBe('nudge');
    expect(nextStep(fresh({ followUps: 1, help: ['smaller'] }), { kind: 'unsure' }, undefined, drift)!.say).toBe('nudge');
  });

  test('a learner who is never sure finishes every scenario in the content, and no point takes more than two follow-ups', () => {
    const contents: [string, Content, string[]][] = [];
    const levels = ['guided', 'supported', 'independent'] as const;
    const everyScenario = (c: Content, extra: string[] = []) => [...levels.flatMap((l) => c.seeds(l).map((x) => x.id)), c.sampleScenario().id, ...extra];
    const frozen = testContent();
    contents.push(['the frozen content', frozen, everyScenario(frozen)]);
    const whole = loadContent(wholeSetRaw());
    contents.push(['the bundled content', whole, everyScenario(whole)]);
    const written = writtenScenario();
    const withWritten = testContent().withScenarios([written]);
    contents.push(['a written scenario', withWritten, everyScenario(withWritten, [written.id])]);
    for (const [name, c, ids] of contents) {
      expect(ids.length, name).toBeGreaterThan(0);
      for (const id of ids) {
        const sc = c.scenario(id);
        let st = openPoint(toAnalyse(startSession(sc, 'guided', 1, `s-${id}`), 2), c, 3);
        for (let i = 0; i < sc.points.length; i++) {
          expect(st.stage, `${name} ${id}`).toBe('analyse');
          let presses = 0;
          while (!st.points[i].done) {
            st = pressUnsure(st, c, 4);
            expect(++presses, `${id} point ${i}`).toBeLessThanOrEqual(3);
          }
          const pt = st.points[i];
          expect(pt).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
          const said = pt.turns.filter((t) => t.kind === 'nudge' || t.kind === 'smaller').map((t) => t.text);
          expect(said, `${id} point ${i}`).toHaveLength(2);
          expect(new Set(said).size, `${id} point ${i}`).toBe(2);
          expect(pt.turns.at(-1)!.kind).toBe('reveal');
          st = nextPoint(st, c, 5);
        }
        expect(st.stage, `${name} ${id}`).toBe('advise');
      }
    }
  });
});

describe('an observation already made is carried forward', () => {
  const spec1 = s.points[1];
  const spec2 = s.points[2];
  const ack: ScriptEntry = { purpose: 'acknowledge', reply: 'A line.' };
  const EARLIER = 'Finance pays the credits, and Dana wants this signed before the quarter closes on Friday.';
  const CARRIED_Q = 'before the quarter closes on Friday';
  const question = (text: string): Turn => ({ role: 'mentor', kind: 'question', text });
  const learner = (text: string): Turn => ({ role: 'learner', text });
  /** A session at point `at`, every point before it closed with the turns given (by default the question and EARLIER). */
  const atPoint = (at: number, turnsOf: (i: number) => Turn[] = (i) => [question(s.points[i].question), learner(EARLIER)]): SessionState => {
    const st = analysing();
    const points = st.points.map((p, i) => (i < at ? { ...p, done: true, outcome: 'unaided' as const, turns: turnsOf(i) } : p));
    return openPoint({ ...st, current: at, points }, content, 4);
  };
  const reads = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'read_answer');
  const followUpCalls = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'follow_up').length;

  test("words found only in an earlier point's answer tick the notice and say which point", async () => {
    const st = atPoint(2, (i) => (i === 0 ? [question(s.points[0].question), learner('Only Dana has to agree.')] : [question(spec1.question), learner('Not sure yet.'), learner(EARLIER)]));
    const answer = 'Yes if we keep a stated number on the cap and Dana can take it to Northwind today.';
    const p = new ScriptedProvider([read(replyOf([true, false, true], ['Yes if we keep a stated number', '', CARRIED_Q], 'expert')), ack]);
    const pt = (await submitAnswer(st, content, answer, p, 9)).state.points[2];
    // Point 2's second answer holds the words: the span says which point, and indexes that point's answers.
    const start = EARLIER.indexOf(CARRIED_Q);
    expect(pt.read!.found[2]).toEqual({ answer: 1, start, end: start + CARRIED_Q.length, text: CARRIED_Q, from: 1 });
    expect(pt.read!.found[0]).toMatchObject({ answer: 0, text: 'Yes if we keep a stated number' });
    expect(pt.read!.found[0]!.from).toBeUndefined();
    expect(pt.read!.dropped).toBe(0);
    // The reader was given the earlier answers, by point, and told that a notice stated there is shown.
    const call = reads(p)[0];
    expect(call.user).toContain('What the learner wrote at earlier points of this session:\nPoint 1: Only Dana has to agree.\nPoint 2: Not sure yet. / ' + EARLIER);
    expect(call.system).toContain("- Judge this answer first. Where this answer states a notice, quote this answer's words. Only for a notice this answer does not state, and that the learner already stated in the earlier answers above, mark it shown and quote those earlier words.");
  });

  test('words in a mentor\'s turn or in "I\'m not sure" are never carried', async () => {
    const MENTOR = 'Support takes the first call from every customer';
    const COLLEAGUE = 'Dana is paid on signature and not on the aftermath';
    const st = atPoint(1, () => [question(s.points[0].question), learner(UNSURE_TEXT), learner("i'm NOT sure"), { role: 'mentor', kind: 'nudge', text: MENTOR }, { role: 'colleague', text: COLLEAGUE }, learner(EARLIER)]);
    // Notice 1 quoted from the mentor's turn, notice 2 from the colleague's, three times over: neither ticks.
    const p = new ScriptedProvider([0, 1, 2].map(() => read(replyOf([false, true, true], ['', MENTOR, COLLEAGUE], 'novice'))));
    const r = await submitAnswer(st, content, 'It is about the quarter.', p, 9);
    expect(r.state.points[1].read!.found).toEqual([null, null, null]);
    expect(r.state.points[1].read!.dropped).toBe(2);
    const user = reads(p)[0].user;
    expect(user).toContain(`Point 1: ${EARLIER}`);
    expect(user).not.toContain(MENTOR);
    expect(user).not.toContain(COLLEAGUE);
    expect(user).not.toMatch(/not sure/i);
    // "I'm not sure", called the key: no words of the learner's hold it, so the reading cannot be used.
    const q = new ScriptedProvider([0, 1, 2].map(() => read(replyOf([true, false, false], [UNSURE_TEXT]))));
    expect((await submitAnswer(st, content, 'It is about the quarter.', q, 9)).couldNotAssess).toBe(true);
  });

  test('a point whose earlier answers are only "I\'m not sure" reads with no earlier answers', async () => {
    const st = atPoint(1, () => [question(s.points[0].question), learner(UNSURE_TEXT)]);
    const p = new ScriptedProvider([read(replyOf(MISS))]);
    await submitAnswer(st, content, 'It is about the quarter.', p, 9);
    expect(reads(p)[0].user).not.toContain('What the learner wrote at earlier points');
    expect(reads(p)[0].system).not.toContain('earlier answers');
  });

  test('a quote in both is this answer\'s', async () => {
    const st = atPoint(1);
    const answer = `Friday matters ${CARRIED_Q}, so the deal slips a quarter.`;
    const p = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'expert')), ack]);
    const pt = (await submitAnswer(st, content, answer, p, 9)).state.points[1];
    const start = answer.indexOf(CARRIED_Q);
    expect(pt.read!.found[0]).toEqual({ answer: 0, start, end: start + CARRIED_Q.length, text: CARRIED_Q });
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('a key notice found only in an earlier point\'s answer does not close the point: the follow-up says it was raised earlier, then a question: the worded follow-up, else the point\'s own', async () => {
    const st = atPoint(1);
    const nudge = content.habit(spec1.habit).criteria.find((c) => c.id === spec1.target)!.nudge;
    const p = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), { purpose: 'follow_up', reply: 'What would Dana lose if it slipped?' }]);
    const r = await submitAnswer(st, content, 'As I said before.', p, 9);
    const pt = r.state.points[1];
    expect(pt).toMatchObject({ done: false, outcome: null, followUps: 1, help: ['nudge'] });
    const said = pt.turns.at(-1)!;
    // The device's lead, then the nudge worded to the answer (paid run 3, finding 2): what to add, not the bare question.
    expect(said).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', 'What would Dana lose if it slipped?'), worded: true });
    expect(said.text).toBe('You raised this at the first point, and it counts here too. This question asks something more of it: What would Dana lose if it slipped?');
    expect(said.text).not.toContain(spec1.question);
    expect(followUpCalls(p)).toBe(1);
    // The writer was asked for the nudge, with the card's nudge as its substance.
    expect(p.calls.find((c) => c.purpose === 'follow_up')!.user).toContain(nudge);
    // Shown as found, from the first point, for display.
    expect(pt.read!.found[0]).toMatchObject({ text: CARRIED_Q, from: 0 });
    expect(pt.read!.placement).toBeNull();
    // The wording failed: the lead is followed by a question, the point's own as before finding 2, never the card's line (R-T20-3, R6).
    const f = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), { purpose: 'follow_up', reply: { fail: 'unusable' } }]);
    const failed = (await submitAnswer(st, content, 'As I said before.', f, 9)).state.points[1].turns.at(-1)!;
    expect(failed).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', spec1.question) });
    expect(failed.text).not.toContain(nudge);
    // Refused by the device's check (two questions): the same.
    const twice = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), { purpose: 'follow_up', reply: 'Who pays? And when?' }]);
    expect((await submitAnswer(st, content, 'As I said before.', twice, 9)).state.points[1].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', spec1.question) });
    // Still only carried after the carried ask: the card's next line, worded as usual.
    const q = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), { purpose: 'follow_up', reply: 'What would move that date?' }]);
    const r2 = await submitAnswer(r.state, content, 'Same as before.', q, 10);
    const pt2 = r2.state.points[1];
    expect(followUpCalls(q)).toBe(1);
    expect(pt2).toMatchObject({ done: false, followUps: 2, help: ['nudge', 'smaller'] });
    expect(pt2.turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: 'What would move that date?', worded: true });
    // And the cap holds: still only carried, the reveal.
    const z = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice'))]);
    const pt3 = (await submitAnswer(r2.state, content, 'Still as before.', z, 11)).state.points[1];
    expect(pt3).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
  });

  test('the carried ask is said on a third point with the ordinal of the point that holds the words', async () => {
    const st = atPoint(2, (i) => [question(s.points[i].question), learner(i === 1 ? EARLIER : 'Only Dana.')]);
    const p = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q]))]);
    const pt = (await submitAnswer(st, content, 'As before.', p, 9)).state.points[2];
    // No wording scripted (the call fails): the point's question after the lead.
    expect(pt.turns.at(-1)!.text).toBe(CARRIED_ASK('second', spec2.question));
    expect(pt.pressed).toBeUndefined();
  });

  test('the carried ask goes through the question-of-fact pair: a misconception asks for the fact and marks it; a marked point asks whether it matters', async () => {
    const Q = 'What does Northwind actually need by Friday?';
    // A misconception: the writer is under the question that brings out the fact, and the point is marked as having asked it.
    const p = new ScriptedProvider([read({ ...replyOf([true, false, false], [CARRIED_Q], 'novice'), gap: 'misconception' }), { purpose: 'follow_up', reply: Q }]);
    const pt = (await submitAnswer(atPoint(1), content, 'As I said before.', p, 9)).state.points[1];
    expect(p.calls.find((c) => c.purpose === 'follow_up')!.system).toContain(BRINGS_OUT_FACT);
    expect(pt.factAsked).toBe(true);
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', Q), worded: true });
    // A point already marked: the writer asks whether it matters here.
    const st0 = atPoint(1);
    const marked = { ...st0, points: st0.points.map((x, i) => (i === 1 ? { ...x, factAsked: true as const } : x)) };
    const q = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), { purpose: 'follow_up', reply: 'Does that matter here?' }]);
    const after = (await submitAnswer(marked, content, 'As I said before.', q, 9)).state.points[1];
    expect(q.calls.find((c) => c.purpose === 'follow_up')!.system).toContain(DOES_IT_MATTER);
    expect(after.turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', 'Does that matter here?'), worded: true });
    // Under the pair a line that is not one question is asked for again, and still refused, the point's question follows the lead.
    const r = new ScriptedProvider([read({ ...replyOf([true, false, false], [CARRIED_Q], 'novice'), gap: 'misconception' }), ...Array.from({ length: 1 + MAX_REASKS }, () => ({ purpose: 'follow_up' as const, reply: 'You assume Friday is fixed. Is it?' }))]);
    const refused = (await submitAnswer(atPoint(1), content, 'As I said before.', r, 9)).state.points[1];
    expect(r.calls.filter((c) => c.purpose === 'follow_up')).toHaveLength(1 + MAX_REASKS);
    expect(refused.turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', spec1.question) });
    // The point's own question is not the question of fact: the point is not marked, so the next follow-up is not "does it matter" (N3).
    expect(refused.factAsked).toBeUndefined();
    // Worded under the pair, it is marked (above); a failed call falls back and is not.
    const failed = new ScriptedProvider([read({ ...replyOf([true, false, false], [CARRIED_Q], 'novice'), gap: 'misconception' }), { purpose: 'follow_up', reply: { fail: 'unusable' } }]);
    expect((await submitAnswer(atPoint(1), content, 'As I said before.', failed, 9)).state.points[1].factAsked).toBeUndefined();
    // A point already marked, whose carried ask falls back: it keeps the mark it had (N6).
    const pre = atPoint(1);
    const premarked = { ...pre, points: pre.points.map((x, i) => (i === 1 ? { ...x, factAsked: true as const } : x)) };
    const fell = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), { purpose: 'follow_up', reply: { fail: 'unusable' } }]);
    const kept = (await submitAnswer(premarked, content, 'As I said before.', fell, 9)).state.points[1];
    expect(kept.turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', spec1.question) });
    expect(kept.factAsked).toBe(true);
  });

  test('a carried ask after the nudge was said names the next smaller step, and is recorded as it', async () => {
    // The learner missed once (the nudge), then answered with only the earlier point's words.
    const crit = content.habit(spec1.habit).criteria.find((c) => c.id === spec1.target)!;
    const st0 = atPoint(1);
    const st = { ...st0, points: st0.points.map((x, i) => (i === 1 ? { ...x, followUps: 1 as const, help: ['nudge' as const], turns: [...x.turns, learner('Not sure.'), { role: 'mentor' as const, kind: 'nudge' as const, text: crit.nudge }] } : x)) };
    const p = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), { purpose: 'follow_up', reply: 'What would settle it with Dana?' }]);
    const pt = (await submitAnswer(st, content, 'As I said before.', p, 9)).state.points[1];
    expect(pt).toMatchObject({ followUps: 2, help: ['nudge', 'smaller'], carriedAsked: true });
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: CARRIED_ASK('first', 'What would settle it with Dana?'), worded: true });
    // The writer was asked for the smaller step, with the card's step as its substance.
    expect(p.calls.find((c) => c.purpose === 'follow_up')!.user).toContain(crit.smaller_steps[0]);
    // And through the ladder alone: the step says the line, carried.
    const step = nextStep(st.points[1], { kind: 'reading', reading: { shows: [false, false, false], found: [{ answer: 0, start: 0, end: 3, text: 'abc', from: 0 }, null, null], gap: 'none', touched: [], dropped: 0, carriedKey: 0 } })!;
    expect(step).toMatchObject({ say: 'smaller', carried: 0 });
  });

  test('after that follow-up, the idea stated on this point credits it "with help" and Competent at most', async () => {
    const st = atPoint(1);
    const answer = 'Friday is the quarter end, and the deal moves a quarter if it slips.';
    const KEY = 'Friday is the quarter end';
    const p = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice')), read(replyOf([true, false, false], [KEY], 'expert')), ack]);
    const a = await submitAnswer(st, content, 'As I said before.', p, 9);
    const b = await submitAnswer(a.state, content, answer, p, 10);
    const pt = b.state.points[1];
    expect(pt).toMatchObject({ done: true, outcome: 'with_help', followUps: 1 });
    // The span on this point replaces the carried one, and the placement is this reading's.
    expect(pt.read!.found[0]).toEqual({ answer: 1, start: 0, end: KEY.length, text: KEY });
    expect(pt.read!.placement).toBe('expert');
    expect(capPlacement(pt, pt.read!.placement)).toBe('competent');
  });

  test('a carried tick on a notice that is not the key asks nothing more', async () => {
    // At the yes-if point the pressed notice is carried: it counts as shown, so no press is asked.
    const CAP = 'keep a stated number on the cap';
    const st = atPoint(2, (i) => [question(s.points[i].question), learner(i === 0 ? `We must ${CAP} whatever happens.` : 'Quarter end.')]);
    const KEY = 'Yes if Northwind confirms';
    const p = new ScriptedProvider([read(replyOf([true, true, false], [KEY, CAP], 'expert')), ack]);
    const pt = (await submitAnswer(st, content, `${KEY} the account holds no personal data.`, p, 9)).state.points[2];
    expect(spec2.press!.notice).toBe(1);
    expect(pt.read!.found[1]).toMatchObject({ text: CAP, from: 0 });
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.pressed).toBeUndefined();
    expect(pt.turns.filter((t) => t.kind === 'press')).toEqual([]);
  });

  test('a reply that quotes this answer\'s words for the key ticks it on this point, though the earlier answers hold the idea too', async () => {
    // The learner restates here what they said at the first point, the quoted words standing in both; the reader quotes them.
    const FIRST = "Finance pays the credits, and Friday is Dana's quarter-end target.";
    const st = atPoint(1, () => [question(s.points[0].question), learner(FIRST)]);
    const answer = "The date is Dana's quarter-end target, not a Northwind deadline.";
    expect(FIRST).toContain("Dana's quarter-end target");
    expect(answer).toContain("Dana's quarter-end target");
    const p = new ScriptedProvider([read(replyOf([true, false, false], ["Dana's quarter-end target"], 'expert')), ack]);
    const pt = (await submitAnswer(st, content, answer, p, 9)).state.points[1];
    expect(pt.read!.found[0]).toMatchObject({ answer: 0, text: "Dana's quarter-end target" });
    expect(pt.read!.found[0]!.from).toBeUndefined();
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('a repeat claim on a key held as carried, with words found nowhere, is dropped and the key stays carried', async () => {
    const st = atPoint(1);
    const p = new ScriptedProvider([read(replyOf([true, false, false], [CARRIED_Q], 'novice'))]);
    const a = await submitAnswer(st, content, 'As I said before.', p, 9);
    const held = a.state.points[1].read!.found[0];
    expect(held).toMatchObject({ from: 0 });
    // The next answer: the reader claims the key with words the learner never typed, every time it is asked.
    const q = new ScriptedProvider([0, 1, 2].map(() => read(replyOf([true, false, false], ['words never typed anywhere'], 'expert'))));
    const r = await submitAnswer(a.state, content, 'As I said.', q, 10);
    expect(r.couldNotAssess).toBeUndefined();
    const pt = r.state.points[1];
    expect(pt.read!.found[0]).toEqual(held);
    expect(pt.read!.dropped).toBe(1);
    expect(pt.read!.placement).toBeNull();
    // A miss for the ladder, after the carried ask: the card's next line.
    expect(pt).toMatchObject({ done: false, followUps: 2, help: ['nudge', 'smaller'] });
  });

  test('a key never held, claimed with words found nowhere, makes the reading unusable at a later point too', async () => {
    const st = atPoint(1);
    const p = new ScriptedProvider([0, 1, 2].map(() => read(replyOf([true, false, false], ['words never typed anywhere']))));
    const r = await submitAnswer(st, content, 'It is about the quarter.', p, 9);
    expect(r.couldNotAssess).toBe(true);
    expect(r.state.points[1].read).toBeUndefined();
  });

  test('a notice other than the key held as carried is marked already found to the reader, and a claim on it is not asked again', async () => {
    const st = atPoint(1);
    const p = new ScriptedProvider([read(replyOf([false, false, true], ['', '', CARRIED_Q], 'novice'))]);
    const a = await submitAnswer(st, content, 'It is about the quarter.', p, 9);
    const held = a.state.points[1].read!.found[2];
    expect(held).toMatchObject({ from: 0 });
    const q = new ScriptedProvider([read(replyOf([false, false, true], ['', '', 'words never typed anywhere'], 'novice')), read(replyOf(MISS))]);
    const b = await submitAnswer(a.state, content, 'Still the quarter.', q, 10);
    expect(reads(q)).toHaveLength(1);
    expect(reads(q)[0].user).toContain(`3 (already found). ${spec1.notices[2].text}`);
    expect(b.state.points[1].read!.found[2]).toEqual(held);
    expect(b.state.points[1].read!.dropped).toBe(0);
  });

  test('on the learner\'s own scenario: a carried key gets the carried ask, and the idea stated on the point credits it', async () => {
    const own = ownScenario();
    const c = withOwn(own);
    expect(own.points.every((x) => x.notices.length === 1)).toBe(true);
    const OWN_EARLIER = 'The sales lead wants it closed before the quarter ends, and support carries the fallout.';
    const OWN_Q = 'before the quarter ends';
    let st = openPoint(toAnalyse(startSession(own, own.level, 1, 'own-sess'), 2), c, 3);
    st = { ...st, current: 1, points: st.points.map((x, i) => (i === 0 ? { ...x, done: true, outcome: 'unaided' as const, turns: [...x.turns, learner(OWN_EARLIER)] } : x)) };
    st = openPoint(st, c, 4);
    const p = new ScriptedProvider([read(replyOf([true], [OWN_Q], 'novice')), { purpose: 'follow_up', reply: 'A worded line?' }]);
    const a = await submitAnswer(st, c, 'As before.', p, 9);
    const pa = a.state.points[1];
    expect(pa).toMatchObject({ done: false, followUps: 1, help: ['nudge'] });
    expect(pa.turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', own.points[1].question) });
    expect(followUpCalls(p)).toBe(0);
    expect(pa.read!.found[0]).toMatchObject({ text: OWN_Q, from: 0 });
    const KEY = 'tied to the sales target';
    const q = new ScriptedProvider([read(replyOf([true], [KEY], 'expert')), ack]);
    const pb = (await submitAnswer(a.state, c, `The deadline is ${KEY} for the quarter.`, q, 10)).state.points[1];
    expect(pb).toMatchObject({ done: true, outcome: 'with_help' });
    expect(pb.read!.found[0]).toMatchObject({ answer: 1, text: KEY });
    expect(pb.read!.found[0]!.from).toBeUndefined();
  });

  test('a carried tick is replaced by words on this point, and a tick on this point is never replaced by a carried one', async () => {
    const st = atPoint(1);
    const NOW = 'a date Northwind needs is a different thing';
    const first = `It could be ${NOW}.`;
    const p = new ScriptedProvider([
      read(replyOf([false, true, true], ['', NOW, CARRIED_Q], 'novice')),
      // The next reading quotes earlier words for notice 1 (found here already) and this point's words for notice 2.
      read(replyOf([false, true, true], ['', CARRIED_Q, 'ask Dana what the date is for'], 'novice')),
    ]);
    const a = (await submitAnswer(st, content, first, p, 9)).state;
    expect(a.points[1].read!.found[1]).toMatchObject({ answer: 0, text: NOW });
    expect(a.points[1].read!.found[1]!.from).toBeUndefined();
    expect(a.points[1].read!.found[2]).toMatchObject({ text: CARRIED_Q, from: 0 });
    const b = (await submitAnswer(a, content, 'I would ask Dana what the date is for.', p, 10)).state;
    const secondUser = reads(p)[1].user;
    expect(b.points[1].read!.found[1]).toEqual(a.points[1].read!.found[1]);
    const second = 'I would ask Dana what the date is for.';
    const at = second.indexOf('ask Dana');
    expect(b.points[1].read!.found[2]).toEqual({ answer: 1, start: at, end: at + 29, text: 'ask Dana what the date is for' });
    // Both are held, so the second reader is asked nothing on either; words on this point still win where it gives them.
    expect(secondUser).toContain(`2 (already found). ${spec1.notices[1].text}`);
    expect(secondUser).toContain(`3 (already found). ${spec1.notices[2].text}`);
  });
});

describe('an acknowledgement opens with the observation, streamed or whole', () => {
  const answer = 'support and finance';
  const hit = () => read(replyOf([true, false, false], ['support and finance'], 'expert', ['who-else-is-affected', 'why-now']));
  test('a written session\'s streamed acknowledgement is stored as it was shown: the trimmed one, and the learner never read the opener', async () => {
    const told = 'I like how you named support and finance as the ones who carry it, and you gave the reason.';
    const deltas: string[] = [];
    const p = new ScriptedProvider([hit(), { purpose: 'acknowledge', reply: told }]);
    const r = await submitAnswer(analysing(), content, answer, p, 5, (d) => deltas.push(d));
    const shown = deltas.join('');
    expect(shown).toBe('You named support and finance as the ones who carry it, and you gave the reason.');
    // What streamed is the model's trimmed text; what is stored is that, then the device's sentence (Task 11).
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `${shown} ${LINE0}` });
    expect(p.calls.filter((c) => c.purpose === 'acknowledge')).toHaveLength(1);
  });

  test('a short streamed acknowledgement is shown when the stream ends, trimmed; one with no opener is shown as it came', async () => {
    const deltas: string[] = [];
    const p = new ScriptedProvider([hit(), { purpose: 'acknowledge', reply: "You've correctly named support and finance." }]);
    const r = await submitAnswer(analysing(), content, answer, p, 5, (d) => deltas.push(d));
    expect(deltas.join('')).toBe("You've named support and finance.");
    expect(r.state.points[0].turns.at(-1)!.text).toBe(`You've named support and finance. ${LINE0}`);
    const plain: string[] = [];
    const q = new ScriptedProvider([hit(), { purpose: 'acknowledge', reply: 'You named support and finance.' }]);
    const rq = await submitAnswer(analysing(), content, answer, q, 5, (d) => plain.push(d));
    expect(plain.join('')).toBe('You named support and finance.');
    expect(rq.state.points[0].turns.at(-1)!.text).toBe(`You named support and finance. ${LINE0}`);
  });
});

// A point where less than the whole habit is the call (it has `depth`), and the neutral question, asked there after the
// whole habit and on a point pressed in full (it has `ask`). Made-up statements on the frozen test cards.
describe('a point where less is the call, and the neutral question', () => {
  const CTX = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' } as const;
  const NOTICES = [
    { label: 'Made the call to sign as it stands', text: 'Sign the order form as it stands and leave the breach term alone.' },
    { label: 'Gave the reason in this deal', text: 'This buyer is the only one this quarter, so pressing the term would cost the deal.' },
    { label: 'Said what the company gives up', text: 'The company gives up any say over breach costs, to raise at renewal.' },
  ];
  const REASON = 'This buyer is the only one this quarter, so pressing the breach term would cost the order.';
  const DEPTH: PointDepth = {
    level: 'concede', statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false,
    tags: [{ dimension: 'leverage', pole: 'ours_weak' }], instead: 'sign', insteadSays: 'Signs the form as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise the breach term at renewal',
  };
  /** Friday signature, written: point 0 a "do less" point, point 1 asks the neutral question, point 2 as it was. */
  function lessContent(depth: Partial<PointDepth> = {}, ask: Point['ask'] = {}): { c: Content; sc: Scenario } {
    const base = writtenScenario('g-less');
    const sc = ScenarioSchema.parse({
      ...base,
      context: CTX,
      points: [{ ...base.points[0], notices: NOTICES, reveal: REASON, depth: { ...DEPTH, ...depth } }, { ...base.points[1], ask }, base.points[2]],
    });
    return { c: content.withScenarios([sc]), sc };
  }
  const at0 = (c: Content, sc: Scenario, asked: SessionState['asked'] = [], level: SessionState['level'] = 'guided'): SessionState =>
    openPoint(toAnalyse({ ...startSession(sc, level, 1, 'sess'), asked }, 2), c, 3);
  /** At point 1, point 0 closed shown with nothing typed. */
  const at1 = (c: Content, sc: Scenario, earlier: string[] = []): SessionState => {
    const st = toAnalyse(startSession(sc, 'guided', 1, 'sess'), 2);
    const shown: PointState = { ...fresh(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'], turns: earlier.map((text) => ({ role: 'learner', text })) };
    return openPoint({ ...st, current: 1, points: st.points.map((p, i) => (i === 0 ? shown : p)) }, c, 3);
  };

  const KEY = 'sign the order form as it stands';
  const WHY = 'this buyer is the only one this quarter';
  const THIRD = 'give up any say over breach costs';
  const WHOLE_WORDS = 'bring them in before we agree';
  const CALL = `I would ${KEY}, because ${WHY}.`;
  const ALL3 = `Then I would ${KEY}, because ${WHY}, and we ${THIRD}.`;
  const WHOLE = `Support and finance carry this after the sale, so I would ${WHOLE_WORDS} to anything.`;
  const BOTH = `${WHOLE} Even so, I would ${KEY}.`;
  const MISSED = 'I am not certain what matters here yet.';
  const less = (shown: boolean[], quotes: string[] = [], placement = 'expert', gap?: Gap): ScriptEntry =>
    read({ ...replyOf(shown, quotes, placement), ...(gap ? { gap } : {}) });
  const MISS4 = (gap: Gap = 'missing_idea') => less([false, false, false, false], [], 'novice', gap);
  const ack = (text = 'You brought support and finance in before agreeing.'): ScriptEntry => ({ purpose: 'acknowledge', reply: text });
  const acks = (p: ScriptedProvider) => p.calls.filter((x) => x.purpose === 'acknowledge');
  const last = (st: SessionState, i = st.current, back = 0) => st.points[i].turns.at(-1 - back)!;
  const said = (st: SessionState, i = st.current) => st.points[i].turns.map((t) => t.text).join('\n');

  /** The point after a whole-habit answer: the neutral question asked. */
  async function afterWhole(c: Content, sc: Scenario, state = at0(c, sc)) {
    const p = new ScriptedProvider([less([false, false, false, true], ['', '', '', WHOLE_WORDS]), ack()]);
    return { r: await submitAnswer(state, c, WHOLE, p, 5), p };
  }

  test('an answer that makes the call is credited as any key notice is', async () => {
    const { c, sc } = lessContent();
    const p = new ScriptedProvider([less([true, true, false, false], [KEY, WHY], 'expert'), ack('You chose to sign as it stands.')]);
    const { state } = await submitAnswer(at0(c, sc), c, CALL, p, 5);
    const pt = state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided', followUps: 0 });
    expect(pt.wholeOnly).toBeUndefined();
    expect(pt.wholeAsked).toBeUndefined();
    // Crediting the call, it is followed by the device's sentence naming the card (Task 11).
    expect(last(state)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `You chose to sign as it stands. ${LINE0}` });
    // The device places it from the ticks, whatever the model proposed: the call and the reason, Competent.
    expect(pt.read!.placement).toBe('competent');
    expect(capPlacement(pt, pt.read!.placement)).toBe('competent');
    expect(pt.read!.found[0]!.text).toBe(KEY);
  });

  test('after the whole habit the mentor acknowledges and asks how hard the point is worth pressing, and reveals nothing', async () => {
    const { c, sc } = lessContent();
    const { r, p } = await afterWhole(c, sc);
    const pt = r.state.points[0];
    expect(pt.turns.slice(-3)).toEqual([
      { role: 'learner', text: WHOLE },
      { role: 'mentor', kind: 'acknowledge', text: 'You brought support and finance in before agreeing.' },
      { role: 'mentor', kind: 'press', text: WORTH_PRESSING },
    ]);
    expect(pt).toMatchObject({ done: false, outcome: null, wholeAsked: true, followUps: 0, help: [] });
    expect(pt.wholeOnly).toBeUndefined();
    expect(pt.pressed).toBeUndefined();
    for (const line of lessReveal(sc.points[0]).split('\n')) expect(said(r.state)).not.toContain(line);
    expect(said(r.state)).not.toContain('experienced counsel');
    expect(pt.read!.whole!.text).toBe(WHOLE_WORDS);
    expect(pt.read!.found).toEqual([null, null, null]);
    // The acknowledgement is built on the words for the whole habit, says what was right and names no habit, is told to say
    // nothing of how far to take the point, and is given no ladder and asked for no reason of its own.
    const [call] = acks(p);
    expect(call.system).toContain('Say nothing about how far this point should be taken.');
    expect(call.system).toContain('Say what the learner got right in their own words. Do not ask a question.');
    expect(call.user).toContain(`Phrase to build on: ${WHOLE_WORDS}`);
    for (const absent of ['This answer reads as', 'next level up', 'How the point went', card0.levels.expert, card0.levels.competent]) expect(call.user).not.toContain(absent);
    expect(call.system).not.toContain('Then a blank line');
    for (const line of Object.values(LESS_LEVELS.concede)) expect(call.user).not.toContain(line);
  });

  test('a whole-only close shows the device\'s reason, never one the acknowledgement wrote', async () => {
    const { c, sc } = lessContent();
    // A model that writes a reason paragraph anyway: it is not kept.
    const p = new ScriptedProvider([less([false, false, false, true], ['', '', '', WHOLE_WORDS]), ack('You brought support and finance in.\n\nDoing more of the full habit would move this up.')]);
    const asked = (await submitAnswer(at0(c, sc), c, WHOLE, p, 5)).state;
    expect(asked.points[0].read!.reason).toBeNull();
    expect(last(asked, 0, 1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: 'You brought support and finance in.' });
    const closed = pressUnsure(asked, c, 6).points[0];
    expect(closed.read!.reason).toBeNull();
    expect(closed.read!.reason ?? fixedReason(closed)).toBe('This answer did the full habit where the call was to do less, so it reads as Competent at most.');
  });

  test('a key called shown without the learner\'s words makes the reading unusable on such a point, and nothing is awarded', async () => {
    const { c, sc } = lessContent();
    const claim = less([true, false, false, false], ['words the learner never typed anywhere']);
    const many = () => new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => claim));
    const fresh0 = at0(c, sc);
    const first = await submitAnswer(fresh0, c, MISSED, many(), 5);
    expect(first.couldNotAssess).toBe(true);
    expect(first.state.points[0]).toEqual({ ...fresh0.points[0], pending: false });
    const { r } = await afterWhole(c, sc);
    const second = await submitAnswer(r.state, c, MISSED, many(), 6);
    expect(second.couldNotAssess).toBe(true);
    expect(second.state.points[0]).toEqual({ ...r.state.points[0], pending: false });
    expect(second.state.points[0].pressed).toBeUndefined();
    expect(second.state.points[0].done).toBe(false);
  });

  test('a reply that makes the call credits it as found after a further question, Competent at most', async () => {
    const { c, sc } = lessContent();
    const { r } = await afterWhole(c, sc);
    const p = new ScriptedProvider([less([true, true, true, false], [KEY, WHY, THIRD], 'novice'), ack('You chose to sign it.')]);
    const { state } = await submitAnswer(r.state, c, ALL3, p, 6);
    const pt = state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided', pressed: true, wholeAsked: true, followUps: 0 });
    expect(pt.wholeOnly).toBeUndefined();
    expect(ending(pt)).toBe('unaided_pressed');
    // All three found: the device's top rung, capped by the further question.
    expect(pt.read!.placement).toBe('expert');
    expect(capPlacement(pt, pt.read!.placement)).toBe('competent');
    expect(last(state)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `You chose to sign it. ${LINE0}` });
    // The acknowledgement of the call is told the "do less" ladder.
    expect(acks(p)[0].user).toContain(`This answer reads as: Competent ("${LESS_LEVELS.concede.competent}")`);
  });

  test('any other reply closes the point with the reveal and marks it whole-only', async () => {
    const { c, sc } = lessContent();
    const { r } = await afterWhole(c, sc);
    const closes: [string, () => Promise<SessionState>][] = [
      ['a reply without the call', async () => (await submitAnswer(r.state, c, MISSED, new ScriptedProvider([MISS4()]), 6)).state],
      ["I'm not sure", async () => pressUnsure(r.state, c, 6)],
      ['Show me', async () => pressHelp(r.state, c, 'show', 6)],
      ['Make it smaller', async () => pressHelp(r.state, c, 'smaller', 6)],
    ];
    for (const [name, close] of closes) {
      const st = await close();
      const pt = st.points[0];
      expect(pt, name).toMatchObject({ done: true, outcome: 'unaided', wholeOnly: true, followUps: 0 });
      expect(last(st), name).toEqual({ role: 'mentor', kind: 'tell', text: lessReveal(sc.points[0]) });
      expect(pt.turns.filter((t) => t.kind === 'tell'), name).toHaveLength(1);
      expect(pt.turns.some((t) => t.kind === 'reveal'), name).toBe(false);
      expect(said(st), name).not.toContain(crit0.reasoning);
      expect(capPlacement(pt, pt.read!.placement), name).toBe('competent');
      expect(fixedReason(pt), name).toBe('This answer did the full habit where the call was to do less, so it reads as Competent at most.');
    }
  });

  test('the whole-habit tick needs the learner\'s words found, and is asked for again without them', async () => {
    const { sc } = lessContent();
    const spec = sc.points[0];
    const bad = replyOf([false, false, false, true], ['', '', '', 'words the learner never typed anywhere']);
    const good = replyOf([false, false, false, true], ['', '', '', WHOLE_WORDS]);
    const p = new ScriptedProvider([read(bad), read(good)]);
    const r = await readAnswer(p, sc, card0, spec, WHOLE, [], [WHOLE], [null, null, null]);
    expect(readCalls(p)).toBe(2);
    expect(r.ok && r.value.whole).toEqual({ answer: 0, start: WHOLE.indexOf(WHOLE_WORDS), end: WHOLE.indexOf(WHOLE_WORDS) + WHOLE_WORDS.length, text: WHOLE_WORDS });
    // A reply with one entry per notice and none for the whole habit is not this point's reading.
    const short = read(replyOf([true, false, false], [KEY]));
    expect(await readAnswer(new ScriptedProvider([short, short, short]), sc, card0, spec, CALL, [], [CALL], [null, null, null])).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('a whole-habit tick still without words credits nothing and the ladder goes on', async () => {
    const { c, sc } = lessContent();
    const bad = less([false, false, false, true], ['', '', '', 'words the learner never typed anywhere']);
    const p = new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => bad));
    const { state } = await submitAnswer(at0(c, sc), c, WHOLE, p, 5);
    const pt = state.points[0];
    expect(readCalls(p)).toBe(1 + MAX_REASKS);
    expect(pt.read!.whole).toBeNull();
    expect(pt.read!.dropped).toBe(1);
    expect(pt).toMatchObject({ done: false, followUps: 1, help: ['nudge'] });
    expect(pt.wholeAsked).toBeUndefined();
    expect(last(state)).toEqual({ role: 'mentor', kind: 'nudge', text: LESS_NUDGE });
    expect(acks(p)).toHaveLength(0);
  });

  test('the whole habit is never carried from an earlier point', async () => {
    const { sc } = lessContent();
    const claim = replyOf([false, false, false, true], ['', '', '', WHOLE_WORDS]);
    const p = new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => read(claim)));
    const r = await readAnswer(p, sc, card0, sc.points[0], MISSED, [], [MISSED], [null, null, null], undefined, [{ point: 1, answers: [WHOLE] }]);
    expect(r.ok && r.value.whole).toBeNull();
  });

  test('an answer that shows both is credited for the call and is not marked whole-only', async () => {
    const { c, sc } = lessContent();
    const p = new ScriptedProvider([less([true, false, false, true], [KEY, '', '', WHOLE_WORDS], 'expert'), ack('You chose to sign.')]);
    const { state } = await submitAnswer(at0(c, sc), c, BOTH, p, 5);
    const pt = state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.wholeOnly).toBeUndefined();
    expect(pt.wholeAsked).toBeUndefined();
    expect(pt.turns.some((t) => t.text === WORTH_PRESSING)).toBe(false);
    expect(pt.read!.whole!.text).toBe(WHOLE_WORDS);
    // The call without the reason: the device's Novice, and the acknowledgement is told the "do less" ladder.
    expect(pt.read!.placement).toBe('novice');
    expect(acks(p)[0].user).toContain(`This answer reads as: Novice ("${LESS_LEVELS.concede.novice}")`);
    expect(acks(p)[0].system).not.toContain('Say nothing about how far');
  });

  // M1 (the coordinator's ruling): nothing is carried onto a point where less is the call; a point pressed in full carries as before.
  /** Friday signature, written: point 1 (why-now) a "do less" point; points 0 and 2 as they were. */
  function lessAt1(): { c: Content; sc: Scenario } {
    const base = writtenScenario('g-less-1');
    const sc = ScenarioSchema.parse({ ...base, context: CTX, points: [base.points[0], { ...base.points[1], notices: NOTICES, reveal: REASON, depth: DEPTH }, base.points[2]] });
    return { c: content.withScenarios([sc]), sc };
  }
  const RAISED = 'You raised this at';

  test('on a point where less is the call a notice found only on an earlier point is not carried', async () => {
    const { sc } = lessAt1();
    const spec = sc.points[1];
    const earlier = [{ point: 0, answers: [ALL3] }];
    // A reason and a third claimed from the earlier point's words: neither is ticked, and both count as words never typed here.
    const p = new ScriptedProvider([0, 1, 2].map(() => read(replyOf([false, true, true, false], ['', WHY, THIRD]))));
    const r = await readAnswer(p, sc, content.habit(spec.habit), spec, MISSED, [], [MISSED], [null, null, null], undefined, earlier);
    expect(r.ok && r.value).toMatchObject({ found: [null, null, null], shows: [false, false, false], carriedKey: null, dropped: 2 });
    // The reader is given no earlier answers there, and no rule about them.
    expect(p.calls[0].user).not.toContain(EARLIER_HEADING);
    expect(p.calls[0].user).not.toContain(ALL3);
    expect(p.calls[0].system).not.toContain('earlier answers');
    // The call claimed from the earlier point only: words never typed here, so the reading cannot be used and nothing is awarded.
    const q = new ScriptedProvider([0, 1, 2].map(() => read(replyOf([true, false, false, false], [KEY]))));
    const k = await readAnswer(q, sc, content.habit(spec.habit), spec, MISSED, [], [MISSED], [null, null, null], undefined, earlier);
    expect(k.ok).toBe(false);
  });

  test('the carried line is not said there', async () => {
    const { c, sc } = lessAt1();
    // The learner made the call at the first point; here they say nothing of it. The reader finds nothing here.
    const st = at1(c, sc, [CALL]);
    // A reader that claims the call from the earlier point's words: not carried, so words never typed here, and nothing is said.
    const claims = new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => less([true, false, false, false], [KEY])));
    const claimed = await submitAnswer(st, c, MISSED, claims, 5);
    expect(claimed.couldNotAssess).toBe(true);
    expect(claimed.state.points[1].turns.some((t) => t.text.startsWith(RAISED))).toBe(false);
    expect(claimed.state.points[1].read?.found ?? [null, null, null]).toEqual([null, null, null]);
    const r = await submitAnswer(st, c, MISSED, new ScriptedProvider([MISS4()]), 5);
    const pt = r.state.points[1];
    expect(pt.turns.some((t) => t.text.startsWith(RAISED))).toBe(false);
    expect(last(r.state)).toEqual({ role: 'mentor', kind: 'nudge', text: LESS_NUDGE });
    expect(pt.read!.found).toEqual([null, null, null]);
  });

  test('a point pressed in full carries as it did', async () => {
    const { c, sc } = lessAt1();
    // Point 2 (no depth), the earlier words at point 0: the carried tick and the carried line, as before.
    const base = toAnalyse(startSession(sc, 'guided', 1, 'sess'), 2);
    const closed = (text: string): PointState => ({ ...fresh(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'], turns: [{ role: 'learner', text }] });
    const EARLY = 'Yes if we keep a stated number on the cap, and Dana can take it to Northwind today.';
    const st = openPoint({ ...base, current: 2, points: base.points.map((p, i) => (i < 2 ? closed(i === 0 ? EARLY : MISSED) : p)) }, c, 3);
    const r = await submitAnswer(st, c, 'As before.', new ScriptedProvider([read(replyOf([true, false, false], ['Yes if we keep a stated number']))]), 5);
    const pt = r.state.points[2];
    expect(pt.read!.found[0]).toMatchObject({ from: 0, text: 'Yes if we keep a stated number' });
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: CARRIED_ASK('first', sc.points[2].question) });
  });

  // Ruling R-N: the same words are not both the call and the whole habit. Stricter, never looser: nothing is credited by it.
  const FIRST_HALF = 'Support and finance carry this after the sale';
  const neutralAsked = (st: SessionState) => {
    const pt = st.points[0];
    expect(pt).toMatchObject({ done: false, outcome: null, wholeAsked: true, followUps: 0 });
    expect(pt.read!.found).toEqual([null, null, null]);
    expect(pt.read!.whole).not.toBeNull();
    expect(last(st)).toEqual({ role: 'mentor', kind: 'press', text: WORTH_PRESSING });
  };

  test('the same words claimed for the call and for the whole habit are read as the whole habit', async () => {
    const { c, sc } = lessContent();
    const p = new ScriptedProvider([less([true, false, false, true], [WHOLE, '', '', WHOLE]), ack()]);
    const { state } = await submitAnswer(at0(c, sc), c, WHOLE, p, 5);
    neutralAsked(state);
    expect(state.points[0].read!.whole!.text).toBe(WHOLE.slice(0, -1));
    // The reply repeats the whole habit and the reader claims it for the call again: the point closes on the whole habit.
    const again = await submitAnswer(state, c, WHOLE, new ScriptedProvider([less([true, false, false, false], [WHOLE])]), 6);
    expect(again.state.points[0]).toMatchObject({ done: true, wholeOnly: true });
    expect(again.state.points[0].read!.found).toEqual([null, null, null]);
    expect(last(again.state)).toEqual({ role: 'mentor', kind: 'tell', text: lessReveal(sc.points[0]) });
    // A reply that then makes the call in words of its own is credited after the further question, as built.
    const call = await submitAnswer(state, c, CALL, new ScriptedProvider([less([true, false, false, false], [KEY]), ack('You chose to sign.')]), 6);
    expect(call.state.points[0]).toMatchObject({ done: true, outcome: 'unaided', pressed: true, wholeAsked: true });
    expect(call.state.points[0].read!.found[0]!.text).toBe(KEY);
  });

  test('the call\'s words inside the whole habit\'s words are read as the whole habit', async () => {
    const { c, sc } = lessContent();
    const p = new ScriptedProvider([less([true, false, false, true], [FIRST_HALF, '', '', WHOLE]), ack()]);
    const { state } = await submitAnswer(at0(c, sc), c, WHOLE, p, 5);
    neutralAsked(state);
    // Read directly: the key's claim is not kept, and it is not counted as words never typed.
    const r = await readAnswer(new ScriptedProvider([less([true, false, false, true], [FIRST_HALF, '', '', WHOLE])]), sc, card0, sc.points[0], WHOLE, [], [WHOLE], [null, null, null]);
    expect(r.ok && r.value).toMatchObject({ shows: [false, false, false], found: [null, null, null], dropped: 0, carriedKey: null });
    expect(r.ok && r.value.whole!.text).toBe(WHOLE.slice(0, -1));
  });

  test('the call in words of its own beside the whole habit is credited for the call', async () => {
    const { c, sc } = lessContent();
    const p = new ScriptedProvider([less([true, false, false, true], [KEY, '', '', WHOLE]), ack('You chose to sign.')]);
    const { state } = await submitAnswer(at0(c, sc), c, BOTH, p, 5);
    const pt = state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.wholeAsked).toBeUndefined();
    expect(pt.read!.found[0]!.text).toBe(KEY);
    expect(pt.turns.some((t) => t.text === WORTH_PRESSING)).toBe(false);
  });

  test('the whole-habit rule still keeps the call when another notice is found beside the same words', async () => {
    const { c, sc } = lessContent();
    const answer = `${WHOLE} And ${WHY}.`;
    const p = new ScriptedProvider([less([true, true, false, true], [WHOLE, WHY, '', WHOLE]), ack('You chose to sign.')]);
    const { state } = await submitAnswer(at0(c, sc), c, answer, p, 5);
    const pt = state.points[0];
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(pt.wholeAsked).toBeUndefined();
    expect(pt.read!.found[0]!.text).toBe(WHOLE.slice(0, -1));
    expect(pt.read!.found[1]!.text).toBe(WHY);
  });

  describe('doing none of it, where the statement still keeps something', () => {
    const LETGO = 'let it go entirely';
    const LETGO_ANSWER = `I would ${LETGO}.`;
    const ASK = 'ask for notice of any breach';
    const BOTH_ANSWER = `I would ${LETGO}, but first ${ASK}.`;
    /** The point's depth as the stored point holds it, by the statement's kind. */
    const KEEPS: [string, Partial<PointDepth>][] = [
      ['trade', { instead: 'trade' }],
      ['accept, marked', { instead: 'accept', keepsAnAsk: true }],
    ];
    function lightlyContent(): { c: Content; sc: Scenario } {
      const base = writtenScenario('g-light');
      const lightly: PointDepth = { level: 'lightly', statement: 'zq90test', when: DEPTH.when, call: 'expert', detail: 'expert', placed: false, tags: DEPTH.tags, does: 'Asks one question about the breach term' };
      const sc = ScenarioSchema.parse({ ...base, context: CTX, points: [{ ...base.points[0], notices: NOTICES, reveal: REASON, depth: lightly }, base.points[1], base.points[2]] });
      return { c: content.withScenarios([sc]), sc };
    }
    const cases = (): [string, Content, Scenario][] => [
      ...KEEPS.map(([name, d]): [string, Content, Scenario] => { const { c, sc } = lessContent(d); return [name, c, sc]; }),
      ['lightly', ...Object.values(lightlyContent())] as [string, Content, Scenario],
    ];
    /** Five entries: the three notices, doing none of it, the whole habit. */
    const five = (key: [boolean, string], nothing: [boolean, string], placement = 'expert'): ScriptEntry =>
      less([key[0], false, false, nothing[0], false], [key[1], '', '', nothing[1], ''], placement);

    test('raising nothing is not read as the call where an ask is kept', async () => {
      for (const [name, c, sc] of cases()) {
        const spec = sc.points[0];
        // The key claimed on the words that are the entry's own (the same, or wholly inside them): not kept, and nothing is credited.
        for (const keyWords of [LETGO, 'let it go']) {
          const r = await readAnswer(new ScriptedProvider([five([true, keyWords], [true, LETGO])]), sc, card0, spec, LETGO_ANSWER, [], [LETGO_ANSWER], [null, null, null]);
          expect(r.ok && r.value, `${name} ${keyWords}`).toMatchObject({ shows: [false, false, false], found: [null, null, null], dropped: 0, carriedKey: null });
          expect(r.ok && r.value.nothing!.text, name).toBe(LETGO);
          expect(r.ok && r.value.whole, name).toBeNull();
        }
        // Through a session: the point is not credited and goes on, as for any answer that misses.
        const p = new ScriptedProvider([five([true, LETGO], [true, LETGO])]);
        const { state } = await submitAnswer(at0(c, sc), c, LETGO_ANSWER, p, 5);
        const pt = state.points[0];
        expect(pt, name).toMatchObject({ done: false, outcome: null, followUps: 1, help: ['nudge'] });
        expect(pt.read!.found, name).toEqual([null, null, null]);
        expect(pt.read!.nothing!.text, name).toBe(LETGO);
        expect(acks(p), name).toHaveLength(0);
      }
    });

    test('raising nothing is the call where the statement says to sign as sent', async () => {
      // A concede that signs: no such entry, so the key stands on the same words and is credited, as it was.
      const { c, sc } = lessContent();
      const spec = sc.points[0];
      const p = new ScriptedProvider([less([true, false, false, false], [LETGO], 'expert'), ack('You chose to sign.')]);
      const { state } = await submitAnswer(at0(c, sc), c, LETGO_ANSWER, p, 5);
      expect(state.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
      expect(state.points[0].read!.found[0]!.text).toBe(LETGO);
      expect('nothing' in state.points[0].read!).toBe(false);
      // The reader of such a point is asked for no entry for it: a reply that holds one is not that point's reading.
      const r = await readAnswer(new ScriptedProvider([five([true, LETGO], [true, LETGO]), five([true, LETGO], [true, LETGO]), five([true, LETGO], [true, LETGO])]), sc, card0, spec, LETGO_ANSWER, [], [LETGO_ANSWER], [null, null, null]);
      expect(r).toMatchObject({ ok: false, reason: 'unusable' });
      // Marked or not, accept without the mark is the same.
      const accept = lessContent({ instead: 'accept' });
      const rr = await readAnswer(new ScriptedProvider([less([true, false, false, false], [LETGO])]), accept.sc, card0, accept.sc.points[0], LETGO_ANSWER, [], [LETGO_ANSWER], [null, null, null]);
      expect(rr.ok && rr.value.shows[0]).toBe(true);
      expect(rr.ok && 'nothing' in rr.value).toBe(false);
    });

    test('the kept ask in the learner\'s own words is credited', async () => {
      for (const [name, c, sc] of cases()) {
        const p = new ScriptedProvider([five([true, ASK], [true, LETGO]), ack('You asked for notice.')]);
        const { state } = await submitAnswer(at0(c, sc), c, BOTH_ANSWER, p, 5);
        expect(state.points[0], name).toMatchObject({ done: true, outcome: 'unaided' });
        expect(state.points[0].read!.found[0]!.text, name).toBe(ASK);
        // Said alone, with nothing else claimed, it is credited too.
        const alone = new ScriptedProvider([five([true, ASK], [false, '']), ack('You asked for notice.')]);
        const again = await submitAnswer(at0(c, sc), c, `I would ${ASK}.`, alone, 5);
        expect(again.state.points[0], name).toMatchObject({ done: true, outcome: 'unaided' });
      }
    });

    test('doing none of it with a reason is not the call where something is kept', async () => {
      for (const [name, c, sc] of cases()) {
        const answer = `I would ${LETGO}, because ${WHY}.`;
        const reply = (): ScriptEntry => less([true, true, false, true, false], [LETGO, WHY, '', LETGO, ''], 'expert');
        // Read directly: the key tick is not kept, the reason's is, and nothing is added.
        const r = await readAnswer(new ScriptedProvider([reply()]), sc, card0, sc.points[0], answer, [], [answer], [null, null, null]);
        expect(r.ok && r.value, name).toMatchObject({ shows: [false, true, false], dropped: 0, carriedKey: null });
        expect(r.ok && r.value.found[0], name).toBeNull();
        expect(r.ok && r.value.found[1]!.text, name).toBe(WHY);
        expect(r.ok && r.value.nothing!.text, name).toBe(LETGO);
        // Through a session: not credited. The point goes on as for any answer that misses, with the context nudge.
        const { state } = await submitAnswer(at0(c, sc), c, answer, new ScriptedProvider([reply()]), 5);
        expect(state.points[0], name).toMatchObject({ done: false, outcome: null, followUps: 1, help: ['nudge'] });
        expect(last(state), name).toEqual({ role: 'mentor', kind: 'nudge', text: LESS_NUDGE });
      }
    });

    test('a stored point whose reading prompt is at its cap is read without the entry, as before this build', async () => {
      const { sc } = lessContent({ instead: 'trade' });
      const tight = { ...card0, criteria: card0.criteria.map((c) => ({ ...c, statement: `${'c'.repeat(499)}.` })) };
      const at = (n: number): Scenario => ({ ...sc, points: sc.points.map((p, i) => (i === 0 ? { ...p, notices: p.notices.map((x) => ({ ...x, text: 't'.repeat(n) })) } : p)) });
      let room = 0;
      for (let n = 1; n <= 300; n++) if (hasNothingEntry(at(n), tight, at(n).points[0])) room = n;
      expect(room).toBeGreaterThan(0);
      expect(room).toBeLessThan(300);
      const stored = at(room + 1);
      expect(hasNothingEntry(stored, tight, stored.points[0])).toBe(false);
      // Four entries (three notices, the whole habit): the reply of the build before this one is read, the key stands on the words
      // the rule would have dropped, and no field for the entry is set.
      const r = await readAnswer(new ScriptedProvider([less([true, false, false, false], [LETGO])]), stored, tight, stored.points[0], LETGO_ANSWER, [], [LETGO_ANSWER], [null, null, null]);
      expect(r.ok && r.value.shows).toEqual([true, false, false]);
      expect(r.ok && 'nothing' in r.value).toBe(false);
      // A point with room still has five.
      const roomy = at(room);
      const five2 = await readAnswer(new ScriptedProvider([less([true, false, false, true, false], [LETGO, '', '', LETGO, ''])]), roomy, tight, roomy.points[0], LETGO_ANSWER, [], [LETGO_ANSWER], [null, null, null]);
      expect(five2.ok && five2.value.shows).toEqual([false, false, false]);
    });

    test('words for the kept thing that are different words from the entry\'s are credited', async () => {
      for (const [name, c, sc] of cases()) {
        // The learner says both: they would let the matter go in the main, and they keep something, in words of its own.
        const answer = `I would ${LETGO}, but I would ${ASK}, because ${WHY}.`;
        const p = new ScriptedProvider([less([true, true, false, true, false], [ASK, WHY, '', LETGO, ''], 'expert'), ack('You chose.')]);
        const { state } = await submitAnswer(at0(c, sc), c, answer, p, 5);
        expect(state.points[0], name).toMatchObject({ done: true, outcome: 'unaided' });
        expect(state.points[0].read!.found[0]!.text, name).toBe(ASK);
      }
    });

    test('the entry for doing none of it needs the learner\'s words, is asked for again, and still without them is dropped', async () => {
      for (const [name, , sc] of cases()) {
        const bad = five([false, ''], [true, 'words the learner never typed anywhere']);
        const p = new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => bad));
        const r = await readAnswer(p, sc, card0, sc.points[0], LETGO_ANSWER, [], [LETGO_ANSWER], [null, null, null]);
        expect(readCalls(p), name).toBe(1 + MAX_REASKS);
        expect(r.ok && r.value.nothing, name).toBeNull();
        expect(r.ok && r.value.dropped, name).toBe(1);
        // A reply with the entries of the whole habit but not of this one is not this point's reading.
        const short = less([true, false, false, false], [ASK]);
        expect(await readAnswer(new ScriptedProvider([short, short, short]), sc, card0, sc.points[0], `I would ${ASK}.`, [], [`I would ${ASK}.`], [null, null, null]), name).toMatchObject({ ok: false, reason: 'unusable' });
      }
    });

    test('it is looked for only on this point, once found it is held, and a read stored before it loads', async () => {
      const { c, sc } = lessContent({ instead: 'trade' });
      const spec = sc.points[0];
      // Never carried from an earlier point.
      const claim = five([false, ''], [true, LETGO]);
      const r = await readAnswer(new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => claim)), sc, card0, spec, MISSED, [], [MISSED], [null, null, null], undefined, [{ point: 1, answers: [LETGO_ANSWER] }]);
      expect(r.ok && r.value.nothing).toBeNull();
      // Held: with it already found, the reader is not asked again and a claim on words not typed now is no drop.
      const held = { answer: 0, start: 0, end: LETGO.length, text: LETGO };
      const h = await readAnswer(new ScriptedProvider([five([false, ''], [true, 'words never typed'])]), sc, card0, spec, MISSED, [], [MISSED], [null, null, null], undefined, [], { nothing: held });
      expect(h.ok && h.value.nothing).toEqual(held);
      expect(h.ok && h.value.dropped).toBe(0);
      // A read stored before the entry existed has no such field, and the next answer reads and stores it.
      const st = at0(c, sc);
      const old: PointState = { ...st.points[0], read: { found: [null, null, null], placement: null, reason: null, dropped: 0, whole: null } };
      const stored = { ...st, points: st.points.map((p, i) => (i === 0 ? old : p)) };
      const { state } = await submitAnswer(stored, c, LETGO_ANSWER, new ScriptedProvider([five([true, LETGO], [true, LETGO])]), 5);
      expect(state.points[0].read!.nothing!.text).toBe(LETGO);
      expect(state.points[0]).toMatchObject({ done: false, followUps: 1 });
    });
  });

  test('a point pressed in full is read as it was', async () => {
    const { sc } = lessContent();
    // The same words claimed for its key and for every notice: no whole-habit entry exists there, so the key stands.
    for (const i of [1, 2]) {
      const spec = sc.points[i];
      const answer = 'Support and finance carry this after the sale, and the buyer signs.';
      const r = await readAnswer(new ScriptedProvider([reading([true, true, true], [answer, answer, answer])]), sc, content.habit(spec.habit), spec, answer, [], [answer], [null, null, null]);
      expect(r.ok && r.value.shows, `point ${i}`).toEqual([true, true, true]);
      expect(r.ok && r.value.whole, `point ${i}`).toBeUndefined();
    }
  });

  test('an answer that shows neither gets the context nudge, then the question for the fact the statement turns on, then the reveal', async () => {
    for (const [tags, smaller] of [[[{ dimension: 'leverage', pole: 'ours_weak' }], DIMENSION_ASK.leverage], [[], LESS_SMALLER]] as const) {
      const { c, sc } = lessContent({ tags: [...tags] });
      let st = at0(c, sc);
      const providers: ScriptedProvider[] = [];
      // The first miss reads as incomplete: on such a point the ladder still begins with the context nudge.
      for (const gap of ['incomplete', 'missing_idea', 'misconception'] as Gap[]) {
        const p = new ScriptedProvider([MISS4(gap)]);
        providers.push(p);
        st = (await submitAnswer(st, c, MISSED, p, 5)).state;
      }
      const mentor = st.points[0].turns.filter((t) => t.role === 'mentor').slice(1);
      expect(mentor).toEqual([
        { role: 'mentor', kind: 'nudge', text: LESS_NUDGE },
        { role: 'mentor', kind: 'smaller', text: smaller },
        { role: 'mentor', kind: 'reveal', text: lessReveal(sc.points[0]) },
      ]);
      expect(st.points[0]).toMatchObject({ done: true, outcome: 'shown', followUps: 2 });
      // No model words these lines.
      for (const p of providers) expect(p.calls.map((x) => x.purpose)).toEqual(['read_answer']);
    }
    // The help buttons say the same lines, and Show me the same reveal.
    const { c, sc } = lessContent();
    const smallerFirst = pressHelp(at0(c, sc), c, 'smaller', 5);
    expect(last(smallerFirst)).toEqual({ role: 'mentor', kind: 'smaller', text: DIMENSION_ASK.leverage });
    expect(last(pressHelp(smallerFirst, c, 'nudge', 6))).toEqual({ role: 'mentor', kind: 'nudge', text: LESS_NUDGE });
    expect(last(pressHelp(at0(c, sc), c, 'show', 5))).toEqual({ role: 'mentor', kind: 'reveal', text: lessReveal(sc.points[0]) });
  });

  test('after a follow-up, a whole-habit credit is "with help"', async () => {
    const { c, sc } = lessContent();
    const nudged = (await submitAnswer(at0(c, sc), c, MISSED, new ScriptedProvider([MISS4()]), 5)).state;
    const { r } = await afterWhole(c, sc, nudged);
    expect(r.state.points[0]).toMatchObject({ followUps: 1, wholeAsked: true, done: false });
    const closed = pressUnsure(r.state, c, 7).points[0];
    expect(closed).toMatchObject({ done: true, outcome: 'with_help', wholeOnly: true, followUps: 1 });
    expect(ending(closed)).toBe('with_help');
  });

  test('a reading that cannot be assessed leaves the neutral question open, on either kind of point', async () => {
    const { c, sc } = lessContent();
    const { r } = await afterWhole(c, sc);
    const junk = read({ nope: true });
    const after = await submitAnswer(r.state, c, ALL3, new ScriptedProvider([junk, junk, junk]), 6);
    expect(after.couldNotAssess).toBe(true);
    expect(after.state.points[0]).toMatchObject({ done: false, wholeAsked: true });
    const asked = await creditedAsk(c, sc);
    const again = await submitAnswer(asked.state, c, 'I would keep at it here.', new ScriptedProvider([junk, junk, junk]), 7);
    expect(again.couldNotAssess).toBe(true);
    expect(again.state.points[1]).toMatchObject({ done: false, asked: true });
  });

  // The neutral question on a point pressed in full.
  const ANSWER1 = 'Friday is the quarter end, so the date belongs to the sales target.';
  async function creditedAsk(c: Content, sc: Scenario, earlier: string[] = []) {
    const p = new ScriptedProvider([read(replyOf([true, false, false], ['Friday is the quarter end'], 'expert')), ack('You tied Friday to the quarter end.')]);
    return { ...(await submitAnswer(at1(c, sc, earlier), c, ANSWER1, p, 5)), p };
  }
  const HOLD = 'I would not press this one hard, a short note to Dana settles it.';
  const HOLD_WORDS = 'I would not press this one hard';

  test('the question on a point pressed in full never lowers its placement or its outcome', async () => {
    const { c, sc } = lessContent();
    const credited = await creditedAsk(c, sc);
    const open = credited.state.points[1];
    expect(open.turns.slice(-3)).toEqual([
      { role: 'learner', text: ANSWER1 },
      // A point pressed in full that is credited names its card, as any credit does; the neutral question follows.
      // A point pressed in full: the neutral question follows the credit, so the name waits for the close.
      { role: 'mentor', kind: 'acknowledge', text: 'You tied Friday to the quarter end.' },
      { role: 'mentor', kind: 'press', text: WORTH_PRESSING },
    ]);
    expect(open).toMatchObject({ done: false, asked: true, followUps: 0, help: [] });
    expect(open.pressed).toBeUndefined();
    const closes: [string, () => Promise<SessionState>][] = [
      ['a reply', async () => (await submitAnswer(credited.state, c, HOLD, new ScriptedProvider([read(replyOf([false, false, false, false], [], 'novice'))]), 6)).state],
      ["I'm not sure", async () => pressUnsure(credited.state, c, 6)],
      ['Show me', async () => pressHelp(credited.state, c, 'show', 6)],
      ['Give me a nudge', async () => pressHelp(credited.state, c, 'nudge', 6)],
    ];
    for (const [name, close] of closes) {
      const pt = (await close()).points[1];
      expect(pt, name).toMatchObject({ done: true, outcome: 'unaided', asked: true, followUps: 0 });
      expect(pt.pressed, name).toBeUndefined();
      expect(ending(pt), name).toBe('unaided');
      expect(pt.read!.placement, name).toBe('expert');
      expect(capPlacement(pt, pt.read!.placement), name).toBe('expert');
      expect(fixedReason(pt), name).toBe('This answer reached the key idea with no further question.');
      expect(pt.turns.at(-1), name).toEqual({ role: 'mentor', kind: 'tell', text: FULL_HERE });
      expect(pt.turns.some((t) => t.kind === 'reveal'), name).toBe(false);
    }
  });

  test('a reply there that adds a tick is acknowledged', async () => {
    const { c, sc } = lessContent();
    const credited = await creditedAsk(c, sc);
    const REPLY = "I'd press it, but Dana's date is not a date Northwind needs.";
    const p = new ScriptedProvider([read(replyOf([false, true, false, false], ['', "Dana's date is not a date Northwind needs"], 'novice')), ack('You told the two dates apart.')]);
    const { state } = await submitAnswer(credited.state, c, REPLY, p, 6);
    const pt = state.points[1];
    expect(pt.turns.slice(-3)).toEqual([
      { role: 'learner', text: REPLY },
      // The reply closes the point: the acknowledgement that closes it carries the card's name.
      { role: 'mentor', kind: 'acknowledge', text: `You told the two dates apart. ${LINE1}` },
      { role: 'mentor', kind: 'tell', text: FULL_HERE },
    ]);
    expect(pt.read!.found[1]!.text).toBe("Dana's date is not a date Northwind needs");
    expect(pt.read!.found[0]!.text).toBe('Friday is the quarter end');
    const [call] = acks(p);
    expect(call.system).toContain('The learner has just answered a follow-up question');
    expect(call.user).toContain(`Follow-up question the learner answered: ${WORTH_PRESSING}`);
    expect(call.user).toContain(`Idea their reply supplied: ${sc.points[1].notices[1].text}`);
    expect(pt.read!.placement).toBe('expert');
  });

  test('the acknowledgement of a reply there may quote a run of another script the reply holds; one never typed is asked for again', async () => {
    const { c, sc } = lessContent();
    const credited = await creditedAsk(c, sc);
    const REPLY = "I'd press it, but Dana's date is not a date 東京精密 needs.";
    const reading = () => read(replyOf([false, true, false, false], ['', "Dana's date is not a date"], 'novice'));
    const quoting = 'You told the two dates apart for 東京精密.';
    const typed = new ScriptedProvider([reading(), ack(quoting)]);
    const why: string[] = [];
    (typed as Provider).onReask = (w) => void why.push(w);
    const { state } = await submitAnswer(credited.state, c, REPLY, typed, 6);
    expect(acks(typed)).toHaveLength(1);
    expect(why).toEqual([]);
    expect(state.points[1].turns.at(-2)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `${quoting} ${LINE1}` });

    const untyped = new ScriptedProvider([reading(), ack(quoting), ack('You told the two dates apart.')]);
    const other = await submitAnswer(credited.state, c, "I'd press it, but Dana's date is not a date they need.", untyped, 6);
    expect(acks(untyped)).toHaveLength(2);
    expect(other.state.points[1].turns.at(-2)!.text).toBe(`You told the two dates apart. ${LINE1}`);
  });

  test('the closing line gives the statement that holds here as the reason, and the plain line only when the point has none', async () => {
    const basis = { statement: 'zq80full', when: 'The made-up deal is large and hard to undo', call: 'expert' as const, placed: false };
    const { c, sc } = lessContent({}, { basis });
    const credited = await creditedAsk(c, sc);
    const closed = pressUnsure(credited.state, c, 6);
    expect(last(closed, 1)).toEqual({ role: 'mentor', kind: 'tell', text: 'Here this point was worth pressing in full: the made-up deal is large and hard to undo.' });
    expect(fullHere(sc.points[1])).toBe('Here this point was worth pressing in full: the made-up deal is large and hard to undo.');
    for (const call of ['confirmed', 'expert'] as const) {
      const { c: c2, sc: sc2 } = lessContent({}, { basis: { ...basis, call } });
      expect(last(pressUnsure((await creditedAsk(c2, sc2)).state, c2, 6), 1).text, call).not.toContain(MODEL_REASON);
    }
    const plain = lessContent();
    expect(last(pressUnsure((await creditedAsk(plain.c, plain.sc)).state, plain.c, 6), 1).text).toBe(FULL_HERE);
  });

  test("a model's reason is labelled", async () => {
    const basis = { statement: 'zq81full', when: 'The made-up deal is large and hard to undo', call: 'model' as const, placed: true };
    const { c, sc } = lessContent({}, { basis });
    const closed = pressUnsure((await creditedAsk(c, sc)).state, c, 6);
    // A model's statement here is also one a model placed: both are said, the placement last, as on a "do less" point's source line.
    expect(last(closed, 1).text).toBe(`Here this point was worth pressing in full: the made-up deal is large and hard to undo. ${MODEL_REASON} ${MODEL_PLACED}`);
  });

  test('a basis a model placed on the habit says so where the learner reads it', async () => {
    const IN_FULL = 'Here this point was worth pressing in full: the made-up deal is large and hard to undo.';
    // The sentence is the one the "do less" source line adds, from the one constant.
    expect(MODEL_PLACED).toBe('An AI model matched it to this habit.');
    expect(depthSourceLine({ ...DEPTH, placed: true }).endsWith(` ${MODEL_PLACED}`)).toBe(true);
    for (const call of ['expert', 'confirmed'] as const) {
      const basis = { statement: 'zq82full', when: 'The made-up deal is large and hard to undo', call, placed: true };
      const { c, sc } = lessContent({}, { basis });
      const credited = await creditedAsk(c, sc);
      expect(last(pressUnsure(credited.state, c, 6), 1).text, call).toBe(`${IN_FULL} ${MODEL_PLACED}`);
      // And where the reply weighed holding back, and where the reply is read and the point closes.
      const held = new ScriptedProvider([read(replyOf([false, false, false, true], ['', '', '', HOLD_WORDS], 'novice'))]);
      expect((await submitAnswer(credited.state, c, HOLD, held, 6)).state.points[1].turns.at(-1)!.text, call).toBe(`${WEIGHED_HOLDING_BACK} ${IN_FULL} ${MODEL_PLACED}`);
    }
  });

  test('a basis the expert placed says nothing more than it did', async () => {
    for (const call of ['expert', 'confirmed'] as const) {
      const basis = { statement: 'zq83full', when: 'The made-up deal is large and hard to undo', call, placed: false };
      const { c, sc } = lessContent({}, { basis });
      const closed = pressUnsure((await creditedAsk(c, sc)).state, c, 6);
      expect(last(closed, 1).text, call).toBe('Here this point was worth pressing in full: the made-up deal is large and hard to undo.');
    }
    const plain = lessContent();
    expect(last(pressUnsure((await creditedAsk(plain.c, plain.sc)).state, plain.c, 6), 1).text).toBe(FULL_HERE);
  });

  test('a reply that weighed holding back is told so, in the device\'s words, before the reason, and loses nothing', async () => {
    const { c, sc } = lessContent();
    const credited = await creditedAsk(c, sc);
    const p = new ScriptedProvider([read(replyOf([false, false, false, true], ['', '', '', HOLD_WORDS], 'novice'))]);
    const { state } = await submitAnswer(credited.state, c, HOLD, p, 6);
    const pt = state.points[1];
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'tell', text: `${WEIGHED_HOLDING_BACK} ${FULL_HERE}` });
    expect(pt.read!.holdsBack!.text).toBe(HOLD_WORDS);
    expect(pt).toMatchObject({ done: true, outcome: 'unaided' });
    expect(capPlacement(pt, pt.read!.placement)).toBe('expert');
    // Read in the same call as the reply's ticks.
    expect(readCalls(p)).toBe(1);
    expect(acks(p)).toHaveLength(0);
  });

  test('"weighed holding back" without the learner\'s words found is not said', async () => {
    const { c, sc } = lessContent();
    const credited = await creditedAsk(c, sc);
    // Words never typed, then words typed on the point before the question but not in the reply.
    for (const quote of ['the model thinks it is not worth it', 'Friday is the quarter end']) {
      const claim = read(replyOf([false, false, false, true], ['', '', '', quote], 'novice'));
      const p = new ScriptedProvider(Array.from({ length: 1 + MAX_REASKS }, () => claim));
      const { state } = await submitAnswer(credited.state, c, 'I think we keep going on it.', p, 6);
      const pt = state.points[1];
      expect(said(state, 1), quote).not.toContain(WEIGHED_HOLDING_BACK);
      expect(pt.turns.at(-1), quote).toEqual({ role: 'mentor', kind: 'tell', text: FULL_HERE });
      expect(pt.read!.holdsBack, quote).toBeNull();
      expect(pt, quote).toMatchObject({ done: true, outcome: 'unaided' });
    }
  });

  test("the question's words are the same on both kinds of point", async () => {
    const { c, sc } = lessContent();
    const onLess = (await afterWhole(c, sc)).r.state.points[0].turns.filter((t) => t.kind === 'press');
    const onFull = (await creditedAsk(c, sc)).state.points[1].turns.filter((t) => t.kind === 'press');
    expect(onLess).toEqual([{ role: 'mentor', kind: 'press', text: WORTH_PRESSING }]);
    expect(onFull).toEqual(onLess);
  });

  const FACT = s.facts.find((f) => f.id === 'f-who')!;
  test('at a level where the deciding circumstance is a fact, a learner who did not learn it is given it by the colleague and asked again, and the point ends with help', async () => {
    const { c, sc } = lessContent({ fact: 'f-who' });
    const missed = (await submitAnswer(at0(c, sc, [], 'supported'), c, MISSED, new ScriptedProvider([MISS4()]), 5)).state;
    const pt = missed.points[0];
    expect(pt.turns.slice(-3)).toEqual([
      { role: 'learner', text: MISSED },
      { role: 'colleague', text: FACT.text },
      { role: 'mentor', kind: 'question', text: sc.points[0].question },
    ]);
    expect(pt).toMatchObject({ followUps: 1, help: ['nudge'], factGiven: true, done: false });
    // The next follow-up is the context nudge; the fact is not given twice.
    const again = (await submitAnswer(missed, c, MISSED, new ScriptedProvider([MISS4()]), 6)).state;
    expect(last(again)).toEqual({ role: 'mentor', kind: 'nudge', text: LESS_NUDGE });
    expect(again.points[0].turns.filter((t) => t.role === 'colleague')).toHaveLength(1);
    const credited = (await submitAnswer(again, c, CALL, new ScriptedProvider([less([true, true, false, false], [KEY, WHY]), ack()]), 7)).state.points[0];
    expect(credited).toMatchObject({ done: true, outcome: 'with_help', followUps: 2 });
    expect(ending(credited)).toBe('with_help');
    expect(capPlacement(credited, credited.read!.placement)).toBe('competent');
    // "I'm not sure" first gets the same.
    const unsure = pressUnsure(at0(c, sc), c, 5).points[0];
    expect(unsure.turns.slice(-2)).toEqual([{ role: 'colleague', text: FACT.text }, { role: 'mentor', kind: 'question', text: sc.points[0].question }]);
  });

  test('a learner who learned it in Frame gets the ordinary follow-up', async () => {
    const { c, sc } = lessContent({ fact: 'f-who' });
    const learned = at0(c, sc, [{ question: 'Who else is affected if we agree?', fact: 'f-who', reply: FACT.text }]);
    const { state } = await submitAnswer(learned, c, MISSED, new ScriptedProvider([MISS4()]), 5);
    expect(last(state)).toEqual({ role: 'mentor', kind: 'nudge', text: LESS_NUDGE });
    expect(state.points[0].turns.some((t) => t.role === 'colleague')).toBe(false);
    expect(state.points[0].factGiven).toBeUndefined();
    // Learning another fact does not count.
    const other = at0(c, sc, [{ question: 'Why Friday?', fact: 'f-why', reply: 'x' }]);
    const otherTurns = (await submitAnswer(other, c, MISSED, new ScriptedProvider([MISS4()]), 5)).state.points[0].turns;
    expect(otherTurns.slice(-2)).toEqual([{ role: 'colleague', text: FACT.text }, { role: 'mentor', kind: 'question', text: sc.points[0].question }]);
  });

  test('the question repeated after the colleague’s fact is shown without a tag, and the follow-up count is what it was', async () => {
    const { c, sc } = lessContent({ fact: 'f-who' });
    const missed = (await submitAnswer(at0(c, sc), c, MISSED, new ScriptedProvider([MISS4()]), 5)).state.points[0];
    const repeated = missed.turns.at(-1)!;
    // The point's question unchanged, in the kind the point's first question has (which carries no tag on screen).
    expect(repeated).toEqual({ role: 'mentor', kind: 'question', text: sc.points[0].question });
    expect(missed.turns[0]).toMatchObject({ kind: 'question' });
    // Counted and stored as it was: one follow-up, the help a nudge, the fact marked given.
    expect(missed).toMatchObject({ followUps: 1, help: ['nudge'], factGiven: true });
  });

  test('a fact given at a point is never counted as asked', async () => {
    const { c, sc } = lessContent({ fact: 'f-who' });
    const before = at0(c, sc);
    const after = (await submitAnswer(before, c, MISSED, new ScriptedProvider([MISS4()]), 5)).state;
    expect(after.points[0].factGiven).toBe(true);
    expect(after.asked).toEqual([]);
    expect(after.asked).toEqual(before.asked);
    // Frame's room is untouched: a stored session that holds the mark and one asked fact still counts one.
    const one = at0(c, sc, [{ question: 'Why Friday?', fact: 'f-why', reply: 'x' }]);
    const both = (await submitAnswer(one, c, MISSED, new ScriptedProvider([MISS4()]), 5)).state;
    expect(both.asked).toHaveLength(1);
  });

  const LONG_REASON = `${'The answer makes the call but not the reason in this context, and that keeps it at the first rung '.repeat(4)}`.trim();
  test('a reason that would be cut is replaced by the device’s line for the rung, and no shown reason ends in an added ellipsis', async () => {
    const { c, sc } = lessContent();
    const credit = async (reason: string, shown = [true, false, false, false], quotes = [KEY], placement = 'novice') => {
      const p = new ScriptedProvider([less(shown, quotes, placement), ack(`You chose to sign.\n\n${reason}`)]);
      const st = (await submitAnswer(at0(c, sc), c, `I would ${KEY}.`, p, 5)).state;
      return st.points[0];
    };
    // Longer than the limit with no sentence end inside it (the cut would end it with an ellipsis), and one whose first sentence
    // would be kept short: neither is stored; the device's line shows.
    const cuts = [LONG_REASON, `${'A first sentence that is short enough. '}${'then a long run of words with no end '.repeat(12)}`.trim()];
    for (const reason of cuts) {
      expect(reason.length).toBeGreaterThan(300);
      const pt = await credit(reason);
      expect(pt.read!.reason).toBeNull();
      expect(pt.read!.reason ?? lessFixedReason(pt, pt.read!.placement, 'concede')).not.toMatch(/…$/);
    }
    // The model's reason fits, would be cut, grades, or is absent: only a whole, non-grading one is stored.
    const fits = 'This answer made the call but not the reason here, so it reads as Novice.';
    for (const [name, reason, stored] of [['fits', fits, fits], ['cut', LONG_REASON, null], ['grades', 'This answer reads as Novice at 2 of 3 found.', null]] as const) {
      expect((await credit(reason)).read!.reason, name).toBe(stored);
    }
    const noReason = new ScriptedProvider([less([true, false, false, false], [KEY], 'novice'), ack('You chose to sign.')]);
    expect((await submitAnswer(at0(c, sc), c, `I would ${KEY}.`, noReason, 5)).state.points[0].read!.reason).toBeNull();
    // Whole within the limit: stored as it is, whatever its ending.
    const whole = 'This answer made the call without giving the reason, so it reads as Novice.';
    expect((await credit(whole)).read!.reason).toBe(whole);
    const exactly = `${'x'.repeat(299)}.`;
    expect(exactly).toHaveLength(300);
    expect((await credit(exactly)).read!.reason).toBe(exactly);
    const over = `${'x'.repeat(300)}.`;
    expect((await credit(over)).read!.reason).toBeNull();
  });

  test('the marks of either question survive a reload, and a point stored before them reads as before', async () => {
    const { c, sc } = lessContent();
    const { r } = await afterWhole(c, sc);
    const pending = markPending(r.state, 6);
    const resumed = resumeSession(structuredClone(pending));
    expect(resumed.points[0]).toMatchObject({ wholeAsked: true, pending: false });
    expect(resumed.points[0].read!.whole!.text).toBe(WHOLE_WORDS);
    const asked = resumeSession(structuredClone(markPending((await creditedAsk(c, sc)).state, 6)));
    expect(asked.points[1]).toMatchObject({ asked: true, pending: false });
    // Move on while the question is open keeps the credit it had: whole-only on a "do less" point, with the reveal stored.
    const skipped = skipPoint(r.state, c, 7).points[0];
    expect(skipped).toMatchObject({ done: true, outcome: 'unaided', wholeOnly: true });
    expect(skipped.turns.at(-1)).toEqual({ role: 'mentor', kind: 'tell', text: lessReveal(sc.points[0]) });
    expect(skipPoint((await creditedAsk(c, sc)).state, c, 7).points[1]).toMatchObject({ done: true, outcome: 'unaided', asked: true });
  });

  test('a point with no depth and no ask is read exactly as before', () => {
    const c = testContent();
    const fs = c.scenario('friday-signature');
    const card = (i: number) => c.habit(fs.points[i].habit);
    const own = ownScenario();
    const oc = withOwn(own);
    const now = {
      read: {
        fresh: readAnswerPrompt(fs, card(0), fs.points[0], 'Support and finance carry it.', ['mentor: q'], [false, false, false]),
        foundOne: readAnswerPrompt(fs, card(0), fs.points[0], 'Neither team has seen it.', ['mentor: q', 'learner: a'], [true, false, false]),
        press: readAnswerPrompt(fs, card(2), fs.points[2], 'Yes if the cap holds.', [], [false, false, false]),
        carried: readAnswerPrompt(fs, card(1), fs.points[1], 'Friday is quarter end.', ['mentor: q'], [false, false, false], [{ point: 0, answers: ['Support and finance carry it after the sale.'] }]),
        own: readAnswerPrompt(own, oc.habit(own.points[0].habit), own.points[0], 'The account team lives with it.', [], [false]),
      },
      ack: {
        plain: acknowledgePrompt(card(0), 'support and finance', 'Support and finance carry it.'),
        ladder: acknowledgePrompt(card(0), 'support and finance', 'Support and finance carry it.', undefined, { rung: 'competent', ending: 'with_help' }),
        ladderExpert: acknowledgePrompt(card(0), 'support and finance', 'Support and finance carry it.', undefined, { rung: 'expert', ending: 'unaided' }),
        press: acknowledgePrompt(card(2), 'a stated sum', 'A stated sum on the cap.', fs.points[2]),
        own: acknowledgePrompt(card(0), 'the account team', 'The account team lives with it.', undefined, undefined, OWN_RULES, undefined, false, 'unaided'),
      },
      narrative: sessionNarrativePrompt([
        { habit: 'A', ending: 'unaided', rung: 'expert', found: ['x', 'y'], open: ['z'] },
        { habit: 'B', ending: 'with_help_pressed', rung: 'competent', found: ['x'], open: [] },
        { habit: 'C', ending: 'shown', rung: null, found: [], open: ['q'] },
        { habit: 'D', ending: 'moved_on', rung: null, found: [], open: [] },
        { habit: 'E', ending: 'unaided_pressed', rung: null, found: [], open: [] },
      ]),
    };
    // Written by the code as it stood before this build touched the read (HEAD 85d1b1c). The two own entries were written
    // again when an own session stopped asking for a level (the lead, 2026-11-23): the reader's without the placement and
    // the levels, and the acknowledgement as an own session sends it, with no ladder; that entry once more in fix round 1, told how the
    // point went. Every other entry is as it was.
    expect(now).toEqual(pin);
    // A point that asks the neutral question is read as before until the question is asked.
    const { sc } = lessContent();
    const spec = sc.points[1];
    const without: Point = { ...spec, ask: undefined };
    const card1 = content.habit(spec.habit);
    expect(readAnswerPrompt(sc, card1, spec, ANSWER1, ['mentor: q'], [false, false, false])).toEqual(readAnswerPrompt(sc, card1, without, ANSWER1, ['mentor: q'], [false, false, false]));
  });
});

describe('a stream that did not finish shows nothing it was holding', () => {
  const held = 'I like how you named support and finance, and you named them without being asked.'.slice(0, 40);
  const providerThatStreamsThen = (end: 'fail' | 'throw' | 'ok'): Provider => {
    const scripted = new ScriptedProvider([read(replyOf([true, false, false], ['support and finance'], 'expert', ['who-else-is-affected', 'why-now']))]);
    return {
      id: 'scripted', model: 'scripted', listModels: () => scripted.listModels(), structured: (req) => scripted.structured(req),
      text: (req) => {
        req.onText?.(held);
        if (end === 'throw') return Promise.reject(new Error('the call broke'));
        return Promise.resolve(end === 'fail' ? { ok: false as const, reason: 'network' as const, message: 'x' } : { ok: true as const, value: held });
      },
    } as Provider;
  };
  test.each(['fail', 'throw'] as const)('a call that %s emits nothing', async (end) => {
    const out: string[] = [];
    await submitAnswer(analysing(), content, 'support and finance', providerThatStreamsThen(end), 5, (d) => out.push(d)).catch(() => undefined);
    expect(out).toEqual([]);
  });
  test('a call that completes emits what it held, trimmed', async () => {
    const out: string[] = [];
    await submitAnswer(analysing(), content, 'support and finance', providerThatStreamsThen('ok'), 5, (d) => out.push(d));
    expect(out.join('')).toBe('You named support and finance');
  });
});

describe('the deciding fact, the reply\'s own ticks and what the reader of a reply sees', () => {
  // Fix round 1: the fact before the neutral question (R-H), a carried tick on a reply, the reader's turns.
  const CTX = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' } as const;
  const NOTICES = [
    { label: 'Made the call to sign as it stands', text: 'Sign the order form as it stands and leave the breach term alone.' },
    { label: 'Gave the reason in this deal', text: 'This buyer is the only one this quarter, so pressing the term would cost the deal.' },
    { label: 'Said what the company gives up', text: 'The company gives up any say over breach costs, to raise at renewal.' },
  ];
  const DEPTH: PointDepth = {
    level: 'concede', statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false,
    tags: [{ dimension: 'leverage', pole: 'ours_weak' }], instead: 'sign', insteadSays: 'Signs the form as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise the breach term at renewal', fact: 'f-who',
  };
  const base = writtenScenario('g-less-2');
  const sc = ScenarioSchema.parse({ ...base, context: CTX, points: [{ ...base.points[0], notices: NOTICES, reveal: 'This buyer is the only one this quarter.', depth: DEPTH }, { ...base.points[1], ask: {} }, base.points[2]] });
  const c = content.withScenarios([sc]);
  const FACT = s.facts.find((f) => f.id === 'f-who')!;
  const WHOLE_WORDS = 'bring them in before we agree';
  const WHOLE = `Support and finance carry this after the sale, so I would ${WHOLE_WORDS} to anything.`;
  const ACK = 'You brought support and finance in before agreeing.';
  const at0 = (asked: SessionState['asked'] = []) => openPoint(toAnalyse({ ...startSession(sc, 'supported', 1, 'sess'), asked }, 2), c, 3);
  const whole = (st: SessionState) =>
    submitAnswer(st, c, WHOLE, new ScriptedProvider([read(replyOf([false, false, false, true], ['', '', '', WHOLE_WORDS])), { purpose: 'acknowledge', reply: ACK }]), 5);

  test('a learner who does the whole habit without having learned the deciding fact is given it by the colleague before the mentor asks how hard the point is worth pressing', async () => {
    const { state } = await whole(at0());
    const pt = state.points[0];
    expect(pt.turns.slice(-4)).toEqual([
      { role: 'learner', text: WHOLE },
      { role: 'mentor', kind: 'acknowledge', text: ACK },
      { role: 'colleague', text: FACT.text },
      { role: 'mentor', kind: 'press', text: WORTH_PRESSING },
    ]);
    // Not a follow-up on this route.
    expect(pt).toMatchObject({ followUps: 0, help: [], wholeAsked: true, factGiven: true, done: false });
  });

  test('it is not given twice', async () => {
    // Given as the first follow-up after a miss, it is not given again before the neutral question.
    const missed = (await submitAnswer(at0(), c, 'I am not certain what matters here yet.', new ScriptedProvider([read(replyOf([false, false, false, false]))]), 4)).state;
    expect(missed.points[0].turns.filter((t) => t.role === 'colleague')).toHaveLength(1);
    const { state } = await whole(missed);
    expect(state.points[0].turns.filter((t) => t.role === 'colleague')).toHaveLength(1);
    expect(state.points[0].turns.slice(-2)).toEqual([{ role: 'mentor', kind: 'acknowledge', text: ACK }, { role: 'mentor', kind: 'press', text: WORTH_PRESSING }]);
    // Given before the neutral question, it is not given again when the reply closes the point.
    const once = (await whole(at0())).state;
    const closed = (await submitAnswer(once, c, 'I am still not certain.', new ScriptedProvider([read(replyOf([false, false, false, false]))]), 6)).state;
    expect(closed.points[0].turns.filter((t) => t.role === 'colleague')).toHaveLength(1);
    expect(closed.points[0].wholeOnly).toBe(true);
  });

  test('a learner who learned it in Frame is not given it', async () => {
    const { state } = await whole(at0([{ question: 'Who else is affected if we agree?', fact: 'f-who', reply: FACT.text }]));
    expect(state.points[0].turns.some((t) => t.role === 'colleague')).toBe(false);
    expect(state.points[0].turns.slice(-2)).toEqual([{ role: 'mentor', kind: 'acknowledge', text: ACK }, { role: 'mentor', kind: 'press', text: WORTH_PRESSING }]);
    expect(state.points[0].factGiven).toBeUndefined();
  });

  /** At point 1 (asks the neutral question), point 0 closed with one typed answer. */
  const EARLIER = "Dana's date is not a date Northwind needs, I think.";
  const at1 = () => {
    const st = toAnalyse(startSession(sc, 'guided', 1, 'sess'), 2);
    const done: PointState = { ...fresh(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'], turns: [{ role: 'learner', text: EARLIER }] };
    return openPoint({ ...st, current: 1, points: st.points.map((p, i) => (i === 0 ? done : p)) }, c, 3);
  };
  const CREDIT_ACK = 'You tied Friday to the quarter end.';
  const credited = async () =>
    (await submitAnswer(at1(), c, 'Friday is the quarter end, so the date belongs to the sales target.', new ScriptedProvider([read(replyOf([true, false, false], ['Friday is the quarter end'])), { purpose: 'acknowledge', reply: CREDIT_ACK }]), 5)).state;

  test('on a point pressed in full a tick carried from an earlier point is counted and not acknowledged as the reply\'s', async () => {
    const p = new ScriptedProvider([read(replyOf([false, true, false, false], ['', "Dana's date is not a date Northwind needs"]))]);
    const { state } = await submitAnswer(await credited(), c, 'I would keep pressing on it here.', p, 6);
    const pt = state.points[1];
    expect(pt.read!.found[1]).toMatchObject({ from: 0, text: "Dana's date is not a date Northwind needs" });
    expect(p.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(0);
    expect(pt.turns.at(-1)).toEqual({ role: 'mentor', kind: 'tell', text: FULL_HERE });
    expect(pt.turns.filter((t) => t.kind === 'acknowledge')).toHaveLength(1);
  });

  test('the reader of a reply to the neutral question does not see the mentor\'s acknowledgement, on either kind of point', async () => {
    const p = new ScriptedProvider([read(replyOf([false, false, false, false]))]);
    await submitAnswer(await credited(), c, 'I would keep pressing on it here.', p, 6);
    expect(p.calls[0].user).not.toContain(CREDIT_ACK);
    expect(p.calls[0].user).toContain(WORTH_PRESSING);
    const asked = (await whole(at0([{ question: 'q', fact: 'f-who', reply: FACT.text }]))).state;
    const q = new ScriptedProvider([read(replyOf([false, false, false, false]))]);
    await submitAnswer(asked, c, 'I am still not certain.', q, 6);
    expect(q.calls[0].user).not.toContain(ACK);
    expect(q.calls[0].user).toContain(WORTH_PRESSING);
  });
});

describe('the on-device reading, and drift (Task 8)', () => {
  const card1 = content.habit(s.points[1].habit);
  const crit1 = card1.criteria.find((c) => c.id === s.points[1].target)!;
  /** An answer that shows none of either card's key ideas, and holds no hedge. */
  const PLAIN = 'Support takes the first call and finance pays.';
  const showsAll = deviceRead(card0, card0.key_ideas.join(' '));
  const showsNone = deviceRead(card0, PLAIN);
  const hedged = (n: number): DeviceRead => ({ ...showsNone, hedges: n });

  /** Point 0 closed with these on-device readings, and point 1 open with its question. */
  const atPoint1 = (device: DeviceRead[], extra: Partial<SessionState> = {}): SessionState => {
    const st = analysing();
    const done: PointState = { ...fresh(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'], turns: device.map(() => ({ role: 'learner', text: 'earlier' })), device };
    return openPoint({ ...st, ...extra, current: 1, points: st.points.map((p, i) => (i === 0 ? done : p)) }, content, 3);
  };
  const missed = async (st: SessionState, gap: Gap = 'missing_idea') =>
    (await submitAnswer(st, content, PLAIN, new ScriptedProvider([read({ ...replyOf(MISS), gap })]), 5)).state;

  test('each answer\'s on-device reading is stored beside the model\'s', async () => {
    const { state } = await submitAnswer(analysing(), content, PLAIN, new ScriptedProvider([reading(MISS)]), 1);
    expect(state.points[0].device).toHaveLength(1);
    expect(state.points[0].read).toBeDefined();
    expect(state.points[0].device).toEqual([deviceRead(card0, PLAIN)]);
    // A second answer is added after it, in order; "I'm not sure" adds an unsure reading.
    const second = (await submitAnswer(state, content, card0.key_ideas[0], new ScriptedProvider([reading(MISS)]), 2)).state;
    const third = pressUnsure(second, content, 3);
    expect(third.points[0].device).toEqual([deviceRead(card0, PLAIN), deviceRead(card0, card0.key_ideas[0]), unsureRead(card0)]);
    expect(sessionDeviceReads(third)).toEqual(third.points[0].device);
    // A help button is not a learner turn: nothing is read.
    expect(pressHelp(second, content, 'nudge', 3).points[0].device).toEqual(second.points[0].device);
  });

  test('every point\'s readings, in session order', () => {
    const st = atPoint1([showsAll, showsNone]);
    const after = pressUnsure(st, content, 4);
    expect(sessionDeviceReads(after)).toEqual([showsAll, showsNone, unsureRead(card1)]);
  });

  test('the on-device reading never sets an outcome, a tick or a placement', async () => {
    // A provider scripted unusable: could not assess, and the point is exactly as before, device reads included.
    const st = { ...analysing(), points: analysing().points.map((p, i) => (i === 0 ? { ...p, device: [showsAll] } : p)) };
    const bad = read({ nonsense: true });
    const r = await submitAnswer(st, content, card0.key_ideas.join(' '), new ScriptedProvider([bad, bad, bad]), 5);
    expect(r.couldNotAssess).toBe(true);
    expect(r.state.points[0]).toEqual({ ...st.points[0], pending: false });
    // A reading that finds nothing, for an answer the device reads as showing every key idea: nothing is awarded. The point
    // stands as it does for an answer the device reads as showing none, but for the answer and its reading.
    const strong = (await submitAnswer(analysing(), content, card0.key_ideas.join(' '), new ScriptedProvider([reading(MISS)]), 5)).state.points[0];
    const weak = (await submitAnswer(analysing(), content, PLAIN, new ScriptedProvider([reading(MISS)]), 5)).state.points[0];
    expect(strong.device![0].ideas.every(Boolean)).toBe(true);
    expect(strong).toMatchObject({ outcome: null, done: false });
    expect(strong.read).toEqual({ found: [null, null, null], placement: null, reason: null, dropped: 0 });
    const without = ({ device: _d, turns: _t, ...rest }: PointState) => rest;
    expect(without(strong)).toEqual(without(weak));
  });

  test('a session stored before M2, with no device reads, takes its next answer', async () => {
    const st = pressUnsure(analysing(), content, 4);
    const { device: _gone, ...old } = st.points[0];
    const before: SessionState = { ...st, points: st.points.map((p, i) => (i === 0 ? old : p)) };
    expect(before.points[0].device).toBeUndefined();
    const { state } = await submitAnswer(before, content, PLAIN, new ScriptedProvider([reading(MISS)]), 5);
    expect(state.points[0]).toMatchObject({ followUps: 2, done: false });
    expect(state.points[0].turns.at(-1)).toMatchObject({ kind: 'smaller' });
    expect(state.points[0].device).toEqual([deviceRead(card0, PLAIN)]);
    expect(state.pauseOffered).toBeUndefined();
  });

  /** A miss on point 1 that holds two hedges ("maybe", "probably") and none of either card's key ideas. */
  const HEDGED = 'Maybe support takes the first call, probably.';
  const missedHedged = async (st: SessionState, gap: Gap = 'missing_idea') =>
    (await submitAnswer(st, content, HEDGED, new ScriptedProvider([read({ ...replyOf(MISS), gap })]), 5)).state;

  test('two answers showing all of card A\'s ideas on point 0, then a first miss on point 1 (card B), is not drift (R-M2-1)', async () => {
    const st = await missed(atPoint1([showsAll, showsAll]));
    expect(st.points[1].help).toEqual(['nudge']);
    expect(st.points[1].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: crit1.nudge });
    expect(st.points[1].drifted).toBeUndefined();
    expect(st.pauseOffered).toBeUndefined();
  });

  test('drift changes which follow-up is said and nothing else', async () => {
    // Same point, same miss with two hedges: after turns of hedges 0 and 1 the session's uncertainty rises to 2, and drifts;
    // after turns of hedges 1 and 1 it does not rise strictly, and does not.
    const drifted = (await missedHedged(atPoint1([hedged(0), hedged(1)]))).points[1];
    const plain = (await missedHedged(atPoint1([hedged(1), hedged(1)]))).points[1];
    const same = ({ followUps, outcome, done, read, device }: PointState) => ({ followUps, outcome, done, read, device });
    expect(same(drifted)).toEqual(same(plain));
    expect(plain.help).toEqual(['nudge']);
    expect(drifted.help).toEqual(['smaller']);
    // The follow-up drift chose is recorded as such, by its place in help.
    expect(drifted.drifted).toEqual([0]);
    expect(plain.drifted).toBeUndefined();
    expect(plain.turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: crit1.nudge });
    expect(drifted.turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: crit1.smaller_steps[0] });
    expect(drifted.turns.slice(0, -1)).toEqual(plain.turns.slice(0, -1));
  });

  test('under drift, a miss then a credit still counts the point as practised (R-M2-1)', async () => {
    const drifting = await missedHedged(atPoint1([hedged(0), hedged(1)]));
    expect(drifting.points[1].help).toEqual(['smaller']);
    const QUOTE = 'the quarter closes on Friday';
    const p = new ScriptedProvider([read(replyOf([true, false, false], [QUOTE])), { purpose: 'acknowledge', reply: 'You tied the date to the quarter.' }]);
    const credited = (await submitAnswer(drifting, content, `I think ${QUOTE}.`, p, 6)).state;
    const pt = credited.points[1];
    expect(pt).toMatchObject({ done: true, outcome: 'with_help', help: ['smaller'], drifted: [0] });
    // Without the mark the same help would not count: the mark is what keeps it practised.
    expect(practised({ outcome: 'with_help', help: ['smaller'] })).toBe(false);
    const record = applySession([], { ...credited, stage: 'done' }, s).find((r) => r.habit === s.points[1].habit)!;
    expect(record.evidence[0]).toMatchObject({ outcome: 'with_help', help: ['smaller'], drifted: [0] });
    expect(record.state).toBe('practised');
    // A smaller question the learner asked for, or one the gap called for, still does not count.
    expect(practised({ outcome: 'with_help', help: ['smaller'], drifted: [] })).toBe(false);
    // Two follow-ups are never practised, whichever drift chose.
    expect(practised({ outcome: 'with_help', help: ['nudge', 'smaller'], drifted: [1] })).toBe(false);
  });

  test('on a point where less is the call, the less flag wins over drift (R-M2-1)', () => {
    const drifting = { smallerSteps: 1, drift: true };
    expect(nextStep(fresh(), given(miss), undefined, drifting, { less: true })!.say).toBe('nudge');
    expect(nextStep(fresh(), { kind: 'unsure' }, undefined, drifting, { less: true })!.say).toBe('nudge');
    expect(nextStep(fresh(), given(asReading([null, null, null], 'incomplete')), undefined, drifting, { less: true })!.say).toBe('nudge');
    // On a point done in full the same drift asks for the smaller question.
    expect(nextStep(fresh(), given(miss), undefined, drifting)!.say).toBe('smaller');
  });

  test('the falling rule never decides a follow-up: by a point\'s third turn it reveals or closes before rungAsked (R-M2-2)', () => {
    // The falling rule reads only the current point's turns (R-M2-1), and needs DEVICE.window of them, the turn handled included.
    // Every sequence of inputs a point can receive is walked; wherever the point already holds DEVICE.window - 1 learner turns and a
    // learner turn arrives, the step is the same with drift and without, so falling cannot change what is said. This test fails
    // the day a change (a longer ladder, a smaller window, a turn that costs no follow-up) makes the falling rule reachable.
    expect(DEVICE.window).toBe(3);
    const wholeSpan: QuoteSpan = { answer: 0, start: 0, end: 5, text: 'whole' };
    const carried: Reading = { ...miss, carriedKey: 0, found: [{ ...SPAN, from: 0 }, null, null] };
    const whole: Reading = { ...miss, whole: wholeSpan };
    type Turned = { input: Input; turn: boolean };
    const learner = (point: PointState): Turned[] =>
      point.pressed
        ? [{ input: { kind: 'reply', supplies: true }, turn: true }, { input: { kind: 'reply', supplies: false }, turn: true }, { input: { kind: 'unsure' }, turn: true }]
        : [
          ...[miss, asReading([null, null, null], 'incomplete'), hit, asReading([SPAN, SPAN, null]), carried, whole].map((r) => ({ input: given(r), turn: true })),
          { input: { kind: 'unsure' }, turn: true },
        ];
    const helps: Turned[] = (['nudge', 'smaller', 'show'] as const).map((h) => ({ input: { kind: 'help', help: h }, turn: false }));
    const ways: [number | undefined, PointWay][] = [[undefined, {}], [1, {}], [undefined, { ask: true }], [undefined, { less: true }], [undefined, { less: true, factDue: true }]];
    let checked = 0;
    for (const smallerSteps of [1, 2]) {
      for (const [press, way] of ways) {
        const walk = (point: PointState, turns: number, depth: number) => {
          if (point.done || depth === 0) return;
          for (const { input, turn } of [...learner(point), ...helps]) {
            const plain = nextStep(point, input, press, { smallerSteps, drift: false }, way);
            if (turn && turns >= DEVICE.window - 1) {
              checked++;
              expect(nextStep(point, input, press, { smallerSteps, drift: true }, way)).toEqual(plain);
            }
            if (plain) walk(plain.point, turns + (turn ? 1 : 0), depth - 1);
          }
        };
        walk(fresh(), 0, 5);
      }
    }
    // The walk reached the case it is about, many times over.
    expect(checked).toBeGreaterThan(100);
  });

  test('a pause is offered once when drift shortened the path, and never otherwise', async () => {
    // Drift chose the smaller question in place of the nudge: offered on point 1, shown there.
    const shortened = await missedHedged(atPoint1([hedged(0), hedged(1)]));
    expect(shortened.pauseOffered).toBe(1);
    expect(pauseShown(shortened)).toBe(true);
    // No drift.
    expect((await missedHedged(atPoint1([hedged(1), hedged(1)]))).pauseOffered).toBeUndefined();
    // Drift, but the gap asked for the smaller question anyway: drift chose nothing.
    const anyway = await missedHedged(atPoint1([hedged(0), hedged(1)]), 'incomplete');
    expect(anyway.points[1].help).toEqual(['smaller']);
    expect(anyway.points[1].drifted).toBeUndefined();
    expect(anyway.pauseOffered).toBeUndefined();
    // "I'm not sure" is read with the turn included: two turns of rising hedges, then the press, is drift (three turns).
    const unsure = pressUnsure(atPoint1([hedged(0), hedged(1)]), content, 4);
    expect(unsure.points[1].help).toEqual(['smaller']);
    expect(unsure.points[1].drifted).toEqual([0]);
    expect(unsure.pauseOffered).toBe(1);
    expect(pressUnsure(atPoint1([hedged(1)]), content, 4).pauseOffered).toBeUndefined();
    // A help button names its own rung: drift never chooses it.
    const help = pressHelp(atPoint1([hedged(0), hedged(1), hedged(2)]), content, 'nudge', 4);
    expect(help.points[1].help).toEqual(['nudge']);
    expect(help.pauseOffered).toBeUndefined();
    // Offered once: a later drift choice keeps the point it was offered on.
    const again = await missedHedged(atPoint1([hedged(0), hedged(1)], { pauseOffered: 0 }));
    expect(again.points[1].help).toEqual(['smaller']);
    expect(again.pauseOffered).toBe(0);
    expect(pauseShown(again)).toBe(false);
    // Never a turn.
    expect(shortened.points.flatMap((p) => p.turns).some((t) => t.text === PAUSE_LINE)).toBe(false);
  });

  test('the pause line goes when the learner moves to the next point, and does not come back (R-M2-1)', async () => {
    const shortened = await missedHedged(atPoint1([hedged(0), hedged(1)]));
    expect(pauseShown(shortened)).toBe(true);
    const moved = nextPoint(pressHelp(shortened, content, 'show', 6), content, 7);
    expect(moved.current).toBe(2);
    expect(pauseShown(moved)).toBe(false);
    // As stored and loaded again on the later point: still not shown, and still offered once.
    const reloaded = resumeSession(structuredClone(moved));
    expect(pauseShown(reloaded)).toBe(false);
    expect(reloaded.pauseOffered).toBe(1);
  });
});
