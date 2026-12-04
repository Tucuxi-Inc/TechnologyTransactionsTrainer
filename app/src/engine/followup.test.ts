import { afterEach, describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { loadContent } from '@/content/load';
import { wholeSetRaw } from '@/content/whole-set';
import type { Level } from '@/content/schema';
import { FOLLOW_UP } from '@/config/thresholds';
import { CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import { openPoint, pressHelp, pressUnsure, submitAnswer, type Gap } from '@/engine/analyse';
import {
  BRINGS_OUT_FACT,
  FOLLOW_UP_MAX_TOKENS,
  FOLLOW_UP_SHOWN_CHARS,
  followUpProblems,
  followUpPrompt,
  LEVEL_WORDING,
  QUESTION_OWN_ANSWER,
  wordFollowUp,
  type FollowUpAsk,
} from '@/engine/followup';
import * as prompts from '@/engine/prompts';
import { VOICE_BASE_RULES, VOICE_FOLLOW_UP_RULES, VOICE_NARRATIVE_RULES, VOICE_RULES } from '@/engine/prompts';
import type { NarrativeRow } from '@/engine/readback';
import beforeRounds from '@/engine/fixtures/prompts.before-follow-up-rounds.json';
import { startSession, toAnalyse, type SessionState } from '@/engine/session';
import { UNSURE_TEXT } from '@/engine/quote';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider, TextRequest } from '@/provider/types';

import runOne from '@/engine/fixtures/followup.bad.local-run1.json';

const content = testContent();
const s = content.scenario('friday-signature');
const spec0 = s.points[0];
const card0 = content.habit(spec0.habit);
const crit0 = card0.criteria.find((c) => c.id === spec0.target)!;

const wording = (on: boolean) => {
  (FOLLOW_UP as { worded: boolean }).worded = on;
};
afterEach(() => wording(true));

const open = (level: Level = 'guided'): SessionState => openPoint(toAnalyse(startSession(s, level, 1, 'sess'), 2), content, 3);
/** A reading that misses the key notice, with the gap named. `shown` marks other notices found, quoting `quotes`. */
const miss = (gap: Gap, shown: boolean[] = [false, false, false], quotes: string[] = []): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: shown.map((v, i) => ({ shown: v, quote: quotes[i] ?? '' })), gap, touched: [], placement: 'novice' },
});
const scripted = (script: ScriptEntry[]) => new ScriptedProvider(script);
const followUp = (reply: unknown): ScriptEntry => ({ purpose: 'follow_up', reply });
const purposes = (p: ScriptedProvider) => p.calls.map((c) => c.purpose);
const ANSWER = "Dana's customer is the one affected.";
const WORDED = 'You named the customer. Who inside the company picks up the phone when it goes badly?';

const ask: FollowUpAsk = {
  s,
  card: card0,
  point: spec0,
  say: 'nudge',
  line: crit0.nudge,
  gap: 'missing_idea',
  answer: ANSWER,
  recent: [`mentor: ${spec0.question}`],
  level: 'guided',
};

