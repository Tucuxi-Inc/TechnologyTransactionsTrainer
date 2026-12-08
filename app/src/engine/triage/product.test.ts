// The product-counsel lens (draft triage, Task 11; spec §6.10): a product document and a typed question share the product calls, the
// one-way-door, no-path and goal presses, the completeness check, the specialist flag and the overall advice. Every provider here is
// scripted.
import { afterEach, describe, expect, test, vi } from 'vitest';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import type { Reading } from '@/engine/own/read';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider, ReAskReason } from '@/provider/types';
import { NoticeNeeded } from './consent';
import {
  ADVICE_SENTENCES_MAX, ADVICE_TARGET, adviceDue, adviceFindings, contextNeeded, issueComplete, PRODUCT_CONSIDERATION_LINES, productConsiderations,
  productPress, productPressDue, PROPOSES, questionFindings, readingFromOwn, readQuestion,
} from './product';
import { catalogOf } from '@/content/catalog';
import { OWN_TEXT_MAX } from '@/content/schema';
import { asConfirmed } from '@/engine/own/own-test-kit';
import { testContent } from '@/test-content';
import { kindsFor, PRODUCT_KINDS } from './topics';
import { anIssue, asCleared, PRODUCT_TRIAGE, QUESTION_TRIAGE, TRIAGE } from './triage-test-kit';
import type { Issue, ProductContext, Triage } from './types';

const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const cleared = (t: Pick<Triage, 'id'>) => asCleared({ triageId: t.id, provider: 'scripted', model: 'scripted' });

type Recording = ScriptedProvider & Pick<Provider, 'onReask'> & { reasons: ReAskReason[] };
/** A scripted provider of press replies, keeping every re-ask's word. */
function provider(...replies: { weighs: string; question: string }[]): Recording {
  const p = new ScriptedProvider(replies.map((reply) => ({ purpose: 'press_call' as const, reply }))) as Recording;
  p.reasons = [];
  p.onReask = (why) => p.reasons.push(why);
  return p;
}
const withIssue = (issue: Issue, t: Triage): Triage => ({ ...t, issues: [issue, ...t.issues.filter((i) => i.id !== issue.id)] });
const press = (p: Provider, t: Triage, id: string | null) => productPress(p, cleared(t), t, id, V);

/** The kit's change before launch, with the change it requires and no lighter alternative: the goal press is due. */
const CHANGE: Issue = { ...PRODUCT_TRIAGE.issues[0], fallback: '' };
const PCTX = PRODUCT_TRIAGE.context as ProductContext;
/** A goal press framed by the cost the learner named, proposing nothing. */
const GOAL_Q = 'What would still let the team reach better shelf layouts, given about two weeks of work on the store server?';
/** The same, offering its own alternative. */
const PROPOSING_Q = 'What if the team sent hourly counts instead, given about two weeks of work on the store server?';

/** The same issue tied to the question's first fact, with the product document's context: a question with the document's facts. */
const asQuestion = (issue: Issue): [Issue, Triage] => {
  const q: Issue = { ...issue, quote: null, gap: null, fact: 0 };
  return [q, { ...QUESTION_TRIAGE, context: PCTX, issues: [q] }];
};

afterEach(() => vi.restoreAllMocks());

describe('readingFromOwn', () => {
  test("keeps the own reading's stated facts and restatement as a question's reading", () => {
    const r = { thin: false, title: 't', restated: 'Can coupon texts launch?', stated: ['Texts go to shoppers.', 'Launch is next month.'] } as Reading;
    expect(readingFromOwn(r)).toEqual({ facts: ['Texts go to shoppers.', 'Launch is next month.'], restated: 'Can coupon texts launch?' });
  });
});

