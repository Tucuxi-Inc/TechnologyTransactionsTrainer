import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { CHARS_PER_TOKEN, MODEL_NOTE_SHOWN_CHARS, SLOTS } from '@/engine/budget';
import { ENDING_TEXT, OPEN_TO_PRACTICE } from '@/engine/ladder';
import { PARTIAL_ANSWER_RULE, sessionNarrativePrompt, VOICE_BASE_RULES, VOICE_NARRATIVE_RULES } from '@/engine/prompts';
import { grades, NARRATIVE_MAX_TOKENS, narrativeRows, readBackRows, streamedNarrative, tellSession, withoutQuestions, type NarrativeRow } from '@/engine/readback';
import { startSession, type PointState, type SessionState } from '@/engine/session';
import type { QuoteSpan } from '@/engine/quote';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider } from '@/provider/types';

const content = testContent();
const s = content.scenario('friday-signature');
const span = (answer: number, text: string): QuoteSpan => ({ answer, start: 0, end: text.length, text });
const narrated = (reply: unknown) => ({ purpose: 'reflect_narrative' as const, reply });

/** Point 0 unaided, placed Expert by the model; point 1 after a nudge, placed Expert (capped to Competent); point 2 shown. */
const ANSWERS = ['ZEBRA support and finance carry it', 'QUOKKA it is the quarter end', 'OCELOT we could say no'];
const closed = (): PointState[] => [
  {
    followUps: 0, help: [], outcome: 'unaided', done: true, pending: false,
    turns: [{ role: 'learner', text: ANSWERS[0] }],
    read: { found: [span(0, ANSWERS[0]), null, null], placement: 'expert', reason: 'REASONLEAK one', dropped: 0 },
  },
  {
    followUps: 1, help: ['nudge'], outcome: 'with_help', done: true, pending: false,
    turns: [{ role: 'learner', text: 'PANGOLIN not sure' }, { role: 'learner', text: ANSWERS[1] }],
    read: { found: [span(1, ANSWERS[1]), span(1, 'quarter end'), null], placement: 'expert', reason: null, dropped: 0 },
  },
  {
    followUps: 2, help: ['nudge', 'smaller'], outcome: 'shown', done: true, pending: false,
    turns: [{ role: 'learner', text: ANSWERS[2] }],
    read: { found: [null, null, null], placement: null, reason: null, dropped: 0 },
  },
];
const inReflect = (over: Partial<SessionState> = {}): SessionState => ({
  ...startSession(s, 'guided', 1, 'sess'),
  stage: 'reflect',
  points: closed(),
  draft: 'MARMOT the draft reply',
  variantReply: null,
  ...over,
});

