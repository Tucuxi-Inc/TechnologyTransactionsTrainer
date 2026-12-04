// The habit an acknowledgement names is the card's, supplied by the device (Task 11). The model is no longer asked to name
// one; after the acknowledgement that credits the habit in a written or bundled session the device adds one fixed sentence
// with the card's name. Never in an own session, never on the acknowledgement of the whole habit where less is the call,
// never on a follow-up's lead-in or a reply to a press or to the neutral question. Every provider is scripted; the cards
// and situations are made up.
import { describe, expect, test } from 'vitest';
import { rawTestContent, testContent } from '@/test-content';
import { loadContent } from '@/content/load';
import { ScenarioSchema, type PointDepth, type Scenario } from '@/content/schema';
import { writtenScenario } from '@/engine/fixtures/written-scenario';
import { HABIT_AT_WORK, habitAtWork, openPoint, submitAnswer, resumeSession } from '@/engine/analyse';
import { WORTH_PRESSING } from '@/engine/less-point';
import { OWN_FALLBACK_BARE, OWN_FALLBACK_QUOTED_LEAD } from '@/engine/analyse';
import { startSession, toAnalyse, type PointState, type SessionState } from '@/engine/session';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { sessionReadInput } from '@/ui/session/read/view';
import { ownAt, ownContent, ownScenario, V, withOwn } from '@/engine/own/own-test-kit';

const content = testContent();
const s = content.scenario('friday-signature');
const NAME = (i: number, sc: Scenario = s, c = content) => c.habit(sc.points[i].habit).name;
const SENTENCE = (i: number, sc: Scenario = s, c = content) => `The habit at work here: ${NAME(i, sc, c)}.`;

const read = (reply: unknown): ScriptEntry => ({ purpose: 'read_answer', reply });
const replyOf = (shown: boolean[], quotes: string[] = [], placement = 'expert', touched: string[] = []) => ({
  specifics: shown.map((v, i) => ({ shown: v, quote: quotes[i] ?? '' })),
  gap: shown[0] ? 'none' : 'missing_idea',
  touched,
  placement,
});
const ack = (text: string): ScriptEntry => ({ purpose: 'acknowledge', reply: text });
const fresh = (over: Partial<PointState> = {}): PointState => ({ followUps: 0, help: [], outcome: null, done: false, pending: false, turns: [], ...over });
const analysing = (): SessionState => openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
const last = (st: SessionState, i = st.current) => st.points[i].turns.at(-1)!;
const countOf = (text: string, part: string): number => text.split(part).length - 1;

describe('the device’s sentence', () => {
  test('is one constant, a template with the card’s name where the name goes', () => {
    expect(HABIT_AT_WORK).toBe('The habit at work here: {card name}.');
    expect(habitAtWork('Map the deal’s clock')).toBe('The habit at work here: Map the deal’s clock.');
    // A name holding what a replacement pattern means is put in as it stands.
    expect(habitAtWork('Price $& cost')).toBe('The habit at work here: Price $& cost.');
  });

  test('a name that already ends in a question mark or an exclamation mark takes no full stop after it; any other name does', () => {
    expect(habitAtWork('Is this made-up deal worth chasing?')).toBe('The habit at work here: Is this made-up deal worth chasing?');
    expect(habitAtWork('Mind the made-up gap!')).toBe('The habit at work here: Mind the made-up gap!');
    expect(habitAtWork('Weigh the made-up clock')).toBe('The habit at work here: Weigh the made-up clock.');
    // A name ending in a question mark inside the text (not last) is not the case.
    expect(habitAtWork('Ask why? then weigh')).toBe('The habit at work here: Ask why? then weigh.');
  });

  test('the stored acknowledgement of a card whose name ends in a question mark has one mark and no stop', async () => {
    const raw = rawTestContent();
    const id = s.points[0].habit;
    const renamed = loadContent({ ...raw, cards: (raw.cards as { id: string }[]).map((c) => (c.id === id ? { ...c, name: 'Is this made-up deal worth chasing?' } : c)) });
    const st = openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), renamed, 3);
    const p = new ScriptedProvider([read(replyOf([true, false, false], ['support and finance'], 'expert', ['who-else-is-affected'])), ack('You named support and finance.')]);
    const r = await submitAnswer(st, renamed, 'support and finance', p, 5);
    expect(last(r.state).text).toBe('You named support and finance. The habit at work here: Is this made-up deal worth chasing?');
  });
});

