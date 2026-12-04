// The later stages of a session on the learner's own scenario, in the engine: every prompt carries the own-scenario
// rules and the restated situation where a seed's ask goes; the reader judges the habit, not the law; the reveal is the
// lead line and the card's reasoning; the margin note and the hypothetical's note never judge the matter; model text
// shown is checked on the device; and no answer key is read. Every provider is scripted.
import { createHash } from 'node:crypto';
import { submitDraft } from '@/engine/advise';
import { ADVISE_COACHES, ADVISE_COACH_LEAD } from '@/engine/advise-length';
import { CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { habitAtWork, openPoint, pressHelp, submitAnswer } from '@/engine/analyse';
import { followUpPrompt, wordFollowUp } from '@/engine/followup';
import { OWN_RULES } from '@/engine/own/read';
import { acknowledgePrompt, draftNotePrompt, NO_OPENING_VERDICT, NO_QUESTION_HERE, readAnswerPrompt, sessionNarrativePrompt, variantPrompt } from '@/engine/prompts';
import { tellSession } from '@/engine/readback';
import { answerOwnVariant, answerVariant, ASKS_PROBLEM } from '@/engine/reflect';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { MAX_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { criterionOf, ownAt, ownContent, ownScenario, PLAN, RAW_TEXTS, READ, TARGETS, TEXT, V, withOwn, asConfirmed } from './own-test-kit';
import { assembleOwn, ownPlanPrompt, OWN_REVEAL_LEAD } from './plan';
import { BRINGS_IN_CONTACT, BRINGS_IN_FIGURE, BRINGS_IN_NAME, BRINGS_IN_PLACEHOLDER, ownReadPrompt, type BroughtIn } from './read';
import { givesVerdict, VERDICT_PHRASES } from '@/engine/verdict';
import { LENSES } from '@/engine/variety';
import {
  findOutList, namesRung, ownFeedback, OWN_LINE, OWN_OTHER_HABIT_PROBLEM, OWN_READER_LINE, OWN_RUNG_PROBLEM, OWN_VERDICT_PROBLEM, ownDraftNotePrompt, ownScenarioSlot, ownTextProblem, ownTextRefused, ownVariantPrompt,
} from './stages';
import { FEEDBACK_HEAD } from '@/engine/generate';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { Level, TopicCard } from '@/content/schema';
import type { Provider } from '@/provider/types';
import { OWN_TOPIC_LINE } from '@/ui/copy-batch-5';
import { freshStore, mount, store } from '@/ui/session/session-test-kit';

const s = ownScenario();
const c = withOwn(s);
const card0 = ownContent.habit(s.points[0].habit);
const readOf = (shows: boolean, quote = ''): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [{ shown: shows, quote }], gap: shows ? 'none' : 'missing_idea', touched: [] },
});
const all = (p: ScriptedProvider) => p.calls.map((x) => `${x.system}\n${x.user}`).join('\n');

describe('OWN_LINE', () => {
  test('is the one line of the Global Constraints, re-exported', () => {
    expect(OWN_LINE).toBe("The mentor's questions and reading here were written by an AI model from your text. No expert has reviewed them, and nothing here is legal advice.");
  });
});

describe('the scenario slot', () => {
  test('holds the restated situation and the stated facts, and never the text as sent or an empty ask line', () => {
    const slot = ownScenarioSlot(s);
    expect(slot).toContain(READ.restated);
    for (const f of READ.stated) expect(slot).toContain(f);
    expect(slot).not.toContain(TEXT);
    expect(slot).not.toMatch(/asks:/);
    const { user } = readAnswerPrompt(s, card0, s.points[0], 'An answer.', [], [false]);
    expect(user).toContain(slot);
    expect(user).not.toMatch(/\(\) asks:/);
  });

  test('a reserve leaves room for what a prompt adds', () => {
    const long = ownScenario('guided', { own: { ...s.own!, restated: 'w '.repeat(450).trim(), stated: Array.from({ length: 8 }, () => 'f '.repeat(150).trim()) } });
    const slot = ownScenarioSlot(long, 3000);
    expect(slot.length).toBeLessThanOrEqual(1500 * 3 - 3000);
  });
});

describe('Analyze', () => {
  test('the reader is told to judge the habit and not the law', () => {
    expect(OWN_READER_LINE).toBe('Judge whether the answer shows the habit. Do not judge whether it is right on the law.');
    const { system } = readAnswerPrompt(s, card0, s.points[0], 'An answer.', [], [false]);
    expect(system).toContain(OWN_READER_LINE);
    expect(system).toContain(OWN_RULES);
    // A seed's reader is not.
    const seed = ownContent.scenario('friday-signature');
    const seedPrompt = readAnswerPrompt(seed, ownContent.habit(seed.points[0].habit), seed.points[0], 'An answer.', [], [false, false, false]);
    expect(seedPrompt.system).not.toContain(OWN_READER_LINE);
    expect(seedPrompt.system).not.toContain(OWN_RULES);
  });

  test('the acknowledgement, the follow-up and the narrative carry the rules when given them, and only then', () => {
    expect(acknowledgePrompt(card0, 'q', 'An answer.', undefined, undefined, OWN_RULES).system).toContain(OWN_RULES);
    expect(acknowledgePrompt(card0, 'q', 'An answer.').system).not.toContain(OWN_RULES);
    const ask = { s, card: card0, point: s.points[0], say: 'nudge' as const, line: 'A line.', gap: 'none' as const, answer: 'An answer.', recent: [], level: s.level };
    const f = followUpPrompt(ask);
    expect(f.system).toContain(OWN_RULES);
    expect(f.user).toContain(ownScenarioSlot(s));
    expect(sessionNarrativePrompt([], OWN_RULES).system).toContain(OWN_RULES);
    expect(sessionNarrativePrompt([]).system).not.toContain(OWN_RULES);
  });

  test("a reveal in an own session is the lead line and the card's reasoning, and nothing a model wrote", async () => {
    // A stored point whose reveal says something else (an imported file, a model) is never said.
    const meddled = ownScenario('guided', { points: s.points.map((p) => ({ ...p, reveal: 'The model says the customer can leave for free.' })) });
    const mc = withOwn(meddled);
    const at = ownAt('analyse', meddled);
    const shown = pressHelp(at, mc, 'show', 9);
    const said = shown.points[0].turns.at(-1)!;
    expect(said.kind).toBe('reveal');
    expect(said.text).toBe(`${OWN_REVEAL_LEAD}\n\n${criterionOf(0, meddled).reasoning}`);
    expect(said.worded).toBeUndefined();
    // After two follow-ups the reveal is the same, and no model is asked to word it.
    const p = new ScriptedProvider([readOf(false), { purpose: 'follow_up', reply: 'What would change your answer?' }, readOf(false), { purpose: 'follow_up', reply: 'Who would know?' }, readOf(false)]);
    let st = at;
    for (const answer of ['No idea.', 'Still unsure.', 'Maybe the sales lead.']) st = (await submitAnswer(st, mc, answer, p, 10, undefined, undefined, undefined, V)).state;
    const last = st.points[0].turns.at(-1)!;
    expect(last).toEqual({ role: 'mentor', kind: 'reveal', text: `${OWN_REVEAL_LEAD}\n\n${criterionOf(0, meddled).reasoning}` });
    expect(all(p)).not.toContain('The model says the customer can leave');
  });
});