describe('narrativeRows and the narrative prompt', () => {
  test('the narrative prompt is built only from how the points ended', () => {
    const rows = narrativeRows(inReflect(), content);
    const label = (pi: number, i: number) => s.points[pi].notices[i].label;
    expect(rows).toEqual([
      { habit: content.habit(s.points[0].habit).name, ending: 'unaided', rung: 'expert', found: [label(0, 0)], open: [label(0, 1), label(0, 2)] },
      { habit: content.habit(s.points[1].habit).name, ending: 'with_help', rung: 'competent', found: [label(1, 0), label(1, 1)], open: [label(1, 2)] },
      { habit: content.habit(s.points[2].habit).name, ending: 'shown', rung: null, found: [], open: s.points[2].notices.map((n) => n.label) },
    ]);
    const { system, user } = sessionNarrativePrompt(rows);
    const all = system + user;
    for (const r of rows) expect(all).toContain(r.habit);
    for (const word of ['ZEBRA', 'QUOKKA', 'OCELOT', 'PANGOLIN', 'MARMOT', 'REASONLEAK']) expect(all).not.toContain(word);
    // The voice rules that apply to a narrative: not the partial-answer rule (it is for replies in
    // conversation), not the question rule (it must not ask) and not the own-words rule (it has no
    // learner words). The base rules keep their text for every other prompt.
    expect(system).toContain(VOICE_NARRATIVE_RULES);
    expect(system).not.toContain(VOICE_BASE_RULES);
    expect(system).not.toMatch(/one question at a time/i);
    expect(system).not.toMatch(/own words/i);
    expect(system).toContain('- Never give generic praise.');
    expect(system).toContain('- Never use the words "wrong" or "incorrect". A miss is "not yet".');
    expect(system).not.toContain(PARTIAL_ANSWER_RULE);
    expect(system).not.toContain('you have half of it');
    expect(system).toContain(
      'Write two or three sentences of plain text: where the learner was strongest and what stays open. Speak of answers, not of the learner as a level. No numbers, scores or percentages.',
    );
    // The capped rung, never the model's own: point 1 needed a nudge.
    expect(user.split('\n').filter((l) => l.includes(rows[1].habit)).join('\n')).toContain('Competent');
    expect(user.split('\n').filter((l) => l.includes(rows[1].habit)).join('\n')).not.toContain('Expert');
  });

  test('a point credited before its read existed gives no found or open labels', () => {
    const points = closed();
    delete points[0].read;
    expect(narrativeRows(inReflect({ points }), content)[0]).toMatchObject({ rung: null, found: [], open: [] });
  });

  test('a credit whose read has no checked key specific gives no found or open labels', () => {
    const points = closed();
    points[0] = { ...points[0], read: { found: [null, span(0, ANSWERS[0]), null], placement: 'expert', reason: null, dropped: 1 } };
    expect(narrativeRows(inReflect({ points }), content)[0]).toMatchObject({ ending: 'unaided', rung: null, found: [], open: [] });
  });

  test('each row says what happened in plain words: found and open for a credit with a read, shown, not assessed, or only found', () => {
    const habit = (i: number) => content.habit(s.points[i].habit).name;
    const label = (pi: number, i: number) => s.points[pi].notices[i].label;
    const lineOf = (user: string, h: string) => user.split('\n').find((l) => l.includes(h))!;
    const points = closed();
    const { user } = sessionNarrativePrompt(narrativeRows(inReflect({ points }), content));
    // Unaided, with a read: how it went, what the answer showed and what stayed open.
    expect(lineOf(user, habit(0))).toBe(
      `${habit(0)}: the answer found the key idea at the first ask, with no help. It showed: ${label(0, 0)}. Still open: ${label(0, 1)}; ${label(0, 2)}. It reads as Expert.`,
    );
    expect(lineOf(user, habit(1))).toBe(
      `${habit(1)}: the answer found the key idea after the mentor's follow-up. It showed: ${label(1, 0)}; ${label(1, 1)}. Still open: ${label(1, 2)}. It reads as Competent.`,
    );
    // Shown: the learner did not find it, and no label is carried as if it were found or open.
    expect(lineOf(user, habit(2))).toBe(`${habit(2)}: the learner was shown the answer and did not find it.`);

    // Moved on: not assessed, whatever the reading found.
    const moved = closed();
    moved[0] = { ...moved[0], outcome: null, read: { found: [null, span(0, ANSWERS[0]), null], placement: 'novice', reason: null, dropped: 0 } };
    expect(lineOf(sessionNarrativePrompt(narrativeRows(inReflect({ points: moved }), content)).user, habit(0))).toBe(`${habit(0)}: not assessed; the learner moved on.`);

    // Credited with no checked read: only that it was found, unaided or with help.
    const legacy = closed();
    delete legacy[0].read;
    delete legacy[1].read;
    legacy[1] = { ...legacy[1], pressed: true };
    const old = sessionNarrativePrompt(narrativeRows(inReflect({ points: legacy }), content)).user;
    expect(lineOf(old, habit(0))).toBe(`${habit(0)}: the learner found the key idea at the first ask, with no help.`);
    expect(lineOf(old, habit(1))).toBe(`${habit(1)}: the learner found the key idea after the mentor's follow-up.`);

    // A pressed credit with a read says the mentor asked one more question after the key idea was found.
    const pressed = closed();
    pressed[0] = { ...pressed[0], pressed: true };
    expect(lineOf(sessionNarrativePrompt(narrativeRows(inReflect({ points: pressed }), content)).user, habit(0))).toBe(
      `${habit(0)}: the answer found the key idea at the first ask, with no help, and the mentor then asked one more question about a specific it left out. It showed: ${label(0, 0)}. Still open: ${label(0, 1)}; ${label(0, 2)}. It reads as Competent.`,
    );
  });

  test('the narrative says of a whole-only point that the call was to do less', () => {
    const habit = content.habit(s.points[0].habit).name;
    const points = closed();
    // Closed on the whole habit where less was the call: no key tick, the whole habit's words, placed by the model.
    points[0] = { ...points[0], wholeOnly: true, wholeAsked: true, read: { found: [null, null, null], placement: 'expert', reason: null, dropped: 0, whole: span(0, ANSWERS[0]) } };
    const rows = narrativeRows(inReflect({ points }), content);
    expect(rows[0]).toMatchObject({ habit, ending: 'unaided', rung: 'competent', wholeOnly: true });
    const line = sessionNarrativePrompt(rows).user.split('\n').find((l) => l.includes(habit))!;
    expect(line).toBe(`${habit}: the call here was to do less; the answer did the whole habit, and the mentor said so.`);
    expect(line).not.toContain('key idea');
    // Every other row is as it was, and holds no such mark.
    expect(rows[1]).not.toHaveProperty('wholeOnly');
    // The read back shows the words that did the whole habit, placed Competent at most.
    expect(readBackRows(inReflect({ points }), content)[0]).toMatchObject({ rung: 'competent', words: ANSWERS[0] });
  });

  test('a call made after the neutral question is said as it happened, and one pressed in full that was asked reads as without it', () => {
    const habit = content.habit(s.points[0].habit).name;
    const lineOf = (points: PointState[]) => sessionNarrativePrompt(narrativeRows(inReflect({ points }), content)).user.split('\n').find((l) => l.includes(habit))!;
    const afterQuestion = closed();
    afterQuestion[0] = { ...afterQuestion[0], pressed: true, wholeAsked: true, read: { ...afterQuestion[0].read!, whole: span(0, 'support') } };
    const line = lineOf(afterQuestion);
    expect(line).toBe(`${habit}: the answer did the whole habit; asked how hard the point was worth pressing, it then made the call.`);
    expect(line).not.toMatch(/first ask|left out/);
    const asked = closed();
    asked[0] = { ...asked[0], asked: true, read: { ...asked[0].read!, holdsBack: span(0, 'support') } };
    expect(lineOf(asked)).toBe(lineOf(closed()));
  });

  test('the narrative instruction forbids a question, a share, anything the rows do not say, and calling a shown point found', () => {
    const { system } = sessionNarrativePrompt(narrativeRows(inReflect(), content));
    expect(system).toContain('Do not ask a question.');
    expect(system).toContain('Do not say what share or fraction of anything was found, such as "half".');
    expect(system).toContain('Say only what the rows below say.');
    expect(system).toContain('A point the learner was shown was not found by the learner: never describe it as answered or found.');
  });

  test('the narrative prompt fits its slot with six points', () => {
    const long = 'L'.repeat(80);
    const rows: NarrativeRow[] = Array.from({ length: 6 }, (_, i) => ({
      habit: `Habit number ${i} ${'h'.repeat(60)}`,
      ending: 'with_help_pressed' as const,
      rung: 'competent' as const,
      found: [long, long],
      open: [long, long, long],
    }));
    const p = sessionNarrativePrompt(rows);
    expect(p.user.length).toBeLessThanOrEqual(SLOTS.point * CHARS_PER_TOKEN + 'POINT\n'.length);
    for (let i = 0; i < 6; i++) expect(p.user).toContain(`Habit number ${i}`);
    expect(p.user.split('\n').length).toBe(1 + 6);
  });
});

