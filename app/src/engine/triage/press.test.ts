// Pressing a learner's call (draft triage, Task 10; spec §6.5): what the habit weighs in this deal, asked as a question about what in
// the deal makes the call right; never a verdict, a rule or the mentor's own call. Every provider here is scripted; the depth index is
// built by hand over the frozen test content.
import { describe, expect, test } from 'vitest';
import type { CallFrom, DepthEntry, DepthIndex, DepthLevel, Tag } from '@/content/depth';
import { vocabularyData } from '@/content/vocabulary';
import { wholeSetRaw } from '@/content/whole-set';
import { CONTEXT_SAYS } from '@/engine/context';
import { vocabularyOf, type Vocabulary } from '@/engine/own/identify';
import { ScriptedProvider } from '@/provider/scripted';
import type { Provider, ReAskReason } from '@/provider/types';
import { testContent } from '@/test-content';
import { NoticeNeeded } from './consent';
import {
  considerationsAll, considerationsFor, FRAMING_WORDS, issueText, MENTOR_STANCE, PRESS_QUESTION_MAX, PRESS_RULE_PROBLEMS, pressCall, pressDue, pressFindings, pressSchema,
  PRESUMES, RULE_WORDS,
} from './press';
import { anIssue, asCleared, PRODUCT_TRIAGE, TRIAGE } from './triage-test-kit';
import type { DealContext, Issue, Triage } from './types';

const V: Vocabulary = vocabularyOf(vocabularyData(wholeSetRaw().cards));
const CONTENT = testContent();
const cleared = (t: Pick<Triage, 'id'>) => asCleared({ triageId: t.id, provider: 'scripted', model: 'scripted' });

/** The lead's own example of a press (§6.5). "you would spend" is the learner's would, not the mentor's. */
const EXAMPLE = 'What about this deal makes the liability cap the place where you would spend your negotiation capital?';
const HABIT = 'who-else-is-affected';
const even: Tag = { dimension: 'leverage', pole: 'even' };
const high: Tag = { dimension: 'stakes', pole: 'high' };
const low: Tag = { dimension: 'stakes', pole: 'low' };

const entry = (id: string, level: DepthLevel, tags: Tag[], call: CallFrom = 'expert'): DepthEntry => ({
  id, level, tags, call, detail: call, placed: false, ...(level === 'none' ? { instead: 'accept' as const } : {}),
});
/** His statement for HABIT: in this deal (even leverage) the habit is not taken at all; he would accept. */
const ACCEPT_HERE: DepthIndex = { [HABIT]: [entry('acc', 'none', [even])] };
const contentWith = (depth: DepthIndex) => ({ habit: (id: string) => CONTENT.habit(id), depth: () => depth });

/** The kit's cap issue, the learner fighting it, with a reason, and HABIT fixed on it. Not yet pressed. */
const fighting = (over: Partial<Issue> = {}): Issue =>
  ({ ...TRIAGE.issues[0], call: 'fight', reason: 'We carry the data risk if their systems fail.', habits: [HABIT], press: null, ...over });
/**
 * The kit's draft, with what the learner said the company needs from the deal in their own words: the liability cap is where they mean
 * to spend negotiation capital. The lead's example press names that consideration by its own words (R17), not by "deal".
 */
const NEEDS = 'Weekly reports, with our negotiation capital kept for the liability cap.';
const DEAL: Triage = { ...TRIAGE, context: { ...(TRIAGE.context as DealContext), needs: NEEDS } };
const withIssue = (issue: Issue, t: Triage = DEAL): Triage => ({ ...t, issues: [issue, ...t.issues.slice(1)] });

type Recording = ScriptedProvider & Pick<Provider, 'onReask'> & { reasons: ReAskReason[] };
/** A scripted provider of press replies (a string is a reply weighing `needs`), keeping every re-ask's word. */
function provider(...replies: (string | { weighs: string; question: string })[]): Recording {
  const p = new ScriptedProvider(replies.map((r) => ({ purpose: 'press_call' as const, reply: typeof r === 'string' ? { weighs: 'needs', question: r } : r }))) as Recording;
  p.reasons = [];
  p.onReask = (why) => p.reasons.push(why);
  return p;
}
const press = (p: Provider, t: Triage = withIssue(fighting()), depth: DepthIndex = ACCEPT_HERE) =>
  pressCall(p, cleared(t), t, t.issues[0].id, contentWith(depth), V);

