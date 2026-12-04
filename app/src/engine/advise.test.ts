import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { DRAFT_VERDICT_PROBLEM, submitDraft, toReflect } from '@/engine/advise';
import { ADVISE_COACHES, ADVISE_COACH_LEAD } from '@/engine/advise-length';
import { CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import { NO_OPENING_VERDICT, NO_QUESTION_HERE, draftNotePrompt, variantPrompt } from '@/engine/prompts';
import { givesVerdict } from '@/engine/verdict';
import { ownFeedback, OWN_VERDICT_PROBLEM } from '@/engine/own/stages';
import { MAX_REASKS } from '@/provider/retry';
import { startSession, type SessionState } from '@/engine/session';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';

const content = testContent();
const s = content.scenario('friday-signature');
const inAdvise = (over: Partial<SessionState> = {}): SessionState => ({ ...startSession(s, 'guided', 1, 'sess'), stage: 'advise', ...over });
const note = (text: string): ScriptEntry => ({ purpose: 'draft_note', reply: { note: text } });
const noteCalls = (p: ScriptedProvider) => p.calls.filter((c) => c.purpose === 'draft_note').length;

describe('submitDraft', () => {
  test('one revision is allowed and a third submit changes nothing', async () => {
    const p = new ScriptedProvider([note('first'), note('second'), note('third')]);
    const a = await submitDraft(inAdvise(), s, 'draft one', p, 10);
    expect(a.state).toMatchObject({ draft: 'draft one', notes: ['first'], revised: false });
    const b = await submitDraft(a.state, s, 'draft two', p, 11);
    expect(b.state).toMatchObject({ draft: 'draft two', notes: ['first', 'second'], revised: true });
    const c = await submitDraft(b.state, s, 'draft three', p, 12);
    expect(c.state).toEqual(b.state);
    expect(noteCalls(p)).toBe(2);
  });

  test('an unusable note is reported, and the draft is kept', async () => {
    const p = new ScriptedProvider([{ purpose: 'draft_note', reply: { nope: 1 } }, { purpose: 'draft_note', reply: { nope: 1 } }, { purpose: 'draft_note', reply: { nope: 1 } }]);
    const r = await submitDraft(inAdvise(), s, 'my draft', p, 10);
    expect(r.couldNotAssess).toBe(true);
    expect(r.state).toMatchObject({ draft: 'my draft', notes: [], revised: false });
  });

  test('a failed revision keeps the new text, adds no note and is not counted as the revision', async () => {
    const p = new ScriptedProvider([note('first'), { purpose: 'draft_note', reply: { fail: 'network' } }, note('second')]);
    const a = await submitDraft(inAdvise(), s, 'one', p, 10);
    const b = await submitDraft(a.state, s, 'two', p, 11);
    expect(b.failure).toBe('network');
    expect(b.state).toMatchObject({ draft: 'two', notes: ['first'], revised: false });
    const c = await submitDraft(b.state, s, 'two again', p, 12);
    expect(c.state).toMatchObject({ notes: ['first', 'second'], revised: true });
  });

  test('a revision on the text the note was given on (space at either end aside) changes nothing and makes no call (review 2, M-7)', async () => {
    const p = new ScriptedProvider([note('first'), { purpose: 'draft_note', reply: { fail: 'network' } }, note('second')]);
    const a = await submitDraft(inAdvise(), s, 'one', p, 10);
    for (const same of ['one', '  one ']) expect((await submitDraft(a.state, s, same, p, 11)).state, same).toBe(a.state);
    expect(noteCalls(p)).toBe(1);
    // After a failed call the kept text is the new one, but the note was given on 'one': still no call on it.
    const failed = await submitDraft(a.state, s, 'one, revised', p, 12);
    expect(failed.failure).toBe('network');
    expect((await submitDraft(failed.state, s, 'one', p, 13)).state).toBe(failed.state);
    expect(noteCalls(p)).toBe(2);
    expect((await submitDraft(failed.state, s, 'one, revised', p, 14)).state.notes).toEqual(['first', 'second']);
    // The changed text gets its note: the revision is spent on it.
    expect(noteCalls(p)).toBe(3);
  });

  test('the prompt carries only the facts the learner found', async () => {
    const st = inAdvise({ asked: [{ question: 'q', fact: 'f-what', reply: s.facts.find((f) => f.id === 'f-what')!.text }] });
    const p = new ScriptedProvider([note('n')]);
    await submitDraft(st, s, 'draft', p, 10);
    const user = p.calls[0].user;
    expect(user).toContain(s.facts.find((f) => f.id === 'f-what')!.text.slice(0, 40));
    expect(user).not.toContain(s.facts.find((f) => f.id === 'f-where')!.text.slice(0, 40));
  });

  test.each([
    ['outside the advise stage', inAdvise({ stage: 'analyse' }), 'a draft'],
    ['an empty draft', inAdvise(), ''],
    ['a whitespace draft', inAdvise(), '  \n '],
    ['an over-long draft', inAdvise(), 'x'.repeat(MAX_ANSWER_CHARS + 1)],
  ])('%s: state unchanged and no model call', async (_n, st, draft) => {
    const p = new ScriptedProvider([note('n')]);
    const r = await submitDraft(st, s, draft, p, 10);
    expect(r.state).toEqual(st);
    expect(p.calls).toHaveLength(0);
  });

  test('a draft of exactly the limit is accepted, and the input state is not mutated', async () => {
    const st = inAdvise();
    const snap = structuredClone(st);
    const r = await submitDraft(st, s, 'x'.repeat(MAX_ANSWER_CHARS), new ScriptedProvider([note('n')]), 10);
    expect(r.state.notes).toEqual(['n']);
    expect(st).toEqual(snap);
  });
});

describe('the margin note may end in a question (ruling P-7 leaves Advise alone)', () => {
  test('a written note that ends in a question is kept whole', async () => {
    const q = 'The reply opens well. Which fact would you lead with?';
    const r = await submitDraft(inAdvise(), s, 'my draft', new ScriptedProvider([note(q)]), 10);
    expect(r.state.notes).toEqual([q]);
  });
});

// The real Advise margin note of a played session on a large hosted model, whole (ruling P-8): it opens with a verdict on
// the draft as a whole. Only its opening is read for the verdict; the rest of it is the model's.
const REAL_NOTE = 'This is strong. You led with \"don\'t sign as-is; we can get to yes with three changes,\" which gives Amara her decision in one line. That\'s the habit of answering the question asked before explaining. All three fixes are here, and you named who you need: security engineering and the people who know the federal and health contracts. One gap: compliance isn\'t on that list, and a change in law is their territory. Who on our side would tell you a new rule is coming before Ferrowind\'s price lands?';

describe('a written session checks the margin note on the device for a verdict (ruling P-8)', () => {
  test('the real note, which opens with a verdict, is asked for again with the written note\'s own line, without quoting it, and then is used when clean', async () => {
    expect(givesVerdict(REAL_NOTE)).toBe(true);
    const p = new ScriptedProvider([note(REAL_NOTE), note('It names who signs and what it costs.')]);
    const r = await submitDraft(inAdvise(), s, 'my draft', p, 10);
    expect(r.state.notes).toEqual(['It names who signs and what it costs.']);
    expect(noteCalls(p)).toBe(2);
    expect(DRAFT_VERDICT_PROBLEM).toBe('gives a verdict on the draft as a whole; start with something specific in it');
    expect(p.calls[1].user).toContain(ownFeedback(DRAFT_VERDICT_PROBLEM));
    // Not the own session's line, which tells the model to say what the answer shows without judging it: the written
    // voice asks for something specific that was right.
    expect(p.calls[1].user).not.toContain(OWN_VERDICT_PROBLEM);
    expect(p.calls[1].user).not.toContain('This is strong');
  });

  test('a note refused after the last ask is not assessed, and the draft is kept', async () => {
    const p = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => note(REAL_NOTE)));
    const r = await submitDraft(inAdvise(), s, 'my draft', p, 10);
    expect(noteCalls(p)).toBe(MAX_REASKS + 1);
    expect(r.couldNotAssess).toBe(true);
    expect(r.state).toMatchObject({ draft: 'my draft', notes: [], revised: false });
  });

  test('"wrong" is ordinary prose here: a note holding "if something goes wrong" is shown, with one call', async () => {
    const text = 'You named who takes the first call if something goes wrong.';
    const p = new ScriptedProvider([note(text)]);
    expect((await submitDraft(inAdvise(), s, 'my draft', p, 10)).state.notes).toEqual([text]);
    expect(noteCalls(p)).toBe(1);
  });

  test('"a strong indemnity" and "your strongest point of leverage" pass, with one call', async () => {
    for (const text of ['The draft leans on a strong indemnity, which the business can use.', 'Your strongest point of leverage is the renewal date.']) {
      const p = new ScriptedProvider([note(text)]);
      expect((await submitDraft(inAdvise(), s, 'my draft', p, 10)).state.notes).toEqual([text]);
      expect(noteCalls(p)).toBe(1);
    }
  });
});