describe('tellSession', () => {
  test('a narrative is stored trimmed', async () => {
    const long = `${'Your answers on who else is affected were the strongest. '.repeat(20)}`;
    const p = new ScriptedProvider([narrated(`  ${long}  `)]);
    const deltas: string[] = [];
    const r = await tellSession(inReflect(), content, p, 50, (d) => deltas.push(d));
    expect(r.state.narrative!.length).toBeLessThanOrEqual(MODEL_NOTE_SHOWN_CHARS);
    expect(r.state.narrative).toMatch(/strongest\.$/);
    expect(r.state.updatedAt).toBe(50);
    expect(deltas.join('')).toBe(`  ${long}  `);
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].purpose).toBe('reflect_narrative');
    expect(NARRATIVE_MAX_TOKENS).toBe(250);
    const q = new ScriptedProvider([narrated('Short and plain.')]);
    expect((await tellSession(inReflect(), content, q, 51)).state.narrative).toBe('Short and plain.');
  });

  test("a written session's narrative may name a rung: the own session's rule does not apply to it (R3)", async () => {
    const text = 'Point one reads as Competent. The answers sit at the Expert level on who else is affected.';
    const r = await tellSession(inReflect(), content, new ScriptedProvider([narrated(text)]), 50);
    expect(r.state.narrative).toBe(text);
  });

  test('a failed narrative is stored as null and raises no failure', async () => {
    for (const reply of [{ fail: 'network' }, { fail: 'timeout' }, { fail: 'truncated' }, { fail: 'auth' }, '   ']) {
      const st = inReflect();
      const r = await tellSession(st, content, new ScriptedProvider([narrated(reply)]), 50);
      expect(Object.keys(r)).toEqual(['state']);
      expect(r.state).toEqual({ ...st, narrative: null, updatedAt: 50 });
    }
  });

  test('a cancelled narrative is left to ask again', async () => {
    const st = inReflect();
    const ctl = new AbortController();
    const pending = tellSession(st, content, new ScriptedProvider([narrated({ hang: true })]), 50, undefined, ctl.signal);
    ctl.abort();
    const r = await pending;
    expect(Object.keys(r)).toEqual(['state']);
    expect(r.state).toBe(st);
    expect(r.state.narrative).toBeUndefined();
    const again = await tellSession(r.state, content, new ScriptedProvider([narrated('Asked again.')]), 51);
    expect(again.state.narrative).toBe('Asked again.');
  });

  test('with no closed point that has a checked read there is nothing true to say: no call, and null is stored', async () => {
    // A session stored before the read: every point closed, none with a read.
    const legacy = closed();
    for (const p of legacy) delete p.read;
    // And a credit whose read never checked its key specific counts as no read.
    legacy[1] = { ...legacy[1], read: { found: [null, null, null], placement: 'expert', reason: null, dropped: 3 } };
    const st = inReflect({ points: legacy });
    const p = new ScriptedProvider([narrated('Should not be asked.')]);
    const r = await tellSession(st, content, p, 50);
    expect(p.calls).toHaveLength(0);
    expect(r.state.narrative).toBeNull();
    expect(r.state.updatedAt).toBe(50);
    // One checked read is enough to ask.
    const one = closed();
    delete one[1].read;
    delete one[2].read;
    const q = new ScriptedProvider([narrated('Told.')]);
    expect((await tellSession(inReflect({ points: one }), content, q, 51)).state.narrative).toBe('Told.');
    expect(q.calls).toHaveLength(1);
  });

  test('a narrative session whose points were all shown has nothing found to speak of: no call, even with reads', async () => {
    const shown = closed().map((p) => ({ ...p, outcome: 'shown' as const, read: { found: [null, null, null], placement: null, reason: null, dropped: 0 } }));
    const p = new ScriptedProvider([narrated('Should not be asked.')]);
    const r = await tellSession(inReflect({ points: shown }), content, p, 50);
    expect(p.calls).toHaveLength(0);
    expect(r.state.narrative).toBeNull();
    // Moved on with a read that found something is not credited either.
    const moved = shown.map((p) => ({ ...p, outcome: null, read: { ...p.read, found: [null, span(0, ANSWERS[0]), null] } }));
    const q = new ScriptedProvider([narrated('Should not be asked.')]);
    expect((await tellSession(inReflect({ points: moved }), content, q, 50)).state.narrative).toBeNull();
    expect(q.calls).toHaveLength(0);
  });

  test('a provider that throws is a narrative of null, never a failure; a throw after a cancel leaves it to ask again', async () => {
    const throwing = new ScriptedProvider([]);
    throwing.text = () => Promise.reject(new Error('boom'));
    const st = inReflect();
    const r = await tellSession(st, content, throwing, 50);
    expect(Object.keys(r)).toEqual(['state']);
    expect(r.state).toEqual({ ...st, narrative: null, updatedAt: 50 });
    const ctl = new AbortController();
    ctl.abort();
    expect((await tellSession(st, content, throwing, 50, undefined, ctl.signal)).state).toBe(st);
  });

  test('a narrative that ends in a question is stored without it; one that is only a question is stored as null', async () => {
    const p = new ScriptedProvider([narrated(GEMMA)]);
    // The question goes, and so does the share sentence ("half"): the filter that never grades or counts.
    expect((await tellSession(inReflect(), content, p, 50)).state.narrative).toBe(GEMMA_KEPT.replace(' You have half of the offer section: the yes-if is there.', ''));
    const q = new ScriptedProvider([narrated('Which part of the offer should we look at first?')]);
    expect((await tellSession(inReflect(), content, q, 50)).state.narrative).toBeNull();
  });

  test('no call outside Reflect or once a narrative exists', async () => {
    for (const st of [
      inReflect({ stage: 'advise' }),
      inReflect({ stage: 'done' }),
      inReflect({ stage: 'analyse' }),
      inReflect({ narrative: 'Already told.' }),
      inReflect({ narrative: null }),
    ]) {
      const p = new ScriptedProvider([narrated('Should not be asked.')]);
      const r = await tellSession(st, content, p, 50);
      expect(r.state).toBe(st);
      expect(p.calls).toHaveLength(0);
    }
  });
});