describe('the device check on model text (ruling T26-c)', () => {
  test.each([
    ['a name', 'Has Priya Raman agreed to that?', true],
    ['a contact detail', 'Should you write to dana@globex.example first?', true],
    ['a number', 'What do the 45 accounts need from you?', true],
    ['a date', 'What has to happen before Friday?', true],
    ['"wrong"', 'What makes that the wrong place to start?', true],
    ['"incorrect"', 'Is the incorrect fee the issue?', true],
    ['nothing new', 'What does the customer need before the quarter closes?', false],
  ])('%s that neither the text nor the learner gives is refused: %s', (_, text, refused) => {
    expect(ownTextRefused(text, s, ['My answer.'], V)).toBe(refused);
  });

  test('a module graph entered at own/read still gives the check its reasons (R1: nothing from own/read is read at load)', async () => {
    vi.resetModules();
    const read = await import('@/engine/own/read');
    const stages = await import('@/engine/own/stages');
    expect(stages.ownTextProblem('Has Priya Raman agreed to that?', s, ['My answer.'], V)).toBe(read.BRINGS_IN_NAME);
    expect(stages.ownTextProblem('What do the 45 accounts need from you?', s, ['My answer.'], V)).toBe(read.BRINGS_IN_FIGURE);
    expect(stages.ownTextProblem('Should you write to dana@globex.example first?', s, ['My answer.'], V)).toBe(read.BRINGS_IN_CONTACT);
  });

  test('own/stages loads while own/read has not finished loading (R1): no value of own/read is read at load', async () => {
    // A cycle that reaches own/stages before own/read has run leaves own/read's values unset. Stand in for that: every
    // value of own/read throws until it is marked loaded, and own/stages is loaded before then. OWN_RULES is left
    // readable: own/plan, which own/stages re-exports a line from, builds its role from it at load (not this item).
    vi.resetModules();
    const state = { loaded: false };
    vi.doMock('@/engine/own/read', async (original) => {
      const real = (await original()) as Record<string, unknown>;
      const partial: Record<string, unknown> = {};
      for (const key of Object.keys(real)) {
        Object.defineProperty(partial, key, {
          enumerable: true,
          get: () => {
            if (!state.loaded && key !== 'OWN_RULES') throw new ReferenceError(`own/read's ${key} was read before own/read finished loading`);
            return real[key];
          },
        });
      }
      return partial;
    });
    try {
      const stages = await import('@/engine/own/stages');
      state.loaded = true;
      const read = await import('@/engine/own/read');
      expect(stages.ownTextProblem('Has Priya Raman agreed to that?', s, ['My answer.'], V)).toBe(read.BRINGS_IN_NAME);
      expect(stages.ownTextProblem('What has to happen before Friday?', s, ['My answer.'], V)).toBe(read.BRINGS_IN_FIGURE);
    } finally {
      vi.doUnmock('@/engine/own/read');
      vi.resetModules();
    }
  });

  test("the learner's own words in the exchange may be used, and with no vocabulary nothing is accepted", () => {
    expect(ownTextRefused('Has Priya Raman agreed to that?', s, ['Priya Raman signed it.'], V)).toBe(false);
    expect(ownTextRefused('What do the 45 accounts need?', s, ['There are 45 accounts.'], V)).toBe(false);
    expect(ownTextRefused('What does the customer need?', s, [], null)).toBe(true);
  });

  test("a worded follow-up that brings in a name is asked for again, and after the last ask the card's line is said", async () => {
    const at = ownAt('analyse');
    const bad = { purpose: 'follow_up' as const, reply: 'Has Priya Raman agreed to that?' };
    const p = new ScriptedProvider([readOf(false), ...Array.from({ length: MAX_REASKS + 1 }, () => bad)]);
    const r = await submitAnswer(at, c, 'We could let them go.', p, 10, undefined, undefined, undefined, V);
    expect(p.calls.map((x) => x.purpose)).toEqual(['read_answer', ...Array.from({ length: MAX_REASKS + 1 }, () => 'follow_up')]);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: criterionOf(0).nudge });
    // A clean second wording is taken.
    const p2 = new ScriptedProvider([readOf(false), bad, { purpose: 'follow_up', reply: 'Who else would feel this exit?' }]);
    const r2 = await submitAnswer(at, c, 'We could let them go.', p2, 10, undefined, undefined, undefined, V);
    expect(r2.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: 'Who else would feel this exit?', worded: true });
  });

  test("with no vocabulary to check against, no follow-up is worded and no call is made for one", async () => {
    const p = new ScriptedProvider([readOf(false), { purpose: 'follow_up', reply: 'Who else would feel this exit?' }]);
    const r = await submitAnswer(ownAt('analyse'), c, 'We could let them go.', p, 10, undefined, undefined, undefined, null);
    expect(p.calls.map((x) => x.purpose)).toEqual(['read_answer']);
    expect(r.state.points[0].turns.at(-1)!.text).toBe(criterionOf(0).nudge);
  });

  test("a seed's follow-up is not checked this way and asked once, as before", async () => {
    const seed = ownContent.scenario('friday-signature');
    const ask = { s: seed, card: ownContent.habit(seed.points[0].habit), point: seed.points[0], say: 'nudge' as const, line: 'Card line.', gap: 'none' as const, answer: 'x', recent: [], level: 'guided' as const };
    const p = new ScriptedProvider([{ purpose: 'follow_up', reply: 'Has Priya Raman agreed to that?' }]);
    expect(await wordFollowUp(p, ask, [false, false, false])).toEqual({ text: 'Has Priya Raman agreed to that?', worded: true });
    expect(p.calls).toHaveLength(1);
  });
});

describe('the acknowledgement of an own session (ruling T26-c, extended)', () => {
  const hit = readOf(true, 'Support and finance carry');
  const ANSWER = 'Support and finance carry the cost after the exit.';

  test('is not streamed: the whole text is received, checked, and kept', async () => {
    const p = new ScriptedProvider([hit, { purpose: 'acknowledge', reply: 'You named support and finance as the ones who carry it.' }]);
    const streamed: string[] = [];
    const r = await submitAnswer(ownAt('analyse'), c, ANSWER, p, 10, (d) => streamed.push(d), undefined, undefined, V);
    expect(streamed).toEqual([]);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: 'You named support and finance as the ones who carry it.' });
  });

  test('one that brings in a name, or says "wrong", is asked for again, and after the last ask the fallback is shown', async () => {
    const bad = [
      { purpose: 'acknowledge' as const, reply: 'Priya Raman would agree with support and finance.' },
      { purpose: 'acknowledge' as const, reply: 'Nothing here is wrong: support and finance carry it.' },
      { purpose: 'acknowledge' as const, reply: 'Priya Raman would agree.' },
    ];
    const p = new ScriptedProvider([hit, ...bad]);
    const r = await submitAnswer(ownAt('analyse'), c, ANSWER, p, 10, undefined, undefined, undefined, V);
    expect(p.calls.map((x) => x.purpose)).toEqual(['read_answer', 'acknowledge', 'acknowledge', 'acknowledge']);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'acknowledge', text: 'This is where it showed: "Support and finance carry".' });
    expect(r.state.points[0].read!.reason).toBeNull();
    // A clean second one is taken.
    const p2 = new ScriptedProvider([hit, bad[0], { purpose: 'acknowledge', reply: 'You named support and finance.' }]);
    const r2 = await submitAnswer(ownAt('analyse'), c, ANSWER, p2, 10, undefined, undefined, undefined, V);
    expect(r2.state.points[0].turns.at(-1)!.text).toBe('You named support and finance.');
  });

  test('a name the learner wrote in the answer may be used; with no vocabulary no acknowledgement is asked for', async () => {
    const p = new ScriptedProvider([readOf(true, 'Priya Raman in support'), { purpose: 'acknowledge', reply: 'You named Priya Raman as the one who carries it.' }]);
    const r = await submitAnswer(ownAt('analyse'), c, 'Priya Raman in support carries it.', p, 10, undefined, undefined, undefined, V);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('You named Priya Raman as the one who carries it.');
    const none = new ScriptedProvider([hit, { purpose: 'acknowledge', reply: 'You named support and finance.' }]);
    const r2 = await submitAnswer(ownAt('analyse'), c, ANSWER, none, 10, undefined, undefined, undefined, null);
    expect(none.calls.map((x) => x.purpose)).toEqual(['read_answer']);
    expect(r2.state.points[0].turns.at(-1)!.text).toBe('This is where it showed: "Support and finance carry".');
  });

  test('a failed acknowledgement call makes no second call, and the fallback says where it showed', async () => {
    const p = new ScriptedProvider([hit, { purpose: 'acknowledge', reply: { fail: 'network' } }, { purpose: 'acknowledge', reply: 'You named support.' }]);
    const r = await submitAnswer(ownAt('analyse'), c, ANSWER, p, 10, undefined, undefined, undefined, V);
    expect(p.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(1);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('This is where it showed: "Support and finance carry".');
  });

  test('with no quote short enough to show, the fallback is "It showed in your answer."', async () => {
    const long = `Support and finance carry ${'the cost of it '.repeat(30)}after the exit.`;
    const p = new ScriptedProvider([{ purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: long }], gap: 'none', touched: [] } }, { purpose: 'acknowledge', reply: { fail: 'network' } }]);
    const r = await submitAnswer(ownAt('analyse'), c, long, p, 10, undefined, undefined, undefined, V);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('It showed in your answer.');
  });

  test("a seed's fallback is unchanged", async () => {
    const seed = ownContent.scenario('friday-signature');
    const st = openPoint(toAnalyse(startSession(seed, 'guided', 1, 'x'), 2), ownContent, 3);
    const p = new ScriptedProvider([
      { purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: 'Support takes the first' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'competent' } },
      { purpose: 'acknowledge', reply: { fail: 'network' } },
    ]);
    const r = await submitAnswer(st, ownContent, 'Support takes the first call.', p, 10);
    // A seed's crediting acknowledgement carries the device's sentence naming the card (Task 11).
    expect(r.state.points[0].turns.at(-1)!.text).toBe(`You have it: "Support takes the first call." ${habitAtWork(ownContent.habit(seed.points[0].habit).name)}`);
  });

  test("a seed's acknowledgement still streams and is asked for once", async () => {
    const seed = ownContent.scenario('friday-signature');
    const st = openPoint(toAnalyse(startSession(seed, 'guided', 1, 'x'), 2), ownContent, 3);
    const p = new ScriptedProvider([
      { purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: 'Support takes the first' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'competent' } },
      { purpose: 'acknowledge', reply: 'Priya Raman would agree.' },
    ]);
    const streamed: string[] = [];
    const r = await submitAnswer(st, ownContent, 'Support takes the first call.', p, 10, (d) => streamed.push(d));
    expect(streamed.join('')).toBe('Priya Raman would agree.');
    expect(p.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(1);
    expect(r.state.points[0].turns.at(-1)!.text).toBe(`Priya Raman would agree. ${habitAtWork(ownContent.habit(seed.points[0].habit).name)}`);
  });
});

