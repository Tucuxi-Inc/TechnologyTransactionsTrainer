// The check on a letter from another script (engine/script-check.ts), as each session path that shows model text applies it: a
// scripted provider returns a glued token once and then a clean reply, and the path asks again once, says why ("another script"),
// tells the model the fixed problem line and keeps the clean reply. The generation, own-reading, own-plan and teach-back paths are
// tested beside their own tests (generate.test.ts, own/read.test.ts, own/plan.test.ts, teachback.test.ts). Every provider is scripted;
// the cards are the frozen test content.
import { describe, expect, test } from 'vitest';
import { submitDraft } from '@/engine/advise';
import { openPoint, submitAnswer } from '@/engine/analyse';
import { pairOf, wordFollowUp, type FollowUpAsk } from '@/engine/followup';
import { ownAt, ownContent, ownScenario, V, withOwn } from '@/engine/own/own-test-kit';
import { tellSession } from '@/engine/readback';
import { answerOwnVariant, answerVariant } from '@/engine/reflect';
import { OTHER_SCRIPT_PROBLEM } from '@/engine/script-check';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider, Purpose, ReAskReason } from '@/provider/types';
import { testContent } from '@/test-content';

const content = testContent();
const s = content.scenario('friday-signature');
const own = ownScenario();
const ownContentWith = withOwn(own);
const names = [...new Set(own.points.map((p) => ownContent.habit(p.habit).name))];
const CLEAN = 'The vendor missed two delivery dates, and that stays open.';
const GLUED = 'The vendor missed two delivery dates, and our tech팀 holds that open.';

const openWritten = (): SessionState => openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
const inReflect = (): SessionState => ({ ...startSession(s, 'guided', 1, 'sess'), stage: 'reflect' });
const writtenRead = (quote: string): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [{ shown: true, quote }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'expert' },
});
const ownRead = (quote: string): ScriptEntry => ({ purpose: 'read_answer', reply: { specifics: [{ shown: true, quote }], gap: 'none', touched: [] } });
const ack = (text: string): ScriptEntry => ({ purpose: 'acknowledge', reply: text });
const note = (text: string): ScriptEntry => ({ purpose: 'draft_note', reply: { note: text } });
const variant = (text: string): ScriptEntry => ({ purpose: 'variant', reply: { note: text } });
const followUp = (text: string): ScriptEntry => ({ purpose: 'follow_up', reply: text });
const narrative = (text: string): ScriptEntry => ({ purpose: 'reflect_narrative', reply: text });

const spec0 = s.points[0];
const card0 = content.habit(spec0.habit);
const crit0 = card0.criteria.find((c) => c.id === spec0.target)!;
/** A follow-up on a written scenario outside the question-of-fact pair: before this check it was never asked again. */
const plainAsk: FollowUpAsk = { s, card: card0, point: spec0, say: 'nudge', line: crit0.nudge, gap: 'incomplete', answer: 'It is fine.', recent: [], level: 'guided' };
const ownAsk: FollowUpAsk = {
  s: own, card: ownContent.habit(own.points[0].habit), point: own.points[0], say: 'nudge', line: 'A line.', gap: 'none', answer: 'x', recent: [], level: own.level,
};

/** A scripted provider whose re-ask reasons are kept. */
function watched(script: ScriptEntry[]) {
  const p = new ScriptedProvider(script);
  const why: ReAskReason[] = [];
  (p as Provider).onReask = (w) => void why.push(w);
  return { p, why };
}
const callsOf = (p: ScriptedProvider, purpose: Purpose) => p.calls.filter((c) => c.purpose === purpose);

async function writtenAtReflect(): Promise<SessionState> {
  const p = new ScriptedProvider([writtenRead('support and finance'), ack('You named support and finance.')]);
  const x = (await submitAnswer(openWritten(), content, 'support and finance', p, 5)).state;
  return { ...x, stage: 'reflect' };
}
async function ownAtReflect(): Promise<SessionState> {
  const p = new ScriptedProvider([ownRead('Support takes the first'), ack('You named support.')]);
  const x = (await submitAnswer(ownAt('analyse'), ownContentWith, 'Support takes the first call.', p, 10, undefined, undefined, undefined, V)).state;
  return { ...x, stage: 'reflect' };
}