// The gemma narrative seen in task 11 (new session): four statements, the share wording, and a
// closing question. Reconstructed around the two phrases the run log quotes verbatim.
const GEMMA_KEPT = [
  'Your answer on who else is affected named support and finance, and saw that neither team has seen the term.',
  'On why Friday, you tied the date to the quarter end and told it apart from a date Northwind needs.',
  'You have half of the offer section: the yes-if is there.',
  'The cap is now a stated number.',
].join(' ');
const GEMMA = `${GEMMA_KEPT}\nWhich specific part of the offer should we look at first?`;
// The shape of the Opus narrative seen in task 11: three plain sentences, no question.
const OPUS =
  'Your answers were strongest on where the Friday date comes from: you tied it to the quarter end, not to anything Northwind needs. On who else is affected, support and finance were named once asked. What stays open is the cost of moving the date, and a stated number for the cap.';

describe('withoutQuestions', () => {
  test('drops every sentence that ends in a question mark and keeps the rest as written', () => {
    expect(withoutQuestions(GEMMA)).toBe(GEMMA_KEPT);
    expect(withoutQuestions(OPUS)).toBe(OPUS);
    expect(withoutQuestions('Which part should we look at first?')).toBeNull();
    expect(withoutQuestions('What next? And then?\n  ')).toBeNull();
    // A question in the middle of a line goes; the sentences around it stay.
    expect(withoutQuestions('The date is the quarter end. Why does it matter? The cap stays open.')).toBe('The date is the quarter end. The cap stays open.');
    // A question closed by a quotation mark is still a question.
    expect(withoutQuestions('The cap stays open. "What would you offer?"')).toBe('The cap stays open.');
  });
});