describe('the acknowledgement that credits the habit', () => {
  const MODEL = 'You named support and finance as the ones who carry it.';
  const hit = () => read(replyOf([true, false, false], ['support and finance'], 'expert', ['who-else-is-affected']));

  test('the acknowledgement that closes a credited point carries it once: the card’s name follows, in the fixed sentence', async () => {
    const deltas: string[] = [];
    const p = new ScriptedProvider([hit(), ack(MODEL)]);
    const r = await submitAnswer(analysing(), content, 'support and finance', p, 5, (d) => deltas.push(d));
    const turn = last(r.state);
    // What was said at the time is stored with the sentence in it: the model's words, then the device's, one space between.
    expect(turn).toEqual({ role: 'mentor', kind: 'acknowledge', text: `${MODEL} ${SENTENCE(0)}` });
    expect(countOf(turn.text, 'The habit at work here:')).toBe(1);
    // The sentence is the device's: it was not streamed, so it is not part of what the model said while streaming.
    expect(deltas.join('')).toBe(MODEL);
    expect(r.state.points[0]).toMatchObject({ done: true, outcome: 'unaided' });
  });

  test('a model that named the card itself still gets the one sentence, once', async () => {
    const named = `You named support and finance, which is the habit ${NAME(0)}.`;
    const r = await submitAnswer(analysing(), content, 'support and finance', new ScriptedProvider([hit(), ack(named)]), 5);
    expect(last(r.state).text).toBe(`${named} ${SENTENCE(0)}`);
    expect(countOf(last(r.state).text, 'The habit at work here:')).toBe(1);
  });

  test('a model that named another habit is not refused: the text is kept and the card’s name follows it', async () => {
    const other = 'You named support and finance, which shows the habit of weighing who holds the pen.';
    const r = await submitAnswer(analysing(), content, 'support and finance', new ScriptedProvider([hit(), ack(other)]), 5);
    expect(last(r.state).text).toBe(`${other} ${SENTENCE(0)}`);
  });

  test('the sentence follows the device’s own line when the acknowledgement could not be written, and ends the model’s words with a stop when it had none', async () => {
    const failed = await submitAnswer(analysing(), content, 'support and finance', new ScriptedProvider([hit(), { purpose: 'acknowledge', reply: { fail: 'network' } }]), 5);
    expect(last(failed.state).text).toBe(`You have it: "support and finance". ${SENTENCE(0)}`);
    const bare = await submitAnswer(analysing(), content, 'support and finance', new ScriptedProvider([hit(), ack('You named support and finance')]), 5);
    expect(last(bare.state).text).toBe(`You named support and finance. ${SENTENCE(0)}`);
  });

  test('the reason on a laddered credit is the model’s second paragraph and is not changed by the sentence', async () => {
    const two = `${MODEL}\n\nIt reads as the expert's line because it names who carries the cost.`;
    const r = await submitAnswer(analysing(), content, 'support and finance', new ScriptedProvider([hit(), ack(two)]), 5);
    expect(last(r.state).text).toBe(`${MODEL} ${SENTENCE(0)}`);
    expect(r.state.points[0].read!.reason).toBe("It reads as the expert's line because it names who carries the cost.");
  });

  describe('the credit given before the press, and the reply to the press', () => {
    const spec2 = s.points[2];
    const atPress = (): SessionState => {
      const st = analysing();
      const points = st.points.map((p, i) => (i < 2 ? { ...p, done: true, outcome: 'unaided' as const } : p));
      return openPoint({ ...st, current: 2, points }, content, 3);
    };
    const keyOnly = (quote: string): ScriptEntry => read(replyOf([true, false, false], [quote], 'expert', ['offer-a-yes-if']));

    const credited = () => submitAnswer(atPress(), content, 'Yes, if they confirm it.', new ScriptedProvider([keyOnly('if they confirm it'), ack('A condition.')]), 5);

    test('a credit followed by a press carries no habit name', async () => {
      const first = await credited();
      // The whole stored text is the model's: the point is still open, and the press question follows it.
      expect(first.state.points[2].turns.slice(-2)).toEqual([
        { role: 'mentor', kind: 'acknowledge', text: 'A condition.' },
        { role: 'mentor', kind: 'press', text: spec2.press!.question },
      ]);
      expect(first.state.points[2]).toMatchObject({ done: false, pressed: true });
      // The device's own fallback line before a press carries none either.
      const down = await submitAnswer(atPress(), content, 'Yes, if they confirm it.', new ScriptedProvider([keyOnly('if they confirm it'), { purpose: 'acknowledge', reply: { fail: 'network' } }]), 5);
      expect(down.state.points[2].turns.map((t) => t.text).join('\n')).not.toContain('The habit at work here');
    });

    test('the acknowledgement that closes a credited point carries it once: the reply to the press that closes it', async () => {
      const first = await credited();
      const closing = 'Three times the fees is a number finance can plan for.';
      const reader = new ScriptedProvider([{ purpose: 'read_answer', reply: { supplies: true, quote: 'Three times the fees' } }, ack(closing)]);
      const r = await submitAnswer(first.state, content, 'Three times the fees.', reader, 7);
      expect(r.state.points[2]).toMatchObject({ done: true, outcome: 'unaided' });
      expect(r.state.points[2].turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: `${closing} ${SENTENCE(2)}` });
      expect(countOf(r.state.points[2].turns.map((t) => t.text).join('\n'), 'The habit at work here:')).toBe(1);
      // What the reader of the reply was shown holds neither the credit nor any sentence of the device's.
      expect(reader.calls[0].user).not.toContain('The habit at work here');
      expect(reader.calls[0].user).not.toContain('A condition.');
      // The writer of the closing line is told nothing of the sentence either.
      const writer = reader.calls.find((c) => c.purpose === 'acknowledge')!;
      expect(`${writer.system}\n${writer.user}`).not.toContain('The habit at work here');
    });

    test('a reply that supplies nothing closes the point with the device’s line and no sentence', async () => {
      const first = await credited();
      const r = await submitAnswer(first.state, content, 'I do not know.', new ScriptedProvider([{ purpose: 'read_answer', reply: { supplies: false, quote: '' } }]), 7);
      expect(r.state.points[2]).toMatchObject({ done: true });
      expect(r.state.points[2].turns.map((t) => t.text).join('\n')).not.toContain('The habit at work here');
    });
  });

  test('a follow-up’s lead-in carries none', async () => {
    const missing = read(replyOf([false, false, false]));
    const p = new ScriptedProvider([missing]);
    const r = await submitAnswer(analysing(), content, 'I am not sure.', p, 5);
    const said = r.state.points[0].turns.filter((t) => t.role === 'mentor' && t.kind !== 'question');
    expect(said.length).toBeGreaterThan(0);
    for (const t of said) expect(t.text).not.toContain('The habit at work here');
    expect(p.calls.some((c) => c.purpose === 'acknowledge')).toBe(false);
  });
});

