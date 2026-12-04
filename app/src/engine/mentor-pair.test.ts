// After a misconception the mentor states no law: it asks the question that brings out the fact, and on the point's
// next follow-up whether that fact matters here. Every provider is scripted.
import { afterEach, describe, expect, test } from 'vitest';
import { createHash } from 'node:crypto';
import { testContent } from '@/test-content';
import { FOLLOW_UP } from '@/config/thresholds';
import { openPoint, pressHelp, pressUnsure, resumeSession, submitAnswer, type Gap } from '@/engine/analyse';
import { BRINGS_OUT_FACT, DOES_IT_MATTER, followUpPrompt, ONLY_A_QUESTION, QUESTION_OWN_ANSWER, wordFollowUp, type FollowUpAsk } from '@/engine/followup';
import { ownFeedback } from '@/engine/own/stages';
import { criterionOf, ownAt, ownContent, ownScenario, V, withOwn } from '@/engine/own/own-test-kit';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';

const content = testContent();
const s = content.scenario('friday-signature');
const spec0 = s.points[0];
const card0 = content.habit(spec0.habit);
const crit0 = card0.criteria.find((c) => c.id === spec0.target)!;

afterEach(() => {
  (FOLLOW_UP as { worded: boolean }).worded = true;
});

const open = (): SessionState => openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
const miss = (gap: Gap): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [false, false, false].map(() => ({ shown: false, quote: '' })), gap, touched: [], placement: 'novice' },
});
const followUp = (reply: unknown): ScriptEntry => ({ purpose: 'follow_up', reply });
const FACT_Q = 'What countries is the vendor actually operating in?';
const MATTERS_Q = 'Does where the vendor operates matter in this deal?';
const followUpCalls = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'follow_up');
const lastMentor = (st: SessionState) => st.points[0].turns.at(-1)!;

const ask: FollowUpAsk = {
  s, card: card0, point: spec0, say: 'nudge', line: crit0.nudge, gap: 'misconception', answer: 'It is fine.', recent: [`mentor: ${spec0.question}`], level: 'guided',
};

describe('the two instructions, as a model is told them', () => {
  test('the words are the lead\'s, and the refusal reason is the device\'s', () => {
    expect(BRINGS_OUT_FACT).toBe(
      'The answer may rest on one of the misconceptions listed. State no law and correct nothing. Ask the one question that brings out the fact, in this situation, that the misconception overlooks.',
    );
    expect(DOES_IT_MATTER).toBe('The learner has just answered a question of fact. State no law. Ask whether what they said matters in this context: one question.');
    expect(ONLY_A_QUESTION).toBe('states something before the question; ask the question alone');
  });
});

describe('the wording prompt after a misconception', () => {
  test('the prompt after a misconception asks for a question of fact and holds no instruction to correct', () => {
    const { system, user } = followUpPrompt(ask);
    expect(system).toContain(`- ${BRINGS_OUT_FACT}`);
    expect(system).not.toMatch(/correct it gently/i);
    expect(system).not.toContain(DOES_IT_MATTER);
    // The misconceptions are still sent, and never shown.
    for (const m of card0.misconceptions) expect(system + user).toContain(m);
  });

  test('the second instruction is sent with no misconceptions, whatever the reading\'s gap', () => {
    for (const gap of ['none', 'missing_idea', 'misapplied', 'misconception', 'incomplete'] as const) {
      const { system, user } = followUpPrompt({ ...ask, gap, factAsked: true });
      expect(system).toContain(`- ${DOES_IT_MATTER}`);
      expect(system).not.toContain(BRINGS_OUT_FACT);
      expect(system).not.toMatch(/correct it gently/i);
      for (const m of card0.misconceptions) expect(system + user).not.toContain(m);
    }
  });

  const hash = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16);
  test('no other gap\'s prompt changed (pinned, hashed from the code before this change)', () => {
    const PINNED = { nudge: 'b7e2db559aed5393', smaller: 'a50814c3e530abb7' };
    for (const say of ['nudge', 'smaller'] as const) {
      for (const gap of ['none', 'missing_idea', 'misapplied', 'incomplete'] as const) {
        const line = say === 'nudge' ? crit0.nudge : crit0.smaller_steps[0];
        const built = followUpPrompt({ ...ask, say, gap, line, answer: 'A.', recent: ['mentor: Q'] });
        expect(hash(built)).toBe(PINNED[say]);
      }
    }
  });
});