/** A reply that breaks one guard is asked again with that guard's word, and the good reply after it is kept. */
async function askedAgainWith(bad: string | { weighs: string; question: string }, why: ReAskReason) {
  const p = provider(bad, EXAMPLE);
  const r = await press(p);
  expect(r).toMatchObject({ ok: true, value: { question: EXAMPLE, weighs: 'needs', reply: null } });
  expect(p.reasons).toEqual([why]);
  expect(p.calls).toHaveLength(2);
}

const EIGHT_POLES: DealContext['poles'] = {
  stakes: 'high', complexity: 'high', reversibility: 'hard', time: 'short', leverage: 'even', resources: 'scarce', relationship: 'ongoing', watching: 'outlier',
};
const ALL_POLES: Triage = { ...DEAL, context: { ...(DEAL.context as DealContext), poles: EIGHT_POLES } };

describe('considerationsFor', () => {
  test('orders side, value and needs, then the poles, then the habit card lines (R18)', () => {
    const card = CONTENT.habit(HABIT);
    const got = considerationsFor(fighting(), DEAL, CONTENT);
    const c = DEAL.context as DealContext;
    expect(got).toEqual([
      { id: 'side', says: expect.stringContaining('customer') },
      { id: 'value', says: expect.stringContaining(c.value) },
      { id: 'needs', says: expect.stringContaining(c.needs) },
      { id: 'stakes', says: CONTEXT_SAYS.stakes.high },
      { id: 'leverage', says: CONTEXT_SAYS.leverage.even },
      ...card.when_to_use.map((says, i) => ({ id: `w${i + 1}`, says })),
      ...card.when_not.map((says, i) => ({ id: `n${i + 1}`, says })),
    ]);
  });

  test('puts the dimensions of the statement that made the press due before the other poles', () => {
    expect(considerationsFor(fighting(), DEAL, CONTENT, ACCEPT_HERE).map((x) => x.id).slice(0, 5)).toEqual(['side', 'value', 'needs', 'leverage', 'stakes']);
  });

  test('with eight poles set, keeps side, value, needs and the triggering dimension', () => {
    const watched: DepthIndex = { [HABIT]: [entry('w', 'none', [{ dimension: 'watching', pole: 'outlier' }])] };
    const got = considerationsFor(fighting({ habits: [HABIT, 'offer-a-yes-if', 'why-now'] }), ALL_POLES, CONTENT, watched).map((x) => x.id);
    expect(got).toHaveLength(8);
    expect(got.slice(0, 4)).toEqual(['side', 'value', 'needs', 'watching']);
  });

  test('leaves out what the learner did not give, and never holds more than eight', () => {
    const bare: Triage = { ...TRIAGE, context: { side: 'customer', sideNote: '', needs: '', value: '  ', poles: {} } };
    expect(considerationsFor(fighting(), bare, CONTENT).map((x) => x.id)).not.toEqual(expect.arrayContaining(['value']));
    expect(considerationsFor(fighting(), bare, CONTENT).map((x) => x.id)).not.toContain('needs');
    const many = considerationsFor(fighting({ habits: [HABIT, 'offer-a-yes-if', 'why-now'] }), ALL_POLES, CONTENT);
    expect(many.length).toBe(8);
    expect(new Set(many.map((x) => x.id)).size).toBe(many.length);
  });
});

