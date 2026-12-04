// What a point where less than the whole habit is the call says: its reveal, whose word each part of it is, and the stored
// depth built from the plan's target and the statement's prose. Made-up statements only.
import { describe, expect, test } from 'vitest';
import { PointDepthSchema, type PointDepth } from '@/content/schema';
import { keepsSomething, type DepthProse } from '@/content/depth';
import type { Target } from '@/engine/picker';
import { MODEL_PLACED_CONFIRMED } from '@/ui/copy-batch-4';
import { CONTEXT_POLES, type Dimension } from '@/content/context-poles';
import type { PointKind } from '@/content/depth';
import type { QuoteSpan } from '@/engine/quote';
import {
  ABOVE_LADDER, CONCEDE_LEAD, DEFER_LEAD, depthBlockOf, depthSourceLine, DIMENSION_ASK, ESCALATE_LEAD, FULL_HERE, fullHere, GO_AHEAD_LEAD, HOLD_LEAD, LESS_LEADS, LESS_LEVELS,
  LESS_NUDGE, LESS_SMALLER, lessPlacement, lessReveal, LIGHTLY_LEAD, MODEL_PLACED, MODEL_REASON, placedLine, tipsTheCall, TIPS_THE_CALL, WEIGHED_HOLDING_BACK, WORTH_PRESSING,
} from '@/engine/less-point';

const REASON = 'The buyer is the only one this season, so pressing the form would cost the order.';
const base = { statement: 'zq90test', when: 'The made-up buyer is the only one this season', call: 'expert' as const, detail: 'expert' as const, placed: false, tags: [] };
const notAtAll = { instead: 'sign' as const, insteadSays: 'Signs the form as it stands', givesUp: 'Any say over the delivery dates', noteForLater: 'Raise the dates at renewal' };
const depthOf = (level: PointDepth['level'], more: Partial<PointDepth> = {}): PointDepth => {
  if (level === 'lightly') return { ...base, level, does: 'Asks one question about the dates and lets the rest pass', ...more } as PointDepth;
  const instead = { concede: 'sign', go_ahead: 'proceed', defer: 'defer', hold: 'hold_firm', escalate: 'escalate' }[level];
  return { ...base, ...notAtAll, level, instead, ...more } as PointDepth;
};
const lines = (s: string) => s.split('\n');
/** A data field as the reveal shows it: with a full stop when it has no closing mark (M-2). */
const dot = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const count = (hay: string, needle: string) => hay.split(needle).length - 1;


/**
 * After a colon only an ordinary opening word loses its capital (final review M3): one with no digit, not the pronoun "I", and
 * either "A" or "An" or a word whose other letters are all lower case. The rule cannot know a name: "Vantrell's" is lowered.
 */
const M3_ROWS: [string, string][] = [
  ['I think the cap is fair.', 'I think the cap is fair.'],
  ["I'd sign it as it stands.", "I'd sign it as it stands."],
  ["I'm keeping the one ask.", "I'm keeping the one ask."],
  ['Q3 results are due.', 'Q3 results are due.'],
  ['W-2 forms are filed later.', 'W-2 forms are filed later.'],
  ['A short pilot runs first.', 'a short pilot runs first.'],
  ['An early exit stays open.', 'an early exit stays open.'],
  ['Only the fee matters.', 'only the fee matters.'],
  ['NDA review only.', 'NDA review only.'],
  ["Vantrell's draft is taken as sent.", "vantrell's draft is taken as sent."],
];