interface Path {
  name: string;
  purpose: Purpose;
  script: () => ScriptEntry[];
  run: (p: Provider) => Promise<unknown>;
  /** What the path kept, as the learner sees it. */
  kept: (out: unknown) => string | null | undefined;
  /** What it should keep: the clean reply as the path shows it. */
  expected: string | RegExp;
}

const lastTurn = (out: unknown) => (out as { state: SessionState }).state.points[0].turns.at(-1)?.text;

const PATHS: Path[] = [
  {
    name: "a written session's acknowledgement (streamed)",
    purpose: 'acknowledge',
    script: () => [writtenRead('support and finance'), ack(GLUED), ack('You named support and finance.')],
    run: (p) => submitAnswer(openWritten(), content, 'support and finance', p, 5),
    kept: lastTurn,
    expected: /^You named support and finance\. /,
  },
  {
    name: "an own session's acknowledgement",
    purpose: 'acknowledge',
    script: () => [ownRead('Support and finance carry'), ack('You named support and finance as the ones who carry it팀.'), ack('You named support and finance.')],
    run: (p) => submitAnswer(ownAt('analyse'), ownContentWith, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V),
    kept: lastTurn,
    expected: 'You named support and finance.',
  },
  {
    name: "a written session's follow-up",
    purpose: 'follow_up',
    script: () => [followUp('Who else would feel this 출구 later?'), followUp('Who else would feel this exit later?')],
    run: (p) => wordFollowUp(p, plainAsk, [false, false, false]),
    kept: (out) => (out as { text: string }).text,
    expected: 'Who else would feel this exit later?',
  },
  {
    name: "an own session's follow-up",
    purpose: 'follow_up',
    script: () => [followUp('Who else would feel this 출구 later?'), followUp('Who else would feel this exit later?')],
    run: (p) => wordFollowUp(p, ownAsk, [false, false, false], undefined, V),
    kept: (out) => (out as { text: string }).text,
    expected: 'Who else would feel this exit later?',
  },
  {
    name: "a written session's narrative (streamed)",
    purpose: 'reflect_narrative',
    script: () => [narrative(GLUED), narrative(CLEAN)],
    run: async (p) => tellSession(await writtenAtReflect(), content, p, 11),
    kept: (out) => (out as { state: SessionState }).state.narrative,
    expected: CLEAN,
  },
  {
    name: "an own session's narrative",
    purpose: 'reflect_narrative',
    script: () => [narrative(GLUED), narrative(CLEAN)],
    run: async (p) => tellSession(await ownAtReflect(), ownContentWith, p, 11, undefined, undefined, V),
    kept: (out) => (out as { state: SessionState }).state.narrative,
    expected: CLEAN,
  },
  {
    name: "a written session's margin note",
    purpose: 'draft_note',
    script: () => [note(GLUED), note(CLEAN)],
    run: (p) => submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, 'my draft', p, 10),
    kept: (out) => (out as { state: SessionState }).state.notes.at(-1),
    expected: CLEAN,
  },
  {
    name: "an own session's margin note",
    purpose: 'draft_note',
    script: () => [note(GLUED), note(CLEAN)],
    run: (p) => submitDraft(ownAt('advise'), own, 'Short answer: not yet.', p, 10, undefined, V, names),
    kept: (out) => (out as { state: SessionState }).state.notes.at(-1),
    expected: CLEAN,
  },
  {
    name: "a written session's note on the changed fact",
    purpose: 'variant',
    script: () => [variant(GLUED), variant(CLEAN)],
    run: (p) => answerVariant(inReflect(), s, 'it still holds', p, 10),
    kept: (out) => (out as { state: SessionState }).state.variantNote,
    expected: CLEAN,
  },
  {
    name: "an own session's note on the changed fact",
    purpose: 'variant',
    script: () => [variant(GLUED), variant(CLEAN)],
    run: (p) => answerOwnVariant(ownAt('reflect'), own, 'I would ask about the new vendor.', p, 10, undefined, V, names),
    kept: (out) => (out as { state: SessionState }).state.variantNote,
    expected: CLEAN,
  },
];

