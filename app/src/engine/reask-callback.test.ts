// Every place the device asks a model again says why, in one fixed word, to the provider's optional `onReask`; with none
// given nothing changes. Each site is run twice on the same script, once with a callback and once without, and the two runs
// must agree on everything they return and on every call they make. Every provider is scripted; the cards are the frozen ones.
import { describe, expect, test } from 'vitest';
import { z } from 'zod';
import { submitDraft } from '@/engine/advise';
import { openPoint, readPressReply, submitAnswer, type Gap } from '@/engine/analyse';
import { FOLLOW_UP } from '@/config/thresholds';
import { wordFollowUp, type FollowUpAsk } from '@/engine/followup';
import { ownAt, ownContent, ownScenario, V, withOwn } from '@/engine/own/own-test-kit';
import { tellSession } from '@/engine/readback';
import { answerOwnVariant, answerVariant } from '@/engine/reflect';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { structuredWithRetry } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { REASK_REASONS, type Provider, type ReAskReason, type StructuredRequest } from '@/provider/types';
import { testContent } from '@/test-content';

const content = testContent();
const s = content.scenario('friday-signature');
const own = ownScenario();
const ownContentWith = withOwn(own);
const names = [...new Set(own.points.map((p) => ownContent.habit(p.habit).name))];
const PARAPHRASE = 'It shows the habit of weighing who carries the cost.';
const CLEAN = 'The vendor missed two delivery dates, and that stays open.';

const req: StructuredRequest<{ verdict: string }> = { purpose: 'read_answer', system: 's', user: 'u', schema: z.object({ verdict: z.string() }), maxTokens: 100 };
const bad: ScriptEntry = { purpose: 'read_answer', reply: { nope: 1 } };
const cut: ScriptEntry = { purpose: 'read_answer', reply: { fail: 'truncated' } };
const good: ScriptEntry = { purpose: 'read_answer', reply: { verdict: 'ok' } };

const note = (text: string): ScriptEntry => ({ purpose: 'draft_note', reply: { note: text } });
const variant = (text: string): ScriptEntry => ({ purpose: 'variant', reply: { note: text } });
const followUp = (reply: unknown): ScriptEntry => ({ purpose: 'follow_up', reply });
const miss = (gap: Gap): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [false, false, false].map(() => ({ shown: false, quote: '' })), gap, touched: [], placement: 'novice' },
});
const unbackedRead: ScriptEntry = {
  purpose: 'read_answer',
  reply: { specifics: [{ shown: true, quote: 'words never typed anywhere' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'novice' },
};
const ownRead = (shows: boolean, quote = ''): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [{ shown: shows, quote }], gap: shows ? 'none' : 'missing_idea', touched: [] },
});

const REAL_NOTE =
  'This is strong. You led with "don\'t sign as-is; we can get to yes with three changes," which gives Amara her decision in one line. That\'s the habit of answering the question asked before explaining.';

const openWritten = (): SessionState => openPoint(toAnalyse(startSession(s, 'guided', 1, 'sess'), 2), content, 3);
const inReflect = (): SessionState => ({ ...startSession(s, 'guided', 1, 'sess'), stage: 'reflect' });
const spec0 = s.points[0];
const card0 = content.habit(spec0.habit);
const crit0 = card0.criteria.find((c) => c.id === spec0.target)!;
const pairAsk: FollowUpAsk = { s, card: card0, point: spec0, say: 'nudge', line: crit0.nudge, gap: 'misconception', answer: 'It is fine.', recent: [`mentor: ${spec0.question}`], level: 'guided' };
const ownAsk: FollowUpAsk = {
  s: own, card: ownContent.habit(own.points[0].habit), point: own.points[0], say: 'nudge', line: 'A line.', gap: 'none', answer: 'x', recent: [], level: own.level,
};

async function creditedAtReflect(): Promise<SessionState> {
  const p = new ScriptedProvider([ownRead(true, 'Support takes the first'), { purpose: 'acknowledge', reply: 'You named support.' }]);
  const x = (await submitAnswer(ownAt('analyse'), ownContentWith, 'Support takes the first call.', p, 10, undefined, undefined, undefined, V)).state;
  return { ...x, stage: 'reflect' };
}