describe('the role text of the two lines', () => {
  test('a pair line has its own role: one sentence, a question, no "at most two sentences", and the card\'s line as orientation', () => {
    for (const factAsked of [undefined, true] as const) {
      const { system, user } = followUpPrompt({ ...ask, ...(factAsked ? { factAsked } : {}), say: 'smaller' });
      expect(system).toContain('- Write exactly one sentence: one question, and nothing else. Put nothing before the question.');
      expect(system).not.toMatch(/at most two sentences/i);
      expect(system).not.toContain(QUESTION_OWN_ANSWER);
      expect(system).not.toContain('Carry the substance');
      expect(system).toContain('- No praise.');
      expect(system).toContain('Never use the words "wrong" or "incorrect".');
      expect(user).toContain(`What the point is after, for your orientation and not as wording to carry: ${ask.line}`);
      expect(user).not.toContain('The substance to carry');
    }
  });

  test('every other follow-up keeps its role text and point slot', () => {
    const other = followUpPrompt({ ...ask, gap: 'missing_idea' });
    expect(other.system).toMatch(/at most two sentences/i);
    expect(other.system).toContain(QUESTION_OWN_ANSWER);
    expect(other.user).toContain('The substance to carry, and nothing beyond it:');
  });
});

describe('the pair, in turn', () => {
  test('the next follow-up on that point asks whether it matters here, whatever the gap', async () => {
    for (const second of ['missing_idea', 'misconception', 'incomplete', 'misapplied', 'none'] as const) {
      const p = new ScriptedProvider([miss('misconception'), followUp(FACT_Q), miss(second), followUp(MATTERS_Q)]);
      let st = (await submitAnswer(open(), content, 'It is fine to sign.', p, 5)).state;
      expect(lastMentor(st)).toEqual({ role: 'mentor', kind: 'nudge', text: FACT_Q, worded: true });
      expect(st.points[0].factAsked).toBe(true);
      st = (await submitAnswer(st, content, 'They are in the US.', p, 6)).state;
      const [first, next] = followUpCalls(p);
      expect(first.system).toContain(BRINGS_OUT_FACT);
      expect(next.system).toContain(DOES_IT_MATTER);
      expect(next.system).not.toContain(BRINGS_OUT_FACT);
      for (const m of card0.misconceptions) expect(next.system + next.user).not.toContain(m);
      expect(lastMentor(st)).toMatchObject({ role: 'mentor', text: MATTERS_Q, worded: true });
      // Said once: the point's two follow-ups are the pair, and the next miss is the reveal.
      expect(st.points[0].factAsked).toBeUndefined();
      expect(st.points[0].followUps).toBe(2);
      const after = new ScriptedProvider([miss('misconception')]);
      const end = (await submitAnswer(st, content, 'No idea.', after, 7)).state;
      expect(lastMentor(end).kind).toBe('reveal');
      expect(after.calls.map((c) => c.purpose)).toEqual(['read_answer']);
    }
  });

  test('a point whose first follow-up was not the fact question gets its second as before', async () => {
    const p = new ScriptedProvider([miss('missing_idea'), followUp('Who inside the company picks up the phone when it goes badly?'), miss('missing_idea'), followUp('What would you want to know before deciding?')]);
    let st = (await submitAnswer(open(), content, 'one', p, 5)).state;
    expect(st.points[0].factAsked).toBeUndefined();
    st = (await submitAnswer(st, content, 'two', p, 6)).state;
    expect(st.points[0].factAsked).toBeUndefined();
    for (const c of followUpCalls(p)) {
      expect(c.system).not.toContain(BRINGS_OUT_FACT);
      expect(c.system).not.toContain(DOES_IT_MATTER);
    }
  });

  test('a misconception read as the second miss asks for the fact, as the first would', async () => {
    const p = new ScriptedProvider([miss('missing_idea'), followUp('Who inside the company picks up the phone when it goes badly?'), miss('misconception'), followUp(FACT_Q)]);
    let st = (await submitAnswer(open(), content, 'one', p, 5)).state;
    st = (await submitAnswer(st, content, 'two', p, 6)).state;
    expect(followUpCalls(p)[1].system).toContain(BRINGS_OUT_FACT);
    expect(st.points[0].factAsked).toBe(true);
  });

  test('a session stored mid-pair resumes on the second question', async () => {
    const p1 = new ScriptedProvider([miss('misconception'), followUp(FACT_Q)]);
    const mid = (await submitAnswer(open(), content, 'It is fine to sign.', p1, 5)).state;
    const stored = resumeSession(JSON.parse(JSON.stringify(mid)) as SessionState);
    expect(stored.points[0].factAsked).toBe(true);
    const p2 = new ScriptedProvider([miss('missing_idea'), followUp(MATTERS_Q)]);
    const st = (await submitAnswer(stored, content, 'They are in the US.', p2, 6)).state;
    expect(followUpCalls(p2)[0].system).toContain(DOES_IT_MATTER);
    expect(lastMentor(st).text).toBe(MATTERS_Q);
    // A pending flag left by the save is cleared and the field kept.
    const pending = { ...mid, points: mid.points.map((x) => ({ ...x, pending: true })) };
    expect(resumeSession(pending).points[0]).toMatchObject({ pending: false, factAsked: true });
  });

  test('a stored point without the field loads as before', async () => {
    const st = open();
    expect('factAsked' in st.points[0]).toBe(false);
    const p = new ScriptedProvider([miss('missing_idea'), followUp('Who inside the company picks up the phone when it goes badly?')]);
    const r = (await submitAnswer(resumeSession(st), content, 'one', p, 5)).state;
    expect(lastMentor(r)).toMatchObject({ kind: 'nudge', worded: true });
  });

  test('the card\'s own line said in place of the fact question still marks the point', async () => {
    const bad = followUp('Under the GDPR you must not do that. What countries is it in?');
    const p = new ScriptedProvider([miss('misconception'), bad, bad, bad]);
    const st = (await submitAnswer(open(), content, 'It is fine to sign.', p, 5)).state;
    expect(lastMentor(st)).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
    expect(st.points[0].factAsked).toBe(true);
  });

  test('a help button, or "I\'m not sure", says the card\'s line, makes no call and clears the mark', async () => {
    const p = new ScriptedProvider([miss('misconception'), followUp(FACT_Q)]);
    const mid = (await submitAnswer(open(), content, 'It is fine to sign.', p, 5)).state;
    expect(mid.points[0].factAsked).toBe(true);
    const helped = pressHelp(mid, content, 'smaller', 6);
    expect(helped.points[0].factAsked).toBeUndefined();
    expect(lastMentor(helped)).toEqual({ role: 'mentor', kind: 'smaller', text: crit0.smaller_steps[0] });
    const unsure = pressUnsure(mid, content, 6);
    expect(unsure.points[0].factAsked).toBeUndefined();
    expect(p.calls).toHaveLength(2);
  });

  test('a point that closes never carries the mark', async () => {
    const p = new ScriptedProvider([miss('misconception'), followUp(FACT_Q)]);
    const mid = (await submitAnswer(open(), content, 'It is fine to sign.', p, 5)).state;
    expect(mid.points[0].factAsked).toBe(true);
    const shown = pressHelp(mid, content, 'show', 6);
    expect(shown.points[0]).toMatchObject({ done: true, outcome: 'shown' });
    expect(shown.points[0].factAsked).toBeUndefined();
    // A credit, and a reveal after the second follow-up.
    const credit = new ScriptedProvider([
      { purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: 'x' }, { shown: true, quote: 'y' }, { shown: true, quote: 'z' }], gap: 'none', touched: [], placement: 'novice' } },
      { purpose: 'acknowledge', reply: 'Good.' },
    ]);
    const closed = (await submitAnswer({ ...mid }, content, 'x y z', credit, 7)).state;
    expect(closed.points[0].done).toBe(true);
    expect(closed.points[0].factAsked).toBeUndefined();
    const marked = { ...mid.points[0], followUps: 2 as const };
    const reveal = (await submitAnswer({ ...mid, points: [marked, ...mid.points.slice(1)] }, content, 'no', new ScriptedProvider([miss('misconception')]), 8)).state;
    expect(reveal.points[0]).toMatchObject({ done: true, outcome: 'shown' });
    expect(reveal.points[0].factAsked).toBeUndefined();
  });

  test('with wording switched off no call is made and the mark is never set', async () => {
    (FOLLOW_UP as { worded: boolean }).worded = false;
    const p = new ScriptedProvider([miss('misconception'), followUp(FACT_Q), miss('misconception'), followUp(MATTERS_Q)]);
    let st = (await submitAnswer(open(), content, 'one', p, 5)).state;
    expect(st.points[0].factAsked).toBeUndefined();
    st = (await submitAnswer(st, content, 'two', p, 6)).state;
    expect(st.points[0].factAsked).toBeUndefined();
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_answer', 'read_answer']);
  });
});

