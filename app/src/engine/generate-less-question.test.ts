// The question on a "do less" point is drawn as any point's is (Tasks 53 and 59): its own card's stems, as a point in full is shown them (the device's
// four of Task 53 are gone), no lead-in allowance in the prompt, the angle about how far never given to such a point (and drawn again from the angles
// that remain), the ruled rule line exact, and the check that the question does not state the call, which is built and OFF. Test content and made-up plans only.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import type { DepthProse } from '@/content/depth';
import type { Content } from '@/content/load';
import type { Context } from '@/content/context-poles';
import type { PointDepth } from '@/content/schema';
import { CHARS_PER_TOKEN, SLOTS } from '@/engine/budget';
import { habitCard, stubContent } from '@/engine/fixtures/stub-cards';
import { LESS_KEYS, pointFindings, pointPrompt, POINT_KEYS } from '@/engine/generate';
import type { Situation, WrittenPoint } from '@/engine/generate';
import { cardWords, PREMISE_SAYS, PREMISE_SAYS_PLAIN, shownStems, statesTheCall } from '@/engine/generate-checks';
import type { GeneratePlan, Target } from '@/engine/picker';
import { LENS_LINE, LENSES } from '@/engine/variety';
import type { Lens } from '@/engine/variety';
import { lensesWithoutDepthOnLess, REASON } from '@/engine/picker';
import { generateScenario, lessAngleKept } from '@/engine/generate';
import { ScriptedProvider } from '@/provider/scripted';
import type { ScriptEntry } from '@/provider/scripted';
import type { SituationReply } from '@/engine/generate';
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
const KILN = 'zq43kiln';
const FERRY = 'zq41ferry';
const WEIR = 'zq47weir';
const HOLD = 'zq90hold';
const ESCALATE = 'zq91escalate';
const EXTRA: Record<string, DepthProse> = {
  [HOLD]: { when: 'The made-up buyer will reopen every term if this one moves', instead: 'hold_firm', insteadSays: 'Keeps the clause as drafted', givesUp: 'A quicker close', noteForLater: 'Watch whether the buyer asks again' },
  [ESCALATE]: { when: 'The made-up exposure is larger than counsel may accept alone', instead: 'escalate', insteadSays: 'Names it to the finance lead', givesUp: 'Some speed', noteForLater: 'Record who decided' },
};
const withExtra: Content = { ...content, depthProse: (id: string) => EXTRA[id] ?? content.depthProse!(id) };

type Depth = NonNullable<Target['depth']>;
const mk = (level: PointDepth['level'], statement: string, call: Depth['call'] = 'expert', detail: Depth['detail'] = 'expert'): Depth => ({ level, statement, tags: [], call, detail, placed: false });
const KINDS: [PointDepth['level'], Depth, number][] = [
  ['concede', mk('concede', ORCHARD), 1], ['go_ahead', mk('go_ahead', KILN), 1], ['lightly', mk('lightly', FERRY, 'model', 'model'), 1],
  ['defer', mk('defer', WEIR), 0], ['hold', mk('hold', HOLD), 1], ['escalate', mk('escalate', ESCALATE), 1],
];
function lessPlan(depth: Depth | undefined, at = 1, extra: Partial<GeneratePlan> = {}): GeneratePlan {
  const targets = base.targets.map((t, i) => (i === at && depth ? { ...t, depth } : { ...t }));
  return { ...base, level: 'guided', targets, context: CONTEXT, ...extra };
}
const promptFor = (plan: GeneratePlan, i: number, c: Content = withExtra, s: Situation = situation) => pointPrompt({ plan, content: c, situation: s, index: i, earlier: [] });
const rulesOf = (system: string) => system.split('Rules:\n')[1].split('\n\n')[0].split('\n');
const capOf = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

