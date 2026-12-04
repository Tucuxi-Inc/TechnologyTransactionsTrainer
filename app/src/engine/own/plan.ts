import { SAYS_WRONG as BANNED } from '@/engine/verdict';
import { z } from 'zod';
import type { Content } from '@/content/load';
import { ScenarioSchema } from '@/content/schema';
import type { HabitCard, Level, Point, Scenario } from '@/content/schema';
import { assemble, CHARS_PER_TOKEN, MAX_ANSWER_CHARS, SLOTS } from '@/engine/budget';
import { namesHabit, speaksOfHabit, followUpPrompt } from '@/engine/followup';
import type { Finding } from '@/engine/generate-checks';
import { tidy } from '@/engine/generate-shape';
import { ENDING_FOR_MODEL, type Ending } from '@/engine/ladder';
import type { Vocabulary } from '@/engine/own/identify';
import type { Confirmed } from '@/engine/own/confirmed';
import {
  BRINGS_IN_CONTACT, BRINGS_IN_FIGURE, BRINGS_IN_NAME, BRINGS_IN_PLACEHOLDER, broughtIn, OWN_RULES, readFeedback, type Reading,
} from '@/engine/own/read';
import type { Target } from '@/engine/picker';
import { namesRung, OWN_RUNG_PROBLEM, ownDraftNotePrompt, ownVariantPrompt } from '@/engine/own/stages';
import { OTHER_SCRIPT_PROBLEM, otherScriptProblem } from '@/engine/script-check';
import { acknowledgePrompt, fit, readAnswerPrompt, sessionNarrativePrompt } from '@/engine/prompts';
import { FRAME_CAP } from '@/engine/session';
import { LENSES, LENS_LINE, type Lens } from '@/engine/variety';
import { structuredWithRetry } from '@/provider/retry';
import type { CallResult, Provider } from '@/provider/types';

/**
 * The learner's own scenario becomes a scenario the session can run: one model call writes, for each point the
 * reading chose, a question in the mentor's voice and a label of what the learner will have done. Everything else
 * comes from the cards and the reading: the habit, the target, the specific's text (the criterion's statement, word
 * for word) and the reveal. The device checks the assembled scenario and asks again, saying in plain words what was
 * wrong. Nothing here is stored.
 */

/** The reveal of every own point: this lead, then the card's reviewed reasoning (said by the session). Global Constraints. */
export const OWN_REVEAL_LEAD = 'Here is how an experienced counsel reasons at a point like this.';

/**
 * The line saying a model wrote an own session's questions and reading. Global Constraints (Reflect). Shown wherever a
 * written scenario shows its own line (`scenarioLine`).
 */
export const OWN_LINE =
  "The mentor's questions and reading here were written by an AI model from your text. No expert has reviewed them, and nothing here is legal advice.";

/** The longest question and label the reply may give (a point's question fits the press cap; a label, NoticeSchema's). */
export const PLAN_QUESTION_MAX = 300;
export const PLAN_LABEL_MAX = 80;

/**
 * The size of the plan's reply (ruling T25-b): 300 tokens, and 200 for each point. Six questions of up to 300
 * characters and six labels do not fit in 600.
 */
export const PLAN_OWN_MAX_TOKENS = (points: number): number => 300 + 200 * points;

/** The key the reply gives point `i` (0-based) under: p1, p2, … */
const keyOf = (i: number) => `p${i + 1}`;

export type OwnPlan = Record<string, { question: string; label: string }>;

/**
 * The reply's shape: one object per point, keyed p1..pN, each a question and a label, tidied. Nothing else is read
 * from the reply: any other key, at any level, is dropped.
 */
export function ownPlanSchemaFor(points: number): z.ZodType<OwnPlan> {
  const one = z.object({
    question: z.string().overwrite(tidy).max(PLAN_QUESTION_MAX),
    label: z.string().overwrite(tidy).max(PLAN_LABEL_MAX),
  });
  return z.object(Object.fromEntries(Array.from({ length: points }, (_, i) => [keyOf(i), one]))) as unknown as z.ZodType<OwnPlan>;
}

