// A re-ask for a question that gives a fact away names the words that do it and says to leave them out (made-up content on the
// test scenario). Two conditions hold for every quote: its words are the model's own, from the question it wrote (never from a
// fact's text), and it is bounded. No other check's told line changes.
import { describe, expect, test } from 'vitest';
import { testContent } from '@/test-content';
import { colleagueFor, FEEDBACK_HEAD, FEEDBACK_LINE_MAX, feedback, situationFrom } from '@/engine/generate';
import type { Situation, SituationReply, WrittenPoint } from '@/engine/generate';
import { ABOUT_AN_ANSWER, LEAD_IN_TELLS_SAYS, pointFindings, TOLD_LINE_MAX } from '@/engine/generate-checks';
import { WORDS } from '@/engine/generate-shape';
import type { GeneratePlan } from '@/engine/picker';
import { REASON } from '@/engine/picker';

const content = testContent();
const only = (m: Record<string, unknown>) => Object.values(m)[0];
const ID = 'g-157';
const reply = only(import.meta.glob('./fixtures/generated-situation.guided.json', { eager: true, import: 'default' })) as SituationReply;
const written = only(import.meta.glob('./fixtures/generated-points.guided.json', { eager: true, import: 'default' })) as WrittenPoint[];
const clone = <T,>(x: T): T => structuredClone(x);
const plan: GeneratePlan = {
  source: 'generate', level: 'guided', kind: 'routine',
  targets: [
    { habit: 'who-else-is-affected', criterion: 'after-the-sale', reason: REASON.fresh },
    { habit: 'why-now', criterion: 'what-date-is-for', reason: REASON.linked },
    { habit: 'offer-a-yes-if', criterion: 'a-condition', reason: REASON.fits },
  ],
  industry: 'logistics platform', dealType: 'API integration partnership', topics: ['liability-caps'], contrastWith: null,
  lenses: ['stakes', 'assumptions', 'adversary'], anchor: 'who-else-is-affected',
};
const base = (): Situation => clone(situationFrom(reply, colleagueFor(ID), plan.dealType).situation);
/** The findings of point `i` with its question as written, the situation edited by `edit`; and the told line of each. */
function told(i: number, question: string, edit: (s: Situation) => void = () => {}) {
  const situation = base();
  edit(situation);
  const points = clone(written);
  points[i] = { ...points[i], question };
  const findings = pointFindings({ point: points[i], target: i, situation, plan, content, kept: points.slice(0, i).map((point, target) => ({ target, point })) });
  return { situation, findings, says: (starts: string) => findings.filter((f) => f.problem.includes(starts)).map((f) => f.says) };
}
const ASK = 'the learner has to ask for it';
const OUT = 'leave those words out';
/** The sister check's line: one instruction, naming the place once, the quote before it. */
const SISTER_BASE = 'a sentence beside the question holds something the ask and the brief do not say';
const SISTER_OUT = 'leave that sentence out';