// The brief's own words, written out here so that a change to the code's constants cannot move the test with it.
const NAME = situation.ask.name;
/** The four stems the device showed a "do less" point in Task 53 (and no point since Task 59): none may be shown now. */
const GONE_STEMS = [
  'What would you do about this here, and what makes you choose that?',
  `How would you handle this for ${NAME} on this deal?`,
  `What does ${NAME} need from you on this, and where would you start?`,
  'Before you act on this, what about this deal matters most to how you go about it?',
];
const STEMS_LEAD = 'Ways an experienced counsel asks this; shape your question from one of them, fitted to this situation:';
/** The line a "do less" point's rule 1 ends with (ruled by the design session, Task 59), written out. */
const RULE = 'The question never states, assumes or prices the answer: doing the whole habit or doing less must both fit it.';
/** The rule 1 every point has, written out. */
const RULE_1 = "1. The question asks the learner to do this habit's thinking about this situation. It is one question, in the mentor's voice, in plain words. At most one short sentence may come before it, only to tie it to what the colleague asked, and that sentence holds nothing the ask and the brief do not say.";
const LEAD_IN = 'At most one short sentence may come before it, only to tie it to what the colleague asked, and that sentence holds nothing the ask and the brief do not say';

/** The stems a prompt lists under the stems' lead-in: the lines that follow it and begin "- ". */
const stemLinesOf = (system: string): string[] => {
  const at = system.indexOf(`${STEMS_LEAD}\n`);
  if (at < 0) return [];
  const lines: string[] = [];
  for (const l of system.slice(at + STEMS_LEAD.length + 1).split('\n')) {
    if (!l.startsWith('- ')) break;
    lines.push(l);
  }
  return lines;
};