describe('the reveal', () => {
  test('the reveal for a conceded point opens with the lead\'s sentence, word for word', () => {
    expect(CONCEDE_LEAD).toBe('Here an experienced counsel would make a strategic decision to concede this point in order to achieve the overall goals of the business they support, noting what they gave up and why.');
    expect(lines(lessReveal({ reveal: REASON, depth: depthOf('concede') }))[0]).toBe(CONCEDE_LEAD);
  });

  test('it then gives the reason, what is given up and what to watch, each once', () => {
    const r = lessReveal({ reveal: REASON, depth: depthOf('concede') });
    expect(lines(r)).toEqual([CONCEDE_LEAD, REASON, `What that gives up: ${dot(notAtAll.givesUp)}`, `What to watch for later: ${dot(notAtAll.noteForLater)}`]);
    for (const part of [REASON, notAtAll.givesUp, notAtAll.noteForLater]) expect(count(r, part)).toBe(1);
    // Neither the statement's own text nor the call is in it.
    expect(r).not.toContain(base.when);
    expect(r).not.toContain(notAtAll.insteadSays);
  });

  test('the reveal for a point done lightly says what is still done', () => {
    const d = depthOf('lightly');
    expect(LIGHTLY_LEAD).toBe('Here an experienced counsel would make a strategic decision to ask for little: {does}');
    // After the lead's colon, what is still done starts in lower case and ends as a sentence.
    expect(lines(lessReveal({ reveal: REASON, depth: d }))).toEqual(['Here an experienced counsel would make a strategic decision to ask for little: asks one question about the dates and lets the rest pass.', REASON]);
  });

  test('what is still done is lowered after the colon only when the letter after its first is lower case', () => {
    const shown = (does: string) => lines(lessReveal({ reveal: REASON, depth: depthOf('lightly', { does } as Partial<PointDepth>) }))[0].replace('Here an experienced counsel would make a strategic decision to ask for little: ', '');
    expect(shown('Confirms the cap on fees.')).toBe('confirms the cap on fees.');
    expect(shown('NDA terms are kept as they stand.')).toBe('NDA terms are kept as they stand.');
    // A one-letter first word is read by the letter after it: "A single" reads on from the lead.
    expect(shown('A single question is asked.')).toBe('a single question is asked.');
  });

  test("the words set after the lead's colon do not start with a stray capital; the statement's stored words are not changed", () => {
    const shown = (does: string) => lines(lessReveal({ reveal: REASON, depth: depthOf('lightly', { does } as Partial<PointDepth>) }))[0].replace('Here an experienced counsel would make a strategic decision to ask for little: ', '');
    const rows: [string, string][] = [
      ['A short pilot runs before any wider commitment.', 'a short pilot runs before any wider commitment.'],
      ['Confirms the cap on fees.', 'confirms the cap on fees.'],
      ['NDA review only, and nothing else.', 'NDA review only, and nothing else.'],
      ['API limits are named and the rest is let pass.', 'API limits are named and the rest is let pass.'],
      ['U.S. terms are kept as they stand.', 'U.S. terms are kept as they stand.'],
      ['asks one question about the dates and lets the rest pass.', 'asks one question about the dates and lets the rest pass.'],
      ...M3_ROWS,
    ];
    for (const [does, drawn] of rows) {
      const d = depthOf('lightly', { does } as Partial<PointDepth>);
      expect(shown(does), does).toBe(drawn);
      expect((d as Extract<PointDepth, { level: 'lightly' }>).does, does).toBe(does);
    }
    // The lead itself is what it was, byte for byte, and only what follows its colon is drawn so.
    expect(LIGHTLY_LEAD).toBe('Here an experienced counsel would make a strategic decision to ask for little: {does}');
  });

  test('a data field the reveal shows ends with a full stop, and never with two', () => {
    const at = (field: 'when' | 'givesUp' | 'noteForLater' | 'does', value: string, kind: PointDepth['level']) =>
      lessReveal({ reveal: REASON, depth: depthOf(kind, { [field]: value } as Partial<PointDepth>) });
    for (const [field, kind, line] of [['when', 'go_ahead', 1], ['when', 'defer', 1], ['givesUp', 'concede', 2], ['noteForLater', 'concede', 3], ['givesUp', 'go_ahead', 3], ['noteForLater', 'defer', 3], ['does', 'lightly', 0]] as const) {
      expect(lines(at(field, 'Plain words', kind))[line].endsWith('lain words.'), `${field} ${kind}`).toBe(true);
      for (const end of ['.', '!', '?']) expect(lines(at(field, `Plain words${end}`, kind))[line].endsWith(`lain words${end}`), `${field} ${kind} ${end}`).toBe(true);
      expect(at(field, 'Plain words.', kind), `${field} ${kind}`).not.toContain('..');
    }
  });

  test("each kind's reveal opens with its own sentence, word for word", () => {
    expect(GO_AHEAD_LEAD).toBe('Here an experienced counsel would make a strategic decision to go ahead without this step.');
    expect(DEFER_LEAD).toBe('Here an experienced counsel would make a strategic decision to leave this for later.');
    expect(HOLD_LEAD).toBe('Here an experienced counsel would not open this point for discussion at all, because any movement on it would cost more than it gains.');
    expect(ESCALATE_LEAD).toBe('Here an experienced counsel would not decide this alone. They would name it to the person who owns the risk and keep the work moving.');
    const leads = { lightly: LIGHTLY_LEAD.replace('{does}', 'asks one question about the dates and lets the rest pass.'), concede: CONCEDE_LEAD, go_ahead: GO_AHEAD_LEAD, defer: DEFER_LEAD, hold: HOLD_LEAD, escalate: ESCALATE_LEAD };
    for (const [kind, lead] of Object.entries(leads)) {
      expect(lines(lessReveal({ reveal: REASON, depth: depthOf(kind as PointDepth['level']) }))[0], kind).toBe(lead);
      expect(LESS_LEADS[kind as PointDepth['level']], kind).toBe(kind === 'lightly' ? LIGHTLY_LEAD : lead);
    }
  });

  test('the reveal for a point gone ahead without says what is accepted, and for a deferred point what would bring it back', () => {
    expect(lines(lessReveal({ reveal: REASON, depth: depthOf('go_ahead') }))).toEqual([GO_AHEAD_LEAD, dot(base.when), REASON, `What they accept by not doing it: ${dot(notAtAll.givesUp)}`]);
    expect(lines(lessReveal({ reveal: REASON, depth: depthOf('defer') }))).toEqual([DEFER_LEAD, dot(base.when), REASON, `What would bring it back: ${dot(notAtAll.noteForLater)}`]);
  });

  test('a held point\'s reveal and an escalated point\'s hold no "given up" line', () => {
    for (const [kind, lead] of [['hold', HOLD_LEAD], ['escalate', ESCALATE_LEAD]] as const) {
      const r = lessReveal({ reveal: REASON, depth: depthOf(kind) });
      expect(lines(r), kind).toEqual([lead, REASON]);
      for (const field of [notAtAll.givesUp, notAtAll.noteForLater, notAtAll.insteadSays, base.when]) expect(r, kind).not.toContain(field);
    }
  });

  test('a point with no depth has no such reveal', () => {
    expect(() => lessReveal({ reveal: REASON, depth: undefined })).toThrow();
  });
});