/** One lens per target, drawn at random without repeats: the angle each point's question takes. */
export function drawLenses(n: number, rng: () => number = Math.random): Lens[] {
  const lenses: Lens[] = [...LENSES];
  for (let i = lenses.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [lenses[i], lenses[j]] = [lenses[j], lenses[i]];
  }
  return lenses.slice(0, n);
}

const cap = (slot: keyof typeof SLOTS) => SLOTS[slot] * CHARS_PER_TOKEN;

// No template anywhere (ruling T25-d): each key is described in words, with no sample question, no sample label and no
// placeholder, since a small local model copies anything that looks like an example.
const ROLE = [
  'You write the questions for a mentor who helps a lawyer think through a situation the lawyer described in their own words. The situation, as the mentor restated it, and the facts it states are under SCENARIO. The points to write are listed below. An app checks your reply before the lawyer reads it.',
  OWN_RULES,
  'Reply with JSON only: one object with one key for each point listed, named p1, p2 and so on in the order the points are listed, and no other key.',
  'The value of each key is an object with exactly two keys, "question" and "label", each a string.',
  '- "question" is one question in the mentor\'s voice that puts the point\'s habit to work on this situation, from the angle given for the point. One sentence, at most 300 characters, ending in a question mark, with no other question mark. Ask about this situation in plain words. Do not name the habit, and do not use the words habit or skill.',
  '- "label" says, in eight words or fewer, what the lawyer will have done when an answer shows the point. Past tense, no full stop, no question mark, at most 80 characters.',
  '- A point\'s question never contains its label.',
  '- Each point\'s question differs from every other point\'s.',
  '- Invent nothing about the matter: no name, company, number, date or detail that the situation does not give.',
  'Use United States spelling. Never use the words "wrong" or "incorrect".',
].join('\n');

const POINTS_HEAD = 'The points, one per line: its key, the habit, what the point practices, and the angle its question takes.';

/** The criterion a target names on its card. Throws when the card does not have it. */
function criterionOf(content: Pick<Content, 'habit'>, t: Target) {
  const c = content.habit(t.habit).criteria.find((x) => x.id === t.criterion);
  if (!c) throw new Error(`${t.habit} has no criterion ${t.criterion}.`);
  return c;
}

/** The points as the card slot carries them: one line each, each cut to an equal share of the slot. */
function pointsBlock(targets: Target[], lenses: Lens[], content: Pick<Content, 'habit'>): string {
  const share = Math.floor((cap('card') - POINTS_HEAD.length) / Math.max(1, targets.length)) - 1;
  return [POINTS_HEAD, ...targets.map((t, i) => {
    const lens = lenses[i];
    if (lens === undefined) throw new Error(`There is no lens for point ${i + 1}.`);
    const card = content.habit(t.habit);
    return fit(`- ${keyOf(i)}: the habit "${card.name}". It practices: ${criterionOf(content, t).statement} Its angle: ${LENS_LINE[lens]}.`, share);
  })].join('\n');
}

/** The scenario slot: the reading's restatement and the facts it states. Never the learner's text itself. */
function situationBlock(read: Reading): string {
  const head = 'The situation, as the mentor restated it:';
  const factsHead = 'The facts it states:';
  const facts = read.stated.map((f) => `- ${f}`).join('\n');
  const room = cap('scenario') - head.length - factsHead.length - 3;
  const restated = fit(read.restated, Math.max(1, room - facts.length));
  return [head, restated, factsHead, fit(facts, Math.max(1, room - restated.length))].join('\n');
}

type Parts = Parameters<typeof assemble>[0];
const partsOf = (read: Reading, targets: Target[], lenses: Lens[], content: Pick<Content, 'habit'>): Parts => ({
  role: ROLE,
  card: pointsBlock(targets, lenses, content),
  scenario: situationBlock(read),
});

/**
 * The plan's prompt: OWN_RULES and the reply's form in `role`, one line per point in `card` (its habit, what it
 * practices and its lens), and the reading's restatement and stated facts in `scenario`. The learner's text is not sent
 * again: the restatement stands for it.
 */
export function ownPlanPrompt(read: Reading, targets: Target[], lenses: Lens[], content: Pick<Content, 'habit'>): { system: string; user: string } {
  return assemble(partsOf(read, targets, lenses, content));
}