describe('the worded follow-up after a typed miss', () => {
  test("after a typed miss the follow-up is the model's wording, marked worded, and costs one call", async () => {
    const p = scripted([miss('missing_idea'), followUp(WORDED)]);
    const { state } = await submitAnswer(open(), content, ANSWER, p, 1);
    expect(state.points[0].turns.at(-1)).toMatchObject({ kind: 'nudge', worded: true, text: expect.stringContaining('picks up the phone') });
    expect(state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: WORDED, worded: true });
    expect(p.calls.map((c) => c.purpose)).toEqual(['read_answer', 'follow_up']);
    expect(state.points[0]).toMatchObject({ followUps: 1, help: ['nudge'], done: false });
  });

  test('the call is a text call, not streamed, with its own purpose and token size', async () => {
    const p = scripted([followUp(WORDED)]);
    const seen: TextRequest[] = [];
    const orig = p.text.bind(p);
    p.text = (req) => (seen.push(req), orig(req));
    expect(await wordFollowUp(p, ask, [false, false, false])).toEqual({ text: WORDED, worded: true });
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ purpose: 'follow_up', maxTokens: FOLLOW_UP_MAX_TOKENS });
    expect(seen[0].onText).toBeUndefined();
  });

  test('a smaller rung is worded from the smaller step', async () => {
    const p = scripted([miss('incomplete'), followUp('You have the customer. When the breach happens next year, who takes the first call?')]);
    const { state } = await submitAnswer(open(), content, ANSWER, p, 1);
    expect(state.points[0].turns.at(-1)).toMatchObject({ kind: 'smaller', worded: true });
    expect(p.calls[1].user).toContain(crit0.smaller_steps[0]);
    expect(p.calls[1].user).not.toContain(crit0.nudge);
  });

  test('a worded follow-up that holds an unfound label is never shown', async () => {
    const reply = 'Think about it: you have not yet Named support and finance as the teams who carry it. Who are they?';
    const p = scripted([miss('missing_idea'), followUp(reply)]);
    const { state } = await submitAnswer(open(), content, ANSWER, p, 1);
    const last = state.points[0].turns.at(-1)!;
    expect(last).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
    expect('worded' in last).toBe(false);
    expect(JSON.stringify(state)).not.toContain('you have not yet');
    expect(followUpProblems(reply, ask, [false, false, false])).not.toEqual([]);
    // The label in another case is the same label.
    expect(followUpProblems(reply.toUpperCase(), ask, [false, false, false])).not.toEqual([]);
  });

  const BAD: [string, Gap, unknown][] = [
    ['shares five words running with an unfound notice', 'missing_idea', 'Who besides you sees that support takes the first call?'],
    ['says "wrong"', 'missing_idea', 'That is the wrong group. Who else is in the room?'],
    ['says "incorrect"', 'missing_idea', 'Incorrect, try again. Who else is in the room?'],
    ['holds a percentage', 'missing_idea', 'Most of the cost, maybe 80%, lands elsewhere. Who carries it?'],
    ['asks two questions', 'missing_idea', 'Who is in the room that day? And who pays?'],
    ['asks no question on a smaller rung', 'incomplete', 'Think about who gets the call next year.'],
    ['is empty', 'missing_idea', '   '],
    ['comes from a failed call', 'missing_idea', { fail: 'network' }],
    ['comes from a refusal', 'missing_idea', { fail: 'refused' }],
  ];
  test.each(BAD)("a worded follow-up that %s falls back to the card's line", async (_n, gap, reply) => {
    const p = scripted([miss(gap), followUp(reply)]);
    const r = await submitAnswer(open(), content, ANSWER, p, 1);
    expect(r.failure).toBeUndefined();
    expect(r.couldNotAssess).toBeUndefined();
    const say = gap === 'incomplete' ? 'smaller' : 'nudge';
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: say, text: say === 'nudge' ? crit0.nudge : crit0.smaller_steps[0] });
    expect(purposes(p)).toEqual(['read_answer', 'follow_up']);
    if (typeof reply === 'string' && reply.trim() !== '') expect(JSON.stringify(r.state)).not.toContain(reply);
  });

  test('each rule of the device check stands on its own', () => {
    const none = [false, false, false];
    const asSmaller = { point: spec0, say: 'smaller' as const, line: crit0.smaller_steps[0], card: card0 };
    expect(followUpProblems(WORDED, ask, none)).toEqual([]);
    expect(followUpProblems('', ask, none)).toHaveLength(1);
    expect(followUpProblems('Have you Named Support And Finance As The Teams Who Carry It yet?', ask, none)).toHaveLength(1);
    expect(followUpProblems('Who sees that support takes the first call?', ask, none)).toHaveLength(1);
    // Four words running is not five.
    expect(followUpProblems('Who sees that support takes the call?', ask, none)).toEqual([]);
    expect(followUpProblems('Is that wrong? Think again.', ask, none)).toHaveLength(1);
    expect(followUpProblems('Not incorrect, just early. Who else?', ask, none)).toHaveLength(1);
    // A word that holds "wrong" inside it is not the word.
    expect(followUpProblems('What wrongdoing would the customer allege? Think it through.', ask, none)).toEqual([]);
    expect(followUpProblems('This covers 2 of 3 teams. Who else?', ask, none)).toHaveLength(1);
    expect(followUpProblems('Who is in the room? Who pays?', ask, none)).toHaveLength(1);
    expect(followUpProblems('Who is in the room？ Who pays？', ask, none)).toHaveLength(1);
    expect(followUpProblems('Think about who is in the room.', ask, none)).toEqual([]);
    expect(followUpProblems('Think about who is in the room.', asSmaller, none)).toHaveLength(1);
    expect(followUpProblems('Who is in the room?', asSmaller, none)).toEqual([]);
  });

  test('a worded follow-up that gives a verdict on the answer is refused in a written or bundled session (one verdict list)', async () => {
    const none = [false, false, false];
    // Measured on the local model (ledger 481): a praise opener on an answer that missed.
    const measured = 'You are correct that Leila is the one asking for the legal update. Before we build our forecasts for her, which of the unknown data sync speeds could we find out right now?';
    expect(followUpProblems(measured, ask, none)).toContain('it gives a verdict on the answer');
    for (const line of ['You’re right that the room matters. Who else is in it?', 'You are\nright about the room. Who else is in it?', 'Spot on. Who else is in the room?']) {
      expect(followUpProblems(line, ask, none), line).toContain('it gives a verdict on the answer');
    }
    // Ordinary legal prose is not a verdict (ruling T26-n).
    for (const line of ['Who would apply the clause correctly next year?', 'Who says the summary accurately reflects the call?', 'Who would call the forecast inaccurate?']) {
      expect(followUpProblems(line, ask, none), line).toEqual([]);
    }
    const p = scripted([miss('missing_idea'), followUp(measured)]);
    const r = await submitAnswer(open(), content, ANSWER, p, 1);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
    expect(purposes(p)).toEqual(['read_answer', 'follow_up']);
  });

  test('a line over the shown length is cut before the checks, at a sentence end', async () => {
    const long = `${'You named the customer, and that is where it starts. '.repeat(8)}Who picks up the phone?`;
    expect(long.length).toBeGreaterThan(FOLLOW_UP_SHOWN_CHARS);
    // Cut, the question is gone, so a smaller rung falls back; a nudge keeps the cut text.
    const asNudge = await wordFollowUp(scripted([followUp(long)]), ask, [false, false, false]);
    expect(asNudge.worded).toBe(true);
    expect(asNudge.text.length).toBeLessThanOrEqual(FOLLOW_UP_SHOWN_CHARS);
    expect(asNudge.text).toMatch(/starts\.$/);
    const asSmaller = await wordFollowUp(scripted([followUp(long)]), { ...ask, say: 'smaller', line: crit0.smaller_steps[0] }, [false, false, false]);
    expect(asSmaller).toEqual({ text: crit0.smaller_steps[0], worded: false });
  });

  test('wordFollowUp never rejects: a provider that throws gives the card line', async () => {
    const throws: Provider = {
      id: 'scripted',
      model: 'scripted',
      listModels: async () => ({ ok: true, value: [] }),
      structured: async () => {
        throw new Error('boom');
      },
      text: async () => {
        throw new Error('boom');
      },
    };
    await expect(wordFollowUp(throws, ask, [false, false, false])).resolves.toEqual({ text: crit0.nudge, worded: false });
  });

  test('a label already found may be said', async () => {
    const answer = 'Neither team has seen the term yet, so Dana should ask.';
    const reply = 'You saw that neither team has seen the term. Who are those teams?';
    const p = scripted([miss('missing_idea', [false, true, false], ['', 'Neither team has seen the term']), followUp(reply)]);
    const { state } = await submitAnswer(open(), content, answer, p, 1);
    expect(state.points[0].read!.found[1]).not.toBeNull();
    expect(state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: reply, worded: true });
    // Not yet found, the same line is refused.
    expect(followUpProblems(reply, ask, [false, false, false])).not.toEqual([]);
    expect(followUpProblems(reply, ask, [false, true, false])).toEqual([]);
  });

  test("a found notice's own words may be said", () => {
    const run = 'or which term would change';
    const reply = 'Which would you name, a condition, or which term would change?';
    const spec2 = s.points[2];
    const card2 = content.habit(spec2.habit);
    const ask2: FollowUpAsk = { ...ask, point: spec2, card: card2, line: card2.criteria.find((c) => c.id === spec2.target)!.nudge };
    expect(spec2.notices[0].text.toLowerCase()).toContain(run);
    // Not yet found: five words running from the notice are refused. Found: they may be said.
    expect(followUpProblems(reply, ask2, [false, false, false])).toHaveLength(1);
    expect(followUpProblems(reply, ask2, [true, false, false])).toEqual([]);
  });

  test("five words the card's own line or question holds are not a notice's words", () => {
    const spec2 = s.points[2];
    const card2 = content.habit(spec2.habit);
    const nudge = card2.criteria.find((c) => c.id === spec2.target)!.nudge;
    const ask2: FollowUpAsk = { ...ask, point: spec2, card: card2, line: nudge };
    const none = [false, false, false];
    // The nudge's own run ("what would have to be true") is also in the first notice's text.
    expect(spec2.notices[0].text.toLowerCase()).toContain('what would have to be true');
    expect(nudge.toLowerCase()).toContain('what would have to be true');
    expect(followUpProblems('So between yes and no, what would have to be true for you to agree?', ask2, none)).toEqual([]);
    // The same run is refused when neither the line nor the question holds it.
    expect(followUpProblems('So between yes and no, what would have to be true for you to agree?', { ...ask2, line: 'Say more.', point: { ...spec2, question: 'Say more?' } }, none)).toHaveLength(1);
    // The question's words are also the card's own.
    expect(followUpProblems('You do not want to say a flat yes. What is the other way?', { ...ask2, line: 'Say more.' }, none)).toEqual([]);
    // A run from a notice that neither holds is still refused.
    expect(followUpProblems('Which would you name, a condition, or which term would change?', ask2, none)).toHaveLength(1);
  });

  test('a cancelled wording call leaves the point as it was', async () => {
    const before = open();
    const ctrl = new AbortController();
    const p = scripted([miss('missing_idea'), followUp({ hang: true })]);
    const pending = submitAnswer(before, content, ANSWER, p, 1, undefined, ctrl.signal);
    await new Promise((r) => setTimeout(r, 0));
    expect(purposes(p)).toEqual(['read_answer', 'follow_up']);
    ctrl.abort();
    const r = await pending;
    expect(r.failure).toBe('cancelled');
    expect(r.state.points[0]).toEqual({ ...before.points[0], pending: false });
  });
});

