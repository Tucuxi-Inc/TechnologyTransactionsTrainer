// Task 59. Trimming a lead-in never leaves a question pointing at what was cut ("that assumption"): the device does not trim; it refuses with a
// line of its own that says so, and a question that comes back with no sentence before it and still holds the same pointing words is refused with
// the same line (only on a re-ask that followed it, never on a first reply). A lead-in and that trim are treated alike on a "do less" point and
// on a point in full (the check that a "do less" question stands alone was taken out). Test content and made-up words only.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { Context } from '@/content/context-poles';
import type { PointDepth } from '@/content/schema';
import { FEEDBACK_HEAD, generateScenario, pointFindings, REASK_HEAD } from '@/engine/generate';
import type { Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { isLeadIn, LEAD_IN_MANY_SAYS, lastSentenceTaken, pointingBack, POINTS_BACK_HEAD, pointsBackSays, SITUATION_NOUNS } from '@/engine/generate-checks';
import type { GeneratePlan, Target } from '@/engine/picker';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry, ScriptedCall } from '@/provider/scripted';
import situationPin from '@/engine/fixtures/situation-before-context.json';
import pin from '@/engine/fixtures/point-before-depth.json';
import fixturePoints from '@/engine/fixtures/generated-points.guided.json';
import situationReply from '@/engine/fixtures/generated-situation.guided.json';
import { inWritingOrder } from '@/engine/fixtures/writing-order';

const content = testContent();
const clone = <T,>(x: T): T => structuredClone(x);
const base = situationPin.plans.guided as GeneratePlan;
const situation = pin.situation as unknown as Situation;
const CONTEXT: Context = { stakes: 'high', complexity: 'low', reversibility: 'hard', time: 'short', leverage: 'ours_weak', resources: 'scarce', relationship: 'ongoing', watching: 'unwatched' };
const ORCHARD = 'zq42orchard';
type Depth = NonNullable<Target['depth']>;
const concede: Depth = { level: 'concede' as PointDepth['level'], statement: ORCHARD, tags: [], call: 'expert', detail: 'expert', placed: false };
const lessPlan = (at = 1): GeneratePlan => ({ ...base, level: 'guided', context: CONTEXT, targets: base.targets.map((t, i) => (i === at ? { ...t, depth: concede } : { ...t })) });
const written = (): WrittenPoint => clone(fixturePoints as unknown as WrittenPoint[])[1];