interface Site {
  name: string;
  /** What the callback is called with, in order. */
  reasons: ReAskReason[];
  script: () => ScriptEntry[];
  run: (p: Provider) => Promise<unknown>;
}
const SITES: Site[] = [
  { name: 'the retry loop, after an unusable reply', reasons: ['unusable reply'], script: () => [bad, good], run: (p) => structuredWithRetry(p, req) },
  { name: 'the retry loop, after a reply that was cut off', reasons: ['cut off'], script: () => [cut, good], run: (p) => structuredWithRetry(p, req) },
  {
    name: 'the retry loop, for a value its caller refuses and gives no reason for',
    reasons: ['refused reply'],
    script: () => [good, good],
    run: (p) => {
      let n = 0;
      return structuredWithRetry(p, req, () => ++n === 1);
    },
  },
  {
    name: 'a reading whose quote is not in the learner\'s words',
    reasons: ['quote not found'],
    script: () => [unbackedRead, miss('misconception'), followUp('What countries is the vendor actually operating in?')],
    run: (p) => submitAnswer(openWritten(), content, 'It is fine to sign.', p, 5),
  },
  {
    name: 'a reading of the reply to a press whose quote is not in the reply',
    reasons: ['quote not found'],
    script: () => [
      { purpose: 'read_answer', reply: { supplies: true, quote: 'words never typed' } },
      { purpose: 'read_answer', reply: { supplies: false, quote: '' } },
    ],
    run: (p) => readPressReply(p, s, s.points[2], 'No number.', [], ['No number.']),
  },
  {
    name: 'the Advise note of a written session that gives a verdict',
    reasons: ['verdict'],
    script: () => [note(REAL_NOTE), note('It names who signs and what it costs.')],
    run: (p) => submitDraft({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise' }, s, 'my draft', p, 10),
  },
  {
    name: 'the Advise note of an own session that names a habit otherwise',
    reasons: ['names a habit otherwise'],
    script: () => [note(`The draft opens with the answer. ${PARAPHRASE}`), note('The draft opens with the answer.')],
    run: (p) => submitDraft(ownAt('advise'), own, 'Short answer: not yet.', p, 10, undefined, V, names),
  },
  {
    name: 'the note on a written session\'s changed fact that is only a question',
    reasons: ['asks a question'],
    script: () => [variant('What would you do next?'), variant('The change moves the cost to the vendor.')],
    run: (p) => answerVariant(inReflect(), s, 'it still holds', p, 10),
  },
  {
    name: 'the note on a written session\'s changed fact that speaks of an answer key (review 2, M-2)',
    reasons: ['internal term'],
    script: () => [variant('Per the answer key, the cap still holds.'), variant('The change moves the cost to the vendor.')],
    run: (p) => answerVariant(inReflect(), s, 'it still holds', p, 10),
  },
  {
    name: 'the note on an own session\'s changed fact that names a habit otherwise',
    reasons: ['names a habit otherwise'],
    script: () => [variant(`The change bears on the vendor question. ${PARAPHRASE}`), variant('The change bears on the vendor question.')],
    run: (p) => answerOwnVariant(ownAt('reflect'), own, 'I would ask about the new vendor.', p, 10, undefined, V, names),
  },
  {
    name: 'an own session\'s acknowledgement that names a habit otherwise',
    reasons: ['names a habit otherwise'],
    script: () => [ownRead(true, 'Support and finance carry'), { purpose: 'acknowledge', reply: PARAPHRASE }, { purpose: 'acknowledge', reply: 'You named support and finance.' }],
    run: (p) => submitAnswer(ownAt('analyse'), ownContentWith, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V),
  },
  {
    name: 'an own session\'s follow-up that brings in a name',
    reasons: ['brings in a name'],
    script: () => [followUp('Has Priya Raman agreed to that?'), followUp('Who else would feel this exit?')],
    run: (p) => wordFollowUp(p, ownAsk, [false, false, false], undefined, V),
  },
  {
    name: 'a follow-up that is more than one question',
    reasons: ['not one question'],
    script: () => [followUp('You may not do that. What countries is the vendor in?'), followUp('What countries is the vendor actually operating in?')],
    run: (p) => wordFollowUp(p, pairAsk, [false, false, false]),
  },
  {
    name: 'an own session\'s narrative that names a habit otherwise',
    reasons: ['names a habit otherwise'],
    script: () => [
      { purpose: 'reflect_narrative', reply: `${PARAPHRASE} ${CLEAN}` },
      { purpose: 'reflect_narrative', reply: CLEAN },
    ],
    run: async (p) => tellSession(await creditedAtReflect(), ownContentWith, p, 11, undefined, undefined, V),
  },
];

const made = (script: ScriptEntry[], onReask?: (r: ReAskReason) => void) => {
  const p: ScriptedProvider & Provider = new ScriptedProvider(script);
  if (onReask) (p as Provider).onReask = onReask;
  return p;
};

describe('the device says why it asks a model again', () => {
  test.each(SITES)('$name: the callback is called with $reasons', async ({ script, run, reasons }) => {
    const seen: ReAskReason[] = [];
    await run(made(script(), (r) => seen.push(r)));
    expect(seen).toEqual(reasons);
    for (const r of seen) expect(REASK_REASONS).toContain(r);
  });

  test.each(SITES)('with no recorder every call site behaves as before: $name', async ({ script, run }) => {
    const plain = made(script());
    const watched = made(script(), () => {});
    const a = await run(plain);
    const b = await run(watched);
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    expect(watched.calls).toEqual(plain.calls);
  });

  test('a callback that throws changes nothing about what the call site returns', async () => {
    const site = SITES[3];
    const plain = await site.run(made(site.script()));
    const throwing = await site.run(made(site.script(), () => {
      throw new Error('a recorder that fails');
    }));
    expect(JSON.stringify(throwing)).toBe(JSON.stringify(plain));
  });

  test('a clean first reply is never reported as a re-ask', async () => {
    const seen: ReAskReason[] = [];
    await structuredWithRetry(made([good], (r) => seen.push(r)), req);
    expect(seen).toEqual([]);
  });

  test('the follow-up wording of the mentor pair is on by default (the test above runs under it)', () => {
    expect(FOLLOW_UP.worded).toBe(true);
  });
});