describe('the prompts that ask for a note (ruling P-8)', () => {
  test('the margin-note prompts say not to open with a judgement, inside their room', () => {
    const long = { ...s, facts: s.facts.map((f) => ({ ...f, text: 'z'.repeat(2000) })), variant: { ...s.variant, changed_fact: 'c'.repeat(900), why: 'w'.repeat(900) } };
    for (const p of [draftNotePrompt(s, 'd', s.facts), draftNotePrompt(long, 'd'.repeat(1500), long.facts)]) {
      expect(p.system).toContain(NO_OPENING_VERDICT);
      expect(givesVerdict(`${p.system}\n${p.user}`)).toBe(false);
      expect(p.system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
    }
  });

  test('the written changed-fact prompt asks whether the reply fits what holds, and so carries no line against an opening judgement', () => {
    for (const p of [variantPrompt(s, 'r'), variantPrompt({ ...s, variant: { ...s.variant, changed_fact: 'c'.repeat(900), why: 'w'.repeat(900) } }, 'r'.repeat(1500))]) {
      expect(p.system).toContain('fits what holds');
      expect(p.system).not.toContain(NO_OPENING_VERDICT);
      expect(p.system).toContain(NO_QUESTION_HERE);
      expect(givesVerdict(`${p.system}\n${p.user}`)).toBe(false);
    }
  });
});

describe('toReflect', () => {
  test('moves from advise to reflect once a draft exists', () => {
    expect(toReflect(inAdvise({ draft: 'd', notes: ['n'] }), 9)).toMatchObject({ stage: 'reflect', updatedAt: 9 });
  });
  test('does nothing without a draft, or from another stage', () => {
    const noDraft = inAdvise();
    expect(toReflect(noDraft, 9)).toBe(noDraft);
    const other = inAdvise({ stage: 'analyse', draft: 'd' });
    expect(toReflect(other, 9)).toBe(other);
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
    const r = await ((p: ScriptedProvider, _t: string) => submitDraft(inAdvise(), s, 'my draft', p, 10))(new ScriptedProvider([note(text), note('unused'), note('unused')]), text);
    expect(r.couldNotAssess).toBeUndefined();
    const shown = r.state.notes[0]!;
    expect(shown.length).toBeLessThanOrEqual(600);
    if (n <= 600) expect(shown).toBe(text);
    else {
      expect(text.startsWith(shown)).toBe(true);
      expect(shown.endsWith('.')).toBe(true);
    }
  });
  test('a note over 2,000 characters is rejected', async () => {
    const text = sentences(2001);
    const r = await ((p: ScriptedProvider, _t: string) => submitDraft(inAdvise(), s, 'my draft', p, 10))(new ScriptedProvider([note(text), note(text), note(text)]), text);
    expect(r.couldNotAssess).toBe(true);
    expect(r.state.notes[0]).toBeFalsy();
  });
  test('a long note with no sentence end is cut at a word with an ellipsis', async () => {
    const text = 'word '.repeat(200).trim();
    const r = await ((p: ScriptedProvider, _t: string) => submitDraft(inAdvise(), s, 'my draft', p, 10))(new ScriptedProvider([note(text)]), text);
    const shown = r.state.notes[0]!;
    expect(shown.length).toBeLessThanOrEqual(600);
    expect(shown.endsWith('word…')).toBe(true);
  });
});

describe('the margin note coaches on three things and says when the reply has run long', () => {
  const five = 'Yes, we can sign. The cap is the open point. I would offer a higher cap at a stated sum. That protects both sides. Please confirm by Friday.';
  const six = `${five} Thanks.`;
  const runsLong = (system: string) => /The draft runs to \d+ sentences\. Say plainly that it has run long\./.test(system);

  test("the note's prompt holds the three lines, and the long line only for a long draft", () => {
    const short = draftNotePrompt(s, five, s.facts);
    expect(short.system).toContain(ADVISE_COACH_LEAD);
    for (const c of ADVISE_COACHES) expect(short.system).toContain(c);
    // After the instruction against an opening verdict, and before the reply's shape.
    expect(short.system.indexOf(NO_OPENING_VERDICT)).toBeLessThan(short.system.indexOf(ADVISE_COACH_LEAD));
    expect(short.system.indexOf(ADVISE_COACHES[2])).toBeLessThan(short.system.indexOf('Reply with JSON only'));
    expect(runsLong(short.system)).toBe(false);
    const long = draftNotePrompt(s, six, s.facts);
    expect(long.system).toContain('The draft runs to 6 sentences. Say plainly that it has run long.');
    expect(runsLong(draftNotePrompt(s, 'Yes.', []).system)).toBe(false);
  });

  test('a reply long by characters alone is coached under the characters form, in both prompts', () => {
    const one = `${'a'.repeat(600)}.`;
    const p = draftNotePrompt(s, one, s.facts);
    expect(p.system).toContain('The draft is long for a reply of this kind. Say plainly that it has run long.');
    expect(p.system).not.toMatch(/runs to \d+ sentences/);
    expect(draftNotePrompt(s, 'Yes. No. Maybe. Soon. Later. Never.', []).system).toContain('The draft runs to 6 sentences.');
    expect(draftNotePrompt(s, 'Yes, we can sign.', []).system).not.toContain('has run long');
  });

  test('both stay inside the role room at the longest draft allowed, and a revised draft gets the same lines', () => {
    const big = { ...s, facts: s.facts.map((f) => ({ ...f, text: 'z'.repeat(2000) })) };
    const max = 'Word. '.repeat(250).slice(0, MAX_ANSWER_CHARS);
    for (const p of [draftNotePrompt(big, max, big.facts), draftNotePrompt(big, max, big.facts, 'FEEDBACK')]) {
      expect(runsLong(p.system)).toBe(true);
      expect(p.system.length).toBeLessThanOrEqual(SLOTS.role * CHARS_PER_TOKEN);
    }
  });

  test('a revised draft is coached under its own length', async () => {
    const p = new ScriptedProvider([note('first'), note('second')]);
    const a = await submitDraft(inAdvise(), s, 'Yes, if the cap is a stated sum.', p, 10);
    await submitDraft(a.state, s, six, p, 11);
    expect(runsLong(p.calls[0].system)).toBe(false);
    expect(runsLong(p.calls[1].system)).toBe(true);
    for (const c of ADVISE_COACHES) expect(p.calls[1].system).toContain(c);
  });

  test('nothing refuses a long reply: it is sent as written, and the verdict check is as before', async () => {
    const reply = `${'A long and winding sentence about the cap and the date and the rest of it. '.repeat(18)}`.trim();
    expect(reply.length).toBeGreaterThan(1000);
    const p = new ScriptedProvider([note('The cap comes late in the draft.')]);
    const r = await submitDraft(inAdvise(), s, reply, p, 10);
    expect(r.couldNotAssess).toBeUndefined();
    expect(r.failure).toBeUndefined();
    expect(r.state).toMatchObject({ draft: reply, notes: ['The cap comes late in the draft.'] });
    expect(p.calls[0].user).toContain(reply);
    expect(p.calls[0].system).toContain('has run long');
    // The verdict check is unchanged: a verdict is still asked for again.
    const v = new ScriptedProvider([note('This is a great answer overall.'), note('The cap comes late.')]);
    expect((await submitDraft(inAdvise(), s, reply, v, 10)).state.notes).toEqual(['The cap comes late.']);
  });
});

describe('a note opens with the observation, not with praise', () => {
  test('the stored margin note is the trimmed one, cut to its shown length after the trim, and the verdict check reads the trimmed one', async () => {
    const p = new ScriptedProvider([note('I like how you led with the decision in one line.')]);
    const r = await submitDraft(inAdvise(), s, 'my draft', p, 10);
    expect(r.state.notes).toEqual(['You led with the decision in one line.']);
    expect(noteCalls(p)).toBe(1);
    // Over the shown length as written, within it once the opener is off: stored whole, not cut.
    const body = `You ${'name the fee and the date. '.repeat(22)}`.trim();
    expect(body.length).toBeGreaterThan(590);
    expect(body.length).toBeLessThanOrEqual(600);
    const long = `I like how you ${body.slice(4)}`;
    expect(long.length).toBeGreaterThan(600);
    const q = new ScriptedProvider([note(long)]);
    expect((await submitDraft(inAdvise(), s, 'my draft', q, 10)).state.notes).toEqual([body]);
    // A verdict after the opener is still seen, and is asked for again: the trim refuses nothing, and hides nothing.
    const v = new ScriptedProvider([note('I like how you named the fee in one line. This is strong.'), note('It names the fee in one line.')]);
    const rv = await submitDraft(inAdvise(), s, 'my draft', v, 10);
    expect(noteCalls(v)).toBe(2);
    expect(rv.state.notes).toEqual(['It names the fee in one line.']);
  });

  test('a note whose only fault was the opener passes with one call; a note opening with a verdict phrase is refused, not trimmed', async () => {
    const p = new ScriptedProvider([note('You correctly identified the renewal date as the risk.')]);
    const r = await submitDraft(inAdvise(), s, 'my draft', p, 10);
    expect(r.state.notes).toEqual(['You identified the renewal date as the risk.']);
    expect(noteCalls(p)).toBe(1);
    const v = new ScriptedProvider([note('This is strong. It names the fee and the date.'), note('It names the fee and the date.')]);
    const rv = await submitDraft(inAdvise(), s, 'my draft', v, 10);
    expect(noteCalls(v)).toBe(2);
    expect(rv.state.notes).toEqual(['It names the fee and the date.']);
  });
});