describe('pressDue', () => {
  test("pressDue is false when every holding statement matches the call's level", () => {
    // fight is in full; his in-full statement holds; his statement for another level does not hold here
    const depth: DepthIndex = { [HABIT]: [entry('full-hi', 'full', [high]), entry('acc-low', 'none', [low])] };
    expect(pressDue(fighting(), withIssue(fighting()), depth)).toBe(false);
    // a trade is lightly: his lightly statement holding matches it
    const trading = fighting({ call: 'trade' });
    expect(pressDue(trading, withIssue(trading), { [HABIT]: [entry('l', 'lightly', [even])] })).toBe(false);
  });

  test('pressDue is true when his none/accept statement holds and the learner fights', () => {
    expect(pressDue(fighting(), withIssue(fighting()), ACCEPT_HERE)).toBe(true);
    // and the other way: he would take it in full here, and the learner lets it go
    const lettingGo = fighting({ call: 'let_go' });
    expect(pressDue(lettingGo, withIssue(lettingGo), { [HABIT]: [entry('f', 'full', [high, even])] })).toBe(true);
  });

  test("a model's statement that holds at another level never presses; only his do", () => {
    expect(pressDue(fighting(), withIssue(fighting()), { [HABIT]: [entry('m', 'none', [even], 'model')] })).toBe(false);
  });

  test("only the issue's own habits count", () => {
    expect(pressDue(fighting(), withIssue(fighting()), { 'why-now': [entry('acc', 'none', [even])] })).toBe(false);
  });

  test('never presses a call with no reason yet, or an issue with no call', () => {
    const noReason = fighting({ reason: '   ' });
    expect(pressDue(noReason, withIssue(noReason), ACCEPT_HERE)).toBe(false);
    const noCall = fighting({ call: null });
    expect(pressDue(noCall, withIssue(noCall), ACCEPT_HERE)).toBe(false);
  });

  test('an issue is pressed at most once', async () => {
    const pressed = fighting({ press: { question: EXAMPLE, weighs: 'leverage', reply: 'We hold the data.', at: 5_000 } });
    expect(pressDue(pressed, withIssue(pressed), ACCEPT_HERE)).toBe(false);
    const p = provider(EXAMPLE);
    expect(await press(p, withIssue(pressed))).toBeNull();
    expect(p.calls).toHaveLength(0);
  });

  test('a product-lens triage is not pressed by the deal rule (its press is Task 11)', () => {
    // the same issue and context on a draft would be pressed: only the lens decides
    const issue = fighting();
    const lens = (kind: Triage['kind']): Triage => ({ ...withIssue(issue), kind });
    expect(pressDue(issue, lens('draft'), ACCEPT_HERE)).toBe(true);
    expect(pressDue(issue, lens('product'), ACCEPT_HERE)).toBe(false);
    expect(pressDue(issue, lens('question'), ACCEPT_HERE)).toBe(false);
    expect(pressDue({ ...PRODUCT_TRIAGE.issues[0], habits: [HABIT] }, PRODUCT_TRIAGE, ACCEPT_HERE)).toBe(false);
  });
});

describe('issueText', () => {
  test("is the learner's title and the quote, the fact, or for a gap its topic and question", () => {
    expect(issueText(TRIAGE.issues[0], TRIAGE)).toContain(TRIAGE.issues[0].quote!.text);
    const gap = PRODUCT_TRIAGE.issues[1];
    expect(issueText(gap, PRODUCT_TRIAGE)).toContain(gap.gap!.topic);
    expect(issueText(gap, PRODUCT_TRIAGE)).toContain(gap.gap!.question);
  });
});

describe('pressSchema', () => {
  test('takes one of the given ids and a question of at most 300 characters', () => {
    const s = pressSchema(['w1', 'leverage']);
    expect(s.safeParse({ weighs: 'leverage', question: EXAMPLE }).success).toBe(true);
    expect(s.safeParse({ weighs: 'stakes', question: EXAMPLE }).success).toBe(false);
    expect(s.safeParse({ weighs: 'w1', question: `${'a'.repeat(PRESS_QUESTION_MAX - 1)}?` }).success).toBe(true);
    expect(s.safeParse({ weighs: 'w1', question: `${'a'.repeat(PRESS_QUESTION_MAX)}?` }).success).toBe(false);
  });
});