describe('verdict phrases (ruling T26-m)', () => {
  const VERDICTS = [
    'you are right', "you're right", 'you are correct', "you're correct", 'that is right', "that's right", 'that is correct',
    "that's correct", 'exactly right', 'spot on', 'good point', 'great point', 'well done', 'good answer', 'great answer',
    // Ruling P-8: an opening judgement of the answer as a whole.
    'this is strong', 'that is strong', "that's strong", 'strong answer', 'strong work', 'strong reply', 'strong draft', 'good work',
    'great work', 'nice work', 'excellent work', 'excellent answer',
    // Task 13: five more judgements of the reply as a whole.
    'this is very strong', 'this is excellent', 'your reply is strong', 'this is a strong start', 'this is strong enough to send',
  ];
  test('the list is the one the engine keeps, for both kinds of session', () => {
    expect([...VERDICT_PHRASES]).toEqual(VERDICTS);
  });
  test.each(VERDICTS)('"%s" is refused, in any case', (phrase) => {
    expect(ownTextRefused(`Support and finance: ${phrase}.`, s, [], V)).toBe(true);
    expect(ownTextRefused(`${phrase.toUpperCase()}. About support and finance.`, s, [], V)).toBe(true);
  });
  test('a typographic apostrophe and a line break inside a phrase are the phrase', () => {
    expect(ownTextRefused('You’re right about support and finance.', s, [], V)).toBe(true);
    expect(ownTextRefused('That’s correct about support and finance.', s, [], V)).toBe(true);
    expect(ownTextRefused('You are\nright about support and finance.', s, [], V)).toBe(true);
    expect(ownTextRefused('Well\r\ndone on support and finance.', s, [], V)).toBe(true);
  });
  test.each([
    'Does the agreement give the right to audit?',
    'The customer asks the vendor to correct the record.',
    // Ordinary legal prose (ruling T26-n).
    'Support and finance need to apply the clause correctly.',
    'Whether the summary accurately reflects what support and finance were told.',
    'Support and finance may call the summary inaccurate.',
    'Support and finance want an accurate summary.',
    // Ruling P-8: the bare word is prose.
    'The order form has a strong indemnity, and support and finance rely on it.',
    'Your strongest point of leverage is the renewal date, for support and finance.',
    'Support and finance made a strong case for the cap.',
  ])('not a verdict: %s', (text) => {
    expect(ownTextRefused(text, s, [], V)).toBe(false);
  });
  test('the list never reaches a prompt: no phrase of it in any own prompt', () => {
    const ask = { s, card: card0, point: s.points[0], say: 'nudge' as const, line: 'A line.', gap: 'none' as const, answer: 'An answer.', recent: [], level: s.level };
    const prompts = [
      ownDraftNotePrompt(s, 'A draft.', [], 'client'),
      ownVariantPrompt(s, 'A reply.', { questions: ['Who pays?'], habits: [card0.name] }),
      readAnswerPrompt(s, card0, s.points[0], 'An answer.', [], [false]),
      acknowledgePrompt(card0, 'q', 'An answer.', undefined, undefined, OWN_RULES),
      followUpPrompt(ask),
      followUpPrompt({ ...ask, say: 'smaller' }),
      sessionNarrativePrompt([], OWN_RULES),
      ownReadPrompt(TEXT, []),
      ownPlanPrompt(READ, TARGETS, [...LENSES].slice(0, TARGETS.length), ownContent),
    ].map((x) => `${x.system}\n${x.user}`);
    expect(prompts).toHaveLength(9);
    for (const prompt of prompts) {
      expect(prompt).toContain(OWN_RULES);
      // givesVerdict matches every phrase of the list (pinned above), with either apostrophe and any spacing.
      expect(givesVerdict(prompt)).toBe(false);
    }
  });
  test('an acknowledgement and a follow-up that give a verdict are asked for again', async () => {
    const p = new ScriptedProvider([
      readOf(true, 'Support and finance carry'),
      { purpose: 'acknowledge', reply: 'Spot on: you named support and finance.' },
      { purpose: 'acknowledge', reply: 'You named support and finance.' },
    ]);
    const r = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
    expect(p.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(2);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('You named support and finance.');
    const f = new ScriptedProvider([readOf(false), { purpose: 'follow_up', reply: 'Good point, but who else would feel this exit?' }, { purpose: 'follow_up', reply: 'Who else would feel this exit?' }]);
    const r2 = await submitAnswer(ownAt('analyse'), c, 'We could let them go.', f, 10, undefined, undefined, undefined, V);
    expect(r2.state.points[0].turns.at(-1)!.text).toBe('Who else would feel this exit?');
  });
});

describe('a re-ask says what was refused, in plain words, quoting nothing the model wrote (B2)', () => {
  /** The feedback block the second and later asks carry, and that the first does not. */
  const NAME_LINE = `${FEEDBACK_HEAD}\n- ${BRINGS_IN_NAME}`;
  const VERDICT_LINE = `${FEEDBACK_HEAD}\n- ${OWN_VERDICT_PROBLEM}`;
  const told = (call: { user: string }) => call.user;

  test('the margin note', async () => {
    const p = new ScriptedProvider([
      { purpose: 'draft_note', reply: { note: 'Priya Raman would want the fee named.' } },
      { purpose: 'draft_note', reply: { note: 'Well done: the draft is clear.' } },
      { purpose: 'draft_note', reply: { note: 'The draft opens with what support and finance carry.' } },
    ]);
    const r = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', p, 10, undefined, V);
    expect(r.state.notes).toEqual(['The draft opens with what support and finance carry.']);
    expect(told(p.calls[0])).not.toContain(FEEDBACK_HEAD);
    expect(told(p.calls[1])).toContain(NAME_LINE);
    expect(told(p.calls[2])).toContain(VERDICT_LINE);
    expect(told(p.calls[2])).not.toContain(BRINGS_IN_NAME);
    for (const c of p.calls) expect(`${c.system}\n${c.user}`).not.toMatch(/Priya|Well done/);
  });

  test("the hypothetical's note", async () => {
    const p = new ScriptedProvider([
      { purpose: 'variant', reply: { note: 'Priya Raman would see this differently.' } },
      { purpose: 'variant', reply: { note: 'The change bears on who else is affected.' } },
    ]);
    const r = await answerOwnVariant(ownAt('reflect'), s, 'A reply.', p, 10, undefined, V, []);
    expect(r.state.variantNote).toBe('The change bears on who else is affected.');
    expect(told(p.calls[0])).not.toContain(FEEDBACK_HEAD);
    expect(told(p.calls[1])).toContain(NAME_LINE);
    expect(told(p.calls[1])).not.toContain('Priya');
  });

  test('the acknowledgement and the follow-up', async () => {
    const p = new ScriptedProvider([
      readOf(true, 'Support and finance carry'),
      { purpose: 'acknowledge', reply: 'Spot on: you named support and finance.' },
      { purpose: 'acknowledge', reply: 'Priya Raman named support and finance.' },
      { purpose: 'acknowledge', reply: 'You named support and finance.' },
    ]);
    const r = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('You named support and finance.');
    const acks = p.calls.filter((x) => x.purpose === 'acknowledge');
    expect(told(acks[0])).not.toContain(FEEDBACK_HEAD);
    expect(told(acks[1])).toContain(VERDICT_LINE);
    expect(told(acks[2])).toContain(NAME_LINE);
    for (const a of acks) expect(told(a)).not.toMatch(/Spot on|Priya/);
    const f = new ScriptedProvider([readOf(false), { purpose: 'follow_up', reply: 'Good point, but who else would feel this exit?' }, { purpose: 'follow_up', reply: 'Who else would feel this exit?' }]);
    await submitAnswer(ownAt('analyse'), c, 'We could let them go.', f, 10, undefined, undefined, undefined, V);
    const ups = f.calls.filter((x) => x.purpose === 'follow_up');
    expect(told(ups[0])).not.toContain(FEEDBACK_HEAD);
    expect(told(ups[1])).toContain(VERDICT_LINE);
    expect(told(ups[1])).not.toContain('Good point');
  });
});

describe('the own acknowledgement is checked against every answer on the point, and names its own habit or none (B9)', () => {
  test('a name the learner typed in an earlier answer on the point may be used', async () => {
    const p = new ScriptedProvider([
      readOf(false),
      { purpose: 'follow_up', reply: { fail: 'network' } },
      readOf(true, 'Support and finance carry'),
      { purpose: 'acknowledge', reply: 'You named support and finance, as Orla Quinn would.' },
    ]);
    const first = await submitAnswer(ownAt('analyse'), c, 'Orla Quinn would decide this.', p, 10, undefined, undefined, undefined, V);
    const r = await submitAnswer(first.state, c, 'Support and finance carry the cost after the exit.', p, 11, undefined, undefined, undefined, V);
    expect(p.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(1);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('You named support and finance, as Orla Quinn would.');
  });

  test("an acknowledgement that speaks of a habit names this point's habit or none", async () => {
    const other = ownContent.habit(s.points[1].habit).name;
    const p = new ScriptedProvider([
      readOf(true, 'Support and finance carry'),
      { purpose: 'acknowledge', reply: `That shows the habit ${other}.` },
      { purpose: 'acknowledge', reply: `That shows the habit ${card0.name}.` },
    ]);
    const r = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
    const acks = p.calls.filter((x) => x.purpose === 'acknowledge');
    expect(acks).toHaveLength(2);
    expect(acks[1].user).toContain(`${FEEDBACK_HEAD}\n- ${OWN_OTHER_HABIT_PROBLEM}`);
    expect(r.state.points[0].turns.at(-1)!.text).toBe(`That shows the habit ${card0.name}.`);
    // Naming no habit is fine.
    const q = new ScriptedProvider([readOf(true, 'Support and finance carry'), { purpose: 'acknowledge', reply: 'You named support and finance.' }]);
    await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', q, 10, undefined, undefined, undefined, V);
    expect(q.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(1);
  });
});

describe('Advise', () => {
  const asked: SessionState['asked'] = [
    { question: 'Who signed the order form?', fact: null, reply: 'The sales lead did.' },
    { question: 'When does the quarter close?', fact: null, reply: '', findOut: true },
  ];

  test('the margin note is asked about structure, clarity, audience and use of what was found, and told not to judge the legal position', () => {
    const { system, user } = ownDraftNotePrompt(s, 'Short answer: not yet.', asked, 'supervising lawyer');
    expect(system).toContain(OWN_RULES);
    expect(system).toMatch(/structure/);
    expect(system).toMatch(/clear/);
    expect(system).toContain('a supervising lawyer');
    expect(system).toMatch(/what the learner said they know/);
    expect(system).toMatch(/Do not judge the legal position/);
    expect(user).toContain(ownScenarioSlot(s, 0).split('\n')[1]);
    // What they know is sent with its question; a question marked to find out is not.
    expect(user).toContain('Who signed the order form?');
    expect(user).toContain('The sales lead did.');
    expect(user).not.toContain('When does the quarter close?');
    expect(user).toContain('Short answer: not yet.');
  });

  test('the note uses the audience the learner chose, and the reading\'s guess until then (ruling T26-b)', async () => {
    const at = ownAt('advise');
    const note = { purpose: 'draft_note' as const, reply: { note: 'The draft opens with the ask, which suits a colleague.' } };
    const guessed = new ScriptedProvider([note]);
    const r = await submitDraft({ ...at, asked }, s, 'Short answer: not yet.', guessed, 10, undefined, V);
    expect(guessed.calls[0].system).toContain('a business colleague');
    expect(r.state.audience).toBe('business colleague');
    const chosen = new ScriptedProvider([note]);
    await submitDraft({ ...at, asked, audience: 'client' }, s, 'Short answer: not yet.', chosen, 10, undefined, V);
    expect(chosen.calls[0].system).toContain('a client');
    expect(chosen.calls[0].system).not.toContain('business colleague');
  });

  test('a note that brings in a name is asked for again, and after the last ask the draft is kept and the mentor could not assess', async () => {
    const bad = { purpose: 'draft_note' as const, reply: { note: 'Priya Raman would want the fee named.' } };
    const p = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => bad));
    const r = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', p, 10, undefined, V);
    expect(p.calls).toHaveLength(MAX_REASKS + 1);
    expect(r).toMatchObject({ couldNotAssess: true });
    expect(r.state.draft).toBe('Short answer: not yet.');
    expect(r.state.notes).toEqual([]);
    // A name the draft holds may be used.
    const p2 = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'Priya Raman would want the fee named.' } }]);
    const r2 = await submitDraft(ownAt('advise'), s, 'Priya Raman asked for this.', p2, 10, undefined, V);
    expect(r2.state.notes).toEqual(['Priya Raman would want the fee named.']);
  });

  test("a note that repeats a name the learner's text holds is accepted, and one that brings in another is refused", async () => {
    const reason: Record<Exclude<BroughtIn, null>, string> = {
      name: BRINGS_IN_NAME, number: BRINGS_IN_FIGURE, date: BRINGS_IN_FIGURE, contact: BRINGS_IN_CONTACT, placeholder: BRINGS_IN_PLACEHOLDER,
    };
    for (const { text, repeats, bringsIn } of RAW_TEXTS) {
      // The scenario holds the text as typed, as the notice sent it: names, a company, an amount and a date, unreplaced.
      const raw = assembleOwn({ text: asConfirmed(text), read: READ, targets: TARGETS, plan: PLAN, id: 'raw', level: 'guided', model: 'scripted', content: ownContent });
      expect(raw.own!.text).toBe(text);
      for (const line of repeats) expect([line, ownTextProblem(line, raw, [], V)]).toEqual([line, null]);
      for (const [line, kind] of bringsIn) expect([line, ownTextProblem(line, raw, [], V)]).toEqual([line, reason[kind]]);
      // Through the margin note itself: one that repeats the text's names is shown; one that brings in another is asked again.
      const at = ownAt('advise', raw);
      const kept = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: repeats[0] } }]);
      expect((await submitDraft(at, raw, 'Short answer: not yet.', kept, 10, undefined, V)).state.notes).toEqual([repeats[0]]);
      const other = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: bringsIn[0][0] } }, { purpose: 'draft_note', reply: { note: repeats[0] } }]);
      expect((await submitDraft(at, raw, 'Short answer: not yet.', other, 10, undefined, V)).state.notes).toEqual([repeats[0]]);
      expect(other.calls).toHaveLength(2);
      expect(other.calls[1].user.split(FEEDBACK_HEAD)[1]).toContain(BRINGS_IN_NAME);
    }
  });
});