describe('the question guard catches malformed questions too', () => {
  test('a sentence holding a question mark anywhere is dropped, stored and streamed', () => {
    for (const [text, kept] of [
      ['The cap stays open. **What would you add next?**', 'The cap stays open.'],
      ['The cap stays open. What next?Then go.', 'The cap stays open.'],
      ['The cap stays open. What would you add next？ The date is the quarter end.', 'The cap stays open. The date is the quarter end.'],
      ['The cap stays open. 次は？', 'The cap stays open.'],
    ] as const) {
      expect(withoutQuestions(text)).toBe(kept);
      // Streamed: once the whole text has arrived and a sentence follows it, no question shows.
      const streamed = streamedNarrative(`${text} Next.`);
      expect(streamed).not.toMatch(/[?？]/);
      expect(streamed.startsWith(kept)).toBe(true);
    }
    expect(withoutQuestions('**What would you add next?**')).toBeNull();
  });

  test('an abbreviation does not end a sentence: "U.S. law" stays whole, and a question holding it goes whole', () => {
    expect(withoutQuestions('The deal is under U.S. law. The cap stays open.')).toBe('The deal is under U.S. law. The cap stays open.');
    // Chosen: a stop followed by a word in lower case is not a sentence end, so no fragment is left behind.
    expect(withoutQuestions('Under U.S. law is the cap enforceable? The cap stays open.')).toBe('The cap stays open.');
    // While streaming, "U.S. " is not yet a finished sentence.
    expect(streamedNarrative('Under U.S. law')).toBe('');
    expect(streamedNarrative('Under U.S. law is it fine? The')).toBe('');
  });

  test('a full stop after a single capital that follows a full stop or starts a word does not end a sentence, whatever follows', () => {
    expect(withoutQuestions('Is it U.S. Law? The cap stays open.')).toBe('The cap stays open.');
    expect(streamedNarrative('Is it U.S. Law? The cap stays open. More')).toBe('The cap stays open.');
    for (let i = 0; i <= 'Is it U.S. Law? The cap'.length; i++) expect(streamedNarrative('Is it U.S. Law? The cap'.slice(0, i))).not.toContain('U.S.');
    expect(withoutQuestions('The deal is under U.S. Law. The cap stays open.')).toBe('The deal is under U.S. Law. The cap stays open.');
  });

  test('a one-letter word after a space ends its sentence as usual: only an initialism\'s last stop does not', () => {
    const text = 'The cap sits in Schedule B. Why does it matter?';
    expect(withoutQuestions(text)).toBe('The cap sits in Schedule B.');
    expect(streamedNarrative(`${text} The cap stays open.`)).toBe('The cap sits in Schedule B.');
    expect(withoutQuestions('Is it U.S. Law? The cap stays open.')).toBe('The cap stays open.');
    expect(withoutQuestions('The U.K. Act applies. Why?')).toBe('The U.K. Act applies.');
  });

  test('sentences left on a line are joined by one space, and a dropped paragraph leaves one blank line, not two', () => {
    expect(withoutQuestions('The date is set.\n\nWhy does it matter?\n\nThe cap stays open.')).toBe('The date is set.\n\nThe cap stays open.');
    expect(withoutQuestions('The date is set.  Why?  The cap stays open.')).toBe('The date is set. The cap stays open.');
    expect(withoutQuestions('The date is set.\r\n\r\nWhy?\r\n\r\nThe cap stays open.')).toBe('The date is set.\n\nThe cap stays open.');
  });
});