describe("the press's seven guards: each reply breaks one and is asked again with its word", () => {
  test('1. exactly one question, ending in its question mark', async () => {
    await askedAgainWith(`${EXAMPLE} Why?`, 'not one question');
    await askedAgainWith('This deal makes the liability cap the place where you would spend your negotiation capital.', 'not one question');
    await askedAgainWith(`${EXAMPLE} Think about the deal.`, 'not one question');
  });

  test('2. no "wrong", no verdict, no rung', async () => {
    await askedAgainWith('What about this deal makes the liability cap, not the wrong clause, the place where you would spend your negotiation capital?', 'wrong word');
    await askedAgainWith(`Good point. ${EXAMPLE}`, 'verdict');
    await askedAgainWith(`At the expert level, what about this deal makes the liability cap the place where you would spend your negotiation capital?`, 'names a rung');
  });

  test('3. states no rule: no rule word', async () => {
    await askedAgainWith('What about this deal makes the liability cap always the place where you would spend your negotiation capital?', 'states a rule');
  });

  test('3. states no rule: no instruction', async () => {
    await askedAgainWith('You should weigh the deal: what makes the liability cap the place where you would spend your negotiation capital?', 'states a rule');
  });

  test('4. says nothing of what the mentor would do, and the learner\'s "you would" is not caught', async () => {
    await askedAgainWith('I would ask: what about this deal makes the liability cap the place where you would spend your negotiation capital?', 'says what it would do');
    await askedAgainWith('In your shoes, what about this deal makes the liability cap the place to spend negotiation capital?', 'says what it would do');
    const r = { weighs: 'needs', question: EXAMPLE };
    const t = withIssue(fighting());
    expect(pressFindings(r, t.issues[0], t, considerationsFor(t.issues[0], t, CONTENT), V)).toEqual([]);
  });

  test('5. does not presume the call is wrong', async () => {
    await askedAgainWith('Are you sure this deal makes the liability cap the place where you would spend your negotiation capital?', 'presumes the call');
  });

  test('6. names the consideration it chose', async () => {
    await askedAgainWith({ weighs: 'n1', question: EXAMPLE }, 'names a habit otherwise');
  });

  test('6. a question that shares only "deal" (a framing word) with its consideration does not name it (R17)', async () => {
    // leverage.even says "…each needs this deal about as much…": the lead's example shares only "deal" with it
    await askedAgainWith({ weighs: 'leverage', question: EXAMPLE }, 'names a habit otherwise');
    await askedAgainWith({ weighs: 'value', question: 'What in this deal makes the liability cap the place to spend negotiation capital?' }, 'names a habit otherwise');
    expect(FRAMING_WORDS).toContain('deal');
  });

  test("6. the lead's example names the learner's need by its own words: liability, cap, negotiation capital", () => {
    const t = withIssue(fighting());
    const cs = considerationsFor(t.issues[0], t, CONTENT);
    expect(pressFindings({ weighs: 'needs', question: EXAMPLE }, t.issues[0], t, cs, V)).toEqual([]);
  });

  test('7. brings in no name, figure or contact the source lacks', async () => {
    await askedAgainWith('What about this deal with Globex makes the liability cap the place where you would spend your negotiation capital?', 'brings in a name');
    await askedAgainWith('What about this deal makes a cap of 3 times fees the place where you would spend your negotiation capital?', 'brings in a figure');
    await askedAgainWith('What about this deal, per legal@example.com, makes the liability cap the place where you would spend your negotiation capital?', 'brings in a contact');
  });

  test("7. the source is the section, the learner's own words and the considerations", () => {
    const t = withIssue(fighting());
    const cs = considerationsFor(t.issues[0], t, CONTENT);
    const ok = (question: string, weighs = 'needs') => pressFindings({ weighs, question }, t.issues[0], t, cs, V);
    // the value consideration's figure, the reason's and the ask's words, and the section's
    expect(ok('Does a deal worth $80,000 a year make the liability cap where you would spend your negotiation capital?', 'value')).toEqual([]);
    expect(ok('With twelve months of fees at stake, what about this deal makes the cap where you would spend negotiation capital?')).toEqual([]);
    expect(ok('What about this deal makes the cap at 36 months where you would spend negotiation capital?').map((f) => f.problem))
      .toEqual(['"question": brings in a number the source does not give']);
  });

  test("7. with eight poles set, a press citing the learner's own deal value is not refused", async () => {
    const t = withIssue(fighting({ habits: [HABIT, 'offer-a-yes-if', 'why-now'] }), ALL_POLES);
    const q = 'Is a deal worth $80,000 a year the place where you would spend your negotiation capital on the liability cap?';
    const p = provider({ weighs: 'value', question: q });
    expect(await press(p, t)).toMatchObject({ ok: true, value: { question: q, weighs: 'value' } });
    expect(p.reasons).toEqual([]);
  });

  test('7. the source is every consideration, not only the eight offered', () => {
    // a card line with a figure, cut from the eight by the deal's own facts, still counts as source
    const content = {
      habit: (id: string) => (id === HABIT ? { ...CONTENT.habit(HABIT), when_not: ['A deal worth under 5,000 a year'] } : CONTENT.habit(id)),
      depth: () => ACCEPT_HERE,
    };
    const t = withIssue(fighting(), ALL_POLES);
    const offered = considerationsFor(t.issues[0], t, content, ACCEPT_HERE);
    expect(offered.map((x) => x.says)).not.toContain('A deal worth under 5,000 a year');
    const q = 'Does a cap under 5,000 a year make the liability cap where you would spend your negotiation capital?';
    expect(pressFindings({ weighs: 'needs', question: q }, t.issues[0], t, offered, V, considerationsAll(t.issues[0], t, content, ACCEPT_HERE))).toEqual([]);
    expect(pressFindings({ weighs: 'needs', question: q }, t.issues[0], t, offered, V).map((f) => f.problem)).toEqual(['"question": brings in a number the source does not give']);
  });

  test('a press that names the consideration and asks what in this deal makes the call right is accepted as given', async () => {
    const p = provider(EXAMPLE);
    const r = await press(p);
    expect(r).toMatchObject({ ok: true, value: { question: EXAMPLE, weighs: 'needs', reply: null } });
    expect(p.reasons).toEqual([]);
    expect(p.calls).toHaveLength(1);
    expect(p.calls[0].purpose).toBe('press_call');
  });

  test('the word lists are the exported constants, one per guard', () => {
    expect(RULE_WORDS.test('standard practice')).toBe(true);
    expect(MENTOR_STANCE.test('my advice')).toBe(true);
    expect(PRESUMES.test('reconsider')).toBe(true);
    expect(PRESS_RULE_PROBLEMS).toHaveLength(7);
  });
});