/**
 * The scenario an own session runs on. The model's reply gives each point its question and its label, and nothing
 * else: the habit and target are the target's, the specific's text is the criterion's statement word for word, the
 * reveal is OWN_REVEAL_LEAD, and no point has a press. Everything else comes from the reading, the topic card it named
 * among them (`topics`, which the plan's prompt never sends). `text` is the text as it
 * was sent (ruling T25-a), never what the learner typed. Throws when the plan lacks a point or a card lacks a criterion.
 */
export function assembleOwn(a: {
  text: Confirmed; read: Reading; targets: Target[]; plan: OwnPlan; id: string; level: Level; model: string; content: Pick<Content, 'habit'>;
}): Scenario {
  const { read } = a;
  const points: Point[] = a.targets.map((t, i) => {
    const written = a.plan[keyOf(i)];
    if (!written) throw new Error(`The plan has no ${keyOf(i)}.`);
    return {
      habit: t.habit,
      target: t.criterion,
      question: written.question,
      notices: [{ label: written.label, text: criterionOf(a.content, t).statement }],
      reveal: OWN_REVEAL_LEAD,
    };
  });
  return {
    id: a.id,
    title: read.title,
    kind: 'routine',
    level: a.level,
    sizing: { ...read.sizing },
    ask: { name: '', role: '', text: '' },
    brief: '',
    suggestions: [],
    facts: [],
    points,
    // The topic card the reading named, borrowed for its plain words and glossary (Q1); none when it named none.
    topics: read.topic ? [read.topic] : [],
    advise: { audience: read.audience, good_points: [] },
    variant: { changed_fact: read.hypothetical, still_holds: false, why: '' },
    source: 'own',
    own: {
      text: a.text,
      restated: read.restated,
      stated: [...read.stated],
      counsel: read.counsel.map((c) => ({ ...c })),
      hypothetical: read.hypothetical,
    },
    generator_model: a.model,
    reviewed: false,
  };
}

const LONGEST_ANSWER = 'x'.repeat(MAX_ANSWER_CHARS);
const QUESTION_MARK = /[?？]/g;
/** A question compared with another: without case and spacing. */
const same = (s: string) => s.toLowerCase().replace(/\s+/g, '');
const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A field of the reply as the model wrote it: the point's key and the field's name. */
const field = (i: number, name: 'question' | 'label') => `"${keyOf(i)}", "${name}"`;
const finding = (path: string, problem: string, says: string | null): Finding => ({ path, problem: `${path}: ${problem}`, says });

/** The longest a point's question may be cut to and still be asked for in fewer words (ruling T26-j). */
export const SHORTER_QUESTION_MAX = 120;
/** What the model is told when a point's prompts fit only with a shorter question. */
export const QUESTION_TOO_LONG = 'the question for this point is too long; ask it in fewer words';

/**
 * Whether every prompt an own session builds for point `i` fits its slots: the prompts the session sends (the reading,
 * the acknowledgement, which has no ladder in an own session, and the worded follow-up for the nudge and each smaller step, all
 * under OWN_RULES). A prompt that does not fit is a finding no model can act on, unless the same prompts would fit with
 * that point's question cut to SHORTER_QUESTION_MAX characters: then the model is asked for a shorter one.
 */
function fitFindings(s: Scenario, i: number, card: HabitCard): Finding[] {
  const broken = (sc: Scenario) => pointPromptFailures(sc, i, card);
  const out = broken(s);
  if (out.length === 0) return [];
  const p = s.points[i];
  const shorter: Scenario = { ...s, points: s.points.map((x, j) => (j === i ? { ...x, question: fit(p.question, SHORTER_QUESTION_MAX) } : x)) };
  const at = `points.${i}`;
  if (p.question.length > SHORTER_QUESTION_MAX && broken(shorter).length === 0) {
    return out.map((what) => finding(field(i, 'question'), `the ${what}`, QUESTION_TOO_LONG));
  }
  return out.map((what) => finding(at, `the ${what}`, null));
}

/** The ending whose words for a model are longest, for the size check of an own credit. */
const LONGEST_ENDING = (Object.keys(ENDING_FOR_MODEL) as Ending[]).reduce((a, b) => (ENDING_FOR_MODEL[b].length > ENDING_FOR_MODEL[a].length ? b : a));