describe('a "do less" point is shown its own card\'s stems, as a point in full is (Task 59)', () => {
  test('the prompt of each kind lists the card\'s stems, the same lines in the same order as a point in full on that habit, under the same lead-in, and none of the four the device once showed', () => {
    for (const [kind, depth, at] of KINDS) {
      const plan = lessPlan(depth, at);
      const { system } = promptFor(plan, at);
      const habit = plan.targets[at].habit;
      const own = shownStems(withExtra.habit(habit));
      expect(own.length, `${kind}: the card has stems to show`).toBeGreaterThan(0);
      expect(system, kind).toContain(`${STEMS_LEAD}\n${own.map((s) => `- ${s}`).join('\n')}`);
      // The very lines a point in full on the same habit is shown.
      const full = promptFor(lessPlan(undefined, at), at).system;
      expect(stemLinesOf(system), kind).toEqual(stemLinesOf(full));
      expect(stemLinesOf(system), kind).toEqual(own.map((s) => `- ${s}`));
      for (const s of GONE_STEMS) expect(system, `${kind}: ${s}`).not.toContain(s);
      expect(system, kind).not.toContain('{name}');
    }
  });

  test('a stem of another habit\'s card is not shown, and a card with another set of stems shows that set', () => {
    const habit = base.targets[1].habit;
    const mine = ['Which clause did the made-up buyer ask for first?', 'What does the made-up seller lose by waiting?'];
    const own: Content = { ...withExtra, habit: (id: string) => {
      const h = withExtra.habit(id);
      return id === habit ? { ...h, question_stems: { what: mine } } : h;
    } };
    const { system } = promptFor(lessPlan(KINDS[0][1], 1), 1, own);
    expect(stemLinesOf(system)).toEqual(mine.map((s) => `- ${s}`));
    for (const s of GONE_STEMS) expect(system).not.toContain(s);
  });

  test('the device\'s four stems are gone: no prompt of any kind, level or point holds one', () => {
    for (const level of ['guided', 'supported', 'independent'] as const) {
      for (const [kind, depth, at] of KINDS) {
        const plan = { ...lessPlan(depth, at), level };
        for (let i = 0; i < plan.targets.length; i++) {
          const { system } = promptFor(plan, i);
          for (const s of GONE_STEMS) expect(system, `${level} ${kind} point ${i}: ${s}`).not.toContain(s);
        }
      }
    }
  });

  test('a point done in full carries the card\'s stems, with a "do less" point elsewhere in the plan or none', () => {
    const { system } = promptFor(base, 1);
    for (const stem of shownStems(content.habit(base.targets[1].habit))) expect(system).toContain(`- ${stem}`);
    for (const s of GONE_STEMS) expect(system).not.toContain(s);
    const withLess = promptFor(lessPlan(KINDS[0][1], 1), 0).system;
    for (const stem of shownStems(content.habit(base.targets[0].habit))) expect(withLess).toContain(`- ${stem}`);
  });

  test('a name found only in one of the card\'s stems counts as shown on a "do less" point as on a point in full', () => {
    const habit = base.targets[1].habit;
    const named: Content = { ...withExtra, habit: (id: string) => {
      const h = withExtra.habit(id);
      return id === habit ? { ...h, question_stems: { ...h.question_stems, what: [...(h.question_stems.what ?? []), 'What would Zorblax say about the date?'] } } : h;
    } };
    const point: WrittenPoint = { ...clone(fixturePoints as unknown as WrittenPoint[])[1], question: 'What would Zorblax say about the date here?' };
    const refusal = /relies on "Zorblax"/;
    const refused = (p: GeneratePlan) => pointFindings({ point, target: 1, situation, plan: p, content: named, kept: [] }).some((f) => refusal.test(f.problem));
    expect(refused(lessPlan(KINDS[0][1], 1))).toBe(false);
    expect(refused(base)).toBe(false);
    // A name in no stem the point was shown is still refused, on both.
    const stranger: WrittenPoint = { ...point, question: 'What would Quillfeather say about the date here?' };
    const strange = (p: GeneratePlan) => pointFindings({ point: stranger, target: 1, situation, plan: p, content: named, kept: [] }).some((f) => /relies on "Quillfeather"/.test(f.problem));
    expect(strange(lessPlan(KINDS[0][1], 1))).toBe(true);
    expect(strange(base)).toBe(true);
  });

  test('the premise rule says the same on a "do less" point as on a point in full: "listed above" only where the card has stems to show', () => {
    const bare: Content = { ...withExtra, habit: (id: string) => ({ ...withExtra.habit(id), question_stems: {} }) };
    const plan = lessPlan(KINDS[0][1], 1);
    const point: WrittenPoint = { ...(clone(fixturePoints as unknown as WrittenPoint[])[0]), question: 'Given the date, what would you do about this here?' };
    const says = (p: GeneratePlan, c: Content) => pointFindings({ point, target: 1, situation, plan: p, content: c, kept: [] }).filter((f) => f.path.endsWith('.question')).map((f) => f.says);
    // A card with none to show: no list above to point to, on either.
    expect(says(plan, bare)).toContain(PREMISE_SAYS_PLAIN);
    expect(says(plan, bare)).not.toContain(PREMISE_SAYS);
    expect(says(base, bare)).toContain(PREMISE_SAYS_PLAIN);
    // A card with stems: the list is above, on either.
    expect(says(plan, withExtra)).toContain(PREMISE_SAYS);
    expect(says(base, withExtra)).toContain(PREMISE_SAYS);
  });
});