describe('a point where less is the call', () => {
  const CTX = { stakes: 'low', complexity: 'low', reversibility: 'easy', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'one_off', watching: 'unwatched' } as const;
  const NOTICES = [
    { label: 'Made the call to sign as it stands', text: 'Sign the order form as it stands and leave the breach term alone.' },
    { label: 'Gave the reason in this deal', text: 'This buyer is the only one this quarter, so pressing the term would cost the deal.' },
    { label: 'Said what the company gives up', text: 'The company gives up any say over breach costs, to raise at renewal.' },
  ];
  const DEPTH: PointDepth = {
    level: 'concede', statement: 'zq90test', when: 'The made-up buyer is the only one this quarter', call: 'expert', detail: 'expert', placed: false,
    tags: [{ dimension: 'leverage', pole: 'ours_weak' }], instead: 'sign', insteadSays: 'Signs the form as it stands', givesUp: 'Any say over breach costs', noteForLater: 'Raise the breach term at renewal',
  };
  const base = writtenScenario('g-less');
  const sc = ScenarioSchema.parse({
    ...base,
    context: CTX,
    points: [{ ...base.points[0], notices: NOTICES, reveal: 'This buyer is the only one this quarter.', depth: DEPTH }, { ...base.points[1], ask: {} }, base.points[2]],
  });
  const c = content.withScenarios([sc]);
  const at0 = (): SessionState => openPoint(toAnalyse(startSession(sc, 'guided', 1, 'sess'), 2), c, 3);
  const WHOLE_WORDS = 'bring them in before we agree';
  const WHOLE = `Support and finance carry this after the sale, so I would ${WHOLE_WORDS} to anything.`;
  const KEY = 'sign the order form as it stands';
  const WHY = 'this buyer is the only one this quarter';
  const less = (shown: boolean[], quotes: string[] = []): ScriptEntry => read(replyOf(shown, quotes, 'expert'));
  const WHOLE_ACK = 'You brought support and finance in before agreeing.';

  test('the whole habit’s acknowledgement on a point where less is the call carries no habit’s name from the device', async () => {
    const p = new ScriptedProvider([less([false, false, false, true], ['', '', '', WHOLE_WORDS]), ack(WHOLE_ACK)]);
    const r = await submitAnswer(at0(), c, WHOLE, p, 5);
    // The whole stored text is the model's: nothing is added, and the neutral question follows it.
    expect(r.state.points[0].turns.slice(-2)).toEqual([
      { role: 'mentor', kind: 'acknowledge', text: WHOLE_ACK },
      { role: 'mentor', kind: 'press', text: WORTH_PRESSING },
    ]);
    expect(r.state.points[0].turns.map((t) => t.text).join('\n')).not.toContain('The habit at work here');
    expect(r.state.points[0]).toMatchObject({ wholeAsked: true, done: false });
  });

  test('nor does the device’s own line when that acknowledgement could not be written', async () => {
    const p = new ScriptedProvider([less([false, false, false, true], ['', '', '', WHOLE_WORDS]), { purpose: 'acknowledge', reply: { fail: 'network' } }]);
    const r = await submitAnswer(at0(), c, WHOLE, p, 5);
    expect(r.state.points[0].turns.map((t) => t.text).join('\n')).not.toContain('The habit at work here');
  });

  test('an answer that makes the call is credited as any key notice is: the sentence follows it', async () => {
    const p = new ScriptedProvider([less([true, true, false, false], [KEY, WHY]), ack('You chose to sign as it stands.')]);
    const r = await submitAnswer(at0(), c, `I would ${KEY}, because ${WHY}.`, p, 5);
    expect(last(r.state).text).toBe(`You chose to sign as it stands. ${SENTENCE(0, sc, c)}`);
  });

  test('after the neutral question the sentence waits for the close: on a point where less is the call, the call made after it closes it and carries the sentence', async () => {
    const asked = (await submitAnswer(at0(), c, WHOLE, new ScriptedProvider([less([false, false, false, true], ['', '', '', WHOLE_WORDS]), ack(WHOLE_ACK)]), 5)).state;
    const q = new ScriptedProvider([less([true, false, false, false], [KEY]), ack('You made the call.')]);
    const r = await submitAnswer(asked, c, `Even so, I would ${KEY}.`, q, 6);
    expect(r.state.points[0]).toMatchObject({ done: true, pressed: true });
    expect(last(r.state).text).toBe(`You made the call. ${SENTENCE(0, sc, c)}`);
    // The earlier acknowledgement of the whole habit was stored without it and is still.
    expect(r.state.points[0].turns.find((t) => t.kind === 'acknowledge')!.text).toBe(WHOLE_ACK);
  });

  describe('a point pressed in full, which asks the neutral question after the credit', () => {
    const ANSWER1 = 'Friday is the quarter end, so the date belongs to the sales target.';
    const KEY1 = 'Friday is the quarter end';
    const at1 = (): SessionState => {
      const st = toAnalyse(startSession(sc, 'guided', 1, 'sess'), 2);
      const shown: PointState = { ...fresh(), done: true, outcome: 'shown', followUps: 2, help: ['nudge', 'smaller'], turns: [] };
      return openPoint({ ...st, current: 1, points: st.points.map((p, i) => (i === 0 ? shown : p)) }, c, 3);
    };
    const credit = () => submitAnswer(at1(), c, ANSWER1, new ScriptedProvider([read(replyOf([true, false, false], [KEY1], 'expert')), ack('You tied Friday to the quarter end.')]), 5);

    test('a credit followed by a neutral question carries no habit name', async () => {
      const r = await credit();
      expect(r.state.points[1]).toMatchObject({ done: false, asked: true });
      expect(r.state.points[1].turns.slice(-3)).toEqual([
        { role: 'learner', text: ANSWER1 },
        { role: 'mentor', kind: 'acknowledge', text: 'You tied Friday to the quarter end.' },
        { role: 'mentor', kind: 'press', text: WORTH_PRESSING },
      ]);
    });

    test('after the neutral question the sentence waits for the close: the reply that closes the point with a specific it added carries it once', async () => {
      const r = await credit();
      const REPLY = "I'd press it, but Dana's date is not a date Northwind needs.";
      const p = new ScriptedProvider([read(replyOf([false, true, false, false], ['', "Dana's date is not a date Northwind needs"], 'novice')), ack('You told the two dates apart.')]);
      const closed = await submitAnswer(r.state, c, REPLY, p, 6);
      expect(closed.state.points[1]).toMatchObject({ done: true });
      const acks = closed.state.points[1].turns.filter((t) => t.kind === 'acknowledge');
      expect(acks.map((t) => t.text)).toEqual(['You tied Friday to the quarter end.', `You told the two dates apart. ${SENTENCE(1, sc, c)}`]);
      expect(countOf(closed.state.points[1].turns.map((t) => t.text).join('\n'), 'The habit at work here:')).toBe(1);
    });

    test('a reply that adds nothing closes the point with the device’s line and no sentence', async () => {
      const r = await credit();
      const closed = await submitAnswer(r.state, c, 'I would keep at it here.', new ScriptedProvider([read(replyOf([false, false, false, false], [], 'novice'))]), 6);
      expect(closed.state.points[1]).toMatchObject({ done: true });
      expect(closed.state.points[1].turns.map((t) => t.text).join('\n')).not.toContain('The habit at work here');
    });
  });
});