describe('a product document and a question are one lens', () => {
  test('a product document triage uses the product calls and context exactly as a question does', async () => {
    expect(kindsFor(PRODUCT_TRIAGE)).toEqual(PRODUCT_KINDS);
    expect(kindsFor(QUESTION_TRIAGE)).toEqual(PRODUCT_KINDS);
    const variants: Partial<Issue>[] = [
      {}, { fallback: '' }, { call: 'hold', ask: '' }, { call: 'after_launch', undoable: false }, { call: 'fine', undoable: true },
      { cost: '' }, { reason: '' }, { call: null, specialist: 'Which states need signs?' },
    ];
    for (const over of variants) {
      const doc: Issue = { ...PRODUCT_TRIAGE.issues[0], ...over };
      const [qIssue, qt] = asQuestion(doc);
      expect(productPressDue(qIssue)).toBe(productPressDue(doc));
      expect(issueComplete(qIssue, qt)).toEqual(issueComplete(doc, PRODUCT_TRIAGE));
      for (const kind of ['one_way', 'no_path', 'goal'] as const) {
        expect(productConsiderations(kind, qt, qIssue)).toEqual(productConsiderations(kind, PRODUCT_TRIAGE, doc));
      }
    }
    // the same press is asked of both, under the same instructions
    const a = provider({ weighs: 'cost', question: GOAL_Q });
    const b = provider({ weighs: 'cost', question: GOAL_Q });
    const [qIssue, qt] = asQuestion(CHANGE);
    expect(await press(a, withIssue(CHANGE, PRODUCT_TRIAGE), CHANGE.id)).toMatchObject({ ok: true });
    expect(await press(b, qt, qIssue.id)).toMatchObject({ ok: true });
    expect(b.calls[0].system).toBe(a.calls[0].system);
  });
});

describe('productPressDue', () => {
  test('one-way after launch, then no path, then goal; otherwise none', () => {
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: 'after_launch', undoable: false }))).toBe('one_way');
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: 'hold', ask: '' }))).toBe('no_path');
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: 'hold', ask: 'Signs first.', fallback: '' }))).toBe('goal');
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: 'change', ask: 'Counts only.', fallback: ' ' }))).toBe('goal');
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: 'change', ask: 'Counts only.', fallback: 'Hourly summaries.' }))).toBeNull();
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: 'hold', ask: 'Signs first.', fallback: 'Signs in the pilot stores.' }))).toBeNull();
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: 'change', ask: '' }))).toBeNull();
    expect(productPressDue(anIssue({ id: 'a', title: 'a', call: null }))).toBeNull();
  });
});