describe('the two lines are a question and nothing else', () => {
  const refused = [
    'You may not do that. What countries is the vendor in?',
    'What countries is the vendor in? Please tell me.',
    'Tell me which countries the vendor is in.',
    'What countries is the vendor in, and does it matter?\nWhere are its servers?',
  ];

  test('a line with a sentence before its question is refused and the card\'s line is said', async () => {
    for (const bad of refused) {
      const p = new ScriptedProvider([miss('misconception'), followUp(bad), followUp(bad), followUp(bad)]);
      const st = (await submitAnswer(open(), content, 'It is fine to sign.', p, 5)).state;
      expect(followUpCalls(p)).toHaveLength(MAX_REASKS + 1);
      expect(lastMentor(st)).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
    }
  });

  test('the re-ask says what was refused, and a clean line after it is taken', async () => {
    const p = new ScriptedProvider([miss('misconception'), followUp('You may not do that. What countries is the vendor in?'), followUp(FACT_Q)]);
    const st = (await submitAnswer(open(), content, 'It is fine to sign.', p, 5)).state;
    const [first, second] = followUpCalls(p);
    expect(first.user).not.toContain(ONLY_A_QUESTION);
    expect(second.user).toContain(ownFeedback(ONLY_A_QUESTION));
    expect(second.user).not.toContain('You may not do that');
    expect(lastMentor(st)).toEqual({ role: 'mentor', kind: 'nudge', text: FACT_Q, worded: true });
  });

  test('the same holds of the second question', async () => {
    const p = new ScriptedProvider([
      miss('misconception'), followUp(FACT_Q), miss('missing_idea'),
      followUp('That may matter. Does where the vendor operates matter here?'), followUp('That may matter. Does where the vendor operates matter here?'), followUp('That may matter. Does where the vendor operates matter here?'),
    ]);
    let st = (await submitAnswer(open(), content, 'It is fine to sign.', p, 5)).state;
    st = (await submitAnswer(st, content, 'They are in the US.', p, 6)).state;
    expect(followUpCalls(p)).toHaveLength(1 + MAX_REASKS + 1);
    expect(lastMentor(st)).toEqual({ role: 'mentor', kind: 'smaller', text: crit0.smaller_steps[0] });
    expect(st.points[0].factAsked).toBeUndefined();
  });

  test('a closing quote or bracket after the question mark is allowed, and a line that is no question is not', async () => {
    const quoted = 'What does "operating in" mean for this vendor?"';
    const ok = new ScriptedProvider([followUp('Where is the vendor "operating"?')]);
    expect(await wordFollowUp(ok, ask, [false, false, false])).toEqual({ text: 'Where is the vendor "operating"?', worded: true });
    const bad = new ScriptedProvider([followUp('Tell me where the vendor is operating.'), followUp(quoted + ' Thanks.'), followUp('Say where.')]);
    expect(await wordFollowUp(bad, ask, [false, false, false])).toEqual({ text: crit0.nudge, worded: false });
  });

  test('a pair line that opens with a premise is refused', async () => {
    for (const bad of ['Since the statute bars the transfer, which countries is the vendor in?', 'Given that, where does the vendor operate?', '"Because it is regulated, where is the vendor?']) {
      const p = new ScriptedProvider([followUp(bad), followUp(bad), followUp(bad)]);
      expect(await wordFollowUp(p, ask, [false, false, false])).toEqual({ text: crit0.nudge, worded: false });
      expect(p.calls).toHaveLength(MAX_REASKS + 1);
      expect(p.calls[1].user).toContain(ONLY_A_QUESTION);
    }
  });

  test('a pair line with a clause before a semicolon is refused', async () => {
    const bad = 'The transfer is barred; which countries is the vendor in?';
    const p = new ScriptedProvider([followUp(bad), followUp(bad), followUp(bad)]);
    expect(await wordFollowUp(p, ask, [false, false, false])).toEqual({ text: crit0.nudge, worded: false });
    expect(p.calls[1].user).toContain(ONLY_A_QUESTION);
  });

  test('a plain question that happens to contain one of those words later is accepted', async () => {
    for (const good of ['Which countries has the company operated in since the launch?', 'What does the vendor do with the data, and as whom?', 'With whom does the vendor share it?']) {
      const p = new ScriptedProvider([followUp(good)]);
      expect(await wordFollowUp(p, ask, [false, false, false])).toEqual({ text: good, worded: true });
    }
  });

  test('every closing mark after the question mark is allowed', async () => {
    for (const good of ['Where is the vendor "operating?"', 'Where is the vendor (operating?)', "Where is the vendor 'operating?'", 'Where is the vendor [operating?]', 'Where is the vendor “operating?”']) {
      const p = new ScriptedProvider([followUp(good)]);
      expect(await wordFollowUp(p, ask, [false, false, false])).toEqual({ text: good, worded: true });
    }
  });

  test('the check is on these two lines only: a missed answer of another gap may carry two sentences', async () => {
    const two = 'You named the customer. Who inside the company picks up the phone when it goes badly?';
    const p = new ScriptedProvider([miss('missing_idea'), followUp(two)]);
    const st = (await submitAnswer(open(), content, 'one', p, 5)).state;
    expect(lastMentor(st)).toEqual({ role: 'mentor', kind: 'nudge', text: two, worded: true });
  });
});