describe('the rules a "do less" point\'s writer is given about its question', () => {
  test('rule 1 is the rule 1 of a point in full, byte for byte, lead-in clause included, followed by the one ruled line, in the place the old line had', () => {
    const fullRule1 = rulesOf(promptFor(base, 1).system)[0];
    expect(fullRule1).toBe(RULE_1);
    for (const [kind, depth, at] of KINDS) {
      const { system } = promptFor(lessPlan(depth, at), at);
      const rules = rulesOf(system);
      expect(rules, kind).toHaveLength(11);
      expect(rules[0], kind).toBe(`${RULE_1} ${RULE}`);
      expect(rules[0].startsWith(fullRule1), kind).toBe(true);
      expect(system, kind).toContain(LEAD_IN);
      expect(system, kind).not.toContain('does not hint how far');
      expect(system, kind).not.toContain("asks the habit's question as at any other point");
      // The earlier rule line of Task 53 is gone.
      expect(system, kind).not.toContain('(here, the key notice)');
      expect(system, kind).not.toContain('which kind of point this is');
    }
  });

  test('rule 5 is as it was', () => {
    for (const [kind, depth, at] of KINDS) {
      const rules = rulesOf(promptFor(lessPlan(depth, at), at).system);
      expect(rules[4], kind).toBe('5. The question may use what the ask and the brief say. It never states any of the six facts or what the key notice names; the learner has to ask for those.');
    }
  });

  test('a point done in full keeps rule 1 and does not have the line', () => {
    const { system } = promptFor(base, 1);
    expect(system).toContain(LEAD_IN);
    expect(system).not.toContain(RULE);
    expect(system).toContain(POINT_KEYS.noFact);
    expect(LESS_KEYS.question).toBe(RULE);
  });

  test('the "how far" angle is never drawn for a "do less" point, and is for a point in full', () => {
    for (const lens of LENSES) {
      for (const [kind, depth, at] of KINDS) {
        const plan = lessPlan(depth, at);
        plan.lenses = plan.lenses.map((l, i) => (i === at ? lens : l));
        const { user } = promptFor(plan, at);
        if (lens === 'depth') {
          expect(user, `${kind} ${lens}`).not.toContain(LENS_LINE.depth);
          expect(user, `${kind} ${lens}`).not.toContain('how far');
          // A plan with no spare angle: the point takes the lens its next point drew, and that point keeps it.
          const nextAt = (at + 1) % base.targets.length;
          const next = base.lenses[nextAt];
          expect(user, `${kind} ${lens}`).toContain(`${POINT_KEYS.angle}${LENS_LINE[next]}.`);
          expect(promptFor(plan, nextAt).user, `${kind} next point`).toContain(`${POINT_KEYS.angle}${LENS_LINE[next]}.`);
          expect(lessAngleKept(plan).filter((_, i) => i !== at), kind).toEqual(plan.lenses.filter((_, i) => i !== at));
        } else {
          expect(user, `${kind} ${lens}`).toContain(`${POINT_KEYS.angle}${LENS_LINE[lens]}.`);
        }
      }
    }
    // A point in full still gets it.
    const full = clone(base);
    full.lenses = full.lenses.map((l, i) => (i === 1 ? 'depth' : l));
    expect(promptFor(full, 1).user).toContain(`${POINT_KEYS.angle}${LENS_LINE.depth}.`);
    // And with the angle put right, the questions already asked still follow.
    const plan = lessPlan(KINDS[0][1], 1);
    plan.lenses = plan.lenses.map((l, i) => (i === 1 ? 'depth' : l));
    const withEarlier = pointPrompt({ plan, content: withExtra, situation, index: 1, earlier: ['Why that date?'] }).user;
    expect(withEarlier).toContain('- Why that date?');
    expect(withEarlier).not.toContain(LENS_LINE.depth);
  });
});

/** The role's length in characters: read off the prompt, or, where the role overruns its cap, off the budget's refusal (which names it). */
function roleLength(build: () => { system: string }): number {
  try {
    const { system } = build();
    return system.slice(0, system.indexOf('\n\nHabit: ')).length;
  } catch (e) {
    const m = /The role part is (\d+) characters/.exec(e instanceof Error ? e.message : '');
    if (m === null) throw e;
    return Number(m[1]);
  }
}