describe('the product presses', () => {
  test('a change with an ask and no alternative draws a goal press that names the learner\'s cost or aim and proposes nothing', async () => {
    expect(productPressDue(CHANGE)).toBe('goal');
    const got = productConsiderations('goal', PRODUCT_TRIAGE, CHANGE);
    expect(got).toEqual([
      { id: 'goal', says: PRODUCT_CONSIDERATION_LINES.goal },
      { id: 'aim', says: PCTX.aim },
      { id: 'stage', says: expect.stringContaining('being built') },
      { id: 'cost', says: CHANGE.cost },
    ]);
    const p = provider({ weighs: 'cost', question: GOAL_Q });
    const r = await press(p, withIssue(CHANGE, PRODUCT_TRIAGE), CHANGE.id);
    expect(r).toMatchObject({ ok: true, value: { question: GOAL_Q, weighs: 'cost', reply: null } });
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].purpose).toBe('press_call');
    expect(p.calls[0].user).toContain(CHANGE.cost);
    expect(p.calls[0].user).toContain(PCTX.aim);
    expect(p.calls[0].system).toMatch(/never propose the alternative/i);
    expect(PROPOSES.test(GOAL_Q)).toBe(false);
  });

  test("a goal press that offers its own alternative is asked again with 'proposes the alternative'", async () => {
    for (const s of ['What if you sent counts?', 'What if the team waited?', 'Have you considered counts?', 'You could send counts, no?',
      'The team could wait, no?', 'They could wait, no?', 'How about counts?', 'Is one option to wait?']) {
      expect(PROPOSES.test(s), s).toBe(true);
    }
    const p = provider({ weighs: 'cost', question: PROPOSING_Q }, { weighs: 'cost', question: GOAL_Q });
    const r = await press(p, withIssue(CHANGE, PRODUCT_TRIAGE), CHANGE.id);
    expect(r).toMatchObject({ ok: true, value: { question: GOAL_Q } });
    expect(p.reasons).toEqual(['proposes the alternative']);
    expect(p.calls).toHaveLength(2);
    // still offering it after the re-asks: refused, never shown
    const q = provider(...Array.from({ length: 3 }, () => ({ weighs: 'cost', question: PROPOSING_Q })));
    expect(await press(q, withIssue(CHANGE, PRODUCT_TRIAGE), CHANGE.id)).toMatchObject({ ok: false, reason: 'unusable' });
  });

  test('one-way after launch is pressed once, with a question that does not say it is wrong', async () => {
    const issue: Issue = { ...PRODUCT_TRIAGE.issues[0], call: 'after_launch', ask: '', fallback: '', cost: '', undoable: false };
    const t = withIssue(issue, PRODUCT_TRIAGE);
    expect(productPressDue(issue)).toBe('one_way');
    expect(productConsiderations('one_way', t, issue)).toEqual([{ id: 'one_way', says: PRODUCT_CONSIDERATION_LINES.one_way }]);
    const good = 'What makes it safe here to let this follow after launch, when data already collected cannot be called back?';
    const p = provider({ weighs: 'one_way', question: 'Is it not wrong to let data already collected follow after launch?' }, { weighs: 'one_way', question: good });
    const r = await press(p, t, issue.id);
    expect(r).toMatchObject({ ok: true, value: { question: good, weighs: 'one_way' } });
    expect(p.reasons).toEqual(['wrong word']);
    expect(p.calls[0].system).toMatch(/what makes .*safe/i);
    // once pressed, never again
    const pressed: Issue = { ...issue, press: { question: good, weighs: 'one_way', reply: null, at: 5_000 } };
    expect(productPressDue(pressed)).toBeNull();
    const again = provider({ weighs: 'one_way', question: good });
    expect(await press(again, withIssue(pressed, PRODUCT_TRIAGE), pressed.id)).toBeNull();
    expect(again.calls).toHaveLength(0);
  });

  test('hold with no change is pressed for a path to launch', async () => {
    const issue = QUESTION_TRIAGE.issues[0];
    expect(productPressDue(issue)).toBe('no_path');
    expect(productConsiderations('no_path', QUESTION_TRIAGE, issue)).toEqual([{ id: 'no_path', says: PRODUCT_CONSIDERATION_LINES.no_path }]);
    const q = 'What would let the team ship coupon texts to shoppers near a store?';
    const p = provider({ weighs: 'no_path', question: q });
    expect(await press(p, QUESTION_TRIAGE, issue.id)).toMatchObject({ ok: true, value: { question: q, weighs: 'no_path' } });
    expect(p.calls[0].system).toMatch(/what would let the team ship/i);
  });

  test('fine-as-is on something that can be undone is not pressed', async () => {
    const issue: Issue = { ...PRODUCT_TRIAGE.issues[0], call: 'fine', ask: '', fallback: '', cost: '', undoable: true };
    expect(productPressDue(issue)).toBeNull();
    const p = provider({ weighs: 'no_path', question: 'What would let the team ship?' });
    expect(await press(p, withIssue(issue, PRODUCT_TRIAGE), issue.id)).toBeNull();
    expect(p.calls).toHaveLength(0);
    // nor after launch on what can be undone
    expect(productPressDue({ ...issue, call: 'after_launch' })).toBeNull();
  });

  test('a draft is never pressed by the product rule', async () => {
    const issue: Issue = { ...TRIAGE.issues[0], call: 'hold' as Issue['call'], ask: '' };
    const p = provider({ weighs: 'no_path', question: 'What would let the team ship?' });
    expect(await press(p, withIssue(issue, TRIAGE), issue.id)).toBeNull();
    expect(p.calls).toHaveLength(0);
  });

  test('the clearance is checked before anything else', async () => {
    const p = provider({ weighs: 'no_path', question: 'What would let the team ship?' });
    const wrong = asCleared({ triageId: QUESTION_TRIAGE.id, provider: 'scripted', model: 'another' });
    await expect(productPress(p, wrong, QUESTION_TRIAGE, 'q1', V)).rejects.toBeInstanceOf(NoticeNeeded);
    // even where nothing would be pressed: a draft, an issue not on the list, advice not due
    const draft = asCleared({ triageId: TRIAGE.id, provider: 'scripted', model: 'another' });
    await expect(productPress(p, draft, TRIAGE, 'i1', V)).rejects.toBeInstanceOf(NoticeNeeded);
    await expect(productPress(p, wrong, QUESTION_TRIAGE, 'nope', V)).rejects.toBeInstanceOf(NoticeNeeded);
    await expect(productPress(p, wrong, QUESTION_TRIAGE, null, V)).rejects.toBeInstanceOf(NoticeNeeded);
    expect(p.calls).toHaveLength(0);
  });
});

