import { describe, expect, test } from 'vitest';
import { GIVEN_BEFORE_ADVISE_CELL } from '@/ui/copy-batch-2';
import { testContent } from '@/test-content';
import { CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import { answerVariant, ASKS_PROBLEM, endWithoutQuestion, finish, INTERNAL_TERM_PROBLEM, routeCell, routeTable } from '@/engine/reflect';
import { givenAtFirstPoint, lessScenario } from '@/engine/fixtures/less-scenario';
import { variantPrompt, NO_QUESTION_HERE } from '@/engine/prompts';
import { MAX_REASKS } from '@/provider/retry';
import { askLate, startSession, type SessionState } from '@/engine/session';
import { ScriptedProvider } from '@/provider/scripted';

const content = testContent();
const s = content.scenario('friday-signature');
const fact = (id: string) => s.facts.find((f) => f.id === id)!;
const sugg = (id: string) => s.suggestions.find((x) => x.id === id)!;
const base = (): SessionState => startSession(s, 'guided', 1, 'sess');
const inReflect = (over: Partial<SessionState> = {}): SessionState => ({ ...base(), stage: 'reflect', ...over });
const ask = (sg: string) => ({ question: sugg(sg).text, fact: sugg(sg).fact, reply: fact(sugg(sg).fact).text });
const variant = (note: string) => ({ purpose: 'variant' as const, reply: { note } });

describe('routeTable', () => {
  test('the table leads with the fact that mattered most, marks it missed, and includes an asked question that did not matter', () => {
    const st = { ...base(), asked: [ask('sg-why'), ask('sg-when')] };
    const rows = routeTable(st, s);
    expect(rows.map((r) => [r.word, r.matters, r.asked])).toEqual([
      ['what', 'most', false],
      ['who', 'yes', false],
      ['why', 'yes', true],
      ['how', 'yes', false],
      ['when', 'no', true],
    ]);
    expect(rows[0]).toMatchObject({ question: sugg('sg-what').text, why: fact('f-what').why });
  });

  test('Reflect counts a later question as asked', async () => {
    const matched = (await askLate({ ...base(), stage: 'analyse' }, s, 'Who needs to know?', new ScriptedProvider([{ purpose: 'match_fact', reply: { fact: 'f-who' } }]), 2)).state;
    expect(matched.asked.at(-1)!.late).toBe(true);
    const unmatched = (await askLate({ ...matched, asked: [], stage: 'advise' }, s, 'Is the CEO travelling?', new ScriptedProvider([{ purpose: 'match_fact', reply: { fact: null } }]), 3)).state;
    expect(routeTable({ ...matched, stage: 'reflect' }, s).find((r) => r.word === 'who')!.asked).toBe(true);
    expect(routeTable({ ...unmatched, stage: 'reflect' }, s).at(-1)).toEqual({ question: 'Is the CEO travelling?', word: 'what', asked: true, matters: null, why: '' });
  });

  test('a fact the colleague gave at a point keeps its row when a later question asks for it', () => {
    const sc = lessScenario('f-who');
    const WHO = sc.facts.find((f) => f.id === 'f-who')!;
    const st = { ...givenAtFirstPoint(sc, [{ question: 'Who else needs to know?', fact: 'f-who', reply: WHO.text, late: true as const }]), stage: 'reflect' as const };
    const row = routeTable(st, sc).find((r) => r.question === sc.suggestions.find((x) => x.fact === 'f-who')!.text)!;
    expect(row.asked).toBe(false);
    expect(row.given).toEqual({ point: 1, by: sc.ask.name });
    expect(routeCell(row, GIVEN_BEFORE_ADVISE_CELL)).toBe(`Not asked. ${sc.ask.name} gave it at point 1.`);
    // The same fact asked in Frame, before any point, is asked (no point gives a fact already asked).
    const inFrame = { ...st, asked: [{ question: 'Who else needs to know?', fact: 'f-who', reply: WHO.text }] };
    expect(routeTable(inFrame, sc).find((r) => r.question === row.question)!.asked).toBe(true);
  });

  test('a fact that did not matter and was not asked is left out', () => {
    const rows = routeTable({ ...base(), asked: [ask('sg-when')] }, s);
    expect(rows.map((r) => r.word)).not.toContain('where');
  });

  test('an own question that matched a fact counts as asking about that fact', () => {
    const st = { ...base(), asked: [{ question: 'Who needs to know?', fact: 'f-who', reply: fact('f-who').text }] };
    const row = routeTable(st, s).find((r) => r.word === 'who')!;
    expect(row.asked).toBe(true);
    expect(row.question).toBe(sugg('sg-who').text);
  });

  test("own questions that matched no fact come last, in the order asked, as 'what' rows with no verdict", () => {
    const st = {
      ...base(),
      asked: [
        { question: 'first stray', fact: null, reply: 'x' },
        ask('sg-what'),
        { question: 'second stray', fact: null, reply: 'x' },
      ],
    };
    const rows = routeTable(st, s);
    expect(rows.slice(-2)).toEqual([
      { question: 'first stray', word: 'what', asked: true, matters: null, why: '' },
      { question: 'second stray', word: 'what', asked: true, matters: null, why: '' },
    ]);
    expect(rows).toHaveLength(6);
  });

  test('a fact that no suggestion asks about is left out, never shown with its answer as the question', () => {
    const extra = { id: 'f-extra', text: 'The extra fact, which is an answer.', word: 'who' as const, matters: 'most' as const, why: 'It mattered.', who_knows: 'Dana' };
    const withExtra = { ...s, facts: [...s.facts, extra] };
    const st = { ...base(), asked: [{ question: 'Who else?', fact: 'f-extra', reply: extra.text }] };
    const rows = routeTable(st, withExtra);
    expect(rows.map((r) => r.question)).not.toContain(extra.text);
    expect(rows).toHaveLength(routeTable(base(), s).length);
  });

  test('no row carries a verdict the scenario does not hold', () => {
    const st = { ...base(), asked: [ask('sg-when'), { question: 'stray', fact: null, reply: 'x' }, { question: 'Who decides?', fact: 'f-who', reply: 'x' }] };
    for (const r of routeTable(st, s)) {
      const fact = s.facts.find((f) => s.suggestions.some((sg) => sg.fact === f.id && sg.text === r.question));
      expect(r.matters).toBe(fact ? fact.matters : null);
    }
  });

  test('does not mutate the state', () => {
    const st = { ...base(), asked: [ask('sg-why')] };
    const snap = structuredClone(st);
    routeTable(st, s);
    expect(st).toEqual(snap);
  });
});

describe('answerVariant', () => {
  test('the variant reply is read once; a second reply is ignored', async () => {
    const p = new ScriptedProvider([variant('first read'), variant('second read')]);
    const a = await answerVariant(inReflect(), s, 'it still holds', p, 10);
    expect(a.state).toMatchObject({ variantReply: 'it still holds', variantNote: 'first read', updatedAt: 10 });
    const b = await answerVariant(a.state, s, 'actually no', p, 11);
    expect(b.state).toEqual(a.state);
    expect(p.calls.filter((c) => c.purpose === 'variant')).toHaveLength(1);
  });

  test('the prompt names no key, and a note that speaks of "the key" or an "answer key" is asked for again, never shown (finding (m))', async () => {
    const { system, user } = variantPrompt(s, 'it still holds');
    expect(`${system}\n${user}`).not.toMatch(/\bkey\b/i);
    for (const said of [
      'That matches the liability points in the key.', 'Per the answer key, the cap still holds.', 'As the key says, it holds.', 'That fits the key (the cap still holds).',
      // Review 2, M-1: a curly apostrophe, no comma after the key, a hyphen, another verb.
      'The key’s reasoning still holds.', 'According to the key the cap stays.', 'Per the answer-key, it holds.', 'As the key states, it holds.',
    ]) {
      const p = new ScriptedProvider([variant(said), variant('The cap still holds, because the vendor still carries the data.')]);
      const r = await answerVariant(inReflect(), s, 'it still holds', p, 10);
      expect(r.state.variantNote, said).toBe('The cap still holds, because the vendor still carries the data.');
      const calls = p.calls.filter((c) => c.purpose === 'variant');
      expect(calls, said).toHaveLength(2);
      // The re-ask says why, in the model-facing feedback.
      expect(calls[1].system + calls[1].user, said).toContain(INTERNAL_TERM_PROBLEM);
      // Refused every time: nothing is kept, and the learner can try again.
      const q = new ScriptedProvider([variant(said), variant(said), variant(said)]);
      expect((await answerVariant(inReflect(), s, 'it still holds', q, 10)).couldNotAssess, said).toBe(true);
    }
    // "key" as an ordinary word in a sentence is not the internal term.
    // Nor is "the key" as the predicate idiom, or a real key (review 2, I-1): each ends a phrase on it, as the refused forms do.
    for (const said of [
      'The key question is still who pays.', 'Two key terms still hold: the cap and the carve-out.',
      'Timing is the key.', 'Encryption is the key; the cap still holds.', 'Price was the key, not the cap.', 'Under the escrow, the customer gets the key.',
      'The key holds: liability is capped.', 'In the key clause, the cap still holds.',
    ]) {
      const p = new ScriptedProvider([variant(said)]);
      expect((await answerVariant(inReflect(), s, 'it still holds', p, 10)).state.variantNote, said).toBe(said);
    }
  });

  test('an unusable reply is reported and keeps nothing, so the learner can try again', async () => {
    const bad = { purpose: 'variant' as const, reply: { nope: 1 } };
    const p = new ScriptedProvider([bad, bad, bad, variant('ok')]);
    const st = inReflect();
    const a = await answerVariant(st, s, 'reply', p, 10);
    expect(a.couldNotAssess).toBe(true);
    expect(a.state).toEqual(st);
    const b = await answerVariant(a.state, s, 'reply again', p, 11);
    expect(b.state.variantNote).toBe('ok');
  });

  test('a provider failure is reported and keeps nothing', async () => {
    const st = inReflect();
    const r = await answerVariant(st, s, 'reply', new ScriptedProvider([{ purpose: 'variant', reply: { fail: 'rate_limit' } }]), 10);
    expect(r.failure).toBe('rate_limit');
    expect(r.state).toEqual(st);
  });

  test.each([
    ['outside reflect', { ...base(), stage: 'advise' as const }, 'reply'],
    ['an empty reply', inReflect(), ' '],
    ['an over-long reply', inReflect(), 'x'.repeat(MAX_ANSWER_CHARS + 1)],
  ])('%s: state unchanged and no model call', async (_n, st, reply) => {
    const p = new ScriptedProvider([variant('n')]);
    const r = await answerVariant(st, s, reply, p, 10);
    expect(r.state).toEqual(st);
    expect(p.calls).toHaveLength(0);
  });
});

// The real changed-fact note of a played session on a large hosted model, whole (ruling P-7): it ended in a question with
// no box to answer in. It holds a bracket with a quoted term just before its last full stop, then "One question:".
const REAL = 'This fits what holds. You saw that the 90-day, no-cost change clause with a neutral expert largely closes the legal-change gap, and you dropped that ask instead of pushing it out of habit. That shows you re-weigh your answer when the facts move. Your three priorities match: overnight access from outside the US, a clear split of who approves and who deploys patches, and flowing your customers\' notice times down to Ferrowind (a \"flow-down\" means passing your own contract duties on to the supplier). One question: which of those three would you raise first with Amara, and why?';
/** What is kept of it: everything up to "…on to the supplier).", byte for byte. */
const REAL_KEPT = REAL.slice(0, REAL.indexOf(' One question:'));

describe('the last note asks nothing (ruling P-7)', () => {
  test('the prompt says the learner cannot reply, so ask nothing', () => {
    expect(NO_QUESTION_HERE).toBe('The learner cannot reply to this note, so ask nothing: end on a statement, not a question.');
    expect(variantPrompt(s, 'a reply').system).toContain(NO_QUESTION_HERE);
  });

  test('the changed-fact prompts, written and own, stay inside the role room with the line in', () => {
    const long = { ...s, facts: s.facts.map((f) => ({ ...f, text: 'z'.repeat(2000) })), variant: { ...s.variant, changed_fact: 'c'.repeat(900), why: 'w'.repeat(900) } };
    // `assemble` throws over a slot's cap, and the system text is the role alone here.
    expect(variantPrompt(long, 'r'.repeat(MAX_ANSWER_CHARS)).system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
  });

  test('a closing question is taken off with its lead-in, and the rest is kept byte for byte: the real note first', () => {
    expect(REAL).toHaveLength(579);
    expect(REAL_KEPT.endsWith('on to the supplier).')).toBe(true);
    expect(endWithoutQuestion(REAL)).toBe(REAL_KEPT);
    expect(endWithoutQuestion('The date moves. One question. Which would you raise first?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves.\nA question for you:\nWhich would you raise first?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Which would you raise first?')).toBe('The date moves.');
    expect(endWithoutQuestion('Under U.S. law the date moves. Which would you raise first?')).toBe('Under U.S. law the date moves.');
    // An abbreviation inside the question is not the start of the last sentence.
    expect(endWithoutQuestion('The date moves. Would U.S. law apply here?')).toBe('The date moves.');
  });

  test('every closing question is taken off, and what comes back never ends in a question (I2)', () => {
    expect(endWithoutQuestion('The date moves. Which would you raise first? And why?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. One question: Which first? Why? How soon?')).toBe('The date moves.');
    expect(endWithoutQuestion('Which first? And why?')).toBeNull();
    expect(endWithoutQuestion('The date moves. Which first?!')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Which first?!?')).toBe('The date moves.');
    // A reported question, closed by the quotation it opens, is a statement (ruling P1-b): it may end what is returned.
    const quoted = ['He said "can we?"', "Amara's email closes: 'Can we renew?'"];
    const parts = ['The date moves.', 'Which first?', 'Quick question.', 'And why?', 'Notice runs 30 days.', 'Is it fixed?!', 'Which first?!', '**Which?**', 'Done:', 'Who signs?)', ...quoted];
    // The test's own reading of a question, not the code's pattern: a "?" anywhere in the run of marks after the last
    // letter or digit.
    const endsInQuestion = (x: string) => /[^\p{L}\p{N}]*$/u.exec(x)![0].includes('?');
    // Every ordered selection of the parts, up to five, stands for any input: none gives a note that ends in a question.
    const walk = (chosen: string[]) => {
      const out = endWithoutQuestion(chosen.join(' '));
      if (out !== null && endsInQuestion(out)) expect(quoted.some((q) => out.endsWith(q)), out).toBe(true);
      if (chosen.length < 5) for (const p of parts) walk([...chosen, p]);
    };
    walk([]);
  });

  test('the sentences are the generator splitter\'s: a title or an abbreviation inside the closing question does not leave a stub (I3)', () => {
    expect(endWithoutQuestion('The date moves. What would Ms. Lee say?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Would No. 4 still apply?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Is this e.g. a deal for Dr. Patel?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Would Halden Inc. want it?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Would Sec. 2 still apply?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Would Acme Inc. Legal agree?')).toBe('The date moves.');
    // A question that opens with "And" is read as one: the note keeps the statement, with no stub of the question.
    expect(endWithoutQuestion('The date moves. And would Sec. 2 still apply?')).toBe('The date moves.');
    expect(endWithoutQuestion('Ravi wants this by Dec. 15. Which would you raise first?')).toBe('Ravi wants this by Dec. 15.');
  });

  test('the note is cut to its shown length first, so the cut cannot leave a question last (M1)', async () => {
    const note = `${'The renewal moves the risk to the vendor. '.repeat(8)}Which of those would you raise first? Then the notice period follows the renewal date, and the vendor will want it in writing before it agrees to anything at all, which is why the order of the two matters so much to the business and to the vendor alike, and why it should be settled early.`;
    expect(note.length).toBeGreaterThan(600);
    const p = new ScriptedProvider([variant(note)]);
    const shown = (await answerVariant(inReflect(), s, 'it holds', p, 10)).state.variantNote!;
    expect(shown.length).toBeLessThanOrEqual(600);
    expect(shown).not.toMatch(/\?\s*$/);
    expect(shown).toBe(note.slice(0, shown.length));
  });

  test('a statement that ends in a quoted question is left as written; a question that ends in a bracket is still one (M2)', () => {
    const quoted = 'Amara\'s email closes: "Can we renew?"';
    expect(endWithoutQuestion(quoted)).toBe(quoted);
    // In single marks too (ruling P1-b), and the apostrophe inside "Amara's" opens no quotation.
    const single = "The date moves. Amara's email closes: 'Can we renew?'";
    expect(endWithoutQuestion(single)).toBe(single);
    const curlySingle = 'The date moves. Amara closes with ‘Can we renew?’';
    expect(endWithoutQuestion(curlySingle)).toBe(curlySingle);
    // An apostrophe inside a word, or after a plural's s, is no opening mark: the closing question still goes.
    expect(endWithoutQuestion("The date moves. Is it Amara's call?'")).toBe('The date moves.');
    expect(endWithoutQuestion("The date moves. Are the vendors' terms fixed?'")).toBe('The date moves.');
    const curly = 'The date moves. Amara closes with “Can we renew?”';
    expect(endWithoutQuestion(curly)).toBe(curly);
    expect(endWithoutQuestion('The date moves. Would you raise it first (with Amara)?)')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Would you raise the renewal (as discussed)?')).toBe('The date moves.');
  });

  test('markdown around the statement before the question stays with it (N3), and a statement that opens as a question word is not lost (N4)', () => {
    expect(endWithoutQuestion('**Both changes matter.** Which would you raise first?')).toBe('**Both changes matter.**');
    expect(endWithoutQuestion('The date moves. What matters is the notice to Acme. Which would you raise first?')).toBe('The date moves. What matters is the notice to Acme.');
  });

  test('markdown emphasis around a closing question does not hide it (M3)', () => {
    expect(endWithoutQuestion('The date moves. **Which would you raise first?**')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. _Which would you raise first?_')).toBe('The date moves.');
    expect(endWithoutQuestion('**One question:** which would you raise first?')).toBeNull();
  });

  test('a lead-in that ends in a colon is part of the question\'s sentence and goes with it; a verbless fragment of four words or fewer goes too; a real sentence stays (M4)', () => {
    expect(endWithoutQuestion('The date moves. Quick question. Which first?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. One more thing. Which first?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves. Something to think about: which first?')).toBe('The date moves.');
    expect(endWithoutQuestion('The date moves.\nThree things moved:\nWhich first?')).toBe('The date moves.');
    expect(endWithoutQuestion('The renewal date and the notice period now point the same way. Which first?')).toBe('The renewal date and the notice period now point the same way.');
    expect(endWithoutQuestion('The date moves with the notice. Which first?')).toBe('The date moves with the notice.');
    expect(endWithoutQuestion('The date moves. Quick question.')).toBe('The date moves. Quick question.');
  });

  test('a note that is only a question leaves nothing, and a lead-in with it', () => {
    expect(endWithoutQuestion('Which would you raise first?')).toBeNull();
    expect(endWithoutQuestion('One question: which would you raise first?')).toBeNull();
    expect(endWithoutQuestion('One question. Which would you raise first?')).toBeNull();
  });

  test('a note ending in a statement is untouched, a question inside it is left alone', () => {
    expect(endWithoutQuestion('The date moves.')).toBe('The date moves.');
    expect(endWithoutQuestion('Is the date fixed? It moves with the notice.')).toBe('Is the date fixed? It moves with the notice.');
    const quoted = 'Amara wrote "can we renew?" and the date moves with her answer.';
    expect(endWithoutQuestion(quoted)).toBe(quoted);
    const afterQuote = 'Amara asked "Can we renew?" The date moves with the notice.';
    expect(endWithoutQuestion(afterQuote)).toBe(afterQuote);
  });

  test('a written session shows the shortened note', async () => {
    const p = new ScriptedProvider([variant(REAL)]);
    const r = await answerVariant(inReflect(), s, 'it holds', p, 10);
    expect(r.state.variantNote).toBe(REAL_KEPT);
    expect(p.calls).toHaveLength(1);
  });

  test('a written note that is only a question is asked for again, saying why, and after the last ask is not assessed', async () => {
    const only = variant('Which would you raise first?');
    const p = new ScriptedProvider([only, only, only]);
    const st = inReflect();
    const r = await answerVariant(st, s, 'it holds', p, 10);
    expect(p.calls).toHaveLength(MAX_REASKS + 1);
    expect(p.calls[1].user).toContain(ASKS_PROBLEM);
    expect(p.calls[1].user).not.toContain('Which would you raise first?');
    expect(r.couldNotAssess).toBe(true);
    expect(r.state).toEqual(st);
    const q = new ScriptedProvider([only, variant('The date moves with the notice.')]);
    expect((await answerVariant(inReflect(), s, 'it holds', q, 10)).state.variantNote).toBe('The date moves with the notice.');
  });
});

describe('finish', () => {
  test('ends a reflecting session only', () => {
    expect(finish(inReflect(), 7)).toMatchObject({ stage: 'done', updatedAt: 7 });
    const st = { ...base(), stage: 'advise' as const };
    expect(finish(st, 7)).toBe(st);
  });
});

describe('note length', () => {
  const sentences = (n: number): string => {
    // Sentences of 10 characters each ("aaaaaaaaa."), joined by spaces, trimmed to exactly n.
    let t = '';
    while (t.length < n) t += (t ? ' ' : '') + 'aaaaaaaaa.';
    return t.slice(0, n);
  };
  test.each([599, 601, 1999])('a %i-character note is accepted and shown at no more than 600 characters', async (n) => {
    const text = sentences(n);
    expect(text).toHaveLength(n);
    const r = await ((p: ScriptedProvider, _t: string) => answerVariant(inReflect(), s, 'my reply', p, 10))(new ScriptedProvider([variant(text), variant('unused'), variant('unused')]), text);
    expect(r.couldNotAssess).toBeUndefined();
    const shown = r.state.variantNote!;
    expect(shown.length).toBeLessThanOrEqual(600);
    if (n <= 600) expect(shown).toBe(text);
    else {
      expect(text.startsWith(shown)).toBe(true);
      expect(shown.endsWith('.')).toBe(true);
    }
  });
  test('a note over 2,000 characters is rejected', async () => {
    const text = sentences(2001);
    const r = await ((p: ScriptedProvider, _t: string) => answerVariant(inReflect(), s, 'my reply', p, 10))(new ScriptedProvider([variant(text), variant(text), variant(text)]), text);
    expect(r.couldNotAssess).toBe(true);
    expect(r.state.variantNote).toBeFalsy();
  });
  test('a long note with no sentence end is cut at a word with an ellipsis', async () => {
    const text = 'word '.repeat(200).trim();
    const r = await ((p: ScriptedProvider, _t: string) => answerVariant(inReflect(), s, 'my reply', p, 10))(new ScriptedProvider([variant(text)]), text);
    const shown = r.state.variantNote!;
    expect(shown.length).toBeLessThanOrEqual(600);
    expect(shown.endsWith('word…')).toBe(true);
  });
});

describe('the changed-fact note opens with the observation, not with praise', () => {
  test('the opener is off before the closing question is, and the stored note is the trimmed one', async () => {
    const p = new ScriptedProvider([variant('I like how you kept the date in view. Which would you raise first?')]);
    const r = await answerVariant(inReflect(), s, 'it holds', p, 10);
    expect(r.state.variantNote).toBe('You kept the date in view.');
    expect(p.calls.filter((c) => c.purpose === 'variant')).toHaveLength(1);
    // A note that is only a praise opener and a question is still asked for again: the question is what goes.
    const only = new ScriptedProvider([variant('Great job. Which would you raise first?'), variant('The date is the risk here.')]);
    const r2 = await answerVariant(inReflect(), s, 'it holds', only, 10);
    expect(only.calls.filter((c) => c.purpose === 'variant')).toHaveLength(2);
    expect(r2.state.variantNote).toBe('The date is the risk here.');
  });
});