/** Each of point `i`'s prompts that does not fit, as "{what} prompt does not fit: {why}". */
function pointPromptFailures(s: Scenario, i: number, card: HabitCard): string[] {
  const out: string[] = [];
  const p = s.points[i];
  const criterion = card.criteria.find((c) => c.id === p.target);
  const tryPrompt = (what: string, build: () => unknown) => {
    try {
      build();
    } catch (e) {
      out.push(`${what} prompt does not fit: ${why(e)}`);
    }
  };
  const quote = 'x'.repeat(300);
  tryPrompt('reading', () => readAnswerPrompt(s, card, p, LONGEST_ANSWER, [], p.notices.map(() => true)));
  tryPrompt('reading', () => readAnswerPrompt(s, card, p, LONGEST_ANSWER, [], p.notices.map(() => false)));
  // An own credit is told how the point went (no ladder): measured at the longest wording of it.
  tryPrompt('acknowledgement', () => acknowledgePrompt(card, quote, LONGEST_ANSWER, undefined, undefined, OWN_RULES, undefined, false, LONGEST_ENDING));
  if (criterion) {
    const lines: ['nudge' | 'smaller', string][] = [['nudge', criterion.nudge], ...criterion.smaller_steps.map((l): ['smaller', string] => ['smaller', l])];
    for (const [say, line] of lines) {
      tryPrompt('follow-up', () =>
        followUpPrompt({ s, card, point: p, say, line, gap: 'misconception', answer: LONGEST_ANSWER, recent: [], level: s.level, rules: OWN_RULES }),
      );
    }
  }
  return [...new Set(out)];
}

/** The loader's label check, told to the model in plain words that quote nothing it wrote. */
const LOADER_LABEL = /^scenario .+: point (\d+): the label ".*" appears in (its question|.+)$/;

/**
 * Everything the device finds wrong with an own scenario, each with what to tell the model, quoting nothing it wrote
 * (`says` is null where the model cannot act on it). Empty when the scenario may be stored. `vocabulary` is the
 * on-device check's, for what a question or label brings in that the sent text does not hold.
 */
