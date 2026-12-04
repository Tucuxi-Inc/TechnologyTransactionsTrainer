// One rule, held by one function, for every text of an own session that can speak of a habit (Task 11, amended 2026-11-24):
// it names only a habit of the session by its name (the point's own for the acknowledgement), or none. The acknowledgement,
// the margin note, the last note, the note on the changed-fact reply and the narrative each pass through it, so a paraphrase
// of a habit that one of them refused is refused by all five, and the name the rule licenses is accepted by all five.
// Every provider is scripted; the cards and situations are made up.
import { describe, expect, test } from 'vitest';
import { submitDraft } from '@/engine/advise';
import { submitAnswer } from '@/engine/analyse';
import { FEEDBACK_HEAD } from '@/engine/generate';
import { CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { ownHabitProblem } from '@/engine/followup';
import { BRINGS_IN_NAME, OWN_RULES } from '@/engine/own/read';
import { sessionNarrativePrompt } from '@/engine/prompts';
import { tellSession } from '@/engine/readback';
import { answerOwnVariant } from '@/engine/reflect';
import { startSession, type SessionState } from '@/engine/session';
import { ScriptedProvider, type ScriptEntry } from '@/provider/scripted';
import { MAX_REASKS } from '@/provider/retry';
import { ownAt, ownContent, ownScenario, V, withOwn } from './own-test-kit';
import { ownFeedback, OWN_NARRATIVE_HABIT_PROBLEM, OWN_OTHER_HABIT_PROBLEM, OWN_RUNG_PROBLEM, OWN_VERDICT_PROBLEM, ownDraftNotePrompt, ownVariantPrompt } from './stages';
import { ownShownProblem } from '@/engine/followup';
import { NARRATIVE_NAMES_HEAD, NARRATIVE_NAMES_LINE } from '@/engine/prompts';

const s = ownScenario();
const c = withOwn(s);
const names = [...new Set(s.points.map((p) => ownContent.habit(p.habit).name))];
const [name0, name1] = names;
const readOf = (shows: boolean, quote = ''): ScriptEntry => ({
  purpose: 'read_answer',
  reply: { specifics: [{ shown: shows, quote }], gap: shows ? 'none' : 'missing_idea', touched: [] },
});
const RE_ASKED = `${FEEDBACK_HEAD}\n- ${OWN_OTHER_HABIT_PROBLEM}`;
/** The re-ask of a text about the whole session (the margin notes, the changed-fact note): the narrative's reason, never "this point's". */
const SESSION_RE_ASKED = `${FEEDBACK_HEAD}\n- ${OWN_NARRATIVE_HABIT_PROBLEM}`;
/** A paraphrase of a habit: it speaks of one and is not any card's name. */
const PARAPHRASE = 'It shows the habit of weighing who carries the cost.';

describe('the one function', () => {
  test('a text that speaks of a habit names only a habit it is licensed to name, by its name; one that speaks of none is fine', () => {
    expect(ownHabitProblem(PARAPHRASE, [name0])).toBe(OWN_OTHER_HABIT_PROBLEM);
    expect(ownHabitProblem(PARAPHRASE, [])).toBe(OWN_OTHER_HABIT_PROBLEM);
    expect(ownHabitProblem(`It shows the habit ${name0}.`, [name0])).toBeNull();
    expect(ownHabitProblem(`It shows the habit ${name0.toUpperCase()}.`, [name0])).toBeNull();
    expect(ownHabitProblem(`It shows the habit ${name1}.`, [name0, name1])).toBeNull();
    // Another card's name is another habit: not licensed where only this point's habit is.
    expect(ownHabitProblem(`It shows the habit ${name1}.`, [name0])).toBe(OWN_OTHER_HABIT_PROBLEM);
    expect(ownHabitProblem('You named support and finance.', [name0])).toBeNull();
    expect(ownHabitProblem('You named support and finance.', [])).toBeNull();
    // A skill is spoken of as a habit is.
    expect(ownHabitProblem('That is a real skill.', [name0])).toBe(OWN_OTHER_HABIT_PROBLEM);
  });
});

describe('the acknowledgement, the margin note, the last note, the note on the changed-fact reply and the narrative are one rule', () => {
  test('the acknowledgement refuses a paraphrase and accepts the point’s habit by its name', async () => {
    const p = new ScriptedProvider([
      readOf(true, 'Support and finance carry'),
      { purpose: 'acknowledge', reply: PARAPHRASE },
      { purpose: 'acknowledge', reply: `It shows the habit ${name0}.` },
    ]);
    const r = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
    const acks = p.calls.filter((x) => x.purpose === 'acknowledge');
    expect(acks).toHaveLength(2);
    expect(acks[1].user).toContain(RE_ASKED);
    expect(r.state.points[0].turns.at(-1)!.text).toBe(`It shows the habit ${name0}.`);
  });

  test('the acknowledgement accepts only this point’s habit, not another card’s name', async () => {
    const p = new ScriptedProvider([
      readOf(true, 'Support and finance carry'),
      { purpose: 'acknowledge', reply: `It shows the habit ${name1}.` },
      { purpose: 'acknowledge', reply: 'You named support and finance.' },
    ]);
    const r = await submitAnswer(ownAt('analyse'), c, 'Support and finance carry the cost after the exit.', p, 10, undefined, undefined, undefined, V);
    expect(p.calls.filter((x) => x.purpose === 'acknowledge')[1].user).toContain(RE_ASKED);
    expect(r.state.points[0].turns.at(-1)!.text).toBe('You named support and finance.');
  });

  test('the margin note refuses the same paraphrase, saying why, and accepts a session habit by its name', async () => {
    const p = new ScriptedProvider([
      { purpose: 'draft_note', reply: { note: `The draft opens with the answer. ${PARAPHRASE}` } },
      { purpose: 'draft_note', reply: { note: 'The draft opens with the answer.' } },
    ]);
    const r = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', p, 10, undefined, V, names);
    expect(p.calls).toHaveLength(2);
    expect(p.calls[1].user).toContain(SESSION_RE_ASKED);
    expect(p.calls[1].user).not.toContain(OWN_OTHER_HABIT_PROBLEM);
    expect(r.state.notes).toEqual(['The draft opens with the answer.']);
    const named = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: `The draft opens with the answer, which is the habit ${name0}.` } }]);
    const r2 = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', named, 10, undefined, V, names);
    expect(named.calls).toHaveLength(1);
    expect(r2.state.notes).toEqual([`The draft opens with the answer, which is the habit ${name0}.`]);
  });

  test('a note refused every time is not shown: the mentor could not assess it', async () => {
    const bad = { purpose: 'draft_note' as const, reply: { note: `The draft opens with the answer. ${PARAPHRASE}` } };
    const p = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => bad));
    const r = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', p, 10, undefined, V, names);
    expect(r).toMatchObject({ couldNotAssess: true });
    expect(r.state.notes).toEqual(ownAt('advise').notes);
  });

  test('the last note, the revision, is checked as the first is', async () => {
    const at: SessionState = { ...ownAt('advise'), notes: ['The first note.'], draft: 'Short answer: not yet.' };
    const p = new ScriptedProvider([
      { purpose: 'draft_note', reply: { note: `The revision is clearer. ${PARAPHRASE}` } },
      { purpose: 'draft_note', reply: { note: 'The revision is clearer.' } },
    ]);
    const r = await submitDraft(at, s, 'Short answer: yes, with a condition.', p, 10, undefined, V, names);
    expect(p.calls[1].user).toContain(SESSION_RE_ASKED);
    expect(r.state.notes).toEqual(['The first note.', 'The revision is clearer.']);
    expect(r.state.revised).toBe(true);
  });

  test('a note with no habits given may name none: the rule is the same with an empty list', async () => {
    const p = new ScriptedProvider([
      { purpose: 'draft_note', reply: { note: `The draft opens with the answer, which is the habit ${name0}.` } },
      { purpose: 'draft_note', reply: { note: 'The draft opens with the answer.' } },
    ]);
    const r = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', p, 10, undefined, V);
    expect(p.calls[1].user).toContain(SESSION_RE_ASKED);
    expect(r.state.notes).toEqual(['The draft opens with the answer.']);
  });

  test('the note on the changed-fact reply refuses the paraphrase it once showed, and accepts a session habit by its name', async () => {
    const p = new ScriptedProvider([
      { purpose: 'variant', reply: { note: `The change bears on the vendor question. ${PARAPHRASE}` } },
      { purpose: 'variant', reply: { note: `The change bears on the vendor question, and on the habit ${name1}.` } },
    ]);
    const r = await answerOwnVariant(ownAt('reflect'), s, 'I would ask about the new vendor.', p, 10, undefined, V, names);
    expect(p.calls).toHaveLength(2);
    // The note is about the whole session: its re-ask says so, in the narrative's words, never "this point's habit".
    expect(p.calls[1].user).toContain(`${FEEDBACK_HEAD}\n- ${OWN_NARRATIVE_HABIT_PROBLEM}`);
    expect(p.calls[1].user).not.toContain(OWN_OTHER_HABIT_PROBLEM);
    expect(r.state.variantNote).toBe(`The change bears on the vendor question, and on the habit ${name1}.`);
  });

  test('a changed-fact note refused every time is stored as no note', async () => {
    const bad = { purpose: 'variant' as const, reply: { note: `The change bears on the vendor question. ${PARAPHRASE}` } };
    const p = new ScriptedProvider(Array.from({ length: MAX_REASKS + 1 }, () => bad));
    const r = await answerOwnVariant(ownAt('reflect'), s, 'A reply.', p, 10, undefined, V, names);
    expect(r.state).toMatchObject({ variantReply: 'A reply.', variantNote: null });
  });

  async function creditedAtReflect(): Promise<SessionState> {
    const p = new ScriptedProvider([readOf(true, 'Support takes the first'), { purpose: 'acknowledge', reply: 'You named support.' }]);
    const x = (await submitAnswer(ownAt('analyse'), c, 'Support takes the first call.', p, 10, undefined, undefined, undefined, V)).state;
    return { ...x, stage: 'reflect' };
  }

  test('the narrative drops the sentence that speaks of a habit by a paraphrase and keeps the one that names a session habit', async () => {
    const x = await creditedAtReflect();
    const kept = `The answers showed the habit ${name0} where the customer's exit came up.`;
    const reply = [PARAPHRASE, kept, 'The vendor missed two delivery dates, and that stays open.'].join(' ');
    // Asked once more for the paraphrase, and the filter applies to the second reply as it did to the first.
    const n = new ScriptedProvider([{ purpose: 'reflect_narrative', reply }, { purpose: 'reflect_narrative', reply }]);
    const r = await tellSession(x, c, n, 11, undefined, undefined, V);
    expect(r.state.narrative).toBe(`${kept} The vendor missed two delivery dates, and that stays open.`);
    expect(r.state.narrative).not.toContain('weighing');
  });

  const NARRATIVE_REASON = "names a habit by a name that is not one of this session's; name a habit only by its name here, or name none";
  const NARRATIVE_LINE = 'Name a habit only by one of these names, exactly as written, or name none.';
  const CLEAN = 'The vendor missed two delivery dates, and that stays open.';

  test('the narrative’s writer is told the session’s habit names, and that they are the only names it may use', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([{ purpose: 'reflect_narrative', reply: CLEAN }]);
    await tellSession(x, c, n, 11, undefined, undefined, V);
    const user = n.calls[0].user;
    expect(user).toContain('The habits this session practiced:');
    for (const name of names) expect(user).toContain(`- ${name}`);
    expect(user.endsWith(NARRATIVE_LINE)).toBe(true);
    expect(user.indexOf(`- ${names.at(-1)}`)).toBeLessThan(user.indexOf(NARRATIVE_LINE));
    // A written session's narrative is told neither the list nor the line.
    expect(sessionNarrativePrompt([{ habit: 'A', ending: 'unaided', rung: null, found: [], open: [] }]).user).not.toContain(NARRATIVE_LINE);
  });

  test('a narrative that names a habit otherwise is asked for once more, with the reason', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([
      { purpose: 'reflect_narrative', reply: `${PARAPHRASE} ${CLEAN}` },
      { purpose: 'reflect_narrative', reply: `The answers showed the habit ${name0}. ${CLEAN}` },
    ]);
    const r = await tellSession(x, c, n, 11, undefined, undefined, V);
    expect(n.calls).toHaveLength(2);
    expect(n.calls[0].user).not.toContain(FEEDBACK_HEAD);
    expect(n.calls[1].user).toContain(`${FEEDBACK_HEAD}\n- ${NARRATIVE_REASON}`);
    expect(r.state.narrative).toBe(`The answers showed the habit ${name0}. ${CLEAN}`);
  });

  test('there is one re-ask only: after it the filter applies as it did', async () => {
    const x = await creditedAtReflect();
    const bad = { purpose: 'reflect_narrative' as const, reply: `${PARAPHRASE} ${CLEAN}` };
    const n = new ScriptedProvider([bad, bad, bad]);
    const r = await tellSession(x, c, n, 11, undefined, undefined, V);
    expect(n.calls).toHaveLength(2);
    expect(r.state.narrative).toBe(CLEAN);
  });

  test('a narrative that would leave nothing is asked for once more; one that loses a sentence for another reason is not', async () => {
    const x = await creditedAtReflect();
    const none = new ScriptedProvider([
      { purpose: 'reflect_narrative', reply: 'Priya Raman would sign it.' },
      { purpose: 'reflect_narrative', reply: CLEAN },
    ]);
    expect((await tellSession(x, c, none, 11, undefined, undefined, V)).state.narrative).toBe(CLEAN);
    expect(none.calls).toHaveLength(2);
    // The reason is the true one: the sentence was dropped for bringing in a name, not for naming a habit.
    expect(none.calls[1].user).toContain(`${FEEDBACK_HEAD}\n- ${BRINGS_IN_NAME}`);
    expect(none.calls[1].user).not.toContain(NARRATIVE_REASON);
    const other = new ScriptedProvider([{ purpose: 'reflect_narrative', reply: `Priya Raman would sign it. ${CLEAN}` }]);
    expect((await tellSession(x, c, other, 11, undefined, undefined, V)).state.narrative).toBe(CLEAN);
    expect(other.calls).toHaveLength(1);
  });

  const S1 = 'The vendor missed two delivery dates, and that stays open.';
  const S2 = 'The sales lead wants it closed before the quarter ends.';
  const S3 = 'The customer wants a way out that costs nothing.';
  const reply = (r: string) => ({ purpose: 'reflect_narrative' as const, reply: r });

  test('a second reply that keeps fewer sentences does not replace the first', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([reply(`${PARAPHRASE} ${S1} ${S2}`), reply(`${PARAPHRASE} ${S3}`)]);
    expect((await tellSession(x, c, n, 11, undefined, undefined, V)).state.narrative).toBe(`${S1} ${S2}`);
    expect(n.calls).toHaveLength(2);
  });

  test('a second reply that keeps more replaces it', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([reply(`${PARAPHRASE} ${S1}`), reply(`${S2} ${S3}`)]);
    expect((await tellSession(x, c, n, 11, undefined, undefined, V)).state.narrative).toBe(`${S2} ${S3}`);
  });

  test('a tie keeps the first', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([reply(`${PARAPHRASE} ${S1}`), reply(`${PARAPHRASE} ${S2}`)]);
    expect((await tellSession(x, c, n, 11, undefined, undefined, V)).state.narrative).toBe(S1);
  });

  test('a second call that fails, is unusable or filters to nothing leaves the first reply’s sentences shown', async () => {
    const x = await creditedAtReflect();
    for (const second of [{ purpose: 'reflect_narrative' as const, reply: { fail: 'network' } }, reply('What next?'), reply(PARAPHRASE)]) {
      const n = new ScriptedProvider([reply(`${PARAPHRASE} ${S1}`), second]);
      expect((await tellSession(x, c, n, 11, undefined, undefined, V)).state.narrative, JSON.stringify(second.reply)).toBe(S1);
    }
  });

  test('the reason for a dropped rung sentence is the rung’s, not the habit’s', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([reply('Your answer reads as Competent.'), reply(S1)]);
    const r = await tellSession(x, c, n, 11, undefined, undefined, V);
    expect(n.calls[1].user).toContain(`${FEEDBACK_HEAD}\n- ${OWN_RUNG_PROBLEM}`);
    expect(n.calls[1].user).not.toContain(NARRATIVE_REASON);
    expect(r.state.narrative).toBe(S1);
  });

  test('a cause with no line of its own is asked again with no reason', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([reply('What happens next?'), reply(S1)]);
    const r = await tellSession(x, c, n, 11, undefined, undefined, V);
    expect(n.calls).toHaveLength(2);
    expect(n.calls[1].user).not.toContain(FEEDBACK_HEAD);
    expect(n.calls[1].user).not.toContain('RECENT CONVERSATION');
    expect(r.state.narrative).toBe(S1);
  });

  test('where both causes dropped sentences, both true reasons are given, in the form of the other texts', async () => {
    const x = await creditedAtReflect();
    const n = new ScriptedProvider([reply(`Your answer reads as Competent. ${PARAPHRASE} ${S1}`), reply(`${S1} ${S2}`)]);
    await tellSession(x, c, n, 11, undefined, undefined, V);
    expect(n.calls[1].user).toContain(`${FEEDBACK_HEAD}\n- ${OWN_RUNG_PROBLEM}\n- ${NARRATIVE_REASON}`);
  });

  test('the narrative’s prompt fits its budget with the longest pair of reasons', () => {
    const rows = Array.from({ length: 6 }, (_, i) => ({ habit: `A made-up habit name of forty characters ${i}`, ending: 'with_help' as const, rung: null, found: ['x '.repeat(40)], open: ['y '.repeat(40)] }));
    const reasons = [BRINGS_IN_NAME, NARRATIVE_REASON, OWN_RUNG_PROBLEM, OWN_VERDICT_PROBLEM];
    const feedback = [FEEDBACK_HEAD, ...reasons.map((x) => `- ${x}`)].join('\n');
    const p = sessionNarrativePrompt(rows, OWN_RULES, rows.map((r) => r.habit), feedback);
    expect(p.user).toContain(feedback);
    expect(feedback.length).toBeLessThan(SLOTS.conversation * CHARS_PER_TOKEN);
  });

  test('a narrative of which nothing survives is stored as none', async () => {
    const x = await creditedAtReflect();
    const bad = { purpose: 'reflect_narrative' as const, reply: PARAPHRASE };
    const r = await tellSession(x, c, new ScriptedProvider([bad, bad]), 11, undefined, undefined, V);
    expect(r.state.narrative).toBeNull();
  });

  test('the narrative’s prompt fits its slots with the list and line, and with the re-ask’s reason', () => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ habit: `A made-up habit name that runs fairly long ${i}`, ending: 'with_help' as const, rung: null, found: ['x '.repeat(40)], open: ['y '.repeat(40)] }));
    const list = rows.map((r) => r.habit);
    const p = sessionNarrativePrompt(rows, OWN_RULES, list, ownFeedback(NARRATIVE_REASON));
    const point = p.user.split('\n\n').find((part) => part.startsWith('POINT'))!;
    expect(point.length - 'POINT\n'.length).toBeLessThanOrEqual(SLOTS.point * CHARS_PER_TOKEN);
    expect(p.user).toContain(NARRATIVE_REASON);
    expect(p.user).toContain(NARRATIVE_LINE);
    expect(p.system.length + p.user.length).toBeLessThanOrEqual(Object.values(SLOTS).reduce((a, b) => a + b, 0) * CHARS_PER_TOKEN + 100);
  });

  test('a written session’s narrative and notes are not under this rule', async () => {
    // The seed's own note and narrative are checked as they were: a habit spoken of in them is not refused by this rule.
    const seed = ownContent.scenario('friday-signature');
    const p = new ScriptedProvider([{ purpose: 'draft_note', reply: { note: 'The draft shows a good habit of leading with the answer.' } }]);
    const at: SessionState = { ...startSession(seed, 'guided', 1, 'seed-sess'), stage: 'advise' };
    const r = await submitDraft(at, seed, 'Short answer: not yet.', p, 10);
    expect(p.calls).toHaveLength(1);
    expect(r.state.notes.at(-1)).toBe('The draft shows a good habit of leading with the answer.');
  });
});

