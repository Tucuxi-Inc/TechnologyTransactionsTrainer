// Teach-back (Task 6): the first-year's question and the mentor's reading. Credit is decided on the device, only for quotes found in
// the learner's own words. Every provider here is scripted; no model is called. Cards are the frozen test content or a stub built
// from it with invented words.
import { describe, expect, test } from 'vitest';
import type { HabitCard } from '@/content/schema';
import { TEACH_BACK } from '@/config/thresholds';
import { CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import { estimateCalls, TEACH_BACK_CALLS, termPurposes } from '@/engine/calls';
import { UNSURE_TEXT } from '@/engine/quote';
import {
  askFirstYear, CASE_ASKS_PROBLEM, creditOf, FIRST_YEAR_MAX, PRAISE_PROBLEM, QUOTE_NOT_FOUND_PROBLEM, FirstYearSchema, firstYearPrompt, firstYearProblems, noteProblems, readTeachBack,
  FIRST_YEAR_ROLE, TEACH_NOTE_MAX, TEACH_READ_ROLE, teachReadPrompt, TeachReadSchema,
} from '@/engine/teachback';
import { MAX_REASKS, MAX_TRUNCATION_REASKS } from '@/provider/retry';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import type { Provider, Purpose } from '@/provider/types';
import { OTHER_SCRIPT_PROBLEM } from '@/engine/script-check';
import { testContent } from '@/test-content';

const content = testContent();
const cards = content.habits();

/** A card from the frozen content with every text the rules read replaced by invented words. */
const stub: HabitCard = {
  ...cards[0],
  id: 'stub-habit',
  name: 'Stub habit',
  one_line: 'Sigma tau upsilon phi chi psi omega rho pi omicron.',
  when_to_use: ['Alpha beta gamma delta epsilon zeta eta theta iota kappa.'],
  when_not: ['Lambda mu nu xi omicron pi rho sigma tau upsilon.'],
  key_ideas: ['A key idea in plain invented words.', 'A second key idea, also invented.'],
};

const EXPLANATION =
  'You reach for it when the buyer pushes back on a term but would agree with one condition. You leave it alone when the change is tiny and the business would sign as it stands.';
const CASE = 'A buyer asks for a small wording change to a notice clause and says it will sign either way.';
const QUESTION = 'Would you still offer a condition here?';
const ANSWER = 'No, I would not bother here, since a wording tweak to notices costs nothing and they sign regardless.';
const T = { explanation: EXPLANATION, caseText: CASE, question: QUESTION, answer: ANSWER };

const WHEN = 'pushes back on a term but would agree with one condition';
const WHEN_NOT = 'leave it alone when the change is tiny';
const ANSWERED = 'I would not bother here, since a wording tweak';
const NOTE = 'The explanation gives both sides: a pushback with a condition, and a tiny change the business would sign.';

const part = (quote: string, shown = true) => ({ shown, quote: shown ? quote : '' });
const reading = (over: Partial<{ when: { shown: boolean; quote: string }; when_not: { shown: boolean; quote: string }; answered: { shown: boolean; quote: string }; note: string }> = {}) => ({
  when: part(WHEN), when_not: part(WHEN_NOT), answered: part(ANSWERED), note: NOTE, ...over,
});
const readEntry = (reply: unknown): ScriptEntry => ({ purpose: 'teachback_read', reply });
const yearEntry = (reply: unknown): ScriptEntry => ({ purpose: 'teachback_question', reply });
const callsOf = (p: ScriptedProvider, purpose: Purpose) => p.calls.filter((c) => c.purpose === purpose).length;

describe('creditOf: the device decides', () => {
  test('a teach-back is credited only when when, when-not and the answer each have a quote found in the learner\'s words', () => {
    const r = creditOf(reading(), stub, T);
    expect(r.read.when).toEqual({ shown: true, quote: WHEN });
    expect(r.read.whenNot).toEqual({ shown: true, quote: WHEN_NOT });
    expect(r.read.answered).toEqual({ shown: true, quote: ANSWERED });
    expect(r.cardWords).toBe(false);
    // Each quote stands in the text it belongs to, as the learner wrote it.
    expect(EXPLANATION).toContain(r.read.when.quote);
    expect(EXPLANATION).toContain(r.read.whenNot.quote);
    expect(ANSWER).toContain(r.read.answered.quote);
    // Any one part the model does not mark leaves the others standing and the teach-back not taught.
    for (const key of ['when', 'when_not', 'answered'] as const) {
      const one = creditOf(reading({ [key]: part('', false) }), stub, T).read;
      expect([one.when.shown, one.whenNot.shown, one.answered.shown].filter(Boolean)).toHaveLength(2);
    }
  });

  test('a quote not in the learner\'s words is not credited, whatever the model says', () => {
    const r = creditOf(
      reading({ when: part('words the learner never typed at all'), when_not: part('nothing like this was written'), answered: part('an answer made up by the reader') }),
      stub, T,
    ).read;
    expect(r).toEqual({ when: { shown: false, quote: '' }, whenNot: { shown: false, quote: '' }, answered: { shown: false, quote: '' } });
    // A quote from the wrong text: when and when-not are found in the explanation only, the answer in the answer only.
    const crossed = creditOf(reading({ when: part(ANSWERED), when_not: part(ANSWERED), answered: part(WHEN) }), stub, T).read;
    expect(crossed.when.shown).toBe(false);
    expect(crossed.whenNot.shown).toBe(false);
    expect(crossed.answered.shown).toBe(false);
    // A quote the model gives with shown false is never credited.
    expect(creditOf(reading({ when: { shown: false, quote: WHEN } }), stub, T).read.when).toEqual({ shown: false, quote: '' });
  });

  describe('a quote that repeats the card\'s words is not credited, and cardWords is set', () => {
    const seven = 'alpha beta gamma delta epsilon zeta eta';
    const eight = 'alpha beta gamma delta epsilon zeta eta theta';
    const withRun = (run: string) => `Put simply, ${run.toUpperCase().replace(/ /g, ', ')} and then I stop to ask what the buyer wants. ${EXPLANATION}`;

    test('7 consecutive card words are credited', () => {
      const t = { ...T, explanation: withRun(seven) };
      const r = creditOf(reading({ when: part(seven) }), stub, t);
      expect(r.read.when.shown).toBe(true);
      expect(r.cardWords).toBe(false);
    });

    test('8 consecutive card words are not, normalised as findQuote normalises (case, punctuation)', () => {
      const t = { ...T, explanation: withRun(eight) };
      const r = creditOf(reading({ when: part(eight) }), stub, t);
      expect(r.read.when).toEqual({ shown: false, quote: '' });
      expect(r.cardWords).toBe(true);
      // The other parts stand.
      expect(r.read.whenNot.shown).toBe(true);
      expect(r.read.answered.shown).toBe(true);
    });

    test.each([
      ['when_not', 'lambda mu nu xi omicron pi rho sigma'],
      ['one_line', 'sigma tau upsilon phi chi psi omega rho'],
    ] as const)('8 words of the card\'s %s are not credited either, on any part', (_where, run) => {
      const t = { explanation: `${EXPLANATION} ${run}.`, answer: `${ANSWER} ${run}.` };
      const r = creditOf(reading({ when_not: part(run), answered: part(run) }), stub, t);
      expect(r.read.whenNot.shown).toBe(false);
      expect(r.read.answered.shown).toBe(false);
      expect(r.cardWords).toBe(true);
      // Seven of them are the learner's to use.
      const seven7 = run.split(' ').slice(0, 7).join(' ');
      const ok = creditOf(reading({ when_not: part(seven7) }), stub, { explanation: `${EXPLANATION} ${seven7}.`, answer: ANSWER });
      expect(ok.read.whenNot.shown).toBe(true);
      expect(ok.cardWords).toBe(false);
    });

    test('the card\'s when_to_use and when_not pasted whole, with a 5-word quote, earn no credit and set cardWords', () => {
      const pasted = `${stub.when_to_use[0]} ${stub.when_not[0]}`;
      const t = { explanation: pasted, answer: ANSWER };
      // Quotes of 5 words each: under the run, but each inside a pasted run of 10 card words in the learner's text.
      const r = creditOf(reading({ when: part('gamma delta epsilon zeta eta'), when_not: part('nu xi omicron pi rho') }), stub, t);
      expect(r.read.when).toEqual({ shown: false, quote: '' });
      expect(r.read.whenNot).toEqual({ shown: false, quote: '' });
      expect(r.cardWords).toBe(true);
      // The learner's own words beside pasted card text still earn credit: the refusal is for the copied run only.
      const mixed = { explanation: `${pasted} ${EXPLANATION}`, answer: ANSWER };
      const own = creditOf(reading(), stub, mixed);
      expect(own.read.when.shown).toBe(true);
      expect(own.read.whenNot.shown).toBe(true);
      expect(own.cardWords).toBe(false);
    });

    // Each section "Read the whole card" shows, given ten invented words; a quote of five inside a pasted line of it earns nothing.
    const PASTED = 'Quark lepton boson gluon photon meson baryon hadron muon pion.';
    const QUOTE = 'gluon photon meson baryon hadron';
    test.each<[string, Partial<HabitCard>]>([
      ['key_ideas', { key_ideas: [PASTED] }],
      ['misconceptions', { misconceptions: [PASTED] }],
      ['examples', { examples: [PASTED] }],
      ['criteria', { criteria: [{ ...stub.criteria[0], statement: PASTED }] }],
      ['pitfalls', { pitfalls: [{ sign: 'Quark lepton boson gluon photon', remedy: 'meson baryon hadron muon pion.' }] }],
      ['levels', { levels: { ...stub.levels, competent: PASTED } }],
    ])('a pasted line of the card\'s %s earns no credit and sets cardWords', (_where, over) => {
      const card: HabitCard = { ...stub, ...over };
      // A pitfall is drawn as "sign: remedy": pasted, its run crosses the colon, which is ignored as findQuote normalises.
      const t = { explanation: `${PASTED} ${EXPLANATION}`, answer: ANSWER };
      const r = creditOf(reading({ when: part(QUOTE) }), card, t);
      expect(r.read.when).toEqual({ shown: false, quote: '' });
      expect(r.cardWords).toBe(true);
      // The same words on a card that does not hold them are the learner's.
      const free = creditOf(reading({ when: part(QUOTE) }), stub, t);
      expect(free.read.when.shown).toBe(true);
      expect(free.cardWords).toBe(false);
    });

    test('the rule counts the card\'s words from TEACH_BACK.cardRun', () => {
      expect(TEACH_BACK.cardRun).toBe(8);
    });
  });
});

describe('"I\'m not sure"', () => {
  test('"I\'m not sure" makes no reading call and is not answered', async () => {
    for (const answer of [UNSURE_TEXT, "  i'm NOT sure. ", 'Im not sure']) {
      const p = new ScriptedProvider([readEntry(reading())]);
      const r = await readTeachBack(p, stub, { ...T, answer });
      expect(p.calls, answer).toHaveLength(0);
      // A distinct outcome: no read, so nothing judges the explanation, and nothing to record as a teach-back.
      expect(r).toEqual({ ok: true, value: { kind: 'unsure' } });
    }
    // On the device too: a reading that quotes "I'm not sure" as the answer does not credit it.
    const quoted = creditOf(reading({ answered: part(UNSURE_TEXT) }), stub, { explanation: EXPLANATION, answer: UNSURE_TEXT });
    expect(quoted.read.answered.shown).toBe(false);
  });
});

describe('the first-year\'s question', () => {
  const good = { case: CASE, question: QUESTION };

  test('firstYearProblems: exactly one question mark, no "wrong" or "incorrect", no real company name', () => {
    expect(firstYearProblems(good)).toEqual([]);
    expect(firstYearProblems({ ...good, question: 'Would you? Or would you not?' })).toHaveLength(1);
    expect(firstYearProblems({ ...good, question: 'Would you still offer one？ Why？' })).toHaveLength(1);
    expect(firstYearProblems({ ...good, question: 'Tell me whether you would still offer one.' })).toHaveLength(1);
    expect(firstYearProblems({ ...good, case: `${CASE} The first draft was wrong.` })).toHaveLength(1);
    expect(firstYearProblems({ ...good, question: 'Is the usual move incorrect here?' })).toHaveLength(1);
    expect(firstYearProblems({ ...good, case: 'Salesforce asks for a small wording change and says it will sign.' })).toHaveLength(1);
    // The case asks nothing: a question mark in it, ASCII or fullwidth, is refused.
    expect(firstYearProblems({ ...good, case: `${CASE} Does that change anything?` })).toEqual([CASE_ASKS_PROBLEM]);
    expect(firstYearProblems({ ...good, case: `${CASE} 変わりますか？` })).toEqual([CASE_ASKS_PROBLEM]);
  });

  test.each([
    ['two questions', { case: CASE, question: 'Would you offer one? And why?' }],
    ['"wrong"', { case: `${CASE} Its last answer was wrong.`, question: QUESTION }],
    ['a real company name', { case: 'Netflix asks for a small wording change to a notice clause.', question: QUESTION }],
  ])('a first-year reply with %s is asked for again, twice at most, then unusable', async (_n, bad) => {
    const p = new ScriptedProvider([yearEntry(bad), yearEntry(bad), yearEntry(bad), yearEntry(good)]);
    const r = await askFirstYear(p, stub, EXPLANATION);
    expect(callsOf(p, 'teachback_question')).toBe(1 + MAX_REASKS);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    // The re-ask says what was refused and quotes nothing of the reply.
    const last = p.calls[p.calls.length - 1];
    expect(last.user).toContain('Your last reply was not accepted');
    // One bad reply, then a good one: the good one is taken.
    const q = new ScriptedProvider([yearEntry(bad), yearEntry(good)]);
    expect(await askFirstYear(q, stub, EXPLANATION)).toEqual({ ok: true, value: { caseText: CASE, question: QUESTION } });
  });

  test('the schema caps the case at 400 characters and the question at 240', () => {
    expect(FIRST_YEAR_MAX).toEqual({ case: 400, question: 240 });
    expect(FirstYearSchema.safeParse({ case: 'c'.repeat(400), question: `${'q'.repeat(239)}?` }).success).toBe(true);
    expect(FirstYearSchema.safeParse({ case: 'c'.repeat(401), question: QUESTION }).success).toBe(false);
    expect(FirstYearSchema.safeParse({ case: CASE, question: `${'q'.repeat(240)}?` }).success).toBe(false);
  });

  test('the prompt carries the card\'s name, when, when-not and key ideas, and the explanation, and asks for a look-alike case', () => {
    const p = firstYearPrompt(stub, EXPLANATION);
    for (const text of [stub.name, ...stub.when_to_use, ...stub.when_not, ...stub.key_ideas]) expect(p.system).toContain(text);
    expect(p.user).toContain(EXPLANATION);
    expect(p.system).toMatch(/first-year/i);
    expect(p.system).toMatch(/may not hold/i);
    expect(p.system).toMatch(/one question/i);
  });
});

describe('the mentor\'s reading', () => {
  test('noteProblems: a note that opens with praise, gives a verdict, names a rung or says "wrong"', () => {
    expect(noteProblems(NOTE)).toEqual([]);
    for (const bad of [
      'Great job. The explanation gives both sides of the habit and the answer applies it.',
      'I like how you gave both sides: when it applies and when the business would just sign.',
      'You correctly named when the habit applies and when it does not.',
      'Spot on: the explanation gives both sides.',
      'This explanation reads as Expert: it gives both sides.',
      'The answer says nothing of the condition, so it is wrong on that.',
    ]) expect(noteProblems(bad), bad).not.toEqual([]);
  });

  test.each([
    'Great explanation: it gives both sides of the habit.',
    'Good framing of when the habit applies and when it does not.',
    'Nice: the explanation names the trigger and the exception.',
    'Excellent explanation of both sides of the habit.',
    'Strong explanation, with both the trigger and the exception.',
    'Solid account of when the habit applies.',
    'Clear explanation of when to use it and when to leave it.',
    'Clearly explained: the trigger and when the business would just sign.',
    'Thoughtful explanation of when the habit applies and when it does not.',
    'Well explained, with both sides of the habit in view.',
    'Expertly put: the explanation gives the trigger and the exception.',
    'Impressive explanation of both sides.',
    'You did a great job of giving both sides of the habit.',
    'You did a good job naming when the habit does not apply.',
    'You clearly explained when the habit applies.',
    'You thoughtfully set out both sides of the habit.',
    'You nicely separated when it applies from when it does not.',
    // The reviewer's ten openers, verbatim.
    'Great explanation! It gives both sides.',
    'Excellent explanation of both sides.',
    'Strong explanation: …',
    'Nice. The explanation …',
    'Good job, the explanation …',
    'You clearly explained …',
    'Well explained: …',
    'You did a great job explaining …',
    'Clear and thoughtful: …',
    'Expertly put: …',
  ])('a note that opens with praise is refused: %s', (note) => {
    expect(noteProblems(note)).toContain(PRAISE_PROBLEM);
  });

  test('a note that opens with the observation itself is not refused for praise', () => {
    for (const note of [NOTE, 'You named when it applies but not when it does not.', 'You set out when the habit applies; when it does not is left open.', 'The answer applies the habit to the case and says why the condition is not worth asking for.', 'Both sides are there: a condition to offer, and a tiny change the business would just sign.']) {
      expect(noteProblems(note), note).toEqual([]);
    }
  });

  test.each([
    ['opens with praise', 'Great job. The explanation gives both sides of the habit and the answer applies it.'],
    ['names a rung', 'This explanation reads as Expert, since it gives both sides of the habit.'],
  ])('a note that %s is asked for again', async (_n, bad) => {
    const p = new ScriptedProvider([readEntry(reading({ note: bad })), readEntry(reading())]);
    const r = await readTeachBack(p, stub, T);
    expect(callsOf(p, 'teachback_read')).toBe(2);
    expect(r).toMatchObject({ ok: true, value: { note: NOTE, taught: true, cardWords: false } });
    expect(p.calls[1].user).toContain('Your last reply was not accepted');
  });

  test('an unusable reading yields could-not-assess and no teach-back', async () => {
    const broken = new ScriptedProvider([readEntry({ nope: 1 }), readEntry({ nope: 1 }), readEntry({ nope: 1 }), readEntry(reading())]);
    const a = await readTeachBack(broken, stub, T);
    expect(a).toMatchObject({ ok: false, reason: 'unusable' });
    expect('value' in a).toBe(false);
    expect(callsOf(broken, 'teachback_read')).toBe(1 + MAX_REASKS);
    // A note refused after every re-ask is the same: nothing is taken.
    const praise = reading({ note: 'Great job. The explanation gives both sides of the habit and the answer applies it.' });
    const refused = new ScriptedProvider([readEntry(praise), readEntry(praise), readEntry(praise), readEntry(reading())]);
    const b = await readTeachBack(refused, stub, T);
    expect(b).toMatchObject({ ok: false, reason: 'unusable' });
    expect(callsOf(refused, 'teachback_read')).toBe(1 + MAX_REASKS);
  });

  test('an unfound quote is asked for again, then credited', async () => {
    const p = new ScriptedProvider([readEntry(reading({ when: part('words the learner never typed at all') })), readEntry(reading())]);
    const r = await readTeachBack(p, stub, T);
    expect(callsOf(p, 'teachback_read')).toBe(2);
    expect(p.calls[1].user).toContain(QUOTE_NOT_FOUND_PROBLEM);
    expect(r).toMatchObject({ ok: true, value: { kind: 'read', read: { when: part(WHEN) }, taught: true } });
    // A part marked shown with an empty quote is unfound too.
    const q = new ScriptedProvider([readEntry(reading({ answered: { shown: true, quote: '' } })), readEntry(reading())]);
    expect(await readTeachBack(q, stub, T)).toMatchObject({ ok: true, value: { taught: true } });
    expect(callsOf(q, 'teachback_read')).toBe(2);
  });

  test('an unfound quote after the cap is could-not-assess, with nothing to store', async () => {
    const bad = reading({ when_not: part('nothing like this was ever written') });
    const p = new ScriptedProvider([readEntry(bad), readEntry(bad), readEntry(bad), readEntry(reading())]);
    const r = await readTeachBack(p, stub, T);
    expect(callsOf(p, 'teachback_read')).toBe(1 + MAX_REASKS);
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
    expect('value' in r).toBe(false);
  });

  test('a quote refused for the card\'s words is not asked for again', async () => {
    const pasted = `${stub.when_to_use[0]} ${stub.when_not[0]}`;
    const t = { ...T, explanation: pasted };
    const p = new ScriptedProvider([readEntry(reading({ when: part('gamma delta epsilon zeta eta'), when_not: part('nu xi omicron pi rho') })), readEntry(reading())]);
    const r = await readTeachBack(p, stub, t);
    expect(callsOf(p, 'teachback_read')).toBe(1);
    expect(r).toMatchObject({ ok: true, value: { kind: 'read', cardWords: true, taught: false, read: { when: { shown: false }, whenNot: { shown: false } } } });
  });

  test('a credited reading is taught; one part unshown is not', async () => {
    const p = new ScriptedProvider([readEntry(reading())]);
    expect(await readTeachBack(p, stub, T)).toEqual({
      ok: true,
      value: { kind: 'read', read: { when: part(WHEN), whenNot: part(WHEN_NOT), answered: part(ANSWERED) }, note: NOTE, taught: true, cardWords: false },
    });
    const q = new ScriptedProvider([readEntry(reading({ when_not: part('', false) }))]);
    const r = await readTeachBack(q, stub, T);
    expect(r).toMatchObject({ ok: true, value: { taught: false } });
  });

  test('the schema caps the note at 600 characters', () => {
    expect(TEACH_NOTE_MAX).toBe(600);
    expect(TeachReadSchema.safeParse(reading({ note: 'n'.repeat(600) })).success).toBe(true);
    expect(TeachReadSchema.safeParse(reading({ note: 'n'.repeat(601) })).success).toBe(false);
  });

  test('the prompt carries the card\'s when and when-not, the explanation, the case, the question and the answer', () => {
    const p = teachReadPrompt(stub, T);
    for (const text of [...stub.when_to_use, ...stub.when_not]) expect(p.system).toContain(text);
    for (const text of [EXPLANATION, CASE, QUESTION, ANSWER]) expect(p.user).toContain(text);
    expect(p.system).toMatch(/does not apply/i);
    expect(p.system).toMatch(/never praise|no praise/i);
  });

  test('the reading role\'s "when" and "answered" lines are exactly the measured texts (tb2), each once', () => {
    const WHEN_LINE =
      '- "when": true only if the explanation states a situation in which the habit applies, in any wording. Saying what the habit is, naming it, or describing its move does not show it, and neither does a situation implied only as the opposite of when it does not apply.';
    const ANSWERED_LINE =
      '- "answered": true only if the answer takes up the first-year\'s case and question and says whether, or how far, the habit applies there. An answer that only restates when the habit matters in general, avoids the question, or says the learner does not know does not show it.';
    const lines = TEACH_READ_ROLE.split('\n');
    expect(lines.filter((l) => l.startsWith('- "when":'))).toEqual([WHEN_LINE]);
    expect(lines.filter((l) => l.startsWith('- "answered":'))).toEqual([ANSWERED_LINE]);
    const sent = teachReadPrompt(stub, T).system.split('\n');
    expect(sent.filter((l) => l === WHEN_LINE)).toHaveLength(1);
    expect(sent.filter((l) => l === ANSWERED_LINE)).toHaveLength(1);
  });

  test('the first-year role holds the coherence line exactly (tb2 / coh1), once, straight after "Do not answer your own question", and the role still fits its slot', () => {
    const COHERENCE_LINE =
      '- The case and the question agree: the case never contradicts itself and gives one date for each deadline, the question asks only about what the case says and contradicts none of it, and neither names the habit.';
    const lines = FIRST_YEAR_ROLE.split('\n');
    expect(lines.filter((l) => l === COHERENCE_LINE)).toHaveLength(1);
    const anchor = lines.findIndex((l) => l.startsWith('- Do not answer your own question'));
    expect(lines[anchor + 1]).toBe(COHERENCE_LINE);
    expect(firstYearPrompt(stub, EXPLANATION).system.split('\n').filter((l) => l === COHERENCE_LINE)).toHaveLength(1);
    expect(FIRST_YEAR_ROLE.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
  });
});

describe('a refusal or a cancelled call stores nothing', () => {
  test.each(['refused', 'network'] as const)('a call that fails as %s returns no value and is not asked again', async (reason) => {
    const y = new ScriptedProvider([yearEntry({ fail: reason }), yearEntry({ case: CASE, question: QUESTION })]);
    const a = await askFirstYear(y, stub, EXPLANATION);
    expect(a).toMatchObject({ ok: false, reason });
    expect('value' in a).toBe(false);
    expect(y.calls).toHaveLength(1);
    const r = new ScriptedProvider([readEntry({ fail: reason }), readEntry(reading())]);
    const b = await readTeachBack(r, stub, T);
    expect(b).toMatchObject({ ok: false, reason });
    expect('value' in b).toBe(false);
    expect(r.calls).toHaveLength(1);
  });

  test('a cancelled call returns no value', async () => {
    const c1 = new AbortController();
    const y = new ScriptedProvider([yearEntry({ hang: true })]);
    const pending = askFirstYear(y, stub, EXPLANATION, c1.signal);
    c1.abort();
    const a = await pending;
    expect(a).toMatchObject({ ok: false, reason: 'cancelled' });
    expect('value' in a).toBe(false);
    const c2 = new AbortController();
    const r = new ScriptedProvider([readEntry({ hang: true })]);
    const pendingRead = readTeachBack(r, stub, T, c2.signal);
    c2.abort();
    const b = await pendingRead;
    expect(b).toMatchObject({ ok: false, reason: 'cancelled' });
    expect('value' in b).toBe(false);
  });
});

describe('bounded prompts (§13.4)', () => {
  /** n words of `len` letters each, one space apart. */
  const wordsOf = (n: number, len: number) => Array.from({ length: n }, (_, i) => `${String.fromCharCode(97 + (i % 26))}${'x'.repeat(len - 1)}`).join(' ');
  /** The longest words that keep n of them within the learner's character cap. */
  const longest = (n: number) => wordsOf(n, Math.floor((MAX_ANSWER_CHARS + 1) / n) - 1);
  /** The card whose texts are longest, from the frozen test content. */
  const size = (c: HabitCard) => [c.name, c.one_line, ...c.when_to_use, ...c.when_not, ...c.key_ideas].join('\n').length;
  const big = [...cards].sort((a, b) => size(b) - size(a))[0];

  const b0 = (card: HabitCard, t: Parameters<typeof teachReadPrompt>[1]) => teachReadPrompt(card, t);
  const slotOf = (user: string, heading: string) => {
    const part = user.split('\n\n').find((x) => x.startsWith(`${heading}\n`));
    return part === undefined ? '' : part.slice(heading.length + 1);
  };

  test('the largest teach-back prompts fit their slots: a 150-word explanation, a 120-word answer, the longest case and question the schema allows, and the longest card in the test content', () => {
    const explanation = longest(TEACH_BACK.wordsMax);
    const answer = longest(TEACH_BACK.answerWordsMax);
    expect(explanation.split(' ')).toHaveLength(150);
    expect(answer.split(' ')).toHaveLength(120);
    expect(explanation.length).toBeLessThanOrEqual(MAX_ANSWER_CHARS);
    const t = { explanation, caseText: 'c'.repeat(FIRST_YEAR_MAX.case), question: `${'q'.repeat(FIRST_YEAR_MAX.question - 1)}?`, answer };
    const roleCard = (SLOTS.role + SLOTS.card) * CHARS_PER_TOKEN + 2;
    for (const card of [big, ...cards]) {
      const a = firstYearPrompt(card, explanation);
      expect(a.system.length).toBeLessThanOrEqual(roleCard);
      expect(a.user).toContain(explanation);
      const b = teachReadPrompt(card, t);
      expect(b.system.length).toBeLessThanOrEqual(roleCard);
      for (const text of [explanation, t.caseText, t.question, answer]) expect(b.user).toContain(text);
    }
    // A re-ask's feedback fits too (assemble throws on a slot over its cap, so building it is the check).
    const withFeedback = teachReadPrompt(big, t, 'Your last reply was not accepted. Write it again and fix exactly this:\n- a problem');
    expect(withFeedback.user).toContain('Your last reply was not accepted');
    expect(firstYearPrompt(big, explanation, 'Your last reply was not accepted.').user).toContain(explanation);
    // Each learner text sits in a slot of its own, within that slot's cap.
    expect(slotOf(firstYearPrompt(big, explanation).user, "THE LEARNER'S EXPLANATION")).toBe(explanation);
    expect(slotOf(b0(big, t).user, "THE LEARNER'S EXPLANATION")).toBe(explanation);
    expect(slotOf(b0(big, t).user, "THE LEARNER'S ANSWER")).toBe(answer);
  });

  test('a card too long for its slot is fitted, never allowed to throw, and the learner\'s texts are never cut', () => {
    const huge: HabitCard = { ...stub, when_to_use: Array(20).fill('w'.repeat(400)), when_not: Array(20).fill('n'.repeat(400)), key_ideas: Array(20).fill('k'.repeat(400)) };
    const a = firstYearPrompt(huge, EXPLANATION);
    expect(a.system.length).toBeLessThanOrEqual((SLOTS.role + SLOTS.card) * CHARS_PER_TOKEN + 2);
    const b = teachReadPrompt(huge, T);
    expect(b.system.length).toBeLessThanOrEqual((SLOTS.role + SLOTS.card) * CHARS_PER_TOKEN + 2);
    for (const text of [EXPLANATION, CASE, QUESTION, ANSWER]) expect(b.user).toContain(text);
  });

  test('a text over its word or character limit is refused, not cut', () => {
    expect(() => firstYearPrompt(stub, wordsOf(151, 3))).toThrow();
    expect(() => teachReadPrompt(stub, { ...T, answer: wordsOf(121, 3) })).toThrow();
    expect(() => teachReadPrompt(stub, { ...T, explanation: 'x'.repeat(MAX_ANSWER_CHARS + 1) })).toThrow();
  });
});

describe('calls', () => {
  test('a teach-back is at most 2 calls and their re-asks, and is not part of a session\'s estimate', async () => {
    expect(TEACH_BACK_CALLS.calls).toBe(2);
    expect(TEACH_BACK_CALLS.most).toBe(2 * (1 + MAX_REASKS + MAX_TRUNCATION_REASKS));
    for (const purpose of TEACH_BACK_CALLS.purposes) {
      expect(termPurposes(true).has(purpose)).toBe(false);
      expect(termPurposes(false).has(purpose)).toBe(false);
    }
    // The estimate's terms name no teach-back purpose, so its sum holds none (CALL_TERMS is the estimate's only input).
    for (const level of ['guided', 'supported', 'independent'] as const) expect(estimateCalls(level).most).toBeGreaterThan(0);
    // The worst a teach-back can do, by script: every reply cut off once, then refused for its texts until no re-ask is left.
    const badYear = { case: CASE, question: 'Two? Questions?' };
    const praise = reading({ note: 'Great job. The explanation gives both sides of the habit and the answer applies it.' });
    const p = new ScriptedProvider([
      yearEntry({ fail: 'truncated' }), yearEntry(badYear), yearEntry(badYear), yearEntry({ case: CASE, question: QUESTION }),
      readEntry({ fail: 'truncated' }), readEntry(praise), readEntry(praise), readEntry(reading()),
    ]);
    const y = await askFirstYear(p, stub, EXPLANATION);
    expect(y.ok).toBe(true);
    const r = await readTeachBack(p, stub, T);
    expect(r).toMatchObject({ ok: true, value: { taught: true } });
    expect(p.calls).toHaveLength(TEACH_BACK_CALLS.most);
  });
});

describe('a letter from another script in a teach-back', () => {
  const watched = (script: ScriptEntry[]) => {
    const p = new ScriptedProvider(script);
    const why: string[] = [];
    (p as Provider).onReask = (w) => void why.push(w);
    return { p, why };
  };

  test("the first-year's case with one is asked for again once, told why, as \"another script\"", async () => {
    const { p, why } = watched([yearEntry({ case: `${CASE.slice(0, -1)}, as a 商業 courtesy.`, question: QUESTION }), yearEntry({ case: CASE, question: QUESTION })]);
    expect(await askFirstYear(p, stub, EXPLANATION)).toEqual({ ok: true, value: { caseText: CASE, question: QUESTION } });
    expect(callsOf(p, 'teachback_question')).toBe(2);
    expect(why).toEqual(['another script']);
    expect(p.calls[1].user).toContain(`- ${OTHER_SCRIPT_PROBLEM}`);
  });

  test("the reading's note with one is asked for again once, told why, as \"another script\"", async () => {
    const { p, why } = watched([readEntry(reading({ note: `${NOTE.slice(0, -1)} without更多.` })), readEntry(reading())]);
    const r = await readTeachBack(p, stub, T);
    expect(r).toMatchObject({ ok: true, value: { note: NOTE, taught: true } });
    expect(callsOf(p, 'teachback_read')).toBe(2);
    expect(why).toEqual(['another script']);
    expect(p.calls[1].user).toContain(`- ${OTHER_SCRIPT_PROBLEM}`);
  });

  test("a run the learner wrote in the explanation may be quoted back in the note; the same run, not written, is refused", async () => {
    const quoted = `${NOTE.slice(0, -1)}, as with 東京精密.`;
    const t = { ...T, explanation: `${EXPLANATION} Like the 東京精密 deal.` };
    const a = watched([readEntry(reading({ note: quoted })), readEntry(reading())]);
    expect(await readTeachBack(a.p, stub, t)).toMatchObject({ ok: true, value: { note: quoted } });
    expect(a.why).toEqual([]);
    const b = watched([readEntry(reading({ note: quoted })), readEntry(reading())]);
    expect(await readTeachBack(b.p, stub, T)).toMatchObject({ ok: true, value: { note: NOTE } });
    expect(b.why).toEqual(['another script']);
  });

  test('a run only in the learner\'s answer may be quoted back in the note', async () => {
    const quoted = `${NOTE.slice(0, -1)}, as with 東京精密.`;
    const t = { ...T, answer: `${ANSWER} Same as at 東京精密.` };
    const a = watched([readEntry(reading({ note: quoted })), readEntry(reading())]);
    expect(await readTeachBack(a.p, stub, t)).toMatchObject({ ok: true, value: { note: quoted } });
    expect(callsOf(a.p, 'teachback_read')).toBe(1);
    expect(a.why).toEqual([]);
  });
});