function ownFindings(s: Scenario, content: Content, vocabulary: Vocabulary): Finding[] {
  const out: Finding[] = [];
  const guard = (what: string, run: () => void) => {
    try {
      run();
    } catch (e) {
      out.push(finding('(scenario)', `${what} could not be checked: ${why(e)}`, null));
    }
  };

  // The scenario's own schema.
  const parsed = ScenarioSchema.safeParse(s);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const [where, n, name] = issue.path;
      const i = typeof n === 'number' ? n : -1;
      const isLabel = where === 'points' && name === 'notices';
      const path = where === 'points' && i >= 0 ? field(i, isLabel ? 'label' : 'question') : issue.path.map(String).join('.') || '(scenario)';
      const empty = issue.code === 'too_small';
      out.push(finding(path, issue.message, where === 'points' && i >= 0 && (name === 'question' || isLabel) && empty ? 'is empty; write it' : null));
    }
  }

  // The loader's checks against the cards: a label in its own question, or in a line the mentor says later.
  guard('the loader', () => {
    for (const problem of content.check(s)) {
      const m = LOADER_LABEL.exec(problem);
      if (!m) {
        out.push(finding('(scenario)', problem, null));
        continue;
      }
      const i = Number(m[1]);
      if (m[2] === 'its question') {
        out.push(finding(field(i, 'question'), `holds its own label: ${problem}`, 'holds the words of its own label; ask it without them'));
      } else {
        out.push(finding(field(i, 'label'), `is said by the mentor later: ${problem}`, 'uses words the mentor says later if the lawyer misses the point; write the label in other words'));
      }
    }
  });

  const text = s.own?.text ?? '';
  s.points.forEach((p, i) => {
    const q = field(i, 'question');
    const l = field(i, 'label');
    const label = p.notices[0]?.label ?? '';
    if (BANNED.test(p.question)) out.push(finding(q, 'uses "wrong" or "incorrect"', 'uses a word the mentor never says: wrong or incorrect'));
    if (BANNED.test(label)) out.push(finding(l, 'uses "wrong" or "incorrect"', 'uses a word the mentor never says: wrong or incorrect'));
    if (/[?？]\s*$/.test(label)) out.push(finding(l, 'ends in a question mark', 'ends in a question mark; a label says what the lawyer did'));
    if ((p.question.match(QUESTION_MARK) ?? []).length !== 1) {
      out.push(finding(q, 'is not exactly one question', 'is not exactly one question; ask one thing and end with a question mark'));
    }
    // Nothing the sent text does not give (ruling T25-c): the reading's own rule, its own lines.
    for (const [path, value] of [[q, p.question], [l, label]] as const) {
      const kind = value === '' ? null : broughtIn(value, text, vocabulary);
      if (kind === 'placeholder') out.push(finding(path, 'uses a placeholder the text does not hold', BRINGS_IN_PLACEHOLDER));
      else if (kind === 'name') out.push(finding(path, 'brings in a name the text does not give', BRINGS_IN_NAME));
      else if (kind === 'contact') out.push(finding(path, 'brings in contact details the text does not give', BRINGS_IN_CONTACT));
      else if (kind !== null) out.push(finding(path, 'brings in a number or date the text does not give', BRINGS_IN_FIGURE));
    }
    // A level of the ladder is named nowhere an own session shows (R3): the question and the label are read by the learner,
    // and are held to the one rule (`namesRung`) that every model text of the session passes. The reading's own parts
    // (restatement, facts, counsel's questions, hypothetical) are written before any answer exists and are not held to it.
    for (const [path, value] of [[q, p.question], [l, label]] as const) {
      if (namesRung(value)) out.push(finding(path, 'names a level of the ladder', OWN_RUNG_PROBLEM));
      // No letter from another script that the sent text does not hold (`otherScriptProblem`).
      const script = otherScriptProblem(value, text);
      if (script !== null) out.push(finding(path, script, script));
    }
    // The habit is put to work, never named (ruling T25-c): the worded follow-ups' rule.
    guard(`point ${i}`, () => {
      const card = content.habit(p.habit);
      if (speaksOfHabit(p.question) || namesHabit(p.question, card.name)) {
        out.push(finding(q, 'names the habit, or speaks of a habit or a skill', 'names the habit, or uses the word habit or skill; ask about the situation in plain words'));
      }
      out.push(...fitFindings(s, i, card));
    });
    if (s.points.slice(0, i).some((x) => same(x.question) === same(p.question))) {
      out.push(finding(q, "repeats an earlier point's question", "repeats an earlier point's question; ask a different one"));
    }
  });

  // The prompts of the stages after Analyze, once for the scenario, as an own session sends them: the longest Frame
  // the level allows, each question and what is known at its cap, and the narrative over every point, with no rung.
  const longest = 'x'.repeat(300);
  const asked = Array.from({ length: FRAME_CAP[s.level] }, () => ({ question: longest, fact: null, reply: longest }));
  const habits = s.points.map((p) => {
    try {
      return content.habit(p.habit).name;
    } catch {
      return p.habit;
    }
  });
  const rows = s.points.map((_, i) => ({ habit: habits[i], ending: 'with_help_pressed' as const, rung: null, found: ['x'.repeat(80)], open: [] }));
  for (const [what, build] of [
    ['draft note', () => ownDraftNotePrompt(s, LONGEST_ANSWER, asked, 'supervising lawyer', undefined, habits)],
    ['hypothetical', () => ownVariantPrompt(s, LONGEST_ANSWER, { questions: asked.map((a) => a.question), habits })],
    ['narrative', () => sessionNarrativePrompt(rows, OWN_RULES)],
  ] as const) {
    try {
      build();
    } catch (e) {
      out.push(finding('(scenario)', `the ${what} prompt does not fit: ${why(e)}`, null));
    }
  }

  const seen = new Set<string>();
  return out.filter((f) => !seen.has(f.problem) && (seen.add(f.problem), true));
}

/**
 * Every reason this own scenario may not be stored, each led by the field it names; empty when it may be. Checks
 * ScenarioSchema, `content.check`, that every prompt an own session builds fits, "wrong" or "incorrect" in a question
 * or label, a label ending in "?", a question without exactly one "?", a question or label that brings in a name,
 * contact detail, number or date the sent text does not hold, a question that names its habit or says "habit" or
 * "skill", and two points with the same question.
 */