describe('issueComplete: what is still needed before an issue is saved, for both lenses', () => {
  test('a complete issue needs nothing', () => {
    expect(issueComplete(PRODUCT_TRIAGE.issues[0], PRODUCT_TRIAGE)).toEqual([]);
    expect(issueComplete(PRODUCT_TRIAGE.issues[1], PRODUCT_TRIAGE)).toEqual([]);
    expect(issueComplete(TRIAGE.issues[0], TRIAGE)).toEqual([]);
    // an issue noted in the sweep, with no call yet, may stand on the list
    expect(issueComplete(TRIAGE.issues[1], TRIAGE)).toEqual([]);
  });

  test('a change with no cost cannot be saved', () => {
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[0], cost: '  ' }, PRODUCT_TRIAGE)).toEqual(['cost']);
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[1], cost: '' }, PRODUCT_TRIAGE)).toEqual(['cost']);
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[0], call: 'fine', cost: '' }, PRODUCT_TRIAGE)).toEqual([]);
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[0], call: 'after_launch', cost: '' }, PRODUCT_TRIAGE)).toEqual([]);
  });

  test('a gap with no question cannot be saved', () => {
    const gap = PRODUCT_TRIAGE.issues[1];
    expect(issueComplete({ ...gap, gap: { topic: gap.gap!.topic, question: ' ' } }, PRODUCT_TRIAGE)).toEqual(['question']);
    const draftGap = anIssue({ id: 'g', title: 'Data return', gap: { topic: 'Data return', question: '' } });
    expect(issueComplete(draftGap, TRIAGE)).toEqual(['question']);
  });

  test('a specialist flag with no call cannot be saved', () => {
    const flagged: Issue = { ...PRODUCT_TRIAGE.issues[1], call: null, reason: '' };
    expect(issueComplete(flagged, PRODUCT_TRIAGE)).toEqual(['call']);
    expect(issueComplete({ ...flagged, specialist: null }, PRODUCT_TRIAGE)).toEqual([]);
    // a flag carries the question for the specialist
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[1], specialist: '  ' }, PRODUCT_TRIAGE)).toEqual(['specialist']);
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[1], specialist: `${'a'.repeat(300)}?` }, PRODUCT_TRIAGE)).toEqual(['specialist']);
  });

  test('any call needs a reason, and a draft fight or trade needs an ask', () => {
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[0], reason: ' ' }, PRODUCT_TRIAGE)).toEqual(['reason']);
    expect(issueComplete({ ...TRIAGE.issues[0], reason: '' }, TRIAGE)).toEqual(['reason']);
    expect(issueComplete({ ...TRIAGE.issues[0], ask: '' }, TRIAGE)).toEqual(['ask']);
    expect(issueComplete({ ...TRIAGE.issues[0], call: 'fight', ask: '' }, TRIAGE)).toEqual(['ask']);
    expect(issueComplete({ ...TRIAGE.issues[0], call: 'accept', ask: '' }, TRIAGE)).toEqual([]);
  });
});

describe('fix round 1', () => {
  const WORDS = 'Harbor Retail wants to text shoppers a coupon when they walk past a store, using the location their phone shares with our app. ';
  const atCap = WORDS.repeat(Math.ceil(OWN_TEXT_MAX / WORDS.length) + 1).slice(0, OWN_TEXT_MAX);

  test('R20: a question over OWN_TEXT_MAX is refused on the device and never sent; one at the cap is sent', async () => {
    const catalog = catalogOf(testContent());
    const over = asConfirmed(`${atCap}x`);
    expect(questionFindings(over)).toHaveLength(1);
    expect(questionFindings(atCap)).toEqual([]);
    const p = new ScriptedProvider([{ purpose: 'read_own', reply: { fail: 'network' } }]);
    const r = await readQuestion(p, cleared(QUESTION_TRIAGE), QUESTION_TRIAGE, catalog, over, V);
    expect(r).toMatchObject({ ok: false, reason: 'too_long' });
    expect(p.calls).toHaveLength(0);
    const q = new ScriptedProvider([{ purpose: 'read_own', reply: { fail: 'network' } }]);
    await readQuestion(q, cleared(QUESTION_TRIAGE), QUESTION_TRIAGE, catalog, asConfirmed(atCap), V);
    expect(q.calls.length).toBeGreaterThan(0);
    expect(q.calls[0].purpose).toBe('read_own');
    expect(q.calls[0].user).toContain(atCap.slice(-200));
    // the clearance first, even for a question that would be refused
    const wrong = asCleared({ triageId: QUESTION_TRIAGE.id, provider: 'scripted', model: 'another' });
    await expect(readQuestion(q, wrong, QUESTION_TRIAGE, catalog, over, V)).rejects.toBeInstanceOf(NoticeNeeded);
  });

  test("R21: a no-path press that offers the path itself is asked again with 'proposes the alternative'", async () => {
    const issue = QUESTION_TRIAGE.issues[0];
    const good = 'What would let the team ship this?';
    expect(PROPOSES.test(good)).toBe(false);
    const p = provider({ weighs: 'no_path', question: 'The team could ship once signs are up?' }, { weighs: 'no_path', question: good });
    expect(await press(p, QUESTION_TRIAGE, issue.id)).toMatchObject({ ok: true, value: { question: good } });
    expect(p.reasons).toEqual(['proposes the alternative']);
    expect(p.calls[0].system).toMatch(/never propose the path or the alternative yourself/i);
    // and the overall advice's press alike
    const notYet: Triage = { ...PRODUCT_TRIAGE, advice: { overall: 'not_yet', text: '' } };
    const a = provider({ weighs: 'no_path', question: 'How about a pilot, so the team can ship?' }, { weighs: 'no_path', question: good });
    expect(await press(a, notYet, null)).toMatchObject({ ok: true, value: { question: good } });
    expect(a.reasons).toEqual(['proposes the alternative']);
    expect(a.calls[0].system).toMatch(/never propose the path or the alternative yourself/i);
  });

  test("R22: a product change with no change required cannot be saved; a hold with none may (it draws the no-path press)", () => {
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[0], ask: ' ' }, PRODUCT_TRIAGE)).toEqual(['ask']);
    expect(issueComplete({ ...PRODUCT_TRIAGE.issues[1], ask: '' }, PRODUCT_TRIAGE)).toEqual([]);
  });
});