describe('Reflect', () => {
  test('the find-out list is the questions marked to find out, in order', () => {
    const st: SessionState = {
      ...ownAt('reflect'),
      asked: [
        { question: 'Q1?', fact: null, reply: '', findOut: true },
        { question: 'Q2?', fact: null, reply: 'Known.' },
        { question: 'Q3?', fact: null, reply: '', findOut: true },
      ],
    };
    expect(findOutList(st)).toEqual(['Q1?', 'Q3?']);
  });

  test("the hypothetical's note is asked which questions and habits the change bears on, and for no conclusion about the matter", () => {
    const { system, user } = ownVariantPrompt(s, 'I would ask about the new vendor.', { questions: ['Who signed the order form?'], habits: ['Who else is affected'] });
    expect(system).toContain(OWN_RULES);
    expect(system).toMatch(/which of the learner's questions and which of the habits/);
    expect(system).toMatch(/Give no conclusion about the matter/);
    expect(system).not.toMatch(/answer key/);
    expect(user).toContain(READ.hypothetical);
    expect(user).toContain('Who signed the order form?');
    expect(user).toContain('Who else is affected');
    expect(user).toContain('I would ask about the new vendor.');
    expect(`${system}\n${user}`).not.toMatch(/still holds|no longer holds/);
  });

  test("a note that cannot be had keeps the learner's reply and stores no note; a refused one is asked for again first", async () => {
    const at = ownAt('reflect');
    const bad = { purpose: 'variant' as const, reply: { note: 'Priya Raman would see this differently.' } };
    const p = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => bad));
    const r = await answerOwnVariant(at, s, 'I would ask about the new vendor.', p, 10, undefined, V, []);
    expect(p.calls).toHaveLength(MAX_REASKS + 1);
    expect(r.state).toMatchObject({ variantReply: 'I would ask about the new vendor.', variantNote: null });
    // Still refused: no usable note, told as could-not-assess (ruling R-M2-3, I1), and no failure.
    expect(r.couldNotAssess).toBe(true);
    expect(r).not.toHaveProperty('failure');
    // A reply that cannot be read at all: the same.
    const junk = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'variant' as const, reply: { nonsense: true } })));
    const rj = await answerOwnVariant(at, s, 'A reply.', junk, 10, undefined, V, []);
    expect(rj).toMatchObject({ state: { variantReply: 'A reply.', variantNote: null }, couldNotAssess: true });
    expect(rj).not.toHaveProperty('failure');
    // With no vocabulary nothing is sent, and nothing is told: no model reply was had to judge.
    const none = new ScriptedProvider([]);
    const rn = await answerOwnVariant(at, s, 'A reply.', none, 10, undefined, null, []);
    expect(none.calls).toHaveLength(0);
    expect(rn).not.toHaveProperty('couldNotAssess');
    // One more try, on the kept reply.
    const p2 = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'The change bears on who else is affected.' } }]);
    const r2 = await answerOwnVariant(r.state, s, '', p2, 11, undefined, V, []);
    expect(r2.state).toMatchObject({ variantReply: 'I would ask about the new vendor.', variantNote: 'The change bears on who else is affected.' });
    expect(p2.calls[0].user).toContain('I would ask about the new vendor.');
    // A failed call keeps the reply too.
    const p3 = new ScriptedProvider([{ purpose: 'variant', reply: { fail: 'network' } }]);
    const r3 = await answerOwnVariant(at, s, 'A reply.', p3, 12, undefined, V, []);
    expect(r3).toMatchObject({ state: { variantReply: 'A reply.', variantNote: null }, failure: 'network' });
    expect(r3).not.toHaveProperty('couldNotAssess');
  });

  test('the note asks nothing (ruling P-7): the prompt says so, a closing question is taken off, a note that is only one is refused', async () => {
    const system = ownVariantPrompt(s, 'A reply.').system;
    expect(system).toContain(NO_QUESTION_HERE);
    // Said once: the older "Do not ask a question." beside it is gone.
    expect(system).not.toContain('Do not ask a question.');
    expect(system.split(NO_QUESTION_HERE)).toHaveLength(2);
    const at = ownAt('reflect');
    const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'The change bears on who else is affected. One question: which would you raise first, and why?' } }]);
    const r = await answerOwnVariant(at, s, 'A reply.', p, 10, undefined, V, []);
    expect(r.state.variantNote).toBe('The change bears on who else is affected.');
    expect(p.calls).toHaveLength(1);
    const only = { purpose: 'variant' as const, reply: { note: 'Which would you raise first?' } };
    const q = new ScriptedProvider([only, { purpose: 'variant', reply: { note: 'The change bears on who else is affected.' } }]);
    const r2 = await answerOwnVariant(at, s, 'A reply.', q, 10, undefined, V, []);
    expect(q.calls[1].user).toContain(ASKS_PROBLEM);
    expect(r2.state.variantNote).toBe('The change bears on who else is affected.');
    const never = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => only));
    expect((await answerOwnVariant(at, s, 'A reply.', never, 10, undefined, V, [])).state).toMatchObject({ variantReply: 'A reply.', variantNote: null });
  });

  test('the own draft-note prompt says not to open with a judgement of the answer, and the changed-fact prompt forbids judging the reply (ruling P-8)', () => {
    expect(ownDraftNotePrompt(s, 'A draft.', [], 'client').system).toContain(NO_OPENING_VERDICT);
    // The changed-fact prompt already says "Do not judge the reply", so the line is left out of it: it could be read against that one.
    expect(ownVariantPrompt(s, 'A reply.').system).toMatch(/Do not judge the reply/);
    expect(ownVariantPrompt(s, 'A reply.').system).not.toContain(NO_OPENING_VERDICT);
    expect(ownDraftNotePrompt(s, 'd'.repeat(1500), [{ question: 'q'.repeat(300), fact: null, reply: 'a'.repeat(500) }], 'supervising lawyer').system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
  });

  test('the own changed-fact prompt stays inside the role room with the line in', () => {
    expect(ownVariantPrompt(s, 'r'.repeat(1500), { questions: ['q'.repeat(300)], habits: ['h'.repeat(100)] }).system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
  });

  test('the Advise margin note may end in a question: the learner can revise the draft after it', async () => {
    expect(ownDraftNotePrompt(s, 'A draft.', [], 'client').system).not.toContain(NO_QUESTION_HERE);
    expect(draftNotePrompt(s, 'A draft.', []).system).not.toContain(NO_QUESTION_HERE);
    const note = 'The draft opens with the ask. Which of your known facts would you lead with?';
    const own = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', new ScriptedProvider([{ purpose: 'draft_note', reply: { note } }]), 10, undefined, V);
    expect(own.state.notes).toEqual([note]);
  });

  test("a cancelled note keeps the learner's reply too, with no note (R8)", async () => {
    const ctrl = new AbortController();
    const p = new ScriptedProvider([{ purpose: 'variant', reply: { hang: true } }]);
    const pending = answerOwnVariant(ownAt('reflect'), s, 'A reply.', p, 12, ctrl.signal, V, []);
    ctrl.abort();
    expect((await pending).state).toMatchObject({ variantReply: 'A reply.', variantNote: null, updatedAt: 12 });
  });

  describe('the notes are checked against what the learner was shown (C2)', () => {
    // The mentor's restatement, a stated fact and the hypothetical each bring a name, a figure or a date the text as
    // sent does not hold.
    const shown = ownScenario('guided', {
      own: {
        ...s.own!,
        restated: `${s.own!.restated} Orla Quinn in finance owns the forecast.`,
        stated: [...s.own!.stated, 'The notice period is 90 days.'],
        hypothetical: 'Brightwell offers 40,000 to leave by 1 June.',
      },
    });
    const asNote = (note: string) => ({ note });
    test.each([
      ['a name in the restatement', 'Orla Quinn would live with the forecast after the exit.'],
      ['a figure in a stated fact', 'The 90 days of notice bear on who else is affected.'],
    ])('a note that repeats %s is shown, in Reflect and in Advise', async (_n, note) => {
      const v = new ScriptedProvider([{ purpose: 'variant', reply: asNote(note) }]);
      expect((await answerOwnVariant(ownAt('reflect', shown), shown, 'A reply.', v, 10, undefined, V, [])).state.variantNote).toBe(note);
      expect(v.calls).toHaveLength(1);
      const d = new ScriptedProvider([{ purpose: 'draft_note', reply: asNote(note) }]);
      expect((await submitDraft(ownAt('advise', shown), shown, 'Short answer: not yet.', d, 10, undefined, V)).state.notes.at(-1)).toBe(note);
      expect(d.calls).toHaveLength(1);
    });
    // The hypothetical is shown only in Reflect: the margin note at Advise is not given it (R6).
    test.each([
      ['the hypothetical\'s name', 'Brightwell would see the exit differently.'],
      ['the hypothetical\'s name and figure', 'If Brightwell pays 40,000, that bears on who else is affected.'],
      ['the hypothetical\'s date', 'Leaving by 1 June bears on who else is affected.'],
    ])('a note that repeats %s is shown in Reflect, and refused in Advise, where the learner has not seen it (R6)', async (_n, note) => {
      const v = new ScriptedProvider([{ purpose: 'variant', reply: asNote(note) }]);
      expect((await answerOwnVariant(ownAt('reflect', shown), shown, 'A reply.', v, 10, undefined, V, [])).state.variantNote).toBe(note);
      expect(v.calls).toHaveLength(1);
      const d = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'draft_note' as const, reply: asNote(note) })));
      expect(await submitDraft(ownAt('advise', shown), shown, 'Short answer: not yet.', d, 10, undefined, V)).toMatchObject({ couldNotAssess: true });
      expect(d.calls).toHaveLength(MAX_REASKS + 1);
    });
    test.each([
      ['a name nobody gave', 'Priya Raman would see this differently.'],
      ['a figure nobody gave', 'If they pay 55,000, who else is affected?'],
    ])('a note that brings in %s is still refused', async (_n, note) => {
      const v = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'variant' as const, reply: asNote(note) })));
      expect((await answerOwnVariant(ownAt('reflect', shown), shown, 'A reply.', v, 10, undefined, V, [])).state.variantNote).toBeNull();
      const d = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'draft_note' as const, reply: asNote(note) })));
      expect(await submitDraft(ownAt('advise', shown), shown, 'Short answer: not yet.', d, 10, undefined, V)).toMatchObject({ couldNotAssess: true });
    });
  });

  test("the seed's changed-fact path never runs on an own scenario", async () => {
    const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'n' } }]);
    const at = ownAt('reflect');
    expect((await answerVariant(at, s, 'A reply.', p, 10)).state).toBe(at);
    expect(p.calls).toEqual([]);
  });

  test('the narrative of an own session carries the rules', async () => {
    const st = ownAt('analyse');
    const p = new ScriptedProvider([readOf(true, 'Support takes the first'), { purpose: 'acknowledge', reply: 'You named support.' }]);
    let x = (await submitAnswer(st, c, 'Support takes the first call.', p, 10, undefined, undefined, undefined, V)).state;
    x = { ...x, stage: 'reflect' };
    const n = new ScriptedProvider([{ purpose: 'reflect_narrative', reply: 'Strongest on who lives with the exit.' }]);
    await tellSession(x, c, n, 11, undefined, undefined, V);
    expect(n.calls[0].system).toContain(OWN_RULES);
    expect(n.calls[0].system).toContain('where the answers showed the habit most');
    expect(n.calls[0].system).not.toContain('where the learner was strongest');
  });

  /** An own session at Reflect with point 1 credited on checked words, so a narrative is asked for. */
  async function creditedAtReflect(): Promise<SessionState> {
    const p = new ScriptedProvider([readOf(true, 'Support takes the first'), { purpose: 'acknowledge', reply: 'You named support.' }]);
    const x = (await submitAnswer(ownAt('analyse'), c, 'Support takes the first call.', p, 10, undefined, undefined, undefined, V)).state;
    return { ...x, stage: 'reflect' };
  }

  test("an own session's narrative is not streamed, and each sentence is kept only if the device check accepts it", async () => {
    const x = await creditedAtReflect();
    const habit = card0.name;
    const reply = [
      `The answers showed ${habit} most where the customer's exit came up.`,
      'You are right about the indemnity gap.',
      'Your approach to the cap is wrong.',
      'Priya Raman would sign it.',
      'The fee of 40,000 is the heart of it.',
      'The vendor missed two delivery dates, and that stays open.',
    ].join(' ');
    const n = new ScriptedProvider([{ purpose: 'reflect_narrative', reply }]);
    const streamed: string[] = [];
    const r = await tellSession(x, c, n, 11, (d) => streamed.push(d), undefined, V);
    expect(streamed).toEqual([]);
    expect(r.state.narrative).toBe(`The answers showed ${habit} most where the customer's exit came up. The vendor missed two delivery dates, and that stays open.`);
  });

  test("a point's label and a habit's name are given, as well as the text as sent", async () => {
    const x = await creditedAtReflect();
    const label = s.points[1].notices[0].label;
    const other = ownContent.habit(s.points[2].habit).name;
    const reply = `${label} stays open. ${other} stays open too.`;
    const n = new ScriptedProvider([{ purpose: 'reflect_narrative', reply }]);
    expect((await tellSession(x, c, n, 11, undefined, undefined, V)).state.narrative).toBe(reply);
  });

  test('an own narrative with nothing left is stored as null; with no vocabulary no call is made', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([{ purpose: 'reflect_narrative', reply: 'Well done. Priya Raman agrees.' }]);
    expect((await tellSession(x, c, n, 11, undefined, undefined, V)).state.narrative).toBeNull();
    const none = new ScriptedProvider([{ purpose: 'reflect_narrative', reply: 'Strongest on who lives with the exit.' }]);
    expect((await tellSession(x, c, none, 12, undefined, undefined, null)).state).toMatchObject({ narrative: null, updatedAt: 12 });
    expect((await tellSession(x, c, none, 12)).state).toMatchObject({ narrative: null, updatedAt: 12 });
    expect(none.calls).toEqual([]);
  });
});