describe('whose word it is', () => {
  const PLACED = ' An AI model matched it to this habit.';
  test('the source line says whose call it is, whose detail, and whether a model placed it', () => {
    const rows: [Partial<PointDepth>, PointDepth['level'], string][] = [
      [{ call: 'expert', detail: 'expert' }, 'concede', "This call is the expert's own."],
      [{ call: 'expert', detail: 'model' }, 'concede', "This call is the expert's own. An AI model drafted what is given up and what to watch."],
      [{ call: 'expert', detail: 'model' }, 'lightly', "This call is the expert's own. An AI model drafted what is still done."],
      [{ call: 'expert', detail: 'confirmed' }, 'concede', "This call is the expert's own. An AI model drafted what is given up and what to watch, and the expert confirmed it."],
      [{ call: 'expert', detail: 'confirmed', detailReworded: true }, 'concede', "This call is the expert's own. An AI model drafted what is given up and what to watch, and the expert reworded and confirmed it."],
      // The detail named follows the kind: what its reveal shows (M-7).
      [{ call: 'expert', detail: 'model' }, 'go_ahead', "This call is the expert's own. An AI model drafted what is accepted by not doing it."],
      [{ call: 'expert', detail: 'confirmed', detailReworded: true }, 'go_ahead', "This call is the expert's own. An AI model drafted what is accepted by not doing it, and the expert reworded and confirmed it."],
      [{ call: 'expert', detail: 'model' }, 'defer', "This call is the expert's own. An AI model drafted what would bring it back."],
      [{ call: 'expert', detail: 'confirmed' }, 'defer', "This call is the expert's own. An AI model drafted what would bring it back, and the expert confirmed it."],
      [{ call: 'expert', detail: 'confirmed', detailReworded: true }, 'lightly', "This call is the expert's own. An AI model drafted what is still done, and the expert reworded and confirmed it."],
      [{ call: 'confirmed', detail: 'confirmed' }, 'concede', 'An AI model drafted this and the expert confirmed it.'],
      [{ call: 'confirmed', detail: 'confirmed', reworded: true }, 'lightly', 'An AI model drafted this; the expert reworded and confirmed it.'],
      [{ call: 'model', detail: 'model' }, 'lightly', 'An AI model drafted this call. The expert has not reviewed it.'],
      [{ call: 'model', detail: 'expert' }, 'lightly', "An AI model drafted this call; what is still done is the expert's own. The expert has not reviewed the call."],
      // A held or escalated point's reveal shows no detail, so no sentence about whose detail it is.
      [{ call: 'expert', detail: 'model' }, 'hold', "This call is the expert's own."],
      [{ call: 'expert', detail: 'confirmed', detailReworded: true }, 'escalate', "This call is the expert's own."],
    ];
    for (const [who, level, want] of rows) {
      expect(depthSourceLine(depthOf(level, who)), `${level} ${JSON.stringify(who)}`).toBe(want);
      expect(depthSourceLine(depthOf(level, { ...who, placed: true })), `${level} placed`).toBe(`${want}${PLACED}`);
    }
  });
});