describe('a session on the learner\'s own scenario', () => {
  const os = ownScenario();
  const oc = withOwn(os);
  const ownMiss = (gap: Gap): ScriptEntry => ({ purpose: 'read_answer', reply: { specifics: [{ shown: false, quote: '' }], gap, touched: [] } });
  const OWN_TWO = 'Think about next year. Who else would feel this exit?';

  test('an own session\'s follow-ups are unchanged', async () => {
    // The prompt is as it was: it asks for the question the substance carries and corrects nothing.
    const ownAsk: FollowUpAsk = { ...ask, s: os, card: ownContent.habit(os.points[0].habit), point: os.points[0], line: 'L', answer: 'A.', recent: ['mentor: Q'] };
    const built = followUpPrompt(ownAsk);
    expect(createHash('sha256').update(JSON.stringify(built)).digest('hex').slice(0, 16)).toBe('66a71e73115419d9');
    expect(built.system).not.toContain(BRINGS_OUT_FACT);
    expect(followUpPrompt({ ...ownAsk, factAsked: true }).system).not.toContain(DOES_IT_MATTER);
    // Its line is checked as before, and not as one sentence: two sentences pass, and the mark is never set.
    const p = new ScriptedProvider([ownMiss('misconception'), followUp(OWN_TWO), ownMiss('misconception'), followUp(OWN_TWO)]);
    let st = (await submitAnswer(ownAt('analyse'), oc, 'We could let them go.', p, 10, undefined, undefined, undefined, V)).state;
    expect(lastMentor(st)).toEqual({ role: 'mentor', kind: 'nudge', text: OWN_TWO, worded: true });
    expect(st.points[0].factAsked).toBeUndefined();
    st = (await submitAnswer(st, oc, 'Still fine.', p, 11, undefined, undefined, undefined, V)).state;
    for (const c of followUpCalls(p)) {
      expect(c.system).not.toContain(BRINGS_OUT_FACT);
      expect(c.system).not.toContain(DOES_IT_MATTER);
    }
    expect(followUpCalls(p)).toHaveLength(2);
    expect(criterionOf(0).nudge).toBeTruthy();
  });
});