describe('the words by which a question points back at what it does not name (pointingBack)', () => {
  test('a demonstrative and a noun the question holds nowhere else: the words as written', () => {
    expect(pointingBack('What would you do about that zorbling here, and who decides?')).toBe('that zorbling');
    expect(pointingBack('Who beyond this quenwick is affected by the rambold here?')).toBe('this quenwick');
    expect(pointingBack('Which of those zorblings would you raise first?')).toBe('those zorblings');
    expect(pointingBack('Is such a zorbling worth the fee here?')).toBe('such a zorbling');
    for (const w of ['this', 'these', 'those', 'such', 'that']) {
      expect(pointingBack(`What would you do about ${w} zorblings here?`), w).toBe(`${w} zorblings`);
    }
  });

  test('the noun held elsewhere in the question, or in the ask or the brief, is held', () => {
    expect(pointingBack('Which zorbling matters more here, and what would you do about that zorbling?')).toBeNull();
    expect(pointingBack('Which zorblings matter more here, and what would you do about that zorbling?')).toBeNull();
    const q = 'What would you do about this zorbling here, and who decides?';
    expect(pointingBack(q)).toBe('this zorbling');
    expect(pointingBack(q, 'The buyer sent a zorbling on Monday.')).toBeNull();
  });

  test('a noun that names the situation is held after "this" or "these", not after "that" or "those"', () => {
    expect(pointingBack('Who needs this deal more, and what would you do first?')).toBeNull();
    expect(pointingBack("Who needs this deal's value protected first?")).toBeNull();
    expect(pointingBack('Which of these terms matter most here?')).toBeNull();
    expect(pointingBack('What would you want to know before agreeing to this clause?')).toBeNull();
    expect(pointingBack('What would you do about that deal here, and why?')).toBe('that deal');
    expect(pointingBack('Who needs those terms more, and what would you do first?')).toBe('those terms');
  });

  test('a bare "this", "that", "it", "they" or "them" is not read: nothing says what is missing', () => {
    for (const q of [
      'What would you do about it here?', 'What would they want from us here?', 'Who would you tell about them first?',
      'What would you do about that here?', 'Who needs this answered first?',
      'What would it take to close by Friday?', "What would you do if it's a problem here?",
    ]) expect(pointingBack(q), q).toBeNull();
  });

  test('a "that" or "this" straight after an auxiliary or "if" is the subject of the question\'s own clause, and is not read (Task 59 last round)', () => {
    for (const q of [
      'Who carries the risk here, and is that acceptable?', 'Does that tell us anything about the buyer?', 'Why does that person matter?',
      'What would you do if that happens?', 'What does this mean for the renewal?', 'What would this need to hold?', 'Why would this reach matter to the seller?',
      'What will that approver want first?', 'Can that delay be absorbed here?', 'Is that assumption sound?',
    ]) expect(pointingBack(q), q).toBeNull();
    // After a preposition, a question word, "given" or a conjunction it still points back.
    expect(pointingBack('What would you push back on in that indemnity?')).toBe('that indemnity');
    expect(pointingBack('What would you say to that panel?')).toBe('that panel');
    expect(pointingBack('Given that staging, who decides?')).toBe('that staging');
    expect(pointingBack('Who beyond this quenwick is affected here?')).toBe('this quenwick');
    expect(pointingBack('What would you say about this rambold, and why?')).toBe('this rambold');
    expect(pointingBack('Which of those risks would you raise first?')).toBe('those risks');
    expect(pointingBack('What would you say about such a request?')).toBe('such a request');
  });

  test('a verb or an adjective after the demonstrative is not read as its noun, where its form tells', () => {
    for (const q of [
      'What would you do about this unusual deal here?', 'What would you say about that acceptable fee?', 'What would you do about this agreed term?',
      'What would you say about that guaranteed minimum?', 'What would you do about this answered point?', 'What would you say about that careful plan?',
      'What would you do about this mean?', 'What would you do about that tell?',
    ]) expect(pointingBack(q), q).toBeNull();
    expect(pointingBack('What would you do about that shed here?')).toBe('that shed');
  });

  test('each noun that names the situation is held after "this" and "these", and not after "that" or "those"', () => {
    const NOUNS = [
      'deal', 'agreement', 'contract', 'situation', 'draft', 'matter', 'request', 'arrangement', 'transaction', 'negotiation', 'partnership',
      'engagement', 'document', 'paper', 'case', 'terms', 'clause', 'conversation', 'date', 'proposal', 'timeline', 'discussion', 'review', 'call', 'meeting',
    ];
    expect([...SITUATION_NOUNS].sort()).toEqual([...NOUNS].sort());
    for (const n of NOUNS) {
      expect(pointingBack(`What would you do about this ${n} here?`), `this ${n}`).toBeNull();
      expect(pointingBack(`What would you do about these ${n} here?`), `these ${n}`).toBeNull();
      expect(pointingBack(`What would you do about that ${n} here?`), `that ${n}`).toBe(`that ${n}`);
      expect(pointingBack(`What would you do about those ${n} here?`), `those ${n}`).toBe(`those ${n}`);
    }
  });

  test('a "that" after a noun or a verb, "such as", and a question that points to nothing are left alone', () => {
    expect(pointingBack('Who owns a clause that limits the zorbling here?')).toBeNull();
    expect(pointingBack('What do you say that the buyer wants here?')).toBeNull();
    expect(pointingBack('Which terms, such as the fee or the term, matter most here?')).toBeNull();
    expect(pointingBack('Who carries the risk if the engine stops?')).toBeNull();
    expect(pointingBack('')).toBeNull();
  });
});

describe('the lead-in trim (lastSentenceTaken) does not trim a question that points back to what it cuts', () => {
  test('the two shapes that left a dangling question: "that <noun>" and "this <noun>"', () => {
    expect(lastSentenceTaken('The buyer insists on a zorbling. The seller has not answered. What would you do about that zorbling here?')).toBeNull();
    expect(lastSentenceTaken('The buyer wants a quenwick. Who beyond this quenwick room is affected by that rambold here?')).toBeNull();
    expect(lastSentenceTaken('The buyer wants a quenwick. Who is affected by that rambold here?')).toBeNull();
  });

  test('a lead-in that the question does not point back to is still trimmed', () => {
    expect(lastSentenceTaken('The buyer insists on a zorbling. The seller has not answered. Who carries the risk if the engine stops?')).toBe('Who carries the risk if the engine stops?');
    expect(lastSentenceTaken('The buyer insists on a zorbling. Which zorbling matters more here, and what would you do about that zorbling?'))
      .toBe('Which zorbling matters more here, and what would you do about that zorbling?');
    // A bare pronoun is not read (it was, in the first form).
    expect(lastSentenceTaken('The buyer has a vendrix. Who owns the vendrix here, and what would you do about it?')).toBe('Who owns the vendrix here, and what would you do about it?');
    expect(lastSentenceTaken('The buyer wants a vendrix. The seller does not. What would you do about it here?')).toBe('What would you do about it here?');
  });
});