describe('the filter for model text that must never grade or count', () => {
  // One sentence per pattern, each kept between two plain sentences.
  const GRADING = [
    ['a percent sign', 'About 60% of the specifics were found.'],
    ['the word percent', 'That is forty percent of the point.'],
    ['N of M', 'The answer found 2 of 3 things.'],
    ['N out of M', 'It got 1 out of 3.'],
    ['N/M', 'That makes it 2/3 done.'],
    ['score', 'Your score here is good.'],
    ['rank', 'This would rank near the top.'],
    ['streak', 'You are on a streak.'],
    ['half', 'You have half of the offer.'],
    ['you are a novice', 'You are a novice at this.'],
    ['you are competent', 'You are competent with dates.'],
    ['you are an expert', 'Here you are an expert.'],
    ['you are a beginner', 'YOU ARE A BEGINNER still.'],
  ] as const;
  const BEFORE = 'Your answer tied Friday to the quarter end.';
  const AFTER = 'The cap stays open.';

  test.each(GRADING)('%s: the sentence is graded, and the narrative drops it, stored and streamed', async (_name, sentence) => {
    expect(grades(sentence)).toBe(true);
    expect(grades(sentence.toLowerCase())).toBe(true);
    const text = `${BEFORE} ${sentence} ${AFTER}`;
    const p = new ScriptedProvider([narrated(text)]);
    expect((await tellSession(inReflect(), content, p, 50)).state.narrative).toBe(`${BEFORE} ${AFTER}`);
    expect(streamedNarrative(`${text} More.`)).toBe(`${BEFORE} ${AFTER}`);
    // Nothing left: null, as for a narrative that was only a question.
    const q = new ScriptedProvider([narrated(sentence)]);
    expect((await tellSession(inReflect(), content, q, 50)).state.narrative).toBeNull();
  });

  const SPARED = ['Support runs 24/7 under the plan.', 'The deal closes on 11/22.', 'It slips into the second half of the quarter.', 'You named who ranks first among the risks.'];
  const STILL = ['You found 2/3.', 'You have half of it.', 'Your ranking is high.'];
  test.each(SPARED)('an ordinary sentence survives, stored and streamed: %s', async (sentence) => {
    expect(grades(sentence)).toBe(false);
    const text = `${BEFORE} ${sentence} ${AFTER}`;
    const p = new ScriptedProvider([narrated(text)]);
    expect((await tellSession(inReflect(), content, p, 50)).state.narrative).toBe(text);
    expect(streamedNarrative(`${text} More.`)).toBe(text);
  });
  test.each(STILL)('still dropped: %s', async (sentence) => {
    expect(grades(sentence)).toBe(true);
    const p = new ScriptedProvider([narrated(`${BEFORE} ${sentence} ${AFTER}`)]);
    expect((await tellSession(inReflect(), content, p, 50)).state.narrative).toBe(`${BEFORE} ${AFTER}`);
  });

  test('the texts the real runs produced pass through unchanged', async () => {
    // Opus at task 11: the narrative shape and the reasons, with "Friday", "quarter end" and "Competent" in them.
    const reasons = [
      'This reads as Competent because the list came with a prompt; it would move up if you named support and finance on your own before answering the deal question, and said what each needs to see before signing.',
      '…finds the true anchor of the date, and it would move up by also weighing what slipping past Friday would actually cost…',
      'The answer reads at Competent because it suggests an alternative to a plain yes, and adding a line on why that condition matters would move it to "Offers a short, specific condition up front and says why it matters."',
      'This answer reached the key idea with no further question. The mentor asked one more question for a specific it left out, so it reads as Competent at most.',
    ];
    for (const r of [OPUS, ...reasons]) expect(grades(r)).toBe(false);
    const p = new ScriptedProvider([narrated(OPUS)]);
    expect((await tellSession(inReflect(), content, p, 50)).state.narrative).toBe(OPUS);
  });
});