describe('a confirmed placement (W1, a draft until the lead marks it)', () => {
  const W1 = 'An AI model matched it to this habit, and the expert confirmed it.';
  test('a confirmed placement shows W1 on the source line, and an unconfirmed one shows MODEL_PLACED', () => {
    expect(MODEL_PLACED_CONFIRMED).toBe(W1);
    for (const level of ['lightly', 'concede', 'hold'] as const) {
      expect(depthSourceLine(depthOf(level, { placed: true, placedConfirmed: true })), level).toBe(`${depthSourceLine(depthOf(level))} ${W1}`);
      expect(depthSourceLine(depthOf(level, { placed: true })), level).toBe(`${depthSourceLine(depthOf(level))} ${MODEL_PLACED}`);
      expect(depthSourceLine(depthOf(level, { placed: true })), level).not.toContain('confirmed it to');
    }
    expect(placedLine({ placedConfirmed: true })).toBe(W1);
    expect(placedLine({})).toBe(MODEL_PLACED);
  });

  test('a confirmation on a statement that is not placed says nothing', () => {
    expect(depthSourceLine(depthOf('lightly', { placed: false, placedConfirmed: true }))).toBe(depthSourceLine(depthOf('lightly')));
  });

  test('the stored depth carries the mark only where it is set, and older data without it is unchanged', () => {
    const target: NonNullable<Target['depth']> = { level: 'concede', statement: 'zq90test', tags: [], call: 'expert', detail: 'expert', placed: true, placedConfirmed: true };
    const words = { when: 'w', insteadSays: 'i', givesUp: 'g', noteForLater: 'n', instead: 'sign' as const };
    expect(depthBlockOf(target, words)).toMatchObject({ placed: true, placedConfirmed: true });
    expect(PointDepthSchema.safeParse(depthBlockOf(target, words)).success).toBe(true);
    const { placedConfirmed: _p, ...plain } = target;
    expect(depthBlockOf(plain, words)).not.toHaveProperty('placedConfirmed');
    expect(depthBlockOf({ ...target, placed: false }, words)).not.toHaveProperty('placedConfirmed');
  });
});

describe('what tips the call', () => {
  test('the patterns, matched as whole words, case aside, with their verb forms', () => {
    const refused = [
      'concede', 'concedes', 'conceded', 'conceding', 'escalate', 'escalates', 'escalated', 'escalating',
      'hold back', 'holds back', 'holding back', 'held back', 'let it go', 'lets it go', 'letting it go',
      'go ahead without', 'goes ahead without', 'going ahead without', 'went ahead without',
      'worth the', 'as sent', 'push back at all', 'sign it as', 'leave it for later',
    ];
    for (const phrase of refused) {
      expect(tipsTheCall(`Would you ${phrase.toUpperCase()} here?`), phrase).toBe(true);
      expect(tipsTheCall(`Would you ${phrase.replace(/ /g, '  ')} here?`), phrase).toBe(true);
    }
    expect(TIPS_THE_CALL).toHaveLength(10);
    for (const fine of ['What concession would they want?', 'Is there a price escalation clause?', 'What is the reason for this date?', 'Is the asset sent?', 'Who holds the backup?', 'Does it go ahead with the pilot?']) {
      expect(tipsTheCall(fine), fine).toBe(false);
    }
  });
});