describe('the room of the role', () => {
  const cardWide = (): Content => {
    const huge = (n: number) => `${'long words here '.repeat(Math.ceil(n / 16))}`.slice(0, n);
    const c = habitCard({ id: 'big', words: ['alpha', 'beta'] });
    const card = { ...c, name: huge(400), one_line: huge(3000), when_to_use: [huge(3000)], question_stems: { who: [`${huge(899)}?`] } };
    const stub = stubContent([card]);
    const at = (n: number, ch: string) => `${ch.repeat(n - 1)}.`;
    const words: Record<string, DepthProse> = {
      lightly: { when: at(240, 'w'), does: at(240, 'd') },
      ...Object.fromEntries((['concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const).map((k) => [k, {
        when: at(240, 'w'), instead: ({ concede: 'sign', go_ahead: 'proceed', defer: 'defer', hold: 'hold_firm', escalate: 'escalate' } as const)[k],
        insteadSays: at(80, 's'), givesUp: at(240, 'g'), noteForLater: at(240, 'n'),
      }])),
    };
    return { ...stub, depthProse: (id: string) => words[id] ?? null };
  };

  test('every kind, at every level, with and without a named fact and where something is kept, holds the role within its cap (table in the log)', () => {
    const c = cardWide();
    const fact = { question: 'q', text: 't', matters: true, why: 'w', who_knows: 'k' };
    const rows: string[] = [];
    const over: string[] = [];
    const levels = ['guided', 'supported', 'independent'] as const;
    for (const level of levels) {
      for (const kind of ['lightly', 'concede', 'go_ahead', 'defer', 'hold', 'escalate'] as const) {
        for (const word of [undefined, 'what', 'when', 'why', 'how', 'who'] as const) {
          const plan: GeneratePlan = {
            ...base, level, topics: [], lenses: ['stakes'], anchor: 'big', context: CONTEXT,
            targets: [{ habit: 'big', criterion: 'c1', reason: REASON.fits, depth: { level: kind, statement: kind, tags: [], call: 'expert', detail: 'expert', placed: false } }],
          };
          const s: Situation = { ...clone(situation), facts: { who: fact, what: fact, when: fact, where: fact, why: fact, how: fact }, ...(word ? { deciding: word } : {}) };
          const len = roleLength(() => pointPrompt({ plan, content: c, situation: s, index: 0, earlier: [] }));
          if (len > capOf('role')) over.push(`${level}/${kind}/${word ?? '-'}`);
          rows.push(`${level}/${kind}/${word ?? '-'}: ${len}`);
        }
      }
    }
    // The keeps variants (a concede that trades; one that accepts, marked), whose rule 6 differs.
    for (const [instead, extra] of [['trade', {}], ['accept', { keepsAnAsk: true as const }]] as const) {
      const keeps: Content = { ...c, depthProse: (id: string) => (id === 'concede' ? { ...c.depthProse!(id)!, instead } : c.depthProse!(id)) };
      for (const level of levels) {
        const plan: GeneratePlan = {
          ...base, level, topics: [], lenses: ['stakes'], anchor: 'big', context: CONTEXT,
          targets: [{ habit: 'big', criterion: 'c1', reason: REASON.fits, depth: { level: 'concede', statement: 'concede', tags: [], call: 'expert', detail: 'expert', placed: false, ...extra } }],
        };
        const len = roleLength(() => pointPrompt({ plan, content: keeps, situation, index: 0, earlier: [] }));
        if (len > capOf('role')) over.push(`${level}/${instead}`);
        rows.push(`${level}/${instead}: ${len}`);
      }
    }
    console.info(`the "do less" role against its cap ${capOf('role')}:\n${rows.join('\n')}`);
    expect(over, 'no kind, level or variant overruns the role').toEqual([]);
  });
});