describe('streamedNarrative', () => {
  test('a stream growing through "A. B? C." shows only finished sentences that are not questions', () => {
    const full = 'Support and finance were named. Which part next? The cap stays open.';
    const shown = Array.from({ length: full.length + 1 }, (_, i) => streamedNarrative(full.slice(0, i)));
    // The question never shows, not even part of it.
    for (const t of shown) expect(t).not.toMatch(/Which|part next|\?/);
    // The first sentence shows once it has ended, before the last one arrives.
    const firstAt = shown.findIndex((t) => t === 'Support and finance were named.');
    expect(firstAt).toBeGreaterThan(0);
    expect(firstAt).toBeLessThan(full.indexOf('The cap'));
    // An unfinished sentence is held back until it ends.
    expect(streamedNarrative('Support and fin')).toBe('');
    expect(streamedNarrative('Support and finance were named. The cap st')).toBe('Support and finance were named.');
    // Every shown text is a prefix of what will be stored.
    const stored = withoutQuestions(full)!;
    for (const t of shown) expect(stored.startsWith(t)).toBe(true);
    expect(stored).toBe('Support and finance were named. The cap stays open.');
  });
});

describe('readBackRows', () => {
  test('readBackRows quotes the words that credited each point, and nothing for a point never credited', () => {
    const habit = (i: number) => content.habit(s.points[i].habit).name;
    expect(readBackRows(inReflect(), content)).toEqual([
      // The key specific's words; the count lives in the opened read, not here.
      { point: 0, habit: habit(0), ended: ENDING_TEXT.unaided, rung: 'expert', words: ANSWERS[0] },
      // Capped: a nudge keeps it at Competent; the words are the key specific's, not the later ones.
      { point: 1, habit: habit(1), ended: ENDING_TEXT.with_help, rung: 'competent', words: ANSWERS[1] },
      // Shown: never placed, and open to practice again rather than a quote.
      { point: 2, habit: habit(2), ended: ENDING_TEXT.shown, rung: null, words: OPEN_TO_PRACTICE },
    ]);

    // Moved on, not assessed: no words, no rung, though the reading found something.
    const moved = closed();
    moved[0] = { ...moved[0], outcome: null, read: { found: [null, span(0, ANSWERS[0]), null], placement: 'novice', reason: null, dropped: 0 } };
    expect(readBackRows(inReflect({ points: moved }), content)[0]).toEqual({
      point: 0, habit: habit(0), ended: ENDING_TEXT.moved_on, rung: null, words: null,
    });

    // Credited before the read existed: how it ended, and nothing the app did not check.
    const legacy = closed();
    delete legacy[0].read;
    delete legacy[2].read;
    const rows = readBackRows(inReflect({ points: legacy }), content);
    expect(rows[0]).toEqual({ point: 0, habit: habit(0), ended: ENDING_TEXT.unaided, rung: null, words: null });
    expect(rows[2]).toEqual({ point: 2, habit: habit(2), ended: ENDING_TEXT.shown, rung: null, words: OPEN_TO_PRACTICE });

    // A credit whose read has no checked key specific predates it: treated as no read.
    const unchecked = closed();
    unchecked[0] = { ...unchecked[0], read: { found: [null, null, null], placement: 'expert', reason: null, dropped: 2 } };
    expect(readBackRows(inReflect({ points: unchecked }), content)[0]).toMatchObject({ ended: ENDING_TEXT.unaided, rung: null, words: null });

    // A point still open has no row.
    const open = closed();
    open[2] = { ...open[2], done: false, outcome: null };
    expect(readBackRows(inReflect({ points: open }), content).map((r) => r.point)).toEqual([0, 1]);
  });
});