describe('the stored depth', () => {
  const prose = (over: Partial<DepthProse> = {}): DepthProse => ({ when: base.when, ...notAtAll, ...over });
  test('comes from the target and the prose: level, ids and whose word from the target; the words from the prose', () => {
    const target: NonNullable<Target['depth']> = { level: 'concede', statement: 'zq90test', tags: [{ dimension: 'leverage', pole: 'ours_weak' }], call: 'expert', detail: 'model', placed: true };
    expect(depthBlockOf(target, prose(), 'f-where')).toEqual({
      level: 'concede', statement: 'zq90test', when: base.when, call: 'expert', detail: 'model', placed: true, tags: [{ dimension: 'leverage', pole: 'ours_weak' }],
      instead: 'sign', insteadSays: notAtAll.insteadSays, givesUp: notAtAll.givesUp, noteForLater: notAtAll.noteForLater, fact: 'f-where',
    });
    const light: NonNullable<Target['depth']> = { level: 'lightly', statement: 'zq91test', tags: [], call: 'confirmed', detail: 'confirmed', placed: false, reworded: true };
    expect(depthBlockOf(light, { when: 'w', does: 'd', insteadSays: 'not read' })).toEqual({ level: 'lightly', statement: 'zq91test', when: 'w', call: 'confirmed', detail: 'confirmed', placed: false, tags: [], reworded: true, does: 'd' });
    // A field its level needs that the prose lacks: it throws, naming the statement.
    expect(() => depthBlockOf(target, { when: 'w' })).toThrow(/zq90test/);
    expect(() => depthBlockOf(light, { when: 'w' })).toThrow(/zq91test/);
  });

  test('carries the mark that the statement keeps something, only where the target has it; a point stored without it is as it was', () => {
    const accept = prose({ instead: 'accept' });
    const target: NonNullable<Target['depth']> = { level: 'concede', statement: 'zq92test', tags: [], call: 'expert', detail: 'expert', placed: false };
    const plain = depthBlockOf(target, accept);
    expect(plain).not.toHaveProperty('keepsAnAsk');
    const kept = depthBlockOf({ ...target, keepsAnAsk: true }, accept);
    expect(kept).toEqual({ ...plain, keepsAnAsk: true });
    expect(PointDepthSchema.safeParse(kept).success).toBe(true);
    expect(PointDepthSchema.safeParse(plain).success).toBe(true);
    // The mark is read off a stored point by the one rule.
    expect(keepsSomething(kept)).toBe(true);
    expect(keepsSomething(plain)).toBe(false);
  });
});