describe('the device check "states": the question shares a run of content words with the call\'s own words', () => {
  const written = (clone(fixturePoints as unknown as WrittenPoint[]))[1];
  // The test content's call for the orchard statement: "Signs the cooperative form as it stands".
  const CALL = 'Signs the cooperative form as it stands';

  test('a question that says the call in its words states it; one that uses one word of it, or none, does not', () => {
    expect(withExtra.depthProse!(ORCHARD)!.insteadSays).toBe(CALL);
    expect(statesTheCall('Is it right to sign the cooperative form as it stands here?', CALL)).not.toBeNull();
    expect(statesTheCall('What would you do about the cooperative here, and what makes you choose that?', CALL)).toBeNull();
    expect(statesTheCall('Before you act on this, what about this deal matters most to how you go about it?', CALL)).toBeNull();
    expect(statesTheCall('Why that date, and not the week after?', CALL)).toBeNull();
  });

  test('it is OFF everywhere in the point\'s checks: a question that states the call draws exactly the findings of the same question made not to (pending the designer\'s ruling)', () => {
    for (const [kind, depth, at] of KINDS) {
      const prose = withExtra.depthProse!(depth.statement)!;
      const call = (kind === 'lightly' ? prose.does : prose.insteadSays)!.replace(/\.$/, '');
      // The call's own words as a question, and the same words with one more word after every third, so that no run of five is left.
      const stating = `Why ${call}?`;
      const broken = `Why ${call.split(' ').map((w, i) => (i % 3 === 2 ? `${w} also` : w)).join(' ')}?`;
      expect(statesTheCall(stating, call), `${kind}: it is a question the check would refuse`).not.toBeNull();
      expect(statesTheCall(broken, call), `${kind}: the control is not`).toBeNull();
      const findings = (question: string) => pointFindings({ point: { ...written, question }, target: at, situation, plan: lessPlan(depth, at), content: withExtra, kept: [] })
        .map((f) => `${f.path}|${f.problem}|${f.says}`).sort();
      expect(findings(stating), kind).toEqual(findings(broken));
    }
  });

  test('statesTheCall is the one measure: a run of five words holding two content words', () => {
    expect(statesTheCall('Why sign the cooperative form as it stands?', CALL)).not.toBeNull();
    expect(statesTheCall('Why sign the cooperative form?', CALL)).toBeNull();
    expect(statesTheCall('What about the cooperative?', CALL)).toBeNull();
  });
});