describe('an own session', () => {
  const own = ownScenario();
  const oc = withOwn(own);
  const readOf = (shows: boolean, quote = ''): ScriptEntry => ({
    purpose: 'read_answer',
    reply: { specifics: [{ shown: shows, quote }], gap: shows ? 'none' : 'missing_idea', touched: [] },
  });
  const name0 = ownContent.habit(own.points[0].habit).name;

  test('an own session’s acknowledgement and its fallback are what they were', async () => {
    const MODEL = 'You named support and finance.';
    const p = new ScriptedProvider([readOf(true, 'Support and finance carry'), ack(MODEL)]);
    const r = await submitAnswer(ownAt('analyse'), oc, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
    // The whole stored text is the model's: no sentence from the device.
    expect(last(r.state)).toEqual({ role: 'mentor', kind: 'acknowledge', text: MODEL });
    // One that names the point's habit by its name is kept as it was written, with nothing added.
    const named = `That shows the habit ${name0}.`;
    const q = new ScriptedProvider([readOf(true, 'Support and finance carry'), ack(named)]);
    const r2 = await submitAnswer(ownAt('analyse'), oc, 'Support and finance carry the cost after the exit.', q, 10, undefined, undefined, undefined, V);
    expect(last(r2.state).text).toBe(named);
    // The fallback, when the model's text is refused every time or fails: where the habit showed, never that the learner has it.
    const bad = 'You are wrong about support and finance.';
    const failing = new ScriptedProvider([readOf(true, 'Support and finance carry'), ack(bad), ack(bad), ack(bad)]);
    const r3 = await submitAnswer(ownAt('analyse'), oc, 'Support and finance carry the cost after the exit.', failing, 10, undefined, undefined, undefined, V);
    expect(last(r3.state).text).toBe(`${OWN_FALLBACK_QUOTED_LEAD}"Support and finance carry".`);
    const down = new ScriptedProvider([readOf(true, 'Support and finance carry'), { purpose: 'acknowledge', reply: { fail: 'network' } }]);
    const r4 = await submitAnswer(ownAt('analyse'), oc, 'Support and finance carry the cost after the exit.', down, 10, undefined, undefined, undefined, V);
    expect(last(r4.state).text).toBe(`${OWN_FALLBACK_QUOTED_LEAD}"Support and finance carry".`);
    // A quote too long to repeat falls back to the bare line.
    const longQuote = `Support and finance carry the cost after the exit ${'and the sales lead hears about it last of all, '.repeat(8)}`.trim();
    const long = new ScriptedProvider([readOf(true, longQuote), { purpose: 'acknowledge', reply: { fail: 'network' } }]);
    const r5 = await submitAnswer(ownAt('analyse'), oc, `${longQuote}.`, long, 10, undefined, undefined, undefined, V);
    expect(last(r5.state).text).toBe(OWN_FALLBACK_BARE);
    for (const st of [r.state, r2.state, r3.state, r4.state, r5.state]) expect(last(st).text).not.toContain('The habit at work here');
  });
});

describe('a stored session from before this', () => {
  test('a stored session from before this opens and reads as it did', () => {
    // An acknowledgement stored as it was said then: the model's words alone. Nothing is added to it on display or on load.
    const STORED = 'You named support and finance as the ones who carry it.';
    const point: PointState = fresh({
      done: true,
      outcome: 'unaided',
      read: { found: [{ answer: 0, start: 0, end: 19, text: 'support and finance' }, null, null], placement: 'expert', reason: null, dropped: 0 },
      turns: [
        { role: 'mentor', kind: 'question', text: s.points[0].question },
        { role: 'learner', text: 'support and finance' },
        { role: 'mentor', kind: 'acknowledge', text: STORED },
      ],
    });
    const state: SessionState = { ...startSession(s, 'guided', 1, 'old'), stage: 'analyse', points: [point, ...startSession(s, 'guided', 1, 'old').points.slice(1)] };
    expect(resumeSession(state)).toBe(state);
    expect(sessionReadInput(point, s.points[0])!.acks).toEqual([STORED]);
    expect(JSON.stringify(state)).not.toContain('The habit at work here');
  });
});