export function ownProblems(s: Scenario, content: Content, vocabulary: Vocabulary): string[] {
  return ownFindings(s, content, vocabulary).map((f) => f.problem);
}

/** What to tell the model about its last reply: the reading's head and limits, only what it can act on. Null when nothing is. */
function planFeedback(findings: Finding[]): string | null {
  const actionable = findings.filter((f) => f.says !== null);
  return actionable.length === 0 ? null : readFeedback(actionable);
}

const unusable = (message: string) => ({ ok: false as const, reason: 'unusable' as const, message });

/**
 * What planning can end in: the scenario, a call's failure, or `unplannable`: every problem left is one no model can fix
 * (a prompt that would not fit because of a card's own text, a loader problem with nothing to tell the model), so the
 * plan stopped without asking again.
 */
export type PlanOutcome = CallResult<Scenario> | { ok: false; reason: 'unplannable'; message: string };
const unplannable = (message: string) => ({ ok: false as const, reason: 'unplannable' as const, message });
/** Whether the model could act on any of these findings: only then is it asked again. */
const actionable = (findings: Finding[]) => findings.some((f) => f.says !== null);

/**
 * One plan for an own scenario: one structured call (`plan_own`, PLAN_OWN_MAX_TOKENS for the points), asked again
 * (twice at most) while the assembled scenario has problems, each time told what they were. Still refused after the
 * last ask: `unusable`, or `unplannable` when a finding no model can fix is among them. It stores nothing. `vocabulary` is the on-device check's, loaded by the screens before.
 */
export async function planOwn(
  p: Provider,
  content: Content,
  a: { text: Confirmed; read: Reading; targets: Target[]; lenses: Lens[]; id: string; level: Level },
  vocabulary: Vocabulary,
  signal?: AbortSignal,
): Promise<PlanOutcome> {
  const n = a.targets.length;
  // No model can make a point from no target: nothing is sent, and Try again could not succeed.
  if (n === 0) return unplannable('There is no point to write.');
  let parts: Parts;
  try {
    parts = partsOf(a.read, a.targets, a.lenses, content);
    assemble(parts);
  } catch (e) {
    return unplannable(`The plan's prompt could not be made: ${why(e)}`);
  }
  const built = new WeakMap<OwnPlan, { scenario: Scenario | null; findings: Finding[] }>();
  const check = (plan: OwnPlan) => {
    let got = built.get(plan);
    if (!got) {
      try {
        const scenario = assembleOwn({ ...a, plan, model: p.model, content });
        got = { scenario, findings: ownFindings(scenario, content, vocabulary) };
      } catch (e) {
        got = { scenario: null, findings: [finding('(scenario)', `could not be assembled: ${why(e)}`, null)] };
      }
      built.set(plan, got);
    }
    return got;
  };
  const r = await structuredWithRetry(
    p,
    { purpose: 'plan_own', ...assemble(parts), schema: ownPlanSchemaFor(n), maxTokens: PLAN_OWN_MAX_TOKENS(n), signal },
    // Asked again only while the model can act on something; findings it cannot act on stop the plan at once.
    (v) => actionable(check(v).findings),
    (req, v) => {
      const said = planFeedback(check(v).findings);
      return said === null ? req : { ...req, ...assemble({ ...parts, conversation: said }) };
    },
    undefined,
    (v) => (check(v).findings.some((f) => f.says === OTHER_SCRIPT_PROBLEM) ? 'another script' : 'refused reply'),
  );
  if (!r.ok) return r;
  const { scenario, findings } = check(r.value);
  // Any finding no model can fix left in the final reply (alone or beside ones it could) cannot be cured by Try again.
  if (findings.some((f) => f.says === null)) return unplannable(`The plan cannot be kept on these cards: ${findings.map((f) => f.problem).join('; ')}`);
  if (!scenario || findings.length > 0) return unusable(`The plan could not be kept: ${findings.map((f) => f.problem).join('; ')}`);
  return { ok: true, value: scenario };
}