describe('a reply whose lead-in the device cannot trim is sent back with a line of its own, and a bare dangle that comes back is refused', () => {
  const ID = 'g-157';
  const reply = situationReply as unknown as SituationReply;
  const TWO = 'The buyer insists on a zorbling. The seller has not answered. ';
  const DANGLE = 'What would you do about that zorbling here?';
  const CLEAN = 'Who carries the risk here, and what makes you say so?';
  /** The line the model is sent, written out: a change in its words must turn a test red. */
  const LINE = 'the question points back to something only the sentence before it says ("that zorbling"): write one question that names what it means, with no sentence before it';
  /** The replies written for point `at`, in order; the other points are the fixture's. */
  const run = async (plan: GeneratePlan, at: number, replies: string[]) => {
    const points = clone(fixturePoints as unknown as WrittenPoint[]);
    const script: ScriptEntry[] = [
      { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } },
      { purpose: 'generate_scenario', reply },
      ...inWritingOrder(plan, points.map((x, i): ScriptEntry[] => (i === at ? replies.map((q) => ({ purpose: 'generate_point', reply: { ...x, question: q } }) as ScriptEntry) : [{ purpose: 'generate_point', reply: x } as ScriptEntry]))).flat(),
    ];
    const attempts: { step: string; problems: string[]; trimmed?: true; stem?: true }[] = [];
    const calls: ScriptedCall[] = [];
    const out = await generateScenario(new ScriptedProvider(script, { onCall: (c) => calls.push(c) }), plan, content, ID, { onAttempt: (a) => attempts.push(a) });
    return { out, attempts, calls: calls.filter((c) => c.purpose === 'generate_point') };
  };
  /** The texts of the calls that asked a point again after a refusal. */
  const reasks = (calls: ScriptedCall[]) => calls.map((c) => `${c.system}\n${c.user}`).filter((t) => t.includes(FEEDBACK_HEAD) || t.includes(REASK_HEAD));
  const refusals = (attempts: { step: string; problems: string[] }[]) => attempts.filter((a) => a.step === 'point' && a.problems.length > 0);

  test('two sentences before a question that points back: no trim; the re-ask is told the new line, not "leave that sentence out"', async () => {
    const { out, attempts, calls } = await run(base, 1, [`${TWO}${DANGLE}`, CLEAN]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.scenario.points[1].question).toBe(CLEAN);
    expect(out.value.fallbacks).toEqual([]);
    expect(attempts.some((a) => a.trimmed === true)).toBe(false);
    expect(refusals(attempts)).toHaveLength(1);
    expect(refusals(attempts)[0].problems.join('|')).toMatch(/holds 2 sentences besides the question/);
    const again = reasks(calls);
    expect(again).toHaveLength(1);
    expect(again[0]).toContain(LINE);
    expect(again[0]).not.toContain(LEAD_IN_MANY_SAYS);
    expect(again[0]).not.toContain('leave that sentence out');
  });

  test('the same question coming back with no sentence before it is refused with the same line, and a clean question is then kept', async () => {
    const { out, attempts, calls } = await run(base, 1, [`${TWO}${DANGLE}`, DANGLE, CLEAN]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.scenario.points[1].question).toBe(CLEAN);
    expect(refusals(attempts)).toHaveLength(2);
    expect(refusals(attempts)[1].problems.join('|')).toContain('points back to "that zorbling"');
    const again = reasks(calls);
    expect(again).toHaveLength(2);
    expect(again[1]).toContain(LINE);
  });

  test('on a re-ask only the same pointing words are refused: another "that <noun>" is a new question, kept', async () => {
    const OTHER = 'What would you do about that rambold here?';
    const { out, attempts } = await run(base, 1, [`${TWO}${DANGLE}`, OTHER]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.scenario.points[1].question).toBe(OTHER);
    expect(refusals(attempts)).toHaveLength(1);
    // The same words in another case or spacing are the same words.
    const again = await run(base, 1, [`${TWO}${DANGLE}`, 'What  would you do about THAT zorbling here, then?', CLEAN]);
    expect(again.out.ok && again.out.value.scenario.points[1].question).toBe(CLEAN);
    expect(refusals(again.attempts)).toHaveLength(2);
  });

  test('the line is bounded: very long pointing words are cut, so that the line always fits a re-ask', () => {
    const long = `that ${'z'.repeat(150)}`;
    expect(pointsBackSays(long).length).toBeLessThan(200 - 'the question: '.length);
    expect(pointsBackSays('that zorbling')).toBe(LINE);
    expect(pointsBackSays(long)).toContain('("that zzzz');
  });

  test('three such refusals in a row lose the point, as any three refusals do', async () => {
    const { out, attempts } = await run(base, 1, [`${TWO}${DANGLE}`, DANGLE, DANGLE]);
    // Three refusals, and the point is given up (a scenario may go on without a point that is not its anchor's): the dangling question is never kept.
    expect(refusals(attempts)).toHaveLength(3);
    expect(out.ok && out.value.scenario.points.map((p) => p.question)).not.toContain(DANGLE);
    expect(out.ok && out.value.scenario.points).toHaveLength(2);
  });

  test('a first reply with no sentence before it is never flagged by this form, however it points', async () => {
    const { out, attempts } = await run(base, 1, [DANGLE]);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.scenario.points[1].question).toBe(DANGLE);
    expect(refusals(attempts)).toHaveLength(0);
  });

  test('a lead-in the question does not point back to is still trimmed, with no re-ask', async () => {
    const { out, attempts } = await run(base, 1, [`${TWO}${CLEAN}`, 'never asked for?']);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.scenario.points[1].question).toBe(CLEAN);
    expect(out.value.fallbacks.map((f) => f.how)).toEqual(['trimmed']);
    expect(attempts.some((a) => a.problems.some((p) => p.includes('points back')))).toBe(false);
  });

  test('the flag is per point: another point of the plan, written after the refused one, is not read for it', async () => {
    // Point 0 is refused as above; point 2 then arrives with a bare dangle on its first reply and is kept.
    const points = clone(fixturePoints as unknown as WrittenPoint[]);
    const plan = base;
    const script: ScriptEntry[] = [
      { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } },
      { purpose: 'generate_scenario', reply },
      ...inWritingOrder(plan, [
        [{ purpose: 'generate_point', reply: { ...points[0], question: `${TWO}${DANGLE}` } } as ScriptEntry, { purpose: 'generate_point', reply: { ...points[0], question: CLEAN } } as ScriptEntry],
        [{ purpose: 'generate_point', reply: points[1] } as ScriptEntry],
        [{ purpose: 'generate_point', reply: { ...points[2], question: DANGLE } } as ScriptEntry],
      ]).flat(),
    ];
    const out = await generateScenario(new ScriptedProvider(script), plan, content, ID);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.scenario.points[2].question).toBe(DANGLE);
  });

  test('on a finding, the line carries the pointing words only; a question that points back to nothing draws no such line', () => {
    const f = (q: string, pointedBack?: string) => pointFindings({ point: { ...written(), question: q }, target: 1, situation, plan: base, content, kept: [], ...(pointedBack === undefined ? {} : { pointedBack }) })
      .filter((x) => x.path.endsWith('.question'));
    // No sentence before it, first reply: nothing; flagged as a re-ask: the line.
    expect(f(DANGLE).some((x) => x.says?.startsWith(POINTS_BACK_HEAD))).toBe(false);
    expect(f(DANGLE, 'that zorbling').map((x) => x.says)).toContain(LINE);
    expect(f(CLEAN, 'that zorbling')).toEqual(f(CLEAN));
    // Other pointing words than the ones the refusal quoted are not read on a re-ask.
    expect(f('What would you do about that rambold here?', 'that zorbling')).toEqual(f('What would you do about that rambold here?'));
    // A sentence before it: the lead-in finding, with the new line in place of "leave that sentence out".
    const withLead = f(`${TWO}${DANGLE}`);
    expect(withLead.filter(isLeadIn)).toHaveLength(1);
    expect(withLead.find(isLeadIn)?.says).toBe(LINE);
    expect(f(`${TWO}${CLEAN}`).find(isLeadIn)?.says).toBe(LEAD_IN_MANY_SAYS);
  });
});