// A habit's name, written as its card writes it, whose first word reads as a name (2026-12-03, a brought scenario's Reflect note
// refused on every attempt): the name check took it for a name the text does not give. The names are made up.
describe("a session habit's own name is never a name brought in", () => {
  const ODD = 'Quorvant unclear ledgers';
  const OTHER = 'Zelmorth the open table';
  const NOTE = `The change bears on your second question, and on the habit ${ODD}, since a figure needs someone to approve it.`;

  test('the premise: the first word of the made-up name reads as a name, and no learner text holds it', () => {
    expect(ownShownProblem(NOTE, s, ['A reply.'], V, [OTHER])).toBe(BRINGS_IN_NAME);
  });

  test('licensed, it is held as given, at any place in a sentence; another habit\'s name, not licensed, is still refused', () => {
    expect(ownShownProblem(NOTE, s, ['A reply.'], V, [ODD, OTHER])).toBeNull();
    expect(ownShownProblem(`${ODD} is the habit it bears on most.`, s, ['A reply.'], V, [ODD])).toBeNull();
    expect(ownShownProblem(`It bears on the habit ${ODD}, and on ${OTHER}.`, s, ['A reply.'], V, [ODD])).toBe(BRINGS_IN_NAME);
  });

  test('the note on the changed-fact reply that names the session habit as written is shown, on the first call', async () => {
    const p = new ScriptedProvider([{ purpose: 'variant', reply: { note: NOTE } }]);
    const r = await answerOwnVariant(ownAt('reflect'), s, 'A separate cap is what I wanted.', p, 10, undefined, V, [ODD, ...names]);
    expect(p.calls).toHaveLength(1);
    expect(r.state.variantNote).toBe(NOTE);
  });

  test('the changed-fact note\'s writer is told to name a habit only by one of the listed names, exactly as written', () => {
    const { user } = ownVariantPrompt(s, 'A reply.', { questions: ['Who is asking?'], habits: [ODD] });
    expect(user).toContain(`- ${ODD}\n${NARRATIVE_NAMES_LINE}`);
    // With no habits listed there are no names to keep to: the line is not given.
    expect(ownVariantPrompt(s, 'A reply.', { questions: ['Who is asking?'], habits: [] }).user).not.toContain(NARRATIVE_NAMES_LINE);
  });

  test('the margin note\'s writer is given the licensed names, with the same line; with none, the prompt is what it was', () => {
    const { user } = ownDraftNotePrompt(s, 'A draft.', [], 'client', undefined, [ODD, OTHER]);
    expect(user).toContain(`${NARRATIVE_NAMES_HEAD}\n- ${ODD}\n- ${OTHER}\n${NARRATIVE_NAMES_LINE}`);
    expect(ownDraftNotePrompt(s, 'A draft.', [], 'client', undefined, [])).toEqual(ownDraftNotePrompt(s, 'A draft.', [], 'client'));
    expect(ownDraftNotePrompt(s, 'A draft.', [], 'client').user).not.toContain(NARRATIVE_NAMES_LINE);
  });

  test('the margin note is written with the session\'s names, on its first ask and on a re-ask, and one naming a habit as written is shown', async () => {
    const note = `The draft opens with the answer, which is the habit ${ODD}.`;
    const p = new ScriptedProvider([
      { purpose: 'draft_note', reply: { note: `The draft opens with the answer. ${PARAPHRASE}` } },
      { purpose: 'draft_note', reply: { note } },
    ]);
    const r = await submitDraft(ownAt('advise'), s, 'Short answer: not yet.', p, 10, undefined, V, [ODD]);
    for (const call of p.calls) expect(call.user).toContain(`- ${ODD}\n${NARRATIVE_NAMES_LINE}`);
    expect(r.state.notes.at(-1)).toBe(note);
  });

  test('the longest margin note prompt with the longest list of names still fits its slots', () => {
    const long = Array.from({ length: 6 }, (_, i) => `A made-up habit name that runs fairly long ${i}`);
    const max = 'Word. '.repeat(250).slice(0, 1500);
    const asked = Array.from({ length: 4 }, () => ({ question: 'q'.repeat(300), fact: null, reply: 'a'.repeat(300) }));
    for (const fb of [undefined, ownFeedback(OWN_NARRATIVE_HABIT_PROBLEM)]) {
      const p = ownDraftNotePrompt(s, max, asked, 'supervising lawyer', fb, long);
      expect(p.user).toContain(NARRATIVE_NAMES_LINE);
      expect(p.system.length + p.user.length).toBeLessThanOrEqual(Object.values(SLOTS).reduce((a, b) => a + b, 0) * CHARS_PER_TOKEN + 100);
    }
  });
});