describe('each session path asks again once for a reply with a letter from another script', () => {
  test('the follow-up above is outside the question-of-fact pair, where nothing else is asked again', () => {
    expect(pairOf(plainAsk)).toBeNull();
  });

  test.each(PATHS)('$name', async ({ purpose, script, run, kept, expected }) => {
    const { p, why } = watched(script());
    const out = await run(p);
    const calls = callsOf(p, purpose);
    expect(calls).toHaveLength(2);
    expect(why).toEqual(['another script']);
    expect(calls[0].user).not.toContain(OTHER_SCRIPT_PROBLEM);
    expect(calls[1].user).toContain(`- ${OTHER_SCRIPT_PROBLEM}`);
    const shown = kept(out);
    if (typeof expected === 'string') expect(shown).toBe(expected);
    else expect(shown).toMatch(expected);
    expect(shown).not.toMatch(/(?!\p{Script=Latin})\p{L}/u);
  });
});

describe('still refused after the cap', () => {
  test("a written session's acknowledgement: the fallback line stands, after MAX_REASKS re-asks", async () => {
    const { p, why } = watched([writtenRead('support and finance'), ack(GLUED), ack(GLUED), ack(GLUED), ack(CLEAN)]);
    const out = await submitAnswer(openWritten(), content, 'support and finance', p, 5);
    expect(callsOf(p, 'acknowledge')).toHaveLength(1 + MAX_REASKS);
    expect(why).toEqual(Array(MAX_REASKS).fill('another script'));
    expect(lastTurn(out)).toMatch(/^You have it: "support and finance"\. /);
  });

  test("a written session's margin note: could not assess", async () => {
    const out = await submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, 'my draft', new ScriptedProvider([note(GLUED), note(GLUED), note(GLUED)]), 10);
    expect(out.couldNotAssess).toBe(true);
    expect(out.state.notes).toEqual([]);
  });

  test("a written session's narrative: none, after its one re-ask", async () => {
    const p = new ScriptedProvider([narrative(GLUED), narrative(GLUED)]);
    const out = await tellSession(await writtenAtReflect(), content, p, 11);
    expect(callsOf(p, 'reflect_narrative')).toHaveLength(2);
    expect(out.state.narrative).toBeNull();
  });
});

describe("the learner's own words, at a wired path", () => {
  test('a run the learner typed in their answer may be quoted back; the same run not typed is refused', async () => {
    const answer = 'support and finance, and 東京精密 too';
    const quoting = 'You named support and finance, and 東京精密.';
    const typed = watched([writtenRead('support and finance'), ack(quoting)]);
    const a = await submitAnswer(openWritten(), content, answer, typed.p, 5);
    expect(callsOf(typed.p, 'acknowledge')).toHaveLength(1);
    expect(typed.why).toEqual([]);
    expect(lastTurn(a)).toMatch(/^You named support and finance, and 東京精密\. /);

    const untyped = watched([writtenRead('support and finance'), ack(quoting), ack('You named support and finance.')]);
    await submitAnswer(openWritten(), content, 'support and finance', untyped.p, 5);
    expect(callsOf(untyped.p, 'acknowledge')).toHaveLength(2);
    expect(untyped.why).toEqual(['another script']);
  });

  test("a worded follow-up may quote a run that is only in an earlier answer on the point; the same run, never typed, is refused", async () => {
    const miss: ScriptEntry = { purpose: 'read_answer', reply: { specifics: [0, 1, 2].map(() => ({ shown: false, quote: '' })), gap: 'incomplete', touched: [], placement: 'novice' } };
    const quoting = 'What would 東京精密 need to see before Friday?';
    const earlier = (text: string): SessionState => {
      const st = openWritten();
      return { ...st, points: st.points.map((x, i) => (i === 0 ? { ...x, turns: [...x.turns, { role: 'learner' as const, text }] } : x)) };
    };
    const typed = watched([miss, followUp(quoting)]);
    const a = await submitAnswer(earlier('I would ask 東京精密 first.'), content, 'It is fine to sign.', typed.p, 5);
    expect(callsOf(typed.p, 'follow_up')).toHaveLength(1);
    expect(typed.why).toEqual([]);
    expect(lastTurn(a)).toBe(quoting);

    const untyped = watched([miss, followUp(quoting), followUp('What would they need to see before Friday?')]);
    await submitAnswer(earlier('I would ask them first.'), content, 'It is fine to sign.', untyped.p, 5);
    expect(callsOf(untyped.p, 'follow_up')).toHaveLength(2);
    expect(untyped.why).toEqual(['another script']);
  });

  test("an own scenario's text is the learner's: its run may be quoted in a note", async () => {
    const withName = { ...own, own: { ...own.own!, text: `${own.own!.text} The customer is 東京精密.` } };
    const quoting = 'The draft names 東京精密 and the missed dates.';
    const { p, why } = watched([note(quoting)]);
    const out = await submitDraft(ownAt('advise', withName), withName, 'Short answer: not yet.', p, 10, undefined, V, names);
    expect(why).toEqual([]);
    expect(out.state.notes).toEqual([quoting]);
  });
});