describe('no answer key (ruling T26-a)', () => {
  test("the own prompts read no good_points, no variant.why or still_holds, and no fact marked as mattering", () => {
    const keyed = ownScenario('guided', {
      advise: { audience: 'business colleague', good_points: ['KEY-GOOD-POINT'] },
      variant: { changed_fact: 'KEY-CHANGED', still_holds: true, why: 'KEY-WHY' },
    });
    const prompts = [
      ownDraftNotePrompt(keyed, 'A draft.', [], 'client'),
      ownVariantPrompt(keyed, 'A reply.', { questions: [], habits: [] }),
      readAnswerPrompt(keyed, card0, keyed.points[0], 'An answer.', [], [false]),
    ].map((x) => `${x.system}\n${x.user}`).join('\n');
    expect(prompts).not.toMatch(/KEY-|still holds|no longer holds|A good reply would|matters/);
    expect(prompts).toContain(READ.hypothetical);
    // The seed's builders are not what an own session uses: they would carry the key.
    expect(`${draftNotePrompt(keyed, 'A draft.', []).user}`).toContain('KEY-GOOD-POINT');
    expect(`${variantPrompt(keyed, 'A reply.').user}`).toContain('KEY-WHY');
  });
});

describe("the own session's margin note coaches on three things under its own rules", () => {
  const five = 'Yes, we can sign. The cap is the open point. I would offer a higher cap at a stated sum. That protects both sides. Please confirm by Friday.';

  test('it holds the three lines and the long line only for a long draft, and keeps every own-session rule', () => {
    const p = ownDraftNotePrompt(s, five, [], 'client');
    expect(p.system).toContain(ADVISE_COACH_LEAD);
    for (const c of ADVISE_COACHES) expect(p.system).toContain(c);
    expect(p.system.indexOf(NO_OPENING_VERDICT)).toBeLessThan(p.system.indexOf(ADVISE_COACH_LEAD));
    expect(p.system).not.toContain('has run long');
    expect(p.system).toContain(OWN_RULES);
    expect(p.system).toContain('Do not judge the legal position');
    const long = ownDraftNotePrompt(s, `${five} Thanks.`, [], 'client');
    expect(long.system).toContain('The draft runs to 6 sentences. Say plainly that it has run long.');
    for (const c of ADVISE_COACHES) expect(long.system).toContain(c);
    // None of the three asks about whether the advice is right.
    for (const c of ADVISE_COACHES) expect(c).not.toMatch(/\b(right|correct|law|legal|true|sound)\b/i);
  });

  test('it says the note is about the form of the draft, no longer "four things only", and ends the coaching with how the reply is written, never the advice itself', () => {
    const { system } = ownDraftNotePrompt(s, five, [], 'client');
    expect(system).not.toContain('four things only');
    expect(system).toContain('The note is about the form of the draft only:');
    const said = 'These are about how the reply is written, never about the advice itself.';
    expect(system).toContain(said);
    // After the coaching lines, before the own-scenario rules, and the rules are all still there.
    expect(system.indexOf(ADVISE_COACHES[2])).toBeLessThan(system.indexOf(said));
    expect(system.indexOf(said)).toBeLessThan(system.indexOf(OWN_RULES));
    expect(system).toContain('Do not judge the legal position');
    expect(system).toContain(OWN_RULES);
    // The written session's note does not carry it.
    expect(draftNotePrompt(s, five, []).system).not.toContain(said);
  });

  test("the own session's note prompt, pinned byte for byte at a short draft", () => {
    const h = createHash('sha256').update(JSON.stringify(ownDraftNotePrompt(s, five, [], 'client'))).digest('hex').slice(0, 16);
    expect(h).toBe('1a52077160a87a0a');
  });

  test('it stays inside the role room at the longest draft with the longest known facts', () => {
    const max = 'Word. '.repeat(250).slice(0, 1500);
    const asked = [{ question: 'q'.repeat(300), fact: null, reply: 'a'.repeat(500) }];
    for (const fb of [undefined, 'FEEDBACK']) {
      const p = ownDraftNotePrompt(s, max, asked, 'supervising lawyer' as never, fb);
      expect(p.system).toContain('has run long');
      expect(p.system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
    }
  });
});

describe('a note opens with the observation, not with praise, in an own session', () => {
  test('the margin note, the changed-fact note and the acknowledgement are trimmed before the device checks read them', async () => {
    const d = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'I like how you led with the ask, which suits a colleague.' } }]);
    const rd = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', d, 10, undefined, V);
    expect(rd.state.notes).toEqual(['You led with the ask, which suits a colleague.']);
    expect(d.calls).toHaveLength(1);
    const v = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'You correctly noticed who else is affected. Which of them would you ask first?' } }]);
    const rv = await answerOwnVariant(ownAt('reflect'), s, 'A reply.', v, 10, undefined, V, []);
    expect(rv.state.variantNote).toBe('You noticed who else is affected.');
    const hit = readOf(true, 'Support and finance carry');
    const a = new ScriptedProvider([hit, { purpose: 'acknowledge', reply: 'I like how you named support and finance as the ones who carry it.' }]);
    const ra = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', a, 10, undefined, undefined, undefined, V);
    expect(a.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(1);
    expect(ra.state.points[0].turns.at(-1)!.text).toBe('You named support and finance as the ones who carry it.');
  });
});