describe('the narrative opens with the observation, not with praise', () => {
  test('the stored narrative is the trimmed one, and it is what streamed: the learner never read the opener', async () => {
    const told = 'I like how you started with who carries the risk. The second point came after a nudge.';
    const deltas: string[] = [];
    const r = await tellSession(inReflect(), content, new ScriptedProvider([narrated(told)]), 50, (d) => deltas.push(d));
    expect(r.state.narrative).toBe('You started with who carries the risk. The second point came after a nudge.');
    expect(deltas.join('')).toBe(r.state.narrative);
    // What the page shows while streaming is shaped from the trimmed stream.
    expect(streamedNarrative(deltas.join(''))).toBe('You started with who carries the risk.');
  });
});

describe('a narrative stream that did not finish shows nothing it was holding', () => {
  const providerThat = (end: 'cancel' | 'throw' | 'ok'): Provider => {
    const scripted = new ScriptedProvider([]);
    return {
      id: 'scripted', model: 'scripted', listModels: () => scripted.listModels(), structured: (req) => scripted.structured(req),
      text: (req) => {
        req.onText?.('I like how you started with who carries the risk.');
        if (end === 'throw') return Promise.reject(new Error('the call broke'));
        return Promise.resolve(end === 'cancel' ? { ok: false as const, reason: 'cancelled' as const, message: 'x' } : { ok: true as const, value: 'I like how you started with who carries the risk.' });
      },
    } as Provider;
  };
  test.each(['cancel', 'throw'] as const)('a call that ends by %s emits nothing', async (end) => {
    const out: string[] = [];
    await tellSession(inReflect(), content, providerThat(end), 50, (d) => out.push(d));
    expect(out).toEqual([]);
  });
  test('a call that completes emits everything, trimmed', async () => {
    const out: string[] = [];
    await tellSession(inReflect(), content, providerThat('ok'), 50, (d) => out.push(d));
    expect(out.join('')).toBe('You started with who carries the risk.');
  });
});