describe('a streamed text stops before the letter', () => {
  test("the written acknowledgement's stream shows nothing from the run on; the clean re-ask is not streamed", async () => {
    const { p } = watched([writtenRead('support and finance'), ack(GLUED), ack('You named support and finance.')]);
    let streamed = '';
    await submitAnswer(openWritten(), content, 'support and finance', p, 5, (d) => void (streamed += d));
    expect(streamed).not.toContain('팀');
    expect(streamed).not.toContain('holds that open');
  });

  test('a refused acknowledgement never shows the letter, and is cut back to a sentence boundary before it is replaced', async () => {
    const FIRST = 'You named support and finance as the two teams who carry the cost.';
    const { p } = watched([writtenRead('support and finance'), ack(`${FIRST} Report it to our tech팀 today.`), ack('You named support and finance.')]);
    // The page's streaming text, as useSession keeps it: each delta added, a `replace` taking its place.
    let streamed = '';
    const everShown: string[] = [];
    const onText = (d: string, how?: { replace: true }) => {
      streamed = how?.replace ? d : streamed + d;
      everShown.push(streamed);
    };
    // What the page shows when each acknowledgement call returns, and when the re-ask is sent.
    const at: string[] = [];
    p.text = ((orig) => async (req: Parameters<ScriptedProvider['text']>[0]) => {
      at.push(`sent: ${streamed}`);
      const r = await orig(req);
      at.push(`back: ${streamed}`);
      return r;
    })(p.text.bind(p));
    const out = await submitAnswer(openWritten(), content, 'support and finance', p, 5, onText);
    expect(everShown.every((t) => !/팀/.test(t))).toBe(true);
    expect(at).toEqual([
      'sent: ',
      // The refused reply streamed word by word up to the letter, and stopped there.
      `back: ${FIRST} Report it to our tech`,
      // Cut back to the last finished sentence before the re-ask, which does not stream; then its text replaces the stream.
      `sent: ${FIRST}`,
      `back: ${FIRST}`,
    ]);
    expect(lastTurn(out)).toMatch(/^You named support and finance\. /);
  });

  test("the written narrative's stream shows nothing from the run on", async () => {
    const { p } = watched([narrative(GLUED), narrative(CLEAN)]);
    let streamed = '';
    await tellSession(await writtenAtReflect(), content, p, 11, (d) => void (streamed += d));
    expect(streamed).not.toContain('팀');
  });

  test('a refused narrative never shows the letter, and is cut back to a sentence boundary before it is asked again', async () => {
    const FIRST = 'The vendor missed two delivery dates, and that stays open.';
    const { p } = watched([narrative(`${FIRST} Report it to our tech팀 today.`), narrative(CLEAN)]);
    const x = await writtenAtReflect();
    // The page's streaming text: each delta added, a `replace` taking its place.
    let streamed = '';
    const everShown: string[] = [];
    const onText = (d: string, how?: { replace: true }) => {
      streamed = how?.replace ? d : streamed + d;
      everShown.push(streamed);
    };
    // What the page shows when each narrative call is sent and when it returns.
    const at: string[] = [];
    p.text = ((orig) => async (req: Parameters<ScriptedProvider['text']>[0]) => {
      at.push(`sent: ${streamed}`);
      const r = await orig(req);
      at.push(`back: ${streamed}`);
      return r;
    })(p.text.bind(p));
    const out = await tellSession(x, content, p, 11, onText);
    expect(everShown.every((t) => !/팀/.test(t))).toBe(true);
    expect(at).toEqual([
      'sent: ',
      // The refused reply streamed up to the letter, and stopped there.
      `back: ${FIRST} Report it to our tech`,
      // Cut back to the last finished sentence before the re-ask, which does not stream.
      `sent: ${FIRST}`,
      `back: ${FIRST}`,
    ]);
    expect(out.state.narrative).toBe(CLEAN);
  });
});