describe('an own acknowledgement loses one form, once, and the checks read what is stored', () => {
  test('a note carrying two forms loses only the first', async () => {
    const hit = readOf(true, 'Support and finance carry');
    const p = new ScriptedProvider([hit, { purpose: 'acknowledge', reply: 'I like how you correctly identified support and finance as the ones who carry it.' }]);
    const r = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('You correctly identified support and finance as the ones who carry it.');
  });
});

describe("a model's sentence that names a rung is refused in an own session (R3)", () => {
  // Each line names a rung of the ladder; the first four are the brief's.
  const NAMES_A_RUNG = [
    'This reads as Competent.',
    'Your answer is at the Expert level.',
    'That is a novice answer.',
    'It sits at the competent rung.',
    'The answer reads as Novice.',
    'It reads as expert work.',
    'READS AS COMPETENT.',
    'That is Expert-level work.',
    'A Novice-level answer.',
    'The Competent rung is where it lands.',
    'It stands at the Novice end.',
    'That is a competent answer.',
    'That is an expert answer.',
    'You answered as a novice would.',
    'This lands at the expert rung.',
    'The answer is placed at Competent.',
    'This answer sits at Novice.',
    'Competent at most, given the follow-up.',
    'It is Expert at most.',
    'On the call\'s ladder it reaches Novice.',
    'It sits at the top of the ladder, Expert.',
    'The Competent level.',
    "The call without its reason: Novice on the call's ladder at most.",
    'That reads as\nCompetent.',
    'I would put this at Competent.',
    'That is Novice-grade work.',
    'Expert tier.',
    'Between Novice and Competent.',
    'Closer to Expert than Competent.',
    'Your answer is Novice.',
    'This answer is competent.',
    'The reply looks competent.',
    'You are a novice.',
    'Your answer is Competent-level.',
  ];
  // Prose: the bare words, and the forms that are about people or drafts and not a rung.
  const PROSE = [
    'An experienced counsel would ask who owns the output.',
    "The expert's reasoning turns on the cap.",
    'That is a competent first draft of the clause.',
    'You asked the expert question first.',
    "Look at the expert's reasoning before the draft.",
    "At the expert's desk the question is different.",
    'The draft reads as a clear summary.',
    'This reads as a competent first pass at the clause.',
    'An expert witness is not needed here.',
    'Expert answers on indemnity differ from one market to the next.',
    'The novice in the room asked who pays.',
    'Support and finance carry the cost after the exit.',
    'The support level and the notice period are what to settle.',
    'An expert level of detail on the indemnity.',
    'A competent level of care applies.',
    'Expert level knowledge is needed.',
    "It lands on Competent Corp's desk.",
    'This sits in competent hands.',
    "This sits on the expert panel's agenda.",
    'This is expert work on the ladder of escalation in the contract.',
    'Escalate up the ladder to the expert.',
    // Praise, not a place on the ladder: the verdict and "wrong" rules deal with it, this one leaves it.
    'This is expert work.',
    "The reasoning is the expert's.",
    'The vendor asked for expert hourly rates.',
    'The expert placed it at the top of their list.',
  ];

  test.each(NAMES_A_RUNG)('refused, with its reason: %s', (line) => {
    expect(namesRung(line)).toBe(true);
    expect(ownTextProblem(line, s, ['My answer.'], V)).toBe(OWN_RUNG_PROBLEM);
    expect(ownTextRefused(line, s, ['My answer.'], V)).toBe(true);
  });

  test.each(PROSE)('not refused: %s', (line) => {
    expect(namesRung(line)).toBe(false);
    // Another rule may still refuse a line (a made-up company's name is a name); this rule does not.
    expect(ownTextProblem(line, s, ['My answer.'], V)).not.toBe(OWN_RUNG_PROBLEM);
  });

  test("the learner's own words do not license a rung's name in the model's sentence", () => {
    expect(ownTextProblem('It reads as Competent.', s, ['I think it reads as Competent.'], V)).toBe(OWN_RUNG_PROBLEM);
  });

  test("what a re-ask tells the model names no rung, and the check would accept it if it came back", () => {
    expect(OWN_RUNG_PROBLEM).not.toMatch(/novice|competent|expert/i);
    expect(namesRung(OWN_RUNG_PROBLEM)).toBe(false);
    expect(ownTextProblem(ownFeedback(OWN_RUNG_PROBLEM), s, [], V)).toBeNull();
  });

  const RUNG_SENTENCE = 'This answer reads as Competent.';
  const told = (call: { user: string }) => call.user;
  const RUNG_LINE = `${FEEDBACK_HEAD}\n- ${OWN_RUNG_PROBLEM}`;

  describe('every text an own session shows passes through the rule', () => {
    test('the acknowledgement', async () => {
      const p = new ScriptedProvider([
        readOf(true, 'Support and finance carry'),
        { purpose: 'acknowledge', reply: RUNG_SENTENCE },
        { purpose: 'acknowledge', reply: 'You named support and finance.' },
      ]);
      const r = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
      expect(r.state.points[0].turns.at(-1)!.text).toBe('You named support and finance.');
      const acks = p.calls.filter((x) => x.purpose === 'acknowledge');
      expect(told(acks[0])).not.toContain(FEEDBACK_HEAD);
      expect(told(acks[1])).toContain(RUNG_LINE);
      expect(told(acks[1])).not.toContain('Competent');
      // Refused every time: the fallback, which names no rung.
      const bad = new ScriptedProvider([readOf(true, 'Support and finance carry'), ...Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'acknowledge' as const, reply: RUNG_SENTENCE }))]);
      const r2 = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', bad, 10, undefined, undefined, undefined, V);
      expect(bad.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(MAX_REASKS + 1);
      expect(namesRung(r2.state.points[0].turns.at(-1)!.text)).toBe(false);
      expect(r2.state.points[0].turns.at(-1)!.text).toBe('This is where it showed: "Support and finance carry".');
    });

    test("the follow-up's wording", async () => {
      const f = new ScriptedProvider([readOf(false), { purpose: 'follow_up', reply: 'That sits at the Novice level, so who else would feel this exit?' }, { purpose: 'follow_up', reply: 'Who else would feel this exit?' }]);
      const r = await submitAnswer(ownAt('analyse'), c, 'We could let them go.', f, 10, undefined, undefined, undefined, V);
      const ups = f.calls.filter((x) => x.purpose === 'follow_up');
      expect(told(ups[1])).toContain(RUNG_LINE);
      // What the learner is shown is the clean second wording, never the refused one.
      const shown = r.state.points[0].turns.filter((x) => x.role === 'mentor').map((x) => x.text).join('\n');
      expect(shown).toContain('Who else would feel this exit?');
      expect(shown).not.toMatch(/Novice/);
    });

    test('the narrative: the sentence that names a rung is left out, the rest is kept', async () => {
      const p = new ScriptedProvider([readOf(true, 'Support takes the first'), { purpose: 'acknowledge', reply: 'You named support.' }]);
      const x = { ...(await submitAnswer(ownAt('analyse'), c, 'Support takes the first call.', p, 10, undefined, undefined, undefined, V)).state, stage: 'reflect' as const };
      const reply = 'The answers sit at the Expert level on the exit. The vendor missed two delivery dates, and that stays open.';
      const n = new ScriptedProvider([{ purpose: 'reflect_narrative', reply }]);
      const r = await tellSession(x, c, n, 11, undefined, undefined, V);
      expect(r.state.narrative).toBe('The vendor missed two delivery dates, and that stays open.');
      const only = new ScriptedProvider([{ purpose: 'reflect_narrative', reply: 'This reads as Competent.' }]);
      expect((await tellSession(x, c, only, 11, undefined, undefined, V)).state.narrative).toBeNull();
    });

    test('the margin note', async () => {
      const p = new ScriptedProvider([
        { purpose: 'draft_note', reply: { note: 'The draft is a novice answer in how it opens.' } },
        { purpose: 'draft_note', reply: { note: 'The draft opens with what support and finance carry.' } },
      ]);
      const r = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', p, 10, undefined, V);
      expect(r.state.notes).toEqual(['The draft opens with what support and finance carry.']);
      expect(told(p.calls[1])).toContain(RUNG_LINE);
      const bad = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'draft_note' as const, reply: { note: 'This reads as Competent.' } })));
      expect(await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', bad, 10, undefined, V)).toMatchObject({ couldNotAssess: true });
    });

    test("the last note and the changed fact's note", async () => {
      const p = new ScriptedProvider([
        { purpose: 'variant', reply: { note: 'Your reply is at the Expert level, and the change bears on who else is affected.' } },
        { purpose: 'variant', reply: { note: 'The change bears on who else is affected.' } },
      ]);
      const r = await answerOwnVariant(ownAt('reflect'), s, 'A reply.', p, 10, undefined, V, []);
      expect(r.state.variantNote).toBe('The change bears on who else is affected.');
      expect(told(p.calls[1])).toContain(RUNG_LINE);
      const bad = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => ({ purpose: 'variant' as const, reply: { note: 'A competent answer.' } })));
      expect((await answerOwnVariant(ownAt('reflect'), s, 'A reply.', bad, 10, undefined, V, [])).state.variantNote).toBeNull();
    });
  });

  describe("a written session's texts are not held to the rule", () => {
    const seed = ownContent.scenario('friday-signature');
    test('the acknowledgement keeps a rung\'s name and is asked for once', async () => {
      const st = openPoint(toAnalyse(startSession(seed, 'guided', 1, 'x'), 2), ownContent, 3);
      const p = new ScriptedProvider([
        { purpose: 'read_answer', reply: { specifics: [{ shown: true, quote: 'Support takes the first' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'none', touched: [], placement: 'competent' } },
        { purpose: 'acknowledge', reply: 'You have it. This reads as Competent.' },
      ]);
      const r = await submitAnswer(st, ownContent, 'Support takes the first call.', p, 10);
      expect(p.calls.filter((x) => x.purpose === 'acknowledge')).toHaveLength(1);
      expect(r.state.points[0].turns.at(-1)!.text).toContain('reads as Competent');
    });

    test("a follow-up that names a rung is not refused", async () => {
      const st = openPoint(toAnalyse(startSession(seed, 'guided', 1, 'x'), 2), ownContent, 3);
      const f = new ScriptedProvider([
        { purpose: 'read_answer', reply: { specifics: [{ shown: false, quote: '' }, { shown: false, quote: '' }, { shown: false, quote: '' }], gap: 'missing_idea', touched: [], placement: 'novice' } },
        { purpose: 'follow_up', reply: 'That sits at the Novice level, so who else would feel this exit?' },
      ]);
      const r = await submitAnswer(st, ownContent, 'We could let them go.', f, 10);
      expect(f.calls.filter((x) => x.purpose === 'follow_up')).toHaveLength(1);
      expect(r.state.points[0].turns.filter((x) => x.role === 'mentor').map((x) => x.text).join('\n')).toContain('Novice level');
    });

    test('the margin note and the changed fact keep a rung\'s name', async () => {
      const inAdvise = { ...startSession(seed, 'guided', 1, 'sess'), stage: 'advise' as const };
      const d = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'Your draft is at the Expert level.' } }]);
      expect((await submitDraft(inAdvise, seed, 'Short answer: not yet.', d, 10)).state.notes).toEqual(['Your draft is at the Expert level.']);
      const inReflect = { ...startSession(seed, 'guided', 1, 'sess'), stage: 'reflect' as const };
      const v = new ScriptedProvider([{ purpose: 'variant', reply: { note: 'That is a competent answer.' } }]);
      expect((await answerVariant(inReflect, seed, 'it still holds', v, 10)).state.variantNote).toBe('That is a competent answer.');
    });
  });
});