describe('a lead-in, and the pointing-back trim, are treated alike on a "do less" point and on a point in full (Task 59, ruled)', () => {
  const findings = (question: string, plan: GeneratePlan, pointedBack?: string) =>
    pointFindings({ point: { ...written(), question }, target: 1, situation, plan, content, kept: [], ...(pointedBack === undefined ? {} : { pointedBack }) })
      .filter((f) => f.path.endsWith('.question')).map((f) => `${f.problem} | ${f.says}`);
  const ALONE = 'Who carries the risk if the engine stops?';
  const TWO = 'The buyer insists on a zorbling. The seller has not answered. ';

  test('every kind of lead-in draws the same findings on both kinds of point, with the question-alone check gone', () => {
    for (const q of [
      ALONE, `The matter is open. ${ALONE}`, `${ALONE} The matter is open.`, `${TWO}${ALONE}`, `${TWO}What would you do about that zorbling here?`,
      'Does Brightwater Corp. Legal need to sign?', 'Who carries the risk if the engine stops; does the fee move?',
    ]) expect(findings(q, lessPlan()), q).toEqual(findings(q, base));
    // One sentence that tells nothing stays on a "do less" point, as on a point in full.
    expect(findings(`The matter is open. ${ALONE}`, lessPlan()).filter((x) => x.includes('besides the question'))).toEqual([]);
    expect(findings(`${TWO}What would you do about that zorbling here?`, lessPlan()).filter((x) => x.includes('besides the question'))).toHaveLength(1);
    expect(findings('What would you do about that zorbling here?', lessPlan(), 'that zorbling')).toEqual(findings('What would you do about that zorbling here?', base, 'that zorbling'));
  });

  test('the device trims a lead-in the same way on both: the question alone, unless it points back', async () => {
    const ID = 'g-157';
    const reply = situationReply as unknown as SituationReply;
    const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";
    const keptWith = async (plan: GeneratePlan, question: string, then: string) => {
      const points = clone(fixturePoints as unknown as WrittenPoint[]);
      const less = plan.targets[1].depth !== undefined;
      const script: ScriptEntry[] = [
        { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } },
        { purpose: 'generate_scenario', reply },
        ...inWritingOrder(plan, points.map((x, i): ScriptEntry[] => (i === 1
          ? [{ purpose: 'generate_point', reply: { ...x, ...(less ? { reveal: REASON_HERE } : {}), question } } as ScriptEntry, { purpose: 'generate_point', reply: { ...x, ...(less ? { reveal: REASON_HERE } : {}), question: then } } as ScriptEntry]
          : [{ purpose: 'generate_point', reply: x } as ScriptEntry]))).flat(),
      ];
      const attempts: { step: string; problems: string[] }[] = [];
      const out = await generateScenario(new ScriptedProvider(script), plan, content, ID, { onAttempt: (a) => attempts.push(a) });
      return { out, attempts };
    };
    const CLEAN = 'Who carries the risk here, and what makes you say so?';
    for (const plan of [base, lessPlan()]) {
      const trimmed = await keptWith(plan, `${TWO}${CLEAN}`, 'unused?');
      expect(trimmed.out.ok && trimmed.out.value.scenario.points[1].question).toBe(CLEAN);
      expect(trimmed.out.ok && trimmed.out.value.fallbacks.map((f) => f.how)).toEqual(['trimmed']);
      const dangling = await keptWith(plan, `${TWO}What would you do about that zorbling here?`, CLEAN);
      expect(dangling.out.ok && dangling.out.value.scenario.points[1].question).toBe(CLEAN);
      expect(dangling.out.ok && dangling.out.value.fallbacks).toEqual([]);
      expect(dangling.attempts.filter((a) => a.step === 'point' && a.problems.length > 0)).toHaveLength(1);
    }
  });

  test('one sentence that tells nothing, before or after the question, draws no finding on either kind of point', () => {
    for (const plan of [base, lessPlan()]) {
      expect(findings(`The matter is open. ${ALONE}`, plan)).toEqual(findings(ALONE, plan));
      expect(findings(`${ALONE} The matter is open.`, plan)).toEqual(findings(ALONE, plan));
    }
  });
});