describe('the angle of a "do less" point is drawn from the angles that remain, and the plan holds the angle used', () => {
  const target = (less: boolean): Target => ({ habit: 'h', criterion: 'c', reason: REASON.fits, ...(less ? { depth: KINDS[0][1] } : {}) });
  /** A seeded shuffle of all the lenses, as the picker draws one. */
  const shuffled = (seed: number): Lens[] => {
    let s = seed * 2654435761 % 4294967296;
    const rng = () => ((s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296);
    const l: Lens[] = [...LENSES];
    for (let i = l.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [l[i], l[j]] = [l[j], l[i]];
    }
    return l;
  };

  test('the substitute is the first of the shuffled lenses no point has, and every other point keeps the lens it drew', () => {
    const drawn: Lens[] = ['stakes', 'depth', 'audience', 'assumptions', 'evidence', 'adversary'];
    expect(lensesWithoutDepthOnLess(drawn, [target(false), target(true), target(false)])).toEqual(['stakes', 'assumptions', 'audience']);
  });

  test('over many shuffles and positions: never "how far" on the "do less" point, no angle repeated, the others as drawn, a plain slice where it need not change', () => {
    const substitutes = new Set<Lens>();
    for (let seed = 1; seed <= 400; seed++) {
      const drawn = shuffled(seed);
      for (let n = 1; n <= 5; n++) {
        for (let at = 0; at < n; at++) {
          const targets = Array.from({ length: n }, (_, i) => target(i === at));
          const out = lensesWithoutDepthOnLess(drawn, targets);
          const tag = `seed ${seed} n ${n} at ${at}`;
          expect(out, tag).toHaveLength(n);
          expect(out[at], tag).not.toBe('depth');
          expect(new Set(out).size, tag).toBe(n);
          if (drawn[at] !== 'depth') expect(out, tag).toEqual(drawn.slice(0, n));
          else {
            for (let i = 0; i < n; i++) if (i !== at) expect(out[i], tag).toBe(drawn[i]);
            if (n < LENSES.length) substitutes.add(out[at]);
          }
        }
      }
      // A plan with no "do less" point is the plain slice, whatever angles it drew.
      expect(lensesWithoutDepthOnLess(drawn, [target(false), target(false), target(false)]), `seed ${seed}`).toEqual(drawn.slice(0, 3));
    }
    // A draw, not a fixed rule: the substitute is not always one angle.
    expect(substitutes.size).toBeGreaterThanOrEqual(4);
  });

  test('where no angle is spare the point takes the lens its next point drew, and no other point is moved', () => {
    const drawn: Lens[] = ['stakes', 'assumptions', 'depth', 'evidence', 'adversary', 'audience'];
    const six = Array.from({ length: 6 }, (_, i) => target(i === 2));
    expect(lensesWithoutDepthOnLess(drawn, six)).toEqual(['stakes', 'assumptions', 'evidence', 'evidence', 'adversary', 'audience']);
    // The last point's next is the first.
    const last: Lens[] = ['stakes', 'assumptions', 'evidence', 'adversary', 'audience', 'depth'];
    expect(lensesWithoutDepthOnLess(last, Array.from({ length: 6 }, (_, i) => target(i === 5)))).toEqual(['stakes', 'assumptions', 'evidence', 'adversary', 'audience', 'stakes']);
    // A hand-made plan whose next point holds "how far" too: the walk goes on to the next that does not, and no other point moves.
    const twice: Lens[] = ['stakes', 'depth', 'depth', 'evidence'];
    expect(lensesWithoutDepthOnLess(twice, [target(false), target(true), target(false), target(false)])).toEqual(['stakes', 'evidence', 'depth', 'evidence']);
    expect(lensesWithoutDepthOnLess(['depth', 'depth'], [target(true), target(false)])).toEqual(['stakes', 'depth']);
    // A plan of one point whose lens is given with no shuffle: the first angle that is not "how far".
    expect(lensesWithoutDepthOnLess(['depth'], [target(true)])).toEqual(['stakes']);
  });

  test('a plan made another way is given the angle the prompt shows, by the same draw; a plan with nothing to change is left as it is', () => {
    const plan = lessPlan(KINDS[0][1], 1);
    plan.lenses = ['stakes', 'depth', 'audience', 'assumptions'];
    const kept = lessAngleKept(plan);
    // The point took the first lens the plan had in reserve (its fourth).
    expect(kept.slice(0, 3)).toEqual(['stakes', 'assumptions', 'audience']);
    expect(plan.lenses[1], 'the plan given is not changed').toBe('depth');
    // The prompt shows that angle, and no other point's is moved.
    expect(pointPrompt({ plan, content: withExtra, situation, index: 1, earlier: [] }).user).toContain(`${POINT_KEYS.angle}${LENS_LINE.assumptions}.`);
    expect(pointPrompt({ plan, content: withExtra, situation, index: 0, earlier: [] }).user).toContain(`${POINT_KEYS.angle}${LENS_LINE.stakes}.`);
    const fine = lessPlan(KINDS[0][1], 1);
    expect(lessAngleKept(fine)).toBe(fine.lenses);
    const full = clone(base);
    full.lenses = ['depth', 'stakes', 'audience'];
    expect(lessAngleKept(full)).toBe(full.lenses);
  });

  test('a point done in full draws as it did, at every level, even on the "how far" angle, and is told the card\'s stems and the lead-in allowance', () => {
    for (const level of ['guided', 'supported', 'independent'] as const) {
      const plan = lessPlan(KINDS[0][1], 1);
      plan.level = level;
      plan.lenses = ['depth', 'stakes', 'audience'];
      const { system, user } = promptFor(plan, 0);
      expect(user, level).toContain(`${POINT_KEYS.angle}${LENS_LINE.depth}.`);
      expect(system, level).toContain(LEAD_IN);
      expect(system, level).not.toContain(RULE);
      for (const stem of shownStems(content.habit(plan.targets[0].habit))) expect(system, `${level}: ${stem}`).toContain(`- ${stem}`);
      for (const s of GONE_STEMS) expect(system, level).not.toContain(s);
    }
  });
});

describe('the stem repair of a "do less" point draws on the device\'s four, never on the card\'s', () => {
  const ID = 'g-157';
  const reply = situationReply as unknown as SituationReply;
  const REASON_HERE = "The 15th serves Ingrid's trade show, and nothing in Tidewell's draft depends on it, so the date is not worth more than the deal here.";
  /** `then`: the questions the model writes when the point is sent back to it, in turn, after the one at `at`. */
  const run = async (plan: GeneratePlan, at: number, question: string, then: string | string[] = []) => {
    const points = (clone(fixturePoints as unknown as WrittenPoint[])).map((p, i) => (i === at ? { ...p, ...(plan.targets[at].depth ? { reveal: REASON_HERE } : {}), question } : p));
    const script: ScriptEntry[] = [
      { purpose: 'fit', reply: { deal_type: base.dealType, topic: 'Liability caps' } },
      { purpose: 'generate_scenario', reply },
      // In the order the points are written: the plan's (Task 63).
      ...inWritingOrder(plan, points.map((x, i): ScriptEntry[] => [
        { purpose: 'generate_point', reply: x },
        ...(i === at ? [then].flat().map((q) => ({ purpose: 'generate_point', reply: { ...x, question: q } }) as ScriptEntry) : []),
      ])).flat(),
    ];
    return generateScenario(new ScriptedProvider(plan.targets.some((t) => t.depth) ? script : script.slice(1)), plan, withExtra, ID);
  };

  test('a question that is a card stem behind words the rules refuse is put right with that stem, on a "do less" point as on a point in full', async () => {
    // "your answer" is refused ("about an answer not given"); no premise or lead-in repair can help; the stem it means can.
    const stem = shownStems(content.habit(base.targets[1].habit))[0];
    const behind = `In your answer, ${stem.charAt(0).toLowerCase()}${stem.slice(1)}`;
    const out = await run(lessPlan(KINDS[0][1], 1), 1, behind);
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.value.scenario.points[1].question).toBe(stem);
    expect(out.value.fallbacks.map((f) => f.how)).toEqual(['stem']);
    const full = await run(base, 1, behind);
    expect(full.ok && full.value.scenario.points[1].question).toBe(stem);
  });

  test('a stem the device once showed is not put in: nothing of it is offered, so the reply goes back to the model', async () => {
    const gone = GONE_STEMS[1];
    // Written in the plan's order (Task 63), so the point's two re-asks are answered by its own replies, the same each time.
    const asked = `In your answer, ${gone.charAt(0).toLowerCase()}${gone.slice(1)}`;
    const out = await run(lessPlan(KINDS[0][1], 1), 1, asked, [asked, asked]);
    expect(out.ok).toBe(false);
    expect(!out.ok && out.message).toContain('The "do less" point on "why-now" could not be written');
  });
});

describe('the words of the stems a "do less" point was shown (cardWords)', () => {
  test('a "do less" point was shown the card\'s stems as a point in full is: their words are words it was shown', () => {
    const habit = base.targets[1].habit;
    const h = content.habit(habit);
    const named = { ...h, question_stems: { ...h.question_stems, what: [...(h.question_stems.what ?? []), 'What would Zorblax say about the date?'] } };
    for (const less of [true, false]) expect(cardWords(named, 'none', less).has('zorblax'), `less ${less}`).toBe(true);
    expect(cardWords(h, 'none', true).has('zorblax')).toBe(false);
  });
});