describe('how such a point is placed and asked about', () => {
  const at = (text: string): QuoteSpan => ({ answer: 0, start: 0, end: text.length, text });
  const C = at('sign it'), R = at('the only buyer'), T = at('we give up the say');

  test('the call, the reason and what is given up, all found, is the top rung', () => {
    expect(lessPlacement([C, R, T])).toBe('expert');
    expect(lessPlacement([C, R, null])).toBe('competent');
  });

  test('without the reason it is Novice', () => {
    expect(lessPlacement([C, null, T])).toBe('novice');
    expect(lessPlacement([C, null, null])).toBe('novice');
    // A carried tick counts as found, as it does everywhere a tick is counted.
    expect(lessPlacement([C, { ...R, from: 0 }, T])).toBe('expert');
  });

  test('each of the eight facts has its question, each one question mark at its end', () => {
    expect(Object.keys(DIMENSION_ASK).sort()).toEqual((Object.keys(CONTEXT_POLES) as Dimension[]).sort());
    expect(DIMENSION_ASK).toEqual({
      stakes: 'How much rides on this for the company?',
      complexity: 'How many things here depend on one another?',
      reversibility: 'If this turns out badly, can it be put right later?',
      time: 'How much time does the company have before it must answer?',
      leverage: 'Which side needs this deal more?',
      resources: 'What can the company afford to spend on this, in money and people?',
      relationship: 'Will the company deal with the other side again after this?',
      watching: 'Who is watching what the company does here, and what would they make of it?',
    });
    for (const [d, q] of Object.entries(DIMENSION_ASK)) {
      expect(q.split('?').length - 1, d).toBe(1);
      expect(q.endsWith('?'), d).toBe(true);
    }
  });

  test('the follow-ups and the neutral question are the plan\'s copy, word for word', () => {
    expect(LESS_NUDGE).toBe('Before you decide how far to take this, look at where the company stands here. What would pressing this point cost, and what would it get?');
    expect(LESS_SMALLER).toBe('What here can be put right later, and what cannot?');
    expect(WORTH_PRESSING).toBe('Before going further: how hard is this point worth pressing here, and what makes you say so?');
    expect(FULL_HERE).toBe('Here this point was worth pressing in full, as you did.');
    expect(WEIGHED_HOLDING_BACK).toBe('You weighed holding back here.');
    expect(MODEL_REASON).toBe('An AI model drafted this reason. The expert has not reviewed it.');
  });

  test('the sentence above the ladder and the ladder\'s lines follow the kind', () => {
    const tail = ' This answer did the full habit, which is sound work and is placed for that. The top rung here is the judgement ';
    expect(ABOVE_LADDER).toEqual({
      concede: `The strategic call here was to concede this point for the sake of the business's overall goals.${tail}not to.`,
      lightly: `The strategic call here was to ask for little.${tail}to hold back.`,
      go_ahead: `The strategic call here was to go ahead without this step.${tail}not to.`,
      defer: `The strategic call here was to leave this for later.${tail}to wait.`,
      hold: `The strategic call here was not to open this point at all.${tail}to leave it closed.`,
      escalate: `The strategic call here was to take this to the person who owns the risk and keep the work moving.${tail}not to decide it alone.`,
    });
    const top: Record<PointKind, string> = {
      lightly: 'what is given up and what to watch.',
      concede: 'what is given up and what to watch.',
      go_ahead: 'what is accepted by not doing it.',
      defer: 'what would bring it back.',
      hold: 'what would change that.',
      escalate: 'who owns the risk and what they need in order to decide.',
    };
    for (const [kind, end] of Object.entries(top) as [PointKind, string][]) {
      expect(LESS_LEVELS[kind], kind).toEqual({
        novice: 'Makes the call without the reason in this context.',
        competent: 'Makes the call and gives the reason in this context.',
        expert: `Makes the call, gives the reason in this context, and says ${end}`,
      });
    }
  });

  test('the Novice line of each kind says "in this context" where its Competent line does', () => {
    const kinds = Object.keys(LESS_LEVELS) as PointKind[];
    expect(kinds).toHaveLength(6);
    for (const kind of kinds) {
      const { novice, competent } = LESS_LEVELS[kind];
      if (competent.includes('in this context')) expect(novice, kind).toContain('in this context');
      // Nothing else of the Novice line moved: it still says the call is made without the reason.
      expect(novice, kind).toBe('Makes the call without the reason in this context.');
    }
  });

  test('the closing line on a point pressed in full gives the statement that holds as its reason, else the plain line', () => {
    const basis = { statement: 'zq80full', when: 'The made-up deal is large and hard to undo', call: 'expert' as const, placed: false };
    expect(fullHere({ ask: { basis } })).toBe('Here this point was worth pressing in full: the made-up deal is large and hard to undo.');
    expect(fullHere({ ask: { basis: { ...basis, when: 'It cannot be undone!' } } })).toBe('Here this point was worth pressing in full: it cannot be undone!');
    expect(fullHere({ ask: {} })).toBe(FULL_HERE);
    expect(fullHere({ ask: undefined })).toBe(FULL_HERE);
  });

  test('the words set after "in full:" do not start with a stray capital; the statement\'s stored words are not changed', () => {
    const lead = 'Here this point was worth pressing in full: ';
    const rows: [string, string][] = [
      ['A single buyer holds the only order this quarter.', 'a single buyer holds the only order this quarter.'],
      ['The made-up deal is large', 'the made-up deal is large.'],
      ['NDA terms bind both sides here.', 'NDA terms bind both sides here.'],
      ['API limits decide the whole rollout.', 'API limits decide the whole rollout.'],
      ['U.S. rules apply to the data.', 'U.S. rules apply to the data.'],
      ['the term cannot be undone.', 'the term cannot be undone.'],
      ...M3_ROWS,
    ];
    for (const [when, drawn] of rows) {
      const basis = { statement: 'zq80full', when, call: 'expert' as const, placed: false };
      expect(fullHere({ ask: { basis } }), when).toBe(`${lead}${drawn}`);
      expect(basis.when, when).toBe(when);
    }
    expect(FULL_HERE).toBe('Here this point was worth pressing in full, as you did.');
  });
});