describe('pressCall', () => {
  test('is null, with no call, when no press is due', async () => {
    const p = provider(EXAMPLE);
    expect(await press(p, withIssue(fighting()), {})).toBeNull();
    expect(p.calls).toHaveLength(0);
  });

  test('nothing is sent without the notice', async () => {
    const t = withIssue(fighting());
    const p = provider(EXAMPLE);
    const other = asCleared({ triageId: t.id, provider: 'scripted', model: 'another' });
    await expect(pressCall(p, other, t, t.issues[0].id, contentWith(ACCEPT_HERE), V)).rejects.toThrow(NoticeNeeded);
    expect(p.calls).toHaveLength(0);
  });

  test("the prompt carries the call, its reason and the considerations by id, and never a press's reply", async () => {
    const other = anIssue({ id: 'i9', title: 'Fees', quote: TRIAGE.issues[1].quote, press: { question: 'Q?', weighs: 'w1', reply: 'OUR SECRET REPLY', at: 1 } });
    const t = { ...withIssue(fighting()), issues: [fighting(), other] };
    const p = provider(EXAMPLE);
    await press(p, t);
    const sent = `${p.calls[0].system}\n${p.calls[0].user}`;
    expect(sent).toContain('fight');
    expect(sent).toContain(fighting().reason);
    expect(sent).toContain(`leverage: ${CONTEXT_SAYS.leverage.even}`);
    expect(sent).not.toContain('OUR SECRET REPLY');
  });

  test('a reply still found wanting after the re-asks is unusable', async () => {
    const bad = 'Are you sure this deal makes the liability cap the place where you would spend your negotiation capital?';
    const r = await press(provider(bad, bad, bad));
    expect(r).toMatchObject({ ok: false, reason: 'unusable' });
  });
});

describe('the call at the press', () => {
  test('a press records the call the learner had made when it was asked (callAtPress)', async () => {
    const r = await press(provider(EXAMPLE));
    expect(r).toMatchObject({ ok: true, value: { callAtPress: 'fight' } });
  });
});