describe('plain words and the glossary in an own session (Q1)', () => {
  const topic = ownContent.card(ownContent.topics()[0].id) as TopicCard;
  /** A term of the card, written into the restatement so Frame has a line to gloss. */
  const term = topic.glossary[0].term;
  const restated = `${READ.restated} ${term} is the question.`;
  const scenarioAt = (level: Level, topicId: string | null) =>
    assembleOwn({ text: TEXT, read: { ...READ, restated, topic: topicId }, targets: TARGETS, plan: PLAN, id: `own-topic-${level}`, level, model: 'scripted', content: ownContent });
  /** A provider any call to which fails the test: Frame of an own session makes none. */
  const refusing = { id: 'scripted', model: 'scripted', listModels: () => { throw new Error('no call'); }, structured: () => { throw new Error('no call'); }, text: () => { throw new Error('no call'); } } as unknown as Provider;
  async function mountFrame(level: Level, topicId: string | null) {
    const sc = scenarioAt(level, topicId);
    await store.saveScenario(sc);
    return mount(startSession(sc, level, 1, `sess-${level}`, TARGETS), [], refusing);
  }
  const situation = () => document.querySelector('[data-own-situation]') as HTMLElement;

  beforeEach(async () => {
    await freshStore();
    await store.saveSettings({ startingPoint: 'not_lawyer' });
  });

  test("an own session with a topic shows its plain words and glosses its terms, labelled as the card's", async () => {
    const v = await mountFrame('guided', topic.id);
    const block = await screen.findByRole('region', { name: 'In plain words' });
    expect(within(block).getByText(topic.what_it_is)).toBeInTheDocument();
    expect(within(block).getByText(topic.why_business_cares)).toBeInTheDocument();
    // Labelled as the card's, by the topic line's own words.
    expect(within(block).getByText((_, el) => el?.tagName === 'P' && (el.textContent ?? '').startsWith(OWN_TOPIC_LINE(topic.name)))).toBeInTheDocument();
    // The glossary follows the level: on at Guided, the restatement's term marked once.
    await waitFor(() => expect([...situation().querySelectorAll('[data-gloss]')].map((b) => b.textContent)).toEqual([term]));
    expect(within(situation()).getByText(term, { exact: false })).toBeInTheDocument();
    v.view.unmount();

    // Off at Independent with no choice made; the plain words still show for a non-lawyer.
    const i = await mountFrame('independent', topic.id);
    await screen.findByRole('region', { name: 'In plain words' });
    expect(document.querySelectorAll('[data-gloss]')).toHaveLength(0);
    expect(situation().textContent).toBe(restated);
    i.view.unmount();
  });

  test('an own session with no topic shows no plain words and glosses nothing, as before', async () => {
    await mountFrame('guided', null);
    expect(situation().textContent).toBe(restated);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByRole('region', { name: 'In plain words' })).toBeNull();
    expect(document.querySelectorAll('[data-gloss]')).toHaveLength(0);
  });
});