describe('the product context', () => {
  test('asks for every empty product fact and the audience, sector and stage; regions may stay blank', () => {
    expect(contextNeeded(PCTX)).toEqual([]);
    const bare: ProductContext = { ...PCTX, does: ' ', dataFlow: '', users: '', aim: '', stage: null, audience: null, sector: null, regions: '' };
    expect(contextNeeded(bare)).toEqual(['does', 'dataFlow', 'users', 'aim', 'audience', 'sector', 'stage']);
  });
});

describe('the overall advice', () => {
  const SIX = 'Launch the pilot. Put up signs. Send counts only. Keep footage local. Review in a month. Then go wide.';

  test('the overall advice over five sentences is held to five on screen and never sent', () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const structured = vi.spyOn(ScriptedProvider.prototype, 'structured');
    const got = adviceFindings(SIX);
    expect(Array.isArray(got)).toBe(true);
    expect(got).toHaveLength(1);
    expect(got[0].problem).toMatch(/6 sentences/);
    expect(got[0].says).toBeNull();
    expect(ADVICE_SENTENCES_MAX).toBe(5);
    expect(adviceFindings(SIX.replace(' Then go wide.', ''))).toEqual([]);
    expect(adviceFindings('')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(structured).not.toHaveBeenCalled();
  });

  test("'not yet' with no path written draws one no-path press, through productPress", async () => {
    const notYet: Triage = { ...PRODUCT_TRIAGE, advice: { overall: 'not_yet', text: '  ' } };
    expect(adviceDue(notYet)).toBe(true);
    expect(adviceDue({ ...notYet, advice: { overall: 'not_yet', text: 'Not until the signs are up.' } })).toBe(false);
    expect(adviceDue({ ...notYet, advice: { overall: 'with_changes', text: '' } })).toBe(false);
    expect(adviceDue(PRODUCT_TRIAGE)).toBe(false);
    expect(adviceDue({ ...TRIAGE, advice: { overall: 'not_yet', text: '' } })).toBe(false);
    const q = 'What would let the team ship the pilot?';
    const p = provider({ weighs: 'no_path', question: q });
    expect(await press(p, notYet, null)).toMatchObject({ ok: true, value: { question: q, weighs: 'no_path', reply: null } });
    expect(p.calls[0].system).toMatch(/what would let the team ship/i);
    // once pressed (the caller records the turn), never again
    const pressedOnce: Triage = { ...notYet, turns: [{ at: 6_000, text: q, kind: 'press', target: ADVICE_TARGET }] };
    expect(adviceDue(pressedOnce)).toBe(false);
    const again = provider({ weighs: 'no_path', question: q });
    expect(await press(again, pressedOnce, null)).toBeNull();
    expect(again.calls).toHaveLength(0);
  });
});

describe('the call at a product press', () => {
  test('an issue press records the call held when it was asked; the advice press has none to record', async () => {
    const r = await press(provider({ weighs: 'cost', question: GOAL_Q }), withIssue(CHANGE, PRODUCT_TRIAGE), CHANGE.id);
    expect(r).toMatchObject({ ok: true, value: { callAtPress: CHANGE.call } });
    expect(CHANGE.call).not.toBeNull();
  });
});