describe('the re-ask for a question that tells a fact names the words and says to leave them out', () => {
  test('a run the question shares with a fact is quoted as the question wrote it, then the instruction to leave them out', () => {
    const q = "If A Spoilage  Claim Would Go to Larkspur's claims desk, who else deals with it?";
    const { says } = told(0, q);
    expect(says('tells the learner the who fact')).toEqual([`tells the learner the who fact ("A Spoilage  Claim Would Go"); ${ASK}; ${OUT}`]);
  });

  test('the "part of" variant quotes the words as the question wrote them, each in its own quotation marks', () => {
    const { says } = told(1, 'Why is hitting the September 30th date so critical for Tidewell?', (s) => {
      s.facts.when.text = "Tidewell wants it live by September 30, before its peak season, and its engineers have already built against Larkspur's test system.";
    });
    expect(says('tells the learner part of the when fact')).toEqual([`tells the learner part of the when fact ("September", "30th"); ${ASK}; ${OUT}`]);
  });

  test('the sister check keeps today\'s line word for word and appends the quote and the instruction', () => {
    const q = 'Ingrid plans a Trade Show around then. Why does the 15th matter to anyone else?';
    const { says } = told(1, q);
    expect(says('holds a sentence besides the question')).toEqual([`${SISTER_BASE} ("Trade", "Show"); ${SISTER_OUT}`]);
    expect(LEAD_IN_TELLS_SAYS).toBe('a sentence beside the question holds something the ask and the brief do not say; leave that sentence out');
  });

  test('the quoted words are the question\'s own, never the fact\'s: a fact and a question that share the idea in other words and case', () => {
    // The run: the fact holds it in lower case and single spaces; the question wrote it in capitals with a double space.
    const run = told(0, "If A Spoilage  Claim Would Go to Larkspur's claims desk, who else deals with it?");
    const runQuote = /\("([^"]*)"\)/.exec(run.says('tells the learner the who fact')[0]!)![1];
    expect("If A Spoilage  Claim Would Go to Larkspur's claims desk, who else deals with it?").toContain(runQuote);
    expect(run.situation.facts.who.text).not.toContain(runQuote);
    expect(run.situation.facts.who.text.toLowerCase()).toContain(runQuote.toLowerCase().replace(/ +/g, ' '));
    // The figure: the fact says "30 days'", the question wrote "30-day".
    const fig = told(1, 'Why is a 30-day notice period so critical for Tidewell?', (s) => {
      s.facts.when.text = "Tidewell wants 30 days' notice before any change goes live, and its engineers have already built against Larkspur's test system.";
    });
    const figSays = fig.says('tells the learner part of the when fact');
    expect(figSays).toEqual([`tells the learner part of the when fact ("30-day"); ${ASK}; ${OUT}`]);
    expect(fig.situation.facts.when.text).not.toContain('30-day');
    // The sister check: the words as the question wrote them (capitals), where the fact has them in lower case.
    const lead = told(1, 'Ingrid plans a Trade Show around then. Why does the 15th matter to anyone else?');
    expect(lead.situation.facts.when.text + lead.situation.facts.who.text + Object.values(lead.situation.facts).map((f) => f.text).join(' ')).toContain('trade show');
    expect(lead.says('holds a sentence besides')[0]).toContain('("Trade", "Show")');
    expect(lead.says('holds a sentence besides')[0]).not.toContain('"trade"');
  });

  test('a quote is at most 80 characters, cut at a word with no ellipsis, and the instruction still ends the line', () => {
    const long = 'extraordinarily compartmentalized telecommunications infrastructure interconnection';
    const q = `Is ${long} what matters here?`;
    const { says } = told(0, q, (s) => {
      s.facts.who.text = `${long} arrangements apply to a claim, and finance would pay it.`;
    });
    const line = says('tells the learner the who fact')[0]!;
    const quoted = /\("([^"]*)"\)/.exec(line)![1];
    expect(quoted.length).toBeLessThanOrEqual(80);
    expect(quoted).toBe('extraordinarily compartmentalized telecommunications infrastructure');
    expect(q).toContain(quoted);
    expect(line.endsWith(`); ${ASK}; ${OUT}`)).toBe(true);
    expect(line).not.toContain('…');
    expect(line).not.toContain('...');
    // Several single words: whole words only, and the quote as a whole within 80.
    const lead = 'Extraordinarily compartmentalized telecommunications infrastructure interconnection arrangements notwithstanding. Who else is hit?';
    const many = told(1, lead, (s) => {
      s.facts.what.text = 'extraordinarily compartmentalized telecommunications infrastructure interconnection arrangements notwithstanding apply here.';
    }).says('holds a sentence besides')[0]!;
    expect(many.startsWith(`${SISTER_BASE} (`)).toBe(true);
    expect(many.endsWith(`; ${SISTER_OUT}`)).toBe(true);
    expect(many).not.toContain('leave those words out');
    const group = /\((".*")\); leave that sentence out$/.exec(many)![1];
    expect(group.length).toBeLessThanOrEqual(80);
    for (const w of group.split('", "').map((x) => x.replace(/"/g, ''))) expect(lead).toContain(w);
    expect(group.split('", "').length).toBeLessThan(6);
    expect(group.startsWith('"Extraordinarily", "compartmentalized"')).toBe(true);
  });

  test('the line stays within its limit for the longest field name, with the longest quote', () => {
    const long = 'extraordinarily compartmentalized telecommunications infrastructure interconnection';
    let longest = 0;
    for (const word of WORDS) {
      const { findings } = told(0, `Is ${long} what matters here?`, (s) => {
        s.facts[word].text = `${long} arrangements apply to a claim, and finance would pay it.`;
      });
      const block = feedback(findings.filter((f) => f.problem.includes(`the ${word} fact`)))!;
      const line = block.split('\n')[1];
      longest = Math.max(longest, line.length);
      expect(line.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
      expect(line.endsWith(OUT)).toBe(true);
    }
    // The widest quote of the "part of" variant and of the sister check, under the longest word's name.
    const parts = told(1, 'Why is hitting the Extraordinarily Compartmentalized Telecommunications Infrastructure date so critical?', (s) => {
      s.facts.where.text = 'The Extraordinarily Compartmentalized Telecommunications Infrastructure applies; Interconnection too.';
    });
    for (const f of parts.findings.filter((x) => x.says !== null)) {
      const line = feedback([f])!.split('\n')[1];
      longest = Math.max(longest, line.length);
      expect(line.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
    }
    // The lead-in rule's own line is the longest before the quote: the quote there gets what is left of the line, and the line ends
    // with the instruction all the same.
    const lead = 'Extraordinarily compartmentalized telecommunications infrastructure interconnection arrangements notwithstanding. Who else is hit?';
    const sister = told(1, lead, (s) => {
      s.facts.what.text = 'extraordinarily compartmentalized telecommunications infrastructure interconnection arrangements notwithstanding apply here.';
    }).findings.filter((f) => f.problem.includes('holds a sentence besides'));
    expect(sister).toHaveLength(1);
    const sisterLine = feedback(sister)!.split('\n')[1];
    longest = Math.max(longest, sisterLine.length);
    expect(sisterLine.length).toBeLessThanOrEqual(FEEDBACK_LINE_MAX);
    expect(sisterLine.endsWith(`; ${SISTER_OUT}`)).toBe(true);
    expect(TOLD_LINE_MAX).toBe(FEEDBACK_LINE_MAX);
    expect(FEEDBACK_HEAD.length).toBeGreaterThan(0);
    expect(longest).toBeGreaterThan(100);
  });

  test('no other check\'s told line changed', () => {
    const { findings } = told(0, 'Do you think you know who at Larkspur pays for a spoiled load?');
    const about = findings.filter((f) => f.problem.includes('is about an answer'));
    expect(about.length).toBe(1);
    expect(ABOUT_AN_ANSWER.test('your answer')).toBe(true);
    for (const f of findings.filter((x) => !/tells the learner|holds a sentence besides/.test(x.problem))) {
      expect(f.says ?? '').not.toContain('leave those words out');
    }
    // A question that holds no giveaway has none of the new endings.
    const clean = told(0, 'Who else at Larkspur would carry a spoilage claim?');
    for (const f of clean.findings) expect(f.says ?? '').not.toContain('leave those words out');
  });

  test('a double quotation mark inside the quoted words is written as a single straight one, and nothing else of the words changes', () => {
    const straight = told(0, 'If A "Spoilage Claim" Would Go to Larkspur\'s claims desk, who else deals with it?');
    expect(straight.says('tells the learner the who fact')).toEqual([`tells the learner the who fact ("A 'Spoilage Claim' Would Go"); ${ASK}; ${OUT}`]);
    const curly = told(0, 'If A “Spoilage Claim” Would Go to Larkspur\'s claims desk, who else deals with it?');
    expect(curly.says('tells the learner the who fact')).toEqual([`tells the learner the who fact ("A 'Spoilage Claim' Would Go"); ${ASK}; ${OUT}`]);
    // No quotation mark: byte for byte as the question wrote it.
    const plain = told(0, "If A Spoilage  Claim Would Go to Larkspur's claims desk, who else deals with it?");
    expect(plain.says('tells the learner the who fact')).toEqual([`tells the learner the who fact ("A Spoilage  Claim Would Go"); ${ASK}; ${OUT}`]);
    // No double quotation mark stands inside the quote, in any variant.
    for (const f of [...straight.findings, ...curly.findings]) {
      const inside = /\((".*")\)/.exec(f.says ?? '')?.[1];
      if (inside !== undefined) expect(inside.slice(1, -1)).not.toMatch(/["“”]/);
    }
  });

  test('words too long to quote give the line without a quote, never a cut word', () => {
    // One word longer than any quote may be, which the question shares with a fact.
    const long = 'x'.repeat(120);
    const lead = `${long.replace(/x/g, 'Extraordinary').slice(0, 130)} appears. Who else is hit?`;
    const sister = told(1, lead, (s) => {
      s.facts.what.text = `${lead.split(' ')[0]} applies here.`;
    }).says('holds a sentence besides');
    expect(sister).toEqual([LEAD_IN_TELLS_SAYS]);
    const run = told(0, `If ${long} claim would go to claims, who else deals?`, (s) => {
      s.facts.who.text = `${long} claim would go to claims, and finance would pay it.`;
    });
    const says = run.says('tells the learner the who fact');
    expect(says.length).toBe(1);
    expect(says[0]).not.toContain('("');
    expect(says[0]).not.toContain('…');
    expect(says[0]).toBe(`tells the learner the who fact; ${ASK}`);
  });
});