describe("the card's own line, passed through the device check unchanged", () => {
  const sets = { frozen: content, bundled: loadContent(wholeSetRaw()) };
  test.each(Object.entries(sets))('%s: no point\'s own line has a five-word problem, and a nudge has none at all', (_n, c) => {
    const scenarios = [...(['guided', 'supported', 'independent'] as const).flatMap((l) => c.seeds(l)), c.sampleScenario()];
    let checked = 0;
    for (const sc of scenarios) {
      sc.points.forEach((point, pi) => {
        const card = c.habit(point.habit);
        const crit = card.criteria.find((x) => x.id === point.target)!;
        const none = point.notices.map(() => false);
        const lines: ['nudge' | 'smaller', string][] = [['nudge', crit.nudge], ...crit.smaller_steps.map((l): ['smaller', string] => ['smaller', l])];
        for (const [say, line] of lines) {
          const problems = followUpProblems(line, { point, say, line, card }, none);
          expect(problems.filter((x) => /words running/.test(x)), `${sc.id} point ${pi + 1} ${say}`).toEqual([]);
          if (say === 'nudge') expect(problems, `${sc.id} point ${pi + 1} nudge`).toEqual([]);
          checked++;
        }
      });
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('what a real local model wrote (run 1): the follow-up credits no habit', () => {
  const none = [false, false, false];
  const A = 'it speaks of a habit or a skill';
  const B = 'it names the habit';
  const C = 'it says what the answer shows';
  const cs = (text: string, extra: Partial<FollowUpAsk> = {}, say: 'nudge' | 'smaller' = 'nudge') =>
    followUpProblems(text, { point: spec0, say, line: crit0.nudge, card: card0, ...extra }, none);

  test('the follow-up role text has no rule to credit what was right or to name the habit', () => {
    const { system } = followUpPrompt(ask);
    expect(system).not.toContain('name the habit it showed');
    expect(system).not.toContain('Say something specific that was right');
    expect(system).toContain(
      "- The answer has not reached what the question is after. Do not say that it shows a habit or a skill, do not name a habit, and do not say it was right. You may quote a few of the learner's own words.",
    );
    expect(system).toMatch(/no praise/i);
    expect(VOICE_FOLLOW_UP_RULES).toBe(VOICE_BASE_RULES.split('\n').filter((r) => !r.startsWith('- Say something specific that was right')).join('\n'));
  });

  test('every other prompt keeps the voice rules it had, byte for byte', () => {
    const own = "- Say something specific that was right, in the learner's own words. Do not name a habit.";
    const base = [
      'Voice: you are an unnamed mentor, a patient senior colleague: warm, direct, unhurried.',
      own,
      '- Never give generic praise. Nothing like "Great job" or "Good thinking" that could attach to any answer.',
      '- Never use the words "wrong" or "incorrect". A miss is "not yet".',
      '- Never pretend. Do not call an answer right to be kind.',
      '- Asking for help is normal; treat it as what a junior does with a mentor.',
      '- Ask one question at a time, short enough to read at a glance.',
      '- Use plain words. Explain a term of art the first time it appears.',
    ];
    expect(VOICE_BASE_RULES).toBe(base.join('\n'));
    expect(VOICE_RULES).toBe(base.map((r) => (r.includes('"incorrect"') ? `${r} A partial answer is named as partial: "you have half of it".` : r)).join('\n'));
    expect(VOICE_NARRATIVE_RULES).toBe(base.filter((r) => r !== own && !r.startsWith('- Ask one question')).join('\n'));
  });

  test("the writer is given neither the habit's name nor its one line", () => {
    let checked = 0;
    let skipped = 0;
    const every = [...(['guided', 'supported', 'independent'] as const).flatMap((l) => content.seeds(l)), content.sampleScenario()];
    for (const sc of every) {
      for (const point of sc.points) {
        const card = content.habit(point.habit);
        const crit = card.criteria.find((c) => c.id === point.target)!;
        for (const say of ['nudge', 'smaller'] as const) {
          for (const gap of ['none', 'missing_idea', 'misapplied', 'misconception', 'incomplete'] as const) {
            const line = say === 'nudge' ? crit.nudge : crit.smaller_steps[0];
            const carried = `${point.question} ${line} ${sc.title} ${sc.ask.text}`.toLowerCase();
            if (carried.includes(card.name.toLowerCase()) || carried.includes(card.one_line.toLowerCase())) {
              skipped++;
              continue;
            }
            const { system, user } = followUpPrompt({ ...ask, s: sc, card, point, say, gap, line });
            expect(system + user).not.toContain(card.name);
            expect(system + user).not.toContain(card.one_line);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(checked + skipped).toBe(every.reduce((n, sc) => n + sc.points.length, 0) * 10);
    expect(skipped).toBeLessThan(checked / 4);
  });

  test('guided wording keeps the question in this situation; the other levels are as they were', () => {
    expect(LEVEL_WORDING.guided).toBe("Concrete: use this situation's own people and terms. The question is about this situation and no other.");
    expect(LEVEL_WORDING.supported).toBe('Plain.');
    expect(LEVEL_WORDING.independent).toBe('Brief: one short sentence.');
    expect(followUpPrompt(ask).system).not.toMatch(/different situation/);
  });

  test('(a) the words habit and skill, each alone', () => {
    expect(cs('That is the habit you are after. Who else?')).toEqual([A]);
    expect(cs('A real SKILL is at work here. Who else?')).toEqual([A]);
    expect(cs('Good habits of mind are at work. Who else?')).toEqual([A]);
    expect(cs('These skills matter here. Who else?')).toEqual([A]);
    expect(cs('The habitat of this clause is odd. Who else?')).toEqual([]);
    expect(cs('A skilled reader would ask. Who else?')).toEqual([]);
  });

  test("(b) the card's name as a run of words, each alone", () => {
    const named = `Is this where ${card0.name.toUpperCase()} comes in here?`;
    expect(card0.name.split(/\s+/).length).toBeGreaterThanOrEqual(2);
    expect(cs(named)).toEqual([B]);
    // A name the carried line or the question already holds is the card's own.
    expect(cs(named, { line: `Think about ${card0.name}. Who else?` })).toEqual([]);
    expect(cs(named, { point: { ...spec0, question: `Which is ${card0.name} here?` } })).toEqual([]);
    // A one-word name is not a run.
    expect(cs('Who is Affected here?', { card: { ...card0, name: 'Affected' } })).toEqual([]);
  });

  // (c): a sentence with a credit verb is refused unless it is a plain question.
  const REFUSED_C: string[] = [
    // The ways through the last round left.
    'How well your answer shows you understand the customer!',
    'How you framed it shows you are thinking of the customer.',
    'When your answer shows you the risk, ask who else is affected.',
    'Do notice that this shows you are on track.',
    'You wrote "what matters" and that shows you saw the risk.',
    "That shows you've thought about the customer.",
    'Your answer shows: you saw the risk.',
    'That shows us you saw the risk.',
    'It shows me that you saw the risk.',
    'This showed how you read the date.',
    'Your answer demonstrates care for the customer.',
    'Your answer reveals the risk you saw.',
    'That proves you saw it.',
    'Your answer indicates you saw the risk.',
    'Your answer reflects the risk you saw.',
    'Your answer suggests you saw the risk.',
    // Rows the brief names.
    'It shows that your instinct is sound.',
    'That demonstrates real care for the customer.',
    "Your point reflects the deal's timing.",
    // A credit across a line break: the second line is its own sentence, and not a plain question.
    'How you framed it\nshows you are thinking of the customer?',
    // Earlier rows that still hold.
    'You named the customer, which shows you are planning ahead. Who else?',
    'That is showing your grasp of it. Who else?',
    'This showed that you looked at the date. Who else?',
    'That shows you nothing. What would show you that the date is real?',
    'Your answer shows you are thinking of the customer, but who else is in the room?',
    'Say "which?" This shows you are ready, so go on.',
    // Sound lines the rule refuses on purpose: the card's own line is shown instead.
    'A demo would show you where it breaks.',
    'And what would show you the date is real?',
    'Ask yourself: "What would show you it has moved?"',
    'Ask yourself: (How would that show you the date is real?)',
    'Every credit verb, in any case: it is SHOWN here.',
  ];
  // A card of another name, so that rule (b) does not speak on "who else is affected".
  const otherName = { card: { ...card0, name: 'Owners of the risk' } };
  test.each(REFUSED_C)('(c) refused, alone: %j', (text) => {
    expect(cs(text, otherName)).toHaveLength(1);
    expect(cs(text, otherName)).toEqual([C]);
  });

  const ACCEPTED: string[] = [
    'What would show you that the date is real?',
    'Which fact would prove it?',
    'How would that be reflected in the price?',
    'Who else is in the room that day?',
    'You named the customer. Who else is in the room that day?',
    'Would that show your team where it breaks?',
    'What would show you it has moved?"',
    '(How would that show you the date is real?)',
    // Whole words only.
    'The showroom closes Friday. Who else is in the room?',
    'They want to improve the terms. Who else is in the room?',
    'Legal must approve it first. Who else is in the room?',
    'A moment of reflection helps. Who else is in the room?',
    'The indicator moved last week. Who else is in the room?',
  ];
  test.each(ACCEPTED)('(c) accepted: %j', (text) => {
    expect(cs(text)).toEqual([]);
  });

  test('(c) every credit verb form is caught, as a whole word, in any case', () => {
    const forms = [
      'show', 'shows', 'showed', 'showing', 'shown',
      'demonstrate', 'demonstrates', 'demonstrated', 'demonstrating',
      'reveal', 'reveals', 'revealed', 'revealing',
      'prove', 'proves', 'proved', 'proven', 'proving',
      'indicate', 'indicates', 'indicated', 'indicating',
      'reflect', 'reflects', 'reflected', 'reflecting',
      'suggest', 'suggests', 'suggested', 'suggesting',
    ];
    for (const f of forms) {
      expect(cs(`It ${f} the point.`), f).toEqual([C]);
      expect(cs(`It ${f.toUpperCase()} the point.`), f).toEqual([C]);
      expect(cs(`What ${f} the point?`), f).toEqual([]);
    }
  });

  test('the rows from the run: the whole sentence, each rule that speaks', () => {
    // A card of another name, so that rule (b) does not speak; "shows" and "showed" now bring (c).
    expect(cs('You noticed it, which shows the habit of looking at who else is affected. Who?', { card: { ...card0, name: 'Owners of the risk' } })).toEqual([A, C]);
    expect(cs('You showed a real skill there. Who else?')).toEqual([A, C]);
    expect(cs(`You looked at ${card0.name} well. Who else?`)).toEqual([B]);
  });

  test('the five lines a real model wrote are refused: all five by rule (c), four also by rule (a), one by (c) alone', () => {
    expect(runOne.map((r) => r.index)).toEqual([0, 5, 7, 10, 12]);
    for (const r of runOne) {
      const problems = cs(r.text, { point: { ...spec0, question: r.question }, line: r.line }, r.say as 'nudge' | 'smaller');
      expect(problems, r.case).toContain(C);
      if (r.index === 7) expect(problems, r.case).toEqual([C]);
      else expect(problems, r.case).toContain(A);
    }
  });
});

describe('every other prompt is built as it was before the follow-up rounds', () => {
  test('each builder in prompts.ts, built from the same fixtures, gives the text taken before 2b793b7', () => {
    const sc = content.scenario('friday-signature');
    const c0 = content.habit(sc.points[0].habit);
    const yesIf = content.habit(sc.points[2].habit);
    const pressPoint = sc.points.find((p) => p.press)!;
    const rows: NarrativeRow[] = [
      { habit: 'Who else is affected', ending: 'unaided', rung: 'competent', found: ['Named support and finance'], open: ['Saw that Dana is paid for the signature'] },
      { habit: 'Offer a yes-if', ending: 'shown', rung: null, found: [], open: [] },
    ];
    const ans = 'Support and finance carry it after the sale, so I would ask them first.';
    const m = prompts;
    const built = {
      matchFact: m.matchFactPrompt(sc, 'Who is the customer?'),
      readAnswer: m.readAnswerPrompt(sc, c0, sc.points[0], ans, [`mentor: ${sc.points[0].question}`], [false, true, false]),
      readPressReply: m.readPressReplyPrompt(sc, pressPoint, 'About three times the annual fees.', [`mentor: ${pressPoint.press!.question}`]),
      acknowledgePlain: m.acknowledgePrompt(c0, 'Support and finance', ans),
      acknowledgePress: m.acknowledgePrompt(yesIf, '', 'Three times the annual fees.', pressPoint),
      acknowledgeLadder: m.acknowledgePrompt(yesIf, 'a higher cap', 'We could offer a higher cap at a stated number.', undefined, { rung: 'competent', ending: 'unaided' }),
      acknowledgeLadderPressed: m.acknowledgePrompt(yesIf, 'a higher cap', 'We could offer a higher cap at a stated number.', undefined, { rung: 'competent', ending: 'unaided_pressed' }),
      sessionNarrative: m.sessionNarrativePrompt(rows),
      draftNote: m.draftNotePrompt(sc, 'Short answer: not yet. A higher cap at a stated sum is my offer.', sc.facts.slice(0, 2)),
      variant: m.variantPrompt(sc, 'Short answer: not yet. A higher cap at a stated sum is my offer.'),
    };
    expect(Object.keys(built)).toEqual(Object.keys(beforeRounds));
    expect(built).toEqual(beforeRounds);
  });
});

describe('the wording prompt', () => {
  test('the writer is never sent a notice, a label, the reveal or the reasoning', () => {
    const every = [...(['guided', 'supported', 'independent'] as const).flatMap((l) => content.seeds(l)), content.sampleScenario()];
    expect(every.map((x) => x.id)).toContain('friday-signature');
    for (const sc of every) {
      for (const point of sc.points) {
        const card = content.habit(point.habit);
        const crit = card.criteria.find((c) => c.id === point.target)!;
        for (const say of ['nudge', 'smaller'] as const) {
          for (const gap of ['none', 'missing_idea', 'misapplied', 'misconception', 'incomplete'] as const) {
            const a: FollowUpAsk = { ...ask, s: sc, card, point, say, gap, line: say === 'nudge' ? crit.nudge : crit.smaller_steps[0] };
            const { system, user } = followUpPrompt(a);
            const all = system + user;
            for (const n of point.notices) {
              expect(all).not.toContain(n.text);
              expect(all).not.toContain(n.label);
            }
            expect(all).not.toContain(point.reveal);
            expect(all).not.toContain(crit.reasoning);
            if (point.press) {
              expect(all).not.toContain(point.press.question);
              expect(all).not.toContain(point.press.tell);
            }
          }
        }
      }
    }
  });

  test('it carries the voice rules, the question, the answer, the recent turns and the line as the substance', () => {
    const { system, user } = followUpPrompt({ ...ask, recent: ['mentor: An earlier line.', 'learner: An earlier answer.'] });
    expect(system).toContain(VOICE_FOLLOW_UP_RULES);
    expect(user).toContain(spec0.question);
    expect(user).toContain(ANSWER);
    expect(user).toContain('learner: An earlier answer.');
    expect(user).toContain(`The substance to carry, and nothing beyond it: ${crit0.nudge}`);
    expect(system).toMatch(/at most two sentences/i);
    expect(system).toMatch(/say nothing that answers the question/i);
    expect(system).toMatch(/no praise/i);
    expect(system).toMatch(/at most one question/i);
    expect(system).not.toMatch(/exactly one question/i);
    const smaller = followUpPrompt({ ...ask, say: 'smaller', line: crit0.smaller_steps[0] });
    expect(smaller.system).toMatch(/exactly one question/i);
  });

  test('the wording leads the learner to question their own answer', () => {
    expect(QUESTION_OWN_ANSWER.length).toBeGreaterThan(10);
    for (const say of ['nudge', 'smaller'] as const) expect(followUpPrompt({ ...ask, say }).system).toContain(QUESTION_OWN_ANSWER);
  });

  test("the wording rule for each level is in the prompt, and a misconception brings the card's misconceptions", () => {
    expect(LEVEL_WORDING).toEqual({
      guided: "Concrete: use this situation's own people and terms. The question is about this situation and no other.",
      supported: 'Plain.',
      independent: 'Brief: one short sentence.',
    });
    for (const level of ['guided', 'supported', 'independent'] as const) {
      const { system } = followUpPrompt({ ...ask, level });
      expect(system).toContain(LEVEL_WORDING[level]);
      for (const other of ['guided', 'supported', 'independent'] as const) if (other !== level) expect(system).not.toContain(LEVEL_WORDING[other]);
    }
    expect(card0.misconceptions.length).toBeGreaterThan(0);
    const mis = followUpPrompt({ ...ask, gap: 'misconception' });
    for (const m of card0.misconceptions) expect(mis.system + mis.user).toContain(m);
    expect(mis.system).toContain(`- ${BRINGS_OUT_FACT}`);
    expect(mis.system + mis.user).toContain('Misconceptions the answer may rest on:');
    for (const gap of ['none', 'missing_idea', 'misapplied', 'incomplete'] as const) {
      const other = followUpPrompt({ ...ask, gap });
      for (const m of card0.misconceptions) expect(other.system + other.user).not.toContain(m);
    }
  });

  test('rules for an own scenario, when given, are in the role text', () => {
    const rules = 'Never invent a fact about the matter.';
    expect(followUpPrompt({ ...ask, rules }).system).toContain(rules);
    expect(followUpPrompt(ask).system).not.toContain(rules);
  });

  test('the prompt fits its slots at the answer cap', () => {
    const whole = loadContent(wholeSetRaw());
    const answer = 'a'.repeat(MAX_ANSWER_CHARS);
    const recent = Array.from({ length: 6 }, (_, i) => `${i % 2 ? 'learner' : 'mentor'}: ${'b'.repeat(MAX_ANSWER_CHARS)}`);
    const capOf = (...slots: (keyof typeof SLOTS)[]) => slots.reduce((n, k) => n + SLOTS[k] * CHARS_PER_TOKEN + 40, 0);
    let checked = 0;
    const scenarios = [...(['guided', 'supported', 'independent'] as const).flatMap((l) => whole.seeds(l)), whole.sampleScenario()];
    for (const sc of scenarios) {
      for (const point of sc.points) {
        const card = whole.habit(point.habit);
        const crit = card.criteria.find((c) => c.id === point.target)!;
        for (const say of ['nudge', 'smaller'] as const) {
          for (const level of ['guided', 'independent'] as const) {
            const a: FollowUpAsk = { s: sc, card, point, say, line: say === 'nudge' ? crit.nudge : crit.smaller_steps.at(-1)!, gap: 'misconception', answer, recent, level, rules: 'r'.repeat(300) };
            const { system, user } = followUpPrompt(a);
            expect(user).toContain(answer);
            expect(system.length).toBeLessThanOrEqual(capOf('role', 'card'));
            expect(user.length).toBeLessThanOrEqual(capOf('scenario', 'point', 'conversation', 'answer'));
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(scenarios.reduce((n, sc) => n + sc.points.length, 0) * 4);
    expect(checked).toBeGreaterThan(0);
  });
});

describe('what makes no call', () => {
  test('"I\'m not sure" and the help buttons say the card\'s line and make no call', async () => {
    let st = pressUnsure(open(), content, 4);
    expect(st.points[0].turns.slice(-2)).toEqual([
      { role: 'learner', text: UNSURE_TEXT },
      { role: 'mentor', kind: 'nudge', text: crit0.nudge },
    ]);
    st = pressHelp(open(), content, 'smaller', 4);
    expect(st.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'smaller', text: crit0.smaller_steps[0] });
    st = pressHelp(open(), content, 'nudge', 4);
    expect(st.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
    // Typed, "I'm not sure" is the button.
    const p = scripted([followUp(WORDED)]);
    const r = await submitAnswer(open(), content, "i'm NOT sure", p, 4);
    expect(r.state.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'nudge', text: crit0.nudge });
    expect(p.calls).toHaveLength(0);
  });

  test('with wording switched off no follow-up call is ever made', async () => {
    wording(false);
    const p = scripted([miss('missing_idea'), miss('incomplete'), miss('misconception'), followUp(WORDED), followUp(WORDED), followUp(WORDED)]);
    let st = open();
    for (const a of ['one', 'two', 'three']) st = (await submitAnswer(st, content, a, p, 5)).state;
    expect(purposes(p)).toEqual(['read_answer', 'read_answer', 'read_answer']);
    const said = st.points[0].turns.filter((t) => t.kind === 'nudge' || t.kind === 'smaller');
    expect(said.map((t) => t.text)).toEqual([crit0.nudge, crit0.smaller_steps[0]]);
    expect(said.some((t) => 'worded' in t)).toBe(false);
    expect(st.points[0].turns.at(-1)).toMatchObject({ kind: 'reveal' });
  });

  test('the reveal is never worded', async () => {
    const p = scripted([miss('missing_idea'), followUp(WORDED), miss('missing_idea'), followUp('You have the customer. Who takes the first call next year?'), miss('missing_idea'), followUp(WORDED)]);
    let st = open();
    for (const a of ['one', 'two', 'three']) st = (await submitAnswer(st, content, a, p, 5)).state;
    expect(purposes(p)).toEqual(['read_answer', 'follow_up', 'read_answer', 'follow_up', 'read_answer']);
    expect(st.points[0].turns.at(-1)).toEqual({ role: 'mentor', kind: 'reveal', text: `${spec0.reveal}\n\n${crit0.reasoning}` });
  });
});
